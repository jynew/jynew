import React, { useEffect, useState } from 'react';
import { Check, Copy, Flame, Layers, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  eulerDegToQuat,
  quatToEulerDeg,
} from '../../core/presets/classicWuxia/jyx2WeaponTypes';
import {
  createBlankCustomVfxPrefab,
  createDefaultParticleEmitter,
  createGroundCrackTemplate,
  createHeatWaveDistortionTemplate,
} from '../../core/vfx/customVfxTemplates';
import type {
  Jyx2VfxCatalog,
  Jyx2VfxMaterialData,
  Jyx2VfxPrefabDef,
  Jyx2VfxShaderKind,
} from '../../core/vfx/jyx2VfxTypes';
import { loadJyx2VfxCatalog } from '../../engine/battle/Jyx2VfxPlayer';
import { useEditorStore } from '../../store/editorStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { useLocale } from '../common/useI18n';
import { t as tr } from '../../core/i18n';
import { ImageAssetField, VfxPrefabPreviewCanvas } from './AssetPreviewWidgets';
import { ModelSelectorField } from './ModelAssetLibrary';

const SHADER_KINDS: Array<{ value: Jyx2VfxShaderKind; label: string }> = [
  { value: 'add', label: '叠加发光 (Add)' },
  { value: 'add_alpha8', label: '遮罩叠加 (Alpha8)' },
  { value: 'alpha_blend', label: '透明混合 (AlphaBlend)' },
  { value: 'sword_slash', label: '刀光拖尾 (Slash)' },
  { value: 'dissolve', label: '溶解消散 (Dissolve)' },
  { value: 'distortion', label: '空气扭曲 (Distortion)' },
];

const RENDER_MODES = [
  { value: 0, label: '公告牌 (Billboard)' },
  { value: 1, label: '速度拉伸 (Stretched)' },
  { value: 2, label: '水平贴地 (Ground Decal)' },
  { value: 3, label: '垂直公告牌 (Vertical)' },
  { value: 4, label: '3D 网格 (Mesh)' },
];

const SHAPE_TYPES = [
  { value: 0, label: '球体 (Sphere)' },
  { value: 2, label: '半球 (Hemisphere)' },
  { value: 4, label: '圆锥 (Cone)' },
  { value: 5, label: '立方体 (Box)' },
  { value: 10, label: '圆环 (Circle)' },
  { value: 12, label: '边线 (Edge)' },
];

function rgbaToHex(c: [number, number, number, number]): string {
  const ch = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${ch(c[0])}${ch(c[1])}${ch(c[2])}`;
}

function hexToRgba(hex: string, alpha: number): [number, number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 1, 1, alpha];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
    alpha,
  ];
}

function makeUniqueVfxId(base: string, existing: Jyx2VfxPrefabDef[]): string {
  const used = new Set(existing.map((p) => p.id));
  const clean = base.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'custom_vfx';
  let id = clean;
  let i = 2;
  while (used.has(id)) id = `${clean}_${i++}`;
  return id;
}

export interface CustomVfxEditorModalProps {
  open: boolean;
  initialPrefabId?: string;
  onClose: () => void;
  onPickPrefab?: (prefabId: string) => void;
}

export const CustomVfxEditorModal: React.FC<CustomVfxEditorModalProps> = ({
  open,
  initialPrefabId,
  onClose,
  onPickPrefab,
}) => {
  useLocale();
  const { mod, mutateMod } = useEditorStore();
  const [builtinCatalog, setBuiltinCatalog] = useState<Jyx2VfxCatalog | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [selectedEmitterIdx, setSelectedEmitterIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<'emitters' | 'flipbooks' | 'meshes'>('emitters');
  const [cloneSourceId, setCloneSourceId] = useState('');

  useEscapeKey(() => {
    if (open) onClose();
  });

  useEffect(() => {
    if (!open) return;
    void loadJyx2VfxCatalog().then((cat) => setBuiltinCatalog(cat));
    if (initialPrefabId) setSelectedId(initialPrefabId);
  }, [open, initialPrefabId]);

  const list = mod.customVfx ?? [];
  const selected = list.find((p) => p.id === selectedId) ?? list[0] ?? null;
  const activeEmitter = selected?.emitters[selectedEmitterIdx] ?? selected?.emitters[0] ?? null;
  const activeEmitterIdx = activeEmitter ? selected!.emitters.indexOf(activeEmitter) : -1;

  if (!open) return null;

  const addPrefab = (prefab: Jyx2VfxPrefabDef) => {
    mutateMod((d) => {
      d.customVfx = [...(d.customVfx ?? []), prefab];
    });
    setSelectedId(prefab.id);
    setSelectedEmitterIdx(0);
    setActiveTab('emitters');
  };

  const updateSelected = (updater: (p: Jyx2VfxPrefabDef) => void) => {
    if (!selected) return;
    mutateMod((d) => {
      const item = d.customVfx?.find((p) => p.id === selected.id);
      if (item) updater(item);
    });
  };

  const renderMaterialFields = (
    mat: Jyx2VfxMaterialData,
    onPatch: (patch: Partial<Jyx2VfxMaterialData>) => void
  ) => (
    <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/70 p-2 text-[10px]">
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-0.5 text-stone-400">
          <span>{tr('着色模式')}</span>
          <select
            value={mat.shaderKind}
            onChange={(e) => onPatch({ shaderKind: e.target.value as Jyx2VfxShaderKind })}
            className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-stone-100"
          >
            {SHADER_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {tr(k.label)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-1">
          <label className="space-y-0.5 text-stone-400">
            <span>{tr('主色')}</span>
            <input
              type="color"
              value={rgbaToHex(mat.tintColor)}
              onChange={(e) => onPatch({ tintColor: hexToRgba(e.target.value, mat.tintColor[3]) })}
              className="h-6 w-full rounded border border-stone-700 bg-stone-900"
            />
          </label>
          <label className="space-y-0.5 text-stone-400">
            <span>{tr('亮度')}</span>
            <input
              type="number"
              step={0.1}
              min={0.5}
              max={4.5}
              value={mat.emission}
              onChange={(e) => onPatch({ emission: Math.max(0.5, Math.min(4.5, Number(e.target.value) || 1)) })}
              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-1 font-mono text-stone-100"
            />
          </label>
          <label className="space-y-0.5 text-stone-400">
            <span>{tr('不透明')}</span>
            <input
              type="number"
              step={0.05}
              min={0}
              max={1}
              value={mat.opacity ?? 1}
              onChange={(e) => onPatch({ opacity: Math.max(0, Math.min(1, Number(e.target.value) || 0)) })}
              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-1 font-mono text-stone-100"
            />
          </label>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <ImageAssetField
          label={tr('主贴图 (mainTex)')}
          value={mat.mainTexUrl ?? ''}
          category="vfx"
          onChange={(url) => onPatch({ mainTexUrl: url || undefined })}
        />
        <ImageAssetField
          label={tr('扰动/噪点贴图 (noiseTex)')}
          value={mat.noiseTexUrl ?? ''}
          category="vfx"
          onChange={(url) => onPatch({ noiseTexUrl: url || undefined })}
        />
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-stone-100">{tr('自定义粒子特效编辑器')}</h3>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {list.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12">
          {/* Left: Prefab List & Creation */}
          <div className="space-y-2.5 lg:col-span-3">
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => addPrefab(createBlankCustomVfxPrefab(makeUniqueVfxId('vfx_custom', list)))}
                className="flex items-center justify-center gap-1 rounded-lg border border-emerald-600/60 bg-emerald-500/15 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <Plus className="h-3.5 w-3.5" /> {tr('新建空白粒子特效')}
              </button>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    addPrefab(createHeatWaveDistortionTemplate(makeUniqueVfxId('vfx_heatwave', list)))
                  }
                  className="flex items-center justify-center gap-1 rounded-lg border border-amber-600/60 bg-amber-500/15 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <Flame className="h-3 w-3" /> {tr('热浪扭曲模板')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    addPrefab(createGroundCrackTemplate(makeUniqueVfxId('vfx_crack', list)))
                  }
                  className="flex items-center justify-center gap-1 rounded-lg border border-sky-600/60 bg-sky-500/15 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                >
                  <Layers className="h-3 w-3" /> {tr('地面裂痕模板')}
                </button>
              </div>
              {builtinCatalog && (
                <div className="flex items-center gap-1 pt-1">
                  <select
                    value={cloneSourceId}
                    onChange={(e) => setCloneSourceId(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-1.5 py-1 text-[10px] text-stone-200"
                  >
                    <option value="">{tr('复制内置 98 特效…')}</option>
                    {builtinCatalog.prefabs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!cloneSourceId}
                    onClick={() => {
                      const src = builtinCatalog.prefabs.find((p) => p.id === cloneSourceId);
                      if (!src) return;
                      const id = makeUniqueVfxId(`${src.id}_copy`, list);
                      const cloned = JSON.parse(JSON.stringify(src)) as Jyx2VfxPrefabDef;
                      cloned.id = id;
                      cloned.guid = id;
                      cloned.name = `${src.name} (${tr('自定义')})`;
                      cloned.group = '自定义';
                      addPrefab(cloned);
                      setCloneSourceId('');
                    }}
                    className="shrink-0 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[10px] text-stone-200 hover:border-amber-500 disabled:opacity-40"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            <div className="max-h-[460px] space-y-1.5 overflow-y-auto pr-0.5">
              {list.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-700 p-4 text-center text-[10px] text-stone-500">
                  {tr('尚无自定义粒子特效，点击上方按钮新建或复制内置特效。')}
                </div>
              ) : (
                list.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedId(p.id);
                      setSelectedEmitterIdx(0);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] ${
                      selected?.id === p.id
                        ? 'border-emerald-500/70 bg-emerald-950/30 text-emerald-100'
                        : 'border-stone-800 bg-stone-950/60 text-stone-300 hover:border-stone-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{p.name}</div>
                      <div className="truncate font-mono text-[9px] text-stone-500">
                        {p.emitters.length}E · {p.flipbooks?.length ?? 0}F · {p.meshes?.length ?? 0}M
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        mutateMod((d) => {
                          if (!d.customVfx) return;
                          const next = d.customVfx.filter((x) => x.id !== p.id);
                          if (next.length > 0) d.customVfx = next;
                          else delete d.customVfx;
                        });
                      }}
                      className="rounded p-1 text-rose-400 hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Center: Properties */}
          <div className="space-y-2.5 lg:col-span-5">
            {!selected ? (
              <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-stone-700 text-xs text-stone-500">
                {tr('请选择或新建一个自定义粒子特效')}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-12 gap-2 rounded-xl border border-stone-800 bg-stone-950/70 p-2.5 text-[10px]">
                  <label className="col-span-6 space-y-0.5 text-stone-400">
                    <span>{tr('特效名称')}</span>
                    <input
                      value={selected.name}
                      onChange={(e) => updateSelected((p) => { p.name = e.target.value; })}
                      className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] font-semibold text-stone-100"
                    />
                  </label>
                  <label className="col-span-3 space-y-0.5 text-stone-400">
                    <span>{tr('时长(s)')}</span>
                    <input
                      type="number"
                      step={0.2}
                      min={0.5}
                      max={15}
                      value={selected.duration}
                      onChange={(e) =>
                        updateSelected((p) => {
                          p.duration = Math.max(0.5, Math.min(15, Number(e.target.value) || 2));
                        })
                      }
                      className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 font-mono text-stone-100"
                    />
                  </label>
                  <label className="col-span-3 flex cursor-pointer items-center gap-1 self-end pb-1.5 text-stone-300">
                    <input
                      type="checkbox"
                      checked={selected.rotateBlock}
                      onChange={(e) => updateSelected((p) => { p.rotateBlock = e.target.checked; })}
                      className="accent-emerald-400"
                    />
                    {tr('朝向目标')}
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-lg bg-stone-950 p-1 text-[11px]">
                  {(['emitters', 'flipbooks', 'meshes'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`rounded py-1 font-semibold ${
                        activeTab === tab
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {tab === 'emitters'
                        ? `${tr('粒子发射器')} (${selected.emitters.length})`
                        : tab === 'flipbooks'
                          ? `${tr('序列帧光效')} (${selected.flipbooks?.length ?? 0})`
                          : `${tr('3D 网格模型')} (${selected.meshes?.length ?? 0})`}
                    </button>
                  ))}
                </div>

                {activeTab === 'emitters' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {selected.emitters.map((em, idx) => (
                        <button
                          key={`em-${idx}`}
                          type="button"
                          onClick={() => setSelectedEmitterIdx(idx)}
                          className={`rounded border px-2 py-0.5 text-[10px] ${
                            idx === activeEmitterIdx
                              ? 'border-emerald-400 bg-emerald-500/20 font-semibold text-emerald-100'
                              : 'border-stone-700 bg-stone-950 text-stone-400'
                          }`}
                        >
                          {em.name || `Emitter_${idx + 1}`}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          updateSelected((p) => {
                            p.emitters.push(
                              createDefaultParticleEmitter(`Emitter_${p.emitters.length + 1}`)
                            );
                          });
                          setSelectedEmitterIdx(selected.emitters.length);
                        }}
                        className="rounded border border-emerald-700/60 bg-emerald-950/40 px-2 py-0.5 text-[10px] text-emerald-200"
                      >
                        + {tr('添加发射器')}
                      </button>
                    </div>

                    {activeEmitter && (
                      <div className="max-h-[340px] space-y-2 overflow-y-auto rounded-xl border border-stone-800 bg-stone-950/50 p-2.5 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <input
                            value={activeEmitter.name}
                            onChange={(e) =>
                              updateSelected((p) => {
                                p.emitters[activeEmitterIdx].name = e.target.value;
                              })
                            }
                            className="flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 font-semibold text-stone-100"
                          />
                          {selected.emitters.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                updateSelected((p) => {
                                  p.emitters.splice(activeEmitterIdx, 1);
                                });
                                setSelectedEmitterIdx(0);
                              }}
                              className="rounded border border-rose-900/60 bg-rose-950/40 px-2 py-1 text-rose-300"
                            >
                              {tr('删除')}
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('渲染模式')}</span>
                            <select
                              value={activeEmitter.renderMode}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  p.emitters[activeEmitterIdx].renderMode = Number(e.target.value);
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-1 text-stone-100"
                            >
                              {RENDER_MODES.map((m) => (
                                <option key={m.value} value={m.value}>{tr(m.label)}</option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('发射形状')}</span>
                            <select
                              value={activeEmitter.shape?.type ?? 0}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  const target = p.emitters[activeEmitterIdx];
                                  target.shape = {
                                    ...(target.shape ?? {
                                      type: 0,
                                      radius: 0.4,
                                      radiusThickness: 1,
                                      angle: 25,
                                      arc: 360,
                                      length: 1,
                                      scale: [1, 1, 1],
                                      pos: [0, 0, 0],
                                      rot: [0, 0, 0],
                                      randomDir: 0.2,
                                    }),
                                    type: Number(e.target.value),
                                  };
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-1 text-stone-100"
                            >
                              {SHAPE_TYPES.map((s) => (
                                <option key={s.value} value={s.value}>{tr(s.label)}</option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('最大粒子数')}</span>
                            <input
                              type="number"
                              min={1}
                              max={300}
                              value={activeEmitter.maxParticles}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  p.emitters[activeEmitterIdx].maxParticles = Math.max(
                                    1,
                                    Math.min(300, Math.trunc(Number(e.target.value) || 20))
                                  );
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-1 font-mono text-stone-100"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('速率(/s)')}</span>
                            <input
                              type="number"
                              min={0}
                              value={activeEmitter.rateOverTime}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  p.emitters[activeEmitterIdx].rateOverTime = Math.max(0, Number(e.target.value) || 0);
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('爆发数')}</span>
                            <input
                              type="number"
                              min={0}
                              value={activeEmitter.bursts[0]?.maxCount ?? 0}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  const cnt = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                                  p.emitters[activeEmitterIdx].bursts =
                                    cnt > 0
                                      ? [{ time: 0, minCount: cnt, maxCount: cnt, cycles: 1, interval: 0.1 }]
                                      : [];
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('寿命(s)')}</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0.1}
                              value={activeEmitter.startLifetime[1]}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  const v = Math.max(0.1, Number(e.target.value) || 0.5);
                                  p.emitters[activeEmitterIdx].startLifetime = [v * 0.7, v];
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('初速度')}</span>
                            <input
                              type="number"
                              step={0.2}
                              value={activeEmitter.startSpeed[1]}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  const v = Math.max(0, Number(e.target.value) || 0);
                                  p.emitters[activeEmitterIdx].startSpeed = [v * 0.6, v];
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('大小')}</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0.05}
                              value={activeEmitter.startSize[1]}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  const v = Math.max(0.05, Number(e.target.value) || 0.3);
                                  p.emitters[activeEmitterIdx].startSize = [v * 0.7, v];
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('重力')}</span>
                            <input
                              type="number"
                              step={0.1}
                              value={activeEmitter.gravity}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  p.emitters[activeEmitterIdx].gravity = Number(e.target.value) || 0;
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('高度Y')}</span>
                            <input
                              type="number"
                              step={0.1}
                              value={activeEmitter.localPos[1]}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  p.emitters[activeEmitterIdx].localPos[1] = Number(e.target.value) || 0;
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('半径')}</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              value={activeEmitter.shape?.radius ?? 0.35}
                              onChange={(e) =>
                                updateSelected((p) => {
                                  const target = p.emitters[activeEmitterIdx];
                                  if (target.shape) target.shape.radius = Math.max(0, Number(e.target.value) || 0);
                                })
                              }
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                        </div>

                        {activeEmitter.renderMode === 4 && (
                          <ModelSelectorField
                            label={tr('粒子 3D 网格模型')}
                            value={activeEmitter.meshUrl ?? ''}
                            category="vfx"
                            onChange={(url) =>
                              updateSelected((p) => {
                                p.emitters[activeEmitterIdx].meshUrl = url || undefined;
                              })
                            }
                          />
                        )}

                        {renderMaterialFields(activeEmitter.material, (patch) =>
                          updateSelected((p) => {
                            p.emitters[activeEmitterIdx].material = {
                              ...p.emitters[activeEmitterIdx].material,
                              ...patch,
                            };
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'flipbooks' && (
                  <div className="space-y-2 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        updateSelected((p) => {
                          p.flipbooks = [
                            ...(p.flipbooks ?? []),
                            {
                              name: `Flipbook_${(p.flipbooks?.length ?? 0) + 1}`,
                              tilesX: 4,
                              tilesY: 4,
                              frameCount: 16,
                              fps: 24,
                              size: [2.2, 2.2, 1],
                              material: {
                                shaderKind: 'add',
                                tintColor: [1, 1, 1, 1],
                                emission: 1.5,
                                opacity: 1,
                              },
                            },
                          ];
                        })
                      }
                      className="rounded border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1 text-emerald-200"
                    >
                      + {tr('添加序列帧光效')}
                    </button>
                    {(selected.flipbooks ?? []).map((fb, idx) => (
                      <div key={`fb-${idx}`} className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/60 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <input
                            value={fb.name}
                            onChange={(e) => updateSelected((p) => { p.flipbooks![idx].name = e.target.value; })}
                            className="flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-stone-100"
                          />
                          <button
                            type="button"
                            onClick={() => updateSelected((p) => { p.flipbooks!.splice(idx, 1); })}
                            className="text-rose-400"
                          >
                            {tr('删除')}
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          <label className="text-stone-400">
                            <span>X</span>
                            <input type="number" min={1} value={fb.tilesX} onChange={(e) => updateSelected((p) => { p.flipbooks![idx].tilesX = Math.max(1, Number(e.target.value) || 1); })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                          </label>
                          <label className="text-stone-400">
                            <span>Y</span>
                            <input type="number" min={1} value={fb.tilesY} onChange={(e) => updateSelected((p) => { p.flipbooks![idx].tilesY = Math.max(1, Number(e.target.value) || 1); })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                          </label>
                          <label className="text-stone-400">
                            <span>FPS</span>
                            <input type="number" min={1} value={fb.fps} onChange={(e) => updateSelected((p) => { p.flipbooks![idx].fps = Math.max(1, Number(e.target.value) || 24); })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                          </label>
                          <label className="text-stone-400">
                            <span>{tr('大小')}</span>
                            <input type="number" step={0.2} value={fb.size[0]} onChange={(e) => updateSelected((p) => { const v = Number(e.target.value) || 1; p.flipbooks![idx].size = [v, v, 1]; })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                          </label>
                        </div>
                        {renderMaterialFields(fb.material, (patch) =>
                          updateSelected((p) => { p.flipbooks![idx].material = { ...p.flipbooks![idx].material, ...patch }; })
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {activeTab === 'meshes' && (
                  <div className="space-y-2 text-[10px]">
                    <button
                      type="button"
                      onClick={() =>
                        updateSelected((p) => {
                          p.meshes = [
                            ...(p.meshes ?? []),
                            {
                              name: `Mesh_${(p.meshes?.length ?? 0) + 1}`,
                              meshUrl: 'builtin:cylinder',
                              localPos: [0, 0.5, 0],
                              localRot: [0, 0, 0, 1],
                              localScale: [1, 1, 1],
                              material: {
                                shaderKind: 'sword_slash',
                                tintColor: [0.5, 0.85, 1, 0.9],
                                emission: 1.8,
                                opacity: 0.9,
                              },
                            },
                          ];
                        })
                      }
                      className="rounded border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1 text-emerald-200"
                    >
                      + {tr('添加 3D 特效模型')}
                    </button>
                    {(selected.meshes ?? []).map((mo, idx) => {
                      const euler = quatToEulerDeg(mo.localRot);
                      return (
                        <div key={`mo-${idx}`} className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/60 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <input
                              value={mo.name}
                              onChange={(e) => updateSelected((p) => { p.meshes![idx].name = e.target.value; })}
                              className="flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-stone-100"
                            />
                            <button
                              type="button"
                              onClick={() => updateSelected((p) => { p.meshes!.splice(idx, 1); })}
                              className="text-rose-400"
                            >
                              {tr('删除')}
                            </button>
                          </div>
                          <ModelSelectorField
                            label={tr('特效模型路径')}
                            value={mo.meshUrl}
                            category="prop"
                            onChange={(url) => updateSelected((p) => { p.meshes![idx].meshUrl = url || 'builtin:sphere'; })}
                          />
                          <div className="grid grid-cols-3 gap-1.5">
                            <label className="text-stone-400">
                              <span>{tr('旋转X°')}</span>
                              <input type="number" step={5} value={euler[0]} onChange={(e) => updateSelected((p) => { p.meshes![idx].localRot = eulerDegToQuat(Number(e.target.value) || 0, euler[1], euler[2]); })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                            </label>
                            <label className="text-stone-400">
                              <span>{tr('旋转Y°')}</span>
                              <input type="number" step={5} value={euler[1]} onChange={(e) => updateSelected((p) => { p.meshes![idx].localRot = eulerDegToQuat(euler[0], Number(e.target.value) || 0, euler[2]); })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                            </label>
                            <label className="text-stone-400">
                              <span>{tr('缩放')}</span>
                              <input type="number" step={0.1} value={mo.localScale[0]} onChange={(e) => updateSelected((p) => { const v = Math.max(0.05, Number(e.target.value) || 1); p.meshes![idx].localScale = [v, v, v]; })} className="w-full rounded border border-stone-700 bg-stone-900 px-1 py-0.5 font-mono text-stone-100" />
                            </label>
                          </div>
                          {renderMaterialFields(mo.material, (patch) =>
                            updateSelected((p) => { p.meshes![idx].material = { ...p.meshes![idx].material, ...patch }; })
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right: Live 3D Preview */}
          <div className="space-y-2 lg:col-span-4">
            {selected ? (
              <>
                <VfxPrefabPreviewCanvas
                  prefabId={selected.id}
                  prefabDef={selected}
                  height={330}
                />
                {onPickPrefab && (
                  <button
                    type="button"
                    onClick={() => {
                      onPickPrefab(selected.id);
                      onClose();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-stone-950 hover:bg-emerald-400"
                  >
                    <Check className="h-4 w-4" /> {tr('选用此特效')}
                  </button>
                )}
              </>
            ) : (
              <div className="flex h-[330px] items-center justify-center rounded-xl border border-stone-800 bg-stone-950 text-xs text-stone-500">
                {tr('暂无预览')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
