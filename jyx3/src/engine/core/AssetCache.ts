import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Jyx2SceneMeta } from './types';

const loadingManager = new THREE.LoadingManager();
loadingManager.addHandler(/\.tga$/i, new TGALoader(loadingManager));

const gltfLoader = new GLTFLoader(loadingManager);
const fbxLoader = new FBXLoader(loadingManager);
const textureLoader = new THREE.TextureLoader(loadingManager);
const cubeLoader = new THREE.CubeTextureLoader(loadingManager);

const metaCache = new Map<string, Promise<Jyx2SceneMeta>>();
const sceneBufferCache = new Map<string, Promise<ArrayBuffer>>();
const modelCache = new Map<string, Promise<{ root: THREE.Object3D; animations: THREE.AnimationClip[] }>>();
const skyboxCache = new Map<string, THREE.CubeTexture>();
const texCache = new Map<string, THREE.Texture>();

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

export async function loadSceneGlb(gltfUrl: string): Promise<GLTF> {
  const buf = await fetchGlbBuffer(gltfUrl);
  return new Promise<GLTF>((resolve, reject) => {
    gltfLoader.parse(buf, '', resolve, reject);
  });
}

/**
 * Loads any character or prop model natively via Three.js GLTFLoader or FBXLoader
 * (including embedded TGA textures via LoadingManager).
 */
export async function loadNativeModelAsset(
  url: string
): Promise<{ root: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  let cached = modelCache.get(url);
  if (!cached) {
    if (/\.fbx(\?|$)/i.test(url)) {
      cached = fbxLoader.loadAsync(url).then((group) => ({
        root: group,
        animations: group.animations ?? [],
      }));
    } else {
      cached = gltfLoader.loadAsync(url).then((gltf) => ({
        root: gltf.scene,
        animations: gltf.animations ?? [],
      }));
    }
    modelCache.set(url, cached);
  }
  const loaded = await cached;
  return {
    root: SkeletonUtils.clone(loaded.root),
    animations: loaded.animations,
  };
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

export function loadCachedTexture(
  url: string,
  opts: { isControlMap?: boolean; repeat?: boolean } = {}
): THREE.Texture {
  const key = `${opts.isControlMap ? 'ctrl' : 'srgb'}:${opts.repeat ? 'r' : 'c'}:${url}`;
  const cached = texCache.get(key);
  if (cached) return cached;

  const tex = textureLoader.load(url);
  tex.flipY = false;
  if (opts.isControlMap) {
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
  } else {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.anisotropy = 16;
  }
  texCache.set(key, tex);
  return tex;
}

export function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) {
      if (Array.isArray(m.material)) {
        m.material.forEach((mt) => mt.dispose());
      } else {
        m.material.dispose();
      }
    }
  });
}
