/**
 * Offline patcher for JYX2 scene 21 (黑龙潭) without modifying read-only `jyx2/` or running Unity:
 * 1. Extracts `Ancient_Stones1` mesh/material/texture from `77_wanedao.glb`.
 * 2. Reads `Level/Bake/Static/stone` (fileID 2134831503) and all 233 child `Ancient_Stones1`
 *    PrefabInstances from read-only `jyx2/Assets/Mods/JYX2/Maps/GameMaps/21_heilongtan.unity`.
 * 3. Appends `Level/Bake/Static/stone` (with `extras: { hiddenByDefault: true }`) into
 *    `public/assets/jyx2-3d/scenes/jyx2/21_heilongtan.glb` (idempotent).
 * 4. Writes exact rectangular `halfExtents` for events 0 (416), 3 (432), 5 (434) into
 *    `21_heilongtan.meta.json`, `public/mods/jyx2.json`, and `local-mods/jyx2-remake-workshop`.
 *
 * Run from `jyx3/`: `npx tsx scripts/patch-heilongtan-stone.ts`
 */
import fs from 'node:fs';
import path from 'node:path';

const JYX3_ROOT = process.cwd();
const JYX2_UNITY_SCENE = path.resolve(JYX3_ROOT, '../jyx2/Assets/Mods/JYX2/Maps/GameMaps/21_heilongtan.unity');
const DONOR_GLB = path.join(JYX3_ROOT, 'public/assets/jyx2-3d/scenes/jyx2/77_wanedao.glb');
const TARGET_GLB = path.join(JYX3_ROOT, 'public/assets/jyx2-3d/scenes/jyx2/21_heilongtan.glb');
const TARGET_META = path.join(JYX3_ROOT, 'public/assets/jyx2-3d/scenes/jyx2/21_heilongtan.meta.json');
const JYX2_MOD_JSON = path.join(JYX3_ROOT, 'public/mods/jyx2.json');
const WORKSHOP_DIR = path.join(JYX3_ROOT, 'local-mods/jyx2-remake-workshop');
const ANCIENT_STONES_GUID = 'ba3adf53302774442903c1f16fc19de3';

interface GlbDoc {
  gltf: Record<string, any>;
  bin: Buffer;
}

function readGlb(filePath: string): GlbDoc {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) throw new Error(`Invalid GLB magic in ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error(`Missing JSON chunk in ${filePath}`);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen;
  let bin = Buffer.alloc(0);
  if (binOff + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binOff);
    const binType = buf.readUInt32LE(binOff + 4);
    if (binType === 0x004e4942) {
      bin = buf.slice(binOff + 8, binOff + 8 + binLen);
    }
  }
  return { gltf, bin };
}

function writeGlb(filePath: string, gltf: Record<string, any>, bin: Buffer): void {
  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binChunk = Buffer.concat([bin, Buffer.alloc(binPad, 0x00)]);
  const totalLen = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonChunk.length, 0);
  jsonHdr.writeUInt32LE(0x4e4f534a, 4);
  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(binChunk.length, 0);
  binHdr.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(filePath, Buffer.concat([header, jsonHdr, jsonChunk, binHdr, binChunk]));
}

function toGltfPos(x: number, y: number, z: number): [number, number, number] {
  return [-x, y, z];
}

function toGltfRot(x: number, y: number, z: number, w: number): [number, number, number, number] {
  const rx = x;
  const ry = -y;
  const rz = -z;
  const rw = w;
  const len = Math.hypot(rx, ry, rz, rw) || 1;
  return [rx / len, ry / len, rz / len, rw / len];
}

interface ParsedStoneChild {
  name: string;
  translation: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}

function parseStoneHierarchy(unityText: string): {
  parentTranslation: [number, number, number];
  parentRotation: [number, number, number, number];
  parentScale: [number, number, number];
  children: ParsedStoneChild[];
} {
  const blocks = unityText.split(/^--- !u!/m);
  let parentTransformBlock = '';
  for (const b of blocks) {
    if (/^4 &2134831503\b/.test(b)) {
      parentTransformBlock = b;
      break;
    }
  }
  if (!parentTransformBlock) {
    throw new Error('Could not find Transform &2134831503 (Level/Bake/Static/stone) in 21_heilongtan.unity');
  }

  const parseVec3 = (block: string, key: string, def: [number, number, number]): [number, number, number] => {
    const m = new RegExp(`${key}:\\s*\\{x:\\s*([\\d.eE+-]+),\\s*y:\\s*([\\d.eE+-]+),\\s*z:\\s*([\\d.eE+-]+)\\}`).exec(block);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : def;
  };
  const parseQuat = (block: string, key: string): [number, number, number, number] => {
    const m = new RegExp(
      `${key}:\\s*\\{x:\\s*([\\d.eE+-]+),\\s*y:\\s*([\\d.eE+-]+),\\s*z:\\s*([\\d.eE+-]+),\\s*w:\\s*([\\d.eE+-]+)\\}`
    ).exec(block);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : [0, 0, 0, 1];
  };

  const pPos = parseVec3(parentTransformBlock, 'm_LocalPosition', [0, 0, 0]);
  const pRot = parseQuat(parentTransformBlock, 'm_LocalRotation');
  const pScl = parseVec3(parentTransformBlock, 'm_LocalScale', [1, 1, 1]);

  const childTransforms: string[] = [];
  const childrenMatch = /m_Children:\s*\r?\n((?:\s+- \{fileID: \d+\}\r?\n)+)/.exec(parentTransformBlock);
  if (childrenMatch) {
    for (const m of childrenMatch[1].matchAll(/fileID:\s*(\d+)/g)) {
      childTransforms.push(m[1]);
    }
  }
  const childSet = new Set(childTransforms);

  // Map stripped Transform fileID -> PrefabInstance fileID
  const tfToPrefab = new Map<string, string>();
  const prefabBlocks = new Map<string, string>();
  for (const b of blocks) {
    const pm = /^1001 &(\d+)\b/.exec(b);
    if (pm) {
      prefabBlocks.set(pm[1], b);
      continue;
    }
    const tm = /^4 &(\d+) stripped\b/.exec(b);
    if (tm && childSet.has(tm[1])) {
      const pim = /m_PrefabInstance:\s*\{fileID:\s*(\d+)\}/.exec(b);
      if (pim) tfToPrefab.set(tm[1], pim[1]);
    }
  }

  const children: ParsedStoneChild[] = [];
  for (const tfId of childTransforms) {
    const piId = tfToPrefab.get(tfId);
    if (!piId) throw new Error(`Missing PrefabInstance for stone child Transform ${tfId}`);
    const pb = prefabBlocks.get(piId);
    if (!pb) throw new Error(`Missing PrefabInstance block ${piId}`);
    if (!pb.includes(ANCIENT_STONES_GUID)) {
      throw new Error(`Unexpected prefab GUID in PrefabInstance ${piId}`);
    }
    const vals = new Map<string, string>();
    const modMatches = pb.matchAll(
      /propertyPath:\s*([^\r\n]+)\r?\n\s*value:\s*([^\r\n]*)/g
    );
    for (const m of modMatches) {
      vals.set(m[1].trim(), m[2].trim());
    }
    const num = (k: string, def: number) => {
      const v = vals.get(k);
      return v !== undefined && v !== '' ? Number(v) : def;
    };
    const name = vals.get('m_Name') || `stone (${children.length})`;
    const lx = num('m_LocalPosition.x', 0);
    const ly = num('m_LocalPosition.y', 0);
    const lz = num('m_LocalPosition.z', 0);
    const rx = num('m_LocalRotation.x', 0);
    const ry = num('m_LocalRotation.y', 0);
    const rz = num('m_LocalRotation.z', 0);
    const rw = num('m_LocalRotation.w', 1);
    const sx = num('m_LocalScale.x', 1);
    const sy = num('m_LocalScale.y', 1);
    const sz = num('m_LocalScale.z', 1);
    children.push({
      name,
      translation: toGltfPos(lx, ly, lz),
      rotation: toGltfRot(rx, ry, rz, rw),
      scale: [sx, sy, sz],
    });
  }

  return {
    parentTranslation: toGltfPos(pPos[0], pPos[1], pPos[2]),
    parentRotation: toGltfRot(pRot[0], pRot[1], pRot[2], pRot[3]),
    parentScale: pScl,
    children,
  };
}

function findNodeByPath(nodes: any[], pathSegments: string[]): number {
  const rootIndices: number[] = [];
  const referenced = new Set<number>();
  for (const n of nodes) {
    for (const c of n.children ?? []) referenced.add(c);
  }
  for (let i = 0; i < nodes.length; i++) {
    if (!referenced.has(i)) rootIndices.push(i);
  }
  let curCandidates = rootIndices;
  let found = -1;
  for (const seg of pathSegments) {
    found = curCandidates.find((idx) => nodes[idx]?.name === seg) ?? -1;
    if (found < 0) return -1;
    curCandidates = nodes[found].children ?? [];
  }
  return found;
}

function appendDonorStoneAsset(
  target: GlbDoc,
  donor: GlbDoc,
  opts?: { standaloneTargetGlb?: string }
): number {
  const donorMeshIdx = donor.gltf.meshes.findIndex((m: any) =>
    donor.gltf.nodes.some((n: any) => n.mesh === donor.gltf.meshes.indexOf(m) && /Ancient_Stones1/i.test(n.name || ''))
  );
  if (donorMeshIdx < 0) throw new Error('Ancient_Stones1 mesh not found in donor GLB');
  const donorMesh = donor.gltf.meshes[donorMeshIdx];
  const binChunks: Buffer[] = [target.bin];
  let curBinLen = target.bin.length;
  const standaloneDir = opts?.standaloneTargetGlb ? path.dirname(opts.standaloneTargetGlb) : null;

  const ensureArr = (key: string) => {
    if (!Array.isArray(target.gltf[key])) target.gltf[key] = [];
    return target.gltf[key] as any[];
  };

  const embeddedExternalOffsets = new Map<number, number>();
  const copiedBufferMap = new Map<number, number>();
  const ensureExternalBuffer = (donorBufIdx: number): { bufIdx: number; baseOffset: number } => {
    const dbuf = donor.gltf.buffers[donorBufIdx];
    if (!dbuf?.uri) {
      throw new Error(`Expected external URI buffer for donor meshopt buffer ${donorBufIdx}`);
    }
    const absBuf = path.resolve(path.dirname(TARGET_GLB), dbuf.uri);
    if (!fs.existsSync(absBuf)) {
      throw new Error(`Missing shared mesh buffer file: ${absBuf}`);
    }
    if (standaloneDir) {
      if (!embeddedExternalOffsets.has(donorBufIdx)) {
        const raw = fs.readFileSync(absBuf);
        const pad = (4 - (curBinLen % 4)) % 4;
        if (pad > 0) {
          binChunks.push(Buffer.alloc(pad, 0));
          curBinLen += pad;
        }
        embeddedExternalOffsets.set(donorBufIdx, curBinLen);
        binChunks.push(raw);
        curBinLen += raw.length;
      }
      return { bufIdx: 0, baseOffset: embeddedExternalOffsets.get(donorBufIdx)! };
    }
    if (copiedBufferMap.has(donorBufIdx)) {
      return { bufIdx: copiedBufferMap.get(donorBufIdx)!, baseOffset: 0 };
    }
    const bufs = ensureArr('buffers');
    const existing = bufs.findIndex((b) => b.uri === dbuf.uri);
    if (existing >= 0) {
      copiedBufferMap.set(donorBufIdx, existing);
      return { bufIdx: existing, baseOffset: 0 };
    }
    const newIdx = bufs.length;
    bufs.push(JSON.parse(JSON.stringify(dbuf)));
    copiedBufferMap.set(donorBufIdx, newIdx);
    return { bufIdx: newIdx, baseOffset: 0 };
  };

  const ensureFallbackBuffer = (byteLength: number): { fbIdx: number; fbOffset: number } => {
    const bufs = ensureArr('buffers');
    let fbIdx = bufs.findIndex(
      (b) => !b.uri && b.extensions?.EXT_meshopt_compression?.fallback === true
    );
    if (fbIdx < 0) {
      fbIdx = bufs.length;
      bufs.push({
        byteLength: 0,
        extensions: { EXT_meshopt_compression: { fallback: true } },
      });
    }
    if (standaloneDir) {
      const cur = Math.ceil((bufs[fbIdx].byteLength ?? 0) / 4) * 4;
      bufs[fbIdx].byteLength = cur + byteLength;
      return { fbIdx, fbOffset: cur };
    }
    if ((bufs[fbIdx].byteLength ?? 0) < byteLength) {
      bufs[fbIdx].byteLength = byteLength;
    }
    return { fbIdx, fbOffset: 0 };
  };

  const copiedAccessorMap = new Map<number, number>();
  const copyAccessor = (donorAccIdx: number): number => {
    if (copiedAccessorMap.has(donorAccIdx)) return copiedAccessorMap.get(donorAccIdx)!;
    const da = donor.gltf.accessors[donorAccIdx];
    const dbv = donor.gltf.bufferViews[da.bufferView];
    const targetBvs = ensureArr('bufferViews');
    const newBvIdx = targetBvs.length;

    const meshoptExt = dbv.extensions?.EXT_meshopt_compression;
    if (meshoptExt) {
      const { bufIdx: extBufIdx, baseOffset } = ensureExternalBuffer(meshoptExt.buffer);
      const { fbIdx: fbBufIdx, fbOffset } = ensureFallbackBuffer(dbv.byteLength);
      targetBvs.push({
        buffer: fbBufIdx,
        ...(fbOffset > 0 ? { byteOffset: fbOffset } : {}),
        byteLength: dbv.byteLength,
        ...(dbv.byteStride !== undefined ? { byteStride: dbv.byteStride } : {}),
        ...(dbv.target !== undefined ? { target: dbv.target } : {}),
        extensions: {
          EXT_meshopt_compression: {
            ...meshoptExt,
            buffer: extBufIdx,
            byteOffset: (meshoptExt.byteOffset ?? 0) + baseOffset,
          },
        },
      });
      const extsUsed = ensureArr('extensionsUsed');
      if (!extsUsed.includes('EXT_meshopt_compression')) extsUsed.push('EXT_meshopt_compression');
    } else {
      const start = dbv.byteOffset ?? 0;
      const slice = donor.bin.slice(start, start + dbv.byteLength);
      const pad = (4 - (curBinLen % 4)) % 4;
      if (pad > 0) {
        binChunks.push(Buffer.alloc(pad, 0));
        curBinLen += pad;
      }
      const newByteOffset = curBinLen;
      binChunks.push(slice);
      curBinLen += slice.length;
      targetBvs.push({
        buffer: 0,
        byteOffset: newByteOffset,
        byteLength: dbv.byteLength,
        ...(dbv.byteStride !== undefined ? { byteStride: dbv.byteStride } : {}),
        ...(dbv.target !== undefined ? { target: dbv.target } : {}),
      });
    }

    const targetAccs = ensureArr('accessors');
    const newAccIdx = targetAccs.length;
    targetAccs.push({
      ...da,
      bufferView: newBvIdx,
    });
    copiedAccessorMap.set(donorAccIdx, newAccIdx);
    return newAccIdx;
  };

  const copiedImgMap = new Map<number, number>();
  const copyImage = (donorImgIdx: number): number => {
    if (copiedImgMap.has(donorImgIdx)) return copiedImgMap.get(donorImgIdx)!;
    const di = donor.gltf.images[donorImgIdx];
    if (!di.uri) throw new Error('Expected external URI image on Ruins_Atlas texture');
    const absTex = path.resolve(path.dirname(TARGET_GLB), di.uri);
    if (!fs.existsSync(absTex)) throw new Error(`Missing shared texture file: ${absTex}`);
    const outImage = JSON.parse(JSON.stringify(di));
    if (standaloneDir) {
      const baseName = path.basename(absTex);
      const texDir = path.join(standaloneDir, 'tex');
      fs.mkdirSync(texDir, { recursive: true });
      const destPath = path.join(texDir, baseName);
      fs.copyFileSync(absTex, destPath);
      outImage.uri = `tex/${baseName}`;
    }
    const imgs = ensureArr('images');
    const existing = imgs.findIndex((im) => im.uri === outImage.uri);
    if (existing >= 0) {
      copiedImgMap.set(donorImgIdx, existing);
      return existing;
    }
    const idx = imgs.length;
    imgs.push(outImage);
    copiedImgMap.set(donorImgIdx, idx);
    return idx;
  };

  const copiedTexMap = new Map<number, number>();
  const copyTexture = (donorTexIdx: number): number => {
    if (copiedTexMap.has(donorTexIdx)) return copiedTexMap.get(donorTexIdx)!;
    const dt = donor.gltf.textures[donorTexIdx];
    const cloned = JSON.parse(JSON.stringify(dt));
    if (cloned.source !== undefined) {
      cloned.source = copyImage(cloned.source);
    }
    if (cloned.extensions?.EXT_texture_webp?.source !== undefined) {
      cloned.extensions.EXT_texture_webp.source = copyImage(cloned.extensions.EXT_texture_webp.source);
    }
    if (cloned.sampler !== undefined) {
      const ds = donor.gltf.samplers[cloned.sampler];
      const samplers = ensureArr('samplers');
      const idx = samplers.length;
      samplers.push(JSON.parse(JSON.stringify(ds)));
      cloned.sampler = idx;
    }
    const textures = ensureArr('textures');
    const texIdx = textures.length;
    textures.push(cloned);
    copiedTexMap.set(donorTexIdx, texIdx);
    return texIdx;
  };

  const copiedMatMap = new Map<number, number>();
  const copyMaterial = (donorMatIdx: number): number => {
    if (copiedMatMap.has(donorMatIdx)) return copiedMatMap.get(donorMatIdx)!;
    const dm = donor.gltf.materials[donorMatIdx];
    const cloned = JSON.parse(JSON.stringify(dm));
    if (cloned.pbrMetallicRoughness?.baseColorTexture?.index !== undefined) {
      cloned.pbrMetallicRoughness.baseColorTexture.index = copyTexture(
        cloned.pbrMetallicRoughness.baseColorTexture.index
      );
    }
    const materials = ensureArr('materials');
    const matIdx = materials.length;
    materials.push(cloned);
    copiedMatMap.set(donorMatIdx, matIdx);
    return matIdx;
  };

  const newPrims = donorMesh.primitives.map((prim: any) => {
    const newAttrs: Record<string, number> = {};
    for (const [k, v] of Object.entries(prim.attributes)) {
      newAttrs[k] = copyAccessor(v as number);
    }
    return {
      attributes: newAttrs,
      ...(prim.indices !== undefined ? { indices: copyAccessor(prim.indices) } : {}),
      ...(prim.material !== undefined ? { material: copyMaterial(prim.material) } : {}),
      ...(prim.mode !== undefined ? { mode: prim.mode } : {}),
    };
  });

  const meshes = ensureArr('meshes');
  const newMeshIdx = meshes.length;
  meshes.push({ name: 'Ancient_Stones1_Heilongtan', primitives: newPrims });

  target.bin = Buffer.concat(binChunks);
  target.gltf.buffers[0].byteLength = target.bin.length;
  return newMeshIdx;
}

const RECT_HALF_EXTENTS: Record<number, { x: number; z: number }> = {
  0: { x: 7.5, z: 0.5 },
  3: { x: 10, z: 0.5 },
  5: { x: 10, z: 0.5 },
};

function patchMetaEvents(metaPath: string): void {
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  for (const ev of meta.events ?? []) {
    const rect = RECT_HALF_EXTENTS[ev.eventIndex];
    if (rect) ev.halfExtents = rect;
  }
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

function patchSceneHalfExtents(scene: any): void {
  for (const trig of scene.triggers ?? []) {
    const rect = RECT_HALF_EXTENTS[trig.eventIndex];
    if (rect) trig.halfExtents = rect;
  }
  for (const npc of scene.npcs ?? []) {
    const rect = RECT_HALF_EXTENTS[npc.eventIndex];
    if (rect) npc.halfExtents = rect;
  }
}

function main() {
  const standaloneIdx = process.argv.indexOf('--standalone-glb');
  const standaloneTargetGlb =
    standaloneIdx >= 0 && process.argv[standaloneIdx + 1]
      ? path.resolve(JYX3_ROOT, process.argv[standaloneIdx + 1])
      : null;

  const unityText = fs.readFileSync(JYX2_UNITY_SCENE, 'utf8');
  const parsed = parseStoneHierarchy(unityText);
  console.log(`Parsed Level/Bake/Static/stone with ${parsed.children.length} Ancient_Stones1 children`);
  if (parsed.children.length !== 233) {
    throw new Error(`Expected 233 stone children, got ${parsed.children.length}`);
  }

  if (standaloneTargetGlb) {
    const target = readGlb(standaloneTargetGlb);
    const staticNodeIdx = findNodeByPath(target.gltf.nodes, ['Level', 'Bake', 'Static']);
    if (staticNodeIdx < 0) throw new Error(`Level/Bake/Static not found in ${standaloneTargetGlb}`);
    const staticNode = target.gltf.nodes[staticNodeIdx];
    const existingStoneIdx = findNodeByPath(target.gltf.nodes, ['Level', 'Bake', 'Static', 'stone']);
    if (existingStoneIdx >= 0) {
      console.log(`Level/Bake/Static/stone already present at node ${existingStoneIdx} in ${standaloneTargetGlb}; skipping append`);
      return;
    }
    const donor = readGlb(DONOR_GLB);
    const meshIdx = appendDonorStoneAsset(target, donor, { standaloneTargetGlb });
    const childIndices: number[] = [];
    for (const ch of parsed.children) {
      const idx = target.gltf.nodes.length;
      target.gltf.nodes.push({
        name: ch.name,
        mesh: meshIdx,
        translation: ch.translation,
        rotation: ch.rotation,
        scale: ch.scale,
      });
      childIndices.push(idx);
    }
    const stoneIdx = target.gltf.nodes.length;
    target.gltf.nodes.push({
      name: 'stone',
      translation: parsed.parentTranslation,
      rotation: parsed.parentRotation,
      scale: parsed.parentScale,
      children: childIndices,
      extras: { hiddenByDefault: true },
    });
    staticNode.children = [...(staticNode.children ?? []), stoneIdx];
    writeGlb(standaloneTargetGlb, target.gltf, target.bin);
    console.log(
      `Standalone patched ${standaloneTargetGlb}: added stone node ${stoneIdx} with ${childIndices.length} children (mesh ${meshIdx})`
    );
    return;
  }

  const target = readGlb(TARGET_GLB);
  const staticNodeIdx = findNodeByPath(target.gltf.nodes, ['Level', 'Bake', 'Static']);
  if (staticNodeIdx < 0) throw new Error('Level/Bake/Static not found in 21_heilongtan.glb');

  const existingStoneIdx = findNodeByPath(target.gltf.nodes, ['Level', 'Bake', 'Static', 'stone']);
  const stoneMeshIdx = (target.gltf.meshes ?? []).findIndex(
    (m: any) => m?.name === 'Ancient_Stones1_Heilongtan'
  );
  const stoneMeshCorrupted = (() => {
    if (stoneMeshIdx < 0) return false;
    const prim = target.gltf.meshes[stoneMeshIdx]?.primitives?.[0];
    if (!prim) return true;
    const posAcc = target.gltf.accessors[prim.attributes?.POSITION];
    const posBv = posAcc ? target.gltf.bufferViews[posAcc.bufferView] : null;
    if (!posBv) return true;
    if (posBv.extensions?.EXT_meshopt_compression) return false;
    // Uncompressed path: verify indices are in bounds.
    if (prim.indices !== undefined) {
      const idxAcc = target.gltf.accessors[prim.indices];
      const idxBv = target.gltf.bufferViews[idxAcc.bufferView];
      if (!idxBv || idxBv.buffer !== 0) return true;
      const start = (idxBv.byteOffset ?? 0) + (idxAcc.byteOffset ?? 0);
      const view = target.bin.subarray(start, start + idxAcc.count * 2);
      for (let i = 0; i < idxAcc.count; i++) {
        if (view.readUInt16LE(i * 2) >= posAcc.count) return true;
      }
    }
    return false;
  })();

  if (existingStoneIdx >= 0 && !stoneMeshCorrupted) {
    console.log(`Level/Bake/Static/stone already present and valid at node ${existingStoneIdx}; skipping GLB append`);
  } else if (existingStoneIdx >= 0 && stoneMeshCorrupted) {
    const donor = readGlb(DONOR_GLB);
    const oldMesh = target.gltf.meshes[stoneMeshIdx];
    const newMeshIdx = appendDonorStoneAsset(target, donor);
    const fixedMesh = target.gltf.meshes.pop();
    target.gltf.meshes[stoneMeshIdx] = fixedMesh;
    // Keep existing material reference to avoid duplicating textures/materials if compatible.
    if (oldMesh?.primitives?.[0]?.material !== undefined && fixedMesh?.primitives?.[0]) {
      fixedMesh.primitives[0].material = oldMesh.primitives[0].material;
    }
    void newMeshIdx;
    writeGlb(TARGET_GLB, target.gltf, target.bin);
    console.log(`Repaired corrupted Ancient_Stones1_Heilongtan mesh ${stoneMeshIdx} in ${TARGET_GLB} with EXT_meshopt_compression`);
  } else {
    const donor = readGlb(DONOR_GLB);
    const meshIdx = appendDonorStoneAsset(target, donor);
    const childIndices: number[] = [];
    for (const ch of parsed.children) {
      const idx = target.gltf.nodes.length;
      target.gltf.nodes.push({
        name: ch.name,
        mesh: meshIdx,
        translation: ch.translation,
        rotation: ch.rotation,
        scale: ch.scale,
      });
      childIndices.push(idx);
    }
    const stoneIdx = target.gltf.nodes.length;
    target.gltf.nodes.push({
      name: 'stone',
      translation: parsed.parentTranslation,
      rotation: parsed.parentRotation,
      scale: parsed.parentScale,
      children: childIndices,
      extras: { hiddenByDefault: true },
    });
    const staticNode = target.gltf.nodes[staticNodeIdx];
    staticNode.children = [...(staticNode.children ?? []), stoneIdx];
    writeGlb(TARGET_GLB, target.gltf, target.bin);
    console.log(`Patched ${TARGET_GLB}: added stone node ${stoneIdx} with ${childIndices.length} children (mesh ${meshIdx})`);
  }

  patchMetaEvents(TARGET_META);
  console.log(`Updated ${TARGET_META} with rectangular halfExtents for events 0, 3, 5`);

  const modJson = JSON.parse(fs.readFileSync(JYX2_MOD_JSON, 'utf8'));
  const sc21 = modJson.scenes.find((s: any) => s.id === '21');
  if (!sc21) throw new Error('Scene 21 not found in public/mods/jyx2.json');
  patchSceneHalfExtents(sc21);
  fs.writeFileSync(JYX2_MOD_JSON, JSON.stringify(modJson, null, 2), 'utf8');
  console.log(`Updated ${JYX2_MOD_JSON} scene 21 halfExtents`);

  if (fs.existsSync(WORKSHOP_DIR)) {
    const wsGlb = path.join(WORKSHOP_DIR, 'assets/jyx2-3d/scenes/jyx2/21_heilongtan.glb');
    const wsMeta = path.join(WORKSHOP_DIR, 'assets/jyx2-3d/scenes/jyx2/21_heilongtan.meta.json');
    const wsScene = path.join(WORKSHOP_DIR, 'scenes/21.scene.json');
    if (fs.existsSync(path.dirname(wsGlb))) {
      fs.copyFileSync(TARGET_GLB, wsGlb);
      fs.copyFileSync(TARGET_META, wsMeta);
      console.log(`Synced GLB & meta to ${WORKSHOP_DIR}`);
    }
    if (fs.existsSync(wsScene)) {
      const ws21 = JSON.parse(fs.readFileSync(wsScene, 'utf8'));
      patchSceneHalfExtents(ws21);
      fs.writeFileSync(wsScene, JSON.stringify(ws21, null, 2) + '\n', 'utf8');
      console.log(`Updated ${wsScene} halfExtents`);
    }
  }
}

main();
