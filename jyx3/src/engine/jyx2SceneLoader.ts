import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { applyJyx2MaterialOverrides, type Jyx2TerrainSplatMeta } from './jyx2Materials';

export interface Jyx2LightMeta {
  type: 'directional' | 'point' | 'spot' | string;
  color: string;
  intensity: number;
  range: number;
  castShadows?: boolean;
  shadowStrength?: number;
  position: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

export interface Jyx2SceneMeta {
  sceneName: string;
  isWorldMap: boolean;
  isBattle: boolean;
  bounds: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
  skybox: { baseUrl: string } | null;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  ambient: {
    sky: string;
    equator: string;
    ground: string;
    intensity: number;
    mode?: number;
  };
  fog: {
    enabled: boolean;
    color: string;
    density: number;
    start: number;
    end: number;
  };
  lights: Jyx2LightMeta[];
  camera: {
    offset: { x: number; y: number; z: number };
    fov: number;
  };
  spawns: Array<{ name: string; x: number; y: number; z: number; rotY: number }>;
  portals: Array<{
    name: string;
    label: string;
    transportTriggerName: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    targetNodeNames?: string[];
  }>;
  events: Array<{
    name: string;
    eventIndex: number;
    x: number;
    y: number;
    z: number;
    radius: number;
    interactiveEventId: string;
    useItemEventId: string;
    enterEventId: string;
    targetNodePaths?: string[];
  }>;
  battleCells: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  battleSpawns: Array<{ name: string; x: number; y: number; z: number }>;
  navMesh: { vertices: number[]; indices: number[] } | null;
}

export interface NavTriangle {
  ax: number;
  az: number;
  ay: number;
  bx: number;
  bz: number;
  by: number;
  cx: number;
  cz: number;
  cy: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface AnimatedCharacterHandle {
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  ringMesh: THREE.Mesh;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<'idle' | 'walk' | 'attack' | 'hit' | 'die', THREE.AnimationAction>>;
  currentAnim: string;
  play: (name: 'idle' | 'walk' | 'attack' | 'hit' | 'die', loopOnce?: boolean) => void;
  update: (dt: number) => void;
}

const gltfLoader = new GLTFLoader();
const cubeLoader = new THREE.CubeTextureLoader();

const metaCache = new Map<string, Promise<Jyx2SceneMeta>>();
const sceneBufferCache = new Map<string, Promise<ArrayBuffer>>();
const charGltfCache = new Map<string, Promise<GLTF>>();
const skyboxCache = new Map<string, THREE.CubeTexture>();

export async function fetchSceneMeta(metaUrl: string): Promise<Jyx2SceneMeta> {
  let cached = metaCache.get(metaUrl);
  if (!cached) {
    cached = fetch(metaUrl).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch scene meta ${metaUrl}: ${r.status}`);
      return r.json() as Promise<Jyx2SceneMeta>;
    });
    metaCache.set(metaUrl, cached);
  }
  return cached;
}

async function fetchGlbBuffer(gltfUrl: string): Promise<ArrayBuffer> {
  let cached = sceneBufferCache.get(gltfUrl);
  if (!cached) {
    // Keep RAM bounded on large scenes
    if (sceneBufferCache.size > 4) {
      const oldestKey = sceneBufferCache.keys().next().value;
      if (oldestKey) sceneBufferCache.delete(oldestKey);
    }
    cached = fetch(gltfUrl).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch scene GLB ${gltfUrl}: ${r.status}`);
      return r.arrayBuffer();
    });
    sceneBufferCache.set(gltfUrl, cached);
  }
  return cached;
}

export async function loadJyx2SceneGlb(gltfUrl: string): Promise<GLTF> {
  const buf = await fetchGlbBuffer(gltfUrl);
  return new Promise<GLTF>((resolve, reject) => {
    gltfLoader.parse(buf, '', resolve, reject);
  });
}

export function loadSkyboxCubemap(baseUrl: string): THREE.CubeTexture {
  const existing = skyboxCache.get(baseUrl);
  if (existing) return existing;
  const tex = cubeLoader.load([
    `${baseUrl}/px.jpg`,
    `${baseUrl}/nx.jpg`,
    `${baseUrl}/py.jpg`,
    `${baseUrl}/ny.jpg`,
    `${baseUrl}/pz.jpg`,
    `${baseUrl}/nz.jpg`,
  ]);
  tex.colorSpace = THREE.SRGBColorSpace;
  skyboxCache.set(baseUrl, tex);
  return tex;
}

export async function loadAnimatedCharacterGltf(
  gltfUrl: string,
  ringColor = 0xf59e0b
): Promise<AnimatedCharacterHandle> {
  let cached = charGltfCache.get(gltfUrl);
  if (!cached) {
    cached = gltfLoader.loadAsync(gltfUrl);
    charGltfCache.set(gltfUrl, cached);
  }
  const gltf = await cached;

  const wrapper = new THREE.Group();
  const cloned = SkeletonUtils.clone(gltf.scene);
  applyJyx2MaterialOverrides(cloned, { defaultShader: 'character' });

  // Ground align feet cleanly to y = 0
  const box = new THREE.Box3().setFromObject(cloned);
  if (!box.isEmpty() && Number.isFinite(box.min.y)) {
    cloned.position.y -= box.min.y;
  }
  wrapper.add(cloned);

  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.58, 24),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.04;
  ringMesh.visible = false;
  wrapper.add(ringMesh);

  let mixer: THREE.AnimationMixer | null = null;
  const actions: AnimatedCharacterHandle['actions'] = {};

  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(cloned);
    for (const clip of gltf.animations) {
      const lower = clip.name.toLowerCase();
      const action = mixer.clipAction(clip);
      if (lower.includes('idle') || lower.includes('stand')) actions.idle = action;
      else if (lower.includes('walk') || lower.includes('move') || lower.includes('run'))
        actions.walk = action;
      else if (lower.includes('attack') || lower.includes('magic')) actions.attack = action;
      else if (lower.includes('hit')) actions.hit = action;
      else if (lower.includes('die') || lower.includes('death')) actions.die = action;
    }
    if (actions.idle) {
      actions.idle.play();
    } else {
      mixer.clipAction(gltf.animations[0]).play();
    }
  }

  const handle: AnimatedCharacterHandle = {
    group: wrapper,
    modelRoot: cloned,
    ringMesh,
    mixer,
    actions,
    currentAnim: actions.idle ? 'idle' : '',
    play(name, loopOnce = false) {
      if (!mixer) return;
      const target = actions[name] ?? actions.idle;
      if (!target || handle.currentAnim === name) return;
      const prev = actions[handle.currentAnim as keyof typeof actions];
      target.reset();
      target.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
      target.clampWhenFinished = loopOnce;
      target.fadeIn(0.14).play();
      if (prev && prev !== target) {
        prev.fadeOut(0.14);
      }
      handle.currentAnim = name;
    },
    update(dt) {
      if (mixer) mixer.update(dt);
    },
  };

  return handle;
}

export interface NavMeshIndex {
  cellSize: number;
  tris: NavTriangle[];
  grid: Map<string, number[]>;
}

export function buildNavMeshIndex(
  nav: { vertices: number[]; indices: number[] } | null,
  cellSize = 8
): NavMeshIndex {
  const tris: NavTriangle[] = [];
  const grid = new Map<string, number[]>();
  if (!nav || !nav.vertices?.length || !nav.indices?.length) {
    return { cellSize, tris, grid };
  }
  const v = nav.vertices;
  const idx = nav.indices;
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const i0 = idx[i] * 3;
    const i1 = idx[i + 1] * 3;
    const i2 = idx[i + 2] * 3;
    if (i0 + 2 >= v.length || i1 + 2 >= v.length || i2 + 2 >= v.length) continue;
    const ax = v[i0], ay = v[i0 + 1], az = v[i0 + 2];
    const bx = v[i1], by = v[i1 + 1], bz = v[i1 + 2];
    const cx = v[i2], cy = v[i2 + 1], cz = v[i2 + 2];
    const minX = Math.min(ax, bx, cx) - 0.15;
    const maxX = Math.max(ax, bx, cx) + 0.15;
    const minZ = Math.min(az, bz, cz) - 0.15;
    const maxZ = Math.max(az, bz, cz) + 0.15;
    const triIdx = tris.length;
    tris.push({
      ax, ay, az,
      bx, by, bz,
      cx, cy, cz,
      minX, maxX, minZ, maxZ,
    });
    const gx0 = Math.floor(minX / cellSize);
    const gx1 = Math.floor(maxX / cellSize);
    const gz0 = Math.floor(minZ / cellSize);
    const gz1 = Math.floor(maxZ / cellSize);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = `${gx},${gz}`;
        let list = grid.get(key);
        if (!list) {
          list = [];
          grid.set(key, list);
        }
        list.push(triIdx);
      }
    }
  }
  return { cellSize, tris, grid };
}

export function sampleNavMeshAt(
  index: NavMeshIndex,
  x: number,
  z: number,
  refY?: number
): { inside: boolean; y: number } {
  const gx = Math.floor(x / index.cellSize);
  const gz = Math.floor(z / index.cellSize);
  const candidateIds = index.grid.get(`${gx},${gz}`);
  if (!candidateIds || candidateIds.length === 0) {
    return { inside: false, y: refY ?? 0 };
  }

  let bestDist = Infinity;
  let bestY = refY ?? 0;
  let found = false;

  for (let k = 0; k < candidateIds.length; k++) {
    const t = index.tris[candidateIds[k]];
    if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;

    const v0x = t.cx - t.ax, v0z = t.cz - t.az;
    const v1x = t.bx - t.ax, v1z = t.bz - t.az;
    const v2x = x - t.ax, v2z = z - t.az;

    const dot00 = v0x * v0x + v0z * v0z;
    const dot01 = v0x * v1x + v0z * v1z;
    const dot02 = v0x * v2x + v0z * v2z;
    const dot11 = v1x * v1x + v1z * v1z;
    const dot12 = v1x * v2x + v1z * v2z;

    const denom = dot00 * dot11 - dot01 * dot01;
    if (Math.abs(denom) < 1e-7) continue;
    const invDenom = 1 / denom;
    const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
    const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

    if (u >= -0.05 && v >= -0.05 && u + v <= 1.08) {
      const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay);
      const dy = refY !== undefined ? Math.abs(y - refY) : 0;
      if (!found || dy < bestDist) {
        bestDist = dy;
        bestY = y;
        found = true;
      }
    }
  }

  return { inside: found, y: bestY };
}
