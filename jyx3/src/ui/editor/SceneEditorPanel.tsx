import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  Compass,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Grid3X3,
  MapPin,
  Maximize2,
  Move,
  Package,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react';
import { getFallbackPortraitUrl, getPortraitUrl } from '../../assets/jyx2Assets';
import type { PropKind, SceneTheme } from '../../core/schema/modSchema';
import { SceneRenderer, type ScreenLabelItem } from '../../engine/SceneRenderer';
import { useEditorStore, type EditorPlacementTool } from '../../store/editorStore';

const PROP_CATALOG: Array<{ kind: PropKind; label: string }> = [
  { kind: 'pavilion', label: '凉亭' },
  { kind: 'house', label: '民居/客栈' },
  { kind: 'gate', label: '山门牌楼' },
  { kind: 'pagoda', label: '古塔/剑阁' },
  { kind: 'bridge', label: '木石桥' },
  { kind: 'lantern', label: '石灯笼' },
  { kind: 'banner', label: '战旗' },
  { kind: 'altar', label: '祭坛' },
  { kind: 'pine', label: '松树' },
  { kind: 'bamboo', label: '翠竹' },
  { kind: 'rock', label: '山石' },
  { kind: 'water', label: '水池' },
  { kind: 'campfire', label: '篝火' },
  { kind: 'blossom_tree', label: '桃花树' },
];

const THEMES: SceneTheme[] = [
  'village',
  'bamboo',
  'manor',
  'world',
  'altar',
  'snow',
  'night_inn',
];

function getToolPreviewColor(tool: EditorPlacementTool | null): number {
  if (!tool) return 0xf59e0b;
  if (tool.kind === 'npc') return 0x38bdf8;
  if (tool.kind === 'chest') return 0xf59e0b;
  if (tool.kind === 'portal') return 0x22d3ee;
  if (tool.kind === 'trigger') return 0xa855f7;
  if (tool.kind === 'spawn') return 0x10b981;
  return 0xfbbf24;
}

function describePlacementTool(tool: EditorPlacementTool): string {
  if (tool.kind === 'prop') {
    const lbl = PROP_CATALOG.find((p) => p.kind === tool.propKind)?.label ?? tool.propKind;
    return `3D 摆件：${lbl}`;
  }
  if (tool.kind === 'npc') return 'NPC 实体';
  if (tool.kind === 'chest') return '宝箱';
  if (tool.kind === 'portal') return '场景传送点';
  if (tool.kind === 'trigger') return '区域触发器';
  return '玩家出生点';
}

function radToDeg(rad: number): number {
  return Math.round((rad * 180) / Math.PI);
}

function degToRad(deg: number): number {
  return Number(((deg * Math.PI) / 180).toFixed(3));
}

export const SceneEditorPanel: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [gridSnap, setGridSnap] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [screenLabels, setScreenLabels] = useState<ScreenLabelItem[]>([]);
  const [outlinerQuery, setOutlinerQuery] = useState('');
  const [outlinerFilter, setOutlinerFilter] = useState<
    'all' | 'npc' | 'chest' | 'portal' | 'trigger' | 'prop'
  >('all');

  const [brushCharId, setBrushCharId] = useState('');
  const [brushNpcKind, setBrushNpcKind] = useState<'npc' | 'bed' | 'object'>('npc');
  const [brushChestSilver, setBrushChestSilver] = useState(100);
  const [brushPortalTargetId, setBrushPortalTargetId] = useState('');
  const [brushTriggerEventId, setBrushTriggerEventId] = useState('');

  const [atmo, setAtmo] = useState({
    sunElevation: 38,
    exposure: 1.0,
    bloomStrength: 0.0,
    fogDensity: 0.0,
  });

  const {
    mod,
    selectedSceneId,
    selectedTarget,
    gizmoMode,
    paintTool,
    placementTool,
    continuousPlace,
    setSelectedSceneId,
    setSelectedTarget,
    setGizmoMode,
    setPaintTool,
    setPlacementTool,
    setContinuousPlace,
    setActiveTab,
    mutateMod,
    beginTransformDrag,
    endTransformDrag,
    updateEntityTransform,
    duplicateSelectedEntity,
    deleteSelectedEntity,
    createNewScene,
    duplicateScene,
    deleteScene,
    placeEntityAt,
    createQuickDialogueEventForNpc,
    paintBattleCell,
  } = useEditorStore();

  const scene = mod.scenes.find((s) => s.id === selectedSceneId) ?? mod.scenes[0];

  const resolvedBrushCharId =
    brushCharId && mod.characters.some((c) => c.id === brushCharId)
      ? brushCharId
      : mod.characters[0]?.id ?? '';
  const resolvedBrushPortalTarget =
    brushPortalTargetId && mod.scenes.some((s) => s.id === brushPortalTargetId)
      ? brushPortalTargetId
      : mod.scenes.find((s) => s.id !== scene?.id)?.id ?? mod.scenes[0]?.id ?? '';
  const resolvedBrushTriggerEvent =
    brushTriggerEventId && mod.events.some((e) => e.id === brushTriggerEventId)
      ? brushTriggerEventId
      : mod.events[0]?.id ?? '';

  const luaScriptKeys = useMemo(
    () => Object.keys(mod.luaScripts ?? {}).sort((a, b) => Number(a) - Number(b)),
    [mod.luaScripts]
  );

  const callbacksRef = useRef({
    setSelectedTarget,
    beginTransformDrag,
    endTransformDrag,
    updateEntityTransform,
    placeEntityAt,
    setPlacementTool,
    paintBattleCell,
  });
  callbacksRef.current = {
    setSelectedTarget,
    beginTransformDrag,
    endTransformDrag,
    updateEntityTransform,
    placeEntityAt,
    setPlacementTool,
    paintBattleCell,
  };

  const lastLoadedSceneKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const renderer = new SceneRenderer(el, {
      onEditorSelect: (t) => callbacksRef.current.setSelectedTarget(t),
      onEditorTransformStart: () => callbacksRef.current.beginTransformDrag(),
      onEditorTransform: (t, pos, rot, sc) =>
        callbacksRef.current.updateEntityTransform(t, pos, rot, sc, false),
      onEditorTransformEnd: () => callbacksRef.current.endTransformDrag(),
      onEditorPlaceAt: (pos) => callbacksRef.current.placeEntityAt(pos),
      onEditorCancelPlace: () => callbacksRef.current.setPlacementTool(null),
      onEditorPaintCell: (coord) => callbacksRef.current.paintBattleCell(coord.col, coord.row),
      onScreenLabels: (items) => setScreenLabels(items),
      onSceneLoading: (loading) => setSceneLoading(loading),
    });
    renderer.setMode('editor');
    rendererRef.current = renderer;
    return () => {
      lastLoadedSceneKeyRef.current = null;
      setSceneLoading(false);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !scene) return;
    renderer.setCharacterCatalog(
      mod.characters.map((c) => ({
        id: c.id,
        name: c.name,
        modelStyle: c.modelStyle,
        gltfUrl: c.gltfUrl,
      }))
    );
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId);
    const loadKey = `${scene.id}|${scene.sceneGltfUrl ?? ''}|${scene.sceneMetaUrl ?? ''}|${scene.groundSize}|${scene.isWorldMap}`;
    if (lastLoadedSceneKeyRef.current !== loadKey) {
      lastLoadedSceneKeyRef.current = loadKey;
      renderer.loadScene(scene, protDef?.modelStyle ?? 'hero', protDef?.gltfUrl);
      renderer.setMode('editor');
    } else if (!renderer.isEditorDragging()) {
      renderer.syncEditorEntities(scene);
    }
    renderer.setEditorSelection(selectedTarget);
    renderer.setEditorPaintActive(paintTool !== 'off');
    renderer.setEditorPlaceActive(Boolean(placementTool));
    renderer.setEditorPlacePreviewColor(getToolPreviewColor(placementTool));
  }, [scene, mod.characters, mod.protagonistId]);

  useEffect(() => {
    rendererRef.current?.setGizmoMode(gizmoMode);
  }, [gizmoMode]);

  useEffect(() => {
    rendererRef.current?.setEditorSelection(selectedTarget);
  }, [selectedTarget]);

  useEffect(() => {
    rendererRef.current?.setEditorPaintActive(paintTool !== 'off');
    rendererRef.current?.rebuildEditorGrid();
  }, [paintTool, scene?.battleGrid]);

  useEffect(() => {
    rendererRef.current?.setEditorPlaceActive(Boolean(placementTool));
    rendererRef.current?.setEditorPlacePreviewColor(getToolPreviewColor(placementTool));
  }, [placementTool]);

  useEffect(() => {
    rendererRef.current?.setGridSnap(gridSnap);
  }, [gridSnap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'd') {
        e.preventDefault();
        duplicateSelectedEntity();
        return;
      }
      if (k === 'w') setGizmoMode('translate');
      else if (k === 'e') setGizmoMode('rotate');
      else if (k === 'r') setGizmoMode('scale');
      else if (k === 'f') rendererRef.current?.focusSelection();
      else if (k === 'delete' || k === 'backspace') deleteSelectedEntity();
      else if (e.key === 'Escape') {
        if (placementTool) setPlacementTool(null);
        else setSelectedTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    setGizmoMode,
    deleteSelectedEntity,
    duplicateSelectedEntity,
    placementTool,
    setPlacementTool,
    setSelectedTarget,
  ]);

  if (!scene) return null;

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

  const snapSelectedToGround = () => {
    if (!selectedTarget || !rendererRef.current) return;
    const renderer = rendererRef.current;
    mutateMod((d) => {
      const sc = d.scenes.find((s) => s.id === scene.id);
      if (!sc) return;
      if (selectedTarget.kind === 'prop') {
        const p = sc.props.find((x) => x.id === selectedTarget.id);
        if (p) p.position.y = renderer.sampleGroundHeight(p.position.x, p.position.z);
      } else if (selectedTarget.kind === 'npc') {
        const n = sc.npcs.find((x) => x.id === selectedTarget.id);
        if (n) n.position.y = renderer.sampleGroundHeight(n.position.x, n.position.z);
      } else if (selectedTarget.kind === 'chest') {
        const c = sc.chests.find((x) => x.id === selectedTarget.id);
        if (c) c.position.y = renderer.sampleGroundHeight(c.position.x, c.position.z);
      } else if (selectedTarget.kind === 'portal') {
        const p = sc.portals.find((x) => x.id === selectedTarget.id);
        if (p) p.position.y = renderer.sampleGroundHeight(p.position.x, p.position.z);
      } else if (selectedTarget.kind === 'trigger') {
        const t = sc.triggers.find((x) => x.id === selectedTarget.id);
        if (t) t.position.y = renderer.sampleGroundHeight(t.position.x, t.position.z);
      } else if (selectedTarget.kind === 'spawn') {
        sc.spawnPoint.y = renderer.sampleGroundHeight(sc.spawnPoint.x, sc.spawnPoint.z);
      }
    });
  };

  const placeAtViewportCenter = () => {
    const pt = rendererRef.current?.getEditorTargetPoint() ?? {
      x: scene.spawnPoint.x,
      y: scene.spawnPoint.y,
      z: scene.spawnPoint.z,
    };
    if (placementTool) {
      placeEntityAt(pt);
    } else {
      setPlacementTool({ kind: 'chest', silver: brushChestSilver });
      useEditorStore.getState().placeEntityAt(pt);
    }
  };

  const queryLower = outlinerQuery.trim().toLowerCase();
  const matchQuery = (txt: string) => !queryLower || txt.toLowerCase().includes(queryLower);

  const selectedNpcCharacter = selectedNpc
    ? mod.characters.find((c) => c.id === selectedNpc.characterId)
    : undefined;

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Left Outliner & Full Asset/Entity Placement Palette */}
      <div className="flex w-72 shrink-0 flex-col border-r border-stone-800 bg-stone-900/95">
        <div className="border-b border-stone-800 p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-400">
              场景 ({mod.scenes.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={createNewScene}
                className="flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
              >
                <Plus className="h-3 w-3" /> 新建
              </button>
              <button
                onClick={() => duplicateScene(scene.id)}
                title="复制当前场景"
                className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
              >
                <Copy className="h-3 w-3" />
              </button>
              <button
                disabled={mod.scenes.length <= 1}
                onClick={() => deleteScene(scene.id)}
                title="删除当前场景"
                className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-400 hover:border-red-500 hover:text-red-300 disabled:opacity-35"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
          <select
            value={scene.id}
            onChange={(e) => setSelectedSceneId(e.target.value)}
            className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100"
          >
            {mod.scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.id}){s.id === mod.startSceneId ? ' [初始]' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Full Click-to-Place Brush Palette */}
        <div className="space-y-2.5 border-b border-stone-800 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-300">交互实体画笔</span>
            <label className="flex cursor-pointer items-center gap-1 text-[11px] text-stone-400">
              <input
                type="checkbox"
                checked={continuousPlace}
                onChange={(e) => setContinuousPlace(e.target.checked)}
                className="accent-amber-400"
              />
              连续放置
            </label>
          </div>

          <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/70 p-2 text-[11px]">
            <div className="flex items-center gap-1">
              <select
                value={resolvedBrushCharId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setBrushCharId(nextId);
                  if (placementTool?.kind === 'npc') {
                    setPlacementTool({ ...placementTool, characterId: nextId });
                  }
                }}
                className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
              >
                {mod.characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={brushNpcKind}
                onChange={(e) => {
                  const nextKind = e.target.value as 'npc' | 'bed' | 'object';
                  setBrushNpcKind(nextKind);
                  if (placementTool?.kind === 'npc') {
                    setPlacementTool({ ...placementTool, entityKind: nextKind });
                  }
                }}
                className="rounded border border-stone-800 bg-stone-900 px-1 py-1 text-stone-300"
              >
                <option value="npc">NPC</option>
                <option value="bed">床榻</option>
                <option value="object">碑石</option>
              </select>
              <button
                onClick={() =>
                  setPlacementTool(
                    placementTool?.kind === 'npc'
                      ? null
                      : {
                          kind: 'npc',
                          characterId: resolvedBrushCharId,
                          entityKind: brushNpcKind,
                        }
                  )
                }
                className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                  placementTool?.kind === 'npc'
                    ? 'border-sky-400 bg-sky-500 text-stone-950 font-bold'
                    : 'border-sky-700/60 bg-sky-950/60 text-sky-200 hover:bg-sky-900/60'
                }`}
              >
                <UserPlus className="h-3 w-3" /> 摆NPC
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1">
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  value={brushChestSilver}
                  onChange={(e) => {
                    const nextSilver = Number(e.target.value) || 0;
                    setBrushChestSilver(nextSilver);
                    if (placementTool?.kind === 'chest') {
                      setPlacementTool({ ...placementTool, silver: nextSilver });
                    }
                  }}
                  title="宝箱默认银两"
                  className="w-12 rounded border border-stone-800 bg-stone-900 px-1 py-1 text-center text-stone-200"
                />
                <button
                  onClick={() =>
                    setPlacementTool(
                      placementTool?.kind === 'chest'
                        ? null
                        : { kind: 'chest', silver: brushChestSilver }
                    )
                  }
                  className={`flex flex-1 items-center justify-center gap-1 rounded border py-1 font-medium ${
                    placementTool?.kind === 'chest'
                      ? 'border-amber-400 bg-amber-500 text-stone-950 font-bold'
                      : 'border-amber-700/60 bg-amber-950/60 text-amber-200 hover:bg-amber-900/60'
                  }`}
                >
                  <Package className="h-3 w-3" /> 放宝箱
                </button>
              </div>

              <button
                onClick={() =>
                  setPlacementTool(placementTool?.kind === 'spawn' ? null : { kind: 'spawn' })
                }
                className={`flex items-center justify-center gap-1 rounded border py-1 font-medium ${
                  placementTool?.kind === 'spawn'
                    ? 'border-emerald-400 bg-emerald-500 text-stone-950 font-bold'
                    : 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/60'
                }`}
              >
                <MapPin className="h-3 w-3" /> 设出生点
              </button>
            </div>

            <div className="flex items-center gap-1">
              <select
                value={resolvedBrushPortalTarget}
                onChange={(e) => {
                  const nextTarget = e.target.value;
                  setBrushPortalTargetId(nextTarget);
                  if (placementTool?.kind === 'portal') {
                    setPlacementTool({ ...placementTool, targetSceneId: nextTarget });
                  }
                }}
                className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
              >
                {mod.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    → {s.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  setPlacementTool(
                    placementTool?.kind === 'portal'
                      ? null
                      : { kind: 'portal', targetSceneId: resolvedBrushPortalTarget }
                  )
                }
                className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                  placementTool?.kind === 'portal'
                    ? 'border-cyan-400 bg-cyan-500 text-stone-950 font-bold'
                    : 'border-cyan-700/60 bg-cyan-950/60 text-cyan-200 hover:bg-cyan-900/60'
                }`}
              >
                <Compass className="h-3 w-3" /> 传送点
              </button>
            </div>

            <div className="flex items-center gap-1">
              <select
                value={resolvedBrushTriggerEvent}
                onChange={(e) => {
                  const nextEv = e.target.value;
                  setBrushTriggerEventId(nextEv);
                  if (placementTool?.kind === 'trigger') {
                    setPlacementTool({ ...placementTool, eventId: nextEv });
                  }
                }}
                className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
              >
                <option value="">（自动新建事件）</option>
                {mod.events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  setPlacementTool(
                    placementTool?.kind === 'trigger'
                      ? null
                      : { kind: 'trigger', eventId: resolvedBrushTriggerEvent }
                  )
                }
                className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                  placementTool?.kind === 'trigger'
                    ? 'border-purple-400 bg-purple-500 text-stone-950 font-bold'
                    : 'border-purple-700/60 bg-purple-950/60 text-purple-200 hover:bg-purple-900/60'
                }`}
              >
                <Zap className="h-3 w-3" /> 触发器
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-stone-400">
              <span>3D 建筑与自然摆件</span>
              {placementTool && (
                <button
                  onClick={placeAtViewportCenter}
                  className="text-amber-300 hover:underline"
                >
                  放到视口中心
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {PROP_CATALOG.map((item) => {
                const active =
                  placementTool?.kind === 'prop' && placementTool.propKind === item.kind;
                return (
                  <button
                    key={item.kind}
                    onClick={() =>
                      setPlacementTool(
                        active ? null : { kind: 'prop', propKind: item.kind }
                      )
                    }
                    className={`rounded border px-2 py-1 text-left text-[11px] transition ${
                      active
                        ? 'border-amber-400 bg-amber-500 text-stone-950 font-bold'
                        : 'border-stone-800 bg-stone-950 text-stone-300 hover:border-stone-600'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scene Entity Outliner */}
        <div className="flex min-h-0 flex-1 flex-col p-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between font-semibold text-stone-400">
            <span>场景实体大纲</span>
            <span className="text-[10px] text-stone-500">双击聚焦</span>
          </div>
          <div className="relative mb-1.5">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
            <input
              value={outlinerQuery}
              onChange={(e) => setOutlinerQuery(e.target.value)}
              placeholder="过滤名称或 ID..."
              className="w-full rounded border border-stone-800 bg-stone-950 py-1 pr-2 pl-6 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div className="mb-2 flex flex-wrap gap-1 text-[10px]">
            {(
              [
                ['all', '全部'],
                ['npc', `NPC(${scene.npcs.length})`],
                ['chest', `宝箱(${scene.chests.length})`],
                ['portal', `传送(${scene.portals.length})`],
                ['trigger', `触发(${scene.triggers.length})`],
                ['prop', `摆件(${scene.props.length})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setOutlinerFilter(k)}
                className={`rounded border px-1.5 py-0.5 ${
                  outlinerFilter === k
                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                    : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto">
            {outlinerFilter === 'all' && matchQuery('玩家出生点 spawnPoint') && (
              <button
                onClick={() => setSelectedTarget({ kind: 'spawn', id: 'spawnPoint' })}
                onDoubleClick={() => {
                  setSelectedTarget({ kind: 'spawn', id: 'spawnPoint' });
                  setTimeout(() => rendererRef.current?.focusSelection(), 20);
                }}
                className={`block w-full truncate rounded px-2 py-1 text-left ${
                  isSpawnSelected
                    ? 'bg-emerald-500/20 text-emerald-200 font-semibold'
                    : 'text-emerald-300/90 hover:bg-stone-800'
                }`}
              >
                [出生点] 玩家出生点 ({scene.spawnPoint.x}, {scene.spawnPoint.z})
              </button>
            )}

            {(outlinerFilter === 'all' || outlinerFilter === 'npc') &&
              scene.npcs.map((n) => {
                const label =
                  n.displayName ||
                  mod.characters.find((c) => c.id === n.characterId)?.name ||
                  n.characterId;
                if (!matchQuery(`${label} ${n.id} ${n.characterId}`)) return null;
                return (
                  <button
                    key={n.id}
                    onClick={() => setSelectedTarget({ kind: 'npc', id: n.id })}
                    onDoubleClick={() => {
                      setSelectedTarget({ kind: 'npc', id: n.id });
                      setTimeout(() => rendererRef.current?.focusSelection(), 20);
                    }}
                    className={`block w-full truncate rounded px-2 py-1 text-left ${
                      selectedTarget?.kind === 'npc' && selectedTarget.id === n.id
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-sky-200/90 hover:bg-stone-800'
                    }`}
                  >
                    [NPC] {label}
                  </button>
                );
              })}

            {(outlinerFilter === 'all' || outlinerFilter === 'chest') &&
              scene.chests.map((c) => {
                if (!matchQuery(`${c.name} ${c.id}`)) return null;
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedTarget({ kind: 'chest', id: c.id })}
                    onDoubleClick={() => {
                      setSelectedTarget({ kind: 'chest', id: c.id });
                      setTimeout(() => rendererRef.current?.focusSelection(), 20);
                    }}
                    className={`block w-full truncate rounded px-2 py-1 text-left ${
                      selectedTarget?.kind === 'chest' && selectedTarget.id === c.id
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-amber-200/90 hover:bg-stone-800'
                    }`}
                  >
                    [宝箱] {c.name}
                  </button>
                );
              })}

            {(outlinerFilter === 'all' || outlinerFilter === 'portal') &&
              scene.portals.map((p) => {
                if (!matchQuery(`${p.label} ${p.id} ${p.targetSceneId}`)) return null;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedTarget({ kind: 'portal', id: p.id })}
                    onDoubleClick={() => {
                      setSelectedTarget({ kind: 'portal', id: p.id });
                      setTimeout(() => rendererRef.current?.focusSelection(), 20);
                    }}
                    className={`block w-full truncate rounded px-2 py-1 text-left ${
                      selectedTarget?.kind === 'portal' && selectedTarget.id === p.id
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-cyan-200/90 hover:bg-stone-800'
                    }`}
                  >
                    [传送] {p.label}
                  </button>
                );
              })}

            {(outlinerFilter === 'all' || outlinerFilter === 'trigger') &&
              scene.triggers.map((t) => {
                if (!matchQuery(`${t.name} ${t.id} ${t.eventId}`)) return null;
                return (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTarget({ kind: 'trigger', id: t.id })}
                    onDoubleClick={() => {
                      setSelectedTarget({ kind: 'trigger', id: t.id });
                      setTimeout(() => rendererRef.current?.focusSelection(), 20);
                    }}
                    className={`block w-full truncate rounded px-2 py-1 text-left ${
                      selectedTarget?.kind === 'trigger' && selectedTarget.id === t.id
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-purple-200/90 hover:bg-stone-800'
                    }`}
                  >
                    [触发] {t.name}
                  </button>
                );
              })}

            {(outlinerFilter === 'all' || outlinerFilter === 'prop') &&
              scene.props.map((p) => {
                if (!matchQuery(`${p.name} ${p.kind} ${p.id}`)) return null;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedTarget({ kind: 'prop', id: p.id })}
                    onDoubleClick={() => {
                      setSelectedTarget({ kind: 'prop', id: p.id });
                      setTimeout(() => rendererRef.current?.focusSelection(), 20);
                    }}
                    className={`block w-full truncate rounded px-2 py-1 text-left ${
                      selectedTarget?.kind === 'prop' && selectedTarget.id === p.id
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-stone-400 hover:bg-stone-800'
                    }`}
                  >
                    [摆件] {p.name} ({p.kind})
                  </button>
                );
              })}
          </div>
        </div>
      </div>

      {/* Center 3D Viewport */}
      <div className="relative flex-1 overflow-hidden bg-stone-950">
        {sceneLoading && (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
            <div className="rounded border border-amber-500/50 bg-stone-950/90 px-4 py-1 text-xs text-amber-200 shadow">
              正在载入 1:1 实景模型 ({scene.unitySceneName ?? scene.name})…
            </div>
          </div>
        )}

        {/* Top Floating Viewport Toolbar */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 backdrop-blur">
            <button
              onClick={() => setGizmoMode('translate')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'translate'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Move className="h-3.5 w-3.5" /> 移动
            </button>
            <button
              onClick={() => setGizmoMode('rotate')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'rotate'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" /> 旋转
            </button>
            <button
              onClick={() => setGizmoMode('scale')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'scale'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" /> 缩放
            </button>
            <button
              onClick={() => setGridSnap((v) => !v)}
              className={`rounded-lg px-2 py-1 text-[11px] ${
                gridSnap
                  ? 'bg-emerald-500/80 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
              title="平移 0.5m / 旋转 15° 吸附"
            >
              吸附
            </button>
            {selectedTarget && (
              <>
                <button
                  onClick={snapSelectedToGround}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                  title="将选中实体贴合地面高度"
                >
                  <ArrowDownToLine className="h-3 w-3" /> 贴地
                </button>
                <button
                  onClick={() => rendererRef.current?.focusSelection()}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                  title="聚焦选中实体 (F)"
                >
                  <Crosshair className="h-3 w-3" /> 聚焦
                </button>
                {selectedTarget.kind !== 'spawn' && (
                  <button
                    onClick={duplicateSelectedEntity}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                    title="复制选中实体 (Ctrl+D)"
                  >
                    <Copy className="h-3 w-3" /> 复制
                  </button>
                )}
              </>
            )}
            <button
              onClick={() => setShowLabels((v) => !v)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-300 hover:bg-stone-800"
              title="显示/隐藏 3D 实体浮标"
            >
              {showLabels ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} 标签
            </button>
          </div>

          {/* Battle Grid Paint Toolbar */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 text-xs backdrop-blur">
            <span className="flex items-center gap-1 px-2 text-stone-400">
              <Grid3X3 className="h-3.5 w-3.5 text-sky-400" /> 战棋格刷:
            </span>
            {(
              [
                ['off', '关闭'],
                ['walkable', '可走'],
                ['blocked', '障碍'],
                ['player_spawn', '我方出生'],
                ['enemy_spawn', '敌方出生'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                onClick={() => setPaintTool(val)}
                className={`rounded-lg px-2 py-1 ${
                  paintTool === val
                    ? 'bg-sky-500 font-bold text-stone-950'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Clickable Screen-Space Entity Label Badges */}
        {showLabels &&
          screenLabels.map((lbl) => {
            const [kind, id] = lbl.id.split(':');
            const isSel = selectedTarget?.kind === kind && selectedTarget?.id === id;
            const tone =
              lbl.kind === 'npc'
                ? 'border-sky-500/60 bg-sky-950/85 text-sky-200'
                : lbl.kind === 'chest'
                  ? 'border-amber-500/60 bg-amber-950/85 text-amber-200'
                  : lbl.kind === 'portal'
                    ? 'border-cyan-500/60 bg-cyan-950/85 text-cyan-200'
                    : lbl.kind === 'trigger'
                      ? 'border-purple-500/60 bg-purple-950/85 text-purple-200'
                      : 'border-emerald-500/60 bg-emerald-950/85 text-emerald-200';
            return (
              <button
                key={lbl.id}
                onClick={() => {
                  if (kind && id) {
                    setSelectedTarget({ kind: kind as never, id });
                  }
                }}
                style={{ left: lbl.x, top: lbl.y }}
                className={`absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap shadow backdrop-blur-sm transition ${tone} ${
                  isSel ? 'ring-2 ring-amber-400' : 'opacity-85 hover:opacity-100'
                }`}
              >
                {lbl.title}
              </button>
            );
          })}

        {placementTool && (
          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full border border-amber-400 bg-amber-500/95 px-4 py-1.5 text-xs font-bold text-stone-950 shadow-xl">
            <span>
              左键点击地面放置【{describePlacementTool(placementTool)}】
              {continuousPlace ? '（连续模式）' : ''} · 右键或 Esc 取消
            </span>
            <button
              onClick={() => setPlacementTool(null)}
              className="rounded-full bg-stone-950/20 px-2 py-0.5 text-[11px] hover:bg-stone-950/35"
            >
              退出画笔
            </button>
          </div>
        )}

        <div ref={containerRef} className="h-full w-full" />
      </div>

      {/* Right Full Property Inspector */}
      <div className="w-80 shrink-0 overflow-y-auto border-l border-stone-800 bg-stone-900/95 p-4 text-xs">
        {selectedTarget ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <span className="flex items-center gap-1.5 font-bold text-amber-200">
                <Box className="h-4 w-4" />
                属性 ({selectedTarget.kind})
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={snapSelectedToGround}
                  title="贴合地面"
                  className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => rendererRef.current?.focusSelection()}
                  title="聚焦 (F)"
                  className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
                {selectedTarget.kind !== 'spawn' && (
                  <>
                    <button
                      onClick={duplicateSelectedEntity}
                      title="复制 (Ctrl+D)"
                      className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={deleteSelectedEntity}
                      className="flex items-center gap-1 rounded bg-red-950/70 px-2 py-1 text-red-300 hover:bg-red-900"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> 删除
                    </button>
                  </>
                )}
              </div>
            </div>

            {selectedProp && (
              <>
                <Field label="名称">
                  <input
                    value={selectedProp.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="类型">
                  <select
                    value={selectedProp.kind}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.kind = e.target.value as PropKind;
                      })
                    }
                    className="inp"
                  >
                    {PROP_CATALOG.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label} ({k.kind})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="自定义 glTF URL（可选）">
                  <input
                    value={selectedProp.gltfUrl ?? ''}
                    placeholder="/assets/.../model.glb"
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.gltfUrl = e.target.value || undefined;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="染色 Tint（可选）">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={selectedProp.colorTint || '#ffffff'}
                      onChange={(e) =>
                        mutateMod((d) => {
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
                        mutateMod((d) => {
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
                        onClick={() =>
                          mutateMod((d) => {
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
                <Vec3Fields
                  label="位置"
                  val={selectedProp.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) p.position = v;
                    })
                  }
                />
                <Vec3Fields
                  label="旋转 (度)"
                  val={{
                    x: radToDeg(selectedProp.rotation.x),
                    y: radToDeg(selectedProp.rotation.y),
                    z: radToDeg(selectedProp.rotation.z),
                  }}
                  step={5}
                  onChange={(v) =>
                    mutateMod((d) => {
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
                <Vec3Fields
                  label="缩放"
                  val={selectedProp.scale}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) p.scale = v;
                    })
                  }
                />
              </>
            )}

            {selectedNpc && (
              <>
                {selectedNpcCharacter && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-stone-800 bg-stone-950/70 p-2">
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
                      className="h-11 w-11 rounded-lg border border-amber-500/40 object-cover"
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
                      mutateMod((d) => {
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
                        mutateMod((d) => {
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
                        mutateMod((d) => {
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

                <Field label="交互触发剧情 (eventId)">
                  <div className="space-y-1.5">
                    <EventSelect
                      value={selectedNpc.eventId ?? ''}
                      emptyLabel="（默认简介对话）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.eventId = val || undefined;
                        })
                      }
                    />
                    <button
                      onClick={() => {
                        const createdId = createQuickDialogueEventForNpc(selectedNpc.id);
                        if (createdId) {
                          setActiveTab('events');
                        }
                      }}
                      className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <Sparkles className="h-3 w-3" /> 一键新建并绑定对话剧情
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
                      mutateMod((d) => {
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
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.enterEventId = val || undefined;
                      })
                    }
                  />
                </Field>

                <Vec3Fields
                  label="位置"
                  val={selectedNpc.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const n = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.npcs.find((x) => x.id === selectedNpc.id);
                      if (n) n.position = v;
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
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.rotY = degToRad(Number(e.target.value));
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
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.interactRadius = Math.max(0.8, Math.min(8, Number(e.target.value) || 2.8));
                        })
                      }
                      className="inp"
                    />
                  </Field>
                </div>

                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={selectedNpc.hiddenByDefault}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.hiddenByDefault = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  默认隐藏（需剧情显隐节点开启）
                </label>
              </>
            )}

            {selectedChest && (
              <>
                <Field label="宝箱名称">
                  <input
                    value={selectedChest.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedChest.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const c = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.chests.find((x) => x.id === selectedChest.id);
                      if (c) c.position = v;
                    })
                  }
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field label={`朝向 (${radToDeg(selectedChest.rotY)}°)`}>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={radToDeg(selectedChest.rotY)}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.rotY = degToRad(Number(e.target.value));
                        })
                      }
                      className="w-full accent-amber-400"
                    />
                  </Field>
                  <Field label="内含银两">
                    <input
                      type="number"
                      min={0}
                      value={selectedChest.silver}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.silver = Math.max(0, Number(e.target.value) || 0);
                        })
                      }
                      className="inp"
                    />
                  </Field>
                </div>

                {/* Chest Items List */}
                <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-200">
                      内含物品 ({selectedChest.items.length})
                    </span>
                    <button
                      onClick={() =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c && d.items[0]) {
                            c.items.push({ itemId: d.items[0].id, count: 1 });
                          }
                        })
                      }
                      className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
                    >
                      + 添加物品
                    </button>
                  </div>
                  {selectedChest.items.length === 0 ? (
                    <div className="text-[11px] text-stone-500">暂无物品，可点击右上角添加</div>
                  ) : (
                    selectedChest.items.map((entry, idx) => (
                      <div key={`${entry.itemId}_${idx}`} className="flex items-center gap-1">
                        <select
                          value={entry.itemId}
                          onChange={(e) =>
                            mutateMod((d) => {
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
                            mutateMod((d) => {
                              const c = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.chests.find((x) => x.id === selectedChest.id);
                              if (c?.items[idx]) {
                                c.items[idx].count = Math.max(1, Number(e.target.value) || 1);
                              }
                            })
                          }
                          className="inp w-14 text-center"
                        />
                        <button
                          onClick={() =>
                            mutateMod((d) => {
                              const c = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.chests.find((x) => x.id === selectedChest.id);
                              if (c) c.items.splice(idx, 1);
                            })
                          }
                          className="text-stone-500 hover:text-red-400"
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
                        mutateMod((d) => {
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
                        mutateMod((d) => {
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
                      mutateMod((d) => {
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

                <Field label="自定义交互事件（覆盖默认开箱）">
                  <EventSelect
                    value={selectedChest.eventId ?? ''}
                    emptyLabel="（默认直接开箱领奖）"
                    events={mod.events}
                    luaKeys={luaScriptKeys}
                    onChange={(val) =>
                      mutateMod((d) => {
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
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.useItemEventId = val || undefined;
                      })
                    }
                  />
                </Field>
              </>
            )}

            {selectedPortal && (
              <>
                <Field label="传送点标题">
                  <input
                    value={selectedPortal.label}
                    onChange={(e) =>
                      mutateMod((d) => {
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
                      mutateMod((d) => {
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
                <Vec3Fields
                  label="位置"
                  val={selectedPortal.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.portals.find((x) => x.id === selectedPortal.id);
                      if (p) p.position = v;
                    })
                  }
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="触发半径 (m)">
                    <input
                      type="number"
                      step="0.2"
                      min={0.8}
                      max={8}
                      value={selectedPortal.radius}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p) p.radius = Math.max(0.8, Math.min(8, Number(e.target.value) || 2.5));
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <Field label="通行 Flag（可选）">
                    <input
                      value={selectedPortal.requiredFlag ?? ''}
                      onChange={(e) =>
                        mutateMod((d) => {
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
                      mutateMod((d) => {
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

                <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
                  <label className="flex items-center gap-2 font-semibold text-stone-200">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedPortal.targetSpawn)}
                      onChange={(e) =>
                        mutateMod((d) => {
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
                        mutateMod((d) => {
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
              </>
            )}

            {selectedTrigger && (
              <>
                <Field label="触发器名称">
                  <input
                    value={selectedTrigger.name}
                    onChange={(e) =>
                      mutateMod((d) => {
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
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t && val) t.eventId = val;
                      })
                    }
                  />
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedTrigger.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const t = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.triggers.find((x) => x.id === selectedTrigger.id);
                      if (t) t.position = v;
                    })
                  }
                />
                <Field label="触发半径 (m)">
                  <input
                    type="number"
                    step="0.2"
                    min={1}
                    max={16}
                    value={selectedTrigger.radius}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.radius = Math.max(1, Math.min(16, Number(e.target.value) || 3));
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
                      mutateMod((d) => {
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
                      mutateMod((d) => {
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
              </>
            )}

            {isSpawnSelected && (
              <>
                <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/30 p-2.5 text-[11px] text-emerald-200">
                  玩家进入该场景时的默认落点与朝向。可在 3D 视口中直接拖拽移动或旋转绿色出生点信标。
                </div>
                <Vec3Fields
                  label="出生点坐标"
                  val={scene.spawnPoint}
                  onChange={(v) =>
                    mutateMod((d) => {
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
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.spawnPoint.rotY = degToRad(Number(e.target.value));
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </Field>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <span className="font-bold text-amber-200">场景全局属性</span>
              {mod.startSceneId !== scene.id ? (
                <button
                  onClick={() =>
                    mutateMod((d) => {
                      d.startSceneId = scene.id;
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
                >
                  设为初始场景
                </button>
              ) : (
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                  当前初始场景
                </span>
              )}
            </div>

            <Field label="场景名称">
              <input
                value={scene.name}
                onChange={(e) =>
                  mutateMod((d) => {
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
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.subtitle = e.target.value;
                  })
                }
                className="inp"
              />
            </Field>
            <label className="flex items-center gap-2 text-stone-300">
              <input
                type="checkbox"
                checked={scene.isWorldMap}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.isWorldMap = e.target.checked;
                  })
                }
                className="accent-amber-400"
              />
              大地图模式 (锁定俯视视角)
            </label>

            <Field label="场景主题（实时切换 Three.js 天空盒/山水/打光）">
              <select
                value={scene.theme}
                onChange={(e) => {
                  const theme = e.target.value as SceneTheme;
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.theme = theme;
                  });
                  rendererRef.current?.setAtmosphereOverrides({ theme });
                }}
                className="inp"
              >
                {THEMES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>

            <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
              <div className="text-[11px] font-semibold text-amber-300">
                Three.js 实时氛围与后处理
              </div>
              <Field label={`太阳高度角 (${atmo.sunElevation}°)`}>
                <input
                  type="range"
                  min={4}
                  max={75}
                  value={atmo.sunElevation}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, sunElevation: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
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
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, bloomStrength: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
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
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, exposure: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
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
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, fogDensity: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
                  className="w-full accent-amber-400"
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Field label="背景音乐">
                <input
                  value={scene.bgmId}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.bgmId = e.target.value;
                    })
                  }
                  className="inp"
                />
              </Field>
              <Field label="地面边长 (m)">
                <input
                  type="number"
                  value={scene.groundSize}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.groundSize = Math.max(24, Number(e.target.value) || 64);
                    })
                  }
                  className="inp"
                />
              </Field>
            </div>

            <Field label="实景 glTF URL（可选）">
              <input
                value={scene.sceneGltfUrl ?? ''}
                placeholder="留空则使用程序化武侠地形"
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.sceneGltfUrl = e.target.value || undefined;
                  })
                }
                className="inp"
              />
            </Field>
            <Field label="实景 Meta JSON URL（可选）">
              <input
                value={scene.sceneMetaUrl ?? ''}
                placeholder="/assets/jyx2-3d/scenes/.../meta.json"
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.sceneMetaUrl = e.target.value || undefined;
                  })
                }
                className="inp"
              />
            </Field>

            {/* Battle Grid Settings */}
            <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
              <div className="font-semibold text-sky-300">战棋棋盘参数</div>
              <div className="grid grid-cols-3 gap-1.5">
                <Field label="列 (cols)">
                  <input
                    type="number"
                    min={6}
                    max={64}
                    value={scene.battleGrid.cols}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.battleGrid.cols = Math.max(6, Math.min(64, Number(e.target.value) || 12));
                      })
                    }
                    className="inp text-center"
                  />
                </Field>
                <Field label="行 (rows)">
                  <input
                    type="number"
                    min={6}
                    max={64}
                    value={scene.battleGrid.rows}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.battleGrid.rows = Math.max(6, Math.min(64, Number(e.target.value) || 10));
                      })
                    }
                    className="inp text-center"
                  />
                </Field>
                <Field label="格宽 (m)">
                  <input
                    type="number"
                    step="0.1"
                    min={0.5}
                    max={4}
                    value={scene.battleGrid.cellSize}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.battleGrid.cellSize = Math.max(0.5, Math.min(4, Number(e.target.value) || 2.2));
                      })
                    }
                    className="inp text-center"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Field label="原点 X">
                  <input
                    type="number"
                    step="0.5"
                    value={scene.battleGrid.originX}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.battleGrid.originX = Number(e.target.value) || 0;
                      })
                    }
                    className="inp text-center"
                  />
                </Field>
                <Field label="原点 Z">
                  <input
                    type="number"
                    step="0.5"
                    value={scene.battleGrid.originZ}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.battleGrid.originZ = Number(e.target.value) || 0;
                      })
                    }
                    className="inp text-center"
                  />
                </Field>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (!s) return;
                      const halfW = ((s.battleGrid.cols - 1) * s.battleGrid.cellSize) / 2;
                      const halfH = ((s.battleGrid.rows - 1) * s.battleGrid.cellSize) / 2;
                      s.battleGrid.originX = Number((s.spawnPoint.x - halfW).toFixed(2));
                      s.battleGrid.originZ = Number((s.spawnPoint.z - halfH).toFixed(2));
                    })
                  }
                  className="flex-1 rounded border border-sky-700/50 bg-sky-950/50 py-1 text-[11px] text-sky-200 hover:bg-sky-900/50"
                >
                  以出生点居中棋盘
                </button>
                <button
                  onClick={() =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.battleGrid.cells = {};
                    })
                  }
                  className="rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-300 hover:border-red-500"
                >
                  清空格子
                </button>
              </div>
            </div>

            <p className="rounded-lg bg-stone-950 p-2.5 text-[11px] leading-relaxed text-stone-400">
              快捷键：W 移动 · E 旋转 · R 缩放 · F 聚焦选中 · Ctrl+D 复制 · Del 删除 · Esc 退出画笔。
            </p>
          </div>
        )}
      </div>

      <style>{`.inp{width:100%;border-radius:0.5rem;border:1px solid #44403c;background:#0c0a09;padding:0.35rem 0.5rem;color:#f5f5f4;font-size:12px;}`}</style>
    </div>
  );
};

const EventSelect: React.FC<{
  value: string;
  emptyLabel: string;
  events: Array<{ id: string; name: string }>;
  luaKeys: string[];
  onChange: (val: string) => void;
}> = ({ value, emptyLabel, events, luaKeys, onChange }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className="inp">
    <option value="">{emptyLabel}</option>
    {events.map((ev) => (
      <option key={ev.id} value={ev.id}>
        [节点图] {ev.name} ({ev.id})
      </option>
    ))}
    {luaKeys.length > 0 && (
      <optgroup label="Lua 脚本 (lua:key)">
        {luaKeys.slice(0, 200).map((k) => (
          <option key={`lua:${k}`} value={`lua:${k}`}>
            [Lua] lua:{k}
          </option>
        ))}
      </optgroup>
    )}
  </select>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div>
    <label className="mb-1 block text-[11px] text-stone-400">{label}</label>
    {children}
  </div>
);

const Vec3Fields: React.FC<{
  label: string;
  val: { x: number; y: number; z: number };
  step?: number;
  onChange: (v: { x: number; y: number; z: number }) => void;
}> = ({ label, val, step = 0.25, onChange }) => (
  <div>
    <label className="mb-1 block text-[11px] text-stone-400">{label} (X / Y / Z)</label>
    <div className="grid grid-cols-3 gap-1">
      {(['x', 'y', 'z'] as const).map((axis) => (
        <input
          key={axis}
          type="number"
          step={step}
          value={val[axis]}
          onChange={(e) =>
            onChange({ ...val, [axis]: Number(e.target.value) || 0 })
          }
          className="inp text-center"
        />
      ))}
    </div>
  </div>
);
