import * as THREE from 'three';
import { getRuntimeAssetContextVersion } from '../../assets/assetResolver';
import { getCustomClips, parseCustomClipRef } from '../../assets/customClips';
import { stripModelVariant } from '../../assets/modelProfiles';
import type {
  CustomAnimationClipDef,
  HumanoidAvatarConfig,
  SkillDef,
} from '../../core/schema/modSchema';
import { loadNativeModelAsset } from '../core/AssetCache';
import { findClipByName } from './CharacterMotion';
import {
  autoDetectHumanoidBoneMap,
  canBindClipDirectlyToSkeleton,
  retargetClipFromGlbToAvatar,
  type CalibratedTPose,
} from './HumanoidRetargeter';

const clipMetaCache = new Map<string, Array<{ name: string; duration: number }>>();
const clipMetaInflight = new Map<string, Promise<Array<{ name: string; duration: number }>>>();

/**
 * Inspects animation clip names & durations inside a model/animation GLB without mounting a WebGL preview (#1563/#1566).
 */
export async function inspectModelClipNames(
  url: string
): Promise<Array<{ name: string; duration: number }>> {
  const cleanUrl = stripModelVariant(url.trim());
  if (!cleanUrl) return [];
  const cacheKey = `${cleanUrl}::${getRuntimeAssetContextVersion()}`;
  const cached = clipMetaCache.get(cacheKey);
  if (cached) return cached;
  const inflight = clipMetaInflight.get(cacheKey);
  if (inflight) return inflight;

  const task = loadNativeModelAsset(cleanUrl)
    .then(({ animations }) => {
      const list = animations.map((clip, idx) => ({
        name: clip.name?.trim() || `Clip_${idx}`,
        duration: Number.isFinite(clip.duration) ? Math.round(clip.duration * 100) / 100 : 0,
      }));
      clipMetaCache.set(cacheKey, list);
      clipMetaInflight.delete(cacheKey);
      return list;
    })
    .catch(() => {
      clipMetaInflight.delete(cacheKey);
      return [];
    });

  clipMetaInflight.set(cacheKey, task);
  return task;
}

/** Exact parity with runtime `findClipByName` for checking whether a clip name exists in a GLB clip list (#1563). */
export function clipNameMatchesList(clipNames: string[], query: string): boolean {
  if (!query.trim() || clipNames.length === 0) return false;
  const stubs = clipNames.map((name) => ({ name }) as THREE.AnimationClip);
  return Boolean(findClipByName(stubs, query));
}

/** Resolves a `clip:<id>` reference (or direct id fallback) against the active MOD's custom clip library (#1566). */
export function resolveCustomClipDef(
  ref: string | undefined | null,
  explicitList?: CustomAnimationClipDef[]
): CustomAnimationClipDef | null {
  if (!ref?.trim()) return null;
  const parsedId = parseCustomClipRef(ref);
  if (!parsedId) return null;
  const list = explicitList ?? getCustomClips();
  return list.find((c) => c.id === parsedId) ?? null;
}

/**
 * Loads a shared custom animation clip GLB and adapts it for `targetRoot` (direct bind when bones
 * match, otherwise retargeting via `retargetClipFromGlbToAvatar` using target/source avatar maps) (#1566).
 */
export async function loadAndAdaptCustomClip(
  clipDef: CustomAnimationClipDef,
  targetRoot: THREE.Object3D,
  opts?: { targetAvatar?: HumanoidAvatarConfig; cachedTargetTPose?: CalibratedTPose }
): Promise<THREE.AnimationClip | null> {
  try {
    const loaded = await loadNativeModelAsset(stripModelVariant(clipDef.glbPath));
    if (!loaded.animations.length) return null;
    const rawClip = clipDef.clipName?.trim()
      ? findClipByName(loaded.animations, clipDef.clipName) ?? loaded.animations[0]
      : loaded.animations[0];
    if (!rawClip) return null;

    const targetAvatar = opts?.targetAvatar;
    const targetHasAvatar = Boolean(
      targetAvatar &&
        targetAvatar.enabled !== false &&
        Object.keys(targetAvatar.boneMap ?? {}).length >= 3
    );
    const directMatch = canBindClipDirectlyToSkeleton(rawClip, targetRoot);

    if (targetHasAvatar && targetAvatar) {
      if (directMatch && !clipDef.sourceAvatar) return rawClip;
      return retargetClipFromGlbToAvatar(rawClip, loaded.root, targetRoot, targetAvatar, {
        donorAvatar: clipDef.sourceAvatar,
        cachedTargetTPose: opts?.cachedTargetTPose,
      });
    }

    if (directMatch) return rawClip;

    // Best-effort auto-detected retargeting when target has no explicit HumanoidAvatarConfig
    const autoTargetMap = autoDetectHumanoidBoneMap(targetRoot) as Record<string, string>;
    const autoDonorMap =
      clipDef.sourceAvatar && Object.keys(clipDef.sourceAvatar.boneMap ?? {}).length >= 3
        ? clipDef.sourceAvatar.boneMap
        : (autoDetectHumanoidBoneMap(loaded.root) as Record<string, string>);
    if (Object.keys(autoTargetMap).length >= 3 && Object.keys(autoDonorMap).length >= 3) {
      return retargetClipFromGlbToAvatar(
        rawClip,
        loaded.root,
        targetRoot,
        { enabled: true, autoAlignTPose: true, boneMap: autoTargetMap },
        { donorAvatar: { enabled: true, autoAlignTPose: true, boneMap: autoDonorMap } }
      );
    }

    return rawClip;
  } catch {
    return null;
  }
}

/**
 * Pure helper for batch-applying a source skill's motion bindings to other skills in the same category (#1563).
 */
export function applySkillMotionBindingsToCategory(
  skills: SkillDef[],
  sourceSkill: SkillDef,
  mode: 'fill-empty' | 'overwrite',
  includeNumericMotion = false
): { updatedCount: number } {
  let updatedCount = 0;
  const srcCustom = sourceSkill.customMotionClips ?? {};
  const srcMotion = sourceSkill.motion ?? {};
  const customKeys = Object.keys(srcCustom) as Array<keyof typeof srcCustom>;
  const motionKeys = includeNumericMotion
    ? (Object.keys(srcMotion) as Array<keyof typeof srcMotion>)
    : [];
  if (customKeys.length === 0 && motionKeys.length === 0) return { updatedCount: 0 };

  for (const s of skills) {
    if (s.id === sourceSkill.id || s.category !== sourceSkill.category) continue;
    let changed = false;
    if (customKeys.length > 0) {
      const next = { ...(s.customMotionClips ?? {}) };
      for (const k of customKeys) {
        const val = srcCustom[k];
        if (!val) continue;
        if (mode === 'overwrite' || !next[k]) {
          if (next[k] !== val) {
            next[k] = val;
            changed = true;
          }
        }
      }
      if (changed) s.customMotionClips = Object.keys(next).length > 0 ? next : undefined;
    }
    if (motionKeys.length > 0) {
      const nextM = { ...(s.motion ?? {}) };
      let mChanged = false;
      for (const k of motionKeys) {
        const val = srcMotion[k];
        if (val === undefined) continue;
        if (mode === 'overwrite' || nextM[k] === undefined) {
          if (nextM[k] !== val) {
            nextM[k] = val;
            mChanged = true;
          }
        }
      }
      if (mChanged) {
        s.motion = Object.keys(nextM).length > 0 ? nextM : undefined;
        changed = true;
      }
    }
    if (changed) updatedCount++;
  }
  return { updatedCount };
}
