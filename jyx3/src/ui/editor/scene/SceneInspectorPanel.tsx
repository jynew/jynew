import React, { useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  BoxSelect,
  Compass,
  Copy,
  Crosshair,
  Globe,
  Grid3X3,
  Layers,
  Lock,
  MapPin,
  Mountain,
  Music,
  Package,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
  Unlink,
  Unlock,
  User,
  X,
  Zap,
} from 'lucide-react';
import { getFallbackPortraitUrl, getPortraitUrl } from '../../../assets/jyx2Assets';
import type { ModPackage, SceneDef, SceneNodeOverride, SceneTheme } from '../../../core/schema/modSchema';
import type { SelectedEditorTarget } from '../../../engine/core/types';
import { editorTargetKey } from '../../../store/editorStore';
import { AudioAssetField } from '../AssetPreviewWidgets';
import { ModelSelectorField } from '../ModelAssetLibrary';
import {
  ComponentSection,
  degToRad,
  EventSelect,
  Field,
  radToDeg,
  Vec3Fields,
} from './EditorFieldWidgets';
import type { AtmosphereState } from './SceneTerrainPanel';

const THEMES: SceneTheme[] = [
  'village',
  'bamboo',
  'manor',
  'world',
  'altar',
  'snow',
  'night_inn',
];

interface SceneInspectorPanelProps {
  mod: ModPackage;
  scene: SceneDef;
  luaScriptKeys: string[];
  selectedTarget: SelectedEditorTarget | null;
  selectedTargets: SelectedEditorTarget[];
  locked: boolean;
  atmo: AtmosphereState;
  sceneNodeLiveTransform: {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
  } | null;

  onToggleLock: () => void;
  onSelectTarget: (target: SelectedEditorTarget | null) => void;
  onToggleSelectedTarget: (target: SelectedEditorTarget) => void;
  onClearSelection: () => void;
  onMutateMod: (updater: (draft: ModPackage) => void) => void;
  onFocusSelection: () => void;
  onSnapToGround: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onNudgeSelected: (delta: { x: number; y: number; z: number }) => void;
  onNormalizeSelectedPropScale: () => void;
  onCreateQuickLuaScriptForNpc: (npcId: string) => void;
  onDetachBakedEntity: (kind: 'npc' | 'chest', id: string) => void;
  onUpdateSceneNodeOverride: (nodePath: string, patch: Partial<SceneNodeOverride>) => void;
  onResetSceneNodeOverride: (nodePath: string) => void;
  onChangeSceneTheme: (theme: SceneTheme) => void;
  onChangeAtmo: (next: AtmosphereState) => void;
  onOpenTerrainPanel: () => void;
  onOpenBattlefieldEditor: () => void;
}

export const SceneInspectorPanel: React.FC<SceneInspectorPanelProps> = ({
  mod,
  scene,
  luaScriptKeys,
  selectedTarget,
  selectedTargets,
  locked,
  atmo,
  sceneNodeLiveTransform,
  onToggleLock,
  onSelectTarget,
  onToggleSelectedTarget,
  onClearSelection,
  onMutateMod,
  onFocusSelection,
  onSnapToGround,
  onDuplicateSelected,
  onDeleteSelected,
  onNudgeSelected,
  onNormalizeSelectedPropScale,
  onCreateQuickLuaScriptForNpc,
  onDetachBakedEntity,
  onUpdateSceneNodeOverride,
  onResetSceneNodeOverride,
  onChangeSceneTheme,
  onChangeAtmo,
  onOpenTerrainPanel,
  onOpenBattlefieldEditor,
}) => {
  const [uniformPropScale, setUniformPropScale] = useState(false);
  const [customNudge, setCustomNudge] = useState({ x: 0, y: 0, z: 0 });

  const isMultiSelected = selectedTargets.length > 1;

  const selectedProp =
    selectedTarget?.kind === 'prop'
      ? scene.props.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedNpc =
    selectedTarget?.kind === 'npc'
      ? scene.npcs.find((n) => n.id === selectedTarget.id)
      : undefined;
  const selectedChest =
    selectedTarget?.kind === 'chest'
      ? scene.chests.find((c) => c.id === selectedTarget.id)
      : undefined;
  const selectedPortal =
    selectedTarget?.kind === 'portal'
      ? scene.portals.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedTrigger =
    selectedTarget?.kind === 'trigger'
      ? scene.triggers.find((t) => t.id === selectedTarget.id)
      : undefined;
  const isSpawnSelected = selectedTarget?.kind === 'spawn';
  const selectedSceneNodePath =
    selectedTarget?.kind === 'sceneNode' ? selectedTarget.id : undefined;
  const selectedSceneNodeOverride = selectedSceneNodePath
    ? scene.sceneNodeOverrides?.[selectedSceneNodePath]
    : undefined;

  const selectedNpcCharacter = selectedNpc
    ? mod.characters.find((c) => c.id === selectedNpc.characterId)
    : undefined;

  const describeTarget = (t: SelectedEditorTarget): { tag: string; label: string } => {
    if (t.kind === 'prop') {
      const p = scene.props.find((x) => x.id === t.id);
      return { tag: '摆件', label: p?.name ?? t.id };
    }
    if (t.kind === 'npc') {
      const n = scene.npcs.find((x) => x.id === t.id);
      const ch = n ? mod.characters.find((c) => c.id === n.characterId) : undefined;
      return { tag: 'NPC', label: n?.displayName || ch?.name || t.id };
    }
    if (t.kind === 'chest') {
      const c = scene.chests.find((x) => x.id === t.id);
      return { tag: '宝箱', label: c?.name ?? t.id };
    }
    if (t.kind === 'portal') {
      const p = scene.portals.find((x) => x.id === t.id);
      return { tag: '传送', label: p?.label ?? t.id };
    }
    if (t.kind === 'trigger') {
      const tr = scene.triggers.find((x) => x.id === t.id);
      return { tag: '触发', label: tr?.name ?? t.id };
    }
    if (t.kind === 'spawn') {
      return { tag: '出生点', label: '玩家出生点' };
    }
    const seg = t.id.split('/').pop() || t.id;
    return { tag: '实景', label: seg };
  };

  const terrainHeightCount = Object.keys(scene.terrainEdits?.heightDeltas ?? {}).length;
  const terrainSplatCount = Object.keys(scene.terrainEdits?.splatWeights ?? {}).length;
  const walkableCellsCount = Object.keys(scene.walkableArea?.cells ?? {}).length;

  return (
    <div
      data-testid="scene-inspector-panel"
      className="flex h-full w-full min-h-0 flex-col bg-stone-900/95 text-xs text-stone-200"
    >
      {/* Unity Inspector Header Strip with Lock Button */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-800 bg-stone-950/75 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5 font-bold">
          {isMultiSelected ? (
            <>
              <BoxSelect className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="truncate text-sky-200">已多选 {selectedTargets.length} 个对象</span>
            </>
          ) : selectedTarget ? (
            <>
              <Box className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate text-amber-200">
                {describeTarget(selectedTarget).label}
              </span>
              <span className="shrink-0 rounded bg-stone-800 px-1.5 py-0.2 text-[10px] font-normal text-stone-400">
                {describeTarget(selectedTarget).tag}
              </span>
            </>
          ) : (
            <>
              <Globe className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate text-amber-200">场景设置 · {scene.name}</span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleLock}
            title={locked ? '已锁定检视器（点击解锁以跟随选中项）' : '锁定检视器（Unity Inspector Lock）'}
            className={`rounded border p-1 transition ${
              locked
                ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:border-stone-500 hover:text-stone-200'
            }`}
          >
            {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
          </button>
          {selectedTarget && !isMultiSelected && (
            <>
              {selectedTarget.kind !== 'sceneNode' && (
                <button
                  type="button"
                  onClick={onSnapToGround}
                  title="贴合地面"
                  className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                >
                  <ArrowDownToLine className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={onFocusSelection}
                title="聚焦 (F)"
                className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
              >
                <Crosshair className="h-3 w-3" />
              </button>
              {selectedTarget.kind !== 'spawn' && (
                <>
                  <button
                    type="button"
                    onClick={onDuplicateSelected}
                    title="复制 (Ctrl+D)"
                    className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    title={selectedTarget.kind === 'sceneNode' ? '隐藏该实景物体' : '删除实体 (Del)'}
                    className="rounded border border-rose-800/70 bg-rose-950/60 p-1 text-rose-300 hover:bg-rose-900"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Scrollable Component List */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {isMultiSelected ? (
          <>
            <div className="flex items-center justify-between rounded-lg border border-sky-700/40 bg-sky-950/30 px-2.5 py-2 text-[11px] text-sky-200">
              <span>可在 3D 视口拖拽群体坐标轴同步移动 / 旋转 / 缩放</span>
              <button
                type="button"
                onClick={onClearSelection}
                className="shrink-0 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[10px] text-stone-300 hover:border-amber-500"
              >
                清空
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onSnapToGround}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" /> 批量贴地
              </button>
              <button
                type="button"
                onClick={onFocusSelection}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <Crosshair className="h-3.5 w-3.5" /> 聚焦群体 (F)
              </button>
              {selectedTargets.some((t) => t.kind !== 'spawn') && (
                <>
                  <button
                    type="button"
                    onClick={onDuplicateSelected}
                    className="flex items-center justify-center gap-1 rounded-lg border border-amber-600/50 bg-amber-950/40 py-1.5 text-amber-200 hover:bg-amber-900/50"
                  >
                    <Copy className="h-3.5 w-3.5" /> 批量复制
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    className="flex items-center justify-center gap-1 rounded-lg bg-rose-950/70 py-1.5 text-rose-200 hover:bg-rose-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 删除 / 隐藏
                  </button>
                </>
              )}
            </div>

            <ComponentSection title="群体世界坐标位移 (Batch Transform)" accent="amber">
              <div className="grid grid-cols-3 gap-1 text-[11px]">
                {(
                  [
                    ['X -1', { x: -1, y: 0, z: 0 }],
                    ['Y +0.5', { x: 0, y: 0.5, z: 0 }],
                    ['Z -1', { x: 0, y: 0, z: -1 }],
                    ['X +1', { x: 1, y: 0, z: 0 }],
                    ['Y -0.5', { x: 0, y: -0.5, z: 0 }],
                    ['Z +1', { x: 0, y: 0, z: 1 }],
                  ] as const
                ).map(([lbl, delta]) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => onNudgeSelected(delta)}
                    className="rounded border border-stone-700 bg-stone-900 py-1 font-mono text-stone-200 hover:border-amber-500"
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <Vec3Fields
                label="自定义位移 ΔX / ΔY / ΔZ"
                val={customNudge}
                step={0.5}
                onChange={setCustomNudge}
              />
              <button
                type="button"
                onClick={() => onNudgeSelected(customNudge)}
                className="w-full rounded-lg border border-amber-500/50 bg-amber-500/20 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                应用位移 ({customNudge.x}, {customNudge.y}, {customNudge.z})
              </button>
            </ComponentSection>

            <ComponentSection title={`选中对象清单 (${selectedTargets.length})`}>
              <div className="max-h-60 space-y-1 overflow-y-auto">
                {selectedTargets.map((t) => {
                  const key = editorTargetKey(t);
                  const info = describeTarget(t);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-stone-800/80"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectTarget(t)}
                        className="min-w-0 flex-1 truncate text-left text-[11px] text-stone-200"
                        title={t.id}
                      >
                        <span className="mr-1 rounded bg-stone-800 px-1 py-0.5 text-[10px] text-sky-300">
                          {info.tag}
                        </span>
                        {info.label}
                      </button>
                      <button
                        type="button"
                        title="移出多选"
                        onClick={() => onToggleSelectedTarget(t)}
                        className="rounded p-0.5 text-stone-500 hover:bg-stone-700 hover:text-stone-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </ComponentSection>
          </>
        ) : selectedTarget ? (
          <>
            {/* === PROP === */}
            {selectedProp && (
              <>
                <ComponentSection
                  title="Transform"
                  icon={<Box className="h-3.5 w-3.5 text-amber-400" />}
                  rightSlot={
                    <button
                      type="button"
                      onClick={() =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) {
                            p.rotation = { x: 0, y: 0, z: 0 };
                            p.scale = { x: 1, y: 1, z: 1 };
                          }
                        })
                      }
                      className="rounded border border-stone-700 bg-stone-950 p-0.5 text-stone-400 hover:text-amber-200"
                      title="重置旋转与缩放"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  }
                >
                  <Vec3Fields
                    label="Position"
                    val={selectedProp.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.position = v;
                      })
                    }
                  />
                  <Vec3Fields
                    label="Rotation (度)"
                    val={{
                      x: radToDeg(selectedProp.rotation.x),
                      y: radToDeg(selectedProp.rotation.y),
                      z: radToDeg(selectedProp.rotation.z),
                    }}
                    step={5}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) {
                          p.rotation = {
                            x: degToRad(v.x),
                            y: degToRad(v.y),
                            z: degToRad(v.z),
                          };
                        }
                      })
                    }
                  />
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-stone-400">Scale</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setUniformPropScale((v) => !v)}
                          className={`flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] ${
                            uniformPropScale
                              ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                              : 'border-stone-700 bg-stone-950 text-stone-400'
                          }`}
                          title="锁定等比缩放"
                        >
                          {uniformPropScale ? (
                            <Lock className="h-2.5 w-2.5" />
                          ) : (
                            <Unlock className="h-2.5 w-2.5" />
                          )}
                          等比
                        </button>
                        <button
                          type="button"
                          onClick={onNormalizeSelectedPropScale}
                          className="rounded border border-sky-700/50 bg-sky-950/50 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/50"
                          title="按外包围盒自动缩放到约 2m 标准尺寸"
                        >
                          适配2m
                        </button>
                      </div>
                    </div>
                    <Vec3Fields
                      hideLabel
                      label="Scale"
                      step={0.1}
                      uniformLock={uniformPropScale}
                      val={selectedProp.scale}
                      onChange={(v) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.scale = v;
                        })
                      }
                    />
                  </div>
                </ComponentSection>

                <ComponentSection title="Mesh & Material (摆件模型)" icon={<Layers className="h-3.5 w-3.5 text-sky-400" />}>
                  <Field label="名称">
                    <input
                      value={selectedProp.name}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.name = e.target.value;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <ModelSelectorField
                    label="3D 素材模型 (内置#node / 本地导入 / URL)"
                    value={selectedProp.gltfUrl ?? ''}
                    category="prop"
                    placeholder="/assets/... 或 assets/models/...glb"
                    onChange={(url) =>
                      onMutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.gltfUrl = url || undefined;
                      })
                    }
                  />
                  <Field label="染色 Tint（可选）">
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedProp.colorTint || '#ffffff'}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.props.find((x) => x.id === selectedProp.id);
                            if (p) p.colorTint = e.target.value;
                          })
                        }
                        className="h-7 w-10 rounded border border-stone-700 bg-stone-950"
                      />
                      <input
                        value={selectedProp.colorTint ?? ''}
                        placeholder="无"
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.props.find((x) => x.id === selectedProp.id);
                            if (p) p.colorTint = e.target.value || undefined;
                          })
                        }
                        className="inp flex-1"
                      />
                      {selectedProp.colorTint && (
                        <button
                          type="button"
                          onClick={() =>
                            onMutateMod((d) => {
                              const p = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.props.find((x) => x.id === selectedProp.id);
                              if (p) p.colorTint = undefined;
                            })
                          }
                          className="text-stone-400 hover:text-white"
                        >
                          清除
                        </button>
                      )}
                    </div>
                  </Field>
                </ComponentSection>
              </>
            )}

            {/* === NPC === */}
            {selectedNpc && (
              <>
                {(selectedNpc.embeddedInScene || selectedNpc.targetNodePaths?.length) && (
                  <div className="space-y-1.5 rounded-lg border border-sky-700/40 bg-sky-950/30 p-2 text-[11px] text-sky-200">
                    <div>当前 NPC 关联实景 GLB 内置网格，移动或缩放将同步作用于场景模型。</div>
                    <button
                      type="button"
                      onClick={() => onDetachBakedEntity('npc', selectedNpc.id)}
                      className="flex w-full items-center justify-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Unlink className="h-3 w-3" /> 脱离烘焙网格（转为可替换独立实体）
                    </button>
                  </div>
                )}

                <ComponentSection
                  title="NPC Identity (角色身份)"
                  icon={<User className="h-3.5 w-3.5 text-sky-400" />}
                  accent="sky"
                >
                  {selectedNpcCharacter && (
                    <div className="flex items-center gap-2.5 rounded-lg border border-stone-800 bg-stone-900/80 p-2">
                      <img
                        src={getPortraitUrl(
                          selectedNpcCharacter.portraitId,
                          selectedNpcCharacter.name,
                          mod.jyx2Meta?.assetHeadPrefix ?? 'head'
                        )}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                            selectedNpcCharacter.portraitId,
                            selectedNpcCharacter.name
                          );
                        }}
                        alt={selectedNpcCharacter.name}
                        className="h-10 w-10 rounded-lg border border-amber-500/40 object-cover"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-bold text-white">
                          {selectedNpcCharacter.name}
                        </div>
                        <div className="truncate text-[10px] text-stone-400">
                          Lv.{selectedNpcCharacter.level} · {selectedNpcCharacter.title}
                        </div>
                      </div>
                    </div>
                  )}

                  <Field label="绑定角色">
                    <select
                      value={selectedNpc.characterId}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.characterId = e.target.value;
                        })
                      }
                      className="inp"
                    >
                      {mod.characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.id})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="覆盖显示名">
                      <input
                        value={selectedNpc.displayName ?? ''}
                        placeholder="默认角色名"
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const n = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedNpc.id);
                            if (n) n.displayName = e.target.value || undefined;
                          })
                        }
                        className="inp"
                      />
                    </Field>
                    <Field label="实体外观类型">
                      <select
                        value={selectedNpc.entityKind ?? 'npc'}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const n = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedNpc.id);
                            if (n) n.entityKind = e.target.value as 'npc' | 'bed' | 'object';
                          })
                        }
                        className="inp"
                      >
                        <option value="npc">江湖人物 (npc)</option>
                        <option value="bed">客栈床榻 (bed)</option>
                        <option value="object">碑石器物 (object)</option>
                      </select>
                    </Field>
                  </div>
                  <ModelSelectorField
                    label="NPC 模型覆盖 (gltfUrl，可选)"
                    value={selectedNpc.gltfUrl ?? ''}
                    category="character"
                    builtinKind="character"
                    placeholder="留空则使用角色库模型或场景内置网格"
                    onChange={(url) =>
                      onMutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.gltfUrl = url || undefined;
                      })
                    }
                  />
                  <label className="flex items-center gap-2 text-stone-300">
                    <input
                      type="checkbox"
                      checked={selectedNpc.hiddenByDefault}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.hiddenByDefault = e.target.checked;
                        })
                      }
                      className="accent-amber-400"
                    />
                    默认隐藏（需剧情脚本开启显示）
                  </label>
                </ComponentSection>

                <ComponentSection title="Transform" icon={<Box className="h-3.5 w-3.5 text-amber-400" />}>
                  <Vec3Fields
                    label="Position"
                    val={selectedNpc.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) {
                          if (n.embeddedInScene && !n.bakedOrigin) {
                            n.bakedOrigin = { ...n.position, rotY: n.rotY };
                          }
                          n.position = v;
                        }
                      })
                    }
                  />
                  <Vec3Fields
                    label="Scale"
                    step={0.1}
                    uniformLock
                    val={selectedNpc.scale ?? { x: 1, y: 1, z: 1 }}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) {
                          if (n.embeddedInScene && !n.bakedOrigin) {
                            n.bakedOrigin = { ...n.position, rotY: n.rotY };
                          }
                          n.scale = v;
                        }
                      })
                    }
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={`朝向 (${radToDeg(selectedNpc.rotY)}°)`}>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        value={radToDeg(selectedNpc.rotY)}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const n = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedNpc.id);
                            if (n) {
                              if (n.embeddedInScene && !n.bakedOrigin) {
                                n.bakedOrigin = { ...n.position, rotY: n.rotY };
                              }
                              n.rotY = degToRad(Number(e.target.value));
                            }
                          })
                        }
                        className="w-full accent-amber-400"
                      />
                    </Field>
                    <Field label="交互半径 (m)">
                      <input
                        type="number"
                        step="0.2"
                        min={0.8}
                        max={8}
                        value={selectedNpc.interactRadius}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const n = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedNpc.id);
                            if (n) {
                              n.interactRadius = Math.max(
                                0.8,
                                Math.min(8, Number(e.target.value) || 2.8)
                              );
                            }
                          })
                        }
                        className="inp"
                      />
                    </Field>
                  </div>
                </ComponentSection>

                <ComponentSection
                  title="Interaction Scripts (交互事件)"
                  icon={<Sparkles className="h-3.5 w-3.5 text-amber-300" />}
                >
                  <Field label="交互触发脚本 (eventId)">
                    <div className="space-y-1.5">
                      <EventSelect
                        value={selectedNpc.eventId ?? ''}
                        emptyLabel="（默认简介对话）"
                        events={mod.events}
                        luaKeys={luaScriptKeys}
                        onChange={(val) =>
                          onMutateMod((d) => {
                            const n = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedNpc.id);
                            if (n) n.eventId = val || undefined;
                          })
                        }
                      />
                      <button
                        type="button"
                        onClick={() => onCreateQuickLuaScriptForNpc(selectedNpc.id)}
                        className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                      >
                        <Sparkles className="h-3 w-3" /> 一键新建并绑定脚本
                      </button>
                    </div>
                  </Field>
                  <Field label="使用物品触发事件 (useItemEventId)">
                    <EventSelect
                      value={selectedNpc.useItemEventId ?? ''}
                      emptyLabel="（无）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        onMutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.useItemEventId = val || undefined;
                        })
                      }
                    />
                  </Field>
                  <Field label="靠近自动触发事件 (enterEventId)">
                    <EventSelect
                      value={selectedNpc.enterEventId ?? ''}
                      emptyLabel="（无）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        onMutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.enterEventId = val || undefined;
                        })
                      }
                    />
                  </Field>
                </ComponentSection>
              </>
            )}

            {/* === CHEST === */}
            {selectedChest && (
              <>
                {(selectedChest.embeddedInScene || selectedChest.targetNodePaths?.length) && (
                  <div className="space-y-1.5 rounded-lg border border-amber-700/40 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                    <div>当前宝箱关联实景 GLB 内置网格，移动/旋转/缩放将同步作用于场景模型。</div>
                    <button
                      type="button"
                      onClick={() => onDetachBakedEntity('chest', selectedChest.id)}
                      className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Unlink className="h-3 w-3" /> 脱离烘焙网格（转为独立宝箱模型）
                    </button>
                  </div>
                )}

                <ComponentSection title="Transform" icon={<Box className="h-3.5 w-3.5 text-amber-400" />}>
                  <Vec3Fields
                    label="Position"
                    val={selectedChest.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) {
                          if (c.embeddedInScene && !c.bakedOrigin) {
                            c.bakedOrigin = { ...c.position, rotY: c.rotY };
                          }
                          c.position = v;
                        }
                      })
                    }
                  />
                  <Vec3Fields
                    label="Scale"
                    step={0.1}
                    uniformLock
                    val={selectedChest.scale ?? { x: 1, y: 1, z: 1 }}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) {
                          if (c.embeddedInScene && !c.bakedOrigin) {
                            c.bakedOrigin = { ...c.position, rotY: c.rotY };
                          }
                          c.scale = v;
                        }
                      })
                    }
                  />
                  <Field label={`朝向 (${radToDeg(selectedChest.rotY)}°)`}>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={radToDeg(selectedChest.rotY)}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) {
                            if (c.embeddedInScene && !c.bakedOrigin) {
                              c.bakedOrigin = { ...c.position, rotY: c.rotY };
                            }
                            c.rotY = degToRad(Number(e.target.value));
                          }
                        })
                      }
                      className="w-full accent-amber-400"
                    />
                  </Field>
                </ComponentSection>

                <ComponentSection
                  title="Chest & Loot (宝箱与奖励)"
                  icon={<Package className="h-3.5 w-3.5 text-amber-400" />}
                  accent="amber"
                >
                  <Field label="宝箱名称">
                    <input
                      value={selectedChest.name}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.name = e.target.value;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <ModelSelectorField
                    label="自定义宝箱模型 (gltfUrl，可选)"
                    value={selectedChest.gltfUrl ?? ''}
                    category="chest"
                    placeholder="留空使用默认宝箱/内置网格"
                    onChange={(url) =>
                      onMutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.gltfUrl = url || undefined;
                      })
                    }
                  />
                  <Field label="内含银两">
                    <input
                      type="number"
                      min={0}
                      value={selectedChest.silver}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.silver = Math.max(0, Number(e.target.value) || 0);
                        })
                      }
                      className="inp"
                    />
                  </Field>

                  <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-900/70 p-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-amber-200">
                        内含物品 ({selectedChest.items.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onMutateMod((d) => {
                            const c = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.chests.find((x) => x.id === selectedChest.id);
                            if (c && d.items[0]) {
                              c.items.push({ itemId: d.items[0].id, count: 1 });
                            }
                          })
                        }
                        className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/30"
                      >
                        + 添加物品
                      </button>
                    </div>
                    {selectedChest.items.length === 0 ? (
                      <div className="text-[10px] text-stone-500">暂无物品</div>
                    ) : (
                      selectedChest.items.map((entry, idx) => (
                        <div key={`${entry.itemId}_${idx}`} className="flex items-center gap-1">
                          <select
                            value={entry.itemId}
                            onChange={(e) =>
                              onMutateMod((d) => {
                                const c = d.scenes
                                  .find((s) => s.id === scene.id)
                                  ?.chests.find((x) => x.id === selectedChest.id);
                                if (c?.items[idx]) c.items[idx].itemId = e.target.value;
                              })
                            }
                            className="inp min-w-0 flex-1"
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
                              onMutateMod((d) => {
                                const c = d.scenes
                                  .find((s) => s.id === scene.id)
                                  ?.chests.find((x) => x.id === selectedChest.id);
                                if (c?.items[idx]) {
                                  c.items[idx].count = Math.max(1, Number(e.target.value) || 1);
                                }
                              })
                            }
                            className="inp w-12 text-center"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              onMutateMod((d) => {
                                const c = d.scenes
                                  .find((s) => s.id === scene.id)
                                  ?.chests.find((x) => x.id === selectedChest.id);
                                if (c) c.items.splice(idx, 1);
                              })
                            }
                            className="text-stone-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Field label="开启后表现">
                      <select
                        value={selectedChest.displayType ?? 'setOpened'}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const c = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.chests.find((x) => x.id === selectedChest.id);
                            if (c) c.displayType = e.target.value as 'hide' | 'setOpened';
                          })
                        }
                        className="inp"
                      >
                        <option value="setOpened">保持开盖</option>
                        <option value="hide">开启后消失</option>
                      </select>
                    </Field>
                    <Field label="解锁 Flag">
                      <input
                        value={selectedChest.requiredFlag ?? ''}
                        placeholder="可选"
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const c = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.chests.find((x) => x.id === selectedChest.id);
                            if (c) c.requiredFlag = e.target.value || undefined;
                          })
                        }
                        className="inp"
                      />
                    </Field>
                  </div>

                  <label className="flex items-center gap-2 text-stone-300">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedChest.isLocked)}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.isLocked = e.target.checked;
                        })
                      }
                      className="accent-amber-400"
                    />
                    上锁宝箱
                  </label>
                  <Field label="自定义交互事件">
                    <EventSelect
                      value={selectedChest.eventId ?? ''}
                      emptyLabel="（默认直接开箱领奖）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        onMutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.eventId = val || undefined;
                        })
                      }
                    />
                  </Field>
                  <Field label="使用钥匙物品事件">
                    <EventSelect
                      value={selectedChest.useItemEventId ?? ''}
                      emptyLabel="（无）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        onMutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.useItemEventId = val || undefined;
                        })
                      }
                    />
                  </Field>
                </ComponentSection>
              </>
            )}

            {/* === PORTAL === */}
            {selectedPortal && (
              <>
                <ComponentSection title="Transform" icon={<Box className="h-3.5 w-3.5 text-cyan-400" />}>
                  <Vec3Fields
                    label="Position"
                    val={selectedPortal.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.portals.find((x) => x.id === selectedPortal.id);
                        if (p) p.position = v;
                      })
                    }
                  />
                </ComponentSection>
                <ComponentSection title="Portal Target (传送配置)" icon={<Compass className="h-3.5 w-3.5 text-cyan-400" />}>
                  <Field label="传送点标题">
                    <input
                      value={selectedPortal.label}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p) p.label = e.target.value;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <Field label="目标场景">
                    <select
                      value={selectedPortal.targetSceneId}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p) p.targetSceneId = e.target.value;
                        })
                      }
                      className="inp"
                    >
                      {mod.scenes.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.id})
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="触发半径 (m)">
                      <input
                        type="number"
                        step="0.2"
                        min={0.8}
                        max={8}
                        value={selectedPortal.radius}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.portals.find((x) => x.id === selectedPortal.id);
                            if (p) {
                              p.radius = Math.max(0.8, Math.min(8, Number(e.target.value) || 2.5));
                            }
                          })
                        }
                        className="inp"
                      />
                    </Field>
                    <Field label="通行 Flag（可选）">
                      <input
                        value={selectedPortal.requiredFlag ?? ''}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.portals.find((x) => x.id === selectedPortal.id);
                            if (p) p.requiredFlag = e.target.value || undefined;
                          })
                        }
                        className="inp"
                      />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-stone-300">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedPortal.hiddenByDefault)}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p) p.hiddenByDefault = e.target.checked;
                        })
                      }
                      className="accent-amber-400"
                    />
                    默认隐藏传送点
                  </label>
                  <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-900/75 p-2">
                    <label className="flex items-center gap-2 font-semibold text-stone-200">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedPortal.targetSpawn)}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.portals.find((x) => x.id === selectedPortal.id);
                            if (!p) return;
                            if (e.target.checked) {
                              const dest = d.scenes.find((s) => s.id === p.targetSceneId);
                              p.targetSpawn = dest
                                ? { ...dest.spawnPoint }
                                : { x: 0, y: 0, z: 6, rotY: 0 };
                            } else {
                              p.targetSpawn = undefined;
                            }
                          })
                        }
                        className="accent-amber-400"
                      />
                      指定目标落点坐标
                    </label>
                    {selectedPortal.targetSpawn && (
                      <Vec3Fields
                        label="目标落点"
                        val={selectedPortal.targetSpawn}
                        onChange={(v) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.portals.find((x) => x.id === selectedPortal.id);
                            if (p && p.targetSpawn) {
                              p.targetSpawn = { ...p.targetSpawn, ...v };
                            }
                          })
                        }
                      />
                    )}
                  </div>
                </ComponentSection>
              </>
            )}

            {/* === TRIGGER === */}
            {selectedTrigger && (
              <>
                <ComponentSection title="Transform" icon={<Box className="h-3.5 w-3.5 text-purple-400" />}>
                  <Vec3Fields
                    label="Position"
                    val={selectedTrigger.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.position = v;
                      })
                    }
                  />
                </ComponentSection>
                <ComponentSection
                  title="Trigger Volume (区域触发器)"
                  icon={<Zap className="h-3.5 w-3.5 text-purple-400" />}
                  accent="purple"
                >
                  <Field label="触发器名称">
                    <input
                      value={selectedTrigger.name}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const t = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.triggers.find((x) => x.id === selectedTrigger.id);
                          if (t) t.name = e.target.value;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <Field label="触发事件">
                    <EventSelect
                      value={selectedTrigger.eventId}
                      emptyLabel="（请选择事件）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        onMutateMod((d) => {
                          const t = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.triggers.find((x) => x.id === selectedTrigger.id);
                          if (t && val) t.eventId = val;
                        })
                      }
                    />
                  </Field>
                  <Field label="触发半径 (m)">
                    <input
                      type="number"
                      step="0.2"
                      min={1}
                      max={16}
                      value={selectedTrigger.radius}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const t = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.triggers.find((x) => x.id === selectedTrigger.id);
                          if (t) {
                            t.radius = Math.max(1, Math.min(16, Number(e.target.value) || 3));
                          }
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <label className="flex items-center gap-2 text-stone-300">
                    <input
                      type="checkbox"
                      checked={selectedTrigger.once}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const t = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.triggers.find((x) => x.id === selectedTrigger.id);
                          if (t) t.once = e.target.checked;
                        })
                      }
                      className="accent-amber-400"
                    />
                    仅触发一次 (once)
                  </label>
                  <label className="flex items-center gap-2 text-stone-300">
                    <input
                      type="checkbox"
                      checked={selectedTrigger.autoTrigger}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const t = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.triggers.find((x) => x.id === selectedTrigger.id);
                          if (t) t.autoTrigger = e.target.checked;
                        })
                      }
                      className="accent-amber-400"
                    />
                    走入自动触发 (autoTrigger)
                  </label>
                </ComponentSection>
              </>
            )}

            {/* === GLB SCENE NODE === */}
            {selectedSceneNodePath && (
              <>
                <div className="space-y-1.5 rounded-lg border border-sky-700/40 bg-sky-950/30 p-2.5 text-[11px] text-sky-200">
                  <div className="font-semibold">实景物体节点 (GLB Node)</div>
                  <div className="break-all font-mono text-[10px] text-sky-300">
                    {selectedSceneNodePath}
                  </div>
                  <div className="text-[10px] text-emerald-300/90">
                    移动、旋转、缩放或隐藏墙体/障碍物时，碰撞盒与可行走范围实时同步更新。
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSceneNodePath.includes('/') && (
                      <button
                        type="button"
                        onClick={() => {
                          const parent = selectedSceneNodePath.split('/').slice(0, -1).join('/');
                          if (parent) onSelectTarget({ kind: 'sceneNode', id: parent });
                        }}
                        className="rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/25"
                      >
                        选中父级节点
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onDuplicateSelected}
                      className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <Copy className="h-2.5 w-2.5" /> 复制为独立摆件
                    </button>
                  </div>
                </div>

                {(() => {
                  const pos =
                    selectedSceneNodeOverride?.position ??
                    sceneNodeLiveTransform?.position ?? { x: 0, y: 0, z: 0 };
                  const rot =
                    selectedSceneNodeOverride?.rotation ??
                    sceneNodeLiveTransform?.rotation ?? { x: 0, y: 0, z: 0 };
                  const scale =
                    selectedSceneNodeOverride?.scale ??
                    sceneNodeLiveTransform?.scale ?? { x: 1, y: 1, z: 1 };
                  const visible = selectedSceneNodeOverride?.visible ?? true;
                  return (
                    <ComponentSection
                      title="Transform Override"
                      icon={<Layers className="h-3.5 w-3.5 text-sky-400" />}
                      accent="sky"
                    >
                      <Vec3Fields
                        label="Local Position"
                        val={pos}
                        onChange={(v) =>
                          onUpdateSceneNodeOverride(selectedSceneNodePath, { position: v })
                        }
                      />
                      <Vec3Fields
                        label="Rotation (度)"
                        step={5}
                        val={{ x: radToDeg(rot.x), y: radToDeg(rot.y), z: radToDeg(rot.z) }}
                        onChange={(v) =>
                          onUpdateSceneNodeOverride(selectedSceneNodePath, {
                            rotation: { x: degToRad(v.x), y: degToRad(v.y), z: degToRad(v.z) },
                          })
                        }
                      />
                      <Vec3Fields
                        label="Scale"
                        step={0.1}
                        val={scale}
                        onChange={(v) =>
                          onUpdateSceneNodeOverride(selectedSceneNodePath, { scale: v })
                        }
                      />
                      <label className="flex items-center gap-2 text-stone-300">
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={(e) =>
                            onUpdateSceneNodeOverride(selectedSceneNodePath, {
                              visible: e.target.checked,
                            })
                          }
                          className="accent-sky-400"
                        />
                        Active / 在场景中显示此节点
                      </label>
                      <button
                        type="button"
                        onClick={() => onResetSceneNodeOverride(selectedSceneNodePath)}
                        className="flex w-full items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-900 py-1.5 text-[11px] text-stone-300 hover:border-amber-500 hover:text-amber-200"
                      >
                        <RotateCcw className="h-3 w-3" /> 恢复场景原位与初始显隐
                      </button>
                    </ComponentSection>
                  );
                })()}
              </>
            )}

            {/* === PLAYER SPAWN === */}
            {isSpawnSelected && (
              <ComponentSection
                title="Player Spawn Transform"
                icon={<MapPin className="h-3.5 w-3.5 text-emerald-400" />}
                accent="emerald"
              >
                <div className="rounded border border-emerald-700/40 bg-emerald-950/30 p-2 text-[11px] text-emerald-200">
                  玩家进入该场景时的默认落点与朝向，可在 3D 视口中直接拖拽绿色出生点信标。
                </div>
                <Vec3Fields
                  label="Position"
                  val={scene.spawnPoint}
                  onChange={(v) =>
                    onMutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.spawnPoint = { ...s.spawnPoint, ...v };
                    })
                  }
                />
                <Field label={`初始朝向 (${radToDeg(scene.spawnPoint.rotY)}°)`}>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={radToDeg(scene.spawnPoint.rotY)}
                    onChange={(e) =>
                      onMutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.spawnPoint.rotY = degToRad(Number(e.target.value));
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </Field>
              </ComponentSection>
            )}
          </>
        ) : (
          /* === SCENE GLOBAL SETTINGS === */
          <>
            <ComponentSection
              title="Scene Info (场景信息)"
              icon={<Globe className="h-3.5 w-3.5 text-amber-400" />}
              rightSlot={
                mod.startSceneId !== scene.id ? (
                  <button
                    type="button"
                    onClick={() =>
                      onMutateMod((d) => {
                        d.startSceneId = scene.id;
                      })
                    }
                    className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/30"
                  >
                    设为初始
                  </button>
                ) : (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    初始场景
                  </span>
                )
              }
            >
              <Field label="场景名称">
                <input
                  value={scene.name}
                  onChange={(e) =>
                    onMutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.name = e.target.value;
                    })
                  }
                  className="inp"
                />
              </Field>
              <Field label="副标题">
                <input
                  value={scene.subtitle}
                  onChange={(e) =>
                    onMutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.subtitle = e.target.value;
                    })
                  }
                  className="inp"
                />
              </Field>
              <Field label="场景用途分类">
                <select
                  value={scene.isBattleScene ? 'battle' : scene.isWorldMap ? 'world' : 'explore'}
                  onChange={(e) => {
                    const v = e.target.value;
                    onMutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (!s) return;
                      s.isWorldMap = v === 'world';
                      s.isBattleScene = v === 'battle' ? true : undefined;
                    });
                  }}
                  className="inp"
                >
                  <option value="explore">探索场景（自由漫游 / 城镇 / 迷宫）</option>
                  <option value="world">江湖大地图（锁定俯视视角）</option>
                  <option value="battle">3D 战斗场景（供战场编辑与战斗调用）</option>
                </select>
              </Field>
            </ComponentSection>

            <ComponentSection
              title="Lighting & Atmosphere (环境光照)"
              icon={<Sun className="h-3.5 w-3.5 text-amber-300" />}
            >
              <Field label="场景主题（天空盒 / 山水 / 打光）">
                <select
                  value={scene.theme}
                  onChange={(e) => onChangeSceneTheme(e.target.value as SceneTheme)}
                  className="inp"
                >
                  {THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`太阳高度角 (${atmo.sunElevation}°)`}>
                <input
                  type="range"
                  min={4}
                  max={75}
                  value={atmo.sunElevation}
                  onChange={(e) =>
                    onChangeAtmo({ ...atmo, sunElevation: Number(e.target.value) })
                  }
                  className="w-full accent-amber-400"
                />
              </Field>
              <Field label={`泛光 Bloom (${atmo.bloomStrength.toFixed(2)})`}>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  value={atmo.bloomStrength}
                  onChange={(e) =>
                    onChangeAtmo({ ...atmo, bloomStrength: Number(e.target.value) })
                  }
                  className="w-full accent-amber-400"
                />
              </Field>
              <Field label={`曝光 Exposure (${atmo.exposure.toFixed(2)})`}>
                <input
                  type="range"
                  min={0.65}
                  max={1.5}
                  step={0.02}
                  value={atmo.exposure}
                  onChange={(e) =>
                    onChangeAtmo({ ...atmo, exposure: Number(e.target.value) })
                  }
                  className="w-full accent-amber-400"
                />
              </Field>
              <Field label={`雾效浓度 (${atmo.fogDensity.toFixed(4)})`}>
                <input
                  type="range"
                  min={0}
                  max={0.012}
                  step={0.0004}
                  value={atmo.fogDensity}
                  onChange={(e) =>
                    onChangeAtmo({ ...atmo, fogDensity: Number(e.target.value) })
                  }
                  className="w-full accent-amber-400"
                />
              </Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="地面边长(m)">
                  <input
                    type="number"
                    value={scene.groundSize}
                    onChange={(e) =>
                      onMutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.groundSize = Math.max(24, Number(e.target.value) || 64);
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="环境光颜色">
                  <input
                    type="color"
                    value={scene.ambientColor || '#b7c9d8'}
                    onChange={(e) =>
                      onMutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.ambientColor = e.target.value;
                      })
                    }
                    className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                  />
                </Field>
                <Field label="雾效颜色">
                  <input
                    type="color"
                    value={scene.fogColor || '#1a232e'}
                    onChange={(e) =>
                      onMutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.fogColor = e.target.value;
                      })
                    }
                    className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                  />
                </Field>
              </div>
            </ComponentSection>

            <ComponentSection
              title="Audio (背景音乐)"
              icon={<Music className="h-3.5 w-3.5 text-sky-400" />}
              defaultOpen={false}
            >
              <AudioAssetField
                label="进入场景背景音乐 (bgmId)"
                kind="bgm"
                value={scene.bgmId}
                onChange={(val) =>
                  onMutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.bgmId = val;
                  })
                }
              />
              <AudioAssetField
                label="离开场景背景音乐 (outMusicId，可选)"
                kind="bgm"
                value={scene.outMusicId ?? ''}
                onChange={(val) =>
                  onMutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.outMusicId = val || undefined;
                  })
                }
              />
            </ComponentSection>

            <ComponentSection
              title="3D Scene Base Model (实景底图)"
              icon={<Layers className="h-3.5 w-3.5 text-emerald-400" />}
              defaultOpen={false}
            >
              <ModelSelectorField
                label={
                  scene.isBattleScene
                    ? '3D 战斗场景模型（内置/导入 .glb/.gltf/.fbx/.obj）'
                    : '实景 3D 模型（内置/导入 .glb/.gltf/.fbx/.obj）'
                }
                value={scene.sceneGltfUrl ?? ''}
                category="scene"
                builtinKind={scene.isBattleScene ? 'battleScene' : 'scene'}
                placeholder="留空则使用程序化武侠地形"
                onChange={(url) =>
                  onMutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.sceneGltfUrl = url || undefined;
                  })
                }
                onSelectSceneWithMeta={(gltfUrl, metaUrl) =>
                  onMutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) {
                      s.sceneGltfUrl = gltfUrl;
                      s.sceneMetaUrl = metaUrl;
                    }
                  })
                }
              />
              <Field label="实景 Meta JSON URL（可选）">
                <input
                  value={scene.sceneMetaUrl ?? ''}
                  placeholder="/assets/jyx2-3d/scenes/.../meta.json"
                  onChange={(e) =>
                    onMutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.sceneMetaUrl = e.target.value || undefined;
                    })
                  }
                  className="inp"
                />
              </Field>
            </ComponentSection>

            {/* Quick Links to Dedicated Terrain Panel & Battlefield Editor */}
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={onOpenTerrainPanel}
                className="flex items-center justify-between rounded-lg border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-left transition hover:bg-amber-900/40"
              >
                <span className="flex items-center gap-2 font-semibold text-amber-200">
                  <Mountain className="h-4 w-4 text-amber-400" />
                  <span>
                    打开地编工具面板
                    <span className="block text-[10px] font-normal text-stone-400">
                      地形 {terrainHeightCount} 点 · 地表 {terrainSplatCount} 点 · 寻路 {walkableCellsCount} 格
                    </span>
                  </span>
                </span>
                <span className="text-amber-300">→</span>
              </button>

              <button
                type="button"
                onClick={onOpenBattlefieldEditor}
                className="flex items-center justify-between rounded-lg border border-sky-700/50 bg-sky-950/25 px-3 py-2 text-left transition hover:bg-sky-900/35"
              >
                <span className="flex items-center gap-2 font-semibold text-sky-200">
                  <Grid3X3 className="h-4 w-4 text-sky-400" />
                  <span>
                    前往「战场编辑」模块
                    <span className="block text-[10px] font-normal text-stone-400">
                      配置战棋棋盘、障碍格与敌我出生点
                    </span>
                  </span>
                </span>
                <span className="text-sky-300">→</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
