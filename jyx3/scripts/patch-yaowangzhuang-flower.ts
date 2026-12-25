/**
 * Idempotent GLB patcher for Scene 49 (药王庄) `Level/Dynamic/蓝花` (Row 228-2).
 *
 * Unity's 49_yaowangzhuang.unity overrode `m_Materials` on the `蓝花` prefab instance so slot 0
 * pointed to `YWML2_Ground_03_1.mat` (gray-brown stone floor with `_MainTex m_Scale: {x: 8, y: 7}`)
 * and slot 1 held `Flowers_01.mat` (`Tex_Flowers_01.png` -> `1610a3587a21.webp`).
 * Because `Flowers_01` has only 1 submesh, the glTF exporter kept slot 0 and baked the 8x7 UV scale
 * into the `TEXCOORD_0` meshopt stream (`775` bytes in `cbaf77e71ada.bin`).
 *
 * This script restores both:
 *   1. Material `Flowers_01` bound to `1610a3587a21.webp` (double-sided alpha mask).
 *   2. Clean `1x1` UV meshopt stream from shared `90145e0f00f0.bin` (`743` bytes).
 *
 * Usage:
 *   npx tsx scripts/patch-yaowangzhuang-flower.ts [--target path/to/49_yaowangzhuang.glb] [--standalone-glb]
 */
import fs from 'node:fs';
import path from 'node:path';

const CLEAN_MESH_NAME = '90145e0f00f0.bin';
const CLEAN_MESH_BYTES = 3256;
const CLEAN_UV_OFFSET = 2240;
const CLEAN_UV_LENGTH = 743;
const CLEAN_IDX_OFFSET = 2984;
const CLEAN_IDX_LENGTH = 272;

interface MeshoptExt {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  byteStride: number;
  count: number;
  mode: string;
  filter?: string;
}

interface GltfJson {
  nodes: Array<{ name?: string; mesh?: number }>;
  meshes: Array<{
    name?: string;
    primitives: Array<{
      attributes?: Record<string, number>;
      indices?: number;
      material?: number;
    }>;
  }>;
  accessors?: Array<{ bufferView?: number; count?: number; type?: string }>;
  bufferViews?: Array<{
    buffer?: number;
    byteOffset?: number;
    byteLength?: number;
    extensions?: { EXT_meshopt_compression?: MeshoptExt };
  }>;
  buffers?: Array<{ uri?: string; byteLength: number }>;
  materials: Array<Record<string, unknown>>;
  textures?: Array<Record<string, unknown>>;
  images?: Array<{ uri?: string; mimeType?: string; name?: string }>;
  samplers?: Array<Record<string, unknown>>;
}

function parseGlb(buf: Buffer): { json: GltfJson; bin: Buffer } {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error('Invalid GLB magic');
  let off = 12;
  let jsonBuf: Buffer | null = null;
  let binBuf: Buffer = Buffer.alloc(0);
  while (off < buf.length) {
    const chunkLen = buf.readUInt32LE(off);
    const chunkType = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + chunkLen);
    if (chunkType === 0x4e4f534a) jsonBuf = data;
    else if (chunkType === 0x004e4942) binBuf = data;
    off += 8 + chunkLen;
  }
  if (!jsonBuf) throw new Error('GLB missing JSON chunk');
  return { json: JSON.parse(jsonBuf.toString('utf8')) as GltfJson, bin: Buffer.from(binBuf) };
}

function writeGlb(outPath: string, json: GltfJson, bin: Buffer): void {
  let jsonBytes: Buffer = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  if (jsonPad) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);

  let binBytes: Buffer = Buffer.from(bin);
  const binPad = (4 - (binBytes.length % 4)) % 4;
  if (binPad) binBytes = Buffer.concat([binBytes, Buffer.alloc(binPad, 0)]);

  const hasBin = binBytes.length > 0;
  const totalLen = 12 + 8 + jsonBytes.length + (hasBin ? 8 + binBytes.length : 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBytes.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4);

  const parts: Buffer[] = [header, jsonHdr, jsonBytes];
  if (hasBin) {
    const binHdr = Buffer.alloc(8);
    binHdr.writeUInt32LE(binBytes.length, 0);
    binHdr.writeUInt32LE(0x004e4942, 4);
    parts.push(binHdr, binBytes);
  }
  fs.writeFileSync(outPath, Buffer.concat(parts));
}

function patchScene49(
  glbPath: string,
  standalone: boolean,
  sharedTexPath: string,
  cleanMeshBuf: Buffer
): { changed: boolean; materialIndex: number; uri: string; uvByteLength: number } {
  const raw = fs.readFileSync(glbPath);
  const { json, bin } = parseGlb(raw);
  const flowerNode = json.nodes.find((n) => n.name === '蓝花' && typeof n.mesh === 'number');
  if (!flowerNode || flowerNode.mesh === undefined) {
    throw new Error(`Node "蓝花" with mesh not found in ${glbPath}`);
  }
  const mesh = json.meshes[flowerNode.mesh];
  const prim = mesh?.primitives?.[0];
  if (!prim) throw new Error(`Mesh ${flowerNode.mesh} has no primitive`);

  let changed = false;

  // 1) Patch material to Flowers_01 + 1610a3587a21.webp
  const targetUri = standalone ? 'tex/1610a3587a21.webp' : '../../shared/tex/1610a3587a21.webp';
  if (standalone) {
    const texDir = path.join(path.dirname(glbPath), 'tex');
    fs.mkdirSync(texDir, { recursive: true });
    const dest = path.join(texDir, '1610a3587a21.webp');
    if (!fs.existsSync(dest)) fs.copyFileSync(sharedTexPath, dest);
  }

  json.images = json.images ?? [];
  json.textures = json.textures ?? [];
  json.samplers = json.samplers ?? [
    { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 },
    { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
  ];

  const curMat = prim.material !== undefined ? json.materials[prim.material] : undefined;
  const curTexIdx = (curMat?.pbrMetallicRoughness as { baseColorTexture?: { index?: number } } | undefined)?.baseColorTexture?.index;
  const curImgIdx = curTexIdx !== undefined ? (json.textures[curTexIdx] as { source?: number } | undefined)?.source : undefined;
  const curUri = curImgIdx !== undefined ? json.images[curImgIdx]?.uri : undefined;
  let matIdx = prim.material ?? -1;

  if (!(curMat?.name === 'Flowers_01' && curUri === targetUri)) {
    let imgIdx = json.images.findIndex((im) => im.uri === targetUri);
    if (imgIdx < 0) {
      imgIdx = json.images.length;
      json.images.push({ mimeType: 'image/webp', uri: targetUri });
    }

    let texIdx = json.textures.findIndex((tx) => tx.source === imgIdx);
    if (texIdx < 0) {
      texIdx = json.textures.length;
      json.textures.push({
        sampler: Math.min(1, Math.max(0, json.samplers.length - 1)),
        source: imgIdx,
        extensions: { EXT_texture_webp: { source: imgIdx } },
      });
    }

    matIdx = json.materials.findIndex((m) => m.name === 'Flowers_01');
    const matDef = {
      name: 'Flowers_01',
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        baseColorTexture: { index: texIdx },
        metallicFactor: 0,
        roughnessFactor: 0.92,
      },
      doubleSided: true,
      alphaMode: 'MASK',
      alphaCutoff: 0.5,
      extras: { jyx2Shader: 'leaf' },
    };
    if (matIdx < 0) {
      matIdx = json.materials.length;
      json.materials.push(matDef);
    } else {
      json.materials[matIdx] = matDef;
    }
    prim.material = matIdx;
    changed = true;
  }

  // 2) Patch 8x7 scaled TEXCOORD_0 meshopt buffer to clean 1x1 UV stream (90145e0f00f0.bin).
  const uvAccIdx = prim.attributes?.TEXCOORD_0;
  const idxAccIdx = prim.indices;
  const uvBvIdx = uvAccIdx !== undefined ? json.accessors?.[uvAccIdx]?.bufferView : undefined;
  const idxBvIdx = idxAccIdx !== undefined ? json.accessors?.[idxAccIdx]?.bufferView : undefined;
  const uvBv = uvBvIdx !== undefined ? json.bufferViews?.[uvBvIdx] : undefined;
  const idxBv = idxBvIdx !== undefined ? json.bufferViews?.[idxBvIdx] : undefined;
  const uvExt = uvBv?.extensions?.EXT_meshopt_compression;
  const idxExt = idxBv?.extensions?.EXT_meshopt_compression;

  let uvByteLength = uvExt?.byteLength ?? -1;
  if (uvExt && idxExt && json.buffers) {
    const bufEntry = json.buffers[uvExt.buffer];
    const cleanUvSlice = cleanMeshBuf.subarray(CLEAN_UV_OFFSET, CLEAN_UV_OFFSET + CLEAN_UV_LENGTH);
    if (bufEntry?.uri) {
      // External shared meshopt buffer (public & workshop GLBs).
      const cleanUri = `../../shared/mesh/${CLEAN_MESH_NAME}`;
      const users = (json.bufferViews ?? []).filter(
        (bv) => bv.extensions?.EXT_meshopt_compression?.buffer === uvExt.buffer
      ).length;
      if (bufEntry.uri !== cleanUri || uvExt.byteLength !== CLEAN_UV_LENGTH || idxExt.byteOffset !== CLEAN_IDX_OFFSET) {
        if (users !== 4) {
          throw new Error(`Expected 4 bufferViews sharing ${bufEntry.uri}, found ${users}`);
        }
        bufEntry.uri = cleanUri;
        bufEntry.byteLength = CLEAN_MESH_BYTES;
        uvExt.byteOffset = CLEAN_UV_OFFSET;
        uvExt.byteLength = CLEAN_UV_LENGTH;
        idxExt.byteOffset = CLEAN_IDX_OFFSET;
        idxExt.byteLength = CLEAN_IDX_LENGTH;
        changed = true;
      }
      uvByteLength = uvExt.byteLength;
    } else if (uvExt.buffer === 0) {
      // Embedded standalone BIN chunk (jy_ry-v2 GLB): overwrite UV stream in place.
      const dstOff = uvExt.byteOffset;
      const alreadyClean =
        uvExt.byteLength === CLEAN_UV_LENGTH &&
        bin.subarray(dstOff, dstOff + CLEAN_UV_LENGTH).equals(cleanUvSlice);
      if (!alreadyClean) {
        cleanUvSlice.copy(bin, dstOff);
        uvExt.byteLength = CLEAN_UV_LENGTH;
        changed = true;
      }
      uvByteLength = uvExt.byteLength;
    }
  }

  if (changed) {
    writeGlb(glbPath, json, bin);
  }
  return { changed, materialIndex: matIdx, uri: targetUri, uvByteLength };
}

function main(): void {
  const args = process.argv.slice(2);
  const jyx3Root = process.cwd();
  const sharedTex = path.join(jyx3Root, 'public', 'assets', 'jyx2-3d', 'shared', 'tex', '1610a3587a21.webp');
  const cleanMeshPath = path.join(jyx3Root, 'public', 'assets', 'jyx2-3d', 'shared', 'mesh', CLEAN_MESH_NAME);
  if (!fs.existsSync(sharedTex)) throw new Error(`Missing blue flower texture: ${sharedTex}`);
  if (!fs.existsSync(cleanMeshPath)) throw new Error(`Missing clean Flowers_01 meshopt buffer: ${cleanMeshPath}`);
  const cleanMeshBuf = fs.readFileSync(cleanMeshPath);
  if (cleanMeshBuf.length !== CLEAN_MESH_BYTES) {
    throw new Error(`Unexpected ${CLEAN_MESH_NAME} size: ${cleanMeshBuf.length}`);
  }

  const targetArgIdx = args.indexOf('--target');
  const standalone = args.includes('--standalone-glb');
  if (targetArgIdx >= 0 && args[targetArgIdx + 1]) {
    const target = path.resolve(jyx3Root, args[targetArgIdx + 1]);
    const res = patchScene49(target, standalone, sharedTex, cleanMeshBuf);
    console.log(
      `[patch-yaowangzhuang-flower] ${target}: changed=${res.changed}, mat=${res.materialIndex}, uri=${res.uri}, uvBytes=${res.uvByteLength}`
    );
    return;
  }

  const publicGlb = path.join(jyx3Root, 'public', 'assets', 'jyx2-3d', 'scenes', 'jyx2', '49_yaowangzhuang.glb');
  if (fs.existsSync(publicGlb)) {
    const r = patchScene49(publicGlb, false, sharedTex, cleanMeshBuf);
    console.log(`[patch-yaowangzhuang-flower] public: changed=${r.changed}, mat=${r.materialIndex}, uri=${r.uri}, uvBytes=${r.uvByteLength}`);
  }
  const workshopGlb = path.join(
    jyx3Root,
    'local-mods',
    'jyx2-remake-workshop',
    'assets',
    'jyx2-3d',
    'scenes',
    'jyx2',
    '49_yaowangzhuang.glb'
  );
  if (fs.existsSync(workshopGlb)) {
    const r = patchScene49(workshopGlb, false, sharedTex, cleanMeshBuf);
    console.log(`[patch-yaowangzhuang-flower] workshop: changed=${r.changed}, mat=${r.materialIndex}, uri=${r.uri}, uvBytes=${r.uvByteLength}`);
  }
  const jyryGlb = path.join(jyx3Root, 'local-mods', 'jy_ry-v2', 'assets', 'scenes', '49_yaowangzhuang.glb');
  if (fs.existsSync(jyryGlb)) {
    const r = patchScene49(jyryGlb, true, sharedTex, cleanMeshBuf);
    console.log(`[patch-yaowangzhuang-flower] jy_ry-v2: changed=${r.changed}, mat=${r.materialIndex}, uri=${r.uri}, uvBytes=${r.uvByteLength}`);
  }
}

main();
