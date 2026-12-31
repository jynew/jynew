import type { SkillCategory } from '../../schema/modSchema';

export interface Jyx2WeaponMeshDef {
  id: string;
  /** Built-in FBX mesh (`/assets/jyx2-3d/weapons/meshes/*.FBX`). */
  fbxUrl?: string;
  /**
   * Mesh of any supported format (`.glb` / `.gltf` / `.fbx`, by extension). MOD-local paths
   * (`assets/weapons/x.glb`) resolve against the active MOD. Wins over `fbxUrl`.
   */
  url?: string;
  textureUrl?: string;
  colorHex?: string;
  /**
   * All Unity weapon prefabs/FBXs in JYX2 have their root transform overwritten by
   * BattleRole.DOMountWeapon (`localPosition/localRotation/localScale = offset`).
   * Stripping the FBX root child transform reproduces Unity's exact handle pivot.
   */
  stripRootTransform: boolean;
  /** Primary blade direction sign along local Z for cross-weapon fallback alignment (-1 for sword/cudgel, +1 for knife). */
  bladeAxisZ?: 1 | -1;
}

export interface Jyx2WeaponMountSpec {
  weaponCode: number;
  bindBone: string;
  weaponId: string;
  /** Converted to glTF/Three.js right-handed space via ToGltfPos(-x, y, z). */
  position: [number, number, number];
  /** Converted to glTF/Three.js right-handed space via ToGltfRot(UnityEulerYXZ). */
  quaternion: [number, number, number, number];
  scale: [number, number, number];
}

export interface Jyx2WeaponCatalog {
  version: 1;
  defaults: Record<string, string>;
  weapons: Record<string, Jyx2WeaponMeshDef>;
  /** Keyed by lowercased model filename (e.g. `linpingzhi.glb`) -> weaponCode -> mount spec. */
  byModel: Record<string, Record<string, Jyx2WeaponMountSpec>>;
  /** Keyed by JYX2 character/ModelAsset name (e.g. `林平之`, `杨过`) -> weaponCode -> mount spec. */
  byRoleName: Record<string, Record<string, Jyx2WeaponMountSpec>>;
  /** Keyed by MOD `CharacterDef.id` -> weaponCode -> mount spec (checked first). */
  byCharacterId?: Record<string, Record<string, Jyx2WeaponMountSpec>>;
}

/** Mount of a MOD weapon overlay; `weaponCode` comes from its map key when omitted. */
export interface WeaponCatalogOverlayMount {
  weaponId: string;
  /** Bone the weapon hangs under, e.g. `mixamorig:RightHand`; empty = auto-detected right hand. */
  bindBone?: string;
  /** Local transform under that bone (glTF / Three.js space). */
  position?: [number, number, number];
  quaternion?: [number, number, number, number];
  /** Uniform number or per-axis scale. */
  scale?: [number, number, number] | number;
}

/**
 * A MOD's weapon catalog (`ModPackage.weaponCatalog`), merged over the built-in one while that
 * MOD is active. Every part is optional; ids equal to built-in ones replace them.
 */
export interface WeaponCatalogOverlay {
  version?: 1;
  /** weaponCode (`'1'` sword, `'2'` knife, `'3'` spear/staff, …) -> default weapon id. */
  defaults?: Record<string, string>;
  /** weapon id -> mesh (`id` defaults to the key, `stripRootTransform` to false). */
  weapons?: Record<string, Partial<Jyx2WeaponMeshDef>>;
  /** Model URL or file name -> weaponCode -> mount. */
  byModel?: Record<string, Record<string, WeaponCatalogOverlayMount>>;
  /** Character / ModelAsset name -> weaponCode -> mount. */
  byRoleName?: Record<string, Record<string, WeaponCatalogOverlayMount>>;
  /** `CharacterDef.id` -> weaponCode -> mount. */
  byCharacterId?: Record<string, Record<string, WeaponCatalogOverlayMount>>;
}

/** The URL to load for a weapon mesh (`url` first, then `fbxUrl`), or `''`. */
export function getWeaponMeshUrl(def: Pick<Jyx2WeaponMeshDef, 'url' | 'fbxUrl'>): string {
  return (def.url || def.fbxUrl || '').trim();
}

/** `'fbx'` for `.fbx` meshes, otherwise `'gltf'` (`.glb` / `.gltf`). */
export function getWeaponMeshFormat(url: string): 'fbx' | 'gltf' {
  return /\.fbx$/i.test(url.split(/[?#]/)[0].trim()) ? 'fbx' : 'gltf';
}

function toVec3(v: unknown, fallback: [number, number, number]): [number, number, number] {
  if (typeof v === 'number' && Number.isFinite(v)) return [v, v, v];
  if (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return [v[0], v[1], v[2]];
  }
  return fallback;
}

function normalizeOverlayMounts(
  raw: Record<string, Record<string, WeaponCatalogOverlayMount>> | undefined,
  keyFn: (k: string) => string = (k) => k
): Record<string, Record<string, Jyx2WeaponMountSpec>> {
  const out: Record<string, Record<string, Jyx2WeaponMountSpec>> = {};
  for (const [rawKey, byCode] of Object.entries(raw ?? {})) {
    const key = keyFn(rawKey);
    if (!key || !byCode || typeof byCode !== 'object') continue;
    for (const [code, m] of Object.entries(byCode)) {
      const weaponCode = Math.trunc(Number(code));
      if (!m || typeof m.weaponId !== 'string' || !m.weaponId || !Number.isFinite(weaponCode)) continue;
      const q = m.quaternion;
      (out[key] ??= {})[String(weaponCode)] = {
        weaponCode,
        bindBone: typeof m.bindBone === 'string' ? m.bindBone : '',
        weaponId: m.weaponId,
        position: toVec3(m.position, [0, 0, 0]),
        quaternion:
          Array.isArray(q) && q.length === 4 && q.every((n) => typeof n === 'number' && Number.isFinite(n))
            ? [q[0], q[1], q[2], q[3]]
            : [0, 0, 0, 1],
        scale: toVec3(m.scale, [1, 1, 1]),
      };
    }
  }
  return out;
}

function mergeMountMaps(
  base: Record<string, Record<string, Jyx2WeaponMountSpec>> | undefined,
  over: Record<string, Record<string, Jyx2WeaponMountSpec>>
): Record<string, Record<string, Jyx2WeaponMountSpec>> {
  const out: Record<string, Record<string, Jyx2WeaponMountSpec>> = { ...(base ?? {}) };
  for (const [key, byCode] of Object.entries(over)) out[key] = { ...(out[key] ?? {}), ...byCode };
  return out;
}

/**
 * Merges a MOD weapon overlay over the built-in catalog (either may be missing). Overlay weapon
 * ids, defaults and mounts (per key and weaponCode) win; `byModel` keys become lowercase file names.
 */
export function mergeWeaponCatalogs(
  base: Jyx2WeaponCatalog | null | undefined,
  overlay: WeaponCatalogOverlay | null | undefined
): Jyx2WeaponCatalog | null {
  if (!overlay) return base ?? null;
  const weapons: Record<string, Jyx2WeaponMeshDef> = { ...(base?.weapons ?? {}) };
  for (const [id, def] of Object.entries(overlay.weapons ?? {})) {
    if (!def || typeof def !== 'object') continue;
    const prev = weapons[id];
    const merged = { ...(prev ?? {}), ...def, id } as Jyx2WeaponMeshDef;
    if (def.url || def.fbxUrl) {
      // A new mesh replaces the old one: drop the other URL field and the built-in texture.
      if (def.url && !def.fbxUrl) delete merged.fbxUrl;
      if (def.fbxUrl && !def.url) delete merged.url;
      if (prev && def.textureUrl === undefined) delete merged.textureUrl;
      if (def.stripRootTransform === undefined) merged.stripRootTransform = false;
    }
    merged.stripRootTransform = Boolean(merged.stripRootTransform);
    if (!getWeaponMeshUrl(merged)) continue;
    weapons[id] = merged;
  }
  return {
    version: 1,
    defaults: { ...(base?.defaults ?? {}), ...(overlay.defaults ?? {}) },
    weapons,
    byModel: mergeMountMaps(base?.byModel, normalizeOverlayMounts(overlay.byModel, extractModelFilenameKey)),
    byRoleName: mergeMountMaps(base?.byRoleName, normalizeOverlayMounts(overlay.byRoleName, (k) => k.trim())),
    byCharacterId: mergeMountMaps(base?.byCharacterId, normalizeOverlayMounts(overlay.byCharacterId, (k) => k.trim())),
  };
}

/**
 * Exact Unity `Quaternion.Euler(rxDeg, ryDeg, rzDeg)` (intrinsic Z-X-Y -> qy * qx * qz)
 * converted into glTF/Three.js right-handed space via `ToGltfRot(q) = (q.x, -q.y, -q.z, q.w)`,
 * matching `Jyx3GltfSceneExporter.cs`.
 */
export function unityEulerToGltfQuat(
  rxDeg: number,
  ryDeg: number,
  rzDeg: number
): [number, number, number, number] {
  const d2r = Math.PI / 180;
  const hx = rxDeg * d2r * 0.5;
  const hy = ryDeg * d2r * 0.5;
  const hz = rzDeg * d2r * 0.5;
  const cx = Math.cos(hx);
  const sx = Math.sin(hx);
  const cy = Math.cos(hy);
  const sy = Math.sin(hy);
  const cz = Math.cos(hz);
  const sz = Math.sin(hz);

  // qyx = qy * qx
  const yxW = cy * cx;
  const yxX = cy * sx;
  const yxY = sy * cx;
  const yxZ = -sy * sx;

  // q = qyx * qz
  const qw = yxW * cz - yxZ * sz;
  const qx = yxX * cz + yxY * sz;
  const qy = yxY * cz - yxX * sz;
  const qz = yxW * sz + yxZ * cz;

  return [
    Number(qx.toFixed(6)),
    Number((-qy).toFixed(6)),
    Number((-qz).toFixed(6)),
    Number(qw.toFixed(6)),
  ];
}

/**
 * Resolves the effective JYX2 `WeaponPartType` code (0 = unarmed, 1 = sword, 2 = knife, 3 = spear/staff).
 * Respects explicit `weaponCode === 0` (e.g., 六脉神剑 is `yujian` with `weaponCode = 0` — barehand sword qi!).
 */
export function resolveEffectiveWeaponCode(
  weaponCode?: number | null,
  category?: SkillCategory
): number {
  if (typeof weaponCode === 'number' && Number.isFinite(weaponCode) && weaponCode >= 0) {
    return Math.round(weaponCode);
  }
  if (category === 'yujian') return 1;
  if (category === 'shuadao') return 2;
  if (category === 'qimen') return 3;
  return 0;
}

export function extractModelFilenameKey(modelUrl?: string | null): string {
  if (!modelUrl) return '';
  const clean = modelUrl.split(/[?#]/)[0].trim();
  const base = clean.split('/').pop() ?? '';
  return base.toLowerCase();
}

export type WeaponBoneFamily = 'quickrig' | 'mixamo' | 'bip' | 'cc' | 'other';

export function detectWeaponBoneFamily(boneName?: string | null): WeaponBoneFamily {
  const lower = (boneName ?? '').toLowerCase();
  if (lower.includes('quickrig')) return 'quickrig';
  if (lower.includes('mixamorig')) return 'mixamo';
  if (lower.includes('bip001')) return 'bip';
  if (lower.includes('cc_base')) return 'cc';
  return 'other';
}

export type WeaponMountResolutionSource = 'byCharacterId' | 'byRoleName' | 'byModel' | 'donor';

export interface ResolvedWeaponMount {
  spec: Jyx2WeaponMountSpec;
  source: WeaponMountResolutionSource;
}

function isSafeDonorForDefaultWeapon(
  donor: Jyx2WeaponMountSpec,
  catalog: Jyx2WeaponCatalog
): boolean {
  // Never copy a custom tiny-GLB weapon's calibrated 130x-160x scale onto a 1m built-in default FBX.
  const donorWeapon = catalog.weapons[donor.weaponId];
  if (!donorWeapon) return false;
  const isBuiltinDefaultOrFbx =
    Boolean(donorWeapon.fbxUrl) ||
    Object.values(catalog.defaults).includes(donor.weaponId);
  if (!isBuiltinDefaultOrFbx) return false;
  const absScales = donor.scale.map((v) => Math.abs(v));
  const maxS = Math.max(...absScales);
  const minS = Math.min(...absScales);
  if (maxS <= 0 || maxS / Math.max(1e-6, minS) > 4) return false;
  if (detectWeaponBoneFamily(donor.bindBone) === 'mixamo' && maxS > 10) return false;
  return true;
}

function adaptDonorMountForWeapon(
  donor: Jyx2WeaponMountSpec,
  targetWeaponCode: number,
  targetWeaponId: string,
  catalog: Jyx2WeaponCatalog
): Jyx2WeaponMountSpec | null {
  if (!isSafeDonorForDefaultWeapon(donor, catalog)) return null;
  const donorAxis = catalog.weapons[donor.weaponId]?.bladeAxisZ ?? -1;
  const targetAxis = catalog.weapons[targetWeaponId]?.bladeAxisZ ?? -1;
  const flipZ = donorAxis !== targetAxis ? -1 : 1;
  return {
    weaponCode: targetWeaponCode,
    bindBone: donor.bindBone,
    weaponId: targetWeaponId,
    position: [...donor.position] as [number, number, number],
    quaternion: [...donor.quaternion] as [number, number, number, number],
    scale: [donor.scale[0], donor.scale[1], donor.scale[2] * flipZ],
  };
}

/**
 * Resolves the exact 1:1 weapon mount spec along with the lookup tier that matched,
 * allowing callers to reject cross-skeleton `byRoleName` mismatches (e.g. a Mixamo custom
 * character named "小龙女" or "张三丰" accidentally inheriting a QuickRig mount).
 */
export function resolveWeaponMountWithSource(
  catalog: Jyx2WeaponCatalog,
  weaponCode: number,
  opts: { roleName?: string; modelUrl?: string; characterId?: string; skipRoleName?: boolean }
): ResolvedWeaponMount | null {
  if (weaponCode <= 0) return null;
  const codeKey = String(weaponCode);
  const roleKey = opts.skipRoleName ? '' : (opts.roleName?.trim() ?? '');
  const modelKey = extractModelFilenameKey(opts.modelUrl);

  // 0. MOD mount for this exact character id
  const charMap = opts.characterId ? catalog.byCharacterId?.[opts.characterId] : undefined;
  if (charMap?.[codeKey]) {
    return { spec: charMap[codeKey], source: 'byCharacterId' };
  }

  // 1. Exact character ModelAsset mount (e.g. 杨过 LeftHand BigSword, 林平之 RightHand SinSword)
  const roleMap = roleKey ? catalog.byRoleName[roleKey] : undefined;
  if (roleMap?.[codeKey]) {
    return { spec: roleMap[codeKey], source: 'byRoleName' };
  }

  // 2. Exact character GLB model mount (works for renamed protagonist / custom MOD roles)
  const modelMap = modelKey ? catalog.byModel[modelKey] : undefined;
  if (modelMap?.[codeKey]) {
    return { spec: modelMap[codeKey], source: 'byModel' };
  }

  // 3. Character has calibrated mount for another weaponCode -> reuse hand bone & scale only when safe!
  const defaultWeaponId = catalog.defaults[codeKey] ?? catalog.defaults['1'];
  if (!defaultWeaponId || !catalog.weapons[defaultWeaponId]) return null;

  const donorMap = charMap ?? roleMap ?? modelMap;
  if (donorMap) {
    const donor =
      donorMap['1'] ?? donorMap['2'] ?? donorMap['3'] ?? Object.values(donorMap)[0];
    if (donor) {
      const adapted = adaptDonorMountForWeapon(donor, weaponCode, defaultWeaponId, catalog);
      if (adapted) return { spec: adapted, source: 'donor' };
    }
  }

  return null;
}

/**
 * Resolves the exact 1:1 weapon mount spec for a character from the exported JYX2 weapon catalog.
 * Returns `null` if the character has no explicit entry in the catalog (caller can fall back to
 * automatic right-hand bone detection).
 */
export function resolveWeaponMountFromCatalog(
  catalog: Jyx2WeaponCatalog,
  weaponCode: number,
  opts: { roleName?: string; modelUrl?: string; characterId?: string }
): Jyx2WeaponMountSpec | null {
  return resolveWeaponMountWithSource(catalog, weaponCode, opts)?.spec ?? null;
}

/** Converts intrinsic XYZ Euler angles in degrees into a unit quaternion `[x, y, z, w]` (#1568). */
export function eulerDegToQuat(
  rxDeg: number,
  ryDeg: number,
  rzDeg: number
): [number, number, number, number] {
  const d2r = Math.PI / 180;
  const hx = rxDeg * d2r * 0.5;
  const hy = ryDeg * d2r * 0.5;
  const hz = rzDeg * d2r * 0.5;
  const cx = Math.cos(hx);
  const sx = Math.sin(hx);
  const cy = Math.cos(hy);
  const sy = Math.sin(hy);
  const cz = Math.cos(hz);
  const sz = Math.sin(hz);
  // Intrinsic XYZ: qx * qy * qz
  const x = sx * cy * cz + cx * sy * sz;
  const y = cx * sy * cz - sx * cy * sz;
  const z = cx * cy * sz + sx * sy * cz;
  const w = cx * cy * cz - sx * sy * sz;
  const len = Math.hypot(x, y, z, w) || 1;
  return [
    Math.round((x / len) * 1e6) / 1e6,
    Math.round((y / len) * 1e6) / 1e6,
    Math.round((z / len) * 1e6) / 1e6,
    Math.round((w / len) * 1e6) / 1e6,
  ];
}

/** Converts a quaternion `[x, y, z, w]` into intrinsic XYZ Euler degrees rounded to 0.1° (#1568). */
export function quatToEulerDeg(
  q: readonly [number, number, number, number]
): [number, number, number] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  const x = q[0] / len;
  const y = q[1] / len;
  const z = q[2] / len;
  const w = q[3] / len;

  const sinY = Math.max(-1, Math.min(1, 2 * (w * y + x * z)));
  const ry = Math.asin(sinY);
  let rx = 0;
  let rz = 0;
  if (Math.abs(sinY) < 0.99999) {
    rx = Math.atan2(2 * (w * x - y * z), 1 - 2 * (x * x + y * y));
    rz = Math.atan2(2 * (w * z - x * y), 1 - 2 * (y * y + z * z));
  } else {
    rx = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + z * z));
    rz = 0;
  }
  const r2d = 180 / Math.PI;
  const round1 = (v: number) => Math.round(v * r2d * 10) / 10;
  return [round1(rx), round1(ry), round1(rz)];
}
