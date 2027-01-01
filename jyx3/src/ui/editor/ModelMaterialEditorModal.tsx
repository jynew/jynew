import React, { useMemo, useState } from 'react';
import {
  Copy,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  bumpMaterialProfileRevision,
  getMaterialProfileRevision,
} from '../../assets/modelProfiles';
import type {
  CustomMaterialDef,
  CustomMaterialShader,
  MaterialSlotOverride,
  WindSwayConfig,
  WindSwayMode,
} from '../../core/schema/modSchema';
import type { InspectedModelMaterialSlot } from '../../engine/pipeline/NativeMaterialSystem';
import { useEditorStore } from '../../store/editorStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { useLocale } from '../common/useI18n';
import { t as tr } from '../../core/i18n';
import { ImageAssetField, Model3DInteractivePreview } from './AssetPreviewWidgets';

type MaterialEditorTab = 'model' | 'library';
type EditScope = 'profile' | 'instance';

const SHADER_OPTIONS: Array<{ value: CustomMaterialShader; label: string }> = [
  { value: 'auto', label: '自动识别' },
  { value: 'static', label: '标准静态 (Lambert)' },
  { value: 'leaf', label: '双面镂空叶片 (Leaf)' },
  { value: 'foliage', label: '树冠植被 (Foliage)' },
  { value: 'grass', label: '草花风摆 (Grass)' },
  { value: 'character', label: '角色卡通 (Cartoon)' },
  { value: 'mktoon', label: '阶梯卡通 (MKToon)' },
  { value: 'unlit', label: '无光照自显 (Unlit)' },
];

const WIND_MODE_OPTIONS: Array<{ value: WindSwayMode; label: string }> = [
  { value: 'grass', label: '草花轻摆' },
  { value: 'tree_trunk', label: '整树轻晃' },
  { value: 'tree_leaf', label: '树冠与叶片摆动' },
];

type MaterialPresetKind = 'generic' | 'tree_leaf' | 'tree_trunk' | 'translucent';

function makeUniqueMatId(existing: Record<string, CustomMaterialDef>, prefix = 'mat'): string {
  let idx = 1;
  while (existing[`${prefix}_${idx}`]) idx++;
  return `${prefix}_${idx}`;
}

function createPresetMaterial(
  id: string,
  preset: MaterialPresetKind
): CustomMaterialDef {
  if (preset === 'tree_leaf') {
    return {
      id,
      name: tr('树叶风摆材质'),
      shader: 'foliage',
      alphaTest: 0.42,
      doubleSide: true,
      normalLift: 0.65,
      wind: {
        enabled: true,
        mode: 'tree_leaf',
        amplitude: 0.22,
        frequency: 1.0,
        leafFlutter: 0.45,
      },
    };
  }
  if (preset === 'tree_trunk') {
    return {
      id,
      name: tr('树干轻晃材质'),
      shader: 'static',
      doubleSide: false,
      wind: {
        enabled: true,
        mode: 'tree_trunk',
        amplitude: 0.16,
        frequency: 1.0,
      },
    };
  }
  if (preset === 'translucent') {
    return {
      id,
      name: tr('半透明材质'),
      shader: 'static',
      transparent: true,
      opacity: 0.65,
      doubleSide: true,
    };
  }
  return {
    id,
    name: tr('通用贴图材质'),
    shader: 'static',
    color: '#ffffff',
  };
}

function cleanEmptyFields<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === '') continue;
    out[k] = v;
  }
  return out as T;
}

interface MaterialFieldsEditorProps {
  value: Partial<CustomMaterialDef>;
  onChange: (patch: Partial<CustomMaterialDef>) => void;
  showInheritHint?: boolean;
}

const MaterialFieldsEditor: React.FC<MaterialFieldsEditorProps> = ({
  value,
  onChange,
  showInheritHint,
}) => {
  const wind = value.wind;
  const windEnabled = Boolean(wind?.enabled);
  const windMode: WindSwayMode = wind?.mode ?? 'tree_leaf';

  const patchWind = (patch: Partial<WindSwayConfig>) => {
    const next: WindSwayConfig = {
      enabled: wind?.enabled ?? false,
      mode: wind?.mode ?? 'tree_leaf',
      ...(wind?.amplitude !== undefined ? { amplitude: wind.amplitude } : {}),
      ...(wind?.frequency !== undefined ? { frequency: wind.frequency } : {}),
      ...(wind?.leafFlutter !== undefined ? { leafFlutter: wind.leafFlutter } : {}),
      ...(wind?.baseY !== undefined ? { baseY: wind.baseY } : {}),
      ...(wind?.heightScale !== undefined ? { heightScale: wind.heightScale } : {}),
      ...patch,
    };
    onChange({ wind: next });
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Shared Texture */}
      <ImageAssetField
        label={tr('共享主贴图 (assets/textures/)')}
        value={value.map ?? ''}
        category="texture"
        placeholder={tr('留空保留模型自带贴图')}
        onChange={(url) => onChange({ map: url || undefined })}
      />

      <ImageAssetField
        label={tr('自发光贴图（可选）')}
        value={value.emissiveMap ?? ''}
        category="texture"
        placeholder={tr('留空使用默认')}
        onChange={(url) => onChange({ emissiveMap: url || undefined })}
      />

      {/* Shader & Color */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] text-stone-400">
            {tr('着色器模式')}
          </label>
          <select
            value={value.shader ?? ''}
            onChange={(e) =>
              onChange({
                shader: (e.target.value || undefined) as CustomMaterialShader | undefined,
              })
            }
            className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-stone-100"
          >
            <option value="">{showInheritHint ? tr('继承 / 自动') : tr('自动识别')}</option>
            {SHADER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {tr(opt.label)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-stone-400">
            {tr('基础色调 (Color)')}
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={value.color && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : '#ffffff'}
              onChange={(e) => onChange({ color: e.target.value })}
              className="h-7 w-9 shrink-0 cursor-pointer rounded border border-stone-700 bg-stone-950"
            />
            <input
              value={value.color ?? ''}
              placeholder="#ffffff"
              onChange={(e) => onChange({ color: e.target.value.trim() || undefined })}
              className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 font-mono text-[11px] text-stone-100"
            />
            {value.color && (
              <button
                type="button"
                onClick={() => onChange({ color: undefined })}
                className="rounded px-1.5 py-1 text-[10px] text-stone-400 hover:text-amber-300"
              >
                {tr('重置')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Emissive */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] text-stone-400">
            {tr('自发光颜色 (Emissive)')}
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={
                value.emissive && /^#[0-9a-f]{6}$/i.test(value.emissive)
                  ? value.emissive
                  : '#000000'
              }
              onChange={(e) => onChange({ emissive: e.target.value })}
              className="h-7 w-9 shrink-0 cursor-pointer rounded border border-stone-700 bg-stone-950"
            />
            <input
              value={value.emissive ?? ''}
              placeholder={tr('默认')}
              onChange={(e) => onChange({ emissive: e.target.value.trim() || undefined })}
              className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 font-mono text-[11px] text-stone-100"
            />
            {value.emissive && (
              <button
                type="button"
                onClick={() => onChange({ emissive: undefined })}
                className="rounded px-1.5 py-1 text-[10px] text-stone-400 hover:text-amber-300"
              >
                {tr('重置')}
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] text-stone-400">
            <span>{tr('自发光强度')}</span>
            <span className="font-mono text-stone-300">
              {value.emissiveIntensity !== undefined ? value.emissiveIntensity.toFixed(2) : tr('默认')}
            </span>
          </label>
          <input
            type="range"
            min={0}
            max={5}
            step={0.05}
            value={value.emissiveIntensity ?? 1}
            onChange={(e) => onChange({ emissiveIntensity: Number(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </div>
      </div>

      {/* Alpha cutout & opacity & normal lift */}
      <div className="grid grid-cols-1 gap-2 rounded-lg border border-stone-800 bg-stone-950/60 p-2.5 sm:grid-cols-3">
        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] text-stone-400">
            <span>{tr('透明裁切 (AlphaTest)')}</span>
            <span className="font-mono text-stone-300">
              {value.alphaTest !== undefined ? value.alphaTest.toFixed(2) : tr('默认')}
            </span>
          </label>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={value.alphaTest ?? 0}
            onChange={(e) => onChange({ alphaTest: Number(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </div>
        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] text-stone-400">
            <span>{tr('不透明度 (Opacity)')}</span>
            <span className="font-mono text-stone-300">
              {value.opacity !== undefined ? value.opacity.toFixed(2) : tr('默认')}
            </span>
          </label>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={value.opacity ?? 1}
            onChange={(e) => onChange({ opacity: Number(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </div>
        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] text-stone-400">
            <span>{tr('受光抬升 (NormalLift)')}</span>
            <span className="font-mono text-stone-300">
              {value.normalLift !== undefined ? value.normalLift.toFixed(2) : tr('默认')}
            </span>
          </label>
          <input
            type="range"
            min={0}
            max={0.98}
            step={0.02}
            value={value.normalLift ?? 0}
            onChange={(e) => onChange({ normalLift: Number(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </div>
      </div>

      {/* Flags & Occlusion Cutout */}
      <div className="flex flex-wrap items-center gap-3 text-[11px]">
        <label className="flex cursor-pointer items-center gap-1.5 text-stone-300">
          <input
            type="checkbox"
            checked={Boolean(value.transparent)}
            onChange={(e) => onChange({ transparent: e.target.checked })}
            className="accent-amber-400"
          />
          {tr('半透明混合 (Transparent)')}
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-stone-300">
          <input
            type="checkbox"
            checked={Boolean(value.doubleSide)}
            onChange={(e) => onChange({ doubleSide: e.target.checked })}
            className="accent-amber-400"
          />
          {tr('双面渲染 (DoubleSide)')}
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-stone-300">
          <input
            type="checkbox"
            checked={value.flipY === true}
            onChange={(e) => onChange({ flipY: e.target.checked ? true : undefined })}
            className="accent-amber-400"
          />
          {tr('贴图 Y 轴翻转')}
        </label>
        <div className="flex items-center gap-1.5">
          <span className="text-stone-400">{tr('遮挡镂空')}:</span>
          <select
            value={
              value.occlusionCutout === true
                ? 'on'
                : value.occlusionCutout === false
                  ? 'off'
                  : 'auto'
            }
            onChange={(e) =>
              onChange({
                occlusionCutout:
                  e.target.value === 'on'
                    ? true
                    : e.target.value === 'off'
                      ? false
                      : undefined,
              })
            }
            className="rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[11px] text-stone-200"
          >
            <option value="auto">{tr('默认')}</option>
            <option value="on">{tr('启用镂空')}</option>
            <option value="off">{tr('禁用镂空')}</option>
          </select>
        </div>
      </div>

      {/* UV Repeat */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="mb-1 block text-[11px] text-stone-400">
            {tr('贴图平铺 Repeat U')}
          </label>
          <input
            type="number"
            step={0.1}
            value={value.repeat?.[0] ?? ''}
            placeholder="1"
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (!raw && value.repeat?.[1] === undefined) {
                onChange({ repeat: undefined });
                return;
              }
              const u = Number(raw || 1);
              const v = value.repeat?.[1] ?? 1;
              onChange({ repeat: [Number.isFinite(u) ? u : 1, v] });
            }}
            className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 font-mono text-[11px] text-stone-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] text-stone-400">
            {tr('贴图平铺 Repeat V')}
          </label>
          <input
            type="number"
            step={0.1}
            value={value.repeat?.[1] ?? ''}
            placeholder="1"
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (!raw && value.repeat?.[0] === undefined) {
                onChange({ repeat: undefined });
                return;
              }
              const u = value.repeat?.[0] ?? 1;
              const v = Number(raw || 1);
              onChange({ repeat: [u, Number.isFinite(v) ? v : 1] });
            }}
            className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 font-mono text-[11px] text-stone-100"
          />
        </div>
      </div>

      {/* Wind Sway Section */}
      <div className="space-y-2 rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-2.5">
        <div className="flex items-center justify-between">
          <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-emerald-200">
            <Wind className="h-3.5 w-3.5 text-emerald-400" />
            <input
              type="checkbox"
              checked={windEnabled}
              onChange={(e) =>
                e.target.checked
                  ? patchWind({
                      enabled: true,
                      mode: wind?.mode ?? 'tree_leaf',
                      amplitude: wind?.amplitude ?? 0.2,
                      frequency: wind?.frequency ?? 1.0,
                      leafFlutter: wind?.leafFlutter ?? 0.4,
                    })
                  : onChange({ wind: { ...(wind ?? { mode: 'tree_leaf' }), enabled: false } })
              }
              className="accent-emerald-400"
            />
            {tr('启用风摆动画')}
          </label>
          {wind && (
            <button
              type="button"
              onClick={() => onChange({ wind: undefined })}
              className="text-[10px] text-stone-400 hover:text-amber-300"
            >
              {tr('清除风摆覆盖')}
            </button>
          )}
        </div>

        {windEnabled && (
          <div className="space-y-2 pt-1">
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">
                {tr('风摆模式')}
              </label>
              <select
                value={windMode}
                onChange={(e) => patchWind({ mode: e.target.value as WindSwayMode })}
                className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-stone-100"
              >
                {WIND_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {tr(opt.label)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-stone-400">
                  <span>{tr('摆动幅度')}</span>
                  <span className="font-mono text-emerald-300">
                    {(wind?.amplitude ?? 0.2).toFixed(2)}
                  </span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.02}
                  value={wind?.amplitude ?? 0.2}
                  onChange={(e) => patchWind({ amplitude: Number(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </div>
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-stone-400">
                  <span>{tr('摆动频率')}</span>
                  <span className="font-mono text-emerald-300">
                    {(wind?.frequency ?? 1.0).toFixed(2)}
                  </span>
                </label>
                <input
                  type="range"
                  min={0.2}
                  max={4}
                  step={0.05}
                  value={wind?.frequency ?? 1.0}
                  onChange={(e) => patchWind({ frequency: Number(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </div>
            </div>
            {windMode === 'tree_leaf' && (
              <div>
                <label className="mb-0.5 flex justify-between text-[11px] text-stone-400">
                  <span>{tr('叶片抖动强度')}</span>
                  <span className="font-mono text-emerald-300">
                    {(wind?.leafFlutter ?? 0.4).toFixed(2)}
                  </span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.02}
                  value={wind?.leafFlutter ?? 0.4}
                  onChange={(e) => patchWind({ leafFlutter: Number(e.target.value) })}
                  className="w-full accent-emerald-400"
                />
              </div>
            )}
            <div>
              <label className="mb-0.5 block text-[11px] text-stone-400">
                {tr('树高基准 (heightScale，留空自动测量)')}
              </label>
              <input
                type="number"
                step={0.5}
                min={0.2}
                max={30}
                value={wind?.heightScale ?? ''}
                placeholder={tr('自动')}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  patchWind({ heightScale: raw ? Number(raw) : undefined });
                }}
                className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 font-mono text-[11px] text-stone-100"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export interface ModelMaterialEditorModalProps {
  modelUrl?: string;
  modelTitle?: string;
  preset?: 'character' | 'prop';
  instanceOverrides?: Record<string, MaterialSlotOverride>;
  onChangeInstanceOverrides?: (next: Record<string, MaterialSlotOverride> | undefined) => void;
  onClose: () => void;
}

export interface ModelMaterialEditorContentProps {
  modelUrl?: string;
  inspectedSlots: InspectedModelMaterialSlot[];
  instanceOverrides?: Record<string, MaterialSlotOverride>;
  onChangeInstanceOverrides?: (next: Record<string, MaterialSlotOverride> | undefined) => void;
  scope?: EditScope;
  onChangeScope?: (next: EditScope) => void;
  tab?: MaterialEditorTab;
  onChangeTab?: (next: MaterialEditorTab) => void;
  onMaterialMutated?: (rev: number) => void;
  compact?: boolean;
}

export const ModelMaterialEditorContent: React.FC<ModelMaterialEditorContentProps> = ({
  modelUrl,
  inspectedSlots,
  instanceOverrides,
  onChangeInstanceOverrides,
  scope: controlledScope,
  onChangeScope,
  tab: controlledTab,
  onChangeTab,
  onMaterialMutated,
}) => {
  useLocale();
  const { mod, mutateMod } = useEditorStore();
  const [innerTab, setInnerTab] = useState<MaterialEditorTab>(modelUrl ? 'model' : 'library');
  const [innerScope, setInnerScope] = useState<EditScope>('profile');
  const tab = controlledTab ?? innerTab;
  const setTab = onChangeTab ?? setInnerTab;
  const scope = controlledScope ?? innerScope;
  const setScope = onChangeScope ?? setInnerScope;

  const [selectedSlot, setSelectedSlot] = useState<string>('*');
  const [selectedMatId, setSelectedMatId] = useState<string>(() => {
    const first = Object.keys(mod.materials ?? {})[0];
    return first ?? '';
  });

  const materials = mod.materials ?? {};
  const materialList = useMemo(() => Object.values(materials), [materials]);
  const modelProfile = modelUrl ? mod.modelProfiles?.[modelUrl] : undefined;
  const activeOverridesMap =
    scope === 'instance' && onChangeInstanceOverrides
      ? instanceOverrides ?? {}
      : modelProfile?.materialOverrides ?? {};

  const currentSlotOverride: MaterialSlotOverride = activeOverridesMap[selectedSlot] ?? {};

  const bumpAndSync = () => {
    const next = bumpMaterialProfileRevision();
    onMaterialMutated?.(next);
  };

  const updateSlotOverride = (slotKey: string, patch: Partial<MaterialSlotOverride>) => {
    if (!modelUrl) return;
    if (scope === 'instance' && onChangeInstanceOverrides) {
      const nextMap: Record<string, MaterialSlotOverride> = { ...(instanceOverrides ?? {}) };
      const merged = cleanEmptyFields({ ...(nextMap[slotKey] ?? {}), ...patch });
      if (Object.keys(merged).length === 0) delete nextMap[slotKey];
      else nextMap[slotKey] = merged;
      onChangeInstanceOverrides(Object.keys(nextMap).length > 0 ? nextMap : undefined);
      bumpAndSync();
      return;
    }
    mutateMod((d) => {
      const profiles = d.modelProfiles ?? {};
      const prof = { ...(profiles[modelUrl] ?? {}) };
      const ovs = { ...(prof.materialOverrides ?? {}) };
      const merged = cleanEmptyFields({ ...(ovs[slotKey] ?? {}), ...patch });
      if (Object.keys(merged).length === 0) delete ovs[slotKey];
      else ovs[slotKey] = merged;
      if (Object.keys(ovs).length > 0) prof.materialOverrides = ovs;
      else delete prof.materialOverrides;
      if (Object.keys(prof).length > 0) profiles[modelUrl] = prof;
      else delete profiles[modelUrl];
      if (Object.keys(profiles).length > 0) d.modelProfiles = profiles;
      else delete d.modelProfiles;
    });
    bumpAndSync();
  };

  const clearSlotOverride = (slotKey: string) => {
    if (!modelUrl) return;
    if (scope === 'instance' && onChangeInstanceOverrides) {
      const nextMap = { ...(instanceOverrides ?? {}) };
      delete nextMap[slotKey];
      onChangeInstanceOverrides(Object.keys(nextMap).length > 0 ? nextMap : undefined);
      bumpAndSync();
      return;
    }
    mutateMod((d) => {
      const prof = d.modelProfiles?.[modelUrl];
      if (!prof?.materialOverrides) return;
      delete prof.materialOverrides[slotKey];
      if (Object.keys(prof.materialOverrides).length === 0) {
        delete prof.materialOverrides;
      }
      if (Object.keys(prof).length === 0 && d.modelProfiles) {
        delete d.modelProfiles[modelUrl];
      }
      if (d.modelProfiles && Object.keys(d.modelProfiles).length === 0) {
        delete d.modelProfiles;
      }
    });
    bumpAndSync();
  };

  const handleSaveSlotAsSharedMaterial = () => {
    if (!modelUrl) return;
    const newId = makeUniqueMatId(materials, 'mat');
    const baseName =
      selectedSlot === '*'
        ? tr('共享自定义材质')
        : `${selectedSlot} ${tr('材质')}`;
    const { materialId: _ignore, ...rest } = currentSlotOverride;
    const created: CustomMaterialDef = {
      id: newId,
      name: baseName,
      ...rest,
    };
    mutateMod((d) => {
      d.materials = { ...(d.materials ?? {}), [newId]: created };
    });
    updateSlotOverride(selectedSlot, { materialId: newId });
    setSelectedMatId(newId);
    bumpAndSync();
  };

  const handleCreateMaterial = (presetKind: MaterialPresetKind) => {
    const newId = makeUniqueMatId(materials, presetKind === 'generic' ? 'mat' : presetKind);
    const matDef = createPresetMaterial(newId, presetKind);
    mutateMod((d) => {
      d.materials = { ...(d.materials ?? {}), [newId]: matDef };
    });
    setSelectedMatId(newId);
    bumpAndSync();
    return newId;
  };

  const handleUpdateMaterial = (matId: string, patch: Partial<CustomMaterialDef>) => {
    mutateMod((d) => {
      const existing = d.materials?.[matId];
      if (!existing) return;
      d.materials = {
        ...d.materials,
        [matId]: {
          ...existing,
          ...patch,
          id: matId,
        },
      };
    });
    bumpAndSync();
  };

  const handleDuplicateMaterial = (matId: string) => {
    const src = materials[matId];
    if (!src) return;
    const newId = makeUniqueMatId(materials, matId);
    mutateMod((d) => {
      d.materials = {
        ...(d.materials ?? {}),
        [newId]: {
          ...JSON.parse(JSON.stringify(src)),
          id: newId,
          name: `${src.name} (${tr('副本')})`,
        },
      };
    });
    setSelectedMatId(newId);
    bumpAndSync();
  };

  const handleDeleteMaterial = (matId: string) => {
    mutateMod((d) => {
      if (!d.materials?.[matId]) return;
      const nextMats = { ...d.materials };
      delete nextMats[matId];
      if (Object.keys(nextMats).length > 0) d.materials = nextMats;
      else delete d.materials;
    });
    const remaining = Object.keys(materials).filter((k) => k !== matId);
    setSelectedMatId(remaining[0] ?? '');
    bumpAndSync();
  };

  const usageCountByMat = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const prof of Object.values(mod.modelProfiles ?? {})) {
      for (const ov of Object.values(prof.materialOverrides ?? {})) {
        if (ov.materialId) counts[ov.materialId] = (counts[ov.materialId] ?? 0) + 1;
      }
    }
    for (const sc of mod.scenes) {
      for (const p of sc.props) {
        for (const ov of Object.values(p.materialOverrides ?? {})) {
          if (ov.materialId) counts[ov.materialId] = (counts[ov.materialId] ?? 0) + 1;
        }
      }
    }
    return counts;
  }, [mod.modelProfiles, mod.scenes]);

  const activeMat = selectedMatId ? materials[selectedMatId] : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!controlledTab && modelUrl && (
        <div className="flex items-center justify-between border-b border-stone-800 bg-stone-950/60 px-3 py-2 text-[11px]">
          <div className="flex rounded-lg border border-stone-700 bg-stone-900 p-0.5">
            <button
              type="button"
              onClick={() => setTab('model')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                tab === 'model'
                  ? 'bg-amber-500/20 text-amber-200'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {tr('模型分材质编辑')}
            </button>
            <button
              type="button"
              onClick={() => setTab('library')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                tab === 'library'
                  ? 'bg-amber-500/20 text-amber-200'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {tr('共享材质库')} ({materialList.length})
            </button>
          </div>
          <span className="text-[10px] text-stone-500">
            {tr('共 {count} 个共享材质，保存工程后自动写入 data/materials.json', {
              count: materialList.length,
            })}
          </span>
        </div>
      )}

      {tab === 'model' && modelUrl ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {onChangeInstanceOverrides && (
            <div className="flex items-center gap-2 border-b border-stone-800 bg-stone-950/60 px-4 py-2 text-[11px]">
              <span className="text-stone-400">{tr('修改作用范围')}:</span>
              <button
                type="button"
                onClick={() => setScope('profile')}
                className={`rounded border px-2 py-0.5 transition ${
                  scope === 'profile'
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-stone-700 bg-stone-900 text-stone-400 hover:text-stone-200'
                }`}
              >
                {tr('模型通用配置（影响所有使用者）')}
              </button>
              <button
                type="button"
                onClick={() => setScope('instance')}
                className={`rounded border px-2 py-0.5 transition ${
                  scope === 'instance'
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-stone-700 bg-stone-900 text-stone-400 hover:text-stone-200'
                }`}
              >
                {tr('仅当前摆件覆盖（不影响其他模型）')}
              </button>
            </div>
          )}

          <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-12">
            {/* Slot List */}
            <div className="space-y-1 overflow-y-auto border-b border-stone-800 bg-stone-950/40 p-2.5 sm:col-span-4 sm:border-r sm:border-b-0">
              <div className="mb-1.5 flex items-center gap-1 px-1 text-[11px] font-semibold text-stone-400">
                <Layers className="h-3.5 w-3.5" />
                {tr('模型材质槽位')}
              </div>
              <button
                type="button"
                onClick={() => setSelectedSlot('*')}
                className={`flex w-full items-center justify-between rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                  selectedSlot === '*'
                    ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                    : 'border-stone-800 bg-stone-900 text-stone-300 hover:border-stone-600'
                }`}
              >
                <span className="truncate font-medium">{tr('全部材质（全局覆盖）')}</span>
                {activeOverridesMap['*'] && (
                  <span className="ml-1 shrink-0 rounded bg-amber-500/25 px-1 text-[9px] text-amber-300">
                    {tr('已改')}
                  </span>
                )}
              </button>
              {inspectedSlots.map((slot) => {
                const slotKey = slot.name || '(default)';
                const hasOv = Boolean(activeOverridesMap[slot.name]);
                return (
                  <button
                    key={slotKey}
                    type="button"
                    onClick={() => setSelectedSlot(slot.name || '*')}
                    className={`flex w-full flex-col rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                      selectedSlot === slot.name
                        ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                        : 'border-stone-800 bg-stone-900 text-stone-300 hover:border-stone-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate font-mono">
                        {slot.name || tr('(默认未命名材质)')}
                      </span>
                      {hasOv && (
                        <span className="shrink-0 rounded bg-emerald-500/25 px-1 text-[9px] text-emerald-300">
                          {tr('已改')}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[9px] text-stone-500">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm border border-white/20"
                        style={{ backgroundColor: slot.colorHex }}
                      />
                      <span>
                        {slot.meshCount} {tr('网格')}
                      </span>
                      {slot.hasMap && <span>{tr('含贴图')}</span>}
                      {slot.alphaTest > 0.01 && <span>α:{slot.alphaTest.toFixed(2)}</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Slot Inspector */}
            <div className="min-h-0 space-y-3 overflow-y-auto p-4 sm:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2">
                <div className="text-xs font-bold text-amber-200">
                  {selectedSlot === '*' ? tr('全部材质（全局覆盖）') : selectedSlot}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSaveSlotAsSharedMaterial}
                    className="flex items-center gap-1 rounded border border-amber-600/50 bg-amber-950/40 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-amber-900/50"
                  >
                    <Sparkles className="h-3 w-3" />
                    {tr('另存为共享材质')}
                  </button>
                  {activeOverridesMap[selectedSlot] && (
                    <button
                      type="button"
                      onClick={() => clearSlotOverride(selectedSlot)}
                      className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] text-stone-300 hover:border-rose-500 hover:text-rose-300"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {tr('清除此槽位覆盖')}
                    </button>
                  )}
                </div>
              </div>

              {/* Shared Material Binding */}
              <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/50 p-2.5">
                <label className="block text-[11px] font-medium text-amber-200">
                  {tr('套用共享自定义材质 (materialId)')}
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={currentSlotOverride.materialId ?? ''}
                    onChange={(e) =>
                      updateSlotOverride(selectedSlot, {
                        materialId: e.target.value || undefined,
                      })
                    }
                    className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100"
                  >
                    <option value="">{tr('（不套用共享材质）')}</option>
                    {materialList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.id})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const newId = handleCreateMaterial('tree_leaf');
                      updateSlotOverride(selectedSlot, { materialId: newId });
                    }}
                    className="shrink-0 rounded border border-emerald-600/60 bg-emerald-950/40 px-2 py-1 text-[10px] font-medium text-emerald-200 hover:bg-emerald-900/50"
                  >
                    + {tr('新建树叶风摆')}
                  </button>
                </div>
                <p className="text-[10px] text-stone-500">
                  {tr('先套用共享材质参数，下方任意修改将作为该槽位的局部覆盖。')}
                </p>
              </div>

              <MaterialFieldsEditor
                value={currentSlotOverride}
                showInheritHint
                onChange={(patch) => updateSlotOverride(selectedSlot, patch)}
              />
            </div>
          </div>
        </div>
      ) : (
        /* Shared Custom Material Library */
        <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-12">
          <div className="flex min-h-0 flex-col border-b border-stone-800 bg-stone-950/40 p-2.5 sm:col-span-4 sm:border-r sm:border-b-0">
            <div className="mb-2 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => handleCreateMaterial('generic')}
                className="flex items-center justify-center gap-1 rounded border border-amber-600/60 bg-amber-950/40 px-2 py-1.5 text-[10px] font-medium text-amber-200 hover:bg-amber-900/50"
              >
                <Plus className="h-3 w-3" />
                {tr('通用材质')}
              </button>
              <button
                type="button"
                onClick={() => handleCreateMaterial('tree_leaf')}
                className="flex items-center justify-center gap-1 rounded border border-emerald-600/60 bg-emerald-950/40 px-2 py-1.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-900/50"
              >
                <Wind className="h-3 w-3" />
                {tr('树叶风摆')}
              </button>
              <button
                type="button"
                onClick={() => handleCreateMaterial('tree_trunk')}
                className="flex items-center justify-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] text-stone-200 hover:border-emerald-500"
              >
                <Plus className="h-3 w-3" />
                {tr('树干轻晃')}
              </button>
              <button
                type="button"
                onClick={() => handleCreateMaterial('translucent')}
                className="flex items-center justify-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[10px] text-stone-200 hover:border-sky-500"
              >
                <Plus className="h-3 w-3" />
                {tr('半透明')}
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
              {materialList.length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-700 p-4 text-center text-[11px] text-stone-500">
                  {tr('暂无共享材质，点击上方按钮新建可复用的自定义材质。')}
                </div>
              ) : (
                materialList.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatId(m.id)}
                    className={`flex w-full items-center justify-between rounded-lg border px-2 py-1.5 text-left text-[11px] transition ${
                      selectedMatId === m.id
                        ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                        : 'border-stone-800 bg-stone-900 text-stone-300 hover:border-stone-600'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{m.name}</div>
                      <div className="truncate font-mono text-[9px] text-stone-500">{m.id}</div>
                    </div>
                    <div className="ml-1 flex shrink-0 items-center gap-1">
                      {m.wind?.enabled && <Wind className="h-3 w-3 text-emerald-400" />}
                      <span className="rounded bg-stone-800 px-1 text-[9px] text-stone-400">
                        {usageCountByMat[m.id] ?? 0}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="min-h-0 overflow-y-auto p-4 sm:col-span-8">
            {activeMat ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                      value={activeMat.name}
                      onChange={(e) => handleUpdateMaterial(activeMat.id, { name: e.target.value })}
                      className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs font-semibold text-amber-100"
                    />
                    <span className="font-mono text-[10px] text-stone-500">{activeMat.id}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {modelUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          updateSlotOverride(selectedSlot, { materialId: activeMat.id });
                          setTab('model');
                        }}
                        className="rounded border border-emerald-600/60 bg-emerald-950/40 px-2 py-1 text-[10px] font-medium text-emerald-200 hover:bg-emerald-900/50"
                      >
                        {tr('套用到当前槽位')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDuplicateMaterial(activeMat.id)}
                      className="rounded border border-stone-700 bg-stone-900 p-1 text-stone-300 hover:border-amber-500"
                      title={tr('复制材质')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMaterial(activeMat.id)}
                      className="rounded border border-rose-900/60 bg-rose-950/40 p-1 text-rose-300 hover:bg-rose-900/60"
                      title={tr('删除材质')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <MaterialFieldsEditor
                  value={activeMat}
                  onChange={(patch) => handleUpdateMaterial(activeMat.id, patch)}
                />
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-stone-500">
                {tr('请从左侧选择或新建一个共享自定义材质')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ModelMaterialEditorModal: React.FC<ModelMaterialEditorModalProps> = ({
  modelUrl,
  modelTitle,
  preset = 'prop',
  instanceOverrides,
  onChangeInstanceOverrides,
  onClose,
}) => {
  useLocale();
  useEscapeKey(onClose, true);
  const { mod } = useEditorStore();

  const [tab, setTab] = useState<MaterialEditorTab>(modelUrl ? 'model' : 'library');
  const [scope, setScope] = useState<EditScope>('profile');
  const [inspectedSlots, setInspectedSlots] = useState<InspectedModelMaterialSlot[]>([]);
  const [previewWind, setPreviewWind] = useState(1.0);
  const [revTick, setRevTick] = useState(() => getMaterialProfileRevision());

  const materials = mod.materials ?? {};
  const materialList = useMemo(() => Object.values(materials), [materials]);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 bg-stone-950/90 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-amber-400" />
            <div>
              <div className="text-sm font-bold text-amber-100">
                {tr('材质与共享贴图编辑器')}
                {modelTitle ? ` — ${modelTitle}` : ''}
              </div>
              {modelUrl && (
                <div className="max-w-xl truncate font-mono text-[10px] text-stone-500">
                  {modelUrl}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {modelUrl && (
              <div className="flex rounded-lg border border-stone-700 bg-stone-900 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTab('model')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    tab === 'model'
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {tr('模型分材质编辑')}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('library')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    tab === 'library'
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {tr('共享材质库')} ({materialList.length})
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-400 hover:border-stone-500 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          <div className="flex min-h-0 flex-col border-b border-stone-800 lg:col-span-7 lg:border-r lg:border-b-0">
            <ModelMaterialEditorContent
              modelUrl={modelUrl}
              inspectedSlots={inspectedSlots}
              instanceOverrides={instanceOverrides}
              onChangeInstanceOverrides={onChangeInstanceOverrides}
              scope={scope}
              onChangeScope={setScope}
              tab={tab}
              onChangeTab={setTab}
              onMaterialMutated={setRevTick}
            />
          </div>

          {/* Right Panel: Live Preview */}
          <div className="flex min-h-0 flex-col justify-between bg-stone-950/70 p-4 lg:col-span-5">
            <div className="space-y-3">
              {modelUrl ? (
                <Model3DInteractivePreview
                  url={modelUrl}
                  preset={preset}
                  height={360}
                  title={modelTitle || tr('实时材质预览')}
                  materialProfileRev={revTick}
                  materialInstanceOverrides={
                    scope === 'instance' ? instanceOverrides : undefined
                  }
                  customMaterialsOverride={materials}
                  onMaterialsInspected={setInspectedSlots}
                  previewWindStrength={previewWind}
                />
              ) : (
                <div className="flex h-[360px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-700 bg-stone-900/60 p-6 text-center text-xs text-stone-400">
                  <Palette className="h-8 w-8 text-amber-400/70" />
                  <div className="font-semibold text-stone-200">
                    {tr('全工程共享材质库 (data/materials.json)')}
                  </div>
                  <p className="max-w-xs text-[11px] text-stone-500">
                    {tr('同一张贴图存放在 assets/textures/ 中只打包一次，可被多个树木、建筑与角色模型共享引用。')}
                  </p>
                </div>
              )}

              {modelUrl && (
                <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-stone-300">
                    <span className="flex items-center gap-1.5">
                      <Wind className="h-3.5 w-3.5 text-emerald-400" />
                      {tr('预览风力强度')}
                    </span>
                    <span className="font-mono text-emerald-300">
                      {previewWind.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.5}
                    step={0.1}
                    value={previewWind}
                    onChange={(e) => setPreviewWind(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-stone-800 pt-3 text-[11px] text-stone-500">
              <span>
                {tr('共 {count} 个共享材质，保存工程后自动写入 data/materials.json', {
                  count: materialList.length,
                })}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-amber-500/60 bg-amber-500/20 px-4 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                {tr('完成')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
