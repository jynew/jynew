import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import {
  getWeaponMeshFormat,
  getWeaponMeshUrl,
  mergeWeaponCatalogs,
  resolveEffectiveWeaponCode,
  resolveWeaponMountFromCatalog,
  type Jyx2WeaponCatalog,
  type Jyx2WeaponMeshDef,
  type Jyx2WeaponMountSpec,
  type WeaponCatalogOverlay,
} from '../../core/battle/jyx2WeaponTypes';
import { WeaponCatalogOverlaySchema, type SkillCategory } from '../../core/schema/modSchema';
import {
  getRuntimeAssetContextVersion,
  isLocalModAssetPath,
  registerWeaponOverlayTarget,
  resolveModAssetUrlAsync,
} from '../../assets/assetResolver';
import { loadCachedTexture, loadNativeModelAsset, markSharedModelSubtree } from '../core/AssetCache';
import { applyNativeWuxiaMaterials } from '../pipeline/NativeMaterialSystem';
import { withBasePath } from '../../platform/basePath';

const WEAPON_CATALOG_URL = '/assets/jyx2-3d/weapons/weapon-catalog.json';
const TINY_TRANSPARENT_GIF =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

let catalogPromise: Promise<Jyx2WeaponCatalog | null> | null = null;
/** The built-in catalog as fetched (never merged with a MOD overlay). */
let cachedCatalog: Jyx2WeaponCatalog | null = null;
let baseLoaded = false;

type WeaponOverlaySource = () => WeaponCatalogOverlay | null | undefined;
let overlaySource: WeaponOverlaySource = () => undefined;
let mergedMemo: {
  base: Jyx2WeaponCatalog | null;
  file: WeaponCatalogOverlay | null;
  overlay: WeaponCatalogOverlay | null | undefined;
  merged: Jyx2WeaponCatalog | null;
} | null = null;

/** A MOD may also ship its weapons as an asset file (same shape as `ModPackage.weaponCatalog`). */
export const MOD_WEAPON_CATALOG_PATH = 'assets/weapons/weapon-catalog.json';
let modFileOverlay: WeaponCatalogOverlay | null = null;
let modFilePromise: Promise<void> | null = null;
let modFileVersion = -1;
let modFileSettled = false;

/**
 * Registers the getter for the active MOD's weapon overlay (`ModPackage.weaponCatalog`). It is read
 * on every lookup, so switching MOD switches (or drops) the overlay with no reset call.
 */
export function setModWeaponCatalogSource(next: WeaponOverlaySource): void {
  overlaySource = next;
  mergedMemo = null;
}

registerWeaponOverlayTarget((src) =>
  setModWeaponCatalogSource(src as WeaponOverlaySource)
);

/** Loads the active MOD's `assets/weapons/weapon-catalog.json` once per asset context (missing is fine). */
function loadModWeaponCatalogFile(): Promise<void> {
  const version = getRuntimeAssetContextVersion();
  if (modFilePromise && modFileVersion === version) return modFilePromise;
  modFileVersion = version;
  modFileSettled = false;
  modFileOverlay = null;
  modFilePromise = resolveModAssetUrlAsync(MOD_WEAPON_CATALOG_PATH)
    .then(async (url) => {
      if (!url || url === MOD_WEAPON_CATALOG_PATH || typeof fetch === 'undefined') return; // no MOD asset context
      const res = await fetch(withBasePath(url));
      if (!res.ok) return;
      const parsed = WeaponCatalogOverlaySchema.safeParse(await res.json());
      if (modFileVersion !== version) return;
      if (parsed.success) modFileOverlay = parsed.data;
      else console.warn(`[weapons] ${MOD_WEAPON_CATALOG_PATH} ignored:`, parsed.error.issues[0]);
    })
    .catch(() => undefined)
    .finally(() => {
      if (modFileVersion === version) modFileSettled = true;
    });
  return modFilePromise;
}

function withOverlay(base: Jyx2WeaponCatalog | null): Jyx2WeaponCatalog | null {
  const overlay = overlaySource();
  const file = modFileVersion === getRuntimeAssetContextVersion() ? modFileOverlay : null;
  if (!mergedMemo || mergedMemo.base !== base || mergedMemo.file !== file || mergedMemo.overlay !== overlay) {
    // built-in <- MOD asset file <- MOD manifest (`weaponCatalog`)
    mergedMemo = { base, file, overlay, merged: mergeWeaponCatalogs(mergeWeaponCatalogs(base, file), overlay) };
  }
  return mergedMemo.merged;
}
const weaponTemplateCache = new Map<string, Promise<THREE.Group>>();

// Dedicated FBXLoader whose LoadingManager suppresses broken FBX-embedded local texture paths;
// authentic JYX2 textures from `/assets/jyx2-3d/weapons/textures/` are applied explicitly afterward.
const weaponLoadingManager = new THREE.LoadingManager();
weaponLoadingManager.setURLModifier((url) => {
  if (/\.(png|jpe?g|tga|bmp|psd|tif|tiff)$/i.test(url.split(/[?#]/)[0])) {
    return TINY_TRANSPARENT_GIF;
  }
  return url;
});
const weaponFbxLoader = new FBXLoader(weaponLoadingManager);

/** Built-in weapon catalog merged with the active MOD's overlay. */
export function loadJyx2WeaponCatalog(): Promise<Jyx2WeaponCatalog | null> {
  return Promise.all([loadBuiltinWeaponCatalog(), loadModWeaponCatalogFile()]).then(([base]) => withOverlay(base));
}

function loadBuiltinWeaponCatalog(): Promise<Jyx2WeaponCatalog | null> {
  if (cachedCatalog || baseLoaded) return Promise.resolve(cachedCatalog);
  if (!catalogPromise) {
    if (typeof fetch === 'undefined') return Promise.resolve(null);
    const attempt = async (): Promise<Jyx2WeaponCatalog | null> => {
      for (let retry = 0; retry < 2; retry++) {
        try {
          const res = await fetch(withBasePath(WEAPON_CATALOG_URL));
          if (res.ok) {
            const cat = (await res.json()) as Jyx2WeaponCatalog;
            cachedCatalog = cat;
            baseLoaded = true;
            return cat;
          }
        } catch {
          // Retry once on transient network drop
        }
        if (retry === 0) await new Promise((r) => setTimeout(r, 350));
      }
      catalogPromise = null;
      return null;
    };
    catalogPromise = attempt();
  }
  return catalogPromise;
}

/**
 * Built-in + active MOD weapons once both were loaded for the current MOD asset context; `null`
 * means "call `loadJyx2WeaponCatalog()`".
 */
export function getCachedJyx2WeaponCatalog(): Jyx2WeaponCatalog | null {
  if (!modFileSettled || modFileVersion !== getRuntimeAssetContextVersion()) return null;
  return baseLoaded || cachedCatalog ? withOverlay(cachedCatalog) : overlaySource() ? withOverlay(null) : null;
}

/**
 * Strips the Unity-overwritten FBX root child transform so the raw geometry pivot
 * sits cleanly at `(0, 0, 0)` (matching `BattleRole.DOMountWeapon` in JYX2).
 */
export function normalizeWeaponFbxRoot(rawGroup: THREE.Group, stripRootTransform: boolean): THREE.Group {
  rawGroup.position.set(0, 0, 0);
  rawGroup.rotation.set(0, 0, 0);
  rawGroup.quaternion.identity();
  rawGroup.scale.set(1, 1, 1);

  if (stripRootTransform && rawGroup.children.length === 1) {
    const child = rawGroup.children[0];
    child.position.set(0, 0, 0);
    child.rotation.set(0, 0, 0);
    child.quaternion.identity();
    child.scale.set(1, 1, 1);
  }
  return rawGroup;
}

function buildWeaponMaterial(def: Jyx2WeaponMeshDef): THREE.MeshStandardMaterial {
  const map = def.textureUrl ? loadCachedTexture(def.textureUrl) : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = true;
    map.needsUpdate = true;
  }
  const baseColor = def.colorHex ? new THREE.Color(def.colorHex) : new THREE.Color(0xd8dde6);
  // Brighten slightly so cel-shaded steel blades read clearly against dark scenes
  baseColor.lerp(new THREE.Color(0xffffff), 0.22);
  return new THREE.MeshStandardMaterial({
    color: baseColor,
    map: map ?? undefined,
    metalness: 0.32,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });
}

/** Loads a glTF / GLB weapon (MOD-local paths resolve against the active MOD), keeping its own materials. */
async function loadGltfWeapon(def: Jyx2WeaponMeshDef, url: string): Promise<THREE.Group> {
  const asset = await loadNativeModelAsset(url);
  const group = new THREE.Group();
  group.add(asset.root);
  if (def.stripRootTransform) normalizeWeaponFbxRoot(group, true);
  const override = def.textureUrl || def.colorHex ? buildWeaponMaterial(def) : null;
  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      if (override) mesh.material = override;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m) m.side = THREE.DoubleSide;
      }
    }
  });
  markSharedModelSubtree(group);
  return group;
}

async function loadWeaponTemplate(def: Jyx2WeaponMeshDef): Promise<THREE.Group> {
  const url = getWeaponMeshUrl(def);
  if (!url) throw new Error(`weapon ${def.id} has no mesh url`);
  // MOD-local meshes depend on the active MOD's asset resolver.
  const ctx = isLocalModAssetPath(url) ? `::mod${getRuntimeAssetContextVersion()}` : '';
  const key = `${def.id}::${url}::${def.textureUrl ?? ''}::${def.colorHex ?? ''}${ctx}`;
  let cached = weaponTemplateCache.get(key);
  if (!cached && getWeaponMeshFormat(url) === 'gltf') {
    cached = loadGltfWeapon(def, url).catch((err) => {
      weaponTemplateCache.delete(key);
      throw err;
    });
    weaponTemplateCache.set(key, cached);
  }
  if (!cached) {
    cached = weaponFbxLoader
      .loadAsync(withBasePath(url))
      .then((group) => {
        normalizeWeaponFbxRoot(group, def.stripRootTransform);
        const sharedMat = buildWeaponMaterial(def);
        group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.material = sharedMat;
            mesh.castShadow = true;
            mesh.receiveShadow = false;
            mesh.frustumCulled = false;
          }
        });
        // Apply native JYX2 cel-shaded lighting (disable inverted-hull outline on thin blades to prevent scale artifacts)
        applyNativeWuxiaMaterials(group, {
          defaultShader: 'character',
          enableOutlines: false,
          maxAnisotropy: 8,
        });
        group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              if (m) m.side = THREE.DoubleSide;
            }
          }
        });
        markSharedModelSubtree(group);
        return group;
      })
      .catch((err) => {
        weaponTemplateCache.delete(key);
        throw err;
      });
    weaponTemplateCache.set(key, cached);
  }
  return cached;
}

/**
 * Preloads the weapon catalog and common weapon meshes (Sword/Knife/Cudgel + any extra weaponIds)
 * so the very first skill selection or attack renders with zero async delay.
 */
export async function preloadBattleWeapons(extraWeaponIds: Iterable<string> = []): Promise<void> {
  const catalog = await loadJyx2WeaponCatalog();
  if (!catalog) return;
  const ids = new Set<string>();
  for (const id of extraWeaponIds) {
    if (id && catalog.weapons[id]) ids.add(id);
  }
  // Only fall back to downloading all default weapon FBXs when the current battle has no resolved participant weapons.
  if (ids.size === 0) {
    for (const id of Object.values(catalog.defaults)) {
      if (id && catalog.weapons[id]) ids.add(id);
    }
  }
  await Promise.allSettled(
    Array.from(ids).map((id) => {
      const def = catalog.weapons[id];
      return def ? loadWeaponTemplate(def) : Promise.resolve();
    })
  );
}

const PREFERRED_RIGHT_HAND_BONES = [
  'QuickRigCharacter_RightHand',
  'QuickRigCharacter1_RightHand',
  'mixamorig:RightHand',
  'RightHand',
  'Bip001 R Hand',
  'CC_Base_R_Hand',
];

const FINGER_RE = /(index|middle|ring|pinky|thumb|finger)/i;

/**
 * Finds the exact JYX2 bind bone on a character rig, with clean case-insensitive
 * and humanoid RightHand fallbacks for custom or variant skeletons.
 */
export function findCharacterBindBone(
  modelRoot: THREE.Object3D,
  preferredBoneName?: string
): THREE.Object3D | null {
  const byExact = new Map<string, THREE.Object3D>();
  const byLower = new Map<string, THREE.Object3D>();
  const allNodes: THREE.Object3D[] = [];

  modelRoot.traverse((obj) => {
    if (!obj.name) return;
    allNodes.push(obj);
    if (!byExact.has(obj.name)) byExact.set(obj.name, obj);
    const low = obj.name.toLowerCase();
    if (!byLower.has(low)) byLower.set(low, obj);
  });

  if (preferredBoneName) {
    const exact = byExact.get(preferredBoneName);
    if (exact) return exact;
    const low = byLower.get(preferredBoneName.toLowerCase());
    if (low) return low;
    // GLTFLoader drops reserved characters from node names (`mixamorig:Spine2` -> `mixamorigSpine2`).
    const sanitized = byLower.get(THREE.PropertyBinding.sanitizeNodeName(preferredBoneName).toLowerCase());
    if (sanitized) return sanitized;

    // Handle QuickRigCharacter_RightHand <-> QuickRigCharacter1_RightHand or prefix variants
    const suffix = preferredBoneName.split(/[_:]/).pop()?.toLowerCase();
    if (suffix && (suffix === 'righthand' || suffix === 'lefthand')) {
      const wantLeft = suffix === 'lefthand';
      const match = allNodes.find((n) => {
        const l = n.name.toLowerCase();
        if (FINGER_RE.test(l)) return false;
        return wantLeft
          ? /(?:left|l)[_:\s-]?hand$/i.test(n.name)
          : /(?:right|r)[_:\s-]?hand$/i.test(n.name);
      });
      if (match) return match;
    }
  }

  for (const name of PREFERRED_RIGHT_HAND_BONES) {
    const found = byExact.get(name) ?? byLower.get(name.toLowerCase());
    if (found) return found;
  }

  return (
    allNodes.find(
      (n) => !FINGER_RE.test(n.name) && /(?:right|r)[_:\s-]?hand$/i.test(n.name)
    ) ?? null
  );
}

/**
 * Synthesizes a calibrated mount transform for characters not listed in `weapon-catalog.json`
 * (e.g., custom MOD characters or JYX2 unarmed bosses taught weapon skills), compensating
 * automatically for `0.01`-scaled QuickRig skeletons vs `1.0`-scaled Mixamo/QuickRig skeletons.
 */
function buildAutoRightHandMountSpec(
  bone: THREE.Object3D,
  weaponCode: number,
  catalog: Jyx2WeaponCatalog
): Jyx2WeaponMountSpec | null {
  const defaultWeaponId = catalog.defaults[String(weaponCode)] ?? catalog.defaults['1'];
  if (!defaultWeaponId || !catalog.weapons[defaultWeaponId]) return null;

  bone.updateWorldMatrix(true, false);
  const wPos = new THREE.Vector3();
  const wQuat = new THREE.Quaternion();
  const wScale = new THREE.Vector3();
  bone.matrixWorld.decompose(wPos, wQuat, wScale);
  const avgScale = (Math.abs(wScale.x) + Math.abs(wScale.y) + Math.abs(wScale.z)) / 3;
  const invScale = avgScale > 1e-4 ? 1 / avgScale : 1;

  const isMixamo = bone.name.toLowerCase().includes('mixamorig');
  // Reference calibrated grips from 小虾米 (mixamorig) and 乔峰 (QuickRig)
  const refRole = isMixamo ? catalog.byRoleName['小虾米'] : catalog.byRoleName['乔峰'];
  const refMount = refRole?.[String(weaponCode)] ?? refRole?.['1'];
  if (refMount) {
    return {
      weaponCode,
      bindBone: bone.name,
      weaponId: defaultWeaponId,
      position: [
        refMount.position[0] * invScale,
        refMount.position[1] * invScale,
        refMount.position[2] * invScale,
      ],
      quaternion: [...refMount.quaternion] as [number, number, number, number],
      scale: [
        refMount.scale[0] * invScale,
        refMount.scale[1] * invScale,
        refMount.scale[2] * invScale,
      ],
    };
  }

  return {
    weaponCode,
    bindBone: bone.name,
    weaponId: defaultWeaponId,
    position: [0, 0.04 * invScale, 0],
    quaternion: [0, 0, 0, 1],
    scale: [invScale, invScale, invScale],
  };
}

export interface WeaponMountRequestOptions {
  roleName?: string;
  /** MOD `CharacterDef.id` (looked up in the catalog's `byCharacterId` first). */
  characterId?: string;
  modelUrl?: string;
  category?: SkillCategory;
}

export interface CharacterWeaponController {
  mountWeapon: (
    weaponCode?: number | null,
    opts?: WeaponMountRequestOptions
  ) => Promise<void>;
  unmountWeapon: () => void;
  getCurrentWeaponCode: () => number;
  getCurrentWeaponObject: () => THREE.Object3D | null;
}

/**
 * Per-character weapon mount controller matching JYX2's `BattleRole.DOMountWeapon` /
 * `UnMountCurrentWeapon` with cached per-weapon instances and async race protection.
 */
export function createCharacterWeaponController(
  modelRoot: THREE.Object3D,
  defaultModelUrl?: string
): CharacterWeaponController {
  const cachedInstances = new Map<string, THREE.Object3D>();
  let currentWeaponObj: THREE.Object3D | null = null;
  let currentWeaponCode = 0;
  let mountSeq = 0;

  const hideCurrent = () => {
    if (currentWeaponObj) {
      currentWeaponObj.visible = false;
      currentWeaponObj = null;
    }
    currentWeaponCode = 0;
  };

  return {
    unmountWeapon() {
      mountSeq++;
      hideCurrent();
    },

    getCurrentWeaponCode() {
      return currentWeaponCode;
    },

    getCurrentWeaponObject() {
      return currentWeaponObj;
    },

    async mountWeapon(weaponCode, opts = {}) {
      const effectiveCode = resolveEffectiveWeaponCode(weaponCode, opts.category);
      const seq = ++mountSeq;

      if (effectiveCode <= 0) {
        hideCurrent();
        return;
      }

      const catalog = getCachedJyx2WeaponCatalog() ?? (await loadJyx2WeaponCatalog());
      if (seq !== mountSeq || !catalog) return;

      const modelUrl = opts.modelUrl ?? defaultModelUrl;
      let spec = resolveWeaponMountFromCatalog(catalog, effectiveCode, {
        roleName: opts.roleName,
        modelUrl,
        characterId: opts.characterId,
      });

      let bindBone = spec ? findCharacterBindBone(modelRoot, spec.bindBone) : null;
      if (!spec || !bindBone) {
        bindBone = findCharacterBindBone(modelRoot);
        if (!bindBone) {
          // Non-humanoid creature (bear/wolf/spider/etc.) — no hand bone to mount a weapon
          hideCurrent();
          return;
        }
        spec = buildAutoRightHandMountSpec(bindBone, effectiveCode, catalog);
        if (!spec) {
          hideCurrent();
          return;
        }
      }

      const weaponDef = catalog.weapons[spec.weaponId];
      if (!weaponDef) {
        hideCurrent();
        return;
      }

      const cacheKey = `${spec.weaponCode}:${spec.weaponId}:${bindBone.name}`;
      const existing = cachedInstances.get(cacheKey);
      if (existing) {
        if (currentWeaponObj && currentWeaponObj !== existing) {
          currentWeaponObj.visible = false;
        }
        existing.position.set(spec.position[0], spec.position[1], spec.position[2]);
        existing.quaternion.set(
          spec.quaternion[0],
          spec.quaternion[1],
          spec.quaternion[2],
          spec.quaternion[3]
        );
        existing.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
        existing.visible = true;
        currentWeaponObj = existing;
        currentWeaponCode = effectiveCode;
        return;
      }

      try {
        const template = await loadWeaponTemplate(weaponDef);
        if (seq !== mountSeq) return;

        const instance = template.clone(true);
        instance.name = `__jyx3_weapon_${spec.weaponCode}_${spec.weaponId}`;
        instance.userData.jyx3WeaponMount = true;
        instance.userData.weaponCode = spec.weaponCode;
        instance.userData.weaponId = spec.weaponId;
        instance.position.set(spec.position[0], spec.position[1], spec.position[2]);
        instance.quaternion.set(
          spec.quaternion[0],
          spec.quaternion[1],
          spec.quaternion[2],
          spec.quaternion[3]
        );
        instance.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
        instance.visible = true;

        bindBone.add(instance);
        cachedInstances.set(cacheKey, instance);

        if (currentWeaponObj && currentWeaponObj !== instance) {
          currentWeaponObj.visible = false;
        }
        currentWeaponObj = instance;
        currentWeaponCode = effectiveCode;
      } catch (err) {
        console.warn(`[WeaponMount] Failed to load weapon ${weaponDef.id}:`, err);
      }
    },
  };
}
