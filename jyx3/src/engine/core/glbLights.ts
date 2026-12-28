/**
 * Extracts Three.js punctual lights created by `GLTFLoader` (`KHR_lights_punctual`)
 * from any scene or prop GLB hierarchy into editable JYX3 `SceneLight` descriptors.
 */
import * as THREE from 'three';
import type { SceneLight } from '../../core/schema/modSchema';
import { disposeObjectSubtree, loadSceneGlb } from './AssetCache';

function round3(n: number): number {
  return Number.isFinite(n) ? Number(n.toFixed(3)) : 0;
}

function buildNodePath(node: THREE.Object3D, stopAt: THREE.Object3D): string {
  const segs: string[] = [];
  let cur: THREE.Object3D | null = node;
  while (cur && cur !== stopAt) {
    segs.push(cur.name || cur.type);
    cur = cur.parent;
  }
  segs.reverse();
  return segs.join('/');
}

/**
 * Normalizes physical candela / lux intensities exported from Blender (`KHR_lights_punctual`)
 * into visually balanced JYX3 Three.js light intensities without blowing out stylized scenes.
 */
function normalizeImportedIntensity(raw: number, isDirectional: boolean): number {
  if (!Number.isFinite(raw) || raw <= 0) return isDirectional ? 1.0 : 2.0;
  if (isDirectional) {
    return round3(Math.max(0.05, Math.min(8, raw > 8 ? Math.sqrt(raw) : raw)));
  }
  // Blender exports 10W..1000W lights as huge candela numbers; compress softly above 18.
  const scaled = raw > 18 ? 10 + Math.sqrt(raw - 18) * 1.4 : raw;
  return round3(Math.max(0.05, Math.min(35, scaled)));
}

/**
 * Traverses a loaded GLB subtree, extracting all `PointLight`, `SpotLight`, and `DirectionalLight`
 * nodes (produced by `KHR_lights_punctual`) in world space. When `strip !== false`, removes the
 * embedded Three.js lights from `root` so `EnvironmentRig` owns light budgets without double-lighting.
 */
export function extractPunctualLightsFromObject(
  root: THREE.Object3D,
  opts: { strip?: boolean; sourceGltfUrl?: string } = {}
): SceneLight[] {
  const strip = opts.strip !== false;
  root.updateMatrixWorld(true);

  const found: Array<THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight> = [];
  root.traverse((obj) => {
    if (
      (obj as THREE.PointLight).isPointLight ||
      (obj as THREE.SpotLight).isSpotLight ||
      (obj as THREE.DirectionalLight).isDirectionalLight
    ) {
      found.push(obj as THREE.PointLight | THREE.SpotLight | THREE.DirectionalLight);
    }
  });

  if (found.length === 0) return [];

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  const lights: SceneLight[] = [];

  for (let i = 0; i < found.length; i++) {
    const l = found[i];
    l.getWorldPosition(pos);
    l.getWorldQuaternion(quat);
    euler.setFromQuaternion(quat, 'XYZ');

    const colorHex = `#${l.color.getHexString()}`;
    const nodePath = buildNodePath(l, root);
    const baseName = l.name?.trim() || `GLB Light ${i + 1}`;
    const id = `glb_light_${i + 1}_${baseName.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'node'}`;

    if ((l as THREE.SpotLight).isSpotLight) {
      const sp = l as THREE.SpotLight;
      const angleDeg = Math.max(1, Math.min(89, Math.round(THREE.MathUtils.radToDeg(sp.angle || Math.PI / 4))));
      lights.push({
        id,
        name: baseName,
        type: 'spot',
        position: { x: round3(pos.x), y: round3(pos.y), z: round3(pos.z) },
        rotation: { x: round3(euler.x), y: round3(euler.y), z: round3(euler.z) },
        color: colorHex,
        intensity: normalizeImportedIntensity(sp.intensity, false),
        distance: round3(sp.distance > 0 ? Math.min(200, sp.distance) : 16),
        decay: round3(Math.max(0, Math.min(4, Number.isFinite(sp.decay) ? sp.decay : 1.5))),
        angleDeg,
        penumbra: round3(Math.max(0, Math.min(1, Number.isFinite(sp.penumbra) ? sp.penumbra : 0.35))),
        castShadow: Boolean(sp.castShadow),
        enabled: l.visible !== false,
        sourceGltfUrl: opts.sourceGltfUrl,
        sourceNodePath: nodePath || undefined,
      });
    } else if ((l as THREE.DirectionalLight).isDirectionalLight) {
      const dl = l as THREE.DirectionalLight;
      lights.push({
        id,
        name: baseName,
        type: 'directional',
        position: { x: round3(pos.x), y: round3(pos.y), z: round3(pos.z) },
        rotation: { x: round3(euler.x), y: round3(euler.y), z: round3(euler.z) },
        color: colorHex,
        intensity: normalizeImportedIntensity(dl.intensity, true),
        distance: 0,
        decay: 0,
        angleDeg: 38,
        penumbra: 0.35,
        castShadow: Boolean(dl.castShadow),
        enabled: l.visible !== false,
        sourceGltfUrl: opts.sourceGltfUrl,
        sourceNodePath: nodePath || undefined,
      });
    } else {
      const pl = l as THREE.PointLight;
      lights.push({
        id,
        name: baseName,
        type: 'point',
        position: { x: round3(pos.x), y: round3(pos.y), z: round3(pos.z) },
        rotation: { x: round3(euler.x), y: round3(euler.y), z: round3(euler.z) },
        color: colorHex,
        intensity: normalizeImportedIntensity(pl.intensity, false),
        distance: round3(pl.distance > 0 ? Math.min(200, pl.distance) : 12),
        decay: round3(Math.max(0, Math.min(4, Number.isFinite(pl.decay) ? pl.decay : 1.5))),
        angleDeg: 38,
        penumbra: 0.35,
        castShadow: Boolean(pl.castShadow),
        enabled: l.visible !== false,
        sourceGltfUrl: opts.sourceGltfUrl,
        sourceNodePath: nodePath || undefined,
      });
    }

    if (strip) {
      if ('target' in l && l.target && l.target.parent) {
        l.target.parent.remove(l.target);
      }
      l.parent?.remove(l);
    }
  }

  return lights;
}

/** Loads a scene GLB and extracts any embedded `KHR_lights_punctual` lights without leaving it mounted. */
export async function inspectGlbLightsFromUrl(gltfUrl: string): Promise<SceneLight[]> {
  if (!gltfUrl?.trim()) return [];
  const gltf = await loadSceneGlb(gltfUrl);
  try {
    return extractPunctualLightsFromObject(gltf.scene, {
      strip: false,
      sourceGltfUrl: gltfUrl,
    });
  } finally {
    disposeObjectSubtree(gltf.scene);
  }
}
