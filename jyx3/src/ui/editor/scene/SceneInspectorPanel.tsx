import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  Box,
  BoxSelect,
  Compass,
  Copy,
  Crosshair,
  Globe,
  Grid3X3,
  Layers,
  Lightbulb,
  Lock,
  MapPin,
  Mountain,
  Music,
  Package,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlink,
  Unlock,
  User,
  X,
  Zap,
} from 'lucide-react';
import { getFallbackPortraitUrl, getPortraitUrl } from '../../../assets/jyx2Assets';
import { isLocalModAssetPath, useResolvedAsset } from '../../../assets/assetResolver';
import {
  resolveModRules,
  resolveScenePlayerSpeed,
} from '../../../core/rules/modRules';
import {
  isPropNonCollidableByDefault,
  resolvePropCollidable,
  type ModPackage,
  type SceneDef,
  type SceneLightType,
  type SceneNodeOverride,
} from '../../../core/schema/modSchema';
import {
  makeWaypointEntityId,
  parseWaypointEntityId,
  type SelectedEditorTarget,
} from '../../../engine/core/types';
import { SignedNumberInput } from '../SignedNumberInput';
import { editorTargetKey } from '../../../store/editorStore';
import { AudioAssetField, ImageAssetField } from '../AssetPreviewWidgets';
import { ModelSelectorField } from '../ModelAssetLibrary';
import { ModelMaterialEditorModal } from '../ModelMaterialEditorModal';
import {
  ComponentSection,
  degToRad,
  EventSelect,
  Field,
  radToDeg,
  Vec3Fields,
} from './EditorFieldWidgets';
import type { SceneIdRenameResult } from '../../../core/editor/sceneRename';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';
interface SceneInspectorPanelProps {
  mod: ModPackage;
  scene: SceneDef;
  luaScriptKeys: string[];
  selectedTarget: SelectedEditorTarget | null;
  selectedTargets: SelectedEditorTarget[];
  locked: boolean;
  atmospherePanel: React.ReactNode;
  sceneNodeLiveTransform: {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
  } | null;
  selectedNpcAnimations?: string[];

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
  onOpenTerrainPanel: () => void;
  onOpenBattlefieldEditor: () => void;
  onAddSceneLight?: (type: SceneLightType) => void;
  onExtractGlbLights?: () => void;
  onRenameSceneId?: (oldId: string, newId: string) => SceneIdRenameResult;
  onStartPlaceWaypoint?: (npcId: string) => void;
  onSetGizmoMode?: (mode: 'translate' | 'rotate') => void;
}

export const SceneInspectorPanel: React.FC<SceneInspectorPanelProps> = ({
  mod,
  scene,
  luaScriptKeys,
  selectedTarget,
  selectedTargets,
  locked,
  atmospherePanel,
  sceneNodeLiveTransform,
  selectedNpcAnimations = [],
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
  onOpenTerrainPanel,
  onOpenBattlefieldEditor,
  onAddSceneLight,
  onExtractGlbLights,
  onRenameSceneId,
  onStartPlaceWaypoint,
  onSetGizmoMode,
}) => {
  useLocale();
  const [uniformPropScale, setUniformPropScale] = useState(false);
  const [customNudge, setCustomNudge] = useState({ x: 0, y: 0, z: 0 });
  const [sceneIdDraft, setSceneIdDraft] = useState(scene.id);
  const [sceneIdError, setSceneIdError] = useState('');
  const [sceneIdNotice, setSceneIdNotice] = useState('');

  React.useEffect(() => {
    setSceneIdDraft(scene.id);
    setSceneIdError('');
    setSceneIdNotice('');
  }, [scene.id]);

  const isMultiSelected = selectedTargets.length > 1;

  const [propMaterialEditorOpen, setPropMaterialEditorOpen] = useState(false);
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
  const selectedLight =
    selectedTarget?.kind === 'light'
      ? (scene.lights ?? []).find((l) => l.id === selectedTarget.id)
      : undefined;
  const isSpawnSelected = selectedTarget?.kind === 'spawn';
  const selectedWaypointRef =
    selectedTarget?.kind === 'waypoint' ? parseWaypointEntityId(selectedTarget.id) : null;
  const selectedWaypointNpc = selectedWaypointRef
    ? scene.npcs.find((n) => n.id === selectedWaypointRef.npcId)
    : undefined;
  const selectedWaypoint =
    selectedWaypointNpc?.behavior && selectedWaypointRef
      ? selectedWaypointNpc.behavior.waypoints[selectedWaypointRef.index]
      : undefined;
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
      return { tag: tr('摆件'), label: p?.name ?? t.id };
    }
    if (t.kind === 'npc') {
      const n = scene.npcs.find((x) => x.id === t.id);
      const ch = n ? mod.characters.find((c) => c.id === n.characterId) : undefined;
      return { tag: 'NPC', label: n?.displayName || ch?.name || t.id };
    }
    if (t.kind === 'chest') {
      const c = scene.chests.find((x) => x.id === t.id);
      return { tag: tr('宝箱'), label: c?.name ?? t.id };
    }
    if (t.kind === 'portal') {
      const p = scene.portals.find((x) => x.id === t.id);
      return { tag: tr('传送'), label: p?.label ?? t.id };
    }
    if (t.kind === 'trigger') {
      const trig = scene.triggers.find((x) => x.id === t.id);
      return { tag: tr('触发'), label: trig?.name ?? t.id };
    }
    if (t.kind === 'light') {
      const l = (scene.lights ?? []).find((x) => x.id === t.id);
      return { tag: tr('灯光'), label: l?.name ?? t.id };
    }
    if (t.kind === 'spawn') {
      return { tag: tr('出生点'), label: tr('玩家出生点') };
    }
    if (t.kind === 'waypoint') {
      const parsed = parseWaypointEntityId(t.id);
      return {
        tag: tr('路点'),
        label: parsed ? `#${parsed.index + 1}` : t.id,
      };
    }
    const seg = t.id.split('/').pop() || t.id;
    return { tag: tr('实景'), label: seg };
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
              <span className="truncate text-sky-200">{tr('已多选')} {selectedTargets.length} {tr('个对象')}</span>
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
              <span className="truncate text-amber-200">{tr('场景设置 ·')} {scene.name}</span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleLock}
            title={locked ? tr('已锁定检视器（点击解锁以跟随选中项）') : tr('锁定检视器（Unity Inspector Lock）')}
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
                  title={tr('贴合地面')}
                  className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                >
                  <ArrowDownToLine className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={onFocusSelection}
                title={tr('聚焦 (F)')}
                className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
              >
                <Crosshair className="h-3 w-3" />
              </button>
              {selectedTarget.kind !== 'spawn' && (
                <>
                  <button
                    type="button"
                    onClick={onDuplicateSelected}
                    title={tr('复制 (Ctrl+D)')}
                    className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    title={selectedTarget.kind === 'sceneNode' ? tr('隐藏该实景物体') : tr('删除实体 (Del)')}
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
              <span>{tr('可在 3D 视口拖拽群体坐标轴同步移动 / 旋转 / 缩放')}</span>
              <button
                type="button"
                onClick={onClearSelection}
                className="shrink-0 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[10px] text-stone-300 hover:border-amber-500"
              >
                {tr('清空')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onSnapToGround}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" /> {tr('批量贴地')}
              </button>
              <button
                type="button"
                onClick={onFocusSelection}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <Crosshair className="h-3.5 w-3.5" /> {tr('聚焦群体 (F)')}
              </button>
              {selectedTargets.some((t) => t.kind !== 'spawn') && (
                <>
                  <button
                    type="button"
                    onClick={onDuplicateSelected}
                    className="flex items-center justify-center gap-1 rounded-lg border border-amber-600/50 bg-amber-950/40 py-1.5 text-amber-200 hover:bg-amber-900/50"
                  >
                    <Copy className="h-3.5 w-3.5" /> {tr('批量复制')}
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    className="flex items-center justify-center gap-1 rounded-lg bg-rose-950/70 py-1.5 text-rose-200 hover:bg-rose-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> {tr('删除 / 隐藏')}
                  </button>
                </>
              )}
              {selectedTargets.some((t) => t.kind === 'prop' || t.kind === 'sceneNode') && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onMutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (!s) return;
                        for (const t of selectedTargets) {
                          if (t.kind === 'prop') {
                            const p = s.props.find((x) => x.id === t.id);
                            if (p) p.collidable = true;
                          } else if (t.kind === 'sceneNode') {
                            s.sceneNodeOverrides ??= {};
                            s.sceneNodeOverrides[t.id] = {
                              ...(s.sceneNodeOverrides[t.id] ?? {}),
                              collidable: true,
                            };
                          }
                        }
                      })
                    }
                    className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-[11px] text-emerald-300 hover:border-emerald-500"
                  >
                    {tr('批量开启碰撞')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onMutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (!s) return;
                        for (const t of selectedTargets) {
                          if (t.kind === 'prop') {
                            const p = s.props.find((x) => x.id === t.id);
                            if (p) p.collidable = false;
                          } else if (t.kind === 'sceneNode') {
                            s.sceneNodeOverrides ??= {};
                            s.sceneNodeOverrides[t.id] = {
                              ...(s.sceneNodeOverrides[t.id] ?? {}),
                              collidable: false,
                            };
                          }
                        }
                      })
                    }
                    className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-[11px] text-sky-300 hover:border-sky-500"
                  >
                    {tr('批量关闭碰撞')}
                  </button>
                </>
              )}
            </div>

            <ComponentSection title={tr('群体世界坐标位移 (Batch Transform)')} accent="amber">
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
                label={tr('自定义位移 ΔX / ΔY / ΔZ')}
                val={customNudge}
                step={0.5}
                onChange={setCustomNudge}
              />
              <button
                type="button"
                onClick={() => onNudgeSelected(customNudge)}
                className="w-full rounded-lg border border-amber-500/50 bg-amber-500/20 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                {tr('应用位移 (')}{customNudge.x}, {customNudge.y}, {customNudge.z})
              </button>
            </ComponentSection>

            <ComponentSection title={tr('选中对象清单 ({selectedTargetsCount})', { selectedTargetsCount: selectedTargets.length })}>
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
                        title={tr('移出多选')}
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
                      title={tr('重置旋转与缩放')}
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
                    label={tr('Rotation (度)')}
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
                          title={tr('锁定等比缩放')}
                        >
                          {uniformPropScale ? (
                            <Lock className="h-2.5 w-2.5" />
                          ) : (
                            <Unlock className="h-2.5 w-2.5" />
                          )}
                          {tr('等比')}
                        </button>
                        <button
                          type="button"
                          onClick={onNormalizeSelectedPropScale}
                          className="rounded border border-sky-700/50 bg-sky-950/50 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/50"
                          title={tr('按外包围盒自动缩放到约 2m 标准尺寸')}
                        >
                          {tr('适配2m')}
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

                <ComponentSection title={tr('Mesh & Material (摆件模型)')} icon={<Layers className="h-3.5 w-3.5 text-sky-400" />}>
                  <Field label={tr('名称')}>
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
                    label={tr('3D 素材模型 (内置#node / 本地导入 / URL)')}
                    value={selectedProp.gltfUrl ?? ''}
                    category="prop"
                    placeholder={tr('/assets/... 或 assets/models/...glb')}
                    onChange={(url) =>
                      onMutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.gltfUrl = url || undefined;
                      })
                    }
                  />
                  {selectedProp.gltfUrl && (
                    <button
                      type="button"
                      onClick={() => setPropMaterialEditorOpen(true)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-600/50 bg-amber-950/35 px-2.5 py-1.5 text-[11px] font-medium text-amber-200 transition hover:border-amber-400 hover:bg-amber-900/45"
                    >
                      <Palette className="h-3.5 w-3.5" />
                      {tr('材质、共享贴图与风摆编辑')}
                    </button>
                  )}
                  {propMaterialEditorOpen && selectedProp.gltfUrl && (
                    <ModelMaterialEditorModal
                      modelUrl={selectedProp.gltfUrl}
                      modelTitle={selectedProp.name}
                      preset="prop"
                      instanceOverrides={selectedProp.materialOverrides}
                      onChangeInstanceOverrides={(next) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.materialOverrides = next;
                        })
                      }
                      onClose={() => setPropMaterialEditorOpen(false)}
                    />
                  )}
                  <Field label={tr('染色 Tint（可选）')}>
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
                        placeholder={tr('无')}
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
                          {tr('清除')}
                        </button>
                      )}
                    </div>
                  </Field>
                  <Field label={tr('自发光 Emissive（可选）')}>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedProp.emissive || '#ffaa44'}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.props.find((x) => x.id === selectedProp.id);
                            if (p) {
                              p.emissive = e.target.value;
                              if (p.emissiveIntensity === undefined) p.emissiveIntensity = 1.5;
                            }
                          })
                        }
                        className="h-7 w-10 rounded border border-stone-700 bg-stone-950"
                      />
                      <input
                        value={selectedProp.emissive ?? ''}
                        placeholder={tr('默认（按模型自带自发光）')}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.props.find((x) => x.id === selectedProp.id);
                            if (p) p.emissive = e.target.value || undefined;
                          })
                        }
                        className="inp flex-1"
                      />
                      {(selectedProp.emissive || selectedProp.emissiveIntensity !== undefined) && (
                        <button
                          type="button"
                          onClick={() =>
                            onMutateMod((d) => {
                              const p = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.props.find((x) => x.id === selectedProp.id);
                              if (p) {
                                p.emissive = undefined;
                                p.emissiveIntensity = undefined;
                              }
                            })
                          }
                          className="text-stone-400 hover:text-white"
                        >
                          {tr('清除')}
                        </button>
                      )}
                    </div>
                  </Field>
                  <Field
                    label={tr('自发光强度 ({val})', {
                      val: (selectedProp.emissiveIntensity ?? 1).toFixed(2),
                    })}
                  >
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={0.1}
                      value={selectedProp.emissiveIntensity ?? 1}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.emissiveIntensity = Number(e.target.value);
                        })
                      }
                      className="w-full accent-amber-400"
                    />
                  </Field>
                  <label className="flex items-center gap-2 pt-1 text-stone-300">
                    <input
                      type="checkbox"
                      checked={resolvePropCollidable(selectedProp)}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.collidable = e.target.checked;
                        })
                      }
                      className="accent-amber-400"
                    />
                    {tr('启用碰撞阻挡（阻挡角色穿行）')}
                  </label>
                  {selectedProp.collidable === undefined && isPropNonCollidableByDefault(selectedProp) && (
                    <div className="text-[10px] text-stone-400">
                      {tr('草木/花卉/水面等装饰类摆件默认不产生阻挡，勾选后可强制开启碰撞。')}
                    </div>
                  )}
                </ComponentSection>
              </>
            )}

            {/* === NPC === */}
            {selectedNpc && (
              <>
                {(selectedNpc.embeddedInScene || selectedNpc.targetNodePaths?.length) && (
                  <div className="space-y-1.5 rounded-lg border border-sky-700/40 bg-sky-950/30 p-2 text-[11px] text-sky-200">
                    <div>{tr('当前 NPC 关联实景 GLB 内置网格，移动或缩放将同步作用于场景模型。')}</div>
                    <button
                      type="button"
                      onClick={() => onDetachBakedEntity('npc', selectedNpc.id)}
                      className="flex w-full items-center justify-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Unlink className="h-3 w-3" /> {tr('脱离烘焙网格（转为可替换独立实体）')}
                    </button>
                  </div>
                )}

                <ComponentSection
                  title={tr('NPC Identity (角色身份)')}
                  icon={<User className="h-3.5 w-3.5 text-sky-400" />}
                  accent="sky"
                >
                  {selectedNpcCharacter && (
                    <div className="flex items-center gap-2.5 rounded-lg border border-stone-800 bg-stone-900/80 p-2">
                      <NpcPortraitImg
                        portraitId={selectedNpcCharacter.portraitId}
                        name={selectedNpcCharacter.name}
                        headPrefix={mod.jyx2Meta?.assetHeadPrefix ?? 'head'}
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

                  <Field label={tr('绑定角色')}>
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
                    <Field label={tr('覆盖显示名')}>
                      <input
                        value={selectedNpc.displayName ?? ''}
                        placeholder={tr('默认角色名')}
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
                    <Field label={tr('实体外观类型')}>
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
                        <option value="npc">{tr('江湖人物 (npc)')}</option>
                        <option value="bed">{tr('客栈床榻 (bed)')}</option>
                        <option value="object">{tr('碑石器物 (object)')}</option>
                      </select>
                    </Field>
                  </div>
                  <ModelSelectorField
                    label={tr('NPC 模型覆盖 (gltfUrl，可选)')}
                    value={selectedNpc.gltfUrl ?? ''}
                    category="character"
                    builtinKind="character"
                    placeholder={tr('留空则使用角色库模型或场景内置网格')}
                    onChange={(url) =>
                      onMutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.gltfUrl = url || undefined;
                      })
                    }
                  />
                  {(() => {
                    const standardClips = [
                      'idle',
                      'battle_idle',
                      'walk',
                      'run',
                      'laying',
                      'look_around',
                      'drink',
                      'search',
                      'faint',
                      'attack',
                    ];
                    const detectedSet = new Set(selectedNpcAnimations);
                    const extraStandard = standardClips.filter((c) => !detectedSet.has(c));
                    const curAnim = selectedNpc.idleAnimation ?? '';
                    const knownValues = new Set(['', 'none', ...selectedNpcAnimations, ...extraStandard]);
                    const isEmbeddedOnly =
                      Boolean(scene.sceneGltfUrl) &&
                      !selectedNpc.gltfUrl &&
                      (Boolean(selectedNpc.embeddedInScene) || Boolean(selectedNpc.targetNodePaths?.length));
                    const primaryTargetPath = selectedNpc.targetNodePaths?.[0];
                    const embeddedAnimate = primaryTargetPath
                      ? scene.sceneNodeOverrides?.[primaryTargetPath]?.animate !== false
                      : true;
                    return (
                      <>
                        <Field label={tr('动作动画 (idleAnimation，可选)')}>
                          <div className="space-y-1.5">
                            <select
                              value={knownValues.has(curAnim) ? curAnim : '__custom__'}
                              onChange={(e) => {
                                const v = e.target.value;
                                if (v === '__custom__') return;
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n) n.idleAnimation = v || undefined;
                                });
                              }}
                              className="inp"
                            >
                              <option value="">{tr('默认待机 (idle)')}</option>
                              <option value="none">{tr('静止首帧 (none)')}</option>
                              {selectedNpcAnimations.length > 0 && (
                                <optgroup label={tr('当前模型可用动画')}>
                                  {selectedNpcAnimations.map((clip) => (
                                    <option key={clip} value={clip}>
                                      {clip}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label={tr('内置标准动作')}>
                                {extraStandard.map((clip) => (
                                  <option key={clip} value={clip}>
                                    {clip}
                                  </option>
                                ))}
                              </optgroup>
                              {!knownValues.has(curAnim) && (
                                <option value="__custom__">{curAnim}</option>
                              )}
                            </select>
                            <input
                              value={curAnim}
                              placeholder={tr('或手动输入自定义剪辑名 / jyx2: 动作路径')}
                              onChange={(e) =>
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n) n.idleAnimation = e.target.value.trim() || undefined;
                                })
                              }
                              className="inp text-xs"
                            />
                          </div>
                        </Field>
                        {isEmbeddedOnly && primaryTargetPath && (
                          <label
                            className="flex items-center gap-2 text-stone-300"
                            title={tr('取消勾选可将带待机动画的内置节点（如雕像）定格在第一帧')}
                          >
                            <input
                              type="checkbox"
                              checked={embeddedAnimate}
                              onChange={(e) =>
                                onUpdateSceneNodeOverride(primaryTargetPath, {
                                  animate: e.target.checked,
                                })
                              }
                              className="accent-amber-400"
                            />
                            {tr('播放内置动画（取消则定格首帧）')}
                          </label>
                        )}
                      </>
                    );
                  })()}
                  {/* NPC Behavior Script Editor (#1570) */}
                  <div className="space-y-2 rounded-lg border border-sky-800/50 bg-stone-950/60 p-2.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sky-200">{tr('NPC 行为脚本（移动与动作）')}</span>
                      <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-stone-300">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedNpc.behavior?.enabled)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            onMutateMod((d) => {
                              const n = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.npcs.find((x) => x.id === selectedNpc.id);
                              if (!n) return;
                              if (checked) {
                                n.behavior = n.behavior
                                  ? { ...n.behavior, enabled: true }
                                  : {
                                      enabled: true,
                                      trigger: 'auto',
                                      loop: 'once',
                                      speed: 2.2,
                                      moveAnimation: 'walk',
                                      snapToGround: true,
                                      waypoints: [],
                                    };
                              } else if (n.behavior) {
                                n.behavior = { ...n.behavior, enabled: false };
                              }
                            });
                          }}
                          className="accent-sky-400"
                        />
                        {tr('启用')}
                      </label>
                    </div>
                    {selectedNpc.behavior && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('触发方式')}</span>
                            <select
                              value={selectedNpc.behavior.trigger}
                              onChange={(e) => {
                                const trigger = e.target.value as 'auto' | 'event';
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n?.behavior) n.behavior.trigger = trigger;
                                });
                              }}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-stone-100"
                            >
                              <option value="auto">{tr('进入场景自动开始')}</option>
                              <option value="event">{tr('由剧情事件/脚本触发')}</option>
                            </select>
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('循环模式')}</span>
                            <select
                              value={selectedNpc.behavior.loop}
                              onChange={(e) => {
                                const loop = e.target.value as 'once' | 'loop' | 'pingpong';
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n?.behavior) n.behavior.loop = loop;
                                });
                              }}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-stone-100"
                            >
                              <option value="once">{tr('仅执行一次')}</option>
                              <option value="loop">{tr('循环巡逻')}</option>
                              <option value="pingpong">{tr('往返巡逻')}</option>
                            </select>
                          </label>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('速度 (m/s)')}</span>
                            <input
                              type="number"
                              min={0.1}
                              max={30}
                              step={0.2}
                              value={selectedNpc.behavior.speed}
                              onChange={(e) => {
                                const speed = Math.max(0.1, Math.min(30, Number(e.target.value) || 2.2));
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n?.behavior) n.behavior.speed = speed;
                                });
                              }}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('移动动作')}</span>
                            <input
                              value={selectedNpc.behavior.moveAnimation}
                              placeholder="walk"
                              onChange={(e) => {
                                const val = e.target.value.trim() || 'walk';
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n?.behavior) n.behavior.moveAnimation = val;
                                });
                              }}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                          <label className="space-y-0.5 text-stone-400">
                            <span>{tr('到达动作')}</span>
                            <input
                              value={selectedNpc.behavior.arriveAnimation ?? ''}
                              placeholder={selectedNpc.idleAnimation || 'idle'}
                              onChange={(e) => {
                                const val = e.target.value.trim();
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n?.behavior) {
                                    if (val) n.behavior.arriveAnimation = val;
                                    else delete n.behavior.arriveAnimation;
                                  }
                                });
                              }}
                              className="w-full rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-stone-100"
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                          <label className="flex cursor-pointer items-center gap-1.5 text-stone-300">
                            <input
                              type="checkbox"
                              checked={selectedNpc.behavior.snapToGround !== false}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (n?.behavior) n.behavior.snapToGround = checked;
                                });
                              }}
                              className="accent-sky-400"
                            />
                            {tr('移动时自动贴地')}
                          </label>
                          <div className="flex items-center gap-1">
                            {onStartPlaceWaypoint && (
                              <button
                                type="button"
                                onClick={() => onStartPlaceWaypoint(selectedNpc.id)}
                                className="flex items-center gap-0.5 rounded border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 text-amber-200 hover:bg-amber-500/25"
                                title={tr('点击 3D 场景地面直接添加路点')}
                              >
                                <MapPin className="h-2.5 w-2.5" /> {tr('场景选点')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onMutateMod((d) => {
                                  const n = d.scenes
                                    .find((s) => s.id === scene.id)
                                    ?.npcs.find((x) => x.id === selectedNpc.id);
                                  if (!n?.behavior) return;
                                  const last = n.behavior.waypoints[n.behavior.waypoints.length - 1];
                                  n.behavior.waypoints = [
                                    ...n.behavior.waypoints,
                                    {
                                      position: last
                                        ? { x: Number((last.position.x + 2).toFixed(2)), y: last.position.y, z: last.position.z }
                                        : { x: Number((n.position.x + 3).toFixed(2)), y: n.position.y, z: n.position.z },
                                      waitSec: 1.5,
                                    },
                                  ];
                                });
                              }}
                              className="rounded border border-sky-600/60 bg-sky-500/15 px-2 py-0.5 text-sky-200 hover:bg-sky-500/25"
                            >
                              + {tr('添加路点')}
                            </button>
                          </div>
                        </div>
                        {selectedNpc.behavior.waypoints.length > 0 && (
                          <div className="space-y-1.5">
                            {selectedNpc.behavior.waypoints.map((wp, idx, arr) => (
                              <div
                                key={`wp-${idx}`}
                                className="space-y-1 rounded border border-stone-800 bg-stone-900/70 p-1.5 text-[10px]"
                              >
                                <div className="flex items-center justify-between gap-1 text-stone-400">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectTarget({
                                        kind: 'waypoint',
                                        id: makeWaypointEntityId(selectedNpc.id, idx),
                                      })
                                    }
                                    className="font-mono font-semibold text-sky-300 hover:text-amber-200"
                                    title={tr('在 3D 场景中选中该路点')}
                                  >
                                    #{idx + 1}
                                  </button>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() =>
                                        onMutateMod((d) => {
                                          const list = d.scenes
                                            .find((s) => s.id === scene.id)
                                            ?.npcs.find((x) => x.id === selectedNpc.id)
                                            ?.behavior?.waypoints;
                                          if (!list || idx <= 0) return;
                                          [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
                                        })
                                      }
                                      className="rounded p-0.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100 disabled:opacity-30"
                                      title={tr('上移')}
                                    >
                                      <ArrowUp className="h-2.5 w-2.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx >= arr.length - 1}
                                      onClick={() =>
                                        onMutateMod((d) => {
                                          const list = d.scenes
                                            .find((s) => s.id === scene.id)
                                            ?.npcs.find((x) => x.id === selectedNpc.id)
                                            ?.behavior?.waypoints;
                                          if (!list || idx >= list.length - 1) return;
                                          [list[idx], list[idx + 1]] = [list[idx + 1], list[idx]];
                                        })
                                      }
                                      className="rounded p-0.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100 disabled:opacity-30"
                                      title={tr('下移')}
                                    >
                                      <ArrowDown className="h-2.5 w-2.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onMutateMod((d) => {
                                          const n = d.scenes
                                            .find((s) => s.id === scene.id)
                                            ?.npcs.find((x) => x.id === selectedNpc.id);
                                          if (!n?.behavior) return;
                                          n.behavior.waypoints = n.behavior.waypoints.filter((_, i) => i !== idx);
                                        });
                                      }}
                                      className="text-rose-400 hover:text-rose-200"
                                    >
                                      {tr('删除')}
                                    </button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-4 gap-1">
                                  {(['x', 'y', 'z'] as const).map((axis) => (
                                    <input
                                      key={`${idx}-${axis}`}
                                      type="number"
                                      step={0.5}
                                      value={wp.position[axis]}
                                      onChange={(e) => {
                                        const v = Number(e.target.value) || 0;
                                        onMutateMod((d) => {
                                          const targetWp = d.scenes
                                            .find((s) => s.id === scene.id)
                                            ?.npcs.find((x) => x.id === selectedNpc.id)
                                            ?.behavior?.waypoints[idx];
                                          if (targetWp) targetWp.position[axis] = v;
                                        });
                                      }}
                                      placeholder={axis.toUpperCase()}
                                      className="rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-stone-100"
                                    />
                                  ))}
                                  <input
                                    type="number"
                                    step={0.5}
                                    min={0}
                                    value={wp.waitSec ?? 0}
                                    onChange={(e) => {
                                      const v = Math.max(0, Number(e.target.value) || 0);
                                      onMutateMod((d) => {
                                        const targetWp = d.scenes
                                          .find((s) => s.id === scene.id)
                                          ?.npcs.find((x) => x.id === selectedNpc.id)
                                          ?.behavior?.waypoints[idx];
                                        if (targetWp) targetWp.waitSec = v;
                                      });
                                    }}
                                    title={tr('停留秒数')}
                                    placeholder={tr('停留s')}
                                    className="rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-stone-100"
                                  />
                                </div>
                                <div className="flex items-center gap-1.5 pt-0.5 text-[10px]">
                                  <label className="flex shrink-0 cursor-pointer items-center gap-1 text-stone-300">
                                    <input
                                      type="checkbox"
                                      checked={wp.rotY !== undefined}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        onMutateMod((d) => {
                                          const targetWp = d.scenes
                                            .find((s) => s.id === scene.id)
                                            ?.npcs.find((x) => x.id === selectedNpc.id)
                                            ?.behavior?.waypoints[idx];
                                          if (!targetWp) return;
                                          if (checked) targetWp.rotY = 0;
                                          else delete targetWp.rotY;
                                        });
                                      }}
                                      className="accent-amber-400"
                                    />
                                    {tr('到达朝向')}
                                  </label>
                                  {wp.rotY !== undefined ? (
                                    <>
                                      <input
                                        type="range"
                                        min={-180}
                                        max={180}
                                        value={radToDeg(wp.rotY)}
                                        onChange={(e) => {
                                          const rad = degToRad(Number(e.target.value));
                                          onMutateMod((d) => {
                                            const targetWp = d.scenes
                                              .find((s) => s.id === scene.id)
                                              ?.npcs.find((x) => x.id === selectedNpc.id)
                                              ?.behavior?.waypoints[idx];
                                            if (targetWp) targetWp.rotY = Number(rad.toFixed(4));
                                          });
                                        }}
                                        className="min-w-0 flex-1 accent-amber-400"
                                      />
                                      <SignedNumberInput
                                        value={radToDeg(wp.rotY)}
                                        min={-180}
                                        max={180}
                                        step={1}
                                        onChange={(deg) => {
                                          if (deg === undefined) return;
                                          onMutateMod((d) => {
                                            const targetWp = d.scenes
                                              .find((s) => s.id === scene.id)
                                              ?.npcs.find((x) => x.id === selectedNpc.id)
                                              ?.behavior?.waypoints[idx];
                                            if (targetWp) targetWp.rotY = Number(degToRad(deg).toFixed(4));
                                          });
                                        }}
                                        className="w-12 rounded border border-stone-700 bg-stone-950 px-1 py-0.5 text-center font-mono text-[10px] text-amber-200"
                                      />
                                    </>
                                  ) : (
                                    <span className="truncate text-stone-500">{tr('沿行进方向')}</span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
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
                    {tr('默认隐藏（需剧情脚本开启显示）')}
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
                    <Field label={tr('朝向 ({val}°)', { val: radToDeg(selectedNpc.rotY) })}>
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
                    <Field label={tr('交互半径 (m)')}>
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
                  title={tr('Interaction Scripts (交互事件)')}
                  icon={<Sparkles className="h-3.5 w-3.5 text-amber-300" />}
                >
                  <Field label={tr('交互触发脚本 (eventId)')}>
                    <div className="space-y-1.5">
                      <EventSelect
                        value={selectedNpc.eventId ?? ''}
                        emptyLabel={tr('（默认对话 / 简介）')}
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
                      {!selectedNpc.eventId && (() => {
                        const linkedChar = mod.characters.find(
                          (c) => c.id === selectedNpc.characterId
                        );
                        const line = linkedChar?.defaultDialogue?.trim();
                        return line ? (
                          <div className="rounded border border-emerald-500/30 bg-emerald-950/30 px-2 py-1 text-[10px] leading-relaxed text-emerald-200">
                            {tr('将使用角色默认台词：')}「{line}」
                          </div>
                        ) : (
                          <div className="rounded border border-stone-700/70 bg-stone-900/60 px-2 py-1 text-[10px] leading-relaxed text-stone-400">
                            {tr('仅一句台词时，可直接前往「角色」面板填写默认交互台词，无需新建脚本。')}
                          </div>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => onCreateQuickLuaScriptForNpc(selectedNpc.id)}
                        className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                      >
                        <Sparkles className="h-3 w-3" /> {tr('一键新建并绑定脚本')}
                      </button>
                    </div>
                  </Field>
                  <Field label={tr('使用物品触发事件 (useItemEventId)')}>
                    <EventSelect
                      value={selectedNpc.useItemEventId ?? ''}
                      emptyLabel={tr('（无）')}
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
                  <Field label={tr('靠近自动触发事件 (enterEventId)')}>
                    <EventSelect
                      value={selectedNpc.enterEventId ?? ''}
                      emptyLabel={tr('（无）')}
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

            {/* === NPC BEHAVIOR WAYPOINT (#1586) === */}
            {selectedWaypointRef && selectedWaypointNpc && selectedWaypoint && (
              <>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-700/50 bg-sky-950/35 p-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onSelectTarget({ kind: 'npc', id: selectedWaypointNpc.id })}
                    className="font-semibold text-sky-200 hover:text-amber-200"
                  >
                    ← {selectedWaypointNpc.displayName || selectedWaypointNpc.characterId}
                  </button>
                  {onStartPlaceWaypoint && (
                    <button
                      type="button"
                      onClick={() => onStartPlaceWaypoint(selectedWaypointNpc.id)}
                      className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <MapPin className="h-3 w-3" /> {tr('继续场景选点')}
                    </button>
                  )}
                </div>

                <ComponentSection
                  title={`${tr('NPC 行为路点')} #${selectedWaypointRef.index + 1}`}
                  icon={<MapPin className="h-3.5 w-3.5 text-sky-400" />}
                  accent="sky"
                >
                  <Vec3Fields
                    label="Position"
                    val={selectedWaypoint.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const targetWp = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                          ?.behavior?.waypoints[selectedWaypointRef.index];
                        if (targetWp) targetWp.position = v;
                      })
                    }
                  />
                  <div className="space-y-1.5 rounded border border-stone-800 bg-stone-950/60 p-2 text-[10px]">
                    <div className="flex items-center justify-between">
                      <label className="flex cursor-pointer items-center gap-1.5 text-stone-200">
                        <input
                          type="checkbox"
                          checked={selectedWaypoint.rotY !== undefined}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            onMutateMod((d) => {
                              const targetWp = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                                ?.behavior?.waypoints[selectedWaypointRef.index];
                              if (!targetWp) return;
                              if (checked) targetWp.rotY = 0;
                              else delete targetWp.rotY;
                            });
                          }}
                          className="accent-amber-400"
                        />
                        {tr('指定到达朝向')}
                      </label>
                      {onSetGizmoMode && (
                        <button
                          type="button"
                          onClick={() => onSetGizmoMode('rotate')}
                          className="rounded border border-stone-700 px-1.5 py-0.5 text-stone-300 hover:border-amber-400 hover:text-amber-200"
                        >
                          {tr('旋转工具 (E)')}
                        </button>
                      )}
                    </div>
                    {selectedWaypoint.rotY !== undefined ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          value={radToDeg(selectedWaypoint.rotY)}
                          onChange={(e) => {
                            const rad = degToRad(Number(e.target.value));
                            onMutateMod((d) => {
                              const targetWp = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                                ?.behavior?.waypoints[selectedWaypointRef.index];
                              if (targetWp) targetWp.rotY = Number(rad.toFixed(4));
                            });
                          }}
                          className="min-w-0 flex-1 accent-amber-400"
                        />
                        <SignedNumberInput
                          value={radToDeg(selectedWaypoint.rotY)}
                          min={-180}
                          max={180}
                          step={1}
                          onChange={(deg) => {
                            if (deg === undefined) return;
                            onMutateMod((d) => {
                              const targetWp = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                                ?.behavior?.waypoints[selectedWaypointRef.index];
                              if (targetWp) targetWp.rotY = Number(degToRad(deg).toFixed(4));
                            });
                          }}
                          className="w-14 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-center font-mono text-amber-200"
                        />
                      </div>
                    ) : (
                      <div className="text-stone-500">{tr('未指定时到达后保持行进方向')}</div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <Field label={tr('停留秒数')}>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        step={0.5}
                        value={selectedWaypoint.waitSec ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          onMutateMod((d) => {
                            const targetWp = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                              ?.behavior?.waypoints[selectedWaypointRef.index];
                            if (targetWp) targetWp.waitSec = v;
                          });
                        }}
                        className="w-full rounded border border-stone-700 bg-stone-950 px-1.5 py-1 font-mono text-stone-100"
                      />
                    </Field>
                    <Field label={tr('移动动作')}>
                      <input
                        value={selectedWaypoint.moveAnimation ?? ''}
                        placeholder={selectedWaypointNpc.behavior?.moveAnimation || 'walk'}
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          onMutateMod((d) => {
                            const targetWp = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                              ?.behavior?.waypoints[selectedWaypointRef.index];
                            if (!targetWp) return;
                            if (val) targetWp.moveAnimation = val;
                            else delete targetWp.moveAnimation;
                          });
                        }}
                        className="w-full rounded border border-stone-700 bg-stone-950 px-1.5 py-1 font-mono text-stone-100"
                      />
                    </Field>
                    <Field label={tr('到达动作')}>
                      <input
                        value={selectedWaypoint.arriveAnimation ?? ''}
                        placeholder={selectedWaypointNpc.behavior?.arriveAnimation || 'idle'}
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          onMutateMod((d) => {
                            const targetWp = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.npcs.find((x) => x.id === selectedWaypointNpc.id)
                              ?.behavior?.waypoints[selectedWaypointRef.index];
                            if (!targetWp) return;
                            if (val) targetWp.arriveAnimation = val;
                            else delete targetWp.arriveAnimation;
                          });
                        }}
                        className="w-full rounded border border-stone-700 bg-stone-950 px-1.5 py-1 font-mono text-stone-100"
                      />
                    </Field>
                  </div>
                  {(selectedWaypointNpc.behavior?.waypoints.length ?? 0) > 1 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {selectedWaypointNpc.behavior!.waypoints.map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            onSelectTarget({
                              kind: 'waypoint',
                              id: makeWaypointEntityId(selectedWaypointNpc.id, i),
                            })
                          }
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                            i === selectedWaypointRef.index
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                              : 'border-stone-700 bg-stone-900 text-stone-400 hover:text-stone-100'
                          }`}
                        >
                          #{i + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </ComponentSection>
              </>
            )}

            {/* === CHEST === */}
            {selectedChest && (
              <>
                {(selectedChest.embeddedInScene || selectedChest.targetNodePaths?.length) && (
                  <div className="space-y-1.5 rounded-lg border border-amber-700/40 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                    <div>{tr('当前宝箱关联实景 GLB 内置网格，移动/旋转/缩放将同步作用于场景模型。')}</div>
                    <button
                      type="button"
                      onClick={() => onDetachBakedEntity('chest', selectedChest.id)}
                      className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Unlink className="h-3 w-3" /> {tr('脱离烘焙网格（转为独立宝箱模型）')}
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
                  <Field label={tr('朝向 ({val}°)', { val: radToDeg(selectedChest.rotY) })}>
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
                  title={tr('Chest & Loot (宝箱与奖励)')}
                  icon={<Package className="h-3.5 w-3.5 text-amber-400" />}
                  accent="amber"
                >
                  <Field label={tr('宝箱名称')}>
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
                    label={tr('自定义宝箱模型 (gltfUrl，可选)')}
                    value={selectedChest.gltfUrl ?? ''}
                    category="chest"
                    placeholder={tr('留空使用默认宝箱/内置网格')}
                    onChange={(url) =>
                      onMutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.gltfUrl = url || undefined;
                      })
                    }
                  />
                  <Field label={tr('内含银两')}>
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
                        {tr('内含物品 (')}{selectedChest.items.length})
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
                        {tr('+ 添加物品')}
                      </button>
                    </div>
                    {selectedChest.items.length === 0 ? (
                      <div className="text-[10px] text-stone-500">{tr('暂无物品')}</div>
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
                    <Field label={tr('开启后表现')}>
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
                        <option value="setOpened">{tr('保持开盖')}</option>
                        <option value="hide">{tr('开启后消失')}</option>
                      </select>
                    </Field>
                    <Field label={tr('解锁 Flag')}>
                      <input
                        value={selectedChest.requiredFlag ?? ''}
                        placeholder={tr('可选')}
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
                    {tr('上锁宝箱')}
                  </label>
                  <Field label={tr('自定义交互事件')}>
                    <EventSelect
                      value={selectedChest.eventId ?? ''}
                      emptyLabel={tr('（默认直接开箱领奖）')}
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
                  <Field label={tr('使用钥匙物品事件')}>
                    <EventSelect
                      value={selectedChest.useItemEventId ?? ''}
                      emptyLabel={tr('（无）')}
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
                <ComponentSection title={tr('Portal Target (传送配置)')} icon={<Compass className="h-3.5 w-3.5 text-cyan-400" />}>
                  <Field label={tr('传送点标题')}>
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
                  <Field label={tr('目标场景')}>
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
                    <Field label={tr('触发半径 (m)')}>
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
                    <Field label={tr('通行 Flag（可选）')}>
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
                    {tr('默认隐藏传送点')}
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
                      {tr('指定目标落点坐标')}
                    </label>
                    {selectedPortal.targetSpawn && (
                      <Vec3Fields
                        label={tr('目标落点')}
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
                  title={tr('Trigger Volume (区域触发器)')}
                  icon={<Zap className="h-3.5 w-3.5 text-purple-400" />}
                  accent="purple"
                >
                  <Field label={tr('触发器名称')}>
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
                  <Field label={tr('触发事件')}>
                    <EventSelect
                      value={selectedTrigger.eventId}
                      emptyLabel={tr('（请选择事件）')}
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
                  <Field label={tr('触发半径 (m)')}>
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
                    {tr('仅触发一次 (once)')}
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
                    {tr('走入自动触发 (autoTrigger)')}
                  </label>
                </ComponentSection>
              </>
            )}

            {/* === GLB SCENE NODE === */}
            {selectedSceneNodePath && (
              <>
                <div className="space-y-1.5 rounded-lg border border-sky-700/40 bg-sky-950/30 p-2.5 text-[11px] text-sky-200">
                  <div className="font-semibold">{tr('实景物体节点 (GLB Node)')}</div>
                  <div className="break-all font-mono text-[10px] text-sky-300">
                    {selectedSceneNodePath}
                  </div>
                  <div className="text-[10px] text-emerald-300/90">
                    {tr('移动、旋转、缩放或隐藏墙体/障碍物时，碰撞盒与可行走范围实时同步更新。')}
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
                        {tr('选中父级节点')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onDuplicateSelected}
                      className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <Copy className="h-2.5 w-2.5" /> {tr('复制为独立摆件')}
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
                        label={tr('Rotation (度)')}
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
                        {tr('Active / 在场景中显示此节点')}
                      </label>
                      <label className="flex items-center gap-2 text-stone-300">
                        <input
                          type="checkbox"
                          checked={selectedSceneNodeOverride?.collidable !== false}
                          onChange={(e) =>
                            onUpdateSceneNodeOverride(selectedSceneNodePath, {
                              collidable: e.target.checked,
                            })
                          }
                          className="accent-sky-400"
                        />
                        {tr('启用碰撞阻挡（阻挡角色穿行）')}
                      </label>
                      <label
                        className="flex items-center gap-2 text-stone-300"
                        title={tr('取消勾选可将带待机动画的内置节点（如雕像）定格在第一帧')}
                      >
                        <input
                          type="checkbox"
                          checked={selectedSceneNodeOverride?.animate !== false}
                          onChange={(e) =>
                            onUpdateSceneNodeOverride(selectedSceneNodePath, {
                              animate: e.target.checked,
                            })
                          }
                          className="accent-sky-400"
                        />
                        {tr('播放内置动画（取消则定格首帧）')}
                      </label>
                      <Field label={tr('自发光 Emissive 覆盖（可选）')}>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={selectedSceneNodeOverride?.emissive || '#ffaa44'}
                            onChange={(e) =>
                              onUpdateSceneNodeOverride(selectedSceneNodePath, {
                                emissive: e.target.value,
                                emissiveIntensity: selectedSceneNodeOverride?.emissiveIntensity ?? 1.5,
                              })
                            }
                            className="h-7 w-10 rounded border border-stone-700 bg-stone-950"
                          />
                          <input
                            value={selectedSceneNodeOverride?.emissive ?? ''}
                            placeholder={tr('默认（按原模型自发光）')}
                            onChange={(e) =>
                              onUpdateSceneNodeOverride(selectedSceneNodePath, {
                                emissive: e.target.value || undefined,
                              })
                            }
                            className="inp flex-1"
                          />
                        </div>
                      </Field>
                      <Field
                        label={tr('自发光强度 ({val})', {
                          val: (selectedSceneNodeOverride?.emissiveIntensity ?? 1).toFixed(2),
                        })}
                      >
                        <input
                          type="range"
                          min={0}
                          max={10}
                          step={0.1}
                          value={selectedSceneNodeOverride?.emissiveIntensity ?? 1}
                          onChange={(e) =>
                            onUpdateSceneNodeOverride(selectedSceneNodePath, {
                              emissiveIntensity: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-400"
                        />
                      </Field>
                      <button
                        type="button"
                        onClick={() => onResetSceneNodeOverride(selectedSceneNodePath)}
                        className="flex w-full items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-900 py-1.5 text-[11px] text-stone-300 hover:border-amber-500 hover:text-amber-200"
                      >
                        <RotateCcw className="h-3 w-3" /> {tr('恢复场景原位与初始显隐')}
                      </button>
                    </ComponentSection>
                  );
                })()}
              </>
            )}

            {/* === SCENE LIGHT (#1548) === */}
            {selectedLight && (
              <>
                <ComponentSection
                  title={tr('Light Transform (灯光位置与朝向)')}
                  icon={<Lightbulb className="h-3.5 w-3.5 text-yellow-300" />}
                  accent="amber"
                >
                  <Vec3Fields
                    label="Position"
                    val={selectedLight.position}
                    onChange={(v) =>
                      onMutateMod((d) => {
                        const l = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.lights?.find((x) => x.id === selectedLight.id);
                        if (l) l.position = v;
                      })
                    }
                  />
                  {selectedLight.type !== 'point' && (
                    <Vec3Fields
                      label={tr('Rotation (度 · -Z 为照射方向)')}
                      step={5}
                      val={{
                        x: radToDeg(selectedLight.rotation?.x ?? -Math.PI / 3),
                        y: radToDeg(selectedLight.rotation?.y ?? 0),
                        z: radToDeg(selectedLight.rotation?.z ?? 0),
                      }}
                      onChange={(v) =>
                        onMutateMod((d) => {
                          const l = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.lights?.find((x) => x.id === selectedLight.id);
                          if (l) {
                            l.rotation = {
                              x: degToRad(v.x),
                              y: degToRad(v.y),
                              z: degToRad(v.z),
                            };
                          }
                        })
                      }
                    />
                  )}
                </ComponentSection>

                <ComponentSection
                  title={tr('Light Parameters (光源参数)')}
                  icon={<Sparkles className="h-3.5 w-3.5 text-yellow-300" />}
                >
                  <Field label={tr('灯光名称')}>
                    <input
                      value={selectedLight.name}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const l = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.lights?.find((x) => x.id === selectedLight.id);
                          if (l) l.name = e.target.value;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <Field label={tr('光源类型')}>
                    <select
                      value={selectedLight.type}
                      onChange={(e) =>
                        onMutateMod((d) => {
                          const l = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.lights?.find((x) => x.id === selectedLight.id);
                          if (l) l.type = e.target.value as SceneLightType;
                        })
                      }
                      className="inp"
                    >
                      <option value="point">{tr('点光源 (PointLight)')}</option>
                      <option value="spot">{tr('聚光灯 (SpotLight)')}</option>
                      <option value="directional">{tr('平行补光 (DirectionalLight)')}</option>
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={tr('光色 Color')}>
                      <input
                        type="color"
                        value={selectedLight.color || '#ffe3b3'}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const l = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.lights?.find((x) => x.id === selectedLight.id);
                            if (l) l.color = e.target.value;
                          })
                        }
                        className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                      />
                    </Field>
                    <Field label={tr('强度 ({val})', { val: selectedLight.intensity.toFixed(2) })}>
                      <input
                        type="range"
                        min={0}
                        max={20}
                        step={0.1}
                        value={selectedLight.intensity}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const l = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.lights?.find((x) => x.id === selectedLight.id);
                            if (l) l.intensity = Number(e.target.value);
                          })
                        }
                        className="w-full accent-yellow-300"
                      />
                    </Field>
                  </div>
                  {selectedLight.type !== 'directional' && (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label={tr('照射半径 ({val}m)', { val: selectedLight.distance.toFixed(1) })}>
                        <input
                          type="range"
                          min={0}
                          max={60}
                          step={0.5}
                          value={selectedLight.distance}
                          onChange={(e) =>
                            onMutateMod((d) => {
                              const l = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.lights?.find((x) => x.id === selectedLight.id);
                              if (l) l.distance = Number(e.target.value);
                            })
                          }
                          className="w-full accent-yellow-300"
                        />
                      </Field>
                      <Field label={tr('衰减 Decay ({val})', { val: selectedLight.decay.toFixed(2) })}>
                        <input
                          type="range"
                          min={0}
                          max={3}
                          step={0.05}
                          value={selectedLight.decay}
                          onChange={(e) =>
                            onMutateMod((d) => {
                              const l = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.lights?.find((x) => x.id === selectedLight.id);
                              if (l) l.decay = Number(e.target.value);
                            })
                          }
                          className="w-full accent-yellow-300"
                        />
                      </Field>
                    </div>
                  )}
                  {selectedLight.type === 'spot' && (
                    <div className="grid grid-cols-2 gap-2">
                      <Field label={tr('光锥角 ({val}°)', { val: Math.round(selectedLight.angleDeg) })}>
                        <input
                          type="range"
                          min={5}
                          max={85}
                          step={1}
                          value={selectedLight.angleDeg}
                          onChange={(e) =>
                            onMutateMod((d) => {
                              const l = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.lights?.find((x) => x.id === selectedLight.id);
                              if (l) l.angleDeg = Number(e.target.value);
                            })
                          }
                          className="w-full accent-yellow-300"
                        />
                      </Field>
                      <Field label={tr('羽化 Penumbra ({val})', { val: selectedLight.penumbra.toFixed(2) })}>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={selectedLight.penumbra}
                          onChange={(e) =>
                            onMutateMod((d) => {
                              const l = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.lights?.find((x) => x.id === selectedLight.id);
                              if (l) l.penumbra = Number(e.target.value);
                            })
                          }
                          className="w-full accent-yellow-300"
                        />
                      </Field>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 pt-1">
                    <label className="flex items-center gap-1.5 text-stone-300">
                      <input
                        type="checkbox"
                        checked={selectedLight.enabled !== false}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const l = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.lights?.find((x) => x.id === selectedLight.id);
                            if (l) l.enabled = e.target.checked;
                          })
                        }
                        className="accent-yellow-300"
                      />
                      {tr('启用光源')}
                    </label>
                    <label className="flex items-center gap-1.5 text-stone-300">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedLight.castShadow)}
                        onChange={(e) =>
                          onMutateMod((d) => {
                            const l = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.lights?.find((x) => x.id === selectedLight.id);
                            if (l) l.castShadow = e.target.checked;
                          })
                        }
                        className="accent-yellow-300"
                      />
                      {tr('投射实时阴影（受画质配额限制）')}
                    </label>
                  </div>
                </ComponentSection>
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
                  {tr('玩家进入该场景时的默认落点与朝向，可在 3D 视口中直接拖拽绿色出生点信标。')}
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
                <Field label={tr('初始朝向 ({val}°)', { val: radToDeg(scene.spawnPoint.rotY) })}>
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
              title={tr('Scene Info (场景信息)')}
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
                    {tr('设为初始')}
                  </button>
                ) : (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    {tr('初始场景')}
                  </span>
                )
              }
            >
              <Field label={tr('场景 ID')}>
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <input
                      data-testid="scene-id-input"
                      value={sceneIdDraft}
                      onChange={(e) => {
                        setSceneIdDraft(e.target.value);
                        if (sceneIdError) setSceneIdError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && onRenameSceneId && sceneIdDraft.trim() !== scene.id) {
                          e.preventDefault();
                          const res = onRenameSceneId(scene.id, sceneIdDraft);
                          if (!res.ok) {
                            setSceneIdError(res.error || tr('重命名场景 ID 失败'));
                          } else {
                            setSceneIdError('');
                            if (res.scriptWarnings.length > 0) {
                              setSceneIdNotice(
                                tr('已更新 {count} 处引用；请检查脚本中的硬编码 ID：{scripts}', {
                                  count: res.updatedRefs,
                                  scripts: res.scriptWarnings.slice(0, 3).join(', '),
                                })
                              );
                            } else if (res.matchingShopIds.length > 0) {
                              setSceneIdNotice(
                                tr('已更新 {count} 处引用；发现同名商店 ID ({shops}) 未自动改动', {
                                  count: res.updatedRefs,
                                  shops: res.matchingShopIds.join(', '),
                                })
                              );
                            } else {
                              setSceneIdNotice(tr('已重命名为 {id}（同步更新 {count} 处引用）', { id: res.newId, count: res.updatedRefs }));
                            }
                          }
                        } else if (e.key === 'Escape') {
                          setSceneIdDraft(scene.id);
                          setSceneIdError('');
                        }
                      }}
                      className="inp min-w-0 flex-1 font-mono"
                    />
                    {onRenameSceneId && sceneIdDraft.trim() !== scene.id && (
                      <button
                        type="button"
                        data-testid="scene-id-apply-btn"
                        onClick={() => {
                          const res = onRenameSceneId(scene.id, sceneIdDraft);
                          if (!res.ok) {
                            setSceneIdError(res.error || tr('重命名场景 ID 失败'));
                          } else {
                            setSceneIdError('');
                            if (res.scriptWarnings.length > 0) {
                              setSceneIdNotice(
                                tr('已更新 {count} 处引用；请检查脚本中的硬编码 ID：{scripts}', {
                                  count: res.updatedRefs,
                                  scripts: res.scriptWarnings.slice(0, 3).join(', '),
                                })
                              );
                            } else if (res.matchingShopIds.length > 0) {
                              setSceneIdNotice(
                                tr('已更新 {count} 处引用；发现同名商店 ID ({shops}) 未自动改动', {
                                  count: res.updatedRefs,
                                  shops: res.matchingShopIds.join(', '),
                                })
                              );
                            } else {
                              setSceneIdNotice(tr('已重命名为 {id}（同步更新 {count} 处引用）', { id: res.newId, count: res.updatedRefs }));
                            }
                          }
                        }}
                        className="shrink-0 rounded border border-amber-500/70 bg-amber-500/20 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30"
                      >
                        {tr('应用')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(scene.id);
                      }}
                      title={tr('复制场景 ID')}
                      className="shrink-0 rounded border border-stone-700 bg-stone-900 p-1 text-stone-400 hover:border-amber-500 hover:text-amber-200"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                  {sceneIdError && (
                    <div className="text-[10px] text-rose-400">{sceneIdError}</div>
                  )}
                  {sceneIdNotice && !sceneIdError && (
                    <div className="text-[10px] text-amber-300/90">{sceneIdNotice}</div>
                  )}
                </div>
              </Field>
              <Field label={tr('场景名称')}>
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
              <Field label={tr('副标题')}>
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
              <Field label={tr('场景用途分类')}>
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
                  <option value="explore">{tr('探索场景（自由漫游 / 城镇 / 迷宫）')}</option>
                  <option value="world">{tr('江湖大地图（锁定俯视视角）')}</option>
                  <option value="battle">{tr('3D 战斗场景（供战场编辑与战斗调用）')}</option>
                </select>
              </Field>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(84px,1fr))] gap-2">
                <Field label={tr('地面边长(m)')}>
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
                <Field label={tr('环境光颜色')}>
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
                <Field label={tr('雾效颜色')}>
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
              {!scene.isBattleScene && (() => {
                const rules = resolveModRules(mod.rules);
                const hasSceneSpeed = typeof scene.playerSpeed === 'number';
                const hasRuleSpeed = scene.isWorldMap
                  ? rules.worldMapPlayerSpeed !== null
                  : rules.explorePlayerSpeed !== null;
                const effectiveSpeed = resolveScenePlayerSpeed(scene, rules);
                return (
                  <Field
                    label={tr('玩家移动速度 (m/s，留空沿用工程设置)')}
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={1}
                        max={40}
                        step={0.5}
                        value={scene.playerSpeed ?? ''}
                        placeholder={String(effectiveSpeed)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          onMutateMod((d) => {
                            const s = d.scenes.find((x) => x.id === scene.id);
                            if (!s) return;
                            if (raw === '') delete s.playerSpeed;
                            else s.playerSpeed = Math.max(1, Math.min(40, Number(raw) || effectiveSpeed));
                          });
                        }}
                        className="inp flex-1 font-mono"
                      />
                      <span className="shrink-0 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300">
                        {effectiveSpeed.toFixed(1).replace(/\.0$/, '')} m/s{' '}
                        {hasSceneSpeed
                          ? tr('(本场景)')
                          : hasRuleSpeed
                            ? tr('(工程设置)')
                            : tr('(默认)')}
                      </span>
                      {hasSceneSpeed && (
                        <button
                          type="button"
                          onClick={() =>
                            onMutateMod((d) => {
                              const s = d.scenes.find((x) => x.id === scene.id);
                              if (s) delete s.playerSpeed;
                            })
                          }
                          className="shrink-0 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-400 hover:text-white"
                        >
                          {tr('重置')}
                        </button>
                      )}
                    </div>
                  </Field>
                );
              })()}
            </ComponentSection>

            <div data-scene-lighting tabIndex={-1} className="scroll-mt-2 outline-none">
              {atmospherePanel}
            </div>

            <ComponentSection
              title={tr('Scene Lights (自定义灯光 · {count})', { count: scene.lights?.length ?? 0 })}
              icon={<Lightbulb className="h-3.5 w-3.5 text-yellow-300" />}
              defaultOpen={(scene.lights?.length ?? 0) > 0}
            >
              <div className="grid grid-cols-3 gap-1">
                {(['point', 'spot', 'directional'] as const).map((lt) => (
                  <button
                    key={lt}
                    type="button"
                    onClick={() => onAddSceneLight?.(lt)}
                    className="rounded border border-yellow-600/40 bg-yellow-950/30 py-1 text-[10px] font-medium text-yellow-200 hover:bg-yellow-900/40"
                  >
                    + {lt === 'point' ? tr('点光源') : lt === 'spot' ? tr('聚光灯') : tr('平行光')}
                  </button>
                ))}
              </div>
              {scene.sceneGltfUrl && onExtractGlbLights && (
                <button
                  type="button"
                  onClick={onExtractGlbLights}
                  className="flex w-full items-center justify-center gap-1 rounded border border-sky-700/50 bg-sky-950/30 py-1.5 text-[11px] text-sky-200 hover:bg-sky-900/40"
                >
                  <Sparkles className="h-3 w-3" /> {tr('从底图 GLB 提取内置灯光 (KHR_lights_punctual)')}
                </button>
              )}
              {(scene.lights?.length ?? 0) > 0 && (
                <div className="space-y-1 pt-1">
                  {(scene.lights ?? []).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => onSelectTarget({ kind: 'light', id: l.id })}
                      className="flex w-full items-center justify-between rounded border border-stone-800 bg-stone-950/70 px-2 py-1 text-left text-[11px] hover:border-yellow-500/50"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
                          style={{ backgroundColor: l.enabled !== false ? l.color : '#44403c' }}
                        />
                        <span className="truncate text-stone-200">{l.name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-stone-400">
                        {l.type} · {l.intensity.toFixed(1)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </ComponentSection>

            <ComponentSection
              title={tr('Audio (背景音乐)')}
              icon={<Music className="h-3.5 w-3.5 text-sky-400" />}
              defaultOpen={false}
            >
              <AudioAssetField
                label={tr('进入场景背景音乐 (bgmId)')}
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
                label={tr('离开场景背景音乐 (outMusicId，可选)')}
                kind="bgm"
                value={scene.outMusicId ?? ''}
                onChange={(val) =>
                  onMutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.outMusicId = val || undefined;
                  })
                }
              />
              <ImageAssetField
                label={tr('专属加载背景图 (loadingImageUrl，可选)')}
                category="ui"
                value={scene.loadingImageUrl ?? ''}
                placeholder={tr('留空则使用图池或默认封面')}
                onChange={(val) =>
                  onMutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.loadingImageUrl = val.trim() || undefined;
                  })
                }
              />
            </ComponentSection>

            <ComponentSection
              title={tr('3D Scene Base Model (实景底图)')}
              icon={<Layers className="h-3.5 w-3.5 text-emerald-400" />}
              defaultOpen={false}
            >
              <ModelSelectorField
                label={
                  scene.isBattleScene
                    ? tr('3D 战斗场景模型（内置/导入 .glb/.gltf/.fbx/.obj）')
                    : tr('实景 3D 模型（内置/导入 .glb/.gltf/.fbx/.obj）')
                }
                value={scene.sceneGltfUrl ?? ''}
                category="scene"
                builtinKind={scene.isBattleScene ? 'battleScene' : 'scene'}
                placeholder={tr('留空则使用程序化武侠地形')}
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
              <Field label={tr('实景 Meta JSON URL（可选）')}>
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
                    {tr('打开地编工具面板')}
                    <span className="block text-[10px] font-normal text-stone-400">
                      {tr('地形')} {terrainHeightCount} {tr('点 · 地表')} {terrainSplatCount} {tr('点 · 寻路')} {walkableCellsCount} {tr('格')}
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
                    {tr('前往「战场编辑」模块')}
                    <span className="block text-[10px] font-normal text-stone-400">
                      {tr('配置战棋棋盘、障碍格与敌我出生点')}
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

const NpcPortraitImg: React.FC<{
  portraitId?: string;
  name: string;
  headPrefix: string;
}> = ({ portraitId, name, headPrefix }) => {
  const isLocal = Boolean(portraitId && isLocalModAssetPath(portraitId));
  const { url, pending } = useResolvedAsset(isLocal ? portraitId! : '');
  const src = isLocal
    ? pending
      ? ''
      : url || getFallbackPortraitUrl(portraitId, name)
    : getPortraitUrl(portraitId, name, headPrefix);
  if (!src) {
    return <div className="h-10 w-10 animate-pulse rounded-lg border border-amber-500/40 bg-stone-950" />;
  }
  return (
    <img
      src={src}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(portraitId, name);
      }}
      alt={name}
      className="h-10 w-10 rounded-lg border border-amber-500/40 object-cover"
    />
  );
};
