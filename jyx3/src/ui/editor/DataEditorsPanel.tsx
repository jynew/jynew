import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Film, Palette, Play, Plus, RotateCcw, Search, Sparkles, Trash2, Upload, UserCheck, Wind } from 'lucide-react';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getPortraitUrl,
} from '../../assets/jyx2Assets';
import { withBasePath } from '../../platform/basePath';
import { getAffectedCells } from '../../core/battle/battleEngine';
import { createSplitNode, createTabsNode } from '../../core/editor/dockLayout';
import { makeCustomClipRef, parseCustomClipRef } from '../../assets/customClips';
import { getMaterialProfileRevision } from '../../assets/modelProfiles';
import type {
  BattleGridConfig,
  CustomAnimationClipDef,
  CustomSkillMotionClips,
  HumanoidAvatarConfig,
  ItemType,
  ModelProfile,
  ModelStyle,
  SkillCategory,
  SkillCoverType,
  SkillDef,
  SkillVfxStyle,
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
import { useGameStore } from '../../store/gameStore';
import {
  AudioAssetField,
  ImageAssetField,
  Jyx2VfxLayerPicker,
  Model3DInteractivePreview,
  SkillVfxPreviewCanvas,
} from './AssetPreviewWidgets';
import { DockWorkspace } from './DockWorkspace';
import { CustomClipLibraryModal } from './CustomClipLibraryModal';
import { CustomVfxEditorModal } from './CustomVfxEditorModal';
import { ModelSelectorField } from './ModelAssetLibrary';
import { ModelMaterialEditorModal } from './ModelMaterialEditorModal';
import { SkillMotionBindingSection } from './SkillMotionBindingSection';
import {
  WeaponMountEditorSection,
  type WeaponPreviewState,
} from './WeaponMountEditorSection';
import type { AttachNodeInfo } from '../../engine/character/WeaponMountManager';
import { t as tr } from '../../core/i18n';
import { resolveModRules } from '../../core/rules/modRules';
import { useLocale } from '../common/useI18n';

const MODEL_STYLES: ModelStyle[] = [
  'hero',
  'swordswoman',
  'elder',
  'monk',
  'bandit',
  'villain',
  'scholar',
  'merchant',
  'none',
];

const VFX_STYLE_OPTIONS: Array<{ value: SkillVfxStyle; label: string }> = [
  { value: 'slash', label: 'slash · 碧青剑气斩' },
  { value: 'flame', label: 'flame · 烈焰焚斩' },
  { value: 'palm', label: 'palm · 刚猛掌风波' },
  { value: 'beam', label: 'beam · 紫电气劲柱' },
  { value: 'frost', label: 'frost · 寒冰玄气' },
  { value: 'sword_rain', label: 'sword_rain · 天降万剑雨' },
  { value: 'poison_mist', label: 'poison_mist · 剧毒瘴雾' },
  { value: 'golden_heal', label: 'golden_heal · 金光疗伤' },
];

const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  weapon: '武器 (weapon)',
  armor: '防具 (armor)',
  consumable: '丹药/消耗品 (consumable)',
  manual: '武学秘籍 (manual)',
  hidden_weapon: '暗器 (hidden_weapon)',
  quest: '剧情物品 (quest)',
};

const REQUIRED_STATS = [
  'iq',
  'quanzhang',
  'yujian',
  'shuadao',
  'qimen',
  'anqi',
  'maxMp',
  'attack',
  'qinggong',
  'heal',
  'dePoison',
  'usePoison',
] as const;

// ============================================================================
// 1. Characters Editor (3D Model Preview + Portrait Upload + All Stats)
// ============================================================================

const EMPTY_SPRING_BONES: SpringBoneConfig[] = [];
const EMPTY_SPRING_COLLIDERS: SpringColliderConfig[] = [];

const CHARACTER_CLIP_SLOTS: ReadonlyArray<{ key: string; label: string }> = [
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

const SKILL_CLIP_SLOTS: ReadonlyArray<{ key: keyof CustomSkillMotionClips; label: string }> = [
  { key: 'attack', label: '攻击' },
  { key: 'idle', label: '待机' },
  { key: 'move', label: '移动' },
  { key: 'hurt', label: '受击' },
  { key: 'stun', label: '眩晕' },
];

const DEFAULT_PREVIEW_CLIPS: ReadonlyArray<{ id: number; label: string }> = [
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

export const CharactersEditor: React.FC = () => {
  useLocale();
  const { mod, selectedCharacterId, setSelectedCharacterId, mutateMod } =
    useEditorStore();
  const [springPanelOpen, setSpringPanelOpen] = useState(false);
  const [clipMapPanelOpen, setClipMapPanelOpen] = useState(false);
  const [avatarPanelOpen, setAvatarPanelOpen] = useState(false);
  const [inspectedBones, setInspectedBones] = useState<{
    url: string;
    allBones: string[];
    candidates: SpringBoneCandidate[];
    bodyColliders: SpringColliderConfig[];
  }>({ url: '', allBones: [], candidates: [], bodyColliders: [] });
  const [inspectedClips, setInspectedClips] = useState<{ url: string; clips: string[] }>({
    url: '',
    clips: [],
  });
  const [selectedClipOverride, setSelectedClipOverride] = useState('');
  const [previewCustomClip, setPreviewCustomClip] = useState<CustomAnimationClipDef | null>(null);
  const [clipLibraryOpen, setClipLibraryOpen] = useState(false);
  const [inspectedNodes, setInspectedNodes] = useState<{ url: string; nodes: AttachNodeInfo[] }>({
    url: '',
    nodes: [],
  });
  const [weaponPreview, setWeaponPreview] = useState<WeaponPreviewState | null>(null);
  const [newSkillBindId, setNewSkillBindId] = useState('');
  const [previewBuiltInClipId, setPreviewBuiltInClipId] = useState<number | null>(null);
  const [showCalibratedTPose, setShowCalibratedTPose] = useState(false);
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
  const [newSpringBoneName, setNewSpringBoneName] = useState('');
  const [newColliderBoneName, setNewColliderBoneName] = useState('');
  const [materialEditorOpen, setMaterialEditorOpen] = useState(false);
  const ch =
    mod.characters.find((c) => c.id === selectedCharacterId) ?? mod.characters[0];
  if (!ch) return null;

  const modelUrlKey = ch.gltfUrl?.trim() ?? '';
  const modelProfile = modelUrlKey ? mod.modelProfiles?.[modelUrlKey] : undefined;
  const springBones = modelProfile?.springBones ?? EMPTY_SPRING_BONES;
  const springColliders = modelProfile?.springColliders ?? EMPTY_SPRING_COLLIDERS;
  const clipMap = modelProfile?.clipMap;
  const skillClipMap = modelProfile?.skillClipMap;
  const humanoidAvatar = modelProfile?.humanoidAvatar;
  const activeBoneInfo = inspectedBones.url === modelUrlKey ? inspectedBones : null;
  const activeClipList = inspectedClips.url === modelUrlKey ? inspectedClips.clips : [];

  const mutateModelProfile = (
    updater: (profile: ModelProfile) => void,
    coalesceKey?: string
  ) => {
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

  const ensureMotionBankClips = () => {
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
    else void loadJyx2MotionBank().then((b) => { if (b) apply(b); });
  };

  const headPrefix = mod.jyx2Meta?.assetHeadPrefix ?? 'head';

  const addChar = () => {
    const id = `char_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.characters.push({
        id,
        name: tr('新侠客'),
        title: tr('江湖新人'),
        portraitId: 'hero_azure',
        modelStyle: 'hero',
        sex: 0,
        level: 1,
        exp: 0,
        maxHp: 200,
        maxMp: 120,
        mpType: 'harmony',
        attack: 30,
        defence: 20,
        qinggong: 30,
        iq: 65,
        heal: 10,
        usePoison: 0,
        dePoison: 5,
        antiPoison: 15,
        quanzhang: 20,
        yujian: 20,
        shuadao: 15,
        qimen: 10,
        anqi: 10,
        wuxuechangshi: 20,
        pinde: 60,
        shengwang: 0,
        attackPoison: 0,
        zuoyouhubo: false,
        hpInc: 18,
        skills: [{ skillId: d.skills[0]?.id ?? 'basic_fist', level: 1 }],
        items: [],
        bio: tr('新创建的江湖角色。'),
      });
    });
    setSelectedCharacterId(id);
  };

  const duplicateChar = () => {
    const id = `char_${Date.now().toString(36)}`;
    mutateMod((d) => {
      const clone = JSON.parse(JSON.stringify(ch));
      clone.id = id;
      clone.name = tr('{name} 副本', { name: ch.name });
      d.characters.push(clone);
    });
    setSelectedCharacterId(id);
  };

  const canDelete = mod.characters.length > 1 && ch.id !== mod.protagonistId;
  const deleteChar = () => {
    if (!canDelete) return;
    let nextId = '';
    mutateMod((d) => {
      d.characters = d.characters.filter((c) => c.id !== ch.id);
      d.startingPartyIds = d.startingPartyIds.filter((pid) => pid !== ch.id);
      nextId = d.characters[0]?.id ?? '';
    });
    setSelectedCharacterId(nextId);
  };

  return (
    <DataDockSplit
      workspaceId="characters"
      listTitle={tr('角色列表 ({charactersCount})', { charactersCount: mod.characters.length })}
      detailTitle={tr('角色属性 · {name}', { name: ch.name })}
      list={
        <ListSidebar
          title={tr('角色列表 ({charactersCount})', { charactersCount: mod.characters.length })}
          onAdd={addChar}
          items={mod.characters.map((c) => ({
            id: c.id,
            label: `${c.name}${c.id === mod.protagonistId ? tr(' [主角]') : ''}`,
            sub: `Lv.${c.level} · ${c.title}`,
            thumbSrc: getPortraitUrl(c.portraitId, c.name, headPrefix),
            thumbFallback: getFallbackPortraitUrl(c.portraitId, c.name),
          }))}
          selectedId={ch.id}
          onSelect={setSelectedCharacterId}
        />
      }
      detail={
        <div className="h-full w-full overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-5xl space-y-5">
          {/* Header Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-amber-200">
                {ch.name} <span className="text-xs font-normal text-stone-500">({ch.id})</span>
              </h2>
              <p className="text-[11px] text-stone-400">
                {tr('可实时预览与替换 3D 角色模型、导入自定义立绘头像、编辑全部武学与属性。')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={duplicateChar}
                className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <Copy className="h-3.5 w-3.5" /> {tr('复制角色')}
              </button>
              <button
                type="button"
                disabled={!canDelete}
                onClick={deleteChar}
                title={
                  ch.id === mod.protagonistId
                    ? tr('主角不能直接删除（可先在元信息页更换主角）')
                    : tr('删除当前角色')
                }
                className="flex items-center gap-1 rounded-lg border border-red-900/60 bg-red-950/50 px-2.5 py-1.5 text-red-300 hover:bg-red-900/60 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> {tr('删除')}
              </button>
            </div>
          </div>

          {/* Visual Studio: Interactive 3D Character Model + Portrait & Identity */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-stone-800 bg-stone-900 p-4 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Model3DInteractivePreview
                url={ch.gltfUrl}
                modelStyle={ch.modelStyle}
                preset="character"
                height={260}
                title={tr('角色 3D 模型预览 — {name}', { name: ch.name })}
                springBones={springBones}
                springColliders={springColliders}
                onBonesInspected={(info) => {
                  setInspectedBones({ url: modelUrlKey, ...info });
                }}
                onClipsInspected={(clips) => {
                  setInspectedClips({ url: modelUrlKey, clips });
                }}
                onNodesInspected={(nodes) => {
                  setInspectedNodes({ url: modelUrlKey, nodes });
                }}
                weaponPreview={weaponPreview}
                selectedClipOverride={selectedClipOverride}
                avatarConfig={humanoidAvatar}
                previewBuiltInClipId={previewBuiltInClipId}
                previewCustomClip={previewCustomClip}
                showCalibratedTPose={showCalibratedTPose}
                materialProfileRev={getMaterialProfileRevision()}
                customMaterialsOverride={mod.materials}
              />
            </div>

            <div className="space-y-3 lg:col-span-7">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <LabeledInput
                  label={tr('姓名')}
                  value={ch.name}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x.name = v;
                    })
                  }
                />
                <LabeledInput
                  label={tr('称号')}
                  value={ch.title}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x.title = v;
                    })
                  }
                />
                <div>
                  <label className="mb-1 block text-stone-400">{tr('性别')}</label>
                  <select
                    value={ch.sex}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.sex = Number(e.target.value);
                      })
                    }
                    className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    {resolveModRules(mod.rules).sexes.map((sx) => (
                      <option key={sx.id} value={sx.id}>
                        {sx.id} · {tr(sx.name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-stone-400">{tr('内力性质')}</label>
                  <select
                    value={ch.mpType}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.mpType = e.target.value as 'yin' | 'yang' | 'harmony';
                      })
                    }
                    className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    <option value="harmony">{tr('调和 (harmony)')}</option>
                    <option value="yin">{tr('阴性 (yin)')}</option>
                    <option value="yang">{tr('阳性 (yang)')}</option>
                  </select>
                </div>
              </div>

              <ImageAssetField
                label={tr('角色立绘 / 头像 (支持上传图片或选择内置头像)')}
                category="portrait"
                headPrefix={headPrefix}
                fallbackName={ch.name}
                value={ch.portraitId}
                onChange={(val) =>
                  mutateMod((d) => {
                    const x = d.characters.find((c) => c.id === ch.id);
                    if (x) x.portraitId = val || '0';
                  })
                }
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-stone-400">
                    {tr('程序化外观回退 (modelStyle)')}
                  </label>
                  <select
                    value={ch.modelStyle}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.modelStyle = e.target.value as ModelStyle;
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    {MODEL_STYLES.map((ms) => (
                      <option key={ms} value={ms}>
                        {ms}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <ModelSelectorField
                    label={tr('3D 角色模型 (内置115角色 / 导入 .glb/.gltf/.fbx/.obj)')}
                    value={ch.gltfUrl ?? ''}
                    category="character"
                    builtinKind="character"
                    placeholder={tr('留空则使用左侧程序化武侠人物')}
                    onChange={(url) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.gltfUrl = url || undefined;
                      })
                    }
                  />
                  <div className="mt-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMaterialEditorOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-600/50 bg-amber-950/35 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:border-amber-400 hover:bg-amber-900/45"
                    >
                      <Palette className="h-3.5 w-3.5" />
                      {ch.gltfUrl ? tr('编辑材质与共享贴图') : tr('打开共享材质库')}
                    </button>
                  </div>
                  {materialEditorOpen && (
                    <ModelMaterialEditorModal
                      modelUrl={ch.gltfUrl || undefined}
                      modelTitle={ch.name}
                      preset="character"
                      onClose={() => setMaterialEditorOpen(false)}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Spring Bone Physics (Hair / Cloth Secondary Motion, #1547) */}
          {modelUrlKey && (
            <div
              data-testid="spring-bone-editor-section"
              className="overflow-hidden rounded-2xl border border-stone-800 bg-stone-900"
            >
              <button
                type="button"
                onClick={() => setSpringPanelOpen((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-stone-800/60"
              >
                <div className="flex items-center gap-2">
                  {springPanelOpen ? (
                    <ChevronDown className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-stone-400" />
                  )}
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
              </button>

              {springPanelOpen && (
                <div className="space-y-3 border-t border-stone-800 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-stone-400">
                      {tr('为角色的头发、飘带、衣摆、披风等次级骨骼添加实时随动物理（探索、战斗与上方 3D 预览均自动生效）。')}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="spring-bone-autodetect-btn"
                        disabled={!activeBoneInfo || activeBoneInfo.candidates.length === 0}
                        onClick={() => {
                          if (!activeBoneInfo) return;
                          mutateModelSpringProfile(({ springBones: list, springColliders: cols }) => {
                            const existingRoots = new Set(list.map((b) => b.rootBone));
                            for (const cand of activeBoneInfo.candidates) {
                              if (!existingRoots.has(cand.rootBone)) {
                                list.push({ ...cand.suggestedConfig });
                                existingRoots.add(cand.rootBone);
                              }
                            }
                            if (cols.length === 0 && activeBoneInfo.bodyColliders.length > 0) {
                              cols.push(...activeBoneInfo.bodyColliders);
                            }
                          });
                        }}
                        className="flex items-center gap-1 rounded-lg border border-emerald-500/60 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                        title={
                          activeBoneInfo && activeBoneInfo.candidates.length > 0
                            ? tr('检测到 {count} 条头发/布料候选骨骼链', {
                                count: activeBoneInfo.candidates.length,
                              })
                            : tr('当前模型未检测到常见头发/布料命名骨骼，可在下方手动选择骨骼添加')
                        }
                      >
                        <Sparkles className="h-3 w-3" />
                        {tr('自动检测头发/衣摆骨骼')}
                        {activeBoneInfo && activeBoneInfo.candidates.length > 0
                          ? ` (${activeBoneInfo.candidates.length})`
                          : ''}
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
                    {activeBoneInfo && activeBoneInfo.allBones.length > 0 ? (
                      <select
                        value={newSpringBoneName}
                        onChange={(e) => setNewSpringBoneName(e.target.value)}
                        className="min-w-[180px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-[11px] text-stone-200"
                      >
                        <option value="">
                          {tr('选择起始根骨骼（共 {count} 根骨骼）…', {
                            count: activeBoneInfo.allBones.length,
                          })}
                        </option>
                        {activeBoneInfo.allBones.map((bn) => (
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
                                        `spring:${modelUrlKey}:${idx}:${field}`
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

                  {/* Body Colliders (prevent hair/cloth clipping through head/torso) */}
                  <div className="space-y-2 border-t border-stone-800 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-stone-300">
                        {tr('防穿模躯干碰撞体 (Body Colliders)')}
                      </span>
                      <button
                        type="button"
                        disabled={!activeBoneInfo || activeBoneInfo.bodyColliders.length === 0}
                        onClick={() => {
                          if (!activeBoneInfo) return;
                          mutateModelSpringProfile(({ springColliders: cols }) => {
                            const existing = new Set(cols.map((c) => c.boneName));
                            for (const bc of activeBoneInfo.bodyColliders) {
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
                      {activeBoneInfo && activeBoneInfo.allBones.length > 0 ? (
                        <select
                          value={newColliderBoneName}
                          onChange={(e) => setNewColliderBoneName(e.target.value)}
                          className="min-w-[160px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
                        >
                          <option value="">{tr('选择附着骨骼（如 Head / Spine2）…')}</option>
                          {activeBoneInfo.allBones.map((bn) => (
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
                            <span className="min-w-[100px] font-mono text-sky-300">
                              {col.boneName}
                            </span>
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
                                      shape === 'capsule'
                                        ? cols[idx].tailOffset ?? [0, 0.16, 0]
                                        : undefined,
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
                              <input
                                type="number"
                                step={0.01}
                                min={0.02}
                                max={1.0}
                                value={col.radius}
                                onChange={(e) => {
                                  const radius = Math.max(0.01, Number(e.target.value) || 0.12);
                                  mutateModelSpringProfile(
                                    ({ springColliders: cols }) => {
                                      if (cols[idx]) cols[idx] = { ...cols[idx], radius };
                                    },
                                    `spring-col:${modelUrlKey}:${idx}:r`
                                  );
                                }}
                                className="w-14 rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-200"
                              />
                            </label>
                            <label className="flex items-center gap-1 text-stone-400">
                              Y
                              <input
                                type="number"
                                step={0.02}
                                value={col.offset?.[1] ?? 0}
                                onChange={(e) => {
                                  const oy = Number(e.target.value) || 0;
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
                                    `spring-col:${modelUrlKey}:${idx}:oy`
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
              )}
            </div>
          )}

          {/* Custom Animation Clip Mapping (#1560) */}
          {modelUrlKey && (
            <div className="rounded-2xl border border-stone-800 bg-stone-900">
              <button
                type="button"
                onClick={() => setClipMapPanelOpen((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-stone-800/60"
              >
                <div className="flex items-center gap-2">
                  {clipMapPanelOpen ? (
                    <ChevronDown className="h-4 w-4 text-sky-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-stone-400" />
                  )}
                  <Film className="h-4 w-4 text-sky-400" />
                  <span className="font-bold text-sky-200">
                    {tr('自定义动画映射 (GLB 动作槽位)')}
                  </span>
                  <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
                    {Object.keys(clipMap ?? {}).length} {tr('个槽位')} · {activeClipList.length} {tr('个片段')}
                  </span>
                </div>
                <span className="text-[10px] text-stone-400">
                  {tr('按模型路径保存在 data/model-profiles.json')}
                </span>
              </button>

              {clipMapPanelOpen && (
                <div className="space-y-4 border-t border-stone-800 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-400">
                    <span>{tr('为自定义 GLB 模型的动作槽位指定具体动画片段名，未指定时自动按名称推断。')}</span>
                    <button
                      type="button"
                      onClick={() => setClipLibraryOpen(true)}
                      className="flex shrink-0 items-center gap-1 rounded border border-sky-600/60 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/20"
                    >
                      <Film className="h-3 w-3" /> {tr('管理自定义动画库')} ({(mod.customClips ?? []).length})
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {CHARACTER_CLIP_SLOTS.map((slot) => {
                      const val = clipMap?.[slot.key] ?? '';
                      const customClips = mod.customClips ?? [];
                      return (
                        <div
                          key={slot.key}
                          className="flex items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-950/70 px-2.5 py-1.5"
                        >
                          <span className="w-32 shrink-0 text-[10px] text-stone-300">
                            {tr(slot.label)}
                          </span>
                          {activeClipList.length > 0 || customClips.length > 0 ? (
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
                              {activeClipList.length > 0 && (
                                <optgroup label={tr('角色模型 GLB 片段')}>
                                  {activeClipList.map((cn) => (
                                    <option key={cn} value={cn}>
                                      {cn}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {val &&
                                !activeClipList.includes(val) &&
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
                              setShowCalibratedTPose(false);
                              setPreviewBuiltInClipId(null);
                              const clipId = parseCustomClipRef(val);
                              if (clipId) {
                                setSelectedClipOverride('');
                                setPreviewCustomClip((mod.customClips ?? []).find((c) => c.id === clipId) ?? null);
                              } else {
                                setPreviewCustomClip(null);
                                setSelectedClipOverride('');
                                requestAnimationFrame(() => setSelectedClipOverride(val));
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
                      <span className="font-semibold text-sky-200">
                        {tr('武功专属动作绑定')}
                      </span>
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
                                      {activeClipList.length > 0 || (mod.customClips ?? []).length > 0 ? (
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
                                          {(mod.customClips ?? []).length > 0 && (
                                            <optgroup label={tr('MOD 自定义动画库')}>
                                              {(mod.customClips ?? []).map((c) => (
                                                <option key={c.id} value={makeCustomClipRef(c.id)}>
                                                  [库] {c.name}
                                                </option>
                                              ))}
                                            </optgroup>
                                          )}
                                          {activeClipList.length > 0 && (
                                            <optgroup label={tr('角色模型 GLB 片段')}>
                                              {activeClipList.map((cn) => (
                                                <option key={cn} value={cn}>{cn}</option>
                                              ))}
                                            </optgroup>
                                          )}
                                          {v &&
                                            !activeClipList.includes(v) &&
                                            !(mod.customClips ?? []).some(
                                              (c) => makeCustomClipRef(c.id) === v
                                            ) && <option value={v}>{v}</option>}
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
                </div>
              )}
              <CustomClipLibraryModal
                open={clipLibraryOpen}
                onClose={() => setClipLibraryOpen(false)}
                defaultPreviewUrl={modelUrlKey || undefined}
              />
            </div>
          )}

          {/* Humanoid Avatar Bone Mapping & Built-in Motion Retargeting (#1561) */}
          {modelUrlKey && (
            <div className="rounded-2xl border border-stone-800 bg-stone-900">
              <button
                type="button"
                onClick={() => {
                  const next = !avatarPanelOpen;
                  setAvatarPanelOpen(next);
                  if (next) ensureMotionBankClips();
                }}
                className="flex w-full items-center justify-between px-4 py-3 text-left transition hover:bg-stone-800/60"
              >
                <div className="flex items-center gap-2">
                  {avatarPanelOpen ? (
                    <ChevronDown className="h-4 w-4 text-violet-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-stone-400" />
                  )}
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
              </button>

              {avatarPanelOpen && (
                <div className="space-y-4 border-t border-stone-800 p-4">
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
                        disabled={!activeBoneInfo || activeBoneInfo.allBones.length === 0}
                        onClick={() => {
                          if (!activeBoneInfo) return;
                          const detected = autoDetectHumanoidBoneMap(activeBoneInfo.allBones);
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
                          setShowCalibratedTPose(false);
                          setPreviewBuiltInClipId(null);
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

                  {/* Custom Bone Mapping Import & Presets (#1565) */}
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
                                  setBoneImportStatus(
                                    tr('已读取文件：{name}', { name: file.name })
                                  );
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
                              activeBoneInfo && activeBoneInfo.allBones.length > 0
                                ? applyCustomBoneMappingToSkeleton(
                                    parsed.map,
                                    activeBoneInfo.allBones,
                                    { fallbackAutoDetect: boneFallbackAuto }
                                  )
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
                              setBoneImportStatus(
                                tr('已保存预设：{name}', { name: bonePresetName.trim() })
                              );
                              setBonePresetName('');
                            }}
                            className="flex items-center gap-1 rounded border border-emerald-600/60 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                          >
                            <Plus className="h-3 w-3" /> {tr('保存为预设')}
                          </button>
                        </div>

                        {bonePresets.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] text-stone-400">
                              {tr('已保存的骨骼映射预设')}
                            </div>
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
                                        activeBoneInfo && activeBoneInfo.allBones.length > 0
                                          ? applyCustomBoneMappingToSkeleton(
                                              preset.boneMap,
                                              activeBoneInfo.allBones,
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
                          setPreviewBuiltInClipId(null);
                          setShowCalibratedTPose((v) => !v);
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
                        <input
                          type="number"
                          min={-180}
                          max={180}
                          step={15}
                          value={humanoidAvatar?.facingYawDeg ?? ''}
                          placeholder={tr('自动')}
                          onChange={(e) => {
                            const raw = e.target.value;
                            mutateModelProfile((p) => {
                              const prev: HumanoidAvatarConfig = p.humanoidAvatar ?? {
                                enabled: true,
                                boneMap: {},
                                autoAlignTPose: true,
                              };
                              const next = { ...prev };
                              if (raw === '') delete next.facingYawDeg;
                              else next.facingYawDeg = Math.max(-180, Math.min(180, Number(raw) || 0));
                              p.humanoidAvatar = next;
                            }, `avatar-yaw:${modelUrlKey}`);
                          }}
                          className="w-16 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-stone-100"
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
                            setPreviewBuiltInClipId(null);
                          } else {
                            setShowCalibratedTPose(false);
                            setPreviewBuiltInClipId(Number(raw));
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
                          onClick={() => setPreviewBuiltInClipId(null)}
                          className="rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-300 hover:bg-stone-800"
                        >
                          {tr('停止预览')}
                        </button>
                      )}
                    </div>

                    {/* Manual per-bone T-Pose XYZ offset sliders */}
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
                      <div className="grid grid-cols-3 gap-2">
                        {(['X', 'Y', 'Z'] as const).map((axis, axisIdx) => {
                          const cur = humanoidAvatar?.tPoseOffsets?.[selectedOffsetBone] ?? [0, 0, 0];
                          return (
                            <label key={axis} className="space-y-0.5 text-[10px] text-stone-400">
                              <div className="flex justify-between font-mono">
                                <span>{axis}</span>
                                <span>{cur[axisIdx]}°</span>
                              </div>
                              <input
                                type="range"
                                min={-90}
                                max={90}
                                step={1}
                                value={cur[axisIdx]}
                                onChange={(e) => {
                                  const deg = Number(e.target.value);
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
                                  }, `avatar-off:${modelUrlKey}:${selectedOffsetBone}:${axisIdx}`);
                                }}
                                className="w-full accent-violet-400"
                              />
                            </label>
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
                        <div className="text-[10px] font-bold text-violet-300">
                          {tr(group.label)}
                        </div>
                        {group.keys.map((key) => {
                          const val = humanoidAvatar?.boneMap?.[key] ?? '';
                          return (
                            <div key={key} className="flex items-center gap-1.5">
                              <span className="w-28 shrink-0 truncate text-[10px] text-stone-300">
                                {tr(HUMANOID_BONE_LABELS[key])}
                              </span>
                              {activeBoneInfo && activeBoneInfo.allBones.length > 0 ? (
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
                                  {activeBoneInfo.allBones.map((bn) => (
                                    <option key={bn} value={bn}>
                                      {bn}
                                    </option>
                                  ))}
                                  {val && !activeBoneInfo.allBones.includes(val) && (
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
              )}
            </div>
          )}

          {/* Weapon Mount Preview, Empty/Bone Socket Picker & Catalog UI (#1568) */}
          <WeaponMountEditorSection
            character={ch}
            attachNodes={inspectedNodes.url === modelUrlKey ? inspectedNodes.nodes : []}
            onPreviewChange={setWeaponPreview}
          />

          {/* Full Attribute Grid */}
          <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-200">{tr('全部角色属性与资质')}</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                <input
                  type="checkbox"
                  checked={ch.zuoyouhubo}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x.zuoyouhubo = e.target.checked;
                    })
                  }
                  className="accent-amber-400"
                />
                {tr('左右互搏 (双连击)')}
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
              {(
                [
                  ['level', tr('初始等级')],
                  ['exp', tr('初始经验')],
                  ['maxHp', tr('最大生命')],
                  ['maxMp', tr('最大内力')],
                  ['hpInc', tr('升级生命+')],
                  ['attack', tr('攻击力')],
                  ['defence', tr('防御力')],
                  ['qinggong', tr('轻功')],
                  ['iq', tr('悟性')],
                  ['pinde', tr('品德')],
                  ['shengwang', tr('声望')],
                  ['wuxuechangshi', tr('武学常识')],
                  ['quanzhang', tr('拳掌')],
                  ['yujian', tr('御剑')],
                  ['shuadao', tr('耍刀')],
                  ['qimen', tr('奇门/特技')],
                  ['anqi', tr('暗器')],
                  ['heal', tr('医疗')],
                  ['usePoison', tr('用毒')],
                  ['dePoison', tr('解毒')],
                  ['antiPoison', tr('抗毒')],
                  ['attackPoison', tr('攻击带毒')],
                ] as const
              ).map(([field, label]) => (
                <LabeledNumber
                  key={field}
                  label={label}
                  value={ch[field]}
                  onChange={(val) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x[field] = val;
                    })
                  }
                />
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
              <LabeledInput
                label={tr('离队触发事件 (leaveEventId，可选)')}
                value={ch.leaveEventId ?? ''}
                onChange={(v) =>
                  mutateMod((d) => {
                    const x = d.characters.find((c) => c.id === ch.id);
                    if (x) x.leaveEventId = v || undefined;
                  })
                }
              />
              <div className="sm:col-span-2">
                <label className="mb-1 block text-stone-400">{tr('人物简介 (bio)')}</label>
                <input
                  value={ch.bio}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x) x.bio = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-100"
                />
              </div>
            </div>
          </div>

          {/* Equipment, Inventory & Skills */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
              <div className="font-bold text-amber-200">{tr('装备与携带物品')}</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-stone-400">{tr('装备武器')}</label>
                  <select
                    value={ch.weaponId ?? ''}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.weaponId = e.target.value || undefined;
                      })
                    }
                    className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    <option value="">{tr('（无）')}</option>
                    {mod.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.type})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-stone-400">{tr('装备防具')}</label>
                  <select
                    value={ch.armorId ?? ''}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const x = d.characters.find((c) => c.id === ch.id);
                        if (x) x.armorId = e.target.value || undefined;
                      })
                    }
                    className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    <option value="">{tr('（无）')}</option>
                    {mod.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.type})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-stone-300">{tr('随身携带道具')}</span>
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      if (x && d.items[0]) x.items.push({ itemId: d.items[0].id, count: 1 });
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300"
                >
                  {tr('+ 添加道具')}
                </button>
              </div>
              <div className="space-y-1.5">
                {ch.items.map((entry, idx) => (
                  <div key={`${entry.itemId}_${idx}`} className="flex items-center gap-2">
                    <select
                      value={entry.itemId}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const x = d.characters.find((c) => c.id === ch.id);
                          if (x && x.items[idx]) x.items[idx].itemId = e.target.value;
                        })
                      }
                      className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1"
                    >
                      {mod.items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={entry.count}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const x = d.characters.find((c) => c.id === ch.id);
                          if (x && x.items[idx])
                            x.items[idx].count = Math.max(1, Number(e.target.value) || 1);
                        })
                      }
                      className="w-16 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-center"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const x = d.characters.find((c) => c.id === ch.id);
                          if (x) x.items.splice(idx, 1);
                        })
                      }
                      className="text-stone-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                {ch.items.length === 0 && (
                  <div className="text-[11px] text-stone-500">{tr('暂无随身携带物品。')}</div>
                )}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-200">{tr('初始武学配置 (')}{ch.skills.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const x = d.characters.find((c) => c.id === ch.id);
                      const nextSkill = d.skills[0]?.id;
                      if (x && nextSkill) x.skills.push({ skillId: nextSkill, level: 1 });
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300"
                >
                  {tr('+ 添加武学')}
                </button>
              </div>
              <div className="space-y-1.5">
                {ch.skills.map((sk, idx) => (
                  <div key={`${sk.skillId}_${idx}`} className="flex items-center gap-2">
                    <select
                      value={sk.skillId}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const x = d.characters.find((c) => c.id === ch.id);
                          if (x && x.skills[idx]) x.skills[idx].skillId = e.target.value;
                        })
                      }
                      className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                    >
                      {mod.skills.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.coverType} · {s.vfxStyle})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={sk.level}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const x = d.characters.find((c) => c.id === ch.id);
                          if (x && x.skills[idx])
                            x.skills[idx].level = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                        })
                      }
                      className="w-16 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const x = d.characters.find((c) => c.id === ch.id);
                          if (x) x.skills.splice(idx, 1);
                        })
                      }
                      className="text-stone-500 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      }
    />
  );
};

// ============================================================================
// 2. Skills Editor (Live 3D VFX Preview + Custom VFX Import + Audio + Levels)
// ============================================================================

export const SkillsEditor: React.FC = () => {
  useLocale();
  const { mod, selectedSkillId, setSelectedSkillId, mutateMod } = useEditorStore();
  const skill = mod.skills.find((s) => s.id === selectedSkillId) ?? mod.skills[0];
  if (!skill) return null;

  const previewGrid: BattleGridConfig = {
    cols: 9,
    rows: 9,
    cellSize: 1,
    originX: 0,
    originZ: 0,
    cells: {},
  };
  const affected = getAffectedCells(
    { col: 2, row: 4 },
    { col: 5, row: 4 },
    skill,
    previewGrid
  );
  const affectedSet = new Set(affected.map((c) => `${c.col},${c.row}`));

  const addSkill = () => {
    const id = `skill_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.skills.push({
        id,
        name: tr('新创绝学'),
        category: 'yujian',
        coverType: 'CROSS',
        castRange: 3,
        coverSize: 2,
        mpCost: 20,
        tiliCost: 5,
        basePower: 150,
        levelBonus: 30,
        poisonPower: 0,
        healPower: 0,
        detoxPower: 0,
        vfxStyle: 'slash',
        description: tr('自创武学招式。'),
      });
    });
    setSelectedSkillId(id);
  };

  const duplicateSkill = () => {
    const id = `skill_${Date.now().toString(36)}`;
    mutateMod((d) => {
      const clone = JSON.parse(JSON.stringify(skill));
      clone.id = id;
      clone.name = tr('{name} 改', { name: skill.name });
      d.skills.push(clone);
    });
    setSelectedSkillId(id);
  };

  const canDelete = mod.skills.length > 1;
  const deleteSkill = () => {
    if (!canDelete) return;
    let nextId = '';
    mutateMod((d) => {
      d.skills = d.skills.filter((s) => s.id !== skill.id);
      nextId = d.skills[0]?.id ?? '';
    });
    setSelectedSkillId(nextId);
  };

  const [syncingVfx, setSyncingVfx] = useState(false);
  const [vfxEditorTarget, setVfxEditorTarget] = useState<{
    layer: 'castVfx' | 'blockVfx' | 'blockVfxAdd' | null;
    prefabId?: string;
  } | null>(null);

  const boundJyx2VfxCount = mod.skills.filter(
    (s) => Boolean(s.castVfx || s.blockVfx || s.blockVfxAdd)
  ).length;

  const syncBuiltinJyx2Vfx = async () => {
    setSyncingVfx(true);
    try {
      const candidateUrls = ['/mods/sample.json', '/mods/jyx2.json', '/mods/roguelike.json'].map(
        (u) => withBasePath(u)
      );
      const byId = new Map<string, SkillDef>();
      const byName = new Map<string, SkillDef>();
      for (const u of candidateUrls) {
        try {
          const res = await fetch(u);
          if (!res.ok) continue;
          const pkg = (await res.json()) as { skills?: SkillDef[] };
          for (const sk of pkg.skills ?? []) {
            if (!sk.castVfx && !sk.blockVfx && !sk.blockVfxAdd) continue;
            if (!byId.has(sk.id)) byId.set(sk.id, sk);
            if (!byName.has(sk.name)) byName.set(sk.name, sk);
          }
        } catch {
          // ignore unavailable catalog entry
        }
      }
      let updatedCount = 0;
      mutateMod((d) => {
        for (const s of d.skills) {
          if (s.castVfx || s.blockVfx || s.blockVfxAdd) continue;
          const ref = byName.get(s.name) ?? byId.get(s.id);
          if (!ref) continue;
          if (ref.castVfx) s.castVfx = { ...ref.castVfx, offset: { ...ref.castVfx.offset } };
          if (ref.blockVfx) s.blockVfx = { ...ref.blockVfx, offset: { ...ref.blockVfx.offset } };
          if (ref.blockVfxAdd) {
            s.blockVfxAdd = { ...ref.blockVfxAdd, offset: { ...ref.blockVfxAdd.offset } };
          }
          if (ref.isGhostShadowOn !== undefined) s.isGhostShadowOn = ref.isGhostShadowOn;
          if (ref.ghostShadowColor) s.ghostShadowColor = ref.ghostShadowColor;
          updatedCount++;
        }
      });
      if (updatedCount > 0) {
        useGameStore
          .getState()
          .pushToast(tr('已为 {updatedCount} 门武功补全原版 JYX2 1:1 战斗特效（记得保存工程）', { updatedCount }), 'success');
      } else {
        useGameStore.getState().pushToast(tr('未找到可自动补全的同名武学特效配置'), 'info');
      }
    } finally {
      setSyncingVfx(false);
    }
  };

  const patchVfxConfig = (
    updater: (cfg: NonNullable<typeof skill.vfxConfig>) => void
  ) => {
    mutateMod((d) => {
      const s = d.skills.find((x) => x.id === skill.id);
      if (!s) return;
      s.vfxConfig = { ...(s.vfxConfig ?? {}) };
      updater(s.vfxConfig);
      if (Object.values(s.vfxConfig).every((v) => v === undefined || v === '')) {
        s.vfxConfig = undefined;
      }
    });
  };

  return (
    <DataDockSplit
      workspaceId="skills"
      listTitle={tr('武功列表 ({skillsCount})', { skillsCount: mod.skills.length })}
      detailTitle={tr('武学编辑 · {name}', { name: skill.name })}
      list={
        <ListSidebar
          title={tr('武功列表 ({skillsCount})', { skillsCount: mod.skills.length })}
          onAdd={addSkill}
          items={mod.skills.map((s) => ({
            id: s.id,
            label: s.name,
            sub: tr('{coverType} · {vfxStyle} · 威力 {basePower}', { coverType: s.coverType, vfxStyle: s.vfxStyle, basePower: s.basePower }),
          }))}
          selectedId={skill.id}
          onSelect={setSelectedSkillId}
        />
      }
      detail={
        <div className="h-full w-full overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-amber-200">
                {skill.name} <span className="text-xs font-normal text-stone-500">({skill.id})</span>
              </h2>
              <p className="text-[11px] text-stone-400">
                {tr('支持实时 3D 特效预览、自定义特效配色/粒子/贴图/3D特效模型、招式音效上传与 10 级成长表编辑。')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={duplicateSkill}
                className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <Copy className="h-3.5 w-3.5" /> {tr('复制武功')}
              </button>
              <button
                type="button"
                disabled={!canDelete}
                onClick={deleteSkill}
                className="flex items-center gap-1 rounded-lg border border-red-900/60 bg-red-950/50 px-2.5 py-1.5 text-red-300 hover:bg-red-900/60 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> {tr('删除')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column: Combat Stats + VFX Config + Audio */}
            <div className="space-y-4 lg:col-span-7">
              <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="font-bold text-amber-200">{tr('基础与战斗参数')}</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <LabeledInput
                    label={tr('武功名称')}
                    value={skill.name}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.name = v;
                      })
                    }
                  />
                  <div>
                    <label className="mb-1 block text-stone-400">{tr('覆盖形状 (CoverType)')}</label>
                    <select
                      value={skill.coverType}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const s = d.skills.find((x) => x.id === skill.id);
                          if (s) s.coverType = e.target.value as SkillCoverType;
                        })
                      }
                      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                    >
                      {(['POINT', 'LINE', 'CROSS', 'RECT', 'RHOMBUS'] as SkillCoverType[]).map(
                        (ct) => (
                          <option key={ct} value={ct}>
                            {ct}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-stone-400">{tr('武学系别')}</label>
                    <select
                      value={skill.category}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const s = d.skills.find((x) => x.id === skill.id);
                          if (s) s.category = e.target.value as SkillCategory;
                        })
                      }
                      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                    >
                      {(
                        [
                          'quanzhang',
                          'yujian',
                          'shuadao',
                          'qimen',
                          'anqi',
                          'neigong',
                          'heal',
                          'poison',
                        ] as SkillCategory[]
                      ).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <ImageAssetField
                  label={tr('自定义武学图标 (iconUrl，可选)')}
                  category="icon"
                  value={skill.iconUrl ?? ''}
                  placeholder={tr('留空则使用默认武学图标')}
                  onChange={(val) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.iconUrl = val.trim() || undefined;
                    })
                  }
                />

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <LabeledNumber
                    label={tr('施展距离')}
                    value={skill.castRange}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.castRange = Math.max(0, Math.min(15, v));
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('覆盖半径')}
                    value={skill.coverSize}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.coverSize = Math.max(1, Math.min(8, v));
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('基础威力')}
                    value={skill.basePower}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.basePower = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('每级加成')}
                    value={skill.levelBonus}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.levelBonus = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('耗内力 (mp)')}
                    value={skill.mpCost}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.mpCost = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('耗体力 (tili)')}
                    value={skill.tiliCost}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.tiliCost = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('带毒威力')}
                    value={skill.poisonPower}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.poisonPower = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('疗伤值')}
                    value={skill.healPower}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.healPower = Math.max(0, v);
                      })
                    }
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <LabeledNumber
                    label={tr('解毒值')}
                    value={skill.detoxPower}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.detoxPower = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('伤害类型 (0血/1内)')}
                    value={skill.damageType ?? 0}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.damageType = v;
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('受击延迟 (秒)')}
                    step={0.05}
                    value={skill.behitDelay ?? 0.25}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.behitDelay = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('招式总时长 (秒)')}
                    step={0.05}
                    value={skill.duration ?? 0.85}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.duration = Math.max(0, v);
                      })
                    }
                  />
                </div>

                <div>
                  <label className="mb-1 block text-stone-400">{tr('招式描述')}</label>
                  <textarea
                    rows={2}
                    value={skill.description}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.description = e.target.value;
                      })
                    }
                    className="w-full rounded border border-stone-700 bg-stone-950 p-2"
                  />
                </div>
              </div>

              {/* Authentic 1:1 JYX2 3-Layer VFX Bindings */}
              <div className="space-y-2.5 rounded-2xl border border-emerald-800/50 bg-stone-900 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                    <Sparkles className="h-4 w-4 text-emerald-400" />
                    {tr('JYX2 原版三层粒子特效 (1:1 还原)')}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVfxEditorTarget({ layer: null })}
                      className="rounded-lg border border-sky-500/60 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      {tr('自定义粒子编辑器')} ({(mod.customVfx ?? []).length})
                    </button>
                    <span className="text-[10px] text-stone-400">
                      {tr('本 MOD 已绑定')} {boundJyx2VfxCount}/{mod.skills.length}
                    </span>
                    {boundJyx2VfxCount < mod.skills.length && (
                      <button
                        type="button"
                        disabled={syncingVfx}
                        onClick={() => void syncBuiltinJyx2Vfx()}
                        className="rounded-lg border border-emerald-500/60 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                      >
                        {syncingVfx ? tr('同步中...') : tr('一键补全原版 1:1 特效')}
                      </button>
                    )}
                  </div>
                </div>
                {boundJyx2VfxCount === 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-[11px] text-amber-200">
                    <span>
                      {tr('当前工程是旧版克隆，武学尚未绑定 JYX2 原版三层粒子（预览会回退为基础几何模板）。点击右侧按钮可一键补全全部匹配武学的 1:1 特效。')}
                    </span>
                    <button
                      type="button"
                      disabled={syncingVfx}
                      onClick={() => void syncBuiltinJyx2Vfx()}
                      className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      {syncingVfx ? tr('同步中...') : tr('立即补全原版特效')}
                    </button>
                  </div>
                )}
                <Jyx2VfxLayerPicker
                  title={tr('施法者特效 (castVfx)')}
                  subtitle={tr('partilePrefab · 施法者位置触发（如蓄力光环、降龙金龙）')}
                  layer={skill.castVfx}
                  onOpenCustomEditor={(pid) => setVfxEditorTarget({ layer: 'castVfx', prefabId: pid })}
                  onChange={(next) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.castVfx = next;
                    })
                  }
                />
                <Jyx2VfxLayerPicker
                  title={tr('格子命中特效 (blockVfx)')}
                  subtitle={tr('blockPartilePrefab · 在每个受击格上播放（支持自动朝向目标）')}
                  layer={skill.blockVfx}
                  onOpenCustomEditor={(pid) => setVfxEditorTarget({ layer: 'blockVfx', prefabId: pid })}
                  onChange={(next) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.blockVfx = next;
                    })
                  }
                />
                <Jyx2VfxLayerPicker
                  title={tr('格子叠加特效 (blockVfxAdd)')}
                  subtitle={tr('blockPartilePrefabAdd · 额外叠加爆发粒子（如飞叶、雷电、爆燃）')}
                  layer={skill.blockVfxAdd}
                  showDuration
                  onOpenCustomEditor={(pid) => setVfxEditorTarget({ layer: 'blockVfxAdd', prefabId: pid })}
                  onChange={(next) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.blockVfxAdd = next;
                    })
                  }
                />
                <CustomVfxEditorModal
                  open={Boolean(vfxEditorTarget)}
                  initialPrefabId={vfxEditorTarget?.prefabId}
                  onClose={() => setVfxEditorTarget(null)}
                  onPickPrefab={
                    vfxEditorTarget?.layer
                      ? (prefabId) => {
                          const targetLayer = vfxEditorTarget.layer!;
                          mutateMod((d) => {
                            const s = d.skills.find((x) => x.id === skill.id);
                            if (!s) return;
                            const prev = s[targetLayer];
                            s[targetLayer] = {
                              prefabId,
                              delay: prev?.delay ?? 0,
                              scale: prev?.scale ?? 1,
                              offset: prev?.offset ?? { x: 0, y: 0, z: 0 },
                              ...(prev?.duration !== undefined ? { duration: prev.duration } : {}),
                            };
                          });
                        }
                      : undefined
                  }
                />
              </div>

              {/* VFX Editing & Custom VFX Import */}
              <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-bold text-amber-200">
                    <Sparkles className="h-4 w-4 text-amber-400" /> {tr('技能特效与残影编辑 (VFX)')}
                  </span>
                  {skill.vfxConfig && (
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const s = d.skills.find((x) => x.id === skill.id);
                          if (s) s.vfxConfig = undefined;
                        })
                      }
                      className="flex items-center gap-1 rounded border border-stone-700 px-2 py-0.5 text-[10px] text-stone-300 hover:border-amber-500"
                    >
                      <RotateCcw className="h-3 w-3" /> {tr('恢复默认特效')}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-stone-400">{tr('基础特效模板 (vfxStyle)')}</label>
                    <select
                      value={skill.vfxStyle}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const s = d.skills.find((x) => x.id === skill.id);
                          if (s) s.vfxStyle = e.target.value as SkillVfxStyle;
                        })
                      }
                      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                    >
                      {VFX_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {tr(opt.label)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end gap-3 pb-0.5">
                    <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                      <input
                        type="checkbox"
                        checked={Boolean(skill.isGhostShadowOn)}
                        onChange={(e) =>
                          mutateMod((d) => {
                            const s = d.skills.find((x) => x.id === skill.id);
                            if (s) s.isGhostShadowOn = e.target.checked;
                          })
                        }
                        className="accent-sky-400"
                      />
                      {tr('开启出招残影')}
                    </label>
                    {skill.isGhostShadowOn && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-stone-400">{tr('残影色')}</span>
                        <input
                          type="color"
                          value={skill.ghostShadowColor || '#38bdf8'}
                          onChange={(e) =>
                            mutateMod((d) => {
                              const s = d.skills.find((x) => x.id === skill.id);
                              if (s) s.ghostShadowColor = e.target.value;
                            })
                          }
                          className="h-7 w-9 rounded border border-stone-700 bg-stone-950"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-[11px] text-stone-400">{tr('主光效色')}</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="color"
                        value={skill.vfxConfig?.primaryColor || '#38e8ff'}
                        onChange={(e) =>
                          patchVfxConfig((c) => {
                            c.primaryColor = e.target.value;
                          })
                        }
                        className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-stone-400">{tr('辅光效色')}</label>
                    <div className="flex items-center gap-1">
                      <input
                        type="color"
                        value={skill.vfxConfig?.secondaryColor || '#fde047'}
                        onChange={(e) =>
                          patchVfxConfig((c) => {
                            c.secondaryColor = e.target.value;
                          })
                        }
                        className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                      />
                    </div>
                  </div>
                  <LabeledNumber
                    label={tr('特效缩放')}
                    step={0.1}
                    value={skill.vfxConfig?.scale ?? 1}
                    onChange={(v) =>
                      patchVfxConfig((c) => {
                        c.scale = Math.max(0.25, Math.min(4, v || 1));
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('播放倍率')}
                    step={0.1}
                    value={skill.vfxConfig?.speed ?? 1}
                    onChange={(v) =>
                      patchVfxConfig((c) => {
                        c.speed = Math.max(0.25, Math.min(4, v || 1));
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('粒子数量')}
                    value={skill.vfxConfig?.particleCount ?? 12}
                    onChange={(v) =>
                      patchVfxConfig((c) => {
                        c.particleCount = Math.max(4, Math.min(48, Math.round(v) || 12));
                      })
                    }
                  />
                </div>

                <ImageAssetField
                  label={tr('自定义特效粒子/光环贴图 (上传 .png/.webp 或选内置特效贴图)')}
                  category="vfx"
                  value={skill.vfxConfig?.textureUrl ?? ''}
                  placeholder={tr('可选，叠加到命中点的发光贴图')}
                  onChange={(url) =>
                    patchVfxConfig((c) => {
                      c.textureUrl = url || undefined;
                    })
                  }
                />

                <ModelSelectorField
                  label={tr('自定义 3D 特效模型 (导入 .glb/.gltf/.fbx/.obj，可选)')}
                  category="vfx"
                  value={skill.vfxConfig?.modelUrl ?? ''}
                  placeholder={tr('可选，释放招式时在目标处旋转爆发的 3D 特效网格')}
                  onChange={(url) =>
                    patchVfxConfig((c) => {
                      c.modelUrl = url || undefined;
                    })
                  }
                />
              </div>

              {/* Audio Panel */}
              <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="font-bold text-amber-200">{tr('招式音效与兵器动作')}</div>
                <AudioAssetField
                  label={tr('主音效 (audio)')}
                  kind="sfx"
                  value={skill.audio ?? ''}
                  onChange={(val) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.audio = val || undefined;
                    })
                  }
                />
                <AudioAssetField
                  label={tr('二段音效 (audio2，可选)')}
                  kind="sfx"
                  value={skill.audio2 ?? ''}
                  onChange={(val) =>
                    mutateMod((d) => {
                      const s = d.skills.find((x) => x.id === skill.id);
                      if (s) s.audio2 = val || undefined;
                    })
                  }
                />
                <div className="grid grid-cols-3 gap-2.5">
                  <LabeledNumber
                    label={tr('主音效延迟(s)')}
                    step={0.05}
                    value={skill.audioDelay ?? 0}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.audioDelay = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('二段延迟(s)')}
                    step={0.05}
                    value={skill.audioDelay2 ?? 0}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.audioDelay2 = Math.max(0, v);
                      })
                    }
                  />
                  <LabeledNumber
                    label={tr('兵器姿态码')}
                    value={skill.weaponCode ?? 0}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const s = d.skills.find((x) => x.id === skill.id);
                        if (s) s.weaponCode = v;
                      })
                    }
                  />
                </div>
                <SkillMotionBindingSection skill={skill} />
              </div>
            </div>

            {/* Right Column: Live 3D VFX Preview + 9x9 AoE Grid + 10-Level Table */}
            <div className="space-y-4 lg:col-span-5">
              <SkillVfxPreviewCanvas skill={skill} height={260} />

              <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="mb-2 font-bold text-amber-200">
                  {tr('战棋范围预览（蓝=施法者 · 橙=命中覆盖）')}
                </div>
                <div className="mx-auto grid w-fit grid-cols-9 gap-1 rounded-xl bg-stone-950 p-3">
                  {Array.from({ length: 81 }).map((_, idx) => {
                    const r = Math.floor(idx / 9);
                    const c = idx % 9;
                    const isCaster = c === 2 && r === 4;
                    const isTarget = c === 5 && r === 4;
                    const isHit = affectedSet.has(`${c},${r}`);
                    return (
                      <div
                        key={idx}
                        className={`flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold ${
                          isCaster
                            ? 'bg-sky-500 text-stone-950'
                            : isHit
                              ? 'bg-amber-500 text-stone-950'
                              : isTarget
                                ? 'border border-amber-400 bg-stone-800'
                                : 'bg-stone-900'
                        }`}
                      >
                        {isCaster ? tr('侠') : isTarget ? tr('靶') : ''}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Optional 10-Level Table */}
              <div className="space-y-2 rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-200">
                    {tr('1–10 级逐级成长表 (')}{skill.levels?.length ?? 0})
                  </span>
                  {skill.levels && skill.levels.length > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const s = d.skills.find((x) => x.id === skill.id);
                          if (s) s.levels = undefined;
                        })
                      }
                      className="rounded border border-stone-700 px-2 py-0.5 text-[10px] text-stone-400 hover:text-red-300"
                    >
                      {tr('清空（改用公式）')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const s = d.skills.find((x) => x.id === skill.id);
                          if (!s) return;
                          s.levels = Array.from({ length: 10 }, (_, i) => ({
                            power: s.basePower + i * s.levelBonus,
                            castRange: Math.max(0, s.castRange),
                            coverSize: Math.max(1, s.coverSize),
                            addMp: 0,
                            killMp: 0,
                          }));
                        })
                      }
                      className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] text-amber-300"
                    >
                      {tr('+ 生成 10 级成长表')}
                    </button>
                  )}
                </div>

                {skill.levels && skill.levels.length > 0 ? (
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950 p-2">
                    <div className="mb-1 grid grid-cols-5 gap-1 text-center text-[10px] text-stone-500">
                      <span>{tr('级')}</span>
                      <span>{tr('威力')}</span>
                      <span>{tr('射程')}</span>
                      <span>{tr('范围')}</span>
                      <span>{tr('内伤/杀内')}</span>
                    </div>
                    <div className="space-y-1">
                      {skill.levels.map((lv, idx) => (
                        <div key={idx} className="grid grid-cols-5 items-center gap-1">
                          <span className="text-center font-mono text-[10px] text-amber-300">
                            Lv.{idx + 1}
                          </span>
                          <input
                            type="number"
                            value={lv.power}
                            onChange={(e) =>
                              mutateMod((d) => {
                                const s = d.skills.find((x) => x.id === skill.id);
                                if (s?.levels?.[idx]) s.levels[idx].power = Number(e.target.value) || 0;
                              })
                            }
                            className="rounded border border-stone-800 bg-stone-900 px-1 py-0.5 text-center text-[11px]"
                          />
                          <input
                            type="number"
                            min={1}
                            value={lv.castRange}
                            onChange={(e) =>
                              mutateMod((d) => {
                                const s = d.skills.find((x) => x.id === skill.id);
                                if (s?.levels?.[idx])
                                  s.levels[idx].castRange = Math.max(0, Math.round(Number(e.target.value) || 0));
                              })
                            }
                            className="rounded border border-stone-800 bg-stone-900 px-1 py-0.5 text-center text-[11px]"
                          />
                          <input
                            type="number"
                            min={1}
                            value={lv.coverSize}
                            onChange={(e) =>
                              mutateMod((d) => {
                                const s = d.skills.find((x) => x.id === skill.id);
                                if (s?.levels?.[idx])
                                  s.levels[idx].coverSize = Math.max(1, Number(e.target.value) || 1);
                              })
                            }
                            className="rounded border border-stone-800 bg-stone-900 px-1 py-0.5 text-center text-[11px]"
                          />
                          <input
                            type="number"
                            value={lv.killMp}
                            onChange={(e) =>
                              mutateMod((d) => {
                                const s = d.skills.find((x) => x.id === skill.id);
                                if (s?.levels?.[idx]) s.levels[idx].killMp = Number(e.target.value) || 0;
                              })
                            }
                            className="rounded border border-stone-800 bg-stone-900 px-1 py-0.5 text-center text-[11px]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-stone-500">
                    {tr('当前按公式计算：基础威力 + (等级 - 1) × 每级加成。')}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      }
    />
  );
};

// ============================================================================
// 3. Items Editor (Icon Upload/Gallery + Full Attributes + Manual + Crafting)
// ============================================================================

export const ItemsEditor: React.FC = () => {
  useLocale();
  const { mod, selectedItemId, setSelectedItemId, mutateMod } = useEditorStore();
  const item = mod.items.find((i) => i.id === selectedItemId) ?? mod.items[0];

  const addItem = () => {
    const id = `item_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.items.push({
        id,
        name: tr('新宝物'),
        iconId: 'pill',
        type: 'consumable',
        price: 100,
        description: tr('自定义道具。'),
        attack: 0,
        defence: 0,
        qinggong: 0,
        maxHp: 0,
        maxMp: 0,
        hpRestore: 100,
        mpRestore: 50,
        tiliRestore: 20,
        hurtRestore: 0,
        poisonRestore: 0,
        poisonAttack: 0,
        expNeeded: 120,
        consumable: true,
      });
    });
    setSelectedItemId(id);
  };

  if (!item) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <button
          type="button"
          onClick={addItem}
          className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
        >
          {tr('+ 创建第一个物品')}
        </button>
      </div>
    );
  }

  const duplicateItem = () => {
    const id = `item_${Date.now().toString(36)}`;
    mutateMod((d) => {
      const clone = JSON.parse(JSON.stringify(item));
      clone.id = id;
      clone.name = tr('{name} 副本', { name: item.name });
      d.items.push(clone);
    });
    setSelectedItemId(id);
  };

  const deleteItem = () => {
    let nextId = '';
    mutateMod((d) => {
      d.items = d.items.filter((x) => x.id !== item.id);
      nextId = d.items[0]?.id ?? '';
    });
    setSelectedItemId(nextId);
  };

  return (
    <DataDockSplit
      workspaceId="items"
      listTitle={tr('物品列表 ({itemsCount})', { itemsCount: mod.items.length })}
      detailTitle={tr('道具属性 · {name}', { name: item.name })}
      list={
        <ListSidebar
          title={tr('物品列表 ({itemsCount})', { itemsCount: mod.items.length })}
          onAdd={addItem}
          items={mod.items.map((i) => ({
            id: i.id,
            label: i.name,
            sub: tr('{type} · {price}两', { type: i.type, price: i.price }),
            thumbSrc: getItemIconUrl(i.iconId),
            thumbFallback: getFallbackItemIconUrl(i.iconId),
          }))}
          selectedId={item.id}
          onSelect={setSelectedItemId}
        />
      }
      detail={
        <div className="h-full w-full overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-amber-200">
                {item.name} <span className="text-xs font-normal text-stone-500">({item.id})</span>
              </h2>
              <p className="text-[11px] text-stone-400">
                {tr('支持自定义道具图标上传、内置 200+ 图标库选择，及装备、丹药、秘籍与炼药属性全量编辑。')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={duplicateItem}
                className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <Copy className="h-3.5 w-3.5" /> {tr('复制物品')}
              </button>
              <button
                type="button"
                onClick={deleteItem}
                className="flex items-center gap-1 rounded-lg border border-red-900/60 bg-red-950/50 px-2.5 py-1.5 text-red-300 hover:bg-red-900/60"
              >
                <Trash2 className="h-3.5 w-3.5" /> {tr('删除')}
              </button>
            </div>
          </div>

          {/* Icon + Basic */}
          <div className="space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <ImageAssetField
              label={tr('道具图标 (iconId · 支持上传 .png/.jpg/.webp/.svg 或内置图标库)')}
              category="icon"
              value={item.iconId}
              onChange={(val) =>
                mutateMod((d) => {
                  const it = d.items.find((x) => x.id === item.id);
                  if (it) it.iconId = val || 'scroll';
                })
              }
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <LabeledInput
                label={tr('物品名称')}
                value={item.name}
                onChange={(v) =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (it) it.name = v;
                  })
                }
              />
              <div>
                <label className="mb-1 block text-stone-400">{tr('类别')}</label>
                <select
                  value={item.type}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.type = e.target.value as ItemType;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {(Object.keys(ITEM_TYPE_LABELS) as ItemType[]).map((t) => (
                    <option key={t} value={t}>
                      {tr(ITEM_TYPE_LABELS[t])}
                    </option>
                  ))}
                </select>
              </div>
              <LabeledNumber
                label={tr('价格（两）')}
                value={item.price}
                onChange={(v) =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (it) it.price = Math.max(0, v);
                  })
                }
              />
              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-stone-200">
                  <input
                    type="checkbox"
                    checked={item.consumable}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const it = d.items.find((x) => x.id === item.id);
                        if (it) it.consumable = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  {tr('使用后消耗')}
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-stone-400">{tr('物品说明')}</label>
              <textarea
                rows={2}
                value={item.description}
                onChange={(e) =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (it) it.description = e.target.value;
                  })
                }
                className="w-full rounded border border-stone-700 bg-stone-950 p-2"
              />
            </div>
          </div>

          {/* Combat & Restore Stats */}
          <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="font-bold text-amber-200">{tr('装备加成与丹药恢复')}</div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
              {(
                [
                  ['attack', tr('攻击+')],
                  ['defence', tr('防御+')],
                  ['qinggong', tr('轻功+')],
                  ['maxHp', tr('生命上限+')],
                  ['maxMp', tr('内力上限+')],
                  ['poisonAttack', tr('带毒+')],
                  ['hpRestore', tr('回血')],
                  ['mpRestore', tr('回内力')],
                  ['tiliRestore', tr('回体力')],
                  ['hurtRestore', tr('疗伤(内伤)')],
                  ['poisonRestore', tr('解毒')],
                  ['expNeeded', tr('修炼经验')],
                ] as const
              ).map(([field, label]) => (
                <LabeledNumber
                  key={field}
                  label={label}
                  value={item[field]}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it[field] = field === 'expNeeded' ? Math.max(1, v) : v;
                    })
                  }
                />
              ))}
            </div>
          </div>

          {/* Manual / Martial Gains / Conditions */}
          <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="font-bold text-amber-200">{tr('秘籍修炼、资质成长与修炼条件')}</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-stone-400">{tr('修炼习得武学')}</label>
                <select
                  value={item.teachesSkillId ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.teachesSkillId = e.target.value || undefined;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  <option value="">{tr('（无 / 仅提升属性）')}</option>
                  {mod.skills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-stone-400">{tr('限定修炼角色（可选）')}</label>
                <select
                  value={item.onlySuitableRoleId ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.onlySuitableRoleId = e.target.value || undefined;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  <option value="">{tr('（不限角色）')}</option>
                  {mod.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-stone-400">{tr('内力属性要求')}</label>
                <select
                  value={item.needMpType ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it)
                        it.needMpType =
                          (e.target.value as 'yin' | 'yang' | 'harmony') || undefined;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  <option value="">{tr('（不限内力性质）')}</option>
                  <option value="harmony">{tr('调和 (harmony)')}</option>
                  <option value="yin">{tr('阴性 (yin)')}</option>
                  <option value="yang">{tr('阳性 (yang)')}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-stone-400">{tr('修炼/使用后内力属性')}</label>
                <select
                  value={item.setsMpType ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it)
                        it.setsMpType =
                          (e.target.value as 'yin' | 'yang' | 'harmony') || undefined;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  <option value="">{tr('（不改变）')}</option>
                  <option value="harmony">{tr('调和 (harmony)')}</option>
                  <option value="yin">{tr('阴性 (yin)')}</option>
                  <option value="yang">{tr('阳性 (yang)')}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                <input
                  type="checkbox"
                  checked={Boolean(item.grantsZuoyouhubo)}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.grantsZuoyouhubo = e.target.checked || undefined;
                    })
                  }
                  className="accent-amber-400"
                />
                {tr('习得左右互搏')}
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                <input
                  type="checkbox"
                  checked={Boolean(item.needCastration)}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.needCastration = e.target.checked || undefined;
                    })
                  }
                  className="accent-amber-400"
                />
                {tr('需自宫（辟邪/葵花）')}
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-stone-400">{tr('前置属性要求:')}</span>
                <select
                  value={item.requiredStat?.stat ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (!it) return;
                      if (!e.target.value) it.requiredStat = undefined;
                      else
                        it.requiredStat = {
                          stat: e.target.value as (typeof REQUIRED_STATS)[number],
                          min: it.requiredStat?.min ?? 30,
                        };
                    })
                  }
                  className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px]"
                >
                  <option value="">{tr('无')}</option>
                  {REQUIRED_STATS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                {item.requiredStat && (
                  <input
                    type="number"
                    min={0}
                    value={item.requiredStat.min}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const it = d.items.find((x) => x.id === item.id);
                        if (it?.requiredStat)
                          it.requiredStat.min = Math.max(0, Number(e.target.value) || 0);
                      })
                    }
                    className="w-16 rounded border border-stone-700 bg-stone-950 px-1.5 py-1 text-center"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {(
                [
                  ['quanzhangGain', tr('拳掌+')],
                  ['yujianGain', tr('御剑+')],
                  ['shuadaoGain', tr('耍刀+')],
                  ['qimenGain', tr('奇门+')],
                  ['anqiGain', tr('暗器+')],
                  ['healGain', tr('医疗+')],
                  ['usePoisonGain', tr('用毒+')],
                  ['dePoisonGain', tr('解毒+')],
                  ['antiPoisonGain', tr('抗毒+')],
                  ['wuxueGain', tr('武学常识+')],
                  ['pindeGain', tr('品德+')],
                ] as const
              ).map(([field, label]) => (
                <LabeledNumber
                  key={field}
                  label={label}
                  value={item[field] ?? 0}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it[field] = v || undefined;
                    })
                  }
                />
              ))}
            </div>
          </div>

          {/* Crafting / Make Items */}
          <div className="space-y-2.5 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-200">{tr('炼药 / 制作产出 (makeItems，可选)')}</span>
              <button
                type="button"
                onClick={() =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (!it || !d.items[0]) return;
                    it.makeItems = [...(it.makeItems ?? []), { itemId: d.items[0].id, count: 1 }];
                  })
                }
                className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300"
              >
                {tr('+ 添加产出')}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-stone-400">{tr('所需材料道具')}</label>
                <select
                  value={item.needMaterialId ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it) it.needMaterialId = e.target.value || undefined;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  <option value="">{tr('（无）')}</option>
                  {mod.items.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </div>
              <LabeledNumber
                label={tr('炼制所需经验')}
                value={item.expForMakeItem ?? 0}
                onChange={(v) =>
                  mutateMod((d) => {
                    const it = d.items.find((x) => x.id === item.id);
                    if (it) it.expForMakeItem = v > 0 ? v : undefined;
                  })
                }
              />
            </div>
            {(item.makeItems ?? []).map((mk, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <select
                  value={mk.itemId}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it?.makeItems?.[idx]) it.makeItems[idx].itemId = e.target.value;
                    })
                  }
                  className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.items.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={mk.count}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it?.makeItems?.[idx])
                        it.makeItems[idx].count = Math.max(1, Number(e.target.value) || 1);
                    })
                  }
                  className="w-16 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-center"
                />
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const it = d.items.find((x) => x.id === item.id);
                      if (it?.makeItems) {
                        it.makeItems.splice(idx, 1);
                        if (it.makeItems.length === 0) it.makeItems = undefined;
                      }
                    })
                  }
                  className="text-stone-500 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
      }
    />
  );
};

// ============================================================================
// 4. Battles & Shops Editor
// ============================================================================

export const BattlesAndShopsEditor: React.FC<{ kind: 'battles' | 'shops' }> = ({
  kind,
}) => {
  useLocale();
  const {
    mod,
    selectedBattleId,
    selectedShopId,
    setSelectedBattleId,
    setSelectedShopId,
    mutateMod,
  } = useEditorStore();

  if (kind === 'battles') {
    const battle = mod.battles.find((b) => b.id === selectedBattleId) ?? mod.battles[0];
    const addBattle = () => {
      const id = `battle_${Date.now().toString(36)}`;
      mutateMod((d) => {
        d.battles.push({
          id,
          name: tr('新江湖切磋'),
          sceneId: d.scenes[0]?.id ?? '',
          bgmId: '5',
          canRetreat: true,
          maxPartySize: 6,
          enemies: [{ characterId: d.characters[0]?.id ?? '' }],
          rewardExp: 120,
          rewardSilver: 100,
          rewardItems: [],
        });
      });
      setSelectedBattleId(id);
    };
    if (!battle) {
      return (
        <div className="flex h-full items-center justify-center p-6">
          <button
            type="button"
            onClick={addBattle}
            className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
          >
            {tr('+ 创建第一场战斗')}
          </button>
        </div>
      );
    }

    const deleteBattle = () => {
      let nextId = '';
      mutateMod((d) => {
        d.battles = d.battles.filter((b) => b.id !== battle.id);
        nextId = d.battles[0]?.id ?? '';
      });
      setSelectedBattleId(nextId);
    };

    return (
      <DataDockSplit
        workspaceId="battles"
        listTitle={tr('战斗配置 ({battlesCount})', { battlesCount: mod.battles.length })}
        detailTitle={tr('战斗详情 · {name}', { name: battle.name })}
        list={
          <ListSidebar
            title={tr('战斗配置 ({battlesCount})', { battlesCount: mod.battles.length })}
            onAdd={addBattle}
            items={mod.battles.map((b) => ({
              id: b.id,
              label: b.name,
              sub: tr('{enemiesCount} 敌 · 经验 {rewardExp}', { enemiesCount: b.enemies.length, rewardExp: b.rewardExp }),
            }))}
            selectedId={battle.id}
            onSelect={setSelectedBattleId}
          />
        }
        detail={
          <div className="h-full w-full overflow-y-auto p-6 text-xs">
          <div className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2">
              <div className="font-bold text-amber-200">
                {battle.name} <span className="font-normal text-stone-500">({battle.id})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const es = useEditorStore.getState();
                    es.setSelectedBattleId(battle.id);
                    es.setBattlefieldTargetMode('battle');
                    es.setActiveTab('battlefield');
                  }}
                  className="rounded border border-sky-500/50 bg-sky-500/15 px-2.5 py-1 text-sky-200 hover:bg-sky-500/25"
                >
                  {tr('在「战场编辑」中编辑棋盘 →')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const es = useEditorStore.getState();
                    const scId = es.promoteBattleArenaToScene(battle.id);
                    if (scId) {
                      es.setSelectedSceneId(scId);
                      es.setActiveTab('scene');
                    }
                  }}
                  className="rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-amber-200 hover:bg-amber-500/25"
                >
                  {tr('在「3D 场景」中编辑模型 →')}
                </button>
                <button
                  type="button"
                  onClick={deleteBattle}
                  className="flex items-center gap-1 rounded border border-red-900/60 bg-red-950/50 px-2 py-1 text-red-300 hover:bg-red-900/60"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {tr('删除战斗')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <LabeledInput
                label={tr('战斗名称')}
                value={battle.name}
                onChange={(v) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === battle.id);
                    if (b) b.name = v;
                  })
                }
              />
              <div>
                <label className="mb-1 block text-stone-400">{tr('关联 3D 场景（战斗场景 / 探索场景）')}</label>
                <select
                  value={battle.sceneId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === battle.id);
                      if (!b) return;
                      b.sceneId = nextId;
                      const picked = d.scenes.find((s) => s.id === nextId);
                      if (picked?.isBattleScene) {
                        delete b.battleSceneGltfUrl;
                        delete b.battleSceneMetaUrl;
                        delete b.shadowOnlyNodePaths;
                      }
                    });
                  }}
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                >
                  {mod.scenes.some((s) => s.isBattleScene) && (
                    <optgroup label={tr('3D 战斗场景')}>
                      {mod.scenes
                        .filter((s) => s.isBattleScene)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {tr('[战斗场景]')} {s.name} ({s.id})
                          </option>
                        ))}
                    </optgroup>
                  )}
                  <optgroup label={tr('探索 / 其他场景')}>
                    {mod.scenes
                      .filter((s) => !s.isBattleScene)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.id})
                        </option>
                      ))}
                  </optgroup>
                </select>
              </div>
            </div>

            <ModelSelectorField
              label={tr('独立战场 3D 场景模型 (battleSceneGltfUrl，可选)')}
              value={battle.battleSceneGltfUrl ?? ''}
              category="scene"
              builtinKind="battleScene"
              placeholder={tr('留空则沿用所属场景')}
              onChange={(url) =>
                mutateMod((d) => {
                  const b = d.battles.find((x) => x.id === battle.id);
                  if (b) b.battleSceneGltfUrl = url || undefined;
                })
              }
              onSelectSceneWithMeta={(gltfUrl, metaUrl) =>
                mutateMod((d) => {
                  const b = d.battles.find((x) => x.id === battle.id);
                  if (b) {
                    b.battleSceneGltfUrl = gltfUrl;
                    b.battleSceneMetaUrl = metaUrl;
                  }
                })
              }
            />

            <LabeledInput
              label={tr('战场 Meta JSON (battleSceneMetaUrl，可选)')}
              value={battle.battleSceneMetaUrl ?? ''}
              onChange={(v) =>
                mutateMod((d) => {
                  const b = d.battles.find((x) => x.id === battle.id);
                  if (b) b.battleSceneMetaUrl = v || undefined;
                })
              }
            />

            <AudioAssetField
              label={tr('战斗背景音乐 (bgmId)')}
              kind="bgm"
              value={battle.bgmId}
              onChange={(val) =>
                mutateMod((d) => {
                  const b = d.battles.find((x) => x.id === battle.id);
                  if (b) b.bgmId = val;
                })
              }
            />

            <ImageAssetField
              label={tr('专属加载背景图 (loadingImageUrl，可选)')}
              category="ui"
              value={battle.loadingImageUrl ?? ''}
              placeholder={tr('留空则使用图池或默认封面')}
              onChange={(val) =>
                mutateMod((d) => {
                  const b = d.battles.find((x) => x.id === battle.id);
                  if (b) b.loadingImageUrl = val.trim() || undefined;
                })
              }
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <LabeledNumber
                label={tr('奖励经验')}
                value={battle.rewardExp}
                onChange={(v) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === battle.id);
                    if (b) b.rewardExp = Math.max(0, v);
                  })
                }
              />
              <LabeledNumber
                label={tr('奖励银两')}
                value={battle.rewardSilver}
                onChange={(v) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === battle.id);
                    if (b) b.rewardSilver = Math.max(0, v);
                  })
                }
              />
              <LabeledNumber
                label={tr('最大上阵人数')}
                value={battle.maxPartySize}
                onChange={(v) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === battle.id);
                    if (b) b.maxPartySize = Math.max(1, Math.min(30, v || 6));
                  })
                }
              />
              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                  <input
                    type="checkbox"
                    checked={battle.canRetreat}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b) b.canRetreat = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  {tr('允许撤退')}
                </label>
              </div>
            </div>

            {/* Enemies */}
            <div className="space-y-2 border-t border-stone-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-200">{tr('敌方阵容 (')}{battle.enemies.length})</span>
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === battle.id);
                      if (b && d.characters[0])
                        b.enemies.push({ characterId: d.characters[0].id });
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-1 text-amber-300"
                >
                  {tr('+ 添加敌人')}
                </button>
              </div>
              {battle.enemies.map((en, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <select
                    value={en.characterId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b?.enemies[idx]) b.enemies[idx].characterId = e.target.value;
                      })
                    }
                    className="min-w-[160px] flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    {mod.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (Lv.{c.level})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder={tr('等级覆盖')}
                    value={en.levelOverride ?? ''}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b?.enemies[idx]) {
                          const n = Number(e.target.value);
                          b.enemies[idx].levelOverride =
                            e.target.value && n > 0 ? Math.min(60, n) : undefined;
                        }
                      })
                    }
                    className="w-20 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                    title={tr('等级覆盖（留空使用角色默认等级）')}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b && b.enemies.length > 1) b.enemies.splice(idx, 1);
                      })
                    }
                    className="text-stone-500 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Reward Items */}
            <div className="space-y-2 border-t border-stone-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-200">{tr('战利品道具')}</span>
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === battle.id);
                      if (b && d.items[0])
                        b.rewardItems.push({ itemId: d.items[0].id, count: 1 });
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-1 text-amber-300"
                >
                  {tr('+ 添加战利品')}
                </button>
              </div>
              {battle.rewardItems.map((ri, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={ri.itemId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b?.rewardItems[idx]) b.rewardItems[idx].itemId = e.target.value;
                      })
                    }
                    className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    {mod.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={ri.count}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b?.rewardItems[idx])
                          b.rewardItems[idx].count = Math.max(1, Number(e.target.value) || 1);
                      })
                    }
                    className="w-16 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === battle.id);
                        if (b) b.rewardItems.splice(idx, 1);
                      })
                    }
                    className="text-stone-500 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        }
      />
    );
  }

  // Shops
  const shop = mod.shops.find((s) => s.id === selectedShopId) ?? mod.shops[0];
  const addShop = () => {
    const id = `shop_${Date.now().toString(36)}`;
    mutateMod((d) => {
      d.shops.push({
        id,
        name: tr('新商铺'),
        keeperName: tr('掌柜'),
        items: d.items[0]
          ? [{ itemId: d.items[0].id, price: d.items[0].price || 50, stock: -1 }]
          : [],
      });
    });
    setSelectedShopId(id);
  };
  if (!shop) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <button
          type="button"
          onClick={addShop}
          className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
        >
          {tr('+ 创建第一个商店')}
        </button>
      </div>
    );
  }

  const deleteShop = () => {
    let nextId = '';
    mutateMod((d) => {
      d.shops = d.shops.filter((s) => s.id !== shop.id);
      nextId = d.shops[0]?.id ?? '';
    });
    setSelectedShopId(nextId);
  };

  return (
    <DataDockSplit
      workspaceId="shops"
      listTitle={tr('商店列表 ({shopsCount})', { shopsCount: mod.shops.length })}
      detailTitle={tr('商店货架 · {name}', { name: shop.name })}
      list={
        <ListSidebar
          title={tr('商店列表 ({shopsCount})', { shopsCount: mod.shops.length })}
          onAdd={addShop}
          items={mod.shops.map((s) => ({
            id: s.id,
            label: s.name,
            sub: tr('{keeperName} · {itemsCount} 商品', { keeperName: s.keeperName, itemsCount: s.items.length }),
          }))}
          selectedId={shop.id}
          onSelect={setSelectedShopId}
        />
      }
      detail={
        <div className="h-full w-full overflow-y-auto p-6 text-xs">
        <div className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-5">
          <div className="flex items-center justify-between border-b border-stone-800 pb-2">
            <div className="font-bold text-amber-200">
              {shop.name} <span className="font-normal text-stone-500">({shop.id})</span>
            </div>
            <button
              type="button"
              onClick={deleteShop}
              className="flex items-center gap-1 rounded border border-red-900/60 bg-red-950/50 px-2 py-1 text-red-300 hover:bg-red-900/60"
            >
              <Trash2 className="h-3.5 w-3.5" /> {tr('删除商店')}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <LabeledInput
              label={tr('商店名称')}
              value={shop.name}
              onChange={(v) =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s) s.name = v;
                })
              }
            />
            <LabeledInput
              label={tr('掌柜名称')}
              value={shop.keeperName}
              onChange={(v) =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s) s.keeperName = v;
                })
              }
            />
            <LabeledInput
              label={tr('关联触发事件 ID（可选）')}
              value={shop.triggerEventId ?? ''}
              onChange={(v) =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s) s.triggerEventId = v || undefined;
                })
              }
            />
          </div>

          <div className="flex items-center justify-between border-t border-stone-800 pt-3">
            <span className="font-bold text-amber-200">{tr('上架商品（库存 -1 为无限）')}</span>
            <button
              type="button"
              onClick={() =>
                mutateMod((d) => {
                  const s = d.shops.find((x) => x.id === shop.id);
                  if (s && d.items[0])
                    s.items.push({ itemId: d.items[0].id, price: d.items[0].price || 80, stock: -1 });
                })
              }
              className="rounded bg-amber-500/20 px-2 py-1 text-amber-300"
            >
              {tr('+ 添加商品')}
            </button>
          </div>
          <div className="space-y-2">
            {shop.items.map((entry, idx) => {
              const itemDef = mod.items.find((it) => it.id === entry.itemId);
              return (
                <div key={idx} className="flex items-center gap-2">
                  <img
                    src={getItemIconUrl(itemDef?.iconId)}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = getFallbackItemIconUrl(
                        itemDef?.iconId
                      );
                    }}
                    alt={itemDef?.name ?? ''}
                    className="h-8 w-8 shrink-0 rounded border border-stone-800 object-contain"
                  />
                  <select
                    value={entry.itemId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.shops.find((x) => x.id === shop.id);
                        if (s?.items[idx]) s.items[idx].itemId = e.target.value;
                      })
                    }
                    className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5"
                  >
                    {mod.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={entry.price}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.shops.find((x) => x.id === shop.id);
                        if (s?.items[idx]) s.items[idx].price = Math.max(0, Number(e.target.value) || 0);
                      })
                    }
                    title={tr('售价（两）')}
                    className="w-20 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                  />
                  <input
                    type="number"
                    min={-1}
                    value={entry.stock}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.shops.find((x) => x.id === shop.id);
                        if (s?.items[idx]) s.items[idx].stock = Math.max(-1, Number(e.target.value));
                      })
                    }
                    title={tr('库存（-1为无限）')}
                    className="w-16 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-center"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        const s = d.shops.find((x) => x.id === shop.id);
                        if (s) s.items.splice(idx, 1);
                      })
                    }
                    className="text-stone-500 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      }
    />
  );
};

// ============================================================================
// Shared Sidebar & Inputs
// ============================================================================

const DataDockSplit: React.FC<{
  workspaceId: string;
  listTitle: string;
  detailTitle: string;
  list: React.ReactNode;
  detail: React.ReactNode;
}> = ({ workspaceId, listTitle, detailTitle, list, detail }) => {
  useLocale();
  const defaultLayout = useMemo(
    () =>
      createSplitNode(
        `${workspaceId}_root_split`,
        'horizontal',
        [
          createTabsNode(`${workspaceId}_left`, ['list'], 'list'),
          createTabsNode(`${workspaceId}_right`, ['detail'], 'detail'),
        ],
        [0.2, 0.8]
      ),
    [workspaceId]
  );

  return (
    <DockWorkspace
      workspaceId={workspaceId}
      defaultLayout={defaultLayout}
      panels={[
        { id: 'list', title: listTitle, content: list },
        { id: 'detail', title: detailTitle, content: detail },
      ]}
    />
  );
};

const ListSidebar: React.FC<{
  title: string;
  items: Array<{
    id: string;
    label: string;
    sub?: string;
    thumbSrc?: string;
    thumbFallback?: string;
  }>;
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
}> = ({ title, items, selectedId, onSelect, onAdd }) => {
  useLocale();
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => `${it.label} ${it.sub ?? ''} ${it.id}`.toLowerCase().includes(q));
  }, [items, query]);

  return (
    <div className="flex h-full w-full flex-col bg-stone-900/95">
      <div className="space-y-2 border-b border-stone-800 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-stone-400">{title}</span>
          <button
            type="button"
            onClick={onAdd}
            className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
          >
            <Plus className="h-3 w-3" /> {tr('新增')}
          </button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
          <input
            data-native-undo="true"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('搜索名称或 ID...')}
            className="w-full rounded-lg border border-stone-800 bg-stone-950 py-1 pr-2 pl-6 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
          />
        </div>
      </div>
      <div className="flex-1 space-y-1 overflow-y-auto p-2 text-xs">
        {filtered.map((it) => (
          <button
            key={it.id}
            type="button"
            onClick={() => onSelect(it.id)}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
              it.id === selectedId
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-stone-300 hover:bg-stone-800'
            }`}
          >
            {it.thumbSrc && (
              <img
                src={it.thumbSrc}
                onError={(e) => {
                  if (it.thumbFallback) {
                    (e.currentTarget as HTMLImageElement).src = it.thumbFallback;
                  }
                }}
                alt=""
                loading="lazy"
                className="h-8 w-8 shrink-0 rounded-md border border-stone-800 object-cover"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{it.label}</div>
              {it.sub && <div className="truncate text-[10px] text-stone-500">{it.sub}</div>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

const LabeledInput: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
}> = ({ label, value, onChange }) => { useLocale(); return (
  <div>
    <label className="mb-1 block text-stone-400">{label}</label>
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-100"
    />
  </div>
); };

const LabeledNumber: React.FC<{
  label: string;
  value: number;
  step?: number;
  onChange: (v: number) => void;
}> = ({ label, value, step, onChange }) => { useLocale(); return (
  <div>
    <label className="mb-1 block text-stone-400">{label}</label>
    <input
      type="number"
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value) || 0)}
      className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-100"
    />
  </div>
); };
