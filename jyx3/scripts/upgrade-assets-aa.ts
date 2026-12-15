import fs from 'node:fs/promises';
import path from 'node:path';
import { Document, Material, NodeIO, Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

type PbrProfileName = 'wood' | 'stone' | 'metal' | 'roof_tile' | 'foliage' | 'cloth' | 'skin' | 'ground';

interface ProfileSpec {
  roughness: number;
  metalness: number;
  normalStrength: number;
  aoStrength: number;
}

const PROFILE_SPECS: Record<PbrProfileName, ProfileSpec> = {
  stone: { roughness: 0.84, metalness: 0.04, normalStrength: 1.75, aoStrength: 0.42 },
  wood: { roughness: 0.72, metalness: 0.02, normalStrength: 1.35, aoStrength: 0.36 },
  roof_tile: { roughness: 0.62, metalness: 0.06, normalStrength: 1.55, aoStrength: 0.38 },
  metal: { roughness: 0.3, metalness: 0.84, normalStrength: 0.95, aoStrength: 0.24 },
  foliage: { roughness: 0.76, metalness: 0.0, normalStrength: 0.65, aoStrength: 0.25 },
  cloth: { roughness: 0.82, metalness: 0.02, normalStrength: 0.75, aoStrength: 0.28 },
  skin: { roughness: 0.56, metalness: 0.0, normalStrength: 0.32, aoStrength: 0.16 },
  ground: { roughness: 0.88, metalness: 0.0, normalStrength: 1.25, aoStrength: 0.34 },
};

function inferPbrProfile(matName: string, texName: string, isHeroModel: boolean): PbrProfileName {
  const s = `${matName} ${texName}`.toLowerCase();
  if (/water|river|lake|sea|ocean|lightbeam|fx|glow|flare|ui/.test(s)) return 'ground';
  if (/metal|iron|steel|bronze|copper|brass|gold|silver|sword|blade|armor|lock|bell|gate/.test(s)) {
    return 'metal';
  }
  if (/roof|tile|wa|eave/.test(s)) return 'roof_tile';
  if (/stone|rock|brick|granite|marble|cobble|cliff|wall|pillar|stela|jade|statue/.test(s)) {
    return 'stone';
  }
  if (/wood|plank|bamboo|log|timber|door|table|chair|bed|shelf|desk|fence|chest|sark|box|boat|bark|trunk/.test(s)) {
    return 'wood';
  }
  if (/leaf|leaves|foliage|tree|grass|bush|pine|flower|lotus|vine|branch/.test(s)) {
    return 'foliage';
  }
  if (/skin|face|head|hand|body/.test(s)) {
    return 'skin';
  }
  if (/cloth|robe|silk|cape|hair|shirt|pants|shoe|boot|belt|hat|sash/.test(s) || isHeroModel) {
    return 'cloth';
  }
  return 'ground';
}

function shouldSkipMaterial(mat: Material): boolean {
  const name = (mat.getName() || '').toLowerCase();
  if (/water|river|lake|sea|ocean|lightbeam|skybox|decal|fx_|outline/.test(name)) {
    return true;
  }
  if (mat.getAlphaMode() === 'BLEND') {
    return true;
  }
  return false;
}

function computeSobelNormalAndOrm(
  rgba: Buffer,
  width: number,
  height: number,
  spec: ProfileSpec
): { normalRaw: Buffer; ormRaw: Buffer } {
  const luma = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    luma[i] = (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) / 255;
  }

  const normalRaw = Buffer.allocUnsafe(width * height * 4);
  const ormRaw = Buffer.allocUnsafe(width * height * 4);

  const sampleLuma = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    return luma[cy * width + cx];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sampleLuma(x - 1, y - 1);
      const t = sampleLuma(x, y - 1);
      const tr = sampleLuma(x + 1, y - 1);
      const l = sampleLuma(x - 1, y);
      const c = sampleLuma(x, y);
      const r = sampleLuma(x + 1, y);
      const bl = sampleLuma(x - 1, y + 1);
      const b = sampleLuma(x, y + 1);
      const br = sampleLuma(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * spec.normalStrength;
      let ny = -dy * spec.normalStrength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * width + x) * 4;
      normalRaw[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      normalRaw[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      normalRaw[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      normalRaw[idx + 3] = 255;

      // Local cavity & roughness modulation from micro-contrast
      const avgNeighbors = (tl + t + tr + l + r + bl + b + br) * 0.125;
      const cavity = Math.max(-0.25, Math.min(0.25, c - avgNeighbors));
      const ao = Math.max(0.45, Math.min(1.0, 1.0 - Math.max(0, -cavity) * 2.2 * spec.aoStrength - (1 - c) * 0.16 * spec.aoStrength));
      const rough = Math.max(
        0.08,
        Math.min(0.98, spec.roughness + (0.5 - c) * 0.14 - cavity * 0.18)
      );
      const metal = Math.max(0.0, Math.min(1.0, spec.metalness));

      ormRaw[idx] = Math.round(ao * 255);
      ormRaw[idx + 1] = Math.round(rough * 255);
      ormRaw[idx + 2] = Math.round(metal * 255);
      ormRaw[idx + 3] = 255;
    }
  }

  return { normalRaw, ormRaw };
}

async function findOverrideFile(candidates: string[]): Promise<Buffer | null> {
  for (const p of candidates) {
    try {
      return await fs.readFile(p);
    } catch {
      // ignore missing override
    }
  }
  return null;
}

async function listGlbFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'pbr-overrides') continue;
      results.push(...(await listGlbFiles(full)));
    } else if (e.isFile() && e.name.toLowerCase().endsWith('.glb')) {
      results.push(full);
    }
  }
  return results.sort();
}

interface CliOpts {
  filters: string[];
  all: boolean;
  dryRun: boolean;
  force: boolean;
  skipMeshopt: boolean;
  maxSize: number;
  concurrency: number;
}

function parseArgs(): CliOpts {
  const args = process.argv.slice(2);
  let filters: string[] = [];
  let all = false;
  let dryRun = false;
  let force = false;
  let skipMeshopt = false;
  let maxSize = 1024;
  let concurrency = 4;

  for (const a of args) {
    if (a === '--all') all = true;
    else if (a === '--dry-run') dryRun = true;
    else if (a === '--force') force = true;
    else if (a === '--skip-meshopt') skipMeshopt = true;
    else if (a.startsWith('--filter=')) {
      filters = a
        .slice('--filter='.length)
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (a.startsWith('--max-size=')) {
      maxSize = Math.max(256, Number(a.slice('--max-size='.length)) || 1024);
    } else if (a.startsWith('--concurrency=')) {
      concurrency = Math.max(1, Math.min(8, Number(a.slice('--concurrency='.length)) || 4));
    }
  }
  return { filters, all, dryRun, force, skipMeshopt, maxSize, concurrency };
}

async function upgradeOneGlb(
  filePath: string,
  io: NodeIO,
  overrideRoot: string,
  opts: CliOpts
): Promise<{ status: 'upgraded' | 'skipped' | 'dry-run'; origBytes: number; outBytes: number; pbrMats: number }> {
  const origBuf = await fs.readFile(filePath);
  const origBytes = origBuf.length;
  const doc: Document = await io.readBinary(origBuf);
  const root = doc.getRoot();

  const hasWebpExt = doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_texture_webp');
  const hasMeshoptExt = doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_meshopt_compression');

  if (!opts.force && hasWebpExt && (opts.skipMeshopt || hasMeshoptExt)) {
    return { status: 'skipped', origBytes, outBytes: origBytes, pbrMats: 0 };
  }

  const origNodeCount = root.listNodes().length;
  const origAnimCount = root.listAnimations().length;
  const origSkinCount = root.listSkins().length;

  const relLower = filePath.toLowerCase();
  const isCharacterOrModel =
    relLower.includes(`${path.sep}characters${path.sep}`) ||
    relLower.includes(`${path.sep}models${path.sep}`);
  const assetStem = path.basename(filePath, '.glb');

  let pbrMats = 0;
  const synthCache = new Map<string, { normalTex: Texture; ormTex: Texture }>();
  const synthMaxDim = isCharacterOrModel ? 512 : 512;

  const mats = root.listMaterials();
  for (const mat of mats) {
    if (shouldSkipMaterial(mat)) continue;
    const baseTex = mat.getBaseColorTexture();
    if (!baseTex) continue;
    const baseImg = baseTex.getImage();
    if (!baseImg) continue;

    const alreadyHasNormal = Boolean(mat.getNormalTexture());
    const alreadyHasMr = Boolean(mat.getMetallicRoughnessTexture());
    if (alreadyHasNormal && alreadyHasMr) continue;

    const matName = mat.getName() || '';
    const texName = baseTex.getName() || '';
    const profile = inferPbrProfile(matName, texName, isCharacterOrModel);
    const cacheKey = `${root.listTextures().indexOf(baseTex)}:${profile}:${matName}`;

    let pair = synthCache.get(cacheKey);
    if (!pair) {
      const safeMat = matName.replace(/[^a-zA-Z0-9_-]+/g, '_');
      const customNormalBuf = safeMat
        ? await findOverrideFile([
            path.join(overrideRoot, assetStem, safeMat, 'normal.png'),
            path.join(overrideRoot, assetStem, safeMat, 'normal.webp'),
            path.join(overrideRoot, assetStem, 'normal.png'),
          ])
        : null;
      const customOrmBuf = safeMat
        ? await findOverrideFile([
            path.join(overrideRoot, assetStem, safeMat, 'orm.png'),
            path.join(overrideRoot, assetStem, safeMat, 'orm.webp'),
            path.join(overrideRoot, assetStem, 'orm.png'),
          ])
        : null;

      let normalWebp: Buffer;
      let ormWebp: Buffer;

      if (customNormalBuf && customOrmBuf) {
        normalWebp = await sharp(customNormalBuf).webp({ quality: 88 }).toBuffer();
        ormWebp = await sharp(customOrmBuf).webp({ quality: 88 }).toBuffer();
      } else {
        const { data, info } = await sharp(Buffer.from(baseImg))
          .resize({
            width: synthMaxDim,
            height: synthMaxDim,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });

        const { normalRaw, ormRaw } = computeSobelNormalAndOrm(
          data,
          info.width,
          info.height,
          PROFILE_SPECS[profile]
        );
        normalWebp = customNormalBuf
          ? await sharp(customNormalBuf).webp({ quality: 88 }).toBuffer()
          : await sharp(normalRaw, {
              raw: { width: info.width, height: info.height, channels: 4 },
            })
              .webp({ quality: 86 })
              .toBuffer();

        ormWebp = customOrmBuf
          ? await sharp(customOrmBuf).webp({ quality: 88 }).toBuffer()
          : await sharp(ormRaw, {
              raw: { width: info.width, height: info.height, channels: 4 },
            })
              .webp({ quality: 86 })
              .toBuffer();
      }

      const normalTex = doc
        .createTexture(`${matName || 'mat'}_normal`)
        .setMimeType('image/webp')
        .setImage(new Uint8Array(normalWebp));
      const ormTex = doc
        .createTexture(`${matName || 'mat'}_orm`)
        .setMimeType('image/webp')
        .setImage(new Uint8Array(ormWebp));

      pair = { normalTex, ormTex };
      synthCache.set(cacheKey, pair);
    }

    if (!alreadyHasNormal) {
      mat.setNormalTexture(pair.normalTex);
      mat.setNormalScale(1.0);
    }
    if (!alreadyHasMr) {
      mat.setMetallicRoughnessTexture(pair.ormTex);
      mat.setRoughnessFactor(1.0);
      mat.setMetallicFactor(1.0);
    }
    if (!mat.getOcclusionTexture()) {
      mat.setOcclusionTexture(pair.ormTex);
      mat.setOcclusionStrength(0.65);
    }
    pbrMats++;
  }

  if (opts.dryRun) {
    return { status: 'dry-run', origBytes, outBytes: origBytes, pbrMats };
  }

  // Convert remaining PNG/JPEG textures (diffuse/emissive) to WebP capped at maxSize
  await doc.transform(
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      formats: /^image\/(png|jpeg)$/,
      quality: 84,
      resize: [opts.maxSize, opts.maxSize],
    })
  );
  doc.createExtension(EXTTextureWebP).setRequired(true);

  // Node-preserving Meshopt compression (reorder + FILTER; zero quantize/prune so chest/skin/portal transforms stay exact)
  if (!opts.skipMeshopt && root.listAccessors().length > 0) {
    await doc.transform(
      reorder({
        encoder: MeshoptEncoder,
        target: 'size',
        cleanup: false,
      })
    );
    doc
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  }

  if (
    root.listNodes().length !== origNodeCount ||
    root.listAnimations().length !== origAnimCount ||
    root.listSkins().length !== origSkinCount
  ) {
    throw new Error(
      `Structural mismatch in ${filePath}: nodes ${origNodeCount}->${root.listNodes().length}, anims ${origAnimCount}->${root.listAnimations().length}, skins ${origSkinCount}->${root.listSkins().length}`
    );
  }

  const outArr = await io.writeBinary(doc);
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, outArr);
  await fs.rename(tmpPath, filePath);

  return { status: 'upgraded', origBytes, outBytes: outArr.byteLength, pbrMats };
}

async function main() {
  const opts = parseArgs();
  if (!opts.all && opts.filters.length === 0) {
    console.log(
      'Usage: tsx scripts/upgrade-assets-aa.ts [--filter=a,b | --all] [--dry-run] [--force] [--max-size=1024] [--skip-meshopt]'
    );
    process.exit(0);
  }

  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  });

  const assetsRoot = path.resolve(process.cwd(), 'public/assets/jyx2-3d');
  const overrideRoot = path.join(assetsRoot, 'pbr-overrides');
  let files = await listGlbFiles(assetsRoot);

  if (opts.filters.length > 0) {
    const lowerFilters = opts.filters.map((f) => f.toLowerCase());
    files = files.filter((f) => {
      const base = path.basename(f).toLowerCase();
      return lowerFilters.some((flt) => base.includes(flt));
    });
  }

  console.log(`[upgrade-assets-aa] Matched ${files.length} GLB file(s) (concurrency=${opts.concurrency}, maxSize=${opts.maxSize}, dryRun=${opts.dryRun})`);

  let totalOrig = 0;
  let totalOut = 0;
  let upgradedCount = 0;
  let skippedCount = 0;
  let totalPbrMats = 0;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < files.length) {
      const idx = nextIdx++;
      const f = files[idx];
      const rel = path.relative(assetsRoot, f);
      const res = await upgradeOneGlb(f, io, overrideRoot, opts);
      totalOrig += res.origBytes;
      totalOut += res.outBytes;
      totalPbrMats += res.pbrMats;
      if (res.status === 'skipped') {
        skippedCount++;
      } else {
        upgradedCount++;
        const mb0 = (res.origBytes / 1048576).toFixed(2);
        const mb1 = (res.outBytes / 1048576).toFixed(2);
        const pct = res.origBytes > 0 ? Math.round((1 - res.outBytes / res.origBytes) * 100) : 0;
        console.log(`  [${idx + 1}/${files.length}] ${rel}: ${mb0}MB -> ${mb1}MB (${pct}% saved, +${res.pbrMats} PBR mats)`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, Math.max(1, files.length)) }, () => worker()));

  const savedMb = ((totalOrig - totalOut) / 1048576).toFixed(2);
  console.log(
    `[upgrade-assets-aa] Done. Upgraded=${upgradedCount}, Skipped=${skippedCount}, SynthesizedPBRMats=${totalPbrMats}, NetSizeSaved=${savedMb}MB`
  );
}

main().catch((err) => {
  console.error('[upgrade-assets-aa] Fatal:', err);
  process.exit(1);
});
