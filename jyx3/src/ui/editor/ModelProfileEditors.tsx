import React, { useEffect, useState } from 'react';
import { Film, Play, Plus, RotateCcw, Sparkles, Trash2, Upload, UserCheck, Wind } from 'lucide-react';
import { makeCustomClipRef, parseCustomClipRef } from '../../assets/customClips';
import type {
  CustomAnimationClipDef,
  CustomSkillMotionClips,
  HumanoidAvatarConfig,
  ModelProfile,
  SpringBoneConfig,
  SpringColliderConfig,
} from '../../core/schema/modSchema';
import {
  HUMANOID_BONE_GROUPS,
  HUMANOID_BONE_KEYS,
  HUMANOID_BONE_LABELS,
  applyCustomBoneMappingToSkeleton,
  autoDetectHumanoidBoneMap,
  deleteCustomBoneMappingPreset,
  loadCustomBoneMappingPresets,
  parseCustomBoneMappingText,
  saveCustomBoneMappingPreset,
  type CustomBoneMappingPreset,
  type HumanoidBoneKey,
} from '../../engine/character/HumanoidRetargeter';
import { loadJyx2MotionBank, peekJyx2MotionBank } from '../../engine/character/Jyx2MotionBank';
import type { SpringBoneCandidate } from '../../engine/character/SpringBoneSolver';
import { useEditorStore } from '../../store/editorStore';
import { t as tr } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { CustomClipLibraryModal } from './CustomClipLibraryModal';
import { SignedNumberInput } from './SignedNumberInput';

export const EMPTY_SPRING_BONES: SpringBoneConfig[] = [];
export const EMPTY_SPRING_COLLIDERS: SpringColliderConfig[] = [];

export const CHARACTER_CLIP_SLOTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'idle', label: '待机 (idle)' },
  { key: 'walk', label: '行走 (walk)' },
  { key: 'run', label: '奔跑 (run)' },
  { key: 'battle_idle', label: '战斗待机 (battle_idle)' },
  { key: 'attack', label: '攻击 (attack)' },
  { key: 'hit', label: '受击 (hit)' },
  { key: 'die', label: '倒地 (die)' },
  { key: 'stun', label: '眩晕 (stun)' },
  { key: 'use_item', label: '使用物品 (use_item)' },
  { key: 'anqi', label: '暗器 (anqi)' },
];

export const SKILL_CLIP_SLOTS: ReadonlyArray<{ key: keyof CustomSkillMotionClips; label: string }> = [
  { key: 'attack', label: '攻击' },
  { key: 'idle', label: '待机' },
  { key: 'move', label: '移动' },
  { key: 'hurt', label: '受击' },
  { key: 'stun', label: '眩晕' },
];

export const DEFAULT_PREVIEW_CLIPS: ReadonlyArray<{ id: number; label: string }> = [
  { id: 0, label: '站立待机' },
  { id: 1, label: '地图行走' },
  { id: 2, label: '战斗待机' },
  { id: 3, label: '受击' },
  { id: 4, label: '眩晕' },
  { id: 5, label: '暗器' },
  { id: 6, label: '使用物品' },
  { id: 7, label: '倒地' },
  { id: 9, label: '世界待机' },
];

export interface InspectedBoneInfo {
  allBones: string[];
  candidates: SpringBoneCandidate[];
  bodyColliders: SpringColliderConfig[];
}

export function useModelProfileMutator(modelUrlKey: string) {
  const mutateMod = useEditorStore((s) => s.mutateMod);
  return (updater: (profile: ModelProfile) => void, coalesceKey?: string) => {
    if (!modelUrlKey) return;
    mutateMod(
      (d) => {
        const profiles = d.modelProfiles ?? {};
        const nextProfile: ModelProfile = JSON.parse(
          JSON.stringify(profiles[modelUrlKey] ?? {})
        );
        updater(nextProfile);
        if (nextProfile.springBones && nextProfile.springBones.length === 0) {
          delete nextProfile.springBones;
        }
        if (nextProfile.springColliders && nextProfile.springColliders.length === 0) {
          delete nextProfile.springColliders;
        }
        if (nextProfile.clipMap && Object.keys(nextProfile.clipMap).length === 0) {
          delete nextProfile.clipMap;
        }
        if (nextProfile.skillClipMap && Object.keys(nextProfile.skillClipMap).length === 0) {
          delete nextProfile.skillClipMap;
        }
        if (
          nextProfile.humanoidAvatar &&
          Object.keys(nextProfile.humanoidAvatar.boneMap ?? {}).length === 0 &&
          !nextProfile.humanoidAvatar.enabled
        ) {
          delete nextProfile.humanoidAvatar;
        }
        if (Object.keys(nextProfile).length > 0) {
          profiles[modelUrlKey] = nextProfile;
          d.modelProfiles = profiles;
        } else if (d.modelProfiles) {
          delete d.modelProfiles[modelUrlKey];
          if (Object.keys(d.modelProfiles).length === 0) {
            delete d.modelProfiles;
          }
        }
      },
      true,
      coalesceKey
    );
  };
}

// ============================================================================
// 1. Spring Bone Hair / Cloth Secondary Physics Editor
// ============================================================================

export const ModelSpringBoneEditor: React.FC<{
  modelUrl: string;
  boneInfo: InspectedBoneInfo | null;
}> = ({ modelUrl, boneInfo }) => {
  useLocale();
  const mod = useEditorStore((s) => s.mod);
  const mutateModelProfile = useModelProfileMutator(modelUrl);
  const [newSpringBoneName, setNewSpringBoneName] = useState('');
  const [newColliderBoneName, setNewColliderBoneName] = useState('');

  const modelProfile = modelUrl ? mod.modelProfiles?.[modelUrl] : undefined;
  const springBones = modelProfile?.springBones ?? EMPTY_SPRING_BONES;
  const springColliders = modelProfile?.springColliders ?? EMPTY_SPRING_COLLIDERS;

  const mutateModelSpringProfile = (
    updater: (state: {
      springBones: SpringBoneConfig[];
      springColliders: SpringColliderConfig[];
    }) => void,
    coalesceKey?: string
  ) => {
    mutateModelProfile((profile) => {
      const nextBones = [...(profile.springBones ?? [])];
      const nextColliders = [...(profile.springColliders ?? [])];
      updater({ springBones: nextBones, springColliders: nextColliders });
      if (nextBones.length > 0) profile.springBones = nextBones;
      else delete profile.springBones;
      if (nextColliders.length > 0) profile.springColliders = nextColliders;
      else delete profile.springColliders;
    }, coalesceKey);
  };

  return (
    <div data-testid="spring-bone-editor-section" className="space-y-3 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wind className="h-4 w-4 text-emerald-400" />
          <span className="font-bold text-emerald-200">
            {tr('布料 / 头发骨骼物理 (Spring Bone)')}
          </span>
          <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
            {springBones.length} {tr('条骨骼链')} · {springColliders.length} {tr('个碰撞体')}
          </span>
        </div>
        <span className="text-[10px] text-stone-400">
          {tr('按模型路径保存在 data/model-profiles.json')}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-stone-400">
          {tr('为角色的头发、飘带、衣摆、披风等次级骨骼添加实时随动物理（探索、战斗与上方 3D 预览均自动生效）。')}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="spring-bone-autodetect-btn"
            disabled={!boneInfo || boneInfo.candidates.length === 0}
            onClick={() => {
              if (!boneInfo) return;
              mutateModelSpringProfile(({ springBones: list, springColliders: cols }) => {
                const existingRoots = new Set(list.map((b) => b.rootBone));
                for (const cand of boneInfo.candidates) {
                  if (!existingRoots.has(cand.rootBone)) {
                    list.push({ ...cand.suggestedConfig });
                    existingRoots.add(cand.rootBone);
                  }
                }
                if (cols.length === 0 && boneInfo.bodyColliders.length > 0) {
                  cols.push(...boneInfo.bodyColliders);
                }
              });
            }}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/60 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
            title={
              boneInfo && boneInfo.candidates.length > 0
                ? tr('检测到 {count} 条头发/布料候选骨骼链', {
                    count: boneInfo.candidates.length,
                  })
                : tr('当前模型未检测到常见头发/布料命名骨骼，可在下方手动选择骨骼添加')
            }
          >
            <Sparkles className="h-3 w-3" />
            {tr('自动检测头发/衣摆骨骼')}
            {boneInfo && boneInfo.candidates.length > 0 ? ` (${boneInfo.candidates.length})` : ''}
          </button>
          {springBones.length > 0 && (
            <button
              type="button"
              onClick={() =>
                mutateModelSpringProfile(({ springBones: list, springColliders: cols }) => {
                  list.length = 0;
                  cols.length = 0;
                })
              }
              className="rounded-lg border border-rose-800/60 bg-rose-950/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-900/50"
            >
              {tr('全部清空')}
            </button>
          )}
        </div>
      </div>

      {/* Add Spring Bone Chain Row */}
      <div className="flex flex-wrap items-center gap-2">
        {boneInfo && boneInfo.allBones.length > 0 ? (
          <select
            value={newSpringBoneName}
            onChange={(e) => setNewSpringBoneName(e.target.value)}
            className="min-w-[180px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-[11px] text-stone-200"
          >
            <option value="">
              {tr('选择起始根骨骼（共 {count} 根骨骼）…', {
                count: boneInfo.allBones.length,
              })}
            </option>
            {boneInfo.allBones.map((bn) => (
              <option key={bn} value={bn}>
                {bn}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={newSpringBoneName}
            onChange={(e) => setNewSpringBoneName(e.target.value)}
            placeholder={tr('输入根骨骼名称（如 Hair_Back_01 / Skirt_L_01）')}
            className="min-w-[180px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-[11px] text-stone-200"
          />
        )}
        <button
          type="button"
          disabled={!newSpringBoneName.trim()}
          onClick={() => {
            const rootBone = newSpringBoneName.trim();
            if (!rootBone) return;
            mutateModelSpringProfile(({ springBones: list }) => {
              if (list.some((b) => b.rootBone === rootBone)) return;
              list.push({
                rootBone,
                stiffness: 0.85,
                drag: 0.45,
                gravity: 0.35,
                hitRadius: 0.03,
                maxAngleDeg: 60,
                windFactor: 0.45,
              });
            });
            setNewSpringBoneName('');
          }}
          className="flex items-center gap-1 rounded-lg border border-emerald-600/60 bg-emerald-600/20 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" /> {tr('添加骨骼链')}
        </button>
      </div>

      {/* Active Spring Bone Chains */}
      {springBones.length > 0 && (
        <div className="space-y-2">
          {springBones.map((sb, idx) => (
            <div
              key={`${sb.rootBone}-${idx}`}
              className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/80 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-emerald-300">
                  {sb.rootBone}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    mutateModelSpringProfile(({ springBones: list }) => {
                      list.splice(idx, 1);
                    })
                  }
                  className="rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-rose-900/50"
                >
                  {tr('移除')}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {(
                  [
                    ['stiffness', tr('回弹刚度'), 0, 3, 0.05, (v: number) => v.toFixed(2)],
                    ['drag', tr('阻尼'), 0.05, 0.95, 0.05, (v: number) => v.toFixed(2)],
                    ['gravity', tr('重力'), 0, 2.5, 0.05, (v: number) => v.toFixed(2)],
                    ['windFactor', tr('风力响应'), 0, 2.5, 0.05, (v: number) => v.toFixed(2)],
                    ['maxAngleDeg', tr('最大摆角'), 10, 120, 5, (v: number) => `${Math.round(v)}°`],
                    ['hitRadius', tr('碰撞半径'), 0, 0.25, 0.01, (v: number) => `${v.toFixed(2)}m`],
                  ] as const
                ).map(([field, label, min, max, step, fmt]) => {
                  const val = Number(sb[field] ?? 0);
                  return (
                    <label key={field} className="block text-[10px] text-stone-400">
                      <div className="mb-0.5 flex justify-between">
                        <span>{label}</span>
                        <span className="font-mono text-stone-200">{fmt(val)}</span>
                      </div>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={val}
                        onChange={(e) => {
                          const nextV = Number(e.target.value);
                          mutateModelSpringProfile(
                            ({ springBones: list }) => {
                              if (list[idx]) {
                                list[idx] = { ...list[idx], [field]: nextV };
                              }
                            },
                            `spring:${modelUrl}:${idx}:${field}`
                          );
                        }}
                        className="w-full accent-emerald-400"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Body Colliders */}
      <div className="space-y-2 border-t border-stone-800 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-stone-300">
            {tr('防穿模躯干碰撞体 (Body Colliders)')}
          </span>
          <button
            type="button"
            disabled={!boneInfo || boneInfo.bodyColliders.length === 0}
            onClick={() => {
              if (!boneInfo) return;
              mutateModelSpringProfile(({ springColliders: cols }) => {
                const existing = new Set(cols.map((c) => c.boneName));
                for (const bc of boneInfo.bodyColliders) {
                  if (!existing.has(bc.boneName)) {
                    cols.push({ ...bc });
                    existing.add(bc.boneName);
                  }
                }
              });
            }}
            className="rounded border border-sky-600/50 bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
          >
            {tr('自动生成头/胸碰撞体')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {boneInfo && boneInfo.allBones.length > 0 ? (
            <select
              value={newColliderBoneName}
              onChange={(e) => setNewColliderBoneName(e.target.value)}
              className="min-w-[160px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
            >
              <option value="">{tr('选择附着骨骼（如 Head / Spine2）…')}</option>
              {boneInfo.allBones.map((bn) => (
                <option key={bn} value={bn}>
                  {bn}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={newColliderBoneName}
              onChange={(e) => setNewColliderBoneName(e.target.value)}
              placeholder={tr('附着骨骼名称（如 Bip001 Head）')}
              className="min-w-[160px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
            />
          )}
          <button
            type="button"
            disabled={!newColliderBoneName.trim()}
            onClick={() => {
              const boneName = newColliderBoneName.trim();
              if (!boneName) return;
              mutateModelSpringProfile(({ springColliders: cols }) => {
                cols.push({
                  boneName,
                  shape: 'sphere',
                  offset: [0, 0, 0],
                  radius: 0.12,
                });
              });
              setNewColliderBoneName('');
            }}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1 text-[11px] text-stone-200 hover:border-sky-500 disabled:opacity-40"
          >
            <Plus className="h-3 w-3" /> {tr('添加碰撞体')}
          </button>
        </div>

        {springColliders.length > 0 && (
          <div className="space-y-1.5">
            {springColliders.map((col, idx) => (
              <div
                key={`${col.boneName}-${idx}`}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-800 bg-stone-950/70 px-2.5 py-1.5 text-[10px]"
              >
                <span className="min-w-[100px] font-mono text-sky-300">{col.boneName}</span>
                <select
                  value={col.shape}
                  onChange={(e) => {
                    const shape = e.target.value as 'sphere' | 'capsule';
                    mutateModelSpringProfile(({ springColliders: cols }) => {
                      if (!cols[idx]) return;
                      cols[idx] = {
                        ...cols[idx],
                        shape,
                        tailOffset:
                          shape === 'capsule' ? cols[idx].tailOffset ?? [0, 0.16, 0] : undefined,
                      };
                    });
                  }}
                  className="rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-stone-200"
                >
                  <option value="sphere">{tr('球体')}</option>
                  <option value="capsule">{tr('胶囊')}</option>
                </select>
                <label className="flex items-center gap-1 text-stone-400">
                  {tr('半径')}
                  <SignedNumberInput
                    min={0.01}
                    max={1.0}
                    step={0.01}
                    precision={2}
                    emptyFallback={0.12}
                    value={col.radius}
                    onChange={(v) => {
                      const radius = Math.max(0.01, v ?? 0.12);
                      mutateModelSpringProfile(
                        ({ springColliders: cols }) => {
                          if (cols[idx]) cols[idx] = { ...cols[idx], radius };
                        },
                        `spring-col:${modelUrl}:${idx}:r`
                      );
                    }}
                    className="w-14 rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-200"
                  />
                </label>
                <label className="flex items-center gap-1 text-stone-400">
                  Y
                  <SignedNumberInput
                    min={-5}
                    max={5}
                    step={0.02}
                    precision={2}
                    emptyFallback={0}
                    value={col.offset?.[1] ?? 0}
                    onChange={(v) => {
                      const oy = v ?? 0;
                      mutateModelSpringProfile(
                        ({ springColliders: cols }) => {
                          if (cols[idx]) {
                            const prevOff = cols[idx].offset ?? [0, 0, 0];
                            cols[idx] = {
                              ...cols[idx],
                              offset: [prevOff[0], oy, prevOff[2]],
                            };
                          }
                        },
                        `spring-col:${modelUrl}:${idx}:oy`
                      );
                    }}
                    className="w-14 rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-200"
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    mutateModelSpringProfile(({ springColliders: cols }) => {
                      cols.splice(idx, 1);
                    })
                  }
                  className="ml-auto rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-rose-300 hover:bg-rose-900/50"
                >
                  {tr('删除')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 2. Custom Animation Clip Mapping Editor
// ============================================================================

export const ModelClipMappingEditor: React.FC<{
  modelUrl: string;
  clipList: string[];
  onPreviewGlbClip: (clipName: string) => void;
  onPreviewCustomClip: (clip: CustomAnimationClipDef | null) => void;
}> = ({ modelUrl, clipList, onPreviewGlbClip, onPreviewCustomClip }) => {
  useLocale();
  const mod = useEditorStore((s) => s.mod);
  const mutateModelProfile = useModelProfileMutator(modelUrl);
  const [clipLibraryOpen, setClipLibraryOpen] = useState(false);
  const [newSkillBindId, setNewSkillBindId] = useState('');

  const modelProfile = modelUrl ? mod.modelProfiles?.[modelUrl] : undefined;
  const clipMap = modelProfile?.clipMap;
  const skillClipMap = modelProfile?.skillClipMap;
  const customClips = mod.customClips ?? [];

  return (
    <div className="space-y-4 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-sky-400" />
          <span className="font-bold text-sky-200">
            {tr('自定义动画映射 (GLB 动作槽位)')}
          </span>
          <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
            {Object.keys(clipMap ?? {}).length} {tr('个槽位')} · {clipList.length} {tr('个片段')}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setClipLibraryOpen(true)}
          className="flex shrink-0 items-center gap-1 rounded border border-sky-600/60 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/20"
        >
          <Film className="h-3 w-3" /> {tr('管理自定义动画库')} ({customClips.length})
        </button>
      </div>

      <div className="text-[11px] text-stone-400">
        {tr('为自定义 GLB 模型的动作槽位指定具体动画片段名，未指定时自动按名称推断。')}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {CHARACTER_CLIP_SLOTS.map((slot) => {
          const val = clipMap?.[slot.key] ?? '';
          return (
            <div
              key={slot.key}
              className="flex items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-950/70 px-2.5 py-1.5"
            >
              <span className="w-28 shrink-0 text-[10px] text-stone-300">{tr(slot.label)}</span>
              {clipList.length > 0 || customClips.length > 0 ? (
                <select
                  value={val}
                  onChange={(e) => {
                    const next = e.target.value;
                    mutateModelProfile((p) => {
                      const map = { ...(p.clipMap ?? {}) };
                      if (next) map[slot.key] = next;
                      else delete map[slot.key];
                      if (Object.keys(map).length > 0) p.clipMap = map;
                      else delete p.clipMap;
                    });
                  }}
                  className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-100"
                >
                  <option value="">{tr('自动推断')}</option>
                  {customClips.length > 0 && (
                    <optgroup label={tr('MOD 自定义动画库')}>
                      {customClips.map((c) => (
                        <option key={c.id} value={makeCustomClipRef(c.id)}>
                          [库] {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {clipList.length > 0 && (
                    <optgroup label={tr('角色模型 GLB 片段')}>
                      {clipList.map((cn) => (
                        <option key={cn} value={cn}>
                          {cn}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {val &&
                    !clipList.includes(val) &&
                    !customClips.some((c) => makeCustomClipRef(c.id) === val) && (
                      <option value={val}>{val}</option>
                    )}
                </select>
              ) : (
                <input
                  value={val}
                  onChange={(e) => {
                    const next = e.target.value.trim();
                    mutateModelProfile((p) => {
                      const map = { ...(p.clipMap ?? {}) };
                      if (next) map[slot.key] = next;
                      else delete map[slot.key];
                      if (Object.keys(map).length > 0) p.clipMap = map;
                      else delete p.clipMap;
                    });
                  }}
                  placeholder={tr('片段名（留空自动）')}
                  className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-100"
                />
              )}
              <button
                type="button"
                disabled={!val}
                onClick={() => {
                  const clipId = parseCustomClipRef(val);
                  if (clipId) {
                    onPreviewCustomClip(customClips.find((c) => c.id === clipId) ?? null);
                  } else {
                    onPreviewCustomClip(null);
                    onPreviewGlbClip(val);
                  }
                }}
                className="flex shrink-0 items-center gap-0.5 rounded border border-sky-700/60 bg-sky-950/40 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/50 disabled:opacity-40"
              >
                <Play className="h-2.5 w-2.5" /> {tr('试播')}
              </button>
            </div>
          );
        })}
      </div>

      {/* Per-skill custom GLB clip bindings */}
      <div className="space-y-2 border-t border-stone-800/80 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-sky-200">{tr('武功专属动作绑定')}</span>
          <div className="flex items-center gap-1.5">
            <select
              value={newSkillBindId}
              onChange={(e) => setNewSkillBindId(e.target.value)}
              className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[10px] text-stone-200"
            >
              <option value="">{tr('选择要绑定的武功…')}</option>
              {mod.skills.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.id})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!newSkillBindId}
              onClick={() => {
                if (!newSkillBindId) return;
                mutateModelProfile((p) => {
                  const map = { ...(p.skillClipMap ?? {}) };
                  if (!map[newSkillBindId]) map[newSkillBindId] = {};
                  p.skillClipMap = map;
                });
                setNewSkillBindId('');
              }}
              className="rounded border border-sky-600/60 bg-sky-500/15 px-2 py-1 text-[10px] text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
            >
              + {tr('添加绑定')}
            </button>
          </div>
        </div>
        {skillClipMap && Object.keys(skillClipMap).length > 0 && (
          <div className="space-y-2">
            {Object.entries(skillClipMap).map(([sid, clips]) => {
              const sDef = mod.skills.find((s) => s.id === sid);
              return (
                <div
                  key={sid}
                  className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/70 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-200">
                      {sDef?.name ?? sid}{' '}
                      <span className="font-mono text-[10px] text-stone-500">({sid})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        mutateModelProfile((p) => {
                          if (!p.skillClipMap) return;
                          const next = { ...p.skillClipMap };
                          delete next[sid];
                          if (Object.keys(next).length > 0) p.skillClipMap = next;
                          else delete p.skillClipMap;
                        })
                      }
                      className="rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-[10px] text-rose-300"
                    >
                      {tr('移除')}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {SKILL_CLIP_SLOTS.map((slot) => {
                      const v = clips[slot.key] ?? '';
                      return (
                        <label key={slot.key} className="space-y-0.5 text-[10px] text-stone-400">
                          <span>{tr(slot.label)}</span>
                          {clipList.length > 0 || customClips.length > 0 ? (
                            <select
                              value={v}
                              onChange={(e) => {
                                const next = e.target.value;
                                mutateModelProfile((p) => {
                                  const map = { ...(p.skillClipMap ?? {}) };
                                  const entry = { ...(map[sid] ?? {}) };
                                  if (next) entry[slot.key] = next;
                                  else delete entry[slot.key];
                                  map[sid] = entry;
                                  p.skillClipMap = map;
                                });
                              }}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 text-[10px] text-stone-100"
                            >
                              <option value="">{tr('默认')}</option>
                              {customClips.length > 0 && (
                                <optgroup label={tr('MOD 自定义动画库')}>
                                  {customClips.map((c) => (
                                    <option key={c.id} value={makeCustomClipRef(c.id)}>
                                      [库] {c.name}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {clipList.length > 0 && (
                                <optgroup label={tr('角色模型 GLB 片段')}>
                                  {clipList.map((cn) => (
                                    <option key={cn} value={cn}>
                                      {cn}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {v &&
                                !clipList.includes(v) &&
                                !customClips.some((c) => makeCustomClipRef(c.id) === v) && (
                                  <option value={v}>{v}</option>
                                )}
                            </select>
                          ) : (
                            <input
                              value={v}
                              onChange={(e) => {
                                const next = e.target.value.trim();
                                mutateModelProfile((p) => {
                                  const map = { ...(p.skillClipMap ?? {}) };
                                  const entry = { ...(map[sid] ?? {}) };
                                  if (next) entry[slot.key] = next;
                                  else delete entry[slot.key];
                                  map[sid] = entry;
                                  p.skillClipMap = map;
                                });
                              }}
                              placeholder={tr('默认')}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 text-[10px] text-stone-100"
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <CustomClipLibraryModal
        open={clipLibraryOpen}
        onClose={() => setClipLibraryOpen(false)}
        defaultPreviewUrl={modelUrl || undefined}
      />
    </div>
  );
};

// ============================================================================
// 3. Humanoid Avatar Bone Mapping Editor (with signed T-Pose inputs, #1583)
// ============================================================================

export const ModelHumanoidAvatarEditor: React.FC<{
  modelUrl: string;
  boneInfo: InspectedBoneInfo | null;
  previewBuiltInClipId: number | null;
  onChangePreviewBuiltInClipId: (id: number | null) => void;
  showCalibratedTPose: boolean;
  onChangeShowCalibratedTPose: (show: boolean) => void;
}> = ({
  modelUrl,
  boneInfo,
  previewBuiltInClipId,
  onChangePreviewBuiltInClipId,
  showCalibratedTPose,
  onChangeShowCalibratedTPose,
}) => {
  useLocale();
  const mod = useEditorStore((s) => s.mod);
  const mutateModelProfile = useModelProfileMutator(modelUrl);
  const [selectedOffsetBone, setSelectedOffsetBone] = useState<HumanoidBoneKey>('leftUpperArm');
  const [motionBankClips, setMotionBankClips] = useState<Array<{ id: number; name: string }>>([]);
  const [boneImportOpen, setBoneImportOpen] = useState(false);
  const [boneImportText, setBoneImportText] = useState('');
  const [boneImportStatus, setBoneImportStatus] = useState('');
  const [boneFallbackAuto, setBoneFallbackAuto] = useState(true);
  const [bonePresetName, setBonePresetName] = useState('');
  const [bonePresets, setBonePresets] = useState<CustomBoneMappingPreset[]>(() =>
    loadCustomBoneMappingPresets()
  );

  const humanoidAvatar = modelUrl ? mod.modelProfiles?.[modelUrl]?.humanoidAvatar : undefined;

  useEffect(() => {
    if (motionBankClips.length > 0) return;
    const apply = (bank: NonNullable<ReturnType<typeof peekJyx2MotionBank>>) => {
      const items = Object.entries(bank.index.clips)
        .map(([id, take]) => ({ id: Number(id), name: take.name }))
        .filter((x) => Number.isFinite(x.id))
        .sort((a, b) => a.id - b.id);
      setMotionBankClips(items);
    };
    const cached = peekJyx2MotionBank();
    if (cached) apply(cached);
    else {
      void loadJyx2MotionBank().then((b) => {
        if (b) apply(b);
      });
    }
  }, [motionBankClips.length]);

  const setTPoseOffsetAxis = (axisIdx: number, deg: number) => {
    mutateModelProfile((p) => {
      const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
        enabled: true,
        boneMap: {},
        autoAlignTPose: true,
      };
      const offsets = { ...(prev.tPoseOffsets ?? {}) };
      const tuple: [number, number, number] = [
        ...(offsets[selectedOffsetBone] ?? [0, 0, 0]),
      ] as [number, number, number];
      tuple[axisIdx] = deg;
      offsets[selectedOffsetBone] = tuple;
      p.humanoidAvatar = { ...prev, tPoseOffsets: offsets };
    }, `avatar-off:${modelUrl}:${selectedOffsetBone}:${axisIdx}`);
  };

  return (
    <div className="space-y-4 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-violet-400" />
          <span className="font-bold text-violet-200">
            {tr('人形骨骼映射 (Humanoid Avatar)')}
          </span>
          <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
            {Object.keys(humanoidAvatar?.boneMap ?? {}).length}/{HUMANOID_BONE_KEYS.length}{' '}
            {tr('已映射')}
          </span>
        </div>
        <span className="text-[10px] text-stone-400">
          {tr('映射后可共用内置动作库 (motion.bin)')}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-stone-200">
          <input
            type="checkbox"
            checked={humanoidAvatar?.enabled !== false}
            onChange={(e) => {
              const enabled = e.target.checked;
              mutateModelProfile((p) => {
                const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                  enabled: true,
                  boneMap: {},
                  autoAlignTPose: true,
                };
                p.humanoidAvatar = { ...prev, enabled };
              });
            }}
            className="accent-violet-400"
          />
          {tr('启用人形骨骼重定向')}
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!boneInfo || boneInfo.allBones.length === 0}
            onClick={() => {
              if (!boneInfo) return;
              const detected = autoDetectHumanoidBoneMap(boneInfo.allBones);
              mutateModelProfile((p) => {
                const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                  enabled: true,
                  boneMap: {},
                  autoAlignTPose: true,
                };
                p.humanoidAvatar = {
                  ...prev,
                  enabled: true,
                  boneMap: detected as Record<string, string>,
                };
              });
            }}
            className="flex items-center gap-1 rounded-lg border border-violet-500/60 bg-violet-500/15 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
          >
            <Sparkles className="h-3 w-3" /> {tr('自动识别骨骼')}
          </button>
          <button
            type="button"
            onClick={() => setBoneImportOpen((v) => !v)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              boneImportOpen
                ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                : 'border-sky-600/60 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
            }`}
          >
            <Upload className="h-3 w-3" /> {tr('导入映射 / 预设')}
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeShowCalibratedTPose(false);
              onChangePreviewBuiltInClipId(null);
              mutateModelProfile((p) => {
                delete p.humanoidAvatar;
              });
            }}
            className="rounded-lg border border-rose-800/60 bg-rose-950/35 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-900/50"
          >
            {tr('清空映射')}
          </button>
        </div>
      </div>

      {/* Custom Bone Mapping Import & Presets */}
      {boneImportOpen && (
        <div className="space-y-3 rounded-xl border border-sky-800/60 bg-stone-950/75 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-sky-200">
              {tr('导入自定义骨骼映射')}
            </span>
            <label className="flex cursor-pointer items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-200 hover:bg-stone-800">
              <Upload className="h-3 w-3" />
              <span>{tr('从文件读取')}</span>
              <input
                type="file"
                accept=".json,.txt,.csv,.tsv,.md"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      setBoneImportText(reader.result);
                      setBoneImportStatus(tr('已读取文件：{name}', { name: file.name }));
                    }
                  };
                  reader.readAsText(file);
                }}
              />
            </label>
          </div>
          <textarea
            rows={5}
            value={boneImportText}
            onChange={(e) => setBoneImportText(e.target.value)}
            placeholder={tr(
              '支持 JSON、slot=bone、slot: bone、CSV/TSV 或 Markdown 表格，例如：\nleftUpperArm=arm_stretch.l\nrightUpperArm=arm_stretch.r'
            )}
            className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 font-mono text-[10px] text-stone-100 placeholder:text-stone-500 focus:border-sky-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-stone-300">
              <input
                type="checkbox"
                checked={boneFallbackAuto}
                onChange={(e) => setBoneFallbackAuto(e.target.checked)}
                className="accent-sky-400"
              />
              {tr('未匹配槽位使用自动识别补全')}
            </label>
            <button
              type="button"
              onClick={() => {
                const parsed = parseCustomBoneMappingText(boneImportText);
                if (parsed.matchedCount === 0) {
                  setBoneImportStatus(tr('未识别到有效的骨骼映射条目'));
                  return;
                }
                const nextMap =
                  boneInfo && boneInfo.allBones.length > 0
                    ? applyCustomBoneMappingToSkeleton(parsed.map, boneInfo.allBones, {
                        fallbackAutoDetect: boneFallbackAuto,
                      })
                    : parsed.map;
                mutateModelProfile((p) => {
                  const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                    enabled: true,
                    boneMap: {},
                    autoAlignTPose: true,
                  };
                  p.humanoidAvatar = {
                    ...prev,
                    enabled: true,
                    boneMap: nextMap as Record<string, string>,
                  };
                });
                setBoneImportStatus(
                  parsed.unknownLines.length > 0
                    ? tr('已应用 {applied}/{total} 个槽位（忽略 {ignored} 行未识别内容）', {
                        applied: Object.keys(nextMap).length,
                        total: HUMANOID_BONE_KEYS.length,
                        ignored: parsed.unknownLines.length,
                      })
                    : tr('已应用 {applied}/{total} 个槽位', {
                        applied: Object.keys(nextMap).length,
                        total: HUMANOID_BONE_KEYS.length,
                      })
                );
              }}
              className="rounded-lg border border-sky-500/70 bg-sky-500/20 px-2.5 py-1 text-[10px] font-semibold text-sky-100 hover:bg-sky-500/30"
            >
              {tr('应用到当前模型')}
            </button>
          </div>
          {boneImportStatus && (
            <div className="text-[10px] text-sky-300">{boneImportStatus}</div>
          )}

          <div className="space-y-2 border-t border-stone-800/80 pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={bonePresetName}
                onChange={(e) => setBonePresetName(e.target.value)}
                placeholder={tr('输入预设名称（如 Auto-Rig Pro）')}
                className="min-w-[160px] flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] text-stone-100 placeholder:text-stone-500"
              />
              <button
                type="button"
                disabled={
                  !bonePresetName.trim() ||
                  Object.keys(humanoidAvatar?.boneMap ?? {}).length === 0
                }
                onClick={() => {
                  const next = saveCustomBoneMappingPreset(
                    bonePresetName,
                    (humanoidAvatar?.boneMap ?? {}) as Partial<
                      Record<HumanoidBoneKey, string>
                    >
                  );
                  setBonePresets(next);
                  setBoneImportStatus(tr('已保存预设：{name}', { name: bonePresetName.trim() }));
                  setBonePresetName('');
                }}
                className="flex items-center gap-1 rounded border border-emerald-600/60 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> {tr('保存为预设')}
              </button>
            </div>

            {bonePresets.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] text-stone-400">{tr('已保存的骨骼映射预设')}</div>
                {bonePresets.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between gap-2 rounded border border-stone-800 bg-stone-900/70 px-2 py-1 text-[10px]"
                  >
                    <div className="min-w-0 flex-1 truncate text-stone-200">
                      {preset.name}{' '}
                      <span className="font-mono text-stone-500">
                        ({Object.keys(preset.boneMap).length}/{HUMANOID_BONE_KEYS.length})
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const nextMap =
                            boneInfo && boneInfo.allBones.length > 0
                              ? applyCustomBoneMappingToSkeleton(
                                  preset.boneMap,
                                  boneInfo.allBones,
                                  { fallbackAutoDetect: boneFallbackAuto }
                                )
                              : preset.boneMap;
                          mutateModelProfile((p) => {
                            const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                              enabled: true,
                              boneMap: {},
                              autoAlignTPose: true,
                            };
                            p.humanoidAvatar = {
                              ...prev,
                              enabled: true,
                              boneMap: nextMap as Record<string, string>,
                            };
                          });
                          setBoneImportStatus(
                            tr('已应用预设：{name} ({applied}/{total})', {
                              name: preset.name,
                              applied: Object.keys(nextMap).length,
                              total: HUMANOID_BONE_KEYS.length,
                            })
                          );
                        }}
                        className="rounded border border-violet-600/60 bg-violet-500/15 px-1.5 py-0.5 text-violet-200 hover:bg-violet-500/25"
                      >
                        {tr('应用')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBonePresets(deleteCustomBoneMappingPreset(preset.id));
                        }}
                        className="rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-rose-300 hover:bg-rose-900/50"
                        title={tr('删除预设')}
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* T-Pose Calibration & Built-in Clip Preview */}
      <div className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-950/60 p-3">
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
            <input
              type="checkbox"
              checked={humanoidAvatar?.autoAlignTPose !== false}
              onChange={(e) => {
                const autoAlignTPose = e.target.checked;
                mutateModelProfile((p) => {
                  const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                    enabled: true,
                    boneMap: {},
                    autoAlignTPose: true,
                  };
                  p.humanoidAvatar = { ...prev, autoAlignTPose };
                });
              }}
              className="accent-violet-400"
            />
            {tr('自动对齐 T-Pose')}
          </label>
          <button
            type="button"
            onClick={() => {
              onChangePreviewBuiltInClipId(null);
              onChangeShowCalibratedTPose(!showCalibratedTPose);
            }}
            className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
              showCalibratedTPose
                ? 'border-violet-400 bg-violet-500/25 text-violet-100'
                : 'border-stone-700 bg-stone-900 text-stone-300'
            }`}
          >
            {showCalibratedTPose ? tr('退出 T-Pose 预览') : tr('预览校准 T-Pose')}
          </button>
          <label className="flex items-center gap-1 text-[10px] text-stone-300">
            <span>{tr('朝向偏移(°)')}</span>
            <SignedNumberInput
              min={-180}
              max={180}
              step={15}
              precision={1}
              allowEmpty
              placeholder={tr('自动')}
              value={humanoidAvatar?.facingYawDeg}
              onChange={(nextYaw) => {
                mutateModelProfile((p) => {
                  const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                    enabled: true,
                    boneMap: {},
                    autoAlignTPose: true,
                  };
                  const next = { ...prev };
                  if (nextYaw === undefined) delete next.facingYawDeg;
                  else next.facingYawDeg = nextYaw;
                  p.humanoidAvatar = next;
                }, `avatar-yaw:${modelUrl}`);
              }}
              className="w-16 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-right font-mono text-stone-100"
            />
          </label>
        </div>

        {/* Built-in motion.bin live preview */}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-stone-400">{tr('内置动作试播')}</span>
          <select
            value={previewBuiltInClipId ?? ''}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                onChangePreviewBuiltInClipId(null);
              } else {
                onChangeShowCalibratedTPose(false);
                onChangePreviewBuiltInClipId(Number(raw));
              }
            }}
            className="min-w-[160px] rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] text-stone-100"
          >
            <option value="">{tr('选择内置动作试播…')}</option>
            {DEFAULT_PREVIEW_CLIPS.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.id} · {tr(c.label)}
              </option>
            ))}
            {motionBankClips.map((c) => (
              <option key={`bank-${c.id}`} value={c.id}>
                #{c.id} · {c.name}
              </option>
            ))}
          </select>
          {previewBuiltInClipId !== null && (
            <button
              type="button"
              onClick={() => onChangePreviewBuiltInClipId(null)}
              className="rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-300 hover:bg-stone-800"
            >
              {tr('停止预览')}
            </button>
          )}
        </div>

        {/* Manual per-bone T-Pose XYZ offset sliders + signed numeric inputs (#1583) */}
        <div className="space-y-1.5 border-t border-stone-800/80 pt-2">
          <div className="flex flex-wrap items-center gap-2 text-[10px]">
            <span className="text-stone-400">{tr('骨骼 T-Pose 微调')}</span>
            <select
              value={selectedOffsetBone}
              onChange={(e) => setSelectedOffsetBone(e.target.value as HumanoidBoneKey)}
              className="rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-stone-200"
            >
              {HUMANOID_BONE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {tr(HUMANOID_BONE_LABELS[k])}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                mutateModelProfile((p) => {
                  if (!p.humanoidAvatar?.tPoseOffsets) return;
                  const next = { ...p.humanoidAvatar.tPoseOffsets };
                  delete next[selectedOffsetBone];
                  p.humanoidAvatar = {
                    ...p.humanoidAvatar,
                    tPoseOffsets: Object.keys(next).length > 0 ? next : undefined,
                  };
                })
              }
              className="flex items-center gap-0.5 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-stone-300 hover:bg-stone-800"
            >
              <RotateCcw className="h-2.5 w-2.5" /> {tr('重置')}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(['X', 'Y', 'Z'] as const).map((axis, axisIdx) => {
              const cur = humanoidAvatar?.tPoseOffsets?.[selectedOffsetBone] ?? [0, 0, 0];
              const axisVal = cur[axisIdx];
              const clampedSlider = Math.max(-180, Math.min(180, axisVal));
              return (
                <div key={axis} className="space-y-1 text-[10px] text-stone-400">
                  <div className="flex items-center justify-between gap-1 font-mono">
                    <span>{axis}</span>
                    <div className="flex items-center gap-0.5">
                      <SignedNumberInput
                        key={`${selectedOffsetBone}-${axis}`}
                        min={-180}
                        max={180}
                        step={1}
                        precision={1}
                        emptyFallback={0}
                        value={axisVal}
                        aria-label={`${tr('骨骼 T-Pose 微调')} ${axis}`}
                        data-testid={`tpose-offset-${axis.toLowerCase()}-input`}
                        onChange={(deg) => setTPoseOffsetAxis(axisIdx, deg ?? 0)}
                        className="w-14 rounded border border-stone-700 bg-stone-900 px-1 py-0.5 text-right font-mono text-[10px] text-stone-100 focus:border-violet-400 focus:outline-none"
                      />
                      <span>°</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={clampedSlider}
                    onChange={(e) => setTPoseOffsetAxis(axisIdx, Number(e.target.value))}
                    className="w-full accent-violet-400"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Grouped Bone Mapping Dropdowns */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {HUMANOID_BONE_GROUPS.map((group) => (
          <div
            key={group.label}
            className="space-y-1.5 rounded-xl border border-stone-800 bg-stone-950/50 p-2.5"
          >
            <div className="text-[10px] font-bold text-violet-300">{tr(group.label)}</div>
            {group.keys.map((key) => {
              const val = humanoidAvatar?.boneMap?.[key] ?? '';
              return (
                <div key={key} className="flex items-center gap-1.5">
                  <span className="w-28 shrink-0 truncate text-[10px] text-stone-300">
                    {tr(HUMANOID_BONE_LABELS[key])}
                  </span>
                  {boneInfo && boneInfo.allBones.length > 0 ? (
                    <select
                      value={val}
                      onChange={(e) => {
                        const next = e.target.value;
                        mutateModelProfile((p) => {
                          const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                            enabled: true,
                            boneMap: {},
                            autoAlignTPose: true,
                          };
                          const boneMap = { ...(prev.boneMap ?? {}) };
                          if (next) boneMap[key] = next;
                          else delete boneMap[key];
                          p.humanoidAvatar = { ...prev, boneMap };
                        });
                      }}
                      className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-100"
                    >
                      <option value="">{tr('未映射')}</option>
                      {boneInfo.allBones.map((bn) => (
                        <option key={bn} value={bn}>
                          {bn}
                        </option>
                      ))}
                      {val && !boneInfo.allBones.includes(val) && (
                        <option value={val}>{val}</option>
                      )}
                    </select>
                  ) : (
                    <input
                      value={val}
                      onChange={(e) => {
                        const next = e.target.value.trim();
                        mutateModelProfile((p) => {
                          const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                            enabled: true,
                            boneMap: {},
                            autoAlignTPose: true,
                          };
                          const boneMap = { ...(prev.boneMap ?? {}) };
                          if (next) boneMap[key] = next;
                          else delete boneMap[key];
                          p.humanoidAvatar = { ...prev, boneMap };
                        });
                      }}
                      placeholder={tr('未映射')}
                      className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-100"
                    />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};
