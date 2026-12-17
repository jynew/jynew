import type { SkillCategory } from '../../schema/modSchema';

export interface Jyx2WeaponMeshDef {
  id: string;
  fbxUrl: string;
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

function adaptDonorMountForWeapon(
  donor: Jyx2WeaponMountSpec,
  targetWeaponCode: number,
  targetWeaponId: string,
  catalog: Jyx2WeaponCatalog
): Jyx2WeaponMountSpec {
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
 * Resolves the exact 1:1 weapon mount spec for a character from the exported JYX2 weapon catalog.
 * Returns `null` if the character has no explicit entry in the catalog (caller can fall back to
 * automatic right-hand bone detection).
 */
export function resolveWeaponMountFromCatalog(
  catalog: Jyx2WeaponCatalog,
  weaponCode: number,
  opts: { roleName?: string; modelUrl?: string }
): Jyx2WeaponMountSpec | null {
  if (weaponCode <= 0) return null;
  const codeKey = String(weaponCode);
  const roleKey = opts.roleName?.trim() ?? '';
  const modelKey = extractModelFilenameKey(opts.modelUrl);

  // 1. Exact character ModelAsset mount (e.g. 杨过 LeftHand BigSword, 林平之 RightHand SinSword)
  const roleMap = roleKey ? catalog.byRoleName[roleKey] : undefined;
  if (roleMap?.[codeKey]) {
    return roleMap[codeKey];
  }

  // 2. Exact character GLB model mount (works for renamed protagonist / custom MOD roles)
  const modelMap = modelKey ? catalog.byModel[modelKey] : undefined;
  if (modelMap?.[codeKey]) {
    return modelMap[codeKey];
  }

  // 3. Character has calibrated mount for another weaponCode (e.g. 林平之 has Sword calibrated at scale=100,
  //    then learns a Knife/Spear manual) -> reuse their exact hand bone & scale with the target default weapon!
  const defaultWeaponId = catalog.defaults[codeKey] ?? catalog.defaults['1'];
  if (!defaultWeaponId || !catalog.weapons[defaultWeaponId]) return null;

  const donorMap = roleMap ?? modelMap;
  if (donorMap) {
    const donor =
      donorMap['1'] ?? donorMap['2'] ?? donorMap['3'] ?? Object.values(donorMap)[0];
    if (donor) {
      return adaptDonorMountForWeapon(donor, weaponCode, defaultWeaponId, catalog);
    }
  }

  return null;
}
