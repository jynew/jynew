import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  ExternalLink,
  Grid3X3,
  Layers,
  Map,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import { buildGridFromBattleMeta } from '../../core/battle/battleEngine';
import {
  createSplitNode,
  createTabsNode,
  type DockNode,
} from '../../core/editor/dockLayout';
import type { BattleGridConfig, SceneDef } from '../../core/schema/modSchema';
import { fetchSceneMeta } from '../../engine/core/AssetCache';
import { isLocalModAssetPath, useRuntimeAssetVersion } from '../../assets/assetResolver';
import { SceneRenderer } from '../../engine/SceneRenderer';
import { setActiveModAssetContext } from '../../platform/localWorkspace';
import { useEditorStore, type GridPaintTool } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { DockWorkspace } from './DockWorkspace';
import { ModelSelectorField } from './ModelAssetLibrary';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const BATTLEFIELD_DEFAULT_DOCK_LAYOUT: DockNode = createSplitNode(
  'bf_root_split',
  'horizontal',
  [
    createTabsNode('bf_left', ['list'], 'list'),
    createTabsNode('bf_center', ['viewport'], 'viewport'),
    createTabsNode('bf_right', ['inspector'], 'inspector'),
  ],
  [0.21, 0.56, 0.23]
);

function cloneGrid(grid: BattleGridConfig): BattleGridConfig {
  return JSON.parse(JSON.stringify(grid)) as BattleGridConfig;
}

function summarizeGrid(grid: BattleGridConfig) {
  let blocked = 0;
  let playerSpawns = 0;
  let enemySpawns = 0;
  const worldKeys =
    grid.isRealBattlebox && grid.worldCells ? Object.keys(grid.worldCells) : null;

  if (worldKeys && worldKeys.length > 0) {
    for (const k of worldKeys) {
      const val = grid.cells[k];
      if (val === 'blocked') blocked++;
      else if (val === 'player_spawn') playerSpawns++;
      else if (val === 'enemy_spawn') enemySpawns++;
    }
    const total = worldKeys.length;
    const walkable = Math.max(0, total - blocked);
    return { total, walkable, blocked, playerSpawns, enemySpawns };
  }

  for (const val of Object.values(grid.cells)) {
    if (val === 'blocked') blocked++;
    else if (val === 'player_spawn') playerSpawns++;
    else if (val === 'enemy_spawn') enemySpawns++;
  }
  const total = grid.cols * grid.rows;
  const walkable = Math.max(0, total - blocked);
  return { total, walkable, blocked, playerSpawns, enemySpawns };
}

function makeDefault6v6Spawns(grid: BattleGridConfig): BattleGridConfig['cells'] {
  const next: BattleGridConfig['cells'] = {};
  for (const [k, v] of Object.entries(grid.cells)) {
    if (v === 'blocked') next[k] = 'blocked';
  }

  if (grid.isRealBattlebox && grid.worldCells) {
    const valid = Object.entries(grid.worldCells)
      .filter(([k]) => next[k] !== 'blocked')
      .sort((a, b) => a[1].x - b[1].x || a[1].z - b[1].z);
    for (const [k] of valid.slice(0, 6)) {
      next[k] = 'player_spawn';
    }
    for (const [k] of valid.slice(-6)) {
      if (next[k] !== 'player_spawn') next[k] = 'enemy_spawn';
    }
    return next;
  }

  const midRow = Math.floor(grid.rows / 2);
  const pRows = [midRow - 2, midRow - 1, midRow, midRow + 1].filter(
    (r) => r >= 0 && r < grid.rows
  );
  const pCol1 = Math.min(1, grid.cols - 1);
  const pCol2 = Math.min(2, grid.cols - 1);
  const eCol1 = Math.max(0, grid.cols - 2);
  const eCol2 = Math.max(0, grid.cols - 3);

  for (const r of pRows) {
    if (next[`${pCol1},${r}`] !== 'blocked') next[`${pCol1},${r}`] = 'player_spawn';
    if (next[`${eCol1},${r}`] !== 'blocked') next[`${eCol1},${r}`] = 'enemy_spawn';
  }
  for (const r of [midRow - 1, midRow]) {
    if (r >= 0 && r < grid.rows) {
      if (next[`${pCol2},${r}`] !== 'blocked') next[`${pCol2},${r}`] = 'player_spawn';
      if (next[`${eCol2},${r}`] !== 'blocked') next[`${eCol2},${r}`] = 'enemy_spawn';
    }
  }
  return next;
}

export const BattlefieldEditorPanel: React.FC = () => {
  useLocale();
  const assetVersion = useRuntimeAssetVersion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const lastLoadedVisualKeyRef = useRef<string | null>(null);

  const [sceneLoading, setSceneLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sceneListFilter, setSceneListFilter] = useState<'all' | 'battle' | 'explore'>('all');
  const [metaPreviewGrid, setMetaPreviewGrid] = useState<BattleGridConfig | null>(null);
  const [metaImporting, setMetaImporting] = useState(false);

  const {
    mod,
    activeProject,
    selectedSceneId,
    selectedBattleId,
    battlefieldTargetMode,
    paintTool,
    setSelectedSceneId,
    setSelectedBattleId,
    setBattlefieldTargetMode,
    setPaintTool,
    setActiveTab,
    mutateMod,
    beginTransformDrag,
    endTransformDrag,
    createNewBattleScene,
    promoteBattleArenaToScene,
  } = useEditorStore();
  const { pushToast } = useGameStore();

  // Default to 'scene' mode automatically if MOD has 0 battles
  const effectiveMode =
    battlefieldTargetMode === 'battle' && mod.battles.length > 0 ? 'battle' : 'scene';

  const activeBattle =
    effectiveMode === 'battle'
      ? (mod.battles.find((b) => b.id === selectedBattleId) ?? mod.battles[0] ?? null)
      : null;

  const activeScene =
    effectiveMode === 'battle'
      ? (mod.scenes.find((s) => s.id === activeBattle?.sceneId) ?? mod.scenes[0] ?? null)
      : (mod.scenes.find((s) => s.id === selectedSceneId) ??
        mod.scenes.find((s) => s.isBattleScene) ??
        mod.scenes[0] ??
        null);

  const effectiveArenaGltfUrl =
    (effectiveMode === 'battle' ? activeBattle?.battleSceneGltfUrl : undefined) ??
    activeScene?.sceneGltfUrl;

  const effectiveArenaMetaUrl =
    (effectiveMode === 'battle' ? activeBattle?.battleSceneMetaUrl : undefined) ??
    (activeScene?.isBattleScene ? activeScene.sceneMetaUrl : undefined);

  const effectiveShadowOnly =
    (effectiveMode === 'battle' ? activeBattle?.shadowOnlyNodePaths : undefined) ??
    activeScene?.shadowOnlyNodePaths;

  // Build synthetic SceneDef for 3D rendering of the battlefield arena
  const previewSceneDef: SceneDef | null = useMemo(() => {
    if (!activeScene) return null;
    if (
      effectiveMode === 'battle' &&
      activeBattle?.battleSceneGltfUrl &&
      activeBattle.battleSceneGltfUrl !== activeScene.sceneGltfUrl
    ) {
      return {
        ...activeScene,
        id: `battle_preview_${activeBattle.id}`,
        name: activeBattle.name,
        isWorldMap: false,
        isBattleScene: true,
        sceneGltfUrl: effectiveArenaGltfUrl,
        sceneMetaUrl: effectiveArenaMetaUrl,
        shadowOnlyNodePaths: effectiveShadowOnly,
        npcs: [],
        chests: [],
        portals: [],
        triggers: [],
      };
    }
    return {
      ...activeScene,
      isWorldMap: false,
    };
  }, [
    activeScene,
    activeBattle,
    effectiveMode,
    effectiveArenaGltfUrl,
    effectiveArenaMetaUrl,
    effectiveShadowOnly,
  ]);

  // Fetch JYX2 Meta battlebox preview whenever arena meta URL changes
  useEffect(() => {
    let cancelled = false;
    if (!effectiveArenaMetaUrl) {
      setMetaPreviewGrid(null);
      return;
    }
    void fetchSceneMeta(effectiveArenaMetaUrl)
      .then((meta) => {
        if (cancelled) return;
        const parsed = meta
          ? buildGridFromBattleMeta(meta, effectiveMode === 'battle' ? activeBattle?.id : undefined)
          : null;
        setMetaPreviewGrid(parsed);
      })
      .catch(() => {
        if (!cancelled) setMetaPreviewGrid(null);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveArenaMetaUrl, effectiveMode, activeBattle?.id, assetVersion]);

  // Determine the effective grid displayed in 3D (matches runtime priority in battleEngine.ts)
  const gridSourceKind: 'battle-custom' | 'scene-custom' | 'meta-preview' | 'scene-default' =
    useMemo(() => {
      if (effectiveMode === 'battle' && activeBattle?.battleGrid) {
        return 'battle-custom';
      }
      const hasCustomSceneCells =
        Boolean(activeScene?.battleGrid) &&
        Object.keys(activeScene?.battleGrid.cells ?? {}).length > 0;
      if (activeScene?.isBattleScene && hasCustomSceneCells) {
        return 'scene-custom';
      }
      if (metaPreviewGrid) {
        return 'meta-preview';
      }
      return 'scene-default';
    }, [effectiveMode, activeBattle?.battleGrid, activeScene, metaPreviewGrid]);

  const effectiveGrid: BattleGridConfig = useMemo(() => {
    if (gridSourceKind === 'battle-custom' && activeBattle?.battleGrid) {
      return activeBattle.battleGrid;
    }
    if (gridSourceKind === 'meta-preview' && metaPreviewGrid) {
      return metaPreviewGrid;
    }
    return (
      activeScene?.battleGrid ?? {
        cols: 12,
        rows: 10,
        cellSize: 2.2,
        originX: -12,
        originZ: -10,
        cells: {},
      }
    );
  }, [gridSourceKind, activeBattle?.battleGrid, metaPreviewGrid, activeScene?.battleGrid]);

  const gridStats = useMemo(() => summarizeGrid(effectiveGrid), [effectiveGrid]);

  // Mutates whichever grid is currently being edited (auto-materializing Meta preview on first edit!)
  const mutateActiveGrid = (
    updater: (grid: BattleGridConfig) => void,
    recordHistory = true
  ) => {
    const baseSnapshot = cloneGrid(effectiveGrid);
    if (effectiveMode === 'battle' && activeBattle) {
      const battleId = activeBattle.id;
      mutateMod((d) => {
        const b = d.battles.find((x) => x.id === battleId);
        if (!b) return;
        if (!b.battleGrid) {
          b.battleGrid = baseSnapshot;
        }
        updater(b.battleGrid);
      }, recordHistory);
    } else if (activeScene) {
      const sceneId = activeScene.id;
      mutateMod((d) => {
        const sc = d.scenes.find((x) => x.id === sceneId);
        if (!sc) return;
        if (gridSourceKind === 'meta-preview') {
          sc.battleGrid = baseSnapshot;
          sc.isBattleScene = true;
        }
        updater(sc.battleGrid);
      }, recordHistory);
    }
  };

  const paintCellAtRef = useRef<(col: number, row: number) => void>(() => {});
  paintCellAtRef.current = (col: number, row: number) => {
    if (paintTool === 'off') return;
    const key = `${col},${row}`;
    mutateActiveGrid((g) => {
      if (paintTool === 'walkable') {
        if (g.worldCells) {
          g.cells[key] = 'walkable';
        } else {
          delete g.cells[key];
        }
      } else {
        g.cells[key] = paintTool;
      }
      // Keep spawn order arrays synced with manual painting
      if (g.playerSpawnOrder) {
        g.playerSpawnOrder = g.playerSpawnOrder.filter(
          (c) => !(c.col === col && c.row === row)
        );
        if (paintTool === 'player_spawn') {
          g.playerSpawnOrder.push({ col, row });
        }
      }
      if (g.enemySpawnOrder) {
        g.enemySpawnOrder = g.enemySpawnOrder.filter(
          (c) => !(c.col === col && c.row === row)
        );
        if (paintTool === 'enemy_spawn') {
          g.enemySpawnOrder.push({ col, row });
        }
      }
    }, false);
  };

  const dragCallbacksRef = useRef({ beginTransformDrag, endTransformDrag, pushToast });
  dragCallbacksRef.current = { beginTransformDrag, endTransformDrag, pushToast };

  // Mount Three.js SceneRenderer dedicated to Battlefield Editor
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const renderer = new SceneRenderer(el, {
      onEditorTransformStart: () => dragCallbacksRef.current.beginTransformDrag(),
      onEditorTransformEnd: () => dragCallbacksRef.current.endTransformDrag(),
      onEditorPaintCell: (coord) => paintCellAtRef.current(coord.col, coord.row),
      onEditorModelError: (_entityKey, url, msg) =>
        dragCallbacksRef.current.pushToast(t('3D 战场模型加载失败 ({url}): {msg}', { url, msg }), 'warn'),
      onSceneLoading: (loading) => {
        setSceneLoading(loading);
        if (!loading) {
          renderer.focusEditorOnBattleGrid();
        }
      },
    });
    renderer.setMode('editor');
    renderer.setEditorAllowSceneNodes(false);
    renderer.setEditorBattleGridVisible(true);
    rendererRef.current = renderer;

    return () => {
      lastLoadedVisualKeyRef.current = null;
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Load 3D arena model whenever target scene/battle arena changes
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !previewSceneDef) return;
    setActiveModAssetContext(activeProject, mod.meta.id);
    const visualKey = [
      mod.meta.id,
      previewSceneDef.id,
      previewSceneDef.sceneGltfUrl ?? '',
      previewSceneDef.sceneMetaUrl ?? '',
      isLocalModAssetPath(previewSceneDef.sceneGltfUrl) ||
      isLocalModAssetPath(previewSceneDef.sceneMetaUrl)
        ? assetVersion
        : 0,
      previewSceneDef.theme,
      JSON.stringify(previewSceneDef.atmosphere),
      previewSceneDef.groundSize,
      previewSceneDef.ambientColor,
      previewSceneDef.fogColor,
    ].join('|');

    if (lastLoadedVisualKeyRef.current !== visualKey) {
      lastLoadedVisualKeyRef.current = visualKey;
      const protDef =
        mod.characters.find((c) => c.id === mod.protagonistId) ?? mod.characters[0];
      renderer.loadScene(previewSceneDef, protDef?.modelStyle ?? 'hero', protDef?.gltfUrl);
      renderer.setMode('editor');
      renderer.setEditorAllowSceneNodes(false);
      renderer.setEditorBattleGridVisible(true);
    }
    renderer.setEditorPaintActive(paintTool !== 'off');
    renderer.rebuildEditorGrid(effectiveGrid);
  }, [previewSceneDef, activeProject, mod.meta.id, mod.characters, mod.protagonistId, assetVersion]);

  // Keep 3D grid geometry and brush mode in sync live
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setEditorBattleGridVisible(true);
    renderer.setEditorPaintActive(paintTool !== 'off');
    renderer.rebuildEditorGrid(effectiveGrid);
  }, [paintTool, effectiveGrid]);

  // Keyboard shortcuts (F focus battle grid, 1-5 brush quick switch, Esc browse mode)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (rendererRef.current?.isEditorNavigating()) return;
      const k = e.key.toLowerCase();
      if (k === 'f') {
        e.preventDefault();
        rendererRef.current?.focusEditorOnBattleGrid();
      } else if (e.key === 'Escape') {
        setPaintTool('off');
      } else if (k === '1') {
        setPaintTool('off');
      } else if (k === '2') {
        setPaintTool('walkable');
      } else if (k === '3') {
        setPaintTool('blocked');
      } else if (k === '4') {
        setPaintTool('player_spawn');
      } else if (k === '5') {
        setPaintTool('enemy_spawn');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPaintTool]);

  const handleImportFromMeta = async () => {
    if (!effectiveArenaMetaUrl) return;
    setMetaImporting(true);
    try {
      const meta = await fetchSceneMeta(effectiveArenaMetaUrl);
      const parsed = meta
        ? buildGridFromBattleMeta(meta, effectiveMode === 'battle' ? activeBattle?.id : undefined)
        : null;
      if (!parsed) {
        pushToast(t('当前 Meta 文件中未找到原版战棋格网数据 (battleBoxes)'), 'warn');
        return;
      }
      if (effectiveMode === 'battle' && activeBattle) {
        mutateMod((d) => {
          const b = d.battles.find((x) => x.id === activeBattle.id);
          if (b) b.battleGrid = parsed;
        });
      } else if (activeScene) {
        mutateMod((d) => {
          const sc = d.scenes.find((x) => x.id === activeScene.id);
          if (sc) {
            sc.battleGrid = parsed;
            sc.isBattleScene = true;
          }
        });
      }
      pushToast(t('已从原版 Meta 导入 {cols}×{rows} 战棋格网', { cols: parsed.cols, rows: parsed.rows }), 'success');
      requestAnimationFrame(() => rendererRef.current?.focusEditorOnBattleGrid());
    } finally {
      setMetaImporting(false);
    }
  };

  const handleCreateBattle = () => {
    const id = `battle_${Date.now().toString(36)}`;
    const defaultSceneId =
      mod.scenes.find((s) => s.isBattleScene)?.id ?? mod.scenes[0]?.id ?? '';
    mutateMod((d) => {
      d.battles.push({
        id,
        name: t('新战场对决 {val}', { val: d.battles.length + 1 }),
        sceneId: defaultSceneId,
        bgmId: '5',
        canRetreat: true,
        maxPartySize: 6,
        enemies: [{ characterId: d.characters[0]?.id ?? '' }],
        rewardExp: 120,
        rewardSilver: 80,
        rewardItems: [],
      });
    });
    setSelectedBattleId(id);
    setBattlefieldTargetMode('battle');
  };

  const handleOpenArenaInSceneEditor = () => {
    if (effectiveMode === 'battle' && activeBattle) {
      const targetSceneId = promoteBattleArenaToScene(activeBattle.id);
      if (targetSceneId) {
        setSelectedSceneId(targetSceneId);
        setActiveTab('scene');
        pushToast(t('已在「3D 场景」中打开该战斗场景，可直接编辑模型与灯光'), 'info');
      }
    } else if (activeScene) {
      setSelectedSceneId(activeScene.id);
      setActiveTab('scene');
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const sortedScenes = useMemo(() => {
    const arr = [...mod.scenes]
      .filter((s) =>
        sceneListFilter === 'battle'
          ? Boolean(s.isBattleScene)
          : sceneListFilter === 'explore'
            ? !s.isBattleScene
            : true
      )
      .sort((a, b) => {
        if (Boolean(a.isBattleScene) !== Boolean(b.isBattleScene)) {
          return a.isBattleScene ? -1 : 1;
        }
        return 0;
      });
    if (!q) return arr;
    return arr.filter(
      (s) => s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q)
    );
  }, [mod.scenes, q, sceneListFilter]);

  const filteredBattles = useMemo(() => {
    if (!q) return mod.battles;
    return mod.battles.filter((b) => {
      const sc = mod.scenes.find((s) => s.id === b.sceneId);
      return (
        b.name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        (sc?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [mod.battles, mod.scenes, q]);

  const battleScenesList = useMemo(
    () => mod.scenes.filter((s) => s.isBattleScene),
    [mod.scenes]
  );
  const otherScenesList = useMemo(
    () => mod.scenes.filter((s) => !s.isBattleScene),
    [mod.scenes]
  );

  const BRUSH_OPTIONS: Array<{ val: GridPaintTool; label: string; hotkey: string; tone: string }> =
    [
      { val: 'off', label: t('浏览视角'), hotkey: '1', tone: 'bg-stone-200 text-stone-950' },
      { val: 'walkable', label: t('可走格'), hotkey: '2', tone: 'bg-sky-500 text-stone-950' },
      { val: 'blocked', label: t('障碍格'), hotkey: '3', tone: 'bg-red-500 text-white' },
      { val: 'player_spawn', label: t('我方出生'), hotkey: '4', tone: 'bg-emerald-500 text-stone-950' },
      { val: 'enemy_spawn', label: t('敌方出生'), hotkey: '5', tone: 'bg-orange-500 text-stone-950' },
    ];

  const listPanel = (
      <aside className="flex h-full w-full flex-col bg-stone-900/90">
        <div className="border-b border-stone-800 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
              <Grid3X3 className="h-4 w-4" /> {t('战场编辑')}
            </span>
            {effectiveMode === 'battle' ? (
              <button
                type="button"
                onClick={handleCreateBattle}
                className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                <Plus className="h-3 w-3" /> {t('新建战斗')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const id = createNewBattleScene();
                  setSelectedSceneId(id);
                }}
                className="flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
              >
                <Plus className="h-3 w-3" /> {t('新建战斗场景')}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-950/80 p-1 text-[11px]">
            <button
              type="button"
              onClick={() => setBattlefieldTargetMode('battle')}
              disabled={mod.battles.length === 0}
              className={`flex items-center justify-center gap-1 rounded-md py-1 transition disabled:opacity-40 ${
                effectiveMode === 'battle'
                  ? 'bg-sky-500 font-bold text-stone-950'
                  : 'text-stone-400 hover:text-stone-100'
              }`}
            >
              <Swords className="h-3.5 w-3.5" /> {t('战斗 (')}{mod.battles.length})
            </button>
            <button
              type="button"
              data-testid="battlefield-mode-scene"
              onClick={() => {
                if (activeBattle?.sceneId && mod.scenes.some((s) => s.id === activeBattle.sceneId)) {
                  setSelectedSceneId(activeBattle.sceneId);
                } else {
                  const firstBattleScene = mod.scenes.find((s) => s.isBattleScene);
                  if (firstBattleScene) setSelectedSceneId(firstBattleScene.id);
                }
                setBattlefieldTargetMode('scene');
              }}
              className={`flex items-center justify-center gap-1 rounded-md py-1 transition ${
                effectiveMode === 'scene'
                  ? 'bg-sky-500 font-bold text-stone-950'
                  : 'text-stone-400 hover:text-stone-100'
              }`}
            >
              <Map className="h-3.5 w-3.5" /> {t('场景棋盘 (')}{mod.scenes.length})
            </button>
          </div>

          {effectiveMode === 'scene' && (
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-stone-950/70 p-0.5 text-[10px]">
              {(
                [
                  ['all', t('全部 {scenesCount}', { scenesCount: mod.scenes.length })],
                  ['battle', t('战斗 {battleScenesListCount}', { battleScenesListCount: battleScenesList.length })],
                  ['explore', t('探索 {otherScenesListCount}', { otherScenesListCount: otherScenesList.length })],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSceneListFilter(val)}
                  className={`rounded py-0.5 transition ${
                    sceneListFilter === val
                      ? 'bg-stone-800 font-bold text-sky-200'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
            <input
              data-native-undo="true"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                effectiveMode === 'battle' ? t('搜索战斗名称或 ID...') : t('搜索 3D 场景名称...')
              }
              className="w-full rounded-md border border-stone-800 bg-stone-950 py-1.5 pl-8 pr-7 text-xs text-stone-200 placeholder:text-stone-600 outline-none focus:border-sky-500/60"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {effectiveMode === 'battle' ? (
            filteredBattles.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-stone-500">{t('未找到匹配的战斗')}</div>
            ) : (
              filteredBattles.map((b) => {
                const sc = mod.scenes.find((s) => s.id === b.sceneId);
                const selected = b.id === activeBattle?.id;
                const arenaLabel = b.battleSceneGltfUrl
                  ? b.battleSceneGltfUrl.split('/').pop()?.replace(/\.(glb|gltf)$/i, '')
                  : sc?.name || b.sceneId;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBattleId(b.id)}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                      selected
                        ? 'border-sky-500/70 bg-sky-500/15 text-sky-100'
                        : 'border-transparent bg-stone-950/45 text-stone-300 hover:border-stone-700 hover:bg-stone-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-semibold">{b.name}</span>
                      {b.battleGrid ? (
                        <span className="shrink-0 rounded border border-amber-500/40 bg-amber-950/70 px-1.5 py-0.5 text-[10px] text-amber-300">
                          {t('专属棋盘')}
                        </span>
                      ) : b.battleSceneMetaUrl || sc?.sceneMetaUrl ? (
                        <span className="shrink-0 rounded border border-emerald-500/35 bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          {t('原版格网')}
                        </span>
                      ) : (
                        <span className="shrink-0 rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-400">
                          {t('场景棋盘')}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-stone-500">
                      <span className="truncate">{t('底图:')} {arenaLabel}</span>
                      <span className="shrink-0">{b.enemies.length} {t('敌')}</span>
                    </div>
                  </button>
                );
              })
            )
          ) : sortedScenes.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-stone-500">{t('未找到匹配的场景')}</div>
          ) : (
            sortedScenes.map((s) => {
              const selected = s.id === activeScene?.id;
              const stats = summarizeGrid(s.battleGrid);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSceneId(s.id)}
                  className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                    selected
                      ? 'border-sky-500/70 bg-sky-500/15 text-sky-100'
                      : 'border-transparent bg-stone-950/45 text-stone-300 hover:border-stone-700 hover:bg-stone-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-semibold">{s.name}</span>
                    {s.isBattleScene ? (
                      <span className="shrink-0 rounded border border-rose-500/40 bg-rose-950/70 px-1.5 py-0.5 text-[10px] text-rose-300">
                        {t('战斗场景')}
                      </span>
                    ) : s.isWorldMap ? (
                      <span className="shrink-0 rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                        {t('大地图')}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-400">
                        {t('探索场景')}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-stone-500">
                    <span>
                      {s.battleGrid.cols}×{s.battleGrid.rows} {t('格')}
                    </span>
                    <span>
                      {t('我')}{stats.playerSpawns} {t('/ 敌')}{stats.enemySpawns} {t('/ 障')}{stats.blocked}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
  );

  const viewportPanel = (
      <div className="relative h-full w-full flex-1 overflow-hidden bg-stone-950">
        {sceneLoading && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-stone-950/60">
            <div className="flex items-center gap-2 rounded-xl border border-stone-700 bg-stone-900/95 px-4 py-2 text-xs text-sky-200 shadow-lg">
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-sky-400/30 border-t-sky-400" />
              {t('正在加载 3D 战场场景…')}
            </div>
          </div>
        )}

        {/* Top Floating Battlefield Brush Toolbar */}
        <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
          <div
            className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/92 p-1 text-xs shadow-lg backdrop-blur"
            data-battlefield-brush-bar="true"
          >
            <span className="flex items-center gap-1 px-2 text-sky-300 font-semibold">
              <Grid3X3 className="h-3.5 w-3.5" /> {t('战场格刷:')}
            </span>
            {BRUSH_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setPaintTool(opt.val)}
                title={t('快捷键 {hotkey}', { hotkey: opt.hotkey })}
                className={`rounded-lg px-2.5 py-1 transition ${
                  paintTool === opt.val
                    ? `${opt.tone} font-bold shadow-sm`
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900/92 p-1 text-xs shadow-lg backdrop-blur">
            <button
              type="button"
              onClick={() => rendererRef.current?.focusEditorOnBattleGrid()}
              title={t('将 3D 镜头对准战场棋盘 (快捷键 F)')}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-stone-200 hover:bg-stone-800 hover:text-sky-300"
            >
              <Crosshair className="h-3.5 w-3.5" /> {t('聚焦棋盘 (F)')}
            </button>
            <button
              type="button"
              onClick={handleOpenArenaInSceneEditor}
              title={t('跳转到「3D 场景」编辑该战场的 3D 模型、摆件与灯光')}
              className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-amber-200 hover:bg-amber-500/25"
            >
              <Map className="h-3.5 w-3.5" /> {t('编辑 3D 场景')}
            </button>
          </div>
        </div>

        {/* Bottom HUD Stats & Hint Pill */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-800 bg-stone-900/90 px-3 py-1.5 text-[11px] text-stone-300 backdrop-blur">
            <span className="font-mono font-semibold text-sky-300">
              {effectiveGrid.cols}×{effectiveGrid.rows}
            </span>
            <span className="text-stone-500">·</span>
            <span className="text-sky-300">{t('可走')} {gridStats.walkable}</span>
            <span className="text-red-400">{t('障碍')} {gridStats.blocked}</span>
            <span className="text-emerald-400">{t('我方出生')} {gridStats.playerSpawns}</span>
            <span className="text-orange-400">{t('敌方出生')} {gridStats.enemySpawns}</span>
            {(gridStats.playerSpawns === 0 || gridStats.enemySpawns === 0) && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                {t('提示: 建议至少绘制 1 处我方与敌方出生点')}
              </span>
            )}
          </div>
          <div className="hidden rounded-xl border border-stone-800 bg-stone-900/85 px-3 py-1.5 text-[11px] text-stone-400 backdrop-blur lg:block">
            {t('左键点击/拖拽涂刷格子 · 右键+WSAD 飞行 · 中键平移 · 滚轮缩放 · 1~5 切笔刷')}
          </div>
        </div>

        <div ref={containerRef} className="h-full w-full" />
      </div>
  );

  const inspectorPanel = (
      <aside className="h-full w-full overflow-y-auto bg-stone-900/95 p-4 text-xs space-y-3.5">
        <div className="border-b border-stone-800 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-bold text-sky-200">
              {effectiveMode === 'battle'
                ? activeBattle?.name || t('未选择战斗')
                : activeScene?.name || t('未选择场景')}
            </span>
            <span className="shrink-0 rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
              {effectiveMode === 'battle' ? activeBattle?.id : activeScene?.id}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-stone-400">
            {effectiveMode === 'battle'
              ? t('战棋战场格网、障碍与布阵编辑')
              : t('3D 场景默认战棋棋盘配置')}
          </div>
        </div>

        {/* Linked 3D Battle Scene & Grid Source */}
        <div className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-950/75 p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 font-semibold text-amber-200">
              <Layers className="h-3.5 w-3.5 text-amber-400" /> {t('关联 3D 战斗场景')}
            </span>
            <button
              type="button"
              onClick={handleOpenArenaInSceneEditor}
              className="flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
            >
              {t('3D 地编')} <ExternalLink className="h-3 w-3" />
            </button>
          </div>

          {effectiveMode === 'battle' && activeBattle ? (
            <>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] text-stone-400">{t('绑定 3D 场景 (sceneId)')}</label>
                  {activeScene?.isBattleScene && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                      {t('已关联 3D 战斗场景')}
                    </span>
                  )}
                </div>
                <select
                  data-testid="battlefield-linked-scene-select"
                  value={activeBattle.sceneId}
                  onChange={(e) => {
                    const nextSceneId = e.target.value;
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === activeBattle.id);
                      if (!b) return;
                      b.sceneId = nextSceneId;
                      const picked = d.scenes.find((s) => s.id === nextSceneId);
                      if (picked?.isBattleScene) {
                        delete b.battleSceneGltfUrl;
                        delete b.battleSceneMetaUrl;
                        delete b.shadowOnlyNodePaths;
                      }
                    });
                  }}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2 py-1.5 text-xs text-stone-100"
                >
                  {battleScenesList.length > 0 && (
                    <optgroup label={t('3D 战斗场景 ({battleScenesListCount})', { battleScenesListCount: battleScenesList.length })}>
                      {battleScenesList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {t('[战斗]')} {s.name} ({s.id})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label={t('探索 / 其他 3D 场景 ({otherScenesListCount})', { otherScenesListCount: otherScenesList.length })}>
                    {otherScenesList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.id})
                      </option>
                    ))}
                  </optgroup>
                </select>
                {activeScene?.isBattleScene && (
                  <div className="mt-1 text-[10px] text-stone-500">
                    {t('共')} {mod.battles.filter((b) => b.sceneId === activeScene.id).length} {t('场战斗关联此 3D 战斗场景')}
                  </div>
                )}
              </div>
              <ModelSelectorField
                label={t('独立战场 3D 底图 (battleSceneGltfUrl，可选)')}
                value={activeBattle.battleSceneGltfUrl ?? ''}
                category="scene"
                builtinKind="battleScene"
                placeholder={t('留空则沿用所属场景')}
                onChange={(url) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === activeBattle.id);
                    if (!b) return;
                    b.battleSceneGltfUrl = url || undefined;
                    if (!url) delete b.battleSceneMetaUrl;
                  })
                }
                onSelectSceneWithMeta={(gltfUrl, metaUrl) =>
                  mutateMod((d) => {
                    const b = d.battles.find((x) => x.id === activeBattle.id);
                    if (!b) return;
                    b.battleSceneGltfUrl = gltfUrl;
                    b.battleSceneMetaUrl = metaUrl;
                  })
                }
              />
              {activeBattle.battleSceneGltfUrl && (
                <div className="rounded-lg border border-amber-600/40 bg-amber-950/30 p-2 text-[11px] text-amber-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate font-mono text-[10px] text-amber-300/90">
                      {t('独立底图:')} {activeBattle.battleSceneGltfUrl.split('/').pop()}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const b = d.battles.find((x) => x.id === activeBattle.id);
                          if (!b) return;
                          delete b.battleSceneGltfUrl;
                          delete b.battleSceneMetaUrl;
                        })
                      }
                      className="shrink-0 text-[10px] text-stone-400 hover:text-rose-300"
                    >
                      {t('清除')}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenArenaInSceneEditor}
                    className="w-full rounded bg-amber-500/20 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                  >
                    {t('提取为 3D 战斗场景并进入地编 →')}
                  </button>
                </div>
              )}
            </>
          ) : activeScene ? (
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-stone-400">
                {t('当前为')} {activeScene.isBattleScene ? t('3D 战斗场景') : t('普通 3D 场景')}
              </span>
              {!activeScene.isBattleScene && (
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === activeScene.id);
                      if (s) s.isBattleScene = true;
                    })
                  }
                  className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/25"
                >
                  {t('标记为战斗场景')}
                </button>
              )}
            </div>
          ) : null}

          {/* Grid Source Status & Actions */}
          <div className="border-t border-stone-800/80 pt-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-stone-400">{t('当前棋盘来源')}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  gridSourceKind === 'battle-custom'
                    ? 'bg-amber-500/20 text-amber-300'
                    : gridSourceKind === 'meta-preview'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-sky-500/20 text-sky-300'
                }`}
              >
                {gridSourceKind === 'battle-custom'
                  ? t('本战专属棋盘')
                  : gridSourceKind === 'meta-preview'
                    ? t('原版 Meta 预览（涂刷即编辑）')
                    : gridSourceKind === 'scene-custom'
                      ? t('战斗场景棋盘')
                      : t('场景共享棋盘')}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {effectiveArenaMetaUrl && (
                <button
                  type="button"
                  disabled={metaImporting}
                  onClick={() => void handleImportFromMeta()}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-600/50 bg-emerald-950/40 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-50"
                >
                  <Download className="h-3 w-3" />
                  {metaImporting ? t('导入中...') : t('从 Meta 导入原版格网')}
                </button>
              )}

              {effectiveMode === 'battle' && activeBattle && !activeBattle.battleGrid && (
                <button
                  type="button"
                  onClick={() =>
                    mutateMod((d) => {
                      const b = d.battles.find((x) => x.id === activeBattle.id);
                      if (b) b.battleGrid = cloneGrid(effectiveGrid);
                    })
                  }
                  className="flex-1 rounded-lg border border-amber-600/50 bg-amber-950/40 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-900/50"
                >
                  {t('创建本战专属棋盘')}
                </button>
              )}

              {effectiveMode === 'battle' && activeBattle?.battleGrid && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (!activeScene) return;
                      mutateMod((d) => {
                        const sc = d.scenes.find((x) => x.id === activeScene.id);
                        if (sc && activeBattle.battleGrid) {
                          sc.battleGrid = cloneGrid(activeBattle.battleGrid);
                        }
                      });
                      pushToast(t('已同步棋盘至场景「{name}」', { name: activeScene.name }), 'success');
                    }}
                    className="flex-1 rounded-lg border border-sky-700/50 bg-sky-950/40 px-2 py-1 text-[11px] text-sky-200 hover:bg-sky-900/50"
                  >
                    {t('同步至场景')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        const b = d.battles.find((x) => x.id === activeBattle.id);
                        if (b) delete b.battleGrid;
                      })
                    }
                    className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-300 hover:border-red-500 hover:text-red-200"
                    title={t('移除本战专属覆盖，恢复使用关联场景棋盘')}
                  >
                    <RotateCcw className="h-3 w-3" /> {t('恢复继承')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Grid Geometry & Spatial Parameters */}
        <div className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-950/75 p-3">
          <div className="font-semibold text-sky-300">{t('棋盘尺寸与空间对齐')}</div>
          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">{t('列 (cols)')}</label>
              <input
                type="number"
                min={6}
                max={64}
                value={effectiveGrid.cols}
                onChange={(e) => {
                  const val = Math.max(6, Math.min(64, Number(e.target.value) || 12));
                  mutateActiveGrid((g) => {
                    g.cols = val;
                    delete g.worldCells;
                  });
                }}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1 text-center text-xs text-stone-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">{t('行 (rows)')}</label>
              <input
                type="number"
                min={6}
                max={64}
                value={effectiveGrid.rows}
                onChange={(e) => {
                  const val = Math.max(6, Math.min(64, Number(e.target.value) || 10));
                  mutateActiveGrid((g) => {
                    g.rows = val;
                    delete g.worldCells;
                  });
                }}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1 text-center text-xs text-stone-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">{t('格宽 (m)')}</label>
              <input
                type="number"
                step="0.1"
                min={0.5}
                max={4}
                value={effectiveGrid.cellSize}
                onChange={(e) => {
                  const val = Math.max(0.5, Math.min(4, Number(e.target.value) || 2.2));
                  mutateActiveGrid((g) => {
                    g.cellSize = val;
                    delete g.worldCells;
                  });
                }}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1 text-center text-xs text-stone-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">{t('原点 X')}</label>
              <input
                type="number"
                step="0.5"
                value={effectiveGrid.originX}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  mutateActiveGrid((g) => {
                    g.originX = val;
                    delete g.worldCells;
                  });
                }}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1 text-center text-xs text-stone-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">{t('原点 Z')}</label>
              <input
                type="number"
                step="0.5"
                value={effectiveGrid.originZ}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  mutateActiveGrid((g) => {
                    g.originZ = val;
                    delete g.worldCells;
                  });
                }}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1 text-center text-xs text-stone-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const center = rendererRef.current?.getEditorTargetPoint() ?? {
                  x: activeScene?.spawnPoint.x ?? 0,
                  y: 0,
                  z: activeScene?.spawnPoint.z ?? 0,
                };
                mutateActiveGrid((g) => {
                  const halfW = ((g.cols - 1) * g.cellSize) / 2;
                  const halfH = ((g.rows - 1) * g.cellSize) / 2;
                  g.originX = Number((center.x - halfW).toFixed(2));
                  g.originZ = Number((center.z - halfH).toFixed(2));
                  delete g.worldCells;
                });
              }}
              className="rounded-lg border border-sky-700/50 bg-sky-950/50 py-1.5 text-[11px] text-sky-200 hover:bg-sky-900/50"
            >
              {t('以视口中心居中')}
            </button>
            <button
              type="button"
              onClick={() => {
                mutateActiveGrid((g) => {
                  g.cells = makeDefault6v6Spawns(g);
                  delete g.playerSpawnOrder;
                  delete g.enemySpawnOrder;
                });
                pushToast(t('已自动生成左右 6v6 敌我出生点'), 'info');
              }}
              className="flex items-center justify-center gap-1 rounded-lg border border-emerald-700/50 bg-emerald-950/40 py-1.5 text-[11px] text-emerald-200 hover:bg-emerald-900/50"
            >
              <Sparkles className="h-3 w-3" /> {t('自动 6v6 布阵')}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              mutateActiveGrid((g) => {
                if (g.isRealBattlebox && g.worldCells) {
                  const resetCells: BattleGridConfig['cells'] = {};
                  for (let r = 0; r < g.rows; r++) {
                    for (let c = 0; c < g.cols; c++) {
                      const k = `${c},${r}`;
                      resetCells[k] = g.worldCells[k] ? 'walkable' : 'blocked';
                    }
                  }
                  g.cells = resetCells;
                } else {
                  g.cells = {};
                }
                delete g.playerSpawnOrder;
                delete g.enemySpawnOrder;
              });
            }}
            className="flex w-full items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-900 py-1.5 text-[11px] text-stone-300 hover:border-red-500 hover:text-red-300"
          >
            <Trash2 className="h-3 w-3" /> {t('清空全部障碍与出生点')}
          </button>
        </div>

        {/* Battle Roster Summary Shortcut (when editing a Battle) */}
        {effectiveMode === 'battle' && activeBattle && (
          <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/75 p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 font-semibold text-amber-200">
                <Swords className="h-3.5 w-3.5 text-amber-400" /> {t('参战阵容摘要')}
              </span>
              <span className="text-[10px] text-stone-400">
                {t('最多上阵')} {activeBattle.maxPartySize} {t('人 ·')} {activeBattle.canRetreat ? t('可撤退') : t('不可撤退')}
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {activeBattle.enemies.slice(0, 8).map((en, idx) => {
                const ch = mod.characters.find((c) => c.id === en.characterId);
                return (
                  <span
                    key={`${en.characterId}-${idx}`}
                    className="rounded border border-orange-700/40 bg-orange-950/40 px-1.5 py-0.5 text-[10px] text-orange-200"
                  >
                    {ch?.name ?? en.characterId}
                    {en.levelOverride ? ` Lv.${en.levelOverride}` : ''}
                  </span>
                );
              })}
              {activeBattle.enemies.length > 8 && (
                <span className="text-[10px] text-stone-500">
                  +{activeBattle.enemies.length - 8}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedBattleId(activeBattle.id);
                setActiveTab('battles');
              }}
              className="w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              {t('前往「战斗配置」编辑敌方与奖励 →')}
            </button>
          </div>
        )}

        {/* Color Legend */}
        <div className="rounded-xl border border-stone-800/80 bg-stone-950/60 p-2.5 text-[11px] text-stone-400 space-y-1.5">
          <div className="font-semibold text-stone-300">{t('格网图例')}</div>
          <div className="grid grid-cols-2 gap-1.5">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-400/70" /> {t('可行走格')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-500/80" /> {t('不可通行障碍')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/85" /> {t('我方出生位')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-orange-500/85" /> {t('敌方出生位')}
            </span>
          </div>
        </div>
      </aside>
  );

  return (
    <div
      className="flex h-full w-full overflow-hidden bg-stone-950"
      data-battlefield-editor-root="true"
    >
      <DockWorkspace
        workspaceId="battlefield"
        defaultLayout={BATTLEFIELD_DEFAULT_DOCK_LAYOUT}
        panels={[
          {
            id: 'list',
            title: t('战场与场景列表'),
            icon: <Swords className="h-3.5 w-3.5 text-amber-400" />,
            content: listPanel,
          },
          {
            id: 'viewport',
            title: t('3D 战场视窗'),
            icon: <Grid3X3 className="h-3.5 w-3.5 text-sky-400" />,
            content: viewportPanel,
          },
          {
            id: 'inspector',
            title: t('战场棋盘参数'),
            icon: <Layers className="h-3.5 w-3.5 text-emerald-400" />,
            content: inspectorPanel,
          },
        ]}
      />
    </div>
  );
};
