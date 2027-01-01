import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Compass,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Footprints,
  Globe,
  Layers,
  Lightbulb,
  MapPin,
  Mountain,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sun,
  Trash2,
  User,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  buildSceneHierarchyTree,
  computeHierarchyRangeSelection,
  filterSceneHierarchyTree,
  findAncestorIdsForTarget,
  flattenHierarchyTree,
  hierarchyTargetKey,
  type FlatHierarchyRow,
  type HierarchyRowKind,
  type HierarchyTypeFilter,
  type SceneGlbHierarchyNode,
  type SceneHierarchyNode,
} from '../../../core/editor/sceneHierarchy';
import { useEscapeKey } from '../../common/useEscapeKey';
import type { ModPackage, PropKind, SceneDef, SceneLightType } from '../../../core/schema/modSchema';
import type { SelectedEditorTarget } from '../../../engine/core/types';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface SceneHierarchyPanelProps {
  mod: ModPackage;
  scene: SceneDef;
  glbTree: SceneGlbHierarchyNode[];
  hasTerrain: boolean;
  hasWater: boolean;
  walkableCellsCount: number;
  sceneTypeFilter: 'all' | 'explore' | 'battle';
  selectedTargets: SelectedEditorTarget[];
  renamingTargetKey: string | null;

  onSetSceneTypeFilter: (f: 'all' | 'explore' | 'battle') => void;
  onSelectSceneId: (sceneId: string) => void;
  onCreateNewScene: () => void;
  onCreateNewBattleScene: () => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
  onExtractBattleScenes: () => void;

  onSelectTarget: (target: SelectedEditorTarget | null) => void;
  onSetSelectedTargets: (targets: SelectedEditorTarget[]) => void;
  onToggleSelectedTarget: (target: SelectedEditorTarget) => void;
  onFocusSelection: () => void;
  onSnapToGround: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onRenameEntity: (target: SelectedEditorTarget, nextName: string) => void;
  onSetRenamingTargetKey: (key: string | null) => void;
  onToggleVisibility: (node: SceneHierarchyNode) => void;
  onResetSceneNodeOverride: (nodePath: string) => void;
  onQuickCreate: (
    kind: 'npc' | 'chest' | 'portal' | 'trigger' | 'prop' | 'light',
    propKind?: PropKind,
    lightType?: SceneLightType
  ) => void;
  onSystemAction: (action: 'scene' | 'lighting' | 'terrain' | 'navmesh' | 'camera') => void;
}

const DEFAULT_EXPANDED = new Set<string>([
  'folder:environment',
  'folder:lights',
  'folder:entities',
  'folder:npcs',
  'folder:chests',
  'folder:portals',
  'folder:triggers',
  'folder:props',
  'folder:sceneGlb',
]);

function renderNodeIcon(kind: HierarchyRowKind, expanded: boolean): React.ReactNode {
  switch (kind) {
    case 'scene-root':
      return <Globe className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
    case 'folder':
      return expanded ? (
        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300/80" />
      ) : (
        <Folder className="h-3.5 w-3.5 shrink-0 text-stone-400" />
      );
    case 'system-camera':
      return <Camera className="h-3.5 w-3.5 shrink-0 text-stone-300" />;
    case 'system-lighting':
      return <Sun className="h-3.5 w-3.5 shrink-0 text-amber-300" />;
    case 'system-terrain':
      return <Mountain className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
    case 'system-navmesh':
      return <Footprints className="h-3.5 w-3.5 shrink-0 text-cyan-400" />;
    case 'system-water':
      return <Waves className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
    case 'spawn':
      return <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
    case 'npc':
      return <User className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
    case 'chest':
      return <Package className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
    case 'portal':
      return <Compass className="h-3.5 w-3.5 shrink-0 text-cyan-400" />;
    case 'trigger':
      return <Zap className="h-3.5 w-3.5 shrink-0 text-purple-400" />;
    case 'light':
      return <Lightbulb className="h-3.5 w-3.5 shrink-0 text-yellow-300" />;
    case 'prop':
      return <Box className="h-3.5 w-3.5 shrink-0 text-orange-300" />;
    case 'sceneNode':
      return <Layers className="h-3.5 w-3.5 shrink-0 text-sky-300/80" />;
  }
}

export const SceneHierarchyPanel: React.FC<SceneHierarchyPanelProps> = ({
  mod,
  scene,
  glbTree,
  hasTerrain,
  hasWater,
  walkableCellsCount,
  sceneTypeFilter,
  selectedTargets,
  renamingTargetKey,
  onSetSceneTypeFilter,
  onSelectSceneId,
  onCreateNewScene,
  onCreateNewBattleScene,
  onDuplicateScene,
  onDeleteScene,
  onExtractBattleScenes,
  onSelectTarget,
  onSetSelectedTargets,
  onToggleSelectedTarget,
  onFocusSelection,
  onSnapToGround,
  onDuplicateSelected,
  onDeleteSelected,
  onRenameEntity,
  onSetRenamingTargetKey,
  onToggleVisibility,
  onResetSceneNodeOverride,
  onQuickCreate,
  onSystemAction,
}) => {
  useLocale();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<HierarchyTypeFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(DEFAULT_EXPANDED));
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    node: SceneHierarchyNode | null;
  } | null>(null);

  const anchorKeyRef = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastPrimarySelKeyRef = useRef<string | null>(null);

  const selectedKeySet = useMemo(
    () => new Set(selectedTargets.map(hierarchyTargetKey)),
    [selectedTargets]
  );

  const fullTree = useMemo(
    () =>
      buildSceneHierarchyTree({
        scene,
        mod,
        glbTree,
        hasTerrain,
        hasWater,
        walkableCellsCount,
      }),
    [scene, mod, glbTree, hasTerrain, hasWater, walkableCellsCount]
  );

  // Auto-expand ancestor branches & scroll into view when an object is selected in the 3D Viewport
  const primarySelected =
    selectedTargets.length > 0 ? selectedTargets[selectedTargets.length - 1] : null;
  const primarySelKey = primarySelected ? hierarchyTargetKey(primarySelected) : null;

  useEffect(() => {
    if (!primarySelected || !primarySelKey || primarySelKey === lastPrimarySelKeyRef.current) {
      lastPrimarySelKeyRef.current = primarySelKey;
      return;
    }
    lastPrimarySelKeyRef.current = primarySelKey;
    const ancestors = findAncestorIdsForTarget(fullTree, primarySelected);
    if (ancestors && ancestors.length > 0) {
      setExpandedIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const id of ancestors) {
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    requestAnimationFrame(() => {
      const container = listRef.current;
      if (!container) return;
      const el = container.querySelector<HTMLElement>(
        `[data-hierarchy-key="${CSS.escape(primarySelKey)}"]`
      );
      el?.scrollIntoView({ block: 'nearest' });
    });
  }, [primarySelected, primarySelKey, fullTree]);

  // Close menus on outside click / Esc
  useEffect(() => {
    if (!contextMenu && !createMenuOpen) return;
    const close = () => {
      setContextMenu(null);
      setCreateMenuOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
    };
  }, [contextMenu, createMenuOpen]);

  useEscapeKey(() => {
    setContextMenu(null);
    setCreateMenuOpen(false);
  }, Boolean(contextMenu || createMenuOpen));

  const { tree: filteredTree, isFiltered, matchCount } = useMemo(
    () => filterSceneHierarchyTree(fullTree, query, typeFilter),
    [fullTree, query, typeFilter]
  );

  const { rows, truncated } = useMemo(
    () =>
      flattenHierarchyTree(filteredTree, expandedIds, {
        forceExpandAll: isFiltered,
        maxRows: 1200,
      }),
    [filteredTree, expandedIds, isFiltered]
  );

  // Sync renameDraft whenever F2 / context rename starts
  useEffect(() => {
    if (!renamingTargetKey) return;
    const row = rows.find(
      (r) => r.node.target && hierarchyTargetKey(r.node.target) === renamingTargetKey
    );
    if (row) {
      setRenameDraft(row.node.label);
    }
  }, [renamingTargetKey, rows]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAllFolders = () => {
    const all = new Set<string>();
    const walk = (n: SceneHierarchyNode, depth: number) => {
      if (n.children.length > 0 && depth < 5) {
        all.add(n.id);
        for (const ch of n.children) walk(ch, depth + 1);
      }
    };
    walk(fullTree, 0);
    setExpandedIds(all);
  };

  const collapseAllFolders = () => {
    setExpandedIds(new Set());
  };

  const handleRowClick = (e: React.MouseEvent, row: FlatHierarchyRow) => {
    const { node } = row;
    if (node.systemAction) {
      onSystemAction(node.systemAction);
      return;
    }
    if (!node.target) {
      if (row.hasChildren) toggleExpand(node.id);
      return;
    }
    const key = hierarchyTargetKey(node.target);
    if (e.shiftKey && anchorKeyRef.current) {
      const range = computeHierarchyRangeSelection(rows, anchorKeyRef.current, key);
      if (range.length > 0) {
        onSetSelectedTargets(range);
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      onToggleSelectedTarget(node.target);
      anchorKeyRef.current = key;
      return;
    }
    anchorKeyRef.current = key;
    onSelectTarget(node.target);
  };

  const handleRowDoubleClick = (row: FlatHierarchyRow) => {
    const { node } = row;
    if (node.systemAction) {
      onSystemAction(node.systemAction);
      return;
    }
    if (node.target) {
      onSelectTarget(node.target);
      setTimeout(() => onFocusSelection(), 20);
    } else if (row.hasChildren) {
      toggleExpand(node.id);
    }
  };

  const battleScenesCount = mod.scenes.filter((s) => s.isBattleScene).length;
  const exploreScenesCount = mod.scenes.length - battleScenesCount;
  const filteredScenes = mod.scenes.filter((s) =>
    sceneTypeFilter === 'battle'
      ? Boolean(s.isBattleScene)
      : sceneTypeFilter === 'explore'
        ? !s.isBattleScene
        : true
  );
  const extractableArenaCount = new Set(
    mod.battles
      .map((b) => b.battleSceneGltfUrl?.trim())
      .filter((u): u is string => Boolean(u))
  ).size;
  const overrideCount = Object.keys(scene.sceneNodeOverrides ?? {}).length;

  return (
    <div
      data-testid="scene-hierarchy-panel"
      className="relative flex h-full w-full min-h-0 flex-col bg-stone-900/95 text-xs text-stone-200 select-none"
    >
      {/* Scene Switcher Header */}
      <div className="space-y-1.5 border-b border-stone-800 bg-stone-950/60 p-2">
        <div className="flex flex-wrap items-center justify-between gap-1 gap-y-1">
          <span className="shrink-0 text-[11px] font-semibold whitespace-nowrap text-stone-400">
            {t('场景 (')}{mod.scenes.length})
          </span>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onSetSceneTypeFilter('all');
                onCreateNewScene();
              }}
              title={t('新建 3D 探索场景')}
              className="flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/30"
            >
              <Plus className="h-3 w-3" /> {t('探索')}
            </button>
            <button
              type="button"
              onClick={() => {
                onSetSceneTypeFilter('all');
                onCreateNewBattleScene();
              }}
              title={t('新建 3D 战斗场景')}
              className="flex items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/30"
            >
              <Plus className="h-3 w-3" /> {t('战斗')}
            </button>
            <button
              type="button"
              onClick={() => onDuplicateScene(scene.id)}
              title={t('复制当前场景')}
              className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
            >
              <Copy className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={mod.scenes.length <= 1}
              onClick={() => onDeleteScene(scene.id)}
              title={t('删除当前场景')}
              className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-400 hover:border-rose-500 hover:text-rose-300 disabled:opacity-35"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-0.5 rounded-md bg-stone-950 p-0.5 text-[10px]">
          {(
            [
              ['all', t('全部 {scenesCount}', { scenesCount: mod.scenes.length })],
              ['explore', t('探索 {exploreScenesCount}', { exploreScenesCount })],
              ['battle', t('战斗 {battleScenesCount}', { battleScenesCount })],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              data-testid={`scene-filter-${val}`}
              onClick={() => {
                onSetSceneTypeFilter(val);
                if (val === 'battle' && !scene.isBattleScene) {
                  const firstBattle = mod.scenes.find((s) => s.isBattleScene);
                  if (firstBattle) onSelectSceneId(firstBattle.id);
                } else if (val === 'explore' && scene.isBattleScene) {
                  const firstExplore = mod.scenes.find((s) => !s.isBattleScene);
                  if (firstExplore) onSelectSceneId(firstExplore.id);
                }
              }}
              className={`rounded py-0.5 transition ${
                sceneTypeFilter === val
                  ? 'bg-stone-800 font-bold text-amber-200'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <SceneSearchablePicker
          scenes={filteredScenes}
          activeSceneId={scene.id}
          startSceneId={mod.startSceneId}
          onSelectSceneId={onSelectSceneId}
        />

        {extractableArenaCount > 0 && (
          <button
            type="button"
            onClick={onExtractBattleScenes}
            className="w-full rounded border border-rose-500/40 bg-rose-950/35 px-2 py-1 text-[10px] text-rose-200 hover:bg-rose-900/45"
          >
            {t('提取战斗 3D 场景入库 (')}{extractableArenaCount})
          </button>
        )}
      </div>

      {/* Unity Hierarchy Action & Search Bar */}
      <div className="space-y-1.5 border-b border-stone-800 bg-stone-900/90 px-2 py-1.5">
        <div className="flex items-center gap-1">
          {/* + Create GameObject Button */}
          <div className="relative">
            <button
              type="button"
              data-testid="hierarchy-create-btn"
              onClick={(e) => {
                e.stopPropagation();
                setCreateMenuOpen((v) => !v);
              }}
              title={t('在场景中新建实体或 3D 物体')}
              className="flex items-center gap-0.5 rounded border border-stone-700 bg-stone-950 px-1.5 py-1 text-[11px] text-amber-300 hover:border-amber-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <ChevronDown className="h-2.5 w-2.5 text-stone-400" />
            </button>

            {createMenuOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full left-0 z-50 mt-1 w-44 rounded-lg border border-stone-700 bg-stone-900 py-1 text-[11px] shadow-2xl"
              >
                <div className="px-2.5 py-0.5 text-[10px] font-semibold text-stone-500">
                  {t('交互实体')}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onQuickCreate('npc');
                    setCreateMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-sky-200 hover:bg-stone-800"
                >
                  <User className="h-3.5 w-3.5 text-sky-400" /> {t('新建 NPC 角色')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onQuickCreate('chest');
                    setCreateMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-amber-200 hover:bg-stone-800"
                >
                  <Package className="h-3.5 w-3.5 text-amber-400" /> {t('新建宝箱')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onQuickCreate('portal');
                    setCreateMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-cyan-200 hover:bg-stone-800"
                >
                  <Compass className="h-3.5 w-3.5 text-cyan-400" /> {t('新建传送点')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onQuickCreate('trigger');
                    setCreateMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-purple-200 hover:bg-stone-800"
                >
                  <Zap className="h-3.5 w-3.5 text-purple-400" /> {t('新建区域触发器')}
                </button>
                <div className="my-1 border-t border-stone-800" />
                <div className="px-2.5 py-0.5 text-[10px] font-semibold text-stone-500">
                  {t('场景灯光 (Lights)')}
                </div>
                {(
                  [
                    ['point', t('点光源 (PointLight)')],
                    ['spot', t('聚光灯 (SpotLight)')],
                    ['directional', t('平行补光 (Directional)')],
                  ] as Array<[SceneLightType, string]>
                ).map(([lt, lbl]) => (
                  <button
                    key={lt}
                    type="button"
                    onClick={() => {
                      onQuickCreate('light', undefined, lt);
                      setCreateMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-yellow-200 hover:bg-stone-800"
                  >
                    <Lightbulb className="h-3 w-3 text-yellow-300" /> {lbl}
                  </button>
                ))}
                <div className="my-1 border-t border-stone-800" />
                <div className="px-2.5 py-0.5 text-[10px] font-semibold text-stone-500">
                  {t('3D 摆件物体')}
                </div>
                {(
                  [
                    ['pavilion', t('武侠凉亭')],
                    ['house', t('古风民居')],
                    ['gate', t('山门牌坊')],
                    ['lantern', t('红灯笼')],
                    ['pine', t('古松')],
                    ['rock', t('太湖石')],
                  ] as Array<[PropKind, string]>
                ).map(([pk, lbl]) => (
                  <button
                    key={pk}
                    type="button"
                    onClick={() => {
                      onQuickCreate('prop', pk);
                      setCreateMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-1 text-left text-stone-200 hover:bg-stone-800"
                  >
                    <Box className="h-3 w-3 text-orange-300" /> {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Search Bar (supports t:npc / t:prop / t:mesh) */}
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('搜索 Hierarchy (支持 t:npc / t:mesh)')}
              className="w-full rounded border border-stone-800 bg-stone-950 py-1 pr-5 pl-6 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 text-stone-500 hover:text-stone-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={expandAllFolders}
            title={t('展开所有层级节点')}
            className="rounded border border-stone-800 bg-stone-950 p-1 text-stone-400 hover:border-stone-600 hover:text-stone-200"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={collapseAllFolders}
            title={t('全部折叠')}
            className="rounded border border-stone-800 bg-stone-950 p-1 text-stone-400 hover:border-stone-600 hover:text-stone-200"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Quick Type Filters */}
        <div className="flex flex-wrap gap-1 text-[10px]">
          {(
            [
              ['all', t('全部')],
              ['npc', `NPC(${scene.npcs.length})`],
              ['chest', t('箱({chestsCount})', { chestsCount: scene.chests.length })],
              ['portal', t('传({portalsCount})', { portalsCount: scene.portals.length })],
              ['trigger', t('触({triggersCount})', { triggersCount: scene.triggers.length })],
              ...((scene.lights?.length ?? 0) > 0
                ? ([['light', t('灯({lightsCount})', { lightsCount: scene.lights?.length ?? 0 })]] as const)
                : []),
              ['prop', t('摆({propsCount})', { propsCount: scene.props.length })],
              ...(glbTree.length > 0 ? ([['sceneNode', t('实景')]] as const) : []),
              ...(overrideCount > 0 ? ([['overridden', t('已改({overrideCount})', { overrideCount })]] as const) : []),
            ] as Array<[HierarchyTypeFilter, string]>
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTypeFilter(k)}
              className={`rounded border px-1.5 py-0.2 transition ${
                typeFilter === k
                  ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                  : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
              }`}
            >
              {lbl}
            </button>
          ))}
          {isFiltered && (
            <span className="ml-auto self-center text-[10px] text-sky-300">
              {matchCount} {t('命中')}
            </span>
          )}
        </div>
      </div>

      {/* Unity Hierarchy Tree List */}
      <div
        ref={listRef}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, node: null });
        }}
        className="min-h-0 flex-1 overflow-y-auto py-1"
      >
        {rows.map((row) => {
          const { node, depth, hasChildren, expanded } = row;
          const tKey = node.target ? hierarchyTargetKey(node.target) : null;
          const isSelected = Boolean(tKey && selectedKeySet.has(tKey));
          const isSceneRootSelected =
            node.kind === 'scene-root' && selectedTargets.length === 0;
          const isHidden = node.visible === false;
          const isRenaming = Boolean(tKey && renamingTargetKey === tKey && node.renameable);

          return (
            <div
              key={node.id}
              data-hierarchy-key={tKey ?? node.id}
              onClick={(e) => handleRowClick(e, row)}
              onDoubleClick={() => handleRowDoubleClick(row)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (node.target && !isSelected) {
                  onSelectTarget(node.target);
                }
                setContextMenu({ x: e.clientX, y: e.clientY, node });
              }}
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              className={`group relative flex h-[24px] cursor-pointer items-center gap-1 pr-2 text-[11px] transition-colors ${
                isSelected
                  ? 'bg-sky-500/25 text-white font-medium'
                  : isSceneRootSelected
                    ? 'bg-amber-500/15 text-amber-200 font-semibold'
                    : 'text-stone-300 hover:bg-stone-800/75'
              } ${isHidden ? 'opacity-50' : ''}`}
            >
              {/* Blue Prefab/Node Override Bar (Unity style) */}
              {node.overridden && (
                <span
                  title={t('存在场景覆盖修改')}
                  className="absolute top-0.5 bottom-0.5 left-0 w-[3px] rounded-r bg-sky-400"
                />
              )}

              {/* Tree Chevron */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (hasChildren) toggleExpand(node.id);
                }}
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-stone-700/70 ${
                  hasChildren ? 'text-stone-400' : 'pointer-events-none opacity-0'
                }`}
              >
                {expanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>

              {renderNodeIcon(node.kind, expanded)}

              {isRenaming ? (
                <input
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={() => {
                    if (node.target && renameDraft.trim()) {
                      onRenameEntity(node.target, renameDraft);
                    }
                    onSetRenamingTargetKey(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      if (node.target && renameDraft.trim()) {
                        onRenameEntity(node.target, renameDraft);
                      }
                      onSetRenamingTargetKey(null);
                    } else if (e.key === 'Escape') {
                      onSetRenamingTargetKey(null);
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-amber-400 bg-stone-950 px-1 py-0 text-[11px] text-white focus:outline-none"
                />
              ) : (
                <span
                  title={node.target?.id ?? node.label}
                  className={`min-w-0 flex-1 truncate ${
                    node.kind === 'scene-root' ? 'font-bold text-amber-200' : ''
                  }`}
                >
                  {node.label}
                </span>
              )}

              {/* Subtle metadata tags */}
              {node.hasCustomModel && (
                <span className="shrink-0 text-[9px] text-amber-300" title={t('绑定外部 3D 模型')}>
                  ★
                </span>
              )}
              {node.baked && (
                <span className="shrink-0 rounded bg-sky-950/90 px-1 text-[9px] text-sky-300">
                  {t('烘焙')}
                </span>
              )}
              {node.badge && (
                <span className="shrink-0 rounded bg-stone-800 px-1 text-[9px] text-stone-400">
                  {node.badge}
                </span>
              )}
              {node.count !== undefined && (
                <span className="shrink-0 font-mono text-[10px] text-stone-500 tabular-nums">
                  {node.count}
                </span>
              )}

              {/* Unity Eye Visibility Toggle */}
              {node.canToggleVisibility && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleVisibility(node);
                  }}
                  title={isHidden ? t('显示此物体') : t('隐藏此物体')}
                  className={`shrink-0 rounded p-0.5 transition ${
                    isHidden
                      ? 'text-rose-400 opacity-100 hover:bg-stone-700'
                      : 'text-stone-400 opacity-0 hover:bg-stone-700 hover:text-stone-100 group-hover:opacity-100'
                  }`}
                >
                  {isHidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </button>
              )}
            </div>
          );
        })}

        {truncated && (
          <div className="px-3 py-2 text-center text-[10px] text-stone-500">
            {t('已显示前 1200 个节点，请使用搜索框过滤定位更多节点')}
          </div>
        )}
      </div>

      {/* Unity-style Right-Click Context Menu */}
      {contextMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 200),
            top: Math.min(contextMenu.y, window.innerHeight - 280),
          }}
          className="fixed z-[110] w-48 rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-[11px] text-stone-200 shadow-2xl backdrop-blur"
        >
          {contextMenu.node?.target ? (
            <>
              <div className="truncate border-b border-stone-800 px-2.5 py-1 text-[10px] font-semibold text-amber-300">
                {contextMenu.node.label}
              </div>
              <button
                type="button"
                onClick={() => {
                  onFocusSelection();
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between px-2.5 py-1 hover:bg-stone-800"
              >
                <span className="flex items-center gap-1.5">
                  <Crosshair className="h-3 w-3 text-sky-400" /> {t('聚焦视口')}
                </span>
                <span className="font-mono text-[10px] text-stone-500">F</span>
              </button>
              {contextMenu.node.target.kind !== 'sceneNode' && (
                <button
                  type="button"
                  onClick={() => {
                    onSnapToGround();
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-1.5 px-2.5 py-1 hover:bg-stone-800"
                >
                  <ArrowDownToLine className="h-3 w-3 text-emerald-400" /> {t('贴合地面')}
                </button>
              )}
              {contextMenu.node.renameable && (
                <button
                  type="button"
                  onClick={() => {
                    if (contextMenu.node?.target) {
                      onSetRenamingTargetKey(hierarchyTargetKey(contextMenu.node.target));
                    }
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-between px-2.5 py-1 hover:bg-stone-800"
                >
                  <span className="flex items-center gap-1.5">
                    <Pencil className="h-3 w-3 text-amber-300" /> {t('重命名')}
                  </span>
                  <span className="font-mono text-[10px] text-stone-500">F2</span>
                </button>
              )}
              {contextMenu.node.target.kind !== 'spawn' && (
                <button
                  type="button"
                  onClick={() => {
                    onDuplicateSelected();
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center justify-between px-2.5 py-1 hover:bg-stone-800"
                >
                  <span className="flex items-center gap-1.5">
                    <Copy className="h-3 w-3 text-stone-300" /> {t('复制')}
                  </span>
                  <span className="font-mono text-[10px] text-stone-500">Ctrl+D</span>
                </button>
              )}
              {contextMenu.node.canToggleVisibility && (
                <button
                  type="button"
                  onClick={() => {
                    if (contextMenu.node) onToggleVisibility(contextMenu.node);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-1.5 px-2.5 py-1 hover:bg-stone-800"
                >
                  {contextMenu.node.visible === false ? (
                    <>
                      <Eye className="h-3 w-3 text-emerald-300" /> {t('显示物体')}
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3 text-stone-400" /> {t('隐藏物体')}
                    </>
                  )}
                </button>
              )}
              {contextMenu.node.target.kind === 'sceneNode' && contextMenu.node.overridden && (
                <button
                  type="button"
                  onClick={() => {
                    if (contextMenu.node?.target) {
                      onResetSceneNodeOverride(contextMenu.node.target.id);
                    }
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-1.5 px-2.5 py-1 text-amber-200 hover:bg-stone-800"
                >
                  <RotateCcw className="h-3 w-3" /> {t('恢复原位与初始显隐')}
                </button>
              )}
              {contextMenu.node.target.kind !== 'spawn' && (
                <>
                  <div className="my-1 border-t border-stone-800" />
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteSelected();
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center justify-between px-2.5 py-1 text-rose-300 hover:bg-rose-950/60"
                  >
                    <span className="flex items-center gap-1.5">
                      <Trash2 className="h-3 w-3" />
                      {contextMenu.node.target.kind === 'sceneNode' ? t('隐藏实景节点') : t('删除')}
                    </span>
                    <span className="font-mono text-[10px] text-rose-400/70">Del</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <div className="px-2.5 py-0.5 text-[10px] font-semibold text-stone-500">
                {t('在当前场景新建')}
              </div>
              <button
                type="button"
                onClick={() => {
                  onQuickCreate('npc');
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
              >
                <User className="h-3.5 w-3.5 text-sky-400" /> {t('新建 NPC')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onQuickCreate('chest');
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
              >
                <Package className="h-3.5 w-3.5 text-amber-400" /> {t('新建宝箱')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onQuickCreate('portal');
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
              >
                <Compass className="h-3.5 w-3.5 text-cyan-400" /> {t('新建传送点')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onQuickCreate('trigger');
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
              >
                <Zap className="h-3.5 w-3.5 text-purple-400" /> {t('新建区域触发器')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onQuickCreate('prop', 'pavilion');
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
              >
                <Box className="h-3.5 w-3.5 text-orange-300" /> {t('新建 3D 凉亭摆件')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

function fuzzyMatchScore(text: string, query: string): number {
  const hay = text.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const idx = hay.indexOf(q);
  if (idx >= 0) return 1000 - idx;
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) {
      qi++;
      streak++;
      score += 10 + streak * 4;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : -1;
}

const SceneSearchablePicker: React.FC<{
  scenes: SceneDef[];
  activeSceneId: string;
  startSceneId: string;
  onSelectSceneId: (id: string) => void;
}> = ({ scenes, activeSceneId, startSceneId, onSelectSceneId }) => {
  useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedScene =
    scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;

  const formatSceneLabel = (s: SceneDef) =>
    `${s.isBattleScene ? t('[战斗] ') : s.isWorldMap ? t('[大地图] ') : ''}${s.name} (${s.id})${s.id === startSceneId ? t(' [初始]') : ''}`;

  const matched = useMemo(() => {
    const q = query.trim();
    if (!q) return scenes;
    return scenes
      .map((s, idx) => {
        const score = Math.max(
          fuzzyMatchScore(s.name, q),
          fuzzyMatchScore(s.id, q),
          fuzzyMatchScore(`${s.name} ${s.id}`, q)
        );
        return { s, idx, score };
      })
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map((x) => x.s);
  }, [scenes, query]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const spaceBelow = Math.max(120, window.innerHeight - r.bottom - 12);
    const spaceAbove = Math.max(120, r.top - 12);
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(340, openUp ? spaceAbove : spaceBelow);
    const width = Math.max(r.width, 240);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setRect({
      left,
      top: openUp ? Math.max(8, r.top - Math.min(maxHeight, 340) - 4) : r.bottom + 4,
      width,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    setQuery('');
    const curIdx = Math.max(0, scenes.findIndex((s) => s.id === activeSceneId));
    setHighlightIdx(curIdx);
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => updatePosition();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [open, activeSceneId, scenes]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-scene-opt-idx="${highlightIdx}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open]);

  const choose = (s: SceneDef) => {
    onSelectSceneId(s.id);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="scene-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={scenes.length === 0}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-1.5 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-left text-[11px] text-stone-100 hover:border-stone-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
      >
        <span className="min-w-0 truncate">
          {selectedScene ? formatSceneLabel(selectedScene) : t('（当前分类暂无场景）')}
        </span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={popoverRef}
            data-testid="scene-picker-popover"
            style={{
              position: 'fixed',
              left: rect.left,
              top: rect.top,
              width: rect.width,
              maxHeight: rect.maxHeight,
              zIndex: 9999,
            }}
            className="flex flex-col overflow-hidden rounded-md border border-stone-600 bg-stone-950 text-[11px] text-stone-100 shadow-2xl"
          >
            <div className="flex items-center gap-1.5 border-b border-stone-800 px-2 py-1.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-stone-500" />
              <input
                ref={inputRef}
                type="text"
                data-testid="scene-picker-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    triggerRef.current?.focus();
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightIdx((i) => Math.min(Math.max(0, matched.length - 1), i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const hit = matched[highlightIdx] ?? matched[0];
                    if (hit) choose(hit);
                  }
                }}
                placeholder={t('搜索地图名或 ID…')}
                className="min-w-0 flex-1 bg-transparent text-[11px] text-stone-100 placeholder:text-stone-500 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="text-stone-500 hover:text-stone-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <span className="shrink-0 text-[10px] text-stone-500">{matched.length}</span>
            </div>
            <div ref={listRef} role="listbox" className="min-h-0 flex-1 overflow-y-auto py-1">
              {matched.length === 0 ? (
                <div className="px-2.5 py-3 text-center text-stone-500">{t('无匹配地图')}</div>
              ) : (
                matched.map((s, idx) => {
                  const active = s.id === activeSceneId;
                  const hi = idx === highlightIdx;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-scene-opt-idx={idx}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => choose(s)}
                      className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left ${
                        hi
                          ? 'bg-amber-500/20 text-amber-100'
                          : active
                            ? 'bg-stone-800 text-amber-200'
                            : 'text-stone-200 hover:bg-stone-800/80'
                      }`}
                    >
                      <span className="min-w-0 truncate">{formatSceneLabel(s)}</span>
                      {active && <span className="shrink-0 text-[10px] text-amber-400">●</span>}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
