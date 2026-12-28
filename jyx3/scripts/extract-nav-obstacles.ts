import fs from 'node:fs';
import path from 'node:path';
import type { Jyx2NavObstacleMeta } from '../src/engine/core/types';

const JYX3_ROOT = process.cwd();
const JYX2_ASSETS_DIR = path.resolve(JYX3_ROOT, '..', 'jyx2', 'Assets');
const MOD_TARGETS = [
  { modFolder: 'JYX2', modKey: 'jyx2', jsonFile: 'jyx2.json' },
  { modFolder: 'SAMPLE', modKey: 'sample', jsonFile: 'sample.json' },
  { modFolder: 'xiastart_roguelike', modKey: 'xiastart_roguelike', jsonFile: 'roguelike.json' },
];

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

interface ParsedTransform {
  id: string;
  gid?: string;
  fatherId?: string;
  pos: Vec3;
  rot: Quat;
  scl: Vec3;
  prefabInstId?: string;
  corrObjId?: string;
  corrGuid?: string;
  stripped: boolean;
}

interface ParsedGameObject {
  id: string;
  name: string;
  active: boolean;
  prefabInstId?: string;
  corrObjId?: string;
  corrGuid?: string;
  stripped: boolean;
}

interface ParsedPrefabInstance {
  id: string;
  parentTfId?: string;
  sourceGuid?: string;
  removedComponents: string[];
  modifications: Array<{
    targetFileId: string;
    propertyPath: string;
    value: string;
  }>;
}

interface ParsedObstacle {
  id: string;
  gid: string;
  enabled: boolean;
  shape: number;
  carve: boolean;
  extents: Vec3;
  center: Vec3;
}

interface ParsedUnityYaml {
  gameObjects: Map<string, ParsedGameObject>;
  transforms: Map<string, ParsedTransform>;
  tfByGo: Map<string, ParsedTransform>;
  prefabInstances: Map<string, ParsedPrefabInstance>;
  obstacles: ParsedObstacle[];
}

function parseVec3(body: string, key: string, fallback: Vec3): Vec3 {
  const re = new RegExp(`${key}:\\s*\\{x:\\s*([^,]+),\\s*y:\\s*([^,]+),\\s*z:\\s*([^}]+)\\}`);
  const m = re.exec(body);
  if (!m) return [...fallback] as Vec3;
  return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0];
}

function parseQuat(body: string, key: string, fallback: Quat): Quat {
  const re = new RegExp(
    `${key}:\\s*\\{x:\\s*([^,]+),\\s*y:\\s*([^,]+),\\s*z:\\s*([^,]+),\\s*w:\\s*([^}]+)\\}`
  );
  const m = re.exec(body);
  if (!m) return [...fallback] as Quat;
  return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0, Number(m[4]) || 1];
}

function decodeUnityYamlString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed
        .slice(1, -1)
        .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseUnityYaml(filePath: string): ParsedUnityYaml {
  const txt = fs.readFileSync(filePath, 'utf8');
  const docs = txt.split(/^--- !u!/m);
  const gameObjects = new Map<string, ParsedGameObject>();
  const transforms = new Map<string, ParsedTransform>();
  const tfByGo = new Map<string, ParsedTransform>();
  const prefabInstances = new Map<string, ParsedPrefabInstance>();
  const obstacles: ParsedObstacle[] = [];

  for (const d of docs) {
    const hm = /^(\d+)\s+&(-?\d+)( stripped)?\r?\n(\w+):/.exec(d);
    if (!hm) continue;
    const [, , id, strippedTag, type] = hm;
    const stripped = Boolean(strippedTag);

    const piId = /m_PrefabInstance:\s*\{fileID:\s*(-?\d+)\}/.exec(d)?.[1];
    const corrM = /m_CorrespondingSourceObject:\s*\{fileID:\s*(-?\d+)(?:,\s*guid:\s*([a-f0-9]+))?/.exec(d);

    if (type === 'GameObject') {
      const name = decodeUnityYamlString(/m_Name:\s*(.*)/.exec(d)?.[1] ?? '');
      const active = (/m_IsActive:\s*(\d)/.exec(d)?.[1] ?? '1') === '1';
      gameObjects.set(id, {
        id,
        name,
        active,
        prefabInstId: piId,
        corrObjId: corrM?.[1],
        corrGuid: corrM?.[2],
        stripped,
      });
    } else if (type === 'Transform') {
      const gid = /m_GameObject:\s*\{fileID:\s*(-?\d+)\}/.exec(d)?.[1];
      const fatherId = /m_Father:\s*\{fileID:\s*(-?\d+)\}/.exec(d)?.[1];
      const tf: ParsedTransform = {
        id,
        gid,
        fatherId: fatherId && fatherId !== '0' ? fatherId : undefined,
        pos: parseVec3(d, 'm_LocalPosition', [0, 0, 0]),
        rot: parseQuat(d, 'm_LocalRotation', [0, 0, 0, 1]),
        scl: parseVec3(d, 'm_LocalScale', [1, 1, 1]),
        prefabInstId: piId,
        corrObjId: corrM?.[1],
        corrGuid: corrM?.[2],
        stripped,
      };
      transforms.set(id, tf);
      if (gid) tfByGo.set(gid, tf);
    } else if (type === 'PrefabInstance') {
      const parentTfId = /m_TransformParent:\s*\{fileID:\s*(-?\d+)\}/.exec(d)?.[1];
      const sourceGuid = /m_SourcePrefab:\s*\{[^}]*guid:\s*([a-f0-9]+)/.exec(d)?.[1];
      const modifications: ParsedPrefabInstance['modifications'] = [];
      const modRe =
        /- target:\s*\{fileID:\s*(-?\d+)[^}]*\}\r?\n\s*propertyPath:\s*(.+)\r?\n\s*value:\s*(.*)/g;
      for (const m of d.matchAll(modRe)) {
        modifications.push({
          targetFileId: m[1],
          propertyPath: m[2].trim(),
          value: m[3].trim(),
        });
      }
      const removedComponents: string[] = [];
      const remBlock = /m_RemovedComponents:\s*([\s\S]*?)(?:\r?\n\s*m_SourcePrefab:|$)/.exec(d)?.[1] ?? '';
      for (const rm of remBlock.matchAll(/fileID:\s*(-?\d+)/g)) {
        removedComponents.push(rm[1]);
      }
      prefabInstances.set(id, {
        id,
        parentTfId: parentTfId && parentTfId !== '0' ? parentTfId : undefined,
        sourceGuid,
        removedComponents,
        modifications,
      });
    } else if (type === 'NavMeshObstacle') {
      const gid = /m_GameObject:\s*\{fileID:\s*(-?\d+)\}/.exec(d)?.[1];
      if (!gid) continue;
      const enabled = (/m_Enabled:\s*(\d)/.exec(d)?.[1] ?? '1') === '1';
      const carve = (/m_Carve:\s*(\d)/.exec(d)?.[1] ?? '0') === '1';
      const shape = Number(/m_Shape:\s*(\d)/.exec(d)?.[1] ?? '0');
      const extents = parseVec3(d, 'm_Extents', [0.5, 0.5, 0.5]);
      const center = parseVec3(d, 'm_Center', [0, 0, 0]);
      obstacles.push({ id, gid, enabled, carve, shape, extents, center });
    }
  }

  return { gameObjects, transforms, tfByGo, prefabInstances, obstacles };
}

// Column-major 4x4 matrix from Unity T * R * S
function makeTrsMatrix(pos: Vec3, q: Quat, scl: Vec3): Float64Array {
  const [x, y, z, w] = q;
  const x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  const xx = x * x2,
    xy = x * y2,
    xz = x * z2;
  const yy = y * y2,
    yz = y * z2,
    zz = z * z2;
  const wx = w * x2,
    wy = w * y2,
    wz = w * z2;

  const [sx, sy, sz] = scl;
  const m = new Float64Array(16);
  m[0] = (1 - (yy + zz)) * sx;
  m[1] = (xy + wz) * sx;
  m[2] = (xz - wy) * sx;
  m[3] = 0;

  m[4] = (xy - wz) * sy;
  m[5] = (1 - (xx + zz)) * sy;
  m[6] = (yz + wx) * sy;
  m[7] = 0;

  m[8] = (xz + wy) * sz;
  m[9] = (yz - wx) * sz;
  m[10] = (1 - (xx + yy)) * sz;
  m[11] = 0;

  m[12] = pos[0];
  m[13] = pos[1];
  m[14] = pos[2];
  m[15] = 1;
  return m;
}

function mulMat4(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function transformPoint(m: Float64Array, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

function transformVector(m: Float64Array, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
  ];
}

function buildPrefabGuidIndex(dir: string, out = new Map<string, string>()): Map<string, string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'Library' || entry.name === 'Temp' || entry.name === 'obj') continue;
      buildPrefabGuidIndex(p, out);
    } else if (entry.name.endsWith('.prefab.meta')) {
      const txt = fs.readFileSync(p, 'utf8');
      const gm = /guid:\s*([a-f0-9]+)/.exec(txt);
      if (gm) {
        out.set(gm[1], p.slice(0, -'.meta'.length));
      }
    }
  }
  return out;
}

function rnd(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function main(): void {
  const prefabIndex = buildPrefabGuidIndex(JYX2_ASSETS_DIR);
  const parsedPrefabs = new Map<string, ParsedUnityYaml>();
  const getPrefab = (guid?: string): ParsedUnityYaml | null => {
    if (!guid) return null;
    if (!parsedPrefabs.has(guid)) {
      const p = prefabIndex.get(guid);
      if (!p || !fs.existsSync(p)) return null;
      parsedPrefabs.set(guid, parseUnityYaml(p));
    }
    return parsedPrefabs.get(guid)!;
  };

  let updatedScenes = 0;
  let totalObstacles = 0;
  let blockedSpawns = 0;

  for (const target of MOD_TARGETS) {
    const metaDir = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d', 'scenes', target.modKey);
    const modJsonPath = path.join(JYX3_ROOT, 'public', 'mods', target.jsonFile);
    if (!fs.existsSync(metaDir)) continue;

    const modData = fs.existsSync(modJsonPath)
      ? (JSON.parse(fs.readFileSync(modJsonPath, 'utf8')) as {
          scenes: Array<{
            id: string;
            unitySceneName?: string;
            name: string;
            spawnPoint: { x: number; y: number; z: number };
          }>;
        })
      : { scenes: [] };

    for (const subDir of ['GameMaps', 'BattlesMaps']) {
      const mapsDir = path.join(JYX2_ASSETS_DIR, 'Mods', target.modFolder, 'Maps', subDir);
      if (!fs.existsSync(mapsDir)) continue;
      const sceneFiles = fs.readdirSync(mapsDir).filter((f) => f.endsWith('.unity')).sort();
      for (const unityFile of sceneFiles) {
        const sceneName = unityFile.replace(/\.unity$/i, '');
        const metaPath = path.join(metaDir, `${sceneName}.meta.json`);
        if (!fs.existsSync(metaPath)) continue;

        const unityData = parseUnityYaml(path.join(mapsDir, unityFile));
    const carvingObs = unityData.obstacles.filter((o) => o.enabled && o.carve);

    const extracted: Jyx2NavObstacleMeta[] = [];

    for (const obs of carvingObs) {
      const go = unityData.gameObjects.get(obs.gid);
      if (!go) continue;

      const pi = go.prefabInstId ? unityData.prefabInstances.get(go.prefabInstId) : undefined;
      const prefabYaml = pi ? getPrefab(pi.sourceGuid ?? go.corrGuid) : null;

      // Resolve own name, active state, local TRS, and parent transform chain
      let curGoName = go.name;
      let curActive = go.active;
      let curTf = unityData.tfByGo.get(obs.gid);
      let pos: Vec3 = curTf ? [...curTf.pos] : [0, 0, 0];
      let rot: Quat = curTf ? [...curTf.rot] : [0, 0, 0, 1];
      let scl: Vec3 = curTf ? [...curTf.scl] : [1, 1, 1];
      let parentTfId: string | undefined = curTf?.fatherId;

      const applyMods = (
        mods: ParsedPrefabInstance['modifications'],
        targetGoId?: string,
        targetTfId?: string
      ) => {
        for (const mod of mods) {
          if (mod.targetFileId === targetGoId) {
            if (mod.propertyPath === 'm_Name') curGoName = decodeUnityYamlString(mod.value);
            else if (mod.propertyPath === 'm_IsActive') curActive = mod.value !== '0';
          } else if (mod.targetFileId === targetTfId) {
            const v = Number(mod.value);
            if (!Number.isFinite(v)) continue;
            if (mod.propertyPath === 'm_LocalPosition.x') pos[0] = v;
            else if (mod.propertyPath === 'm_LocalPosition.y') pos[1] = v;
            else if (mod.propertyPath === 'm_LocalPosition.z') pos[2] = v;
            else if (mod.propertyPath === 'm_LocalRotation.x') rot[0] = v;
            else if (mod.propertyPath === 'm_LocalRotation.y') rot[1] = v;
            else if (mod.propertyPath === 'm_LocalRotation.z') rot[2] = v;
            else if (mod.propertyPath === 'm_LocalRotation.w') rot[3] = v;
            else if (mod.propertyPath === 'm_LocalScale.x') scl[0] = v;
            else if (mod.propertyPath === 'm_LocalScale.y') scl[1] = v;
            else if (mod.propertyPath === 'm_LocalScale.z') scl[2] = v;
          }
        }
      };

      const chain: Array<{ name: string; active: boolean; pos: Vec3; rot: Quat; scl: Vec3 }> = [];

      if (go.stripped && pi) {
        const srcGo = prefabYaml && go.corrObjId ? prefabYaml.gameObjects.get(go.corrObjId) : undefined;
        let srcTf = prefabYaml && go.corrObjId ? prefabYaml.tfByGo.get(go.corrObjId) : undefined;
        const guessTfId =
          srcTf?.id ??
          curTf?.corrObjId ??
          (go.corrObjId && /^\d+$/.test(go.corrObjId)
            ? String(Number(go.corrObjId) + 300000)
            : undefined);
        if (srcGo) {
          curGoName = srcGo.name;
          curActive = srcGo.active;
        }
        if (srcTf) {
          pos = [...srcTf.pos];
          rot = [...srcTf.rot];
          scl = [...srcTf.scl];
        }
        applyMods(pi.modifications, srcGo?.id ?? go.corrObjId, guessTfId);
        chain.push({ name: curGoName || `go_${obs.gid}`, active: curActive, pos, rot, scl });

        // Walk up internal prefab parents if prefab YAML exists
        let pSrcTf = srcTf?.fatherId && prefabYaml ? prefabYaml.transforms.get(srcTf.fatherId) : undefined;
        let guard = 0;
        while (pSrcTf && prefabYaml && guard++ < 20) {
          const pSrcGo = pSrcTf.gid ? prefabYaml.gameObjects.get(pSrcTf.gid) : undefined;
          let pName = pSrcGo?.name ?? '';
          let pAct = pSrcGo?.active ?? true;
          const pPos: Vec3 = [...pSrcTf.pos];
          const pRot: Quat = [...pSrcTf.rot];
          const pScl: Vec3 = [...pSrcTf.scl];
          for (const mod of pi.modifications) {
            if (mod.targetFileId === pSrcGo?.id) {
              if (mod.propertyPath === 'm_Name') pName = decodeUnityYamlString(mod.value);
              else if (mod.propertyPath === 'm_IsActive') pAct = mod.value !== '0';
            } else if (mod.targetFileId === pSrcTf.id) {
              const v = Number(mod.value);
              if (!Number.isFinite(v)) continue;
              if (mod.propertyPath === 'm_LocalPosition.x') pPos[0] = v;
              else if (mod.propertyPath === 'm_LocalPosition.y') pPos[1] = v;
              else if (mod.propertyPath === 'm_LocalPosition.z') pPos[2] = v;
              else if (mod.propertyPath === 'm_LocalRotation.x') pRot[0] = v;
              else if (mod.propertyPath === 'm_LocalRotation.y') pRot[1] = v;
              else if (mod.propertyPath === 'm_LocalRotation.z') pRot[2] = v;
              else if (mod.propertyPath === 'm_LocalRotation.w') pRot[3] = v;
              else if (mod.propertyPath === 'm_LocalScale.x') pScl[0] = v;
              else if (mod.propertyPath === 'm_LocalScale.y') pScl[1] = v;
              else if (mod.propertyPath === 'm_LocalScale.z') pScl[2] = v;
            }
          }
          chain.unshift({ name: pName, active: pAct, pos: pPos, rot: pRot, scl: pScl });
          pSrcTf = pSrcTf.fatherId ? prefabYaml.transforms.get(pSrcTf.fatherId) : undefined;
        }
        parentTfId = pi.parentTfId ?? curTf?.fatherId;
      } else {
        chain.push({ name: curGoName || `go_${obs.gid}`, active: curActive, pos, rot, scl });
      }

      // Walk scene Transform ancestors
      let curSceneTf = parentTfId ? unityData.transforms.get(parentTfId) : undefined;
      let guard = 0;
      while (curSceneTf && guard++ < 24) {
        const sg = curSceneTf.gid ? unityData.gameObjects.get(curSceneTf.gid) : undefined;
        let sName = sg?.name ?? '';
        let sAct = sg?.active ?? true;
        const sPos: Vec3 = [...curSceneTf.pos];
        const sRot: Quat = [...curSceneTf.rot];
        const sScl: Vec3 = [...curSceneTf.scl];

        if (curSceneTf.stripped && curSceneTf.prefabInstId) {
          const spi = unityData.prefabInstances.get(curSceneTf.prefabInstId);
          const spf = spi ? getPrefab(spi.sourceGuid ?? curSceneTf.corrGuid) : null;
          const origTf = spf && curSceneTf.corrObjId ? spf.transforms.get(curSceneTf.corrObjId) : undefined;
          const origGo = origTf?.gid && spf ? spf.gameObjects.get(origTf.gid) : undefined;
          if (origGo) {
            sName = origGo.name;
            sAct = origGo.active;
          }
          if (origTf) {
            sPos[0] = origTf.pos[0]; sPos[1] = origTf.pos[1]; sPos[2] = origTf.pos[2];
            sRot[0] = origTf.rot[0]; sRot[1] = origTf.rot[1]; sRot[2] = origTf.rot[2]; sRot[3] = origTf.rot[3];
            sScl[0] = origTf.scl[0]; sScl[1] = origTf.scl[1]; sScl[2] = origTf.scl[2];
          }
          if (spi) {
            for (const mod of spi.modifications) {
              if (origGo && mod.targetFileId === origGo.id) {
                if (mod.propertyPath === 'm_Name') sName = decodeUnityYamlString(mod.value);
                else if (mod.propertyPath === 'm_IsActive') sAct = mod.value !== '0';
              } else if (origTf && mod.targetFileId === origTf.id) {
                const v = Number(mod.value);
                if (!Number.isFinite(v)) continue;
                if (mod.propertyPath === 'm_LocalPosition.x') sPos[0] = v;
                else if (mod.propertyPath === 'm_LocalPosition.y') sPos[1] = v;
                else if (mod.propertyPath === 'm_LocalPosition.z') sPos[2] = v;
                else if (mod.propertyPath === 'm_LocalRotation.x') sRot[0] = v;
                else if (mod.propertyPath === 'm_LocalRotation.y') sRot[1] = v;
                else if (mod.propertyPath === 'm_LocalRotation.z') sRot[2] = v;
                else if (mod.propertyPath === 'm_LocalRotation.w') sRot[3] = v;
                else if (mod.propertyPath === 'm_LocalScale.x') sScl[0] = v;
                else if (mod.propertyPath === 'm_LocalScale.y') sScl[1] = v;
                else if (mod.propertyPath === 'm_LocalScale.z') sScl[2] = v;
              }
            }
          }
          curSceneTf = spi?.parentTfId ? unityData.transforms.get(spi.parentTfId) : undefined;
        } else {
          curSceneTf = curSceneTf.fatherId ? unityData.transforms.get(curSceneTf.fatherId) : undefined;
        }
        chain.unshift({ name: sName, active: sAct, pos: sPos, rot: sRot, scl: sScl });
      }

      let worldMat = makeTrsMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
      let activeByDefault = true;
      const pathParts: string[] = [];
      for (const link of chain) {
        worldMat = mulMat4(worldMat, makeTrsMatrix(link.pos, link.rot, link.scl));
        if (!link.active) activeByDefault = false;
        if (link.name) pathParts.push(link.name);
      }

      const wcUnity = transformPoint(worldMat, obs.center);
      const exUnity = transformVector(worldMat, [obs.extents[0], 0, 0]);
      const eyUnity = transformVector(worldMat, [0, obs.extents[1], 0]);
      const ezUnity = transformVector(worldMat, [0, 0, obs.extents[2]]);

      // Convert Unity -> glTF/Three.js (-x, y, z)
      const wc: Vec3 = [-wcUnity[0], wcUnity[1], wcUnity[2]];
      const ex: Vec3 = [-exUnity[0], exUnity[1], exUnity[2]];
      const ey: Vec3 = [-eyUnity[0], eyUnity[1], eyUnity[2]];
      const ez: Vec3 = [-ezUnity[0], ezUnity[1], ezUnity[2]];
      const hy = Math.abs(ex[1]) + Math.abs(ey[1]) + Math.abs(ez[1]);

      let axisX: [number, number] = [1, 0];
      let axisZ: [number, number] = [0, 1];
      let hx = 0;
      let hz = 0;
      if (obs.shape === 1) {
        const candidates = [ex, ey, ez]
          .map((v) => ({ v, len: Math.hypot(v[0], v[2]) }))
          .sort((a, b) => b.len - a.len);
        hx = candidates[0].len;
        hz = candidates[1].len;
        if (hx > 1e-4) axisX = [candidates[0].v[0] / hx, candidates[0].v[2] / hx];
        if (hz > 1e-4) axisZ = [candidates[1].v[0] / hz, candidates[1].v[2] / hz];
      } else {
        const r = Math.max(Math.hypot(ex[0], ex[2]), Math.hypot(ez[0], ez[2]));
        hx = r;
        hz = r;
      }

      extracted.push({
        nodePath: pathParts.join('/'),
        shape: obs.shape === 1 ? 'box' : 'capsule',
        carve: true,
        activeByDefault,
        center: [rnd(wc[0]), rnd(wc[1]), rnd(wc[2])],
        halfExtents: [rnd(hx), rnd(hy), rnd(hz)],
        axisX: [rnd(axisX[0]), rnd(axisX[1])],
        axisZ: [rnd(axisZ[0]), rnd(axisZ[1])],
      });
    }

    // Also extract NavMeshObstacles inherited from PrefabInstances (with scene-level overrides)
    const extractedPaths = new Set(extracted.map((e) => e.nodePath));
    for (const pi of unityData.prefabInstances.values()) {
      const prefabYaml = getPrefab(pi.sourceGuid);
      if (!prefabYaml || prefabYaml.obstacles.length === 0) continue;
      for (const pObs of prefabYaml.obstacles) {
        if (pi.removedComponents.includes(pObs.id)) continue;
        let enabled = pObs.enabled;
        let carve = pObs.carve;
        let shape = pObs.shape;
        const center: Vec3 = [...pObs.center];
        const extents: Vec3 = [...pObs.extents];
        for (const mod of pi.modifications) {
          if (mod.targetFileId !== pObs.id) continue;
          const v = Number(mod.value);
          if (mod.propertyPath === 'm_Enabled') enabled = mod.value !== '0';
          else if (mod.propertyPath === 'm_Carve') carve = mod.value !== '0';
          else if (mod.propertyPath === 'm_Shape' && Number.isFinite(v)) shape = v;
          else if (mod.propertyPath === 'm_Center.x' && Number.isFinite(v)) center[0] = v;
          else if (mod.propertyPath === 'm_Center.y' && Number.isFinite(v)) center[1] = v;
          else if (mod.propertyPath === 'm_Center.z' && Number.isFinite(v)) center[2] = v;
          else if (mod.propertyPath === 'm_Extents.x' && Number.isFinite(v)) extents[0] = v;
          else if (mod.propertyPath === 'm_Extents.y' && Number.isFinite(v)) extents[1] = v;
          else if (mod.propertyPath === 'm_Extents.z' && Number.isFinite(v)) extents[2] = v;
        }
        if (!enabled || !carve) continue;
        const srcGo = prefabYaml.gameObjects.get(pObs.gid);
        const srcTf = prefabYaml.tfByGo.get(pObs.gid);
        if (!srcGo || !srcTf) continue;

        const chain: Array<{ name: string; active: boolean; pos: Vec3; rot: Quat; scl: Vec3 }> = [];
        let pSrcTf: ParsedTransform | undefined = srcTf;
        let guard = 0;
        while (pSrcTf && guard++ < 20) {
          const pSrcGo = pSrcTf.gid ? prefabYaml.gameObjects.get(pSrcTf.gid) : undefined;
          let pName = pSrcGo?.name ?? '';
          let pAct = pSrcGo?.active ?? true;
          const pPos: Vec3 = [...pSrcTf.pos];
          const pRot: Quat = [...pSrcTf.rot];
          const pScl: Vec3 = [...pSrcTf.scl];
          for (const mod of pi.modifications) {
            if (mod.targetFileId === pSrcGo?.id) {
              if (mod.propertyPath === 'm_Name') pName = decodeUnityYamlString(mod.value);
              else if (mod.propertyPath === 'm_IsActive') pAct = mod.value !== '0';
            } else if (mod.targetFileId === pSrcTf.id) {
              const v = Number(mod.value);
              if (!Number.isFinite(v)) continue;
              if (mod.propertyPath === 'm_LocalPosition.x') pPos[0] = v;
              else if (mod.propertyPath === 'm_LocalPosition.y') pPos[1] = v;
              else if (mod.propertyPath === 'm_LocalPosition.z') pPos[2] = v;
              else if (mod.propertyPath === 'm_LocalRotation.x') pRot[0] = v;
              else if (mod.propertyPath === 'm_LocalRotation.y') pRot[1] = v;
              else if (mod.propertyPath === 'm_LocalRotation.z') pRot[2] = v;
              else if (mod.propertyPath === 'm_LocalRotation.w') pRot[3] = v;
              else if (mod.propertyPath === 'm_LocalScale.x') pScl[0] = v;
              else if (mod.propertyPath === 'm_LocalScale.y') pScl[1] = v;
              else if (mod.propertyPath === 'm_LocalScale.z') pScl[2] = v;
            }
          }
          chain.unshift({ name: pName, active: pAct, pos: pPos, rot: pRot, scl: pScl });
          pSrcTf = pSrcTf.fatherId ? prefabYaml.transforms.get(pSrcTf.fatherId) : undefined;
        }

        let curSceneTf = pi.parentTfId ? unityData.transforms.get(pi.parentTfId) : undefined;
        guard = 0;
        while (curSceneTf && guard++ < 24) {
          const sg = curSceneTf.gid ? unityData.gameObjects.get(curSceneTf.gid) : undefined;
          let sName = sg?.name ?? '';
          let sAct = sg?.active ?? true;
          const sPos: Vec3 = [...curSceneTf.pos];
          const sRot: Quat = [...curSceneTf.rot];
          const sScl: Vec3 = [...curSceneTf.scl];
          if (curSceneTf.stripped && curSceneTf.prefabInstId) {
            const spi = unityData.prefabInstances.get(curSceneTf.prefabInstId);
            const spf = spi ? getPrefab(spi.sourceGuid ?? curSceneTf.corrGuid) : null;
            const origTf = spf && curSceneTf.corrObjId ? spf.transforms.get(curSceneTf.corrObjId) : undefined;
            const origGo = origTf?.gid && spf ? spf.gameObjects.get(origTf.gid) : undefined;
            if (origGo) { sName = origGo.name; sAct = origGo.active; }
            if (origTf) {
              sPos[0] = origTf.pos[0]; sPos[1] = origTf.pos[1]; sPos[2] = origTf.pos[2];
              sRot[0] = origTf.rot[0]; sRot[1] = origTf.rot[1]; sRot[2] = origTf.rot[2]; sRot[3] = origTf.rot[3];
              sScl[0] = origTf.scl[0]; sScl[1] = origTf.scl[1]; sScl[2] = origTf.scl[2];
            }
            if (spi) {
              for (const mod of spi.modifications) {
                if (origGo && mod.targetFileId === origGo.id) {
                  if (mod.propertyPath === 'm_Name') sName = decodeUnityYamlString(mod.value);
                  else if (mod.propertyPath === 'm_IsActive') sAct = mod.value !== '0';
                } else if (origTf && mod.targetFileId === origTf.id) {
                  const v = Number(mod.value);
                  if (!Number.isFinite(v)) continue;
                  if (mod.propertyPath === 'm_LocalPosition.x') sPos[0] = v;
                  else if (mod.propertyPath === 'm_LocalPosition.y') sPos[1] = v;
                  else if (mod.propertyPath === 'm_LocalPosition.z') sPos[2] = v;
                  else if (mod.propertyPath === 'm_LocalRotation.x') sRot[0] = v;
                  else if (mod.propertyPath === 'm_LocalRotation.y') sRot[1] = v;
                  else if (mod.propertyPath === 'm_LocalRotation.z') sRot[2] = v;
                  else if (mod.propertyPath === 'm_LocalRotation.w') sRot[3] = v;
                  else if (mod.propertyPath === 'm_LocalScale.x') sScl[0] = v;
                  else if (mod.propertyPath === 'm_LocalScale.y') sScl[1] = v;
                  else if (mod.propertyPath === 'm_LocalScale.z') sScl[2] = v;
                }
              }
            }
            curSceneTf = spi?.parentTfId ? unityData.transforms.get(spi.parentTfId) : undefined;
          } else {
            curSceneTf = curSceneTf.fatherId ? unityData.transforms.get(curSceneTf.fatherId) : undefined;
          }
          chain.unshift({ name: sName, active: sAct, pos: sPos, rot: sRot, scl: sScl });
        }

        let worldMat = makeTrsMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
        let activeByDefault = true;
        const pathParts: string[] = [];
        for (const link of chain) {
          worldMat = mulMat4(worldMat, makeTrsMatrix(link.pos, link.rot, link.scl));
          if (!link.active) activeByDefault = false;
          if (link.name) pathParts.push(link.name);
        }
        const nodePath = pathParts.join('/');
        if (!nodePath || extractedPaths.has(nodePath)) continue;
        extractedPaths.add(nodePath);

        const wcUnity = transformPoint(worldMat, center);
        const exUnity = transformVector(worldMat, [extents[0], 0, 0]);
        const eyUnity = transformVector(worldMat, [0, extents[1], 0]);
        const ezUnity = transformVector(worldMat, [0, 0, extents[2]]);
        const wc: Vec3 = [-wcUnity[0], wcUnity[1], wcUnity[2]];
        const ex: Vec3 = [-exUnity[0], exUnity[1], exUnity[2]];
        const ey: Vec3 = [-eyUnity[0], eyUnity[1], eyUnity[2]];
        const ez: Vec3 = [-ezUnity[0], ezUnity[1], ezUnity[2]];
        const hy = Math.abs(ex[1]) + Math.abs(ey[1]) + Math.abs(ez[1]);
        let axisX: [number, number] = [1, 0];
        let axisZ: [number, number] = [0, 1];
        let hx = 0;
        let hz = 0;
        if (shape === 1) {
          const candidates = [ex, ey, ez]
            .map((v) => ({ v, len: Math.hypot(v[0], v[2]) }))
            .sort((a, b) => b.len - a.len);
          hx = candidates[0].len;
          hz = candidates[1].len;
          if (hx > 1e-4) axisX = [candidates[0].v[0] / hx, candidates[0].v[2] / hx];
          if (hz > 1e-4) axisZ = [candidates[1].v[0] / hz, candidates[1].v[2] / hz];
        } else {
          const r = Math.max(Math.hypot(ex[0], ex[2]), Math.hypot(ez[0], ez[2]));
          hx = r;
          hz = r;
        }
        extracted.push({
          nodePath,
          shape: shape === 1 ? 'box' : 'capsule',
          carve: true,
          activeByDefault,
          center: [rnd(wc[0]), rnd(wc[1]), rnd(wc[2])],
          halfExtents: [rnd(hx), rnd(hy), rnd(hz)],
          axisX: [rnd(axisX[0]), rnd(axisX[1])],
          axisZ: [rnd(axisZ[0]), rnd(axisZ[1])],
        });
      }
    }

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    // Merge with any pre-existing obstacles not present in YAML (e.g. hand-patched static door leaves like 49_yaowangzhuang Door_02 (1)),
    // while upgrading any legacy quoted "\uXXXX" paths to clean UTF-8.
    const existingList: Jyx2NavObstacleMeta[] = Array.isArray(meta.navObstacles) ? meta.navObstacles : [];
    const seenPaths = new Set(extracted.map((e) => e.nodePath));
    for (const prev of existingList) {
      if (!prev || typeof prev.nodePath !== 'string') continue;
      const cleanPath = prev.nodePath
        .split('/')
        .map((seg) => decodeUnityYamlString(seg))
        .join('/');
      if (!seenPaths.has(cleanPath)) {
        seenPaths.add(cleanPath);
        extracted.push({ ...prev, nodePath: cleanPath });
      }
    }
    extracted.sort((a, b) => a.nodePath.localeCompare(b.nodePath));
    meta.navObstacles = extracted;
    fs.writeFileSync(metaPath, JSON.stringify(meta), 'utf8');
    if (extracted.length > 0) {
      updatedScenes++;
      totalObstacles += extracted.length;
    }

    // Sanity check spawnPoint overlap
    const sceneEntry = modData.scenes.find((s) => s.unitySceneName === sceneName || s.id === sceneName);
    if (sceneEntry) {
      const sp = sceneEntry.spawnPoint;
      for (const o of extracted) {
        if (!o.activeByDefault) continue;
        const dx = sp.x - o.center[0];
        const dz = sp.z - o.center[2];
        const lx = dx * o.axisX[0] + dz * o.axisX[1];
        const lz = dx * o.axisZ[0] + dz * o.axisZ[1];
        const r = 0.25;
        if (
          Math.abs(lx) < o.halfExtents[0] + r &&
          Math.abs(lz) < o.halfExtents[2] + r &&
          sp.y + 1.8 >= o.center[1] - o.halfExtents[1] - 0.5 &&
          sp.y <= o.center[1] + o.halfExtents[1] + 0.5
        ) {
          blockedSpawns++;
            console.warn(
              `  [WARN] spawnPoint overlaps active obstacle in ${target.modKey}/${sceneName}: sp=(${sp.x}, ${sp.y}, ${sp.z}) obs=${o.nodePath} center=${o.center} half=${o.halfExtents}`
            );
          }
        }
      }
      }
    }
  }

  console.log(
    `[extract-nav-obstacles] Done. ${totalObstacles} carving obstacles extracted across ${updatedScenes} scenes (spawn overlaps: ${blockedSpawns}).`
  );
}

main();
