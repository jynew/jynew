import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegStaticPath from 'ffmpeg-static';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const CACHE_VERSION = 'v1-plan-a';
const MESH_CACHE_VERSION = 'v1-meshopt';
const TEX_CACHE_VERSION = 'v1-webp-1024-q82';

interface GltfBufferDef {
  uri?: string;
  byteLength: number;
  extensions?: Record<string, unknown>;
}

interface GltfBufferViewDef {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
  extensions?: Record<string, unknown>;
}

interface GltfAccessorDef {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  max?: number[];
  min?: number[];
  sparse?: unknown;
}

interface GltfImageDef {
  uri?: string;
  mimeType?: string;
  bufferView?: number;
  name?: string;
}

interface GltfTextureDef {
  sampler?: number;
  source?: number;
  extensions?: Record<string, unknown>;
}

interface GltfPrimitiveDef {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
  targets?: Array<Record<string, number>>;
}

interface GltfMeshDef {
  name?: string;
  primitives: GltfPrimitiveDef[];
}

interface GltfSkinDef {
  inverseBindMatrices?: number;
  skeleton?: number;
  joints: number[];
  name?: string;
}

interface GltfAnimationSamplerDef {
  input: number;
  output: number;
  interpolation?: string;
}

interface GltfAnimationDef {
  name?: string;
  samplers: GltfAnimationSamplerDef[];
  channels: unknown[];
}

interface GltfDocument {
  asset: Record<string, unknown>;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  buffers?: GltfBufferDef[];
  bufferViews?: GltfBufferViewDef[];
  accessors?: GltfAccessorDef[];
  images?: GltfImageDef[];
  textures?: GltfTextureDef[];
  meshes?: GltfMeshDef[];
  skins?: GltfSkinDef[];
  animations?: GltfAnimationDef[];
  [key: string]: unknown;
}

interface MeshChunkRecord {
  key: string;
  byteOffset: number;
  byteLength: number;
  uncompressedByteLength: number;
  count: number;
  byteStride: number;
  componentType: number;
  target?: number;
  compressed: boolean;
  mode?: 'ATTRIBUTES' | 'TRIANGLES';
  filter?: 'EXPONENTIAL' | 'NONE';
}

interface CachedMeshBundle {
  binFileName: string;
  binByteLength: number;
  chunks: MeshChunkRecord[];
}

export interface OptimizeDistSummary {
  beforeBytes: number;
  afterBytes: number;
  beforeFiles: number;
  afterFiles: number;
  removedBytes: Record<string, number>;
  glbStats: {
    processed: number;
    skipped: number;
    beforeBytes: number;
    afterBytes: number;
    uniqueTexCount: number;
    uniqueTexBytes: number;
    uniqueMeshCount: number;
    uniqueMeshBytes: number;
  };
  imageStats: {
    vfxConverted: number;
    vfxBeforeBytes: number;
    vfxAfterBytes: number;
    otherOptimized: number;
    otherBeforeBytes: number;
    otherAfterBytes: number;
  };
  audioStats: {
    processed: number;
    beforeBytes: number;
    afterBytes: number;
  };
  jsonStats: {
    processed: number;
    beforeBytes: number;
    afterBytes: number;
  };
  topFiles: Array<{ relPath: string; bytes: number }>;
}

const COMP_BYTES: Record<number, number> = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
};

const TYPE_COMPS: Record<string, number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

function measureDir(dir: string): { files: number; bytes: number } {
  const list = walkFiles(dir);
  let bytes = 0;
  for (const f of list) bytes += fs.statSync(f).size;
  return { files: list.length, bytes };
}

function sha1Hex(buf: Uint8Array | string, len = 12): string {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, len);
}

function toPosixRel(fromDir: string, toFile: string): string {
  return path.relative(fromDir, toFile).split(path.sep).join('/');
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function parseGlb(buf: Buffer): { gltf: GltfDocument; bin: Buffer } | null {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) return null;
  const totalLen = buf.readUInt32LE(8);
  let offset = 12;
  let gltf: GltfDocument | null = null;
  let bin: Buffer = Buffer.alloc(0);

  while (offset + 8 <= Math.min(buf.length, totalLen)) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(buf.length, dataStart + chunkLen);
    if (chunkType === 0x4e4f534a) {
      gltf = JSON.parse(buf.subarray(dataStart, dataEnd).toString('utf8')) as GltfDocument;
    } else if (chunkType === 0x004e4942) {
      bin = buf.subarray(dataStart, dataEnd);
    }
    offset = dataStart + align4(chunkLen);
  }
  return gltf ? { gltf, bin } : null;
}

function buildGlb(gltf: GltfDocument, embeddedBin: Buffer): Buffer {
  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = align4(jsonRaw.length);
  const jsonChunk = Buffer.alloc(jsonPad, 0x20);
  jsonRaw.copy(jsonChunk);

  const hasBin = embeddedBin.length > 0;
  const binPad = hasBin ? align4(embeddedBin.length) : 0;
  const totalLength = 12 + 8 + jsonPad + (hasBin ? 8 + binPad : 0);
  const out = Buffer.alloc(totalLength);

  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLength, 8);

  out.writeUInt32LE(jsonPad, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonChunk.copy(out, 20);

  if (hasBin) {
    const binHeaderOff = 20 + jsonPad;
    out.writeUInt32LE(binPad, binHeaderOff);
    out.writeUInt32LE(0x004e4942, binHeaderOff + 4);
    embeddedBin.copy(out, binHeaderOff + 8);
  }
  return out;
}

function extractAccessorBytes(
  gltf: GltfDocument,
  bin: Buffer,
  acc: GltfAccessorDef
): { bytes: Buffer; elemSize: number; componentType: number } {
  const compSize = COMP_BYTES[acc.componentType] ?? 4;
  const numComp = TYPE_COMPS[acc.type] ?? 1;
  const elemSize = compSize * numComp;

  if (acc.bufferView === undefined) {
    return { bytes: Buffer.alloc(acc.count * elemSize), elemSize, componentType: acc.componentType };
  }

  const bv = gltf.bufferViews?.[acc.bufferView];
  if (!bv) {
    throw new Error(`Missing bufferView ${acc.bufferView}`);
  }
  const bvOff = bv.byteOffset ?? 0;
  const accOff = acc.byteOffset ?? 0;
  const stride = bv.byteStride && bv.byteStride > elemSize ? bv.byteStride : elemSize;

  let tight: Buffer;
  if (stride === elemSize) {
    const start = bvOff + accOff;
    const end = Math.min(bin.length, start + acc.count * elemSize);
    tight = Buffer.from(bin.subarray(start, end));
    if (tight.length < acc.count * elemSize) {
      const padded = Buffer.alloc(acc.count * elemSize);
      tight.copy(padded);
      tight = padded;
    }
  } else {
    tight = Buffer.alloc(acc.count * elemSize);
    for (let i = 0; i < acc.count; i++) {
      const srcOff = bvOff + accOff + i * stride;
      if (srcOff + elemSize <= bin.length) {
        bin.copy(tight, i * elemSize, srcOff, srcOff + elemSize);
      }
    }
  }

  return { bytes: tight, elemSize, componentType: acc.componentType };
}

function maybeDowncastIndices(
  bytes: Buffer,
  count: number,
  componentType: number
): { bytes: Buffer; elemSize: number; componentType: number } {
  if (componentType !== 5125) {
    return { bytes, elemSize: COMP_BYTES[componentType] ?? 2, componentType };
  }
  const view = new Uint32Array(bytes.buffer, bytes.byteOffset, count);
  let maxIdx = 0;
  for (let i = 0; i < count; i++) {
    if (view[i] > maxIdx) maxIdx = view[i];
  }
  if (maxIdx < 65535) {
    const u16 = new Uint16Array(count);
    for (let i = 0; i < count; i++) u16[i] = view[i];
    return {
      bytes: Buffer.from(u16.buffer, u16.byteOffset, u16.byteLength),
      elemSize: 2,
      componentType: 5123,
    };
  }
  return { bytes, elemSize: 4, componentType: 5125 };
}

function pickExpBits(roleHint: string): number {
  if (roleHint === 'POSITION' || roleHint.startsWith('TEXCOORD') || roleHint === 'ANIM' || roleHint === 'IBM') {
    return 16;
  }
  return 12;
}

function compressChunkWithMeshopt(params: {
  bytes: Buffer;
  count: number;
  elemSize: number;
  componentType: number;
  isTriangleIndex: boolean;
  roleHint: string;
}): {
  payload: Buffer;
  compressed: boolean;
  mode?: 'ATTRIBUTES' | 'TRIANGLES';
  filter?: 'EXPONENTIAL' | 'NONE';
} {
  const { bytes, count, elemSize, componentType, isTriangleIndex, roleHint } = params;

  if (isTriangleIndex) {
    if (count >= 3 && count % 3 === 0 && (elemSize === 2 || elemSize === 4)) {
      const u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const encoded = MeshoptEncoder.encodeGltfBuffer(u8, count, elemSize, 'TRIANGLES');
      if (encoded.byteLength < bytes.length) {
        return {
          payload: Buffer.from(encoded.buffer, encoded.byteOffset, encoded.byteLength),
          compressed: true,
          mode: 'TRIANGLES',
          filter: 'NONE',
        };
      }
    }
    return { payload: bytes, compressed: false };
  }

  if (count >= 4 && elemSize >= 4 && elemSize <= 256 && elemSize % 4 === 0) {
    let sourceU8: Uint8Array;
    let filter: 'EXPONENTIAL' | 'NONE' = 'NONE';
    if (componentType === 5126) {
      const aligned = Buffer.allocUnsafe(bytes.length);
      bytes.copy(aligned);
      const f32 = new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
      const bits = pickExpBits(roleHint);
      sourceU8 = MeshoptEncoder.encodeFilterExp(f32, count, elemSize, bits);
      filter = 'EXPONENTIAL';
    } else {
      sourceU8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    const encoded = MeshoptEncoder.encodeGltfBuffer(sourceU8, count, elemSize, 'ATTRIBUTES');
    if (encoded.byteLength < bytes.length) {
      return {
        payload: Buffer.from(encoded.buffer, encoded.byteOffset, encoded.byteLength),
        compressed: true,
        mode: 'ATTRIBUTES',
        filter,
      };
    }
  }

  return { payload: bytes, compressed: false };
}

async function encodeCachedWebp(
  rawBytes: Buffer,
  cacheDir: string,
  opts: { maxDim: number; quality: number; alphaQuality: number }
): Promise<{ hash: string; filePath: string; bytes: Buffer }> {
  const hash = sha1Hex(Buffer.concat([Buffer.from(TEX_CACHE_VERSION), rawBytes]), 12);
  const cachedPath = path.join(cacheDir, `${hash}.webp`);
  if (fs.existsSync(cachedPath)) {
    return { hash, filePath: cachedPath, bytes: fs.readFileSync(cachedPath) };
  }
  fs.mkdirSync(cacheDir, { recursive: true });
  const encoded = await sharp(rawBytes)
    .resize({
      width: opts.maxDim,
      height: opts.maxDim,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({
      quality: opts.quality,
      alphaQuality: opts.alphaQuality,
      effort: 4,
    })
    .toBuffer();
  fs.writeFileSync(cachedPath, encoded);
  return { hash, filePath: cachedPath, bytes: encoded };
}

function buildSharedMeshBundle(
  mesh: GltfMeshDef,
  gltf: GltfDocument,
  bin: Buffer,
  sharedMeshDir: string,
  meshCacheDir: string,
  memoryBundles: Map<string, CachedMeshBundle>
): {
  bundle: CachedMeshBundle;
  accToChunkIdx: Map<number, number>;
} {
  // Collect unique accessors referenced by this mesh in deterministic order
  const orderedAccs: Array<{ accIdx: number; isIndex: boolean; roleHint: string }> = [];
  const seenAcc = new Set<number>();

  const pushAcc = (accIdx: number | undefined, isIndex: boolean, roleHint: string) => {
    if (accIdx === undefined || seenAcc.has(accIdx)) return;
    const acc = gltf.accessors?.[accIdx];
    if (!acc || acc.bufferView === undefined || acc.sparse) return;
    seenAcc.add(accIdx);
    orderedAccs.push({ accIdx, isIndex, roleHint });
  };

  for (const prim of mesh.primitives) {
    const attrKeys = Object.keys(prim.attributes ?? {}).sort();
    for (const k of attrKeys) {
      pushAcc(prim.attributes[k], false, k);
    }
    if (prim.targets) {
      for (const t of prim.targets) {
        for (const k of Object.keys(t).sort()) {
          pushAcc(t[k], false, k);
        }
      }
    }
    if (prim.indices !== undefined) {
      const isTri = prim.mode === undefined || prim.mode === 4;
      pushAcc(prim.indices, isTri, 'INDEX');
    }
  }

  const hashBuilder = crypto.createHash('sha1');
  hashBuilder.update(MESH_CACHE_VERSION);

  const extractedList: Array<{
    accIdx: number;
    isIndex: boolean;
    roleHint: string;
    count: number;
    bytes: Buffer;
    elemSize: number;
    componentType: number;
    target: number;
  }> = [];

  for (const item of orderedAccs) {
    const acc = gltf.accessors![item.accIdx];
    const origTarget = item.roleHint === 'INDEX' ? 34963 : 34962;
    let extracted = extractAccessorBytes(gltf, bin, acc);
    if (item.roleHint === 'INDEX') {
      extracted = maybeDowncastIndices(extracted.bytes, acc.count, extracted.componentType);
    }
    hashBuilder.update(
      `${item.roleHint}:${acc.type}:${extracted.componentType}:${acc.normalized ? 1 : 0}:${acc.count}:`
    );
    hashBuilder.update(extracted.bytes);
    extractedList.push({
      accIdx: item.accIdx,
      isIndex: item.isIndex,
      roleHint: item.roleHint,
      count: acc.count,
      bytes: extracted.bytes,
      elemSize: extracted.elemSize,
      componentType: extracted.componentType,
      target: origTarget,
    });
  }

  const meshHash = hashBuilder.digest('hex').slice(0, 12);
  const accToChunkIdx = new Map<number, number>();
  extractedList.forEach((it, idx) => accToChunkIdx.set(it.accIdx, idx));

  const existing = memoryBundles.get(meshHash);
  if (existing) {
    return { bundle: existing, accToChunkIdx };
  }

  const binFileName = `${meshHash}.bin`;
  const distBinPath = path.join(sharedMeshDir, binFileName);
  const cacheBinPath = path.join(meshCacheDir, binFileName);
  const cacheMetaPath = path.join(meshCacheDir, `${meshHash}.meta.json`);

  if (fs.existsSync(cacheBinPath) && fs.existsSync(cacheMetaPath)) {
    const cachedMeta = JSON.parse(fs.readFileSync(cacheMetaPath, 'utf8')) as {
      chunks: MeshChunkRecord[];
      binByteLength: number;
    };
    fs.mkdirSync(sharedMeshDir, { recursive: true });
    fs.copyFileSync(cacheBinPath, distBinPath);
    const bundle: CachedMeshBundle = {
      binFileName,
      binByteLength: cachedMeta.binByteLength,
      chunks: cachedMeta.chunks,
    };
    memoryBundles.set(meshHash, bundle);
    return { bundle, accToChunkIdx };
  }

  const payloadParts: Buffer[] = [];
  const chunks: MeshChunkRecord[] = [];
  let cursor = 0;

  for (const item of extractedList) {
    const comp = compressChunkWithMeshopt({
      bytes: item.bytes,
      count: item.count,
      elemSize: item.elemSize,
      componentType: item.componentType,
      isTriangleIndex: item.isIndex,
      roleHint: item.roleHint,
    });
    const alignedOffset = align4(cursor);
    if (alignedOffset > cursor) {
      payloadParts.push(Buffer.alloc(alignedOffset - cursor));
    }
    payloadParts.push(comp.payload);
    chunks.push({
      key: item.roleHint,
      byteOffset: alignedOffset,
      byteLength: comp.payload.length,
      uncompressedByteLength: item.bytes.length,
      count: item.count,
      byteStride: item.elemSize,
      componentType: item.componentType,
      target: item.target,
      compressed: comp.compressed,
      mode: comp.mode,
      filter: comp.filter,
    });
    cursor = alignedOffset + comp.payload.length;
  }

  const finalBin = payloadParts.length > 0 ? Buffer.concat(payloadParts) : Buffer.alloc(0);
  fs.mkdirSync(meshCacheDir, { recursive: true });
  fs.mkdirSync(sharedMeshDir, { recursive: true });
  fs.writeFileSync(cacheBinPath, finalBin);
  fs.writeFileSync(
    cacheMetaPath,
    JSON.stringify({ binByteLength: finalBin.length, chunks }),
    'utf8'
  );
  fs.writeFileSync(distBinPath, finalBin);

  const bundle: CachedMeshBundle = {
    binFileName,
    binByteLength: finalBin.length,
    chunks,
  };
  memoryBundles.set(meshHash, bundle);
  return { bundle, accToChunkIdx };
}

async function optimizeGlbs(
  distDir: string,
  cacheRoot: string,
  summary: OptimizeDistSummary
): Promise<void> {
  await MeshoptEncoder.ready;

  const jyx23dDir = path.join(distDir, 'assets', 'jyx2-3d');
  if (!fs.existsSync(jyx23dDir)) return;

  const glbFiles = [
    ...walkFiles(path.join(jyx23dDir, 'scenes')),
    ...walkFiles(path.join(jyx23dDir, 'models')),
  ].filter((f) => f.toLowerCase().endsWith('.glb'));

  const sharedTexDir = path.join(jyx23dDir, 'shared', 'tex');
  const sharedMeshDir = path.join(jyx23dDir, 'shared', 'mesh');
  const texCacheDir = path.join(cacheRoot, 'tex');
  const meshCacheDir = path.join(cacheRoot, 'mesh');

  const uniqueTexMap = new Map<string, { fileName: string; bytes: number }>();
  const memoryMeshBundles = new Map<string, CachedMeshBundle>();

  for (const glbPath of glbFiles) {
    const rawBuf = fs.readFileSync(glbPath);
    summary.glbStats.beforeBytes += rawBuf.length;

    const parsed = parseGlb(rawBuf);
    if (!parsed) {
      summary.glbStats.skipped++;
      summary.glbStats.afterBytes += rawBuf.length;
      continue;
    }

    const { gltf, bin } = parsed;
    if (
      gltf.extensionsUsed?.includes('EXT_meshopt_compression') &&
      gltf.buffers?.some((b) => Boolean(b.uri))
    ) {
      summary.glbStats.skipped++;
      summary.glbStats.afterBytes += rawBuf.length;
      continue;
    }

    const glbDir = path.dirname(glbPath);
    let usesWebp = false;
    let usesMeshopt = false;

    // 1) Extract embedded images -> shared WebP texture pool
    if (gltf.images?.length) {
      const imgConverted = new Map<number, string>();
      for (let i = 0; i < gltf.images.length; i++) {
        const im = gltf.images[i];
        if (im.bufferView === undefined) continue;
        const bv = gltf.bufferViews?.[im.bufferView];
        if (!bv) continue;
        const rawImg = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
        const { hash, filePath: cachedWebpPath, bytes: webpBytes } = await encodeCachedWebp(
          Buffer.from(rawImg),
          texCacheDir,
          { maxDim: 1024, quality: 82, alphaQuality: 90 }
        );
        const fileName = `${hash}.webp`;
        const distTexPath = path.join(sharedTexDir, fileName);
        if (!uniqueTexMap.has(hash)) {
          fs.mkdirSync(sharedTexDir, { recursive: true });
          fs.copyFileSync(cachedWebpPath, distTexPath);
          uniqueTexMap.set(hash, { fileName, bytes: webpBytes.length });
        }
        delete im.bufferView;
        im.uri = toPosixRel(glbDir, distTexPath);
        im.mimeType = 'image/webp';
        imgConverted.set(i, im.uri);
        usesWebp = true;
      }

      if (usesWebp && gltf.textures?.length) {
        for (const tex of gltf.textures) {
          if (tex.source !== undefined && imgConverted.has(tex.source)) {
            tex.extensions = {
              ...(tex.extensions ?? {}),
              EXT_texture_webp: { source: tex.source },
            };
          }
        }
      }
    }

    // 2) Rebuild buffers/bufferViews: shared external .bin for meshes + embedded Buffer 0 for animations/skins
    const origAccessors = gltf.accessors ?? [];
    const newAccessors: GltfAccessorDef[] = origAccessors.map((a) => ({ ...a }));
    const newBufferViews: GltfBufferViewDef[] = [];
    const embeddedParts: Buffer[] = [];
    let embeddedLen = 0;
    let fallbackMaxBytes = 0;

    // Track mesh accessor assignments so an accessor shared by two distinct meshes clones safely
    const meshAccAssigned = new Map<number, { meshHash: string; bvIdx: number; componentType: number }>();
    const externalBuffers: Array<{ uri: string; byteLength: number }> = [];
    const bundleBufferIdx = new Map<string, number>(); // binFileName -> external slot (0-based, shifted later if embedded exists)
    const bundleBvCache = new Map<string, number>(); // `${binFileName}:${chunkIdx}` -> newBvIdx

    // Placeholder buffer index encoding:
    //   -1 => embedded Buffer 0 (present if embeddedLen > 0)
    //   >= 0 => externalBuffers[idx]
    //   -2 => fallback buffer (added at end if usesMeshopt)
    const TEMP_EMBEDDED = -1;
    const TEMP_FALLBACK = -2;

    if (gltf.meshes?.length) {
      for (const mesh of gltf.meshes) {
        const { bundle, accToChunkIdx } = buildSharedMeshBundle(
          mesh,
          gltf,
          bin,
          sharedMeshDir,
          meshCacheDir,
          memoryMeshBundles
        );
        if (bundle.binByteLength === 0 && bundle.chunks.length === 0) continue;

        let extIdx = bundleBufferIdx.get(bundle.binFileName);
        if (extIdx === undefined) {
          extIdx = externalBuffers.length;
          externalBuffers.push({
            uri: toPosixRel(glbDir, path.join(sharedMeshDir, bundle.binFileName)),
            byteLength: bundle.binByteLength,
          });
          bundleBufferIdx.set(bundle.binFileName, extIdx);
        }

        const resolveAccessorForMesh = (oldAccIdx: number): number => {
          const chunkIdx = accToChunkIdx.get(oldAccIdx);
          if (chunkIdx === undefined) return oldAccIdx;
          const chunk = bundle.chunks[chunkIdx];
          const bvCacheKey = `${bundle.binFileName}:${chunkIdx}`;
          let bvIdx = bundleBvCache.get(bvCacheKey);
          if (bvIdx === undefined) {
            bvIdx = newBufferViews.length;
            if (chunk.compressed && chunk.mode) {
              usesMeshopt = true;
              fallbackMaxBytes = Math.max(fallbackMaxBytes, chunk.uncompressedByteLength);
              const extDef: Record<string, unknown> = {
                buffer: extIdx, // resolved to final buffer index below
                byteOffset: chunk.byteOffset,
                byteLength: chunk.byteLength,
                byteStride: chunk.byteStride,
                count: chunk.count,
                mode: chunk.mode,
              };
              if (chunk.filter && chunk.filter !== 'NONE') {
                extDef.filter = chunk.filter;
              }
              newBufferViews.push({
                buffer: TEMP_FALLBACK,
                byteOffset: 0,
                byteLength: chunk.uncompressedByteLength,
                ...(chunk.target ? { target: chunk.target } : {}),
                extensions: { EXT_meshopt_compression: extDef },
              });
            } else {
              newBufferViews.push({
                buffer: extIdx!,
                byteOffset: chunk.byteOffset,
                byteLength: chunk.byteLength,
                ...(chunk.target ? { target: chunk.target } : {}),
              });
            }
            bundleBvCache.set(bvCacheKey, bvIdx);
          }

          const prev = meshAccAssigned.get(oldAccIdx);
          if (!prev) {
            const acc = newAccessors[oldAccIdx];
            acc.bufferView = bvIdx;
            delete acc.byteOffset;
            acc.componentType = chunk.componentType;
            meshAccAssigned.set(oldAccIdx, {
              meshHash: bundle.binFileName,
              bvIdx,
              componentType: chunk.componentType,
            });
            return oldAccIdx;
          }
          if (prev.bvIdx === bvIdx) {
            return oldAccIdx;
          }
          // Rare case: same accessor index reused across two distinct meshes
          const clonedIdx = newAccessors.length;
          const clonedAcc: GltfAccessorDef = {
            ...newAccessors[oldAccIdx],
            bufferView: bvIdx,
            componentType: chunk.componentType,
          };
          delete clonedAcc.byteOffset;
          newAccessors.push(clonedAcc);
          return clonedIdx;
        };

        for (const prim of mesh.primitives) {
          for (const k of Object.keys(prim.attributes ?? {})) {
            prim.attributes[k] = resolveAccessorForMesh(prim.attributes[k]);
          }
          if (prim.targets) {
            for (const t of prim.targets) {
              for (const k of Object.keys(t)) {
                t[k] = resolveAccessorForMesh(t[k]);
              }
            }
          }
          if (prim.indices !== undefined) {
            prim.indices = resolveAccessorForMesh(prim.indices);
          }
        }
      }
    }

    // 3) Pack non-mesh accessors (animations, skins, etc.) into embedded Buffer 0
    const nonMeshAccIndices = new Set<number>();
    for (const skin of gltf.skins ?? []) {
      if (skin.inverseBindMatrices !== undefined) nonMeshAccIndices.add(skin.inverseBindMatrices);
    }
    for (const anim of gltf.animations ?? []) {
      for (const s of anim.samplers ?? []) {
        if (s.input !== undefined) nonMeshAccIndices.add(s.input);
        if (s.output !== undefined) nonMeshAccIndices.add(s.output);
      }
    }

    const animOrSkinBvAssigned = new Map<number, number>();
    for (const accIdx of nonMeshAccIndices) {
      if (meshAccAssigned.has(accIdx)) continue;
      const origAcc = origAccessors[accIdx];
      if (!origAcc || origAcc.bufferView === undefined) continue;

      if (origAcc.sparse) {
        // Fallback: copy sparse bufferViews untouched if ever encountered
        continue;
      }

      const extracted = extractAccessorBytes(gltf, bin, origAcc);
      const comp = compressChunkWithMeshopt({
        bytes: extracted.bytes,
        count: origAcc.count,
        elemSize: extracted.elemSize,
        componentType: extracted.componentType,
        isTriangleIndex: false,
        roleHint: 'ANIM',
      });

      const alignedOffset = align4(embeddedLen);
      if (alignedOffset > embeddedLen) {
        embeddedParts.push(Buffer.alloc(alignedOffset - embeddedLen));
      }
      embeddedParts.push(comp.payload);
      embeddedLen = alignedOffset + comp.payload.length;

      const bvIdx = newBufferViews.length;
      if (comp.compressed && comp.mode) {
        usesMeshopt = true;
        fallbackMaxBytes = Math.max(fallbackMaxBytes, extracted.bytes.length);
        const extDef: Record<string, unknown> = {
          buffer: TEMP_EMBEDDED,
          byteOffset: alignedOffset,
          byteLength: comp.payload.length,
          byteStride: extracted.elemSize,
          count: origAcc.count,
          mode: comp.mode,
        };
        if (comp.filter && comp.filter !== 'NONE') {
          extDef.filter = comp.filter;
        }
        newBufferViews.push({
          buffer: TEMP_FALLBACK,
          byteOffset: 0,
          byteLength: extracted.bytes.length,
          extensions: { EXT_meshopt_compression: extDef },
        });
      } else {
        newBufferViews.push({
          buffer: TEMP_EMBEDDED,
          byteOffset: alignedOffset,
          byteLength: comp.payload.length,
        });
      }

      const acc = newAccessors[accIdx];
      acc.bufferView = bvIdx;
      delete acc.byteOffset;
      animOrSkinBvAssigned.set(accIdx, bvIdx);
    }

    // Assemble final buffers array and remap buffer indices
    const embeddedBin = embeddedParts.length > 0 ? Buffer.concat(embeddedParts) : Buffer.alloc(0);
    const hasEmbedded = embeddedBin.length > 0;
    const finalBuffers: GltfBufferDef[] = [];
    if (hasEmbedded) {
      finalBuffers.push({ byteLength: embeddedBin.length });
    }
    const extOffset = hasEmbedded ? 1 : 0;
    for (const eb of externalBuffers) {
      finalBuffers.push({ uri: eb.uri, byteLength: eb.byteLength });
    }
    const fallbackIdx = finalBuffers.length;
    if (usesMeshopt) {
      finalBuffers.push({
        byteLength: Math.max(1, fallbackMaxBytes),
        extensions: { EXT_meshopt_compression: { fallback: true } },
      });
    }

    const remapBuf = (tempIdx: number): number => {
      if (tempIdx === TEMP_EMBEDDED) return 0;
      if (tempIdx === TEMP_FALLBACK) return fallbackIdx;
      return tempIdx + extOffset;
    };

    for (const bv of newBufferViews) {
      bv.buffer = remapBuf(bv.buffer);
      const ext = bv.extensions?.EXT_meshopt_compression as { buffer?: number } | undefined;
      if (ext && typeof ext.buffer === 'number') {
        ext.buffer = remapBuf(ext.buffer);
      }
    }

    if (finalBuffers.length > 0) gltf.buffers = finalBuffers;
    else delete gltf.buffers;

    if (newBufferViews.length > 0) gltf.bufferViews = newBufferViews;
    else delete gltf.bufferViews;

    if (newAccessors.length > 0) gltf.accessors = newAccessors;
    else delete gltf.accessors;

    const extUsed = new Set(gltf.extensionsUsed ?? []);
    const extReq = new Set(gltf.extensionsRequired ?? []);
    if (usesWebp) extUsed.add('EXT_texture_webp');
    if (usesMeshopt) {
      extUsed.add('EXT_meshopt_compression');
      extReq.add('EXT_meshopt_compression');
    }
    if (extUsed.size > 0) gltf.extensionsUsed = [...extUsed];
    else delete gltf.extensionsUsed;
    if (extReq.size > 0) gltf.extensionsRequired = [...extReq];
    else delete gltf.extensionsRequired;

    const outGlb = buildGlb(gltf, embeddedBin);
    fs.writeFileSync(glbPath, outGlb);

    summary.glbStats.processed++;
    summary.glbStats.afterBytes += outGlb.length;
  }

  summary.glbStats.uniqueTexCount = uniqueTexMap.size;
  for (const v of uniqueTexMap.values()) summary.glbStats.uniqueTexBytes += v.bytes;
  summary.glbStats.uniqueMeshCount = memoryMeshBundles.size;
  for (const b of memoryMeshBundles.values()) summary.glbStats.uniqueMeshBytes += b.binByteLength;
}

async function optimizeStandaloneImages(
  distDir: string,
  cacheRoot: string,
  summary: OptimizeDistSummary
): Promise<void> {
  const imgCacheDir = path.join(cacheRoot, 'img');
  fs.mkdirSync(imgCacheDir, { recursive: true });

  // 1. VFX PNGs -> WebP + rewrite vfx-catalog.json
  const vfxDir = path.join(distDir, 'assets', 'jyx2-3d', 'vfx');
  const vfxPngs = walkFiles(vfxDir).filter((f) => f.toLowerCase().endsWith('.png'));
  const convertedUrls = new Map<string, string>();

  await runPool(vfxPngs, 8, async (pngPath) => {
    const raw = fs.readFileSync(pngPath);
    summary.imageStats.vfxBeforeBytes += raw.length;
    const hash = sha1Hex(Buffer.concat([Buffer.from(`${CACHE_VERSION}-vfx-1024-q80`), raw]), 16);
    const cacheFile = path.join(imgCacheDir, `${hash}.webp`);
    let outBuf: Buffer;
    if (fs.existsSync(cacheFile)) {
      outBuf = fs.readFileSync(cacheFile);
    } else {
      outBuf = await sharp(raw)
        .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80, alphaQuality: 90, effort: 4 })
        .toBuffer();
      fs.writeFileSync(cacheFile, outBuf);
    }
    const webpPath = pngPath.slice(0, -4) + '.webp';
    fs.writeFileSync(webpPath, outBuf);
    fs.rmSync(pngPath, { force: true });

    const relPng = '/' + toPosixRel(distDir, pngPath);
    const relWebp = '/' + toPosixRel(distDir, webpPath);
    convertedUrls.set(relPng, relWebp);

    summary.imageStats.vfxConverted++;
    summary.imageStats.vfxAfterBytes += outBuf.length;
  });

  const vfxCatalogPath = path.join(vfxDir, 'vfx-catalog.json');
  if (fs.existsSync(vfxCatalogPath) && convertedUrls.size > 0) {
    let txt = fs.readFileSync(vfxCatalogPath, 'utf8');
    for (const [oldUrl, newUrl] of convertedUrls.entries()) {
      if (txt.includes(oldUrl)) {
        txt = txt.split(oldUrl).join(newUrl);
      }
    }
    fs.writeFileSync(vfxCatalogPath, txt, 'utf8');
  }

  // 2. Portraits, UI, Items, Lightbeam, Terrain Splats (keep .png extension!)
  interface PngTask {
    filePath: string;
    mode: 'head' | 'ui' | 'item' | 'splat-lossless';
  }
  const pngTasks: PngTask[] = [];
  for (const dir of [
    path.join(distDir, 'assets', 'jyx2', 'head'),
    path.join(distDir, 'assets', 'jyx2', 'sample-head'),
    path.join(distDir, 'assets', 'jyx2', 'roguelike-head'),
  ]) {
    for (const f of walkFiles(dir)) {
      if (f.toLowerCase().endsWith('.png')) pngTasks.push({ filePath: f, mode: 'head' });
    }
  }
  for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2', 'ui'))) {
    if (f.toLowerCase().endsWith('.png')) pngTasks.push({ filePath: f, mode: 'ui' });
  }
  for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2', 'items'))) {
    if (f.toLowerCase().endsWith('.png')) pngTasks.push({ filePath: f, mode: 'item' });
  }
  for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2-vfx'))) {
    if (f.toLowerCase().endsWith('.png')) pngTasks.push({ filePath: f, mode: 'item' });
  }
  for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2-3d', 'weapons', 'textures'))) {
    if (f.toLowerCase().endsWith('.png')) pngTasks.push({ filePath: f, mode: 'item' });
  }
  for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2-3d', 'scenes'))) {
    if (f.toLowerCase().endsWith('.png')) pngTasks.push({ filePath: f, mode: 'splat-lossless' });
  }

  await runPool(pngTasks, 8, async ({ filePath, mode }) => {
    const raw = fs.readFileSync(filePath);
    summary.imageStats.otherBeforeBytes += raw.length;
    const hash = sha1Hex(Buffer.concat([Buffer.from(`${CACHE_VERSION}-${mode}`), raw]), 16);
    const cacheFile = path.join(imgCacheDir, `${hash}.png`);

    let candidate: Buffer;
    if (fs.existsSync(cacheFile)) {
      candidate = fs.readFileSync(cacheFile);
    } else {
      let pipeline = sharp(raw);
      if (mode === 'head') {
        pipeline = pipeline
          .resize({ width: 384, height: 384, fit: 'inside', withoutEnlargement: true })
          .png({ palette: true, quality: 82, compressionLevel: 9, effort: 8 });
      } else if (mode === 'ui') {
        const meta = await sharp(raw).metadata();
        const maxDim = Math.max(meta.width ?? 0, meta.height ?? 0);
        if (maxDim > 1280) {
          pipeline = pipeline.resize({
            width: 1280,
            height: 1280,
            fit: 'inside',
            withoutEnlargement: true,
          });
        }
        pipeline = pipeline.png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 });
      } else if (mode === 'item') {
        pipeline = pipeline.png({ palette: true, quality: 85, compressionLevel: 9, effort: 8 });
      } else {
        // Terrain splat RGBA maps MUST remain pixel-exact lossless!
        pipeline = pipeline.png({ palette: false, compressionLevel: 9 });
      }
      candidate = await pipeline.toBuffer();
      const chosen = candidate.length < raw.length ? candidate : raw;
      fs.writeFileSync(cacheFile, chosen);
      candidate = chosen;
    }

    if (candidate.length < raw.length) {
      fs.writeFileSync(filePath, candidate);
      summary.imageStats.otherOptimized++;
      summary.imageStats.otherAfterBytes += candidate.length;
    } else {
      summary.imageStats.otherAfterBytes += raw.length;
    }
  });
}

async function optimizeAudio(
  distDir: string,
  cacheRoot: string,
  summary: OptimizeDistSummary
): Promise<void> {
  if (!ffmpegStaticPath || !fs.existsSync(ffmpegStaticPath)) {
    console.warn('[Optimize Dist] ffmpeg-static binary missing, skipping audio optimization.');
    return;
  }

  const audioCacheDir = path.join(cacheRoot, 'audio');
  fs.mkdirSync(audioCacheDir, { recursive: true });

  interface AudioTask {
    filePath: string;
    kind: 'music-mp3' | 'sfx-mp3' | 'sfx-wav';
  }
  const tasks: AudioTask[] = [];
  for (const musicBank of ['musics', 'sample-musics', 'roguelike-musics']) {
    for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2', musicBank))) {
      if (f.toLowerCase().endsWith('.mp3')) tasks.push({ filePath: f, kind: 'music-mp3' });
    }
  }
  for (const f of walkFiles(path.join(distDir, 'assets', 'jyx2', 'sfx'))) {
    const low = f.toLowerCase();
    if (low.endsWith('.mp3')) tasks.push({ filePath: f, kind: 'sfx-mp3' });
    else if (low.endsWith('.wav')) tasks.push({ filePath: f, kind: 'sfx-wav' });
  }

  await runPool(tasks, 4, async ({ filePath, kind }) => {
    const raw = fs.readFileSync(filePath);
    summary.audioStats.beforeBytes += raw.length;
    const ext = path.extname(filePath).toLowerCase();
    const hash = sha1Hex(Buffer.concat([Buffer.from(`${CACHE_VERSION}-${kind}`), raw]), 16);
    const cacheFile = path.join(audioCacheDir, `${hash}${ext}`);

    if (!fs.existsSync(cacheFile)) {
      const tmpOut = `${cacheFile}.tmp${ext}`;
      const args =
        kind === 'music-mp3'
          ? ['-y', '-i', filePath, '-vn', '-c:a', 'libmp3lame', '-b:a', '80k', '-ar', '44100', tmpOut]
          : kind === 'sfx-mp3'
            ? ['-y', '-i', filePath, '-vn', '-c:a', 'libmp3lame', '-b:a', '64k', '-ac', '1', tmpOut]
            : ['-y', '-i', filePath, '-vn', '-c:a', 'pcm_s16le', '-ar', '22050', '-ac', '1', tmpOut];

      try {
        await execFileAsync(ffmpegStaticPath!, args, { windowsHide: true });
        const encoded = fs.readFileSync(tmpOut);
        fs.rmSync(tmpOut, { force: true });
        fs.writeFileSync(cacheFile, encoded.length < raw.length ? encoded : raw);
      } catch {
        fs.rmSync(tmpOut, { force: true });
        fs.writeFileSync(cacheFile, raw);
      }
    }

    const finalBytes = fs.readFileSync(cacheFile);
    if (finalBytes.length < raw.length) {
      fs.writeFileSync(filePath, finalBytes);
    }
    summary.audioStats.processed++;
    summary.audioStats.afterBytes += Math.min(finalBytes.length, raw.length);
  });
}

function roundNavMeshFloats(navMesh: unknown): unknown {
  if (!navMesh || typeof navMesh !== 'object') return navMesh;
  const obj = navMesh as Record<string, unknown>;
  if (!Array.isArray(obj.vertices)) return navMesh;
  return {
    ...obj,
    vertices: obj.vertices.map((v) =>
      typeof v === 'number' && Number.isFinite(v) && !Number.isInteger(v)
        ? Math.round(v * 1000) / 1000
        : v
    ),
  };
}

function optimizeJsons(distDir: string, summary: OptimizeDistSummary): void {
  const jsonTargets = [
    ...walkFiles(path.join(distDir, 'assets', 'jyx2-3d')),
    ...walkFiles(path.join(distDir, 'mods')),
  ].filter((f) => f.toLowerCase().endsWith('.json'));

  for (const jsonPath of jsonTargets) {
    const raw = fs.readFileSync(jsonPath, 'utf8');
    const before = Buffer.byteLength(raw, 'utf8');
    summary.jsonStats.beforeBytes += before;

    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (jsonPath.endsWith('.meta.json') && parsed && typeof parsed === 'object' && 'navMesh' in parsed) {
        parsed.navMesh = roundNavMeshFloats(parsed.navMesh);
      }
      const min = JSON.stringify(parsed);
      const after = Buffer.byteLength(min, 'utf8');
      if (after < before) {
        fs.writeFileSync(jsonPath, min, 'utf8');
        summary.jsonStats.afterBytes += after;
      } else {
        summary.jsonStats.afterBytes += before;
      }
      summary.jsonStats.processed++;
    } catch {
      summary.jsonStats.afterBytes += before;
    }
  }
}

function formatMB(bytes: number): string {
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export async function optimizeWebDist(
  distDir = path.resolve(process.cwd(), 'dist'),
  cacheRoot = path.resolve(process.cwd(), '.cache', 'web-opt')
): Promise<OptimizeDistSummary> {
  if (!fs.existsSync(distDir)) {
    throw new Error(`dist directory not found: ${distDir}`);
  }

  const scenesDir = path.join(distDir, 'assets', 'jyx2-3d', 'scenes');
  const uiDir = path.join(distDir, 'assets', 'jyx2', 'ui');
  const sceneGlbs = walkFiles(scenesDir).filter((f) => f.toLowerCase().endsWith('.glb'));
  if (sceneGlbs.length === 0 || !fs.existsSync(uiDir)) {
    throw new Error(
      `dist/ 缺少完整的 public/ 静态资源 (sceneGlbs=${sceneGlbs.length}, hasUi=${fs.existsSync(uiDir)})，请检查 vite build 是否完整复制了 public/。`
    );
  }

  const beforeMeasure = measureDir(distDir);
  const summary: OptimizeDistSummary = {
    beforeBytes: beforeMeasure.bytes,
    afterBytes: beforeMeasure.bytes,
    beforeFiles: beforeMeasure.files,
    afterFiles: beforeMeasure.files,
    removedBytes: {},
    glbStats: {
      processed: 0,
      skipped: 0,
      beforeBytes: 0,
      afterBytes: 0,
      uniqueTexCount: 0,
      uniqueTexBytes: 0,
      uniqueMeshCount: 0,
      uniqueMeshBytes: 0,
    },
    imageStats: {
      vfxConverted: 0,
      vfxBeforeBytes: 0,
      vfxAfterBytes: 0,
      otherOptimized: 0,
      otherBeforeBytes: 0,
      otherAfterBytes: 0,
    },
    audioStats: {
      processed: 0,
      beforeBytes: 0,
      afterBytes: 0,
    },
    jsonStats: {
      processed: 0,
      beforeBytes: 0,
      afterBytes: 0,
    },
    topFiles: [],
  };

  console.log(`\n[JYX3 Optimize] 开始 Plan A Web 部署包体优化: ${distDir}`);
  console.log(`[JYX3 Optimize] 优化前: ${beforeMeasure.files} 文件, ${formatMB(beforeMeasure.bytes)}`);

  // Pass 1: Remove unused embedded TTF fonts & unused basis transcoder
  for (const [label, relDir] of [
    ['fonts', path.join('assets', 'jyx2', 'fonts')],
    ['basis', 'basis'],
  ] as const) {
    const target = path.join(distDir, relDir);
    if (fs.existsSync(target)) {
      const m = measureDir(target);
      fs.rmSync(target, { recursive: true, force: true });
      summary.removedBytes[label] = m.bytes;
    }
  }

  // Pass 2: Scene & Model GLB deduplication + shared WebP + shared Meshopt
  await optimizeGlbs(distDir, cacheRoot, summary);

  // Pass 3: Standalone 2D images (VFX WebP, portrait/UI/item PNG, lossless terrain splat)
  await optimizeStandaloneImages(distDir, cacheRoot, summary);

  // Pass 4: Audio compression
  await optimizeAudio(distDir, cacheRoot, summary);

  // Pass 5: JSON minification & navMesh float rounding
  optimizeJsons(distDir, summary);

  // Pass 6: Final measurement & summary
  const allAfterFiles = walkFiles(distDir);
  let afterBytes = 0;
  const sized: Array<{ relPath: string; bytes: number }> = [];
  for (const f of allAfterFiles) {
    const sz = fs.statSync(f).size;
    afterBytes += sz;
    sized.push({ relPath: toPosixRel(distDir, f), bytes: sz });
  }
  sized.sort((a, b) => b.bytes - a.bytes);

  summary.afterBytes = afterBytes;
  summary.afterFiles = allAfterFiles.length;
  summary.topFiles = sized.slice(0, 5);

  const reductionPct =
    summary.beforeBytes > 0
      ? (((summary.beforeBytes - summary.afterBytes) / summary.beforeBytes) * 100).toFixed(1)
      : '0.0';

  console.log(`[JYX3 Optimize] 完成! ${formatMB(summary.beforeBytes)} -> ${formatMB(summary.afterBytes)} (-${reductionPct}%)`);
  console.log(
    `  - 移除字体/basis: -${formatMB((summary.removedBytes.fonts ?? 0) + (summary.removedBytes.basis ?? 0))}`
  );
  console.log(
    `  - GLB 去重+Meshopt+WebP (${summary.glbStats.processed} 个): ${formatMB(summary.glbStats.beforeBytes)} -> ${formatMB(summary.glbStats.afterBytes)} + 共享贴图池 ${summary.glbStats.uniqueTexCount} 张 (${formatMB(summary.glbStats.uniqueTexBytes)}) + 共享网格池 ${summary.glbStats.uniqueMeshCount} 个 (${formatMB(summary.glbStats.uniqueMeshBytes)})`
  );
  console.log(
    `  - VFX 转 WebP (${summary.imageStats.vfxConverted} 张): ${formatMB(summary.imageStats.vfxBeforeBytes)} -> ${formatMB(summary.imageStats.vfxAfterBytes)}`
  );
  console.log(
    `  - 立绘/UI/道具/Splat PNG (${summary.imageStats.otherOptimized} 张优化): ${formatMB(summary.imageStats.otherBeforeBytes)} -> ${formatMB(summary.imageStats.otherAfterBytes)}`
  );
  console.log(
    `  - 音频 (${summary.audioStats.processed} 个): ${formatMB(summary.audioStats.beforeBytes)} -> ${formatMB(summary.audioStats.afterBytes)}`
  );
  console.log(
    `  - JSON 精简 (${summary.jsonStats.processed} 个): ${formatMB(summary.jsonStats.beforeBytes)} -> ${formatMB(summary.jsonStats.afterBytes)}`
  );
  console.log('  - 优化后体积最大的 5 个文件:');
  for (const top of summary.topFiles) {
    console.log(`      ${formatMB(top.bytes).padStart(9)}  ${top.relPath}`);
  }

  return summary;
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(process.cwd(), 'scripts', 'optimize-web-dist.ts').toLowerCase();

if (isDirectEntry) {
  const customDist = process.argv[2] ? path.resolve(process.argv[2]) : undefined;
  optimizeWebDist(customDist).catch((err) => {
    console.error('[JYX3 Optimize] 失败:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
