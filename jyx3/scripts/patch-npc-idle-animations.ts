import fs from 'node:fs';
import path from 'node:path';

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
  min?: number[];
  max?: number[];
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
}

interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: Record<string, unknown>;
}

interface GltfSkin {
  inverseBindMatrices?: number;
  joints: number[];
  skeleton?: number;
}

interface GltfAnimationSampler {
  input: number;
  interpolation?: string;
  output: number;
}

interface GltfAnimationChannel {
  sampler: number;
  target: {
    node?: number;
    path: string;
  };
}

interface GltfAnimation {
  name?: string;
  samplers: GltfAnimationSampler[];
  channels: GltfAnimationChannel[];
}

interface GltfJson {
  asset: { version: string; generator?: string };
  buffers?: Array<{ byteLength: number; uri?: string }>;
  bufferViews?: GltfBufferView[];
  accessors?: GltfAccessor[];
  nodes?: GltfNode[];
  skins?: GltfSkin[];
  animations?: GltfAnimation[];
  [key: string]: unknown;
}

interface GlbDoc {
  json: GltfJson;
  bin: Buffer;
}

interface JointSig {
  rot: number[];
  pos: number[];
  ibm: Float32Array;
}

interface TemplateChannelData {
  boneName: string;
  path: 'rotation' | 'translation' | 'scale';
  interpolation: string;
  input: Float32Array;
  inputMin?: number[];
  inputMax?: number[];
  output: Float32Array;
}

interface IdleTemplate {
  kind: 'model' | 'scene';
  source: string;
  clipName: string;
  rig: Map<string, JointSig>;
  animBones: Set<string>;
  channels: TemplateChannelData[];
}

const JYX3_ROOT = process.cwd();
const MODELS_DIR = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d', 'models');
const SCENE_MOD_DIRS = ['jyx2', 'sample', 'xiastart_roguelike'].map((mod) => ({
  mod,
  dir: path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d', 'scenes', mod),
}));
const BAD_SCENE_ANIM_RE = /chair|sit|lay|sleep|die|death|faint|dead|kneel/i;
const COMP_COUNTS: Record<GltfAccessor['type'], number> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16,
};

function readGlb(filePath: string): GlbDoc {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(`Invalid GLB header: ${filePath}`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) {
    throw new Error(`Invalid JSON chunk in GLB: ${filePath}`);
  }
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8')) as GltfJson;
  const binHeaderOffset = 20 + jsonLen;
  let bin: Buffer = Buffer.alloc(0);
  if (binHeaderOffset + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binHeaderOffset);
    const binType = buf.readUInt32LE(binHeaderOffset + 4);
    if (binType === 0x004e4942) {
      bin = buf.slice(binHeaderOffset + 8, binHeaderOffset + 8 + binLen);
    }
  }
  return { json, bin };
}

function writeGlb(filePath: string, json: GltfJson, binChunks: Buffer[]): number {
  const rawBin = Buffer.concat(binChunks);
  const binPad = (4 - (rawBin.length % 4)) % 4;
  const paddedBin = binPad > 0 ? Buffer.concat([rawBin, Buffer.alloc(binPad, 0)]) : rawBin;

  if (!json.buffers || json.buffers.length === 0) {
    json.buffers = [{ byteLength: paddedBin.length }];
  } else {
    json.buffers[0].byteLength = paddedBin.length;
  }

  const rawJson = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (rawJson.length % 4)) % 4;
  const paddedJson = jsonPad > 0 ? Buffer.concat([rawJson, Buffer.alloc(jsonPad, 0x20)]) : rawJson;

  const totalLen = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
  const out = Buffer.allocUnsafe(totalLen);
  out.writeUInt32LE(0x46546c67, 0); // glTF
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(paddedJson.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // JSON
  paddedJson.copy(out, 20);
  const binOff = 20 + paddedJson.length;
  out.writeUInt32LE(paddedBin.length, binOff);
  out.writeUInt32LE(0x004e4942, binOff + 4); // BIN\0
  paddedBin.copy(out, binOff + 8);

  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, out);
  fs.renameSync(tmpPath, filePath);
  return totalLen;
}

function readFloatAccessor(doc: GlbDoc, accIdx: number): Float32Array {
  const acc = doc.json.accessors?.[accIdx];
  if (!acc || acc.bufferView === undefined) {
    throw new Error(`Missing accessor[${accIdx}] or bufferView`);
  }
  if (acc.componentType !== 5126) {
    throw new Error(`Expected FLOAT (5126) accessor at index ${accIdx}, got ${acc.componentType}`);
  }
  const bv = doc.json.bufferViews?.[acc.bufferView];
  if (!bv) throw new Error(`Missing bufferView[${acc.bufferView}]`);
  const comps = COMP_COUNTS[acc.type];
  const byteOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const stride = bv.byteStride ?? comps * 4;
  const result = new Float32Array(acc.count * comps);
  if (stride === comps * 4) {
    for (let i = 0; i < acc.count * comps; i++) {
      result[i] = doc.bin.readFloatLE(byteOffset + i * 4);
    }
  } else {
    for (let c = 0; c < acc.count; c++) {
      const base = byteOffset + c * stride;
      for (let k = 0; k < comps; k++) {
        result[c * comps + k] = doc.bin.readFloatLE(base + k * 4);
      }
    }
  }
  return result;
}

function buildRigSig(doc: GlbDoc, skinIdx: number): Map<string, JointSig> {
  const sk = doc.json.skins?.[skinIdx];
  const nodes = doc.json.nodes ?? [];
  const map = new Map<string, JointSig>();
  if (!sk) return map;
  const ibm =
    sk.inverseBindMatrices !== undefined ? readFloatAccessor(doc, sk.inverseBindMatrices) : null;
  sk.joints.forEach((ni, j) => {
    const n = nodes[ni];
    if (!n?.name) return;
    const mat = new Float32Array(16);
    if (ibm) {
      mat.set(ibm.subarray(j * 16, j * 16 + 16));
    } else {
      mat[0] = mat[5] = mat[10] = mat[15] = 1;
    }
    map.set(n.name, {
      rot: n.rotation ?? [0, 0, 0, 1],
      pos: n.translation ?? [0, 0, 0],
      ibm: mat,
    });
  });
  return map;
}

function extractChannels(doc: GlbDoc, anim: GltfAnimation): TemplateChannelData[] {
  const nodes = doc.json.nodes ?? [];
  const channels: TemplateChannelData[] = [];
  for (const ch of anim.channels) {
    if (ch.target.node === undefined) continue;
    const pathName = ch.target.path;
    if (pathName !== 'rotation' && pathName !== 'translation' && pathName !== 'scale') continue;
    const boneName = nodes[ch.target.node]?.name;
    if (!boneName) continue;
    const sampler = anim.samplers[ch.sampler];
    if (!sampler) continue;
    const inputAcc = doc.json.accessors?.[sampler.input];
    const input = readFloatAccessor(doc, sampler.input);
    const output = readFloatAccessor(doc, sampler.output);
    channels.push({
      boneName,
      path: pathName,
      interpolation: sampler.interpolation ?? 'LINEAR',
      input,
      inputMin: inputAcc?.min ? [...inputAcc.min] : [input[0] ?? 0],
      inputMax: inputAcc?.max ? [...inputAcc.max] : [input[input.length - 1] ?? 0],
      output,
    });
  }
  return channels;
}

function compareRig(
  sceneRig: Map<string, JointSig>,
  tplRig: Map<string, JointSig>
): { matched: number; maxIbmDiff: number; maxRotDiff: number } {
  let matched = 0;
  let maxIbmDiff = 0;
  let maxRotDiff = 0;
  for (const [name, sj] of sceneRig.entries()) {
    const tj = tplRig.get(name);
    if (!tj) continue;
    matched++;
    for (let k = 0; k < 16; k++) {
      const d = Math.abs(sj.ibm[k] - tj.ibm[k]);
      if (d > maxIbmDiff) maxIbmDiff = d;
    }
    const dot = Math.abs(
      sj.rot[0] * tj.rot[0] +
        sj.rot[1] * tj.rot[1] +
        sj.rot[2] * tj.rot[2] +
        sj.rot[3] * tj.rot[3]
    );
    const rd = 1 - Math.min(1, dot);
    if (rd > maxRotDiff) maxRotDiff = rd;
  }
  return { matched, maxIbmDiff, maxRotDiff };
}

function collectTemplates(): IdleTemplate[] {
  const templates: IdleTemplate[] = [];

  for (const f of fs.readdirSync(MODELS_DIR).filter((x) => x.endsWith('.glb')).sort()) {
    const doc = readGlb(path.join(MODELS_DIR, f));
    const anims = doc.json.animations ?? [];
    const idle = anims.find((a) => a.name === 'Idle') ?? anims[0];
    if (!idle || !doc.json.skins?.length) continue;
    const channels = extractChannels(doc, idle);
    const animBones = new Set(channels.map((c) => c.boneName));
    for (let si = 0; si < doc.json.skins.length; si++) {
      templates.push({
        kind: 'model',
        source: `models/${f}`,
        clipName: idle.name ?? 'Idle',
        rig: buildRigSig(doc, si),
        animBones,
        channels,
      });
    }
  }

  for (const { mod, dir } of SCENE_MOD_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.glb')).sort()) {
      const doc = readGlb(path.join(dir, f));
      const anims = doc.json.animations ?? [];
      const skins = doc.json.skins ?? [];
      const nodes = doc.json.nodes ?? [];
      if (!anims.length || !skins.length) continue;

      const nodeToAnim = new Map<number, GltfAnimation>();
      for (const a of anims) {
        if (BAD_SCENE_ANIM_RE.test(a.name ?? '')) continue;
        for (const ch of a.channels) {
          if (ch.target.node !== undefined) {
            nodeToAnim.set(ch.target.node, a);
          }
        }
      }

      const seenKeys = new Set<string>();
      for (let si = 0; si < skins.length; si++) {
        const sk = skins[si];
        const anim = sk.joints.map((j) => nodeToAnim.get(j)).find(Boolean);
        if (!anim) continue;
        const channels = extractChannels(doc, anim);
        const animBones = new Set(channels.map((c) => c.boneName));
        const key = `${(anim.name ?? '').replace(/^npc_\d+_/, '')}|${sk.joints.length}|${nodes[sk.joints[0]]?.name ?? ''}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        templates.push({
          kind: 'scene',
          source: `scenes/${mod}/${f}#${anim.name ?? 'clip'}`,
          clipName: anim.name ?? 'Idle',
          rig: buildRigSig(doc, si),
          animBones,
          channels,
        });
      }
    }
  }

  return templates;
}

function buildIsolatedNpcBoneMap(nodes: GltfNode[], sk: GltfSkin): Map<string, number> {
  const map = new Map<string, number>();
  const visited = new Set<number>();
  const stack = [...sk.joints];
  while (stack.length > 0) {
    const ni = stack.pop()!;
    if (visited.has(ni)) continue;
    visited.add(ni);
    const n = nodes[ni];
    if (!n) continue;
    if (n.name && n.mesh === undefined && n.skin === undefined && !map.has(n.name)) {
      map.set(n.name, ni);
    }
    for (const child of n.children ?? []) {
      stack.push(child);
    }
  }
  return map;
}

function main(): void {
  const templates = collectTemplates();
  console.log(`[patch-npc-idle] Loaded ${templates.length} animation templates.`);

  let patchedScenes = 0;
  let patchedSkins = 0;
  let skippedExisting = 0;
  let totalByteDelta = 0;

  for (const { mod, dir } of SCENE_MOD_DIRS) {
    if (!fs.existsSync(dir)) continue;
    const sceneFiles = fs.readdirSync(dir).filter((x) => x.endsWith('.glb')).sort();
    for (const f of sceneFiles) {
      const fullPath = path.join(dir, f);
    const origBytes = fs.statSync(fullPath).size;
    const doc = readGlb(fullPath);
    const nodes = doc.json.nodes ?? [];
    const skins = doc.json.skins ?? [];
    if (skins.length === 0) continue;

    if (!doc.json.animations) doc.json.animations = [];
    if (!doc.json.bufferViews) doc.json.bufferViews = [];
    if (!doc.json.accessors) doc.json.accessors = [];

    const animatedNodes = new Set<number>();
    for (const anim of doc.json.animations) {
      for (const ch of anim.channels) {
        if (ch.target.node !== undefined) animatedNodes.add(ch.target.node);
      }
    }

    const parentMap = new Map<number, number>();
    nodes.forEach((n, idx) => {
      for (const c of n.children ?? []) parentMap.set(c, idx);
    });

    const binChunks: Buffer[] = [doc.bin];
    let currentBinLen = doc.bin.length;
    const initPad = (4 - (currentBinLen % 4)) % 4;
    if (initPad > 0) {
      binChunks.push(Buffer.alloc(initPad, 0));
      currentBinLen += initPad;
    }

    const appendFloatAccessor = (
      arr: Float32Array,
      type: 'SCALAR' | 'VEC3' | 'VEC4',
      min?: number[],
      max?: number[]
    ): number => {
      const pad = (4 - (currentBinLen % 4)) % 4;
      if (pad > 0) {
        binChunks.push(Buffer.alloc(pad, 0));
        currentBinLen += pad;
      }
      const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
      const byteOffset = currentBinLen;
      binChunks.push(buf);
      currentBinLen += buf.length;

      const bvIdx = doc.json.bufferViews!.length;
      doc.json.bufferViews!.push({
        buffer: 0,
        byteOffset,
        byteLength: buf.length,
      });

      const accIdx = doc.json.accessors!.length;
      const comps = COMP_COUNTS[type];
      const acc: GltfAccessor = {
        bufferView: bvIdx,
        componentType: 5126,
        count: arr.length / comps,
        type,
      };
      if (min) acc.min = min;
      if (max) acc.max = max;
      doc.json.accessors!.push(acc);
      return accIdx;
    };

    // Deduplicate identical template channel binary buffers within this scene GLB
    const samplerAccCache = new Map<string, { inAcc: number; outAcc: number }>();
    let sceneAddedAnims = 0;

    for (let si = 0; si < skins.length; si++) {
      const sk = skins[si];
      if (sk.joints.some((j) => animatedNodes.has(j))) {
        skippedExisting++;
        continue;
      }

      const ownerMeshIdx = nodes.findIndex((n) => n.skin === si);
      const parentIdx = ownerMeshIdx >= 0 ? (parentMap.get(ownerMeshIdx) ?? ownerMeshIdx) : -1;
      const rootName = parentIdx >= 0 ? (nodes[parentIdx]?.name ?? '?') : '?';

      // Skip non-NPC prop Doll_1 and 3-bone secondary hat/tassel sub-meshes
      if (rootName === 'Doll_1') continue;
      if (
        sk.joints.length <= 4 &&
        sk.joints.every((j) => /^Bone\d+$/.test(nodes[j]?.name ?? ''))
      ) {
        continue;
      }

      const sRig = buildRigSig(doc, si);
      let best: { tpl: IdleTemplate; maxIbmDiff: number; score: number } | null = null;

      for (const tpl of templates) {
        let animHit = 0;
        for (const b of tpl.animBones) {
          if (sRig.has(b)) animHit++;
        }
        if (animHit < Math.min(3, sRig.size)) continue;
        const cmp = compareRig(sRig, tpl.rig);
        if (cmp.matched < Math.min(3, sRig.size)) continue;

        const score =
          (cmp.maxIbmDiff < 0.005 ? 200000 : 0) +
          (tpl.kind === 'model' ? 5000 : 0) +
          (cmp.maxRotDiff < 0.005 ? 10000 : 0) +
          animHit * 10 -
          cmp.maxIbmDiff * 100 -
          cmp.maxRotDiff * 1000;

        if (!best || score > best.score) {
          best = { tpl, maxIbmDiff: cmp.maxIbmDiff, score };
        }
      }

      if (!best) continue;

      const copyTranslation = best.maxIbmDiff < 0.005;
      const npcBoneMap = buildIsolatedNpcBoneMap(nodes, sk);
      const samplers: GltfAnimationSampler[] = [];
      const channels: GltfAnimationChannel[] = [];

      best.tpl.channels.forEach((chData, chIdx) => {
        if (chData.path === 'translation' && !copyTranslation) return;
        const targetNode = npcBoneMap.get(chData.boneName);
        if (targetNode === undefined) return;

        const cacheKey = `${best!.tpl.source}|${chIdx}`;
        let cached = samplerAccCache.get(cacheKey);
        if (!cached) {
          const inAcc = appendFloatAccessor(
            chData.input,
            'SCALAR',
            chData.inputMin,
            chData.inputMax
          );
          const outType =
            chData.path === 'rotation' ? 'VEC4' : 'VEC3';
          const outAcc = appendFloatAccessor(chData.output, outType);
          cached = { inAcc, outAcc };
          samplerAccCache.set(cacheKey, cached);
        }

        const samplerIdx = samplers.length;
        samplers.push({
          input: cached.inAcc,
          interpolation: chData.interpolation,
          output: cached.outAcc,
        });
        channels.push({
          sampler: samplerIdx,
          target: {
            node: targetNode,
            path: chData.path,
          },
        });
        animatedNodes.add(targetNode);
      });

      if (channels.length > 0) {
        const cleanClip = best.tpl.clipName.replace(/[^A-Za-z0-9_-]/g, '_');
        const tagIdx = ownerMeshIdx >= 0 ? ownerMeshIdx : si;
        doc.json.animations.push({
          name: `npc_idle_${tagIdx}_${cleanClip}`,
          samplers,
          channels,
        });
        sceneAddedAnims++;
        patchedSkins++;
      }
    }

      if (sceneAddedAnims > 0) {
        const nextBytes = writeGlb(fullPath, doc.json, binChunks);
        const delta = nextBytes - origBytes;
        totalByteDelta += delta;
        patchedScenes++;
        console.log(
          `  patched ${mod}/${f}: +${sceneAddedAnims} NPC idle anim(s) (+${(delta / 1024).toFixed(1)} KB)`
        );
      }
    }
  }

  console.log(
    `[patch-npc-idle] Done. Patched ${patchedSkins} skins across ${patchedScenes} scenes (skipped ${skippedExisting} already animated; total +${(totalByteDelta / 1024).toFixed(1)} KB).`
  );
}

main();
