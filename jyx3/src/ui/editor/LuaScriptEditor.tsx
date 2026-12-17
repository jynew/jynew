import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Blocks,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Columns2,
  Command,
  Copy,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  Map as MapIcon,
  Package,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  WrapText,
  X,
  Zap,
} from 'lucide-react';
import {
  createSplitNode,
  createTabsNode,
  type DockNode,
} from '../../core/editor/dockLayout';
import {
  buildScriptFolderTree,
  buildScriptSceneTree,
  closeAllScriptTabs,
  closeOtherScriptTabs,
  closeScriptTab,
  collectAllFolderIds,
  createInitialScriptWorkspace,
  getActiveScriptKey,
  getScriptBasename,
  getScriptDirname,
  listAllOpenScriptKeys,
  normalizeScriptFolderPath,
  openScriptInWorkspace,
  openScriptSplitRight,
  renameScriptInWorkspace,
  syncWorkspaceWithAvailableKeys,
  type ScriptPaneId,
  type ScriptSceneRef,
  type ScriptTreeNode,
  type ScriptWorkspaceState,
} from '../../core/editor/scriptWorkspace';
import { sortLuaScriptKeys } from '../../core/events/luaHighlight';
import {
  classifyLuaScriptRole,
  extractModCustomApisStatic,
  resolveBootCoreScriptKeys,
  validateModLuaWorkspace,
  type LuaWorkspaceValidationReport,
  type ModExtensionDiagnostic,
} from '../../core/extensions';
import type { ModPackage } from '../../core/schema/modSchema';
import { useEditorStore } from '../../store/editorStore';
import { DockWorkspace } from './DockWorkspace';
import {
  buildLuaModelId,
  disposeLuaModel,
  LuaCodeEditor,
  pruneUnusedLuaModels,
  type LuaCodeEditorHandle,
} from './LuaCodeEditor';
import { setDynamicModLuaApis } from './monacoDynamicApiRegistry';

const SCRIPT_DEFAULT_DOCK_LAYOUT: DockNode = createSplitNode(
  'script_root_split',
  'horizontal',
  [
    createTabsNode('script_left', ['list'], 'list'),
    createTabsNode('script_main', ['code'], 'code'),
  ],
  [0.22, 0.78]
);

interface LuaSnippet {
  id: string;
  label: string;
  code: string;
}

const LUA_SNIPPETS: LuaSnippet[] = [
  {
    id: 'talk',
    label: '对话',
    code: 'Talk(0, "少侠远道而来，且听老朽一言。", "talkname0", 1)\n',
  },
  {
    id: 'select',
    label: '多选分支',
    code: [
      'local choice = ShowSelectPanel(0, "少侠欲往何处？", { "切磋武艺", "打听江湖消息", "告辞" })',
      'if choice == 1 then',
      '  Talk(0, "好！请赐教！", "talkname0", 1)',
      'elseif choice == 2 then',
      '  Talk(0, "听闻近来江湖风波渐起，少侠多加小心。", "talkname0", 1)',
      'else',
      '  Talk(0, "后会有期。", "talkname0", 1)',
      'end',
      '',
    ].join('\n'),
  },
  {
    id: 'battle',
    label: '触发战斗',
    code: [
      'if AskBattle() == true then',
      '  if TryBattle(1) == true then',
      '    Talk(0, "少侠好身手，佩服佩服！", "talkname0", 1)',
      '  else',
      '    Talk(0, "承让了，少侠勤加修习后再来。", "talkname0", 1)',
      '  end',
      'end',
      '',
    ].join('\n'),
  },
  {
    id: 'flag_item',
    label: '赠礼 / Flag',
    code: [
      'if GetFlagInt("quest_gift_done") == 0 then',
      '  Talk(0, "这点微薄心意，请少侠务必收下。", "talkname0", 1)',
      '  AddItem(1, 1)',
      '  SetFlagInt("quest_gift_done", 1)',
      'else',
      '  Talk(0, "赠予少侠之物可还趁手？", "talkname0", 1)',
      'end',
      '',
    ].join('\n'),
  },
  {
    id: 'fade',
    label: '过场黑屏',
    code: ['DarkScence()', 'jyx2_Wait(0.5)', 'LightScence()', ''].join('\n'),
  },
  {
    id: 'scene_obj',
    label: '场景显隐',
    code: 'jyx2_ReplaceSceneObject("", "Level/Dynamic/Gate", "0") -- 0 隐藏 / 1 显示\n',
  },
];

const CORE_LUA_SNIPPETS: LuaSnippet[] = [
  {
    id: 'core_hook',
    label: '覆写 Hook',
    code: [
      'jyx3.hook("rpg.getMovePoints", function(ctx, next)',
      '  local base = next(ctx)',
      '  if ctx.unit and ctx.unit.buffs and (ctx.unit.buffs["duanjin"] or 0) > 0 then',
      '    return 1',
      '  end',
      '  return base',
      'end, { priority = 10 })',
      '',
    ].join('\n'),
  },
  {
    id: 'core_api',
    label: '注册新 Lua API',
    code: [
      'jyx3.api.register("GrantWuxiaGift", function(roleId, itemId, count)',
      '  Talk(roleId or 0, "特赠少侠一份江湖厚礼！", "talkname0", 1)',
      '  AddItem(itemId or 1, count or 1)',
      '  return true',
      'end, {',
      '  signature = "GrantWuxiaGift(roleId, itemId, count) -> boolean",',
      '  params = { "roleId: number", "itemId: number", "count: number" },',
      '  detail = "自定义剧情 API：对话并赠礼",',
      '})',
      '',
    ].join('\n'),
  },
  {
    id: 'core_damage',
    label: '自定义伤害',
    code: [
      'jyx3.hook("battle.calcSkillDamage", function(ctx, next)',
      '  local res = next(ctx)',
      '  if math.random() < 0.2 then',
      '    res.damage = math.floor((res.damage or 0) * 1.5)',
      '    res.popupText = "暴击 -" .. tostring(res.damage)',
      '    res.popupTone = "hurt"',
      '  end',
      '  return res',
      'end)',
      '',
    ].join('\n'),
  },
  {
    id: 'core_turn',
    label: '回合 Buff/再动',
    code: [
      'jyx3.hook("battle.onTurnEnd", function(ctx, next)',
      '  local unit = ctx.unit',
      '  if unit and jyx3.battle.getBuff(unit.unitId, "extra_turn") > 0 then',
      '    jyx3.battle.removeBuff(unit.unitId, "extra_turn")',
      '    return { state = ctx.state, extraTurnUnitId = unit.unitId }',
      '  end',
      '  return next(ctx)',
      'end)',
      '',
    ].join('\n'),
  },
  {
    id: 'core_bridge',
    label: '拦截 Bridge',
    code: [
      'jyx3.hook("bridge.addItem", function(ctx, next)',
      '  local item = jyx3.data.items[tostring(ctx.itemId)]',
      '  if item and ctx.count > 0 then',
      '    jyx3.state.appendLog("获得【" .. item.name .. "】×" .. tostring(ctx.count))',
      '  end',
      '  return next(ctx)',
      'end)',
      '',
    ].join('\n'),
  },
  {
    id: 'core_ui',
    label: '新建 UI 面板',
    code: [
      'jyx3.api.register("OpenMyPanel", function()',
      '  jyx3.ui.openPanel("my_custom_panel")',
      'end, { detail = "打开自定义 UI 面板" })',
      '',
      'jyx3.hook("ui.renderCustomPanel", function(ctx, next)',
      '  if ctx.panelId == "my_custom_panel" then',
      '    return {',
      '      id = "my_custom_panel",',
      '      title = "江湖秘阁",',
      '      subtitle = "由 Lua 声明式驱动的全新 UI 面板",',
      '      widgets = {',
      '        { kind = "banner", title = "武道气运", subtitle = "在此展示自定义状态与交互按钮", tone = "gold" },',
      '        { kind = "stats", columns = 3, items = { { label = "持有银两", value = tostring(jyx3.state.getSilver()) } } },',
      '      },',
      '    }',
      '  end',
      '  return next(ctx)',
      'end)',
      '',
    ].join('\n'),
  },
  {
    id: 'core_console',
    label: '控制台指令',
    code: [
      'jyx3.console.register("gift", function(args)',
      '  jyx3.state.addItem(args[1] or "1", tonumber(args[2]) or 1, true)',
      '  return { handled = true, message = "已发放测试道具" }',
      'end, { usage = "gift <itemId> [count]", description = "测试发放道具" })',
      '',
    ].join('\n'),
  },
];

const DEFAULT_NEW_SCRIPT_TEMPLATE = (key: string) =>
  [
    `-- Lua 脚本: scripts/${key}.lua (绑定键: lua:${key})`,
    'Talk(0, "少侠安好，这是一段新的 Lua 剧情脚本。", "talkname0", 1)',
    'do return end',
    '',
  ].join('\n');

const CORE_EXTENSION_TEMPLATE = (key: string) =>
  [
    `-- JYX3 MOD 核心扩展脚本: scripts/${key}.lua`,
    '-- 位于 scripts/core/ 下（或加入 mod.coreScripts）的脚本会在 MOD 启动时自动加载于安全 Lua 5.4 沙盒中。',
    '-- 提示：在 jyx3.hook("...") 内按 Ctrl+Space 可补全全部 49 个官方核心 Hook！',
    '',
    '-- 示例 1：动态修改核心规则（可调用 next(ctx) 串联默认逻辑）',
    'jyx3.hook("rpg.getMovePoints", function(ctx, next)',
    '  local base = next(ctx)',
    '  return base',
    'end, { priority = 0 })',
    '',
    '-- 示例 2：注册新的全局 Lua API（所有剧情脚本可直接调用，并自动获得编辑器补全）',
    'jyx3.api.register("ModGreeting", function(roleId, msg)',
    '  Talk(roleId or 0, msg or "欢迎来到自定义江湖！", "talkname0", 1)',
    '  return true',
    'end, {',
    '  signature = "ModGreeting(roleId, msg) -> boolean",',
    '  params = { "roleId: number", "msg: string" },',
    '  detail = "示例自定义全局 Lua API",',
    '})',
    '',
  ].join('\n');

const LIB_MODULE_TEMPLATE = (key: string) =>
  [
    `-- JYX3 公共 Lua 模块: scripts/${key}.lua`,
    `-- 其他脚本可通过 require("${key}") 加载本模块`,
    'local M = {}',
    '',
    'function M.clamp(val, minVal, maxVal)',
    '  if val < minVal then return minVal end',
    '  if val > maxVal then return maxVal end',
    '  return val',
    'end',
    '',
    'return M',
    '',
  ].join('\n');

function collectScriptReferences(mod: ModPackage): Record<string, ScriptSceneRef[]> {
  const map: Record<string, ScriptSceneRef[]> = {};
  const addRef = (
    eventId: string | undefined,
    sceneId: string,
    sceneName: string,
    label: string
  ) => {
    if (!eventId || !eventId.startsWith('lua:')) return;
    const raw = eventId.slice(4);
    const key = raw.includes('#') ? raw.slice(0, raw.indexOf('#')) : raw;
    if (!key) return;
    if (!map[key]) map[key] = [];
    map[key].push({ sceneId, sceneName, label });
  };

  for (const sc of mod.scenes) {
    for (const npc of sc.npcs) {
      const name = npc.displayName || npc.characterId;
      addRef(npc.eventId, sc.id, sc.name, `NPC「${name}」交互`);
      addRef(npc.useItemEventId, sc.id, sc.name, `NPC「${name}」用物`);
      addRef(npc.enterEventId, sc.id, sc.name, `NPC「${name}」靠近`);
    }
    for (const ch of sc.chests) {
      addRef(ch.eventId, sc.id, sc.name, `宝箱「${ch.name}」交互`);
      addRef(ch.useItemEventId, sc.id, sc.name, `宝箱「${ch.name}」钥匙`);
    }
    for (const tr of sc.triggers) {
      addRef(tr.eventId, sc.id, sc.name, `触发器「${tr.name}」`);
    }
  }
  return map;
}

function suggestNextScriptKey(existing: Set<string>, folderPrefix = ''): string {
  const cleanDir = normalizeScriptFolderPath(folderPrefix);
  let idx = 1;
  while (true) {
    const cand = cleanDir ? `${cleanDir}/script_${idx}` : `script_${idx}`;
    if (!existing.has(cand)) return cand;
    idx++;
  }
}

export const LuaScriptEditor: React.FC = () => {
  const { mod, selectedLuaScriptKey, setSelectedLuaScriptKey, mutateMod } = useEditorStore();
  const primaryEditorRef = useRef<LuaCodeEditorHandle | null>(null);
  const secondaryEditorRef = useRef<LuaCodeEditorHandle | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const luaKeys = useMemo(
    () => sortLuaScriptKeys(Object.keys(mod.luaScripts ?? {})),
    [mod.luaScripts]
  );
  const keySet = useMemo(() => new Set(luaKeys), [luaKeys]);
  const bootCoreKeys = useMemo(
    () => resolveBootCoreScriptKeys(mod.luaScripts, mod.coreScripts),
    [mod.luaScripts, mod.coreScripts]
  );
  const bootCoreKeySet = useMemo(() => new Set(bootCoreKeys), [bootCoreKeys]);
  const refMap = useMemo(() => collectScriptReferences(mod), [mod]);

  // Live Lua 5.4 syntax + static + sandbox dry-run validation state
  const [validationReport, setValidationReport] = useState<LuaWorkspaceValidationReport | null>(null);
  const [validating, setValidating] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'problems' | 'extensions' | 'output'>('problems');
  const validationSeqRef = useRef(0);
  const latestModRef = useRef(mod);
  latestModRef.current = mod;

  // Keep Monaco custom Lua API IntelliSense synced instantaneously on static edits
  useEffect(() => {
    const staticApis = extractModCustomApisStatic(mod.luaScripts, mod.coreScripts);
    if (!validationReport || validationReport.customApis.length === 0) {
      setDynamicModLuaApis(staticApis);
    } else {
      const merged = new Map(staticApis.map((a) => [a.name, a]));
      for (const a of validationReport.customApis) {
        merged.set(a.name, { ...merged.get(a.name), ...a });
      }
      setDynamicModLuaApis(Array.from(merged.values()));
    }
  }, [mod.luaScripts, mod.coreScripts, validationReport]);

  const runValidation = useCallback(async (openDrawerOnTrigger = false) => {
    const seq = ++validationSeqRef.current;
    setValidating(true);
    try {
      const report = await validateModLuaWorkspace(latestModRef.current, { dryRunCore: true });
      if (seq !== validationSeqRef.current) return;
      setValidationReport(report);
      setDynamicModLuaApis(report.customApis);
      if (openDrawerOnTrigger) {
        setDrawerOpen(true);
        setDrawerTab(report.diagnostics.length > 0 ? 'problems' : 'extensions');
      }
    } finally {
      if (seq === validationSeqRef.current) {
        setValidating(false);
      }
    }
  }, []);

  // Debounced live validation whenever scripts or coreScripts change
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runValidation(false);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [mod.meta.id, mod.luaScripts, mod.coreScripts, runValidation]);

  const diagSummaryByKey = useMemo(() => {
    const map = new Map<string, { errors: number; warnings: number; items: ModExtensionDiagnostic[] }>();
    if (!validationReport) return map;
    for (const d of validationReport.diagnostics) {
      let entry = map.get(d.scriptKey);
      if (!entry) {
        entry = { errors: 0, warnings: 0, items: [] };
        map.set(d.scriptKey, entry);
      }
      entry.items.push(d);
      if (d.severity === 'error') entry.errors += 1;
      else if (d.severity === 'warning') entry.warnings += 1;
    }
    return map;
  }, [validationReport]);

  // Multi-tab + split-pane workspace state
  const [workspace, setWorkspace] = useState<ScriptWorkspaceState>(() =>
    createInitialScriptWorkspace(
      selectedLuaScriptKey && mod.luaScripts && selectedLuaScriptKey in mod.luaScripts
        ? selectedLuaScriptKey
        : (luaKeys[0] ?? null)
    )
  );
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);

  // Project Explorer tree UI state
  const [explorerMode, setExplorerMode] = useState<'folder' | 'scene'>('folder');
  const [searchQuery, setSearchQuery] = useState('');
  const [rootExpanded, setRootExpanded] = useState(true);
  const [scriptsRootExpanded, setScriptsRootExpanded] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [extraFolders, setExtraFolders] = useState<string[]>([]);

  // Inline Create File / Create Folder / Rename / Delete state
  const [creatingFile, setCreatingFile] = useState(false);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [createError, setCreateError] = useState('');

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderInput, setNewFolderInput] = useState('');
  const [folderError, setFolderError] = useState('');

  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [renameError, setRenameError] = useState('');

  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [cursorByPane, setCursorByPane] = useState<
    Record<ScriptPaneId, { line: number; col: number }>
  >({
    primary: { line: 1, col: 1 },
    secondary: { line: 1, col: 1 },
  });
  const [showMinimap, setShowMinimap] = useState(true);
  const [wordWrap, setWordWrap] = useState(false);

  const prevModIdRef = useRef(mod.meta.id);

  // Reset open tabs cleanly when switching to a different MOD project
  useEffect(() => {
    if (prevModIdRef.current !== mod.meta.id) {
      prevModIdRef.current = mod.meta.id;
      const firstKey =
        selectedLuaScriptKey && mod.luaScripts && selectedLuaScriptKey in mod.luaScripts
          ? selectedLuaScriptKey
          : (luaKeys[0] ?? null);
      setWorkspace(createInitialScriptWorkspace(firstKey));
      setExtraFolders([]);
      setExpandedFolders({});
      pruneUnusedLuaModels(
        firstKey ? new Set([buildLuaModelId(mod.meta.id, firstKey)]) : new Set()
      );
    }
  }, [mod.meta.id, mod.luaScripts, luaKeys, selectedLuaScriptKey]);

  // Keep open tabs synced when scripts are externally added/deleted (e.g. Ctrl+Z, disk reload, AI patch)
  useEffect(() => {
    setWorkspace((prev) => syncWorkspaceWithAvailableKeys(prev, luaKeys, luaKeys[0] ?? null));
  }, [luaKeys]);

  // If external navigation selects a script key (e.g. jump from Scene Editor NPC or URL route), open it as a tab
  const lastExternalSelectedRef = useRef(selectedLuaScriptKey);
  useEffect(() => {
    if (selectedLuaScriptKey === lastExternalSelectedRef.current) return;
    lastExternalSelectedRef.current = selectedLuaScriptKey;
    if (selectedLuaScriptKey && keySet.has(selectedLuaScriptKey)) {
      setWorkspace((prev) => openScriptInWorkspace(prev, selectedLuaScriptKey));
    }
  }, [selectedLuaScriptKey, keySet]);

  const focusedActiveKey = getActiveScriptKey(workspace) ?? '';

  // Sync focused tab back to editorStore for URL persistence
  useEffect(() => {
    if (focusedActiveKey && focusedActiveKey !== selectedLuaScriptKey) {
      lastExternalSelectedRef.current = focusedActiveKey;
      setSelectedLuaScriptKey(focusedActiveKey);
    }
  }, [focusedActiveKey, selectedLuaScriptKey, setSelectedLuaScriptKey]);

  // Prune Monaco ITextModels for tabs that have been closed across all panes
  const allOpenKeys = useMemo(() => listAllOpenScriptKeys(workspace), [workspace]);
  const openKeySet = useMemo(() => new Set(allOpenKeys), [allOpenKeys]);

  useEffect(() => {
    const keep = new Set(allOpenKeys.map((k) => buildLuaModelId(mod.meta.id, k)));
    pruneUnusedLuaModels(keep);
  }, [allOpenKeys, mod.meta.id]);

  // Cleanup all Monaco models on full unmount of script workspace
  useEffect(() => {
    return () => {
      pruneUnusedLuaModels(new Set());
    };
  }, []);

  // Dragging splitter between left & right split panes
  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: PointerEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0.25, Math.min(0.75, (e.clientX - rect.left) / rect.width));
      setSplitRatio(ratio);
    };
    const onUp = () => setDraggingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingSplit]);

  // Filter keys by search query (filename, full path, or Lua source code)
  const filteredKeys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return luaKeys;
    return luaKeys.filter((k) => {
      if (
        k.toLowerCase().includes(q) ||
        `${k}.lua`.toLowerCase().includes(q) ||
        `lua:${k}`.toLowerCase().includes(q)
      ) {
        return true;
      }
      const body = mod.luaScripts?.[k] ?? '';
      return body.toLowerCase().includes(q);
    });
  }, [luaKeys, mod.luaScripts, searchQuery]);

  const explorerTree = useMemo(() => {
    if (explorerMode === 'scene') {
      return buildScriptSceneTree(filteredKeys, refMap, { coreScriptKeys: bootCoreKeySet });
    }
    return buildScriptFolderTree(filteredKeys, searchQuery.trim() ? [] : extraFolders);
  }, [explorerMode, filteredKeys, refMap, bootCoreKeySet, searchQuery, extraFolders]);

  const allFolderIds = useMemo(() => collectAllFolderIds(explorerTree), [explorerTree]);
  const isSearching = searchQuery.trim().length > 0;

  const isFolderOpen = (folderId: string): boolean => {
    if (isSearching) return true;
    if (folderId in expandedFolders) return expandedFolders[folderId];
    // Default folders in folder mode expanded; scene mode first 3 folders expanded
    if (explorerMode === 'folder') return true;
    return allFolderIds.indexOf(folderId) < 3;
  };

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: !isFolderOpen(folderId),
    }));
  };

  const expandAllFolders = () => {
    const next: Record<string, boolean> = {};
    for (const id of allFolderIds) next[id] = true;
    setRootExpanded(true);
    setScriptsRootExpanded(true);
    setExpandedFolders(next);
  };

  const collapseAllFolders = () => {
    const next: Record<string, boolean> = {};
    for (const id of allFolderIds) next[id] = false;
    setExpandedFolders(next);
  };

  const getFocusedEditorHandle = (): LuaCodeEditorHandle | null =>
    workspace.focusedPane === 'secondary' && workspace.secondaryTabs.length > 0
      ? secondaryEditorRef.current
      : primaryEditorRef.current;

  const handleOpenFile = (key: string, pane?: ScriptPaneId) => {
    setWorkspace((prev) => openScriptInWorkspace(prev, key, pane));
    setConfirmDeleteKey(null);
  };

  const handleSplitOpenFile = (key: string) => {
    setWorkspace((prev) => openScriptSplitRight(prev, key));
    setConfirmDeleteKey(null);
  };

  const handleCloseTab = (pane: ScriptPaneId, key: string) => {
    setWorkspace((prev) => closeScriptTab(prev, pane, key));
  };

  const jumpToDiagnostic = (diag: ModExtensionDiagnostic) => {
    if (!keySet.has(diag.scriptKey)) return;
    setWorkspace((prev) => openScriptInWorkspace(prev, diag.scriptKey));
    setSelectedLuaScriptKey(diag.scriptKey);
    window.setTimeout(() => {
      getFocusedEditorHandle()?.revealPosition(diag.line, diag.column);
    }, 60);
  };

  const toggleExplicitCoreScript = (key: string) => {
    const norm = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const isAutoCore = norm.startsWith('core/') && !norm.startsWith('core/lib/');
    if (isAutoCore) return; // core/ scripts always auto-boot
    mutateMod((d) => {
      const list = [...(d.coreScripts ?? [])];
      const idx = list.indexOf(key);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push(key);
      }
      d.coreScripts = list.length > 0 ? list : undefined;
    });
  };

  const openCreateFileForm = (folderPrefix = '') => {
    setCreatingFolder(false);
    if (folderPrefix === 'core') {
      let idx = 1;
      let cand = 'core/rules';
      while (keySet.has(cand)) {
        idx++;
        cand = `core/rules_${idx}`;
      }
      setNewKeyInput(cand);
    } else {
      setNewKeyInput(suggestNextScriptKey(keySet, folderPrefix));
    }
    setCreateError('');
    setCreatingFile(true);
    setRootExpanded(true);
    setScriptsRootExpanded(true);
  };

  const commitCreateFile = () => {
    const raw = newKeyInput
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.lua$/i, '');
    if (!raw) {
      setCreateError('请输入脚本路径/名称');
      return;
    }
    if (/[\\:*?"<>|\s]/.test(raw) || raw.split('/').some((seg) => !seg || seg === '.' || seg === '..')) {
      setCreateError('路径不能包含空格或非法字符（可用 / 创建子目录）');
      return;
    }
    if (keySet.has(raw)) {
      setCreateError(`脚本 "${raw}.lua" 已存在`);
      return;
    }
    const role = classifyLuaScriptRole(raw);
    const template =
      role === 'core'
        ? CORE_EXTENSION_TEMPLATE(raw)
        : role === 'lib'
          ? LIB_MODULE_TEMPLATE(raw)
          : DEFAULT_NEW_SCRIPT_TEMPLATE(raw);
    mutateMod((d) => {
      d.luaScripts = {
        ...(d.luaScripts ?? {}),
        [raw]: template,
      };
    });
    const parentDir = getScriptDirname(raw);
    if (parentDir) {
      setExpandedFolders((prev) => {
        const next = { ...prev };
        let acc = '';
        for (const seg of parentDir.split('/')) {
          acc = acc ? `${acc}/${seg}` : seg;
          next[`folder:${acc}`] = true;
        }
        return next;
      });
    }
    setWorkspace((prev) => openScriptInWorkspace(prev, raw));
    setSelectedLuaScriptKey(raw);
    setCreatingFile(false);
    setCreateError('');
    requestAnimationFrame(() => getFocusedEditorHandle()?.focus());
  };

  const openCreateFolderForm = () => {
    setCreatingFile(false);
    setNewFolderInput('');
    setFolderError('');
    setCreatingFolder(true);
    setExplorerMode('folder');
    setRootExpanded(true);
    setScriptsRootExpanded(true);
  };

  const commitCreateFolder = () => {
    const clean = normalizeScriptFolderPath(newFolderInput);
    if (!clean) {
      setFolderError('请输入目录名称（例如 quests 或 npc/village）');
      return;
    }
    if (/[\\:*?"<>|\s]/.test(clean)) {
      setFolderError('目录名不能包含空格或非法字符');
      return;
    }
    setExtraFolders((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    setExpandedFolders((prev) => {
      const next = { ...prev };
      let acc = '';
      for (const seg of clean.split('/')) {
        acc = acc ? `${acc}/${seg}` : seg;
        next[`folder:${acc}`] = true;
      }
      return next;
    });
    setCreatingFolder(false);
    setFolderError('');
  };

  const startRename = (key: string) => {
    setRenamingKey(key);
    setRenameInput(key);
    setRenameError('');
  };

  const commitRename = () => {
    if (!renamingKey) return;
    const nextKey = renameInput
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.lua$/i, '');
    if (!nextKey) {
      setRenameError('名称不能为空');
      return;
    }
    if (
      /[\\:*?"<>|\s]/.test(nextKey) ||
      nextKey.split('/').some((seg) => !seg || seg === '.' || seg === '..')
    ) {
      setRenameError('不能包含空格或非法路径字符');
      return;
    }
    if (nextKey === renamingKey) {
      setRenamingKey(null);
      return;
    }
    if (keySet.has(nextKey)) {
      setRenameError(`已存在同名脚本 "${nextKey}.lua"`);
      return;
    }
    const oldKey = renamingKey;
    const oldRef = `lua:${oldKey}`;
    const newRef = `lua:${nextKey}`;
    const oldPrefix = `lua:${oldKey}#`;
    const newPrefix = `lua:${nextKey}#`;
    const rewriteRef = (val: string | undefined): string | undefined => {
      if (!val) return val;
      if (val === oldRef) return newRef;
      if (val.startsWith(oldPrefix)) return newPrefix + val.slice(oldPrefix.length);
      return val;
    };

    mutateMod((d) => {
      const nextScripts: Record<string, string> = {};
      for (const [k, v] of Object.entries(d.luaScripts ?? {})) {
        nextScripts[k === oldKey ? nextKey : k] = v;
      }
      d.luaScripts = nextScripts;
      if (d.coreScripts && d.coreScripts.length > 0) {
        d.coreScripts = d.coreScripts.map((k) => (k === oldKey ? nextKey : k));
      }
      for (const sc of d.scenes) {
        for (const npc of sc.npcs) {
          npc.eventId = rewriteRef(npc.eventId);
          npc.useItemEventId = rewriteRef(npc.useItemEventId);
          npc.enterEventId = rewriteRef(npc.enterEventId);
        }
        for (const ch of sc.chests) {
          ch.eventId = rewriteRef(ch.eventId);
          ch.useItemEventId = rewriteRef(ch.useItemEventId);
        }
        for (const tr of sc.triggers) {
          tr.eventId = rewriteRef(tr.eventId) ?? tr.eventId;
        }
      }
    });
    disposeLuaModel(mod.meta.id, oldKey);
    setWorkspace((prev) => renameScriptInWorkspace(prev, oldKey, nextKey));
    setSelectedLuaScriptKey(nextKey);
    setRenamingKey(null);
    setRenameError('');
  };

  const handleDeleteScript = (key: string) => {
    mutateMod((d) => {
      if (d.luaScripts) {
        delete d.luaScripts[key];
      }
      if (d.coreScripts) {
        const nextCore = d.coreScripts.filter((k) => k !== key);
        d.coreScripts = nextCore.length > 0 ? nextCore : undefined;
      }
    });
    disposeLuaModel(mod.meta.id, key);
    setWorkspace((prev) => {
      let next = closeScriptTab(prev, 'primary', key);
      next = closeScriptTab(next, 'secondary', key);
      return next;
    });
    setConfirmDeleteKey(null);
  };

  const handleCopyBinding = async (key: string) => {
    if (!key) return;
    const text = `lua:${key}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard failures in headless/non-https contexts
    }
    setCopiedKey(text);
    window.setTimeout(() => setCopiedKey((cur) => (cur === text ? null : cur)), 1600);
  };

  const updateScriptCode = (scriptKey: string, nextCode: string) => {
    mutateMod(
      (d) => {
        d.luaScripts = { ...(d.luaScripts ?? {}), [scriptKey]: nextCode };
      },
      true,
      `lua:${scriptKey}`
    );
  };

  // Detect duplicate basenames across open tabs to show parent folder disambiguator (like VS Code!)
  const duplicateBasenames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const k of allOpenKeys) {
      const base = getScriptBasename(k);
      counts.set(base, (counts.get(base) ?? 0) + 1);
    }
    const dupes = new Set<string>();
    for (const [b, c] of counts) {
      if (c > 1) dupes.add(b);
    }
    return dupes;
  }, [allOpenKeys]);

  const isSplitOpen = workspace.secondaryTabs.length > 0;
  const focusedCode = focusedActiveKey ? (mod.luaScripts?.[focusedActiveKey] ?? '') : '';
  const focusedLineCount = useMemo(
    () => (focusedCode ? focusedCode.split('\n').length : 1),
    [focusedCode]
  );
  const focusedRefs = focusedActiveKey ? (refMap[focusedActiveKey] ?? []) : [];
  const focusedCursor = cursorByPane[workspace.focusedPane];
  const focusedRole = focusedActiveKey
    ? classifyLuaScriptRole(focusedActiveKey, mod.coreScripts)
    : 'event';
  const activeSnippets = focusedRole === 'core' || focusedRole === 'lib' ? CORE_LUA_SNIPPETS : LUA_SNIPPETS;
  const totalErrors = useMemo(
    () => (validationReport?.diagnostics ?? []).filter((d) => d.severity === 'error').length,
    [validationReport]
  );
  const totalWarnings = useMemo(
    () => (validationReport?.diagnostics ?? []).filter((d) => d.severity === 'warning').length,
    [validationReport]
  );
  const registeredHookCount = validationReport?.hooks.length ?? 0;
  const registeredApiCount = validationReport?.customApis.length ?? 0;

  // Recursive VS Code Explorer Tree Node renderer
  const renderTreeNodes = (nodes: ScriptTreeNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      const padLeft = 10 + depth * 14;
      if (node.type === 'folder') {
        const expanded = isFolderOpen(node.id);
        return (
          <div key={node.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => toggleFolder(node.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleFolder(node.id);
                }
              }}
              style={{ paddingLeft: `${padLeft}px` }}
              className="group flex h-[25px] cursor-pointer items-center justify-between pr-2 text-[12px] text-stone-300 select-none hover:bg-[#2a2d2e]"
            >
              <div className="flex min-w-0 items-center gap-1.5">
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                )}
                {expanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                )}
                <span className="truncate font-medium">{node.name}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {explorerMode === 'folder' && (
                  <button
                    type="button"
                    title={`在 ${node.path}/ 下新建脚本`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openCreateFileForm(node.path);
                    }}
                    className="hidden rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-amber-300 group-hover:inline-flex"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                )}
                <span className="text-[10px] text-stone-500 tabular-nums">{node.count}</span>
              </div>
            </div>
            {expanded && (
              <div className="relative">
                {node.children.length === 0 ? (
                  <div
                    style={{ paddingLeft: `${padLeft + 20}px` }}
                    className="py-1 text-[11px] italic text-stone-600"
                  >
                    （空目录）
                  </div>
                ) : (
                  renderTreeNodes(node.children, depth + 1)
                )}
              </div>
            )}
          </div>
        );
      }

      const isFocusedActive = node.scriptKey === focusedActiveKey;
      const isOpenTab = openKeySet.has(node.scriptKey);
      const refs = refMap[node.scriptKey] ?? [];
      const role = classifyLuaScriptRole(node.scriptKey, mod.coreScripts);
      const fileDiags = diagSummaryByKey.get(node.scriptKey);
      return (
        <div
          key={node.id}
          role="button"
          tabIndex={0}
          data-testid={`script-tree-file-${node.scriptKey}`}
          onClick={() => handleOpenFile(node.scriptKey)}
          onDoubleClick={() => handleSplitOpenFile(node.scriptKey)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenFile(node.scriptKey);
            }
          }}
          title={`${node.path}${role === 'core' ? ' [核心扩展·启动自动加载]' : role === 'lib' ? ' [公共模块·require]' : ''}（点击打开，双击分屏）`}
          style={{ paddingLeft: `${padLeft + 14}px` }}
          className={`group flex h-[25px] cursor-pointer items-center justify-between pr-2 text-[12px] select-none transition-colors ${
            isFocusedActive
              ? 'bg-[#04395e]/80 text-white'
              : 'text-stone-300 hover:bg-[#2a2d2e]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {role === 'core' ? (
              <Zap className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
            ) : role === 'lib' ? (
              <Package className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            ) : (
              <FileCode2
                className={`h-3.5 w-3.5 shrink-0 ${
                  isFocusedActive
                    ? 'text-amber-300'
                    : isOpenTab
                      ? 'text-sky-400'
                      : 'text-sky-400/65'
                }`}
              />
            )}
            <span
              className={`truncate font-mono text-[12px] ${
                fileDiags && fileDiags.errors > 0
                  ? 'text-rose-300'
                  : fileDiags && fileDiags.warnings > 0
                    ? 'text-amber-200'
                    : ''
              }`}
            >
              {node.name}
            </span>
            {isOpenTab && !isFocusedActive && (
              <span
                title="已在编辑器标签页中打开"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400/80"
              />
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {fileDiags && fileDiags.errors > 0 && (
              <span
                title={`${fileDiags.errors} 个错误`}
                className="rounded bg-rose-950/90 px-1 text-[10px] font-semibold text-rose-300 group-hover:hidden"
              >
                {fileDiags.errors}错
              </span>
            )}
            {(!fileDiags || fileDiags.errors === 0) && fileDiags && fileDiags.warnings > 0 && (
              <span
                title={`${fileDiags.warnings} 个警告`}
                className="rounded bg-amber-950/90 px-1 text-[10px] text-amber-300 group-hover:hidden"
              >
                {fileDiags.warnings}警
              </span>
            )}
            {role === 'core' && (!fileDiags || fileDiags.errors === 0) && (
              <span className="rounded bg-fuchsia-950/80 px-1 text-[10px] text-fuchsia-300 group-hover:hidden">
                核心
              </span>
            )}
            {refs.length > 0 && role === 'event' && (
              <span
                title={refs.map((r) => `${r.sceneName}: ${r.label}`).join('\n')}
                className="rounded bg-emerald-950/80 px-1 text-[10px] text-emerald-300/90 group-hover:hidden"
              >
                {refs.length}引
              </span>
            )}
            <button
              type="button"
              data-testid={`tree-split-${node.scriptKey}`}
              title="向右分屏同时编辑"
              onClick={(e) => {
                e.stopPropagation();
                handleSplitOpenFile(node.scriptKey);
              }}
              className="hidden rounded p-0.5 text-stone-300 hover:bg-stone-700 hover:text-sky-300 group-hover:inline-flex"
            >
              <Columns2 className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="重命名脚本"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenFile(node.scriptKey);
                startRename(node.scriptKey);
              }}
              className="hidden rounded p-0.5 text-stone-300 hover:bg-stone-700 hover:text-amber-300 group-hover:inline-flex"
            >
              <Pencil className="h-3 w-3" />
            </button>
          </div>
        </div>
      );
    });

  // Left Project Explorer Panel
  const explorerPanel = (
    <aside
      data-testid="script-project-explorer"
      className="flex h-full w-full flex-col bg-[#181818] text-stone-200"
    >
      {/* Explorer Header */}
      <div className="flex items-center justify-between border-b border-stone-800/90 bg-[#1f1f1f] px-3 py-1.5">
        <span className="text-[11px] font-bold tracking-wide text-stone-300">
          资源管理器
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            data-testid="explorer-new-core"
            onClick={() => openCreateFileForm('core')}
            title="新建核心扩展 / 自定义 Lua API 脚本 (scripts/core/)"
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-fuchsia-300 hover:bg-fuchsia-950/70 hover:text-fuchsia-200"
          >
            <Zap className="h-3 w-3" /> 核心扩展
          </button>
          <button
            type="button"
            data-testid="explorer-new-file"
            onClick={() => openCreateFileForm('')}
            title="新建 Lua 剧情脚本文件"
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-amber-300"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-testid="explorer-new-folder"
            onClick={openCreateFolderForm}
            title="新建脚本子目录"
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-amber-300"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={expandAllFolders}
            title="展开全部目录"
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={collapseAllFolders}
            title="折叠全部目录"
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Mode Switch + Search */}
      <div className="space-y-1.5 border-b border-stone-800/80 bg-[#1c1c1c] p-2">
        <div className="grid grid-cols-2 gap-1 rounded bg-stone-950/90 p-0.5 text-[11px]">
          <button
            type="button"
            data-testid="explorer-mode-folder"
            onClick={() => setExplorerMode('folder')}
            className={`rounded py-0.5 transition ${
              explorerMode === 'folder'
                ? 'bg-[#2a2d2e] font-semibold text-amber-200'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            目录树 ({luaKeys.length})
          </button>
          <button
            type="button"
            data-testid="explorer-mode-scene"
            onClick={() => setExplorerMode('scene')}
            className={`rounded py-0.5 transition ${
              explorerMode === 'scene'
                ? 'bg-[#2a2d2e] font-semibold text-sky-200'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            按场景分组
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
          <input
            data-native-undo="true"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="过滤文件名或代码内容..."
            className="w-full rounded border border-stone-800 bg-[#121212] py-1 pl-7 pr-6 text-xs text-stone-200 placeholder:text-stone-600 outline-none focus:border-sky-500/70"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Inline New File Form */}
      {creatingFile && (
        <div className="space-y-1.5 border-b border-stone-800 bg-[#252526] p-2">
          <div className="text-[11px] text-stone-300">
            新建脚本（支持子目录，如 <code className="text-amber-300">quests/main_01</code>）
          </div>
          <div className="flex items-center gap-1">
            <input
              autoFocus
              data-native-undo="true"
              data-testid="new-script-input"
              value={newKeyInput}
              onChange={(e) => {
                setNewKeyInput(e.target.value);
                setCreateError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitCreateFile();
                if (e.key === 'Escape') setCreatingFile(false);
              }}
              placeholder="例如 quests/intro 或 1001"
              className="min-w-0 flex-1 rounded border border-stone-700 bg-[#141414] px-2 py-1 font-mono text-xs text-stone-100 outline-none focus:border-amber-500"
            />
            <button
              type="button"
              data-testid="new-script-confirm"
              onClick={commitCreateFile}
              title="确认新建"
              className="rounded bg-amber-500 px-2 py-1 text-xs font-bold text-stone-950 hover:bg-amber-400"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCreatingFile(false)}
              title="取消"
              className="rounded bg-stone-800 px-2 py-1 text-xs text-stone-300 hover:bg-stone-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {createError && <div className="text-[11px] text-red-400">{createError}</div>}
        </div>
      )}

      {/* Inline New Folder Form */}
      {creatingFolder && (
        <div className="space-y-1.5 border-b border-stone-800 bg-[#252526] p-2">
          <div className="text-[11px] text-stone-300">新建脚本目录（位于 scripts/ 下）</div>
          <div className="flex items-center gap-1">
            <input
              autoFocus
              data-native-undo="true"
              data-testid="new-folder-input"
              value={newFolderInput}
              onChange={(e) => {
                setNewFolderInput(e.target.value);
                setFolderError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitCreateFolder();
                if (e.key === 'Escape') setCreatingFolder(false);
              }}
              placeholder="例如 quests 或 npc/main"
              className="min-w-0 flex-1 rounded border border-stone-700 bg-[#141414] px-2 py-1 font-mono text-xs text-stone-100 outline-none focus:border-amber-500"
            />
            <button
              type="button"
              data-testid="new-folder-confirm"
              onClick={commitCreateFolder}
              title="确认新建目录"
              className="rounded bg-amber-500 px-2 py-1 text-xs font-bold text-stone-950 hover:bg-amber-400"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolder(false)}
              title="取消"
              className="rounded bg-stone-800 px-2 py-1 text-xs text-stone-300 hover:bg-stone-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {folderError && <div className="text-[11px] text-red-400">{folderError}</div>}
        </div>
      )}

      {/* Scrollable Explorer Body: Pure Project Folder Tree */}
      <div className="flex-1 overflow-y-auto">
        {/* Project Workspace Root Folder Tree */}
        <div data-testid="script-project-tree" className="pb-6">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setRootExpanded((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setRootExpanded((v) => !v);
              }
            }}
            className="flex h-6 cursor-pointer items-center justify-between bg-[#1f1f1f] px-2 text-[11px] font-bold text-stone-300 select-none hover:bg-[#2a2d2e]"
          >
            <span className="flex min-w-0 items-center gap-1 truncate">
              {rootExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate uppercase">{mod.meta.name}</span>
            </span>
            <span className="shrink-0 text-[10px] font-normal text-stone-500">
              {filteredKeys.length} 个脚本
            </span>
          </div>

          {rootExpanded &&
            (explorerMode === 'folder' ? (
              <div>
                {/* scripts/ root folder */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setScriptsRootExpanded((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setScriptsRootExpanded((v) => !v);
                    }
                  }}
                  className="group flex h-[25px] cursor-pointer items-center justify-between pl-2.5 pr-2 text-[12px] text-stone-200 select-none hover:bg-[#2a2d2e]"
                >
                  <div className="flex items-center gap-1.5">
                    {scriptsRootExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-stone-500" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-stone-500" />
                    )}
                    {scriptsRootExpanded ? (
                      <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Folder className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span className="font-mono text-xs font-semibold">scripts</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="在 scripts/ 下新建脚本"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCreateFileForm('');
                      }}
                      className="hidden rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-amber-300 group-hover:inline-flex"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <span className="text-[10px] text-stone-500 tabular-nums">
                      {filteredKeys.length}
                    </span>
                  </div>
                </div>

                {scriptsRootExpanded &&
                  (explorerTree.length === 0 ? (
                    <div className="px-6 py-4 text-xs text-stone-500">
                      {luaKeys.length === 0 ? '暂无 Lua 脚本，点击右上角新建' : '未找到匹配的脚本'}
                    </div>
                  ) : (
                    renderTreeNodes(explorerTree, 1)
                  ))}
              </div>
            ) : explorerTree.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-stone-500">未找到匹配的脚本</div>
            ) : (
              renderTreeNodes(explorerTree, 0)
            ))}
        </div>
      </div>
    </aside>
  );

  // Reusable Editor Group (Tab Bar + Breadcrumb + Monaco VS Code Instance)
  const renderEditorPane = (
    paneId: ScriptPaneId,
    tabs: string[],
    activeKey: string | null,
    editorRef: React.RefObject<LuaCodeEditorHandle | null>
  ) => {
    const isFocused = workspace.focusedPane === paneId;
    const code = activeKey ? (mod.luaScripts?.[activeKey] ?? '') : '';

    return (
      <div
        data-testid={`script-editor-pane-${paneId}`}
        onMouseDown={() => {
          if (workspace.focusedPane !== paneId) {
            setWorkspace((prev) => ({ ...prev, focusedPane: paneId }));
          }
        }}
        className={`flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-[#1e1e1e] ${
          isSplitOpen && isFocused ? 'ring-1 ring-inset ring-sky-500/35' : ''
        }`}
      >
        {/* VS Code Multi-Tab Strip stacked directly on top of the code editor */}
        <div
          data-testid={`script-tabs-${paneId}`}
          className="flex min-h-8 shrink-0 items-start justify-between border-b border-stone-800 bg-[#252526]"
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-stretch">
            {tabs.map((k) => {
              const isTabActive = k === activeKey;
              const base = getScriptBasename(k);
              const dir = getScriptDirname(k);
                const tabRole = classifyLuaScriptRole(k, mod.coreScripts);
                const tabDiags = diagSummaryByKey.get(k);
                return (
                <div
                  key={`${paneId}-tab-${k}`}
                  role="tab"
                  aria-selected={isTabActive}
                  data-testid={`script-tab-${paneId}-${k}`}
                  onClick={() => handleOpenFile(k, paneId)}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      handleCloseTab(paneId, k);
                    }
                  }}
                  title={`scripts/${k}.lua（${tabRole === 'core' ? '核心扩展·启动自动加载' : `绑定: lua:${k}`} · 中键关闭）`}
                  className={`group flex h-8 shrink-0 cursor-pointer items-center gap-1.5 border-r border-b border-stone-800/80 px-2.5 text-xs select-none transition-colors ${
                    isTabActive
                      ? `border-t-2 border-b-[#1e1e1e] ${
                          isFocused ? 'border-t-amber-400' : 'border-t-stone-500'
                        } bg-[#1e1e1e] text-stone-100`
                      : 'border-t-2 border-t-transparent bg-[#2d2d2d]/65 text-stone-400 hover:bg-[#2a2d2e] hover:text-stone-200'
                  }`}
                >
                  {tabRole === 'core' ? (
                    <Zap className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
                  ) : tabRole === 'lib' ? (
                    <Package className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  ) : (
                    <FileCode2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isTabActive ? 'text-amber-300' : 'text-sky-400/75'
                      }`}
                    />
                  )}
                  <span
                    className={`max-w-[160px] truncate font-mono text-[12px] ${
                      tabDiags && tabDiags.errors > 0
                        ? 'text-rose-300'
                        : tabDiags && tabDiags.warnings > 0
                          ? 'text-amber-200'
                          : ''
                    }`}
                  >
                    {base}
                  </span>
                  {tabDiags && tabDiags.errors > 0 && (
                    <span className="rounded-full bg-rose-600/80 px-1 text-[9px] font-bold text-white">
                      {tabDiags.errors}
                    </span>
                  )}
                  {(duplicateBasenames.has(base) || dir) && dir && (
                    <span className="max-w-[90px] truncate text-[10px] text-stone-500">{dir}</span>
                  )}
                  <button
                    type="button"
                    data-testid={`script-tab-close-${paneId}-${k}`}
                    title={`关闭 ${base}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(paneId, k);
                    }}
                    className={`ml-0.5 rounded p-0.5 transition ${
                      isTabActive
                        ? 'text-stone-400 hover:bg-stone-700 hover:text-white'
                        : 'text-stone-500 opacity-0 hover:bg-stone-700 hover:text-white group-hover:opacity-100'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => openCreateFileForm(activeKey ? getScriptDirname(activeKey) : '')}
              title="新建 Lua 脚本"
              className="flex h-8 shrink-0 items-center px-2 text-stone-400 hover:bg-[#2a2d2e] hover:text-amber-300"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Right Tab-Bar Actions: Split Editor Right / Close Others / Close All */}
          <div className="flex h-8 shrink-0 items-center gap-0.5 border-l border-stone-800/80 px-1.5">
            {paneId === 'primary' && activeKey && (
              <button
                type="button"
                data-testid="split-editor-right-btn"
                onClick={() => handleSplitOpenFile(activeKey)}
                title="向右拆分编辑器（同时并排编辑多个 Lua 文件）"
                className={`rounded p-1.5 transition ${
                  isSplitOpen
                    ? 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30'
                    : 'text-stone-400 hover:bg-stone-800 hover:text-sky-200'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
              </button>
            )}
            {tabs.length > 1 && activeKey && (
              <button
                type="button"
                onClick={() => setWorkspace((prev) => closeOtherScriptTabs(prev, paneId, activeKey))}
                title="关闭本组其他标签页"
                className="rounded px-1.5 py-1 text-[10px] text-stone-400 hover:bg-stone-800 hover:text-stone-200"
              >
                关闭其他
              </button>
            )}
            {tabs.length > 0 && paneId === 'primary' && (
              <button
                type="button"
                onClick={() => setWorkspace((prev) => closeAllScriptTabs(prev, 'primary'))}
                title="关闭本组全部标签页"
                className="rounded p-1 text-stone-500 hover:bg-stone-800 hover:text-stone-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            {paneId === 'secondary' && (
              <button
                type="button"
                data-testid="close-split-pane-btn"
                onClick={() => setWorkspace((prev) => closeAllScriptTabs(prev, 'secondary'))}
                title="关闭右侧分屏"
                className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-rose-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Breadcrumb & Per-File Quick Actions */}
        {activeKey ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 bg-[#1e1e1e] px-3 py-1 text-[11px]">
              <div className="flex min-w-0 items-center gap-1.5">
                {renamingKey === activeKey ? (
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-stone-500">scripts/</span>
                    <input
                      autoFocus
                      data-native-undo="true"
                      value={renameInput}
                      onChange={(e) => {
                        setRenameInput(e.target.value);
                        setRenameError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') setRenamingKey(null);
                      }}
                      className="w-48 rounded border border-amber-500/60 bg-stone-950 px-2 py-0.5 font-mono text-xs text-stone-100 outline-none"
                    />
                    <span className="font-mono text-stone-500">.lua</span>
                    <button
                      type="button"
                      onClick={commitRename}
                      className="rounded bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-stone-950 hover:bg-amber-400"
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingKey(null)}
                      className="rounded bg-stone-800 px-2 py-0.5 text-[11px] text-stone-300 hover:bg-stone-700"
                    >
                      取消
                    </button>
                    {renameError && <span className="text-red-400">{renameError}</span>}
                  </div>
                ) : (
                  <>
                    <span className="truncate font-mono text-stone-400">
                      scripts
                      {activeKey.split('/').map((seg, i, arr) => (
                        <React.Fragment key={`${seg}-${i}`}>
                          <span className="mx-1 text-stone-600">›</span>
                          <span className={i === arr.length - 1 ? 'font-semibold text-stone-200' : ''}>
                            {i === arr.length - 1 ? `${seg}.lua` : seg}
                          </span>
                        </React.Fragment>
                      ))}
                    </span>
                    <button
                      type="button"
                      onClick={() => startRename(activeKey)}
                      title="重命名脚本（自动同步场景引用）"
                      className="rounded p-0.5 text-stone-500 hover:bg-stone-800 hover:text-amber-300"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyBinding(activeKey)}
                      title="复制绑定事件 ID，可粘贴到 NPC / 宝箱 / 触发器"
                      className="flex items-center gap-1 rounded border border-stone-800 bg-stone-900/90 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 hover:border-amber-500/50"
                    >
                      {copiedKey === `lua:${activeKey}` ? (
                        <>
                          <Check className="h-2.5 w-2.5 text-emerald-400" /> 已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-2.5 w-2.5 text-stone-400" /> lua:{activeKey}
                        </>
                      )}
                    </button>
                    {(() => {
                      const norm = activeKey.replace(/\\/g, '/').replace(/^\/+/, '');
                      const isAutoCore = norm.startsWith('core/') && !norm.startsWith('core/lib/');
                      const isCore = bootCoreKeySet.has(activeKey);
                      return (
                        <button
                          type="button"
                          data-testid="toggle-core-script-btn"
                          disabled={isAutoCore}
                          onClick={() => toggleExplicitCoreScript(activeKey)}
                          title={
                            isAutoCore
                              ? 'scripts/core/ 目录下的脚本在 MOD 启动时自动加载'
                              : isCore
                                ? '已加入 mod.coreScripts（点击取消启动自动加载）'
                                : '加入 mod.coreScripts，使本脚本作为核心扩展在 MOD 启动时自动加载'
                          }
                          className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition ${
                            isCore
                              ? 'border-fuchsia-500/60 bg-fuchsia-950/70 text-fuchsia-200'
                              : 'border-stone-800 bg-stone-900/90 text-stone-400 hover:border-fuchsia-500/50 hover:text-fuchsia-300'
                          } ${isAutoCore ? 'cursor-default' : ''}`}
                        >
                          <Zap className="h-2.5 w-2.5" />
                          {isAutoCore ? '核心扩展(自动启动)' : isCore ? '核心启动:开' : '设为核心启动'}
                        </button>
                      );
                    })()}
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {confirmDeleteKey === activeKey ? (
                  <div className="flex items-center gap-1 rounded border border-red-500/50 bg-red-950/60 px-2 py-0.5 text-[10px] text-red-200">
                    <span>删除 {getScriptBasename(activeKey)}？</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteScript(activeKey)}
                      className="rounded bg-red-600 px-1.5 py-0.5 font-bold text-white hover:bg-red-500"
                    >
                      确认
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(null)}
                      className="rounded bg-stone-800 px-1.5 py-0.5 text-stone-300"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteKey(activeKey)}
                    title="删除当前脚本"
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-stone-500 hover:bg-red-950/50 hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" /> 删除
                  </button>
                )}
              </div>
            </div>

            {/* Embedded VS Code Monaco Editor */}
            <LuaCodeEditor
              ref={editorRef}
              namespace={mod.meta.id}
              scriptKey={activeKey}
              value={code}
              diagnostics={diagSummaryByKey.get(activeKey)?.items}
              minimap={showMinimap}
              wordWrap={wordWrap}
              onFocus={() => {
                if (workspace.focusedPane !== paneId) {
                  setWorkspace((prev) => ({ ...prev, focusedPane: paneId }));
                }
              }}
              onChange={(nextCode) => updateScriptCode(activeKey, nextCode)}
              onCursorChange={(pos) =>
                setCursorByPane((prev) => ({
                  ...prev,
                  [paneId]: pos,
                }))
              }
              placeholder={'-- 在此编写 Lua 5.4 脚本 (Ctrl+Space 智能补全，Ctrl+F 查找替换，F1 命令面板)'}
            />
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-stone-800 bg-stone-900/80 text-amber-300">
              <FileCode2 className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-stone-200">
                {luaKeys.length === 0 ? '开始编写 Lua 剧情脚本' : '从左侧资源管理器选择要打开的脚本'}
              </h3>
              <p className="max-w-sm text-xs leading-relaxed text-stone-500">
                点击左侧任意 <code className="text-sky-300">.lua</code> 文件即可在多标签页中打开，双击或点击分屏按钮可同时并排编辑多个文件。
              </p>
            </div>
            <button
              type="button"
              onClick={() => openCreateFileForm('')}
              className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-stone-950 transition hover:bg-amber-400"
            >
              <Plus className="h-3.5 w-3.5" /> 新建 Lua 脚本
            </button>
          </div>
        )}
      </div>
    );
  };

  // Right Multi-Tab & Split Workspace Panel (File Tabs sit flush at the VERY TOP above code!)
  const editorWorkspacePanel = (
    <section className="flex h-full w-full min-w-0 flex-1 flex-col overflow-hidden bg-[#1e1e1e]">
      {/* Single or Side-by-Side Split Editor Panes (Tab Strips at Top!) */}
      <div ref={splitContainerRef} className="flex min-h-0 flex-1 overflow-hidden">
        <div
          style={
            isSplitOpen
              ? { flexGrow: splitRatio, flexShrink: 1, flexBasis: '0%' }
              : { flex: '1 1 0%' }
          }
          className="flex min-w-0 overflow-hidden"
        >
          {renderEditorPane('primary', workspace.primaryTabs, workspace.primaryActive, primaryEditorRef)}
        </div>

        {isSplitOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={(e) => {
                e.preventDefault();
                setDraggingSplit(true);
              }}
              title="拖动调整左右分屏宽度"
              className={`w-[4px] shrink-0 cursor-col-resize transition-colors ${
                draggingSplit ? 'bg-sky-400' : 'bg-stone-800 hover:bg-sky-500/70'
              }`}
            />
            <div
              style={{ flexGrow: 1 - splitRatio, flexShrink: 1, flexBasis: '0%' }}
              className="flex min-w-0 overflow-hidden"
            >
              {renderEditorPane(
                'secondary',
                workspace.secondaryTabs,
                workspace.secondaryActive,
                secondaryEditorRef
              )}
            </div>
          </>
        )}
      </div>

      {/* Collapsible VS Code Bottom Drawer: Problems | Registered Extensions | Sandbox Output */}
      {drawerOpen && (
        <div
          data-testid="lua-diagnostics-drawer"
          className="flex h-48 shrink-0 flex-col border-t border-stone-700/90 bg-[#181818] text-xs text-stone-200"
        >
          <div className="flex items-center justify-between border-b border-stone-800 bg-[#1f1f1f] px-3 py-1">
            <div className="flex items-center gap-3">
              <button
                type="button"
                data-testid="drawer-tab-problems"
                onClick={() => setDrawerTab('problems')}
                className={`flex items-center gap-1 border-b-2 pb-0.5 text-[11px] font-medium transition ${
                  drawerTab === 'problems'
                    ? 'border-amber-400 text-stone-100'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                <AlertCircle className="h-3 w-3 text-rose-400" />
                问题 ({validationReport?.diagnostics.length ?? 0})
              </button>
              <button
                type="button"
                data-testid="drawer-tab-extensions"
                onClick={() => setDrawerTab('extensions')}
                className={`flex items-center gap-1 border-b-2 pb-0.5 text-[11px] font-medium transition ${
                  drawerTab === 'extensions'
                    ? 'border-fuchsia-400 text-stone-100'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                <Blocks className="h-3 w-3 text-fuchsia-400" />
                已注册扩展 ({registeredHookCount} Hook · {registeredApiCount} API)
              </button>
              <button
                type="button"
                data-testid="drawer-tab-output"
                onClick={() => setDrawerTab('output')}
                className={`flex items-center gap-1 border-b-2 pb-0.5 text-[11px] font-medium transition ${
                  drawerTab === 'output'
                    ? 'border-sky-400 text-stone-100'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                <Terminal className="h-3 w-3 text-sky-400" />
                沙盒日志 ({validationReport?.logs.length ?? 0})
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void runValidation(false)}
                disabled={validating}
                className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-emerald-300 hover:border-emerald-500/60 disabled:opacity-50"
              >
                <Play className="h-2.5 w-2.5" /> {validating ? '校验中…' : '重新校验'}
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                title="收起面板"
                className="rounded p-0.5 text-stone-400 hover:bg-stone-800 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11px]">
            {drawerTab === 'problems' &&
              (!validationReport || validationReport.diagnostics.length === 0 ? (
                <div className="flex h-full items-center justify-center gap-1.5 font-sans text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  所有 Lua 5.4 脚本语法、Hook 名称、沙盒安全与核心扩展试运行均已通过校验！
                </div>
              ) : (
                <div className="space-y-0.5">
                  {validationReport.diagnostics.map((d, idx) => (
                    <button
                      key={`${d.scriptKey}_${d.line}_${d.code}_${idx}`}
                      type="button"
                      onClick={() => jumpToDiagnostic(d)}
                      className="flex w-full items-start gap-2 rounded px-2 py-1 text-left hover:bg-[#2a2d2e]"
                    >
                      {d.severity === 'error' ? (
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      )}
                      <span className="min-w-0 flex-1 font-sans text-stone-200">{d.message}</span>
                      <span className="shrink-0 text-[10px] text-stone-500">[{d.code}]</span>
                      <span className="shrink-0 text-sky-300">
                        scripts/{d.scriptKey}.lua:{d.line}:{d.column}
                      </span>
                    </button>
                  ))}
                </div>
              ))}

            {drawerTab === 'extensions' && (
              <div className="grid grid-cols-1 gap-3 font-sans md:grid-cols-3">
                <div>
                  <div className="mb-1 text-[11px] font-bold text-fuchsia-300">
                    已注册核心 Hooks ({validationReport?.hooks.length ?? 0})
                  </div>
                  {(validationReport?.hooks ?? []).length === 0 ? (
                    <div className="text-stone-500">暂无核心 Hook（在 scripts/core/ 中调用 jyx3.hook）</div>
                  ) : (
                    <div className="space-y-1">
                      {validationReport?.hooks.map((h) => (
                        <div
                          key={`${h.hookName}_${h.id}`}
                          className="flex items-center justify-between rounded bg-stone-900/90 px-2 py-1"
                        >
                          <span className="font-mono text-amber-200">{h.hookName}</span>
                          <span className="text-[10px] text-stone-500">
                            p={h.priority} {h.scriptKey ? `· ${h.scriptKey}.lua` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-bold text-sky-300">
                    自定义全局 Lua APIs ({validationReport?.customApis.length ?? 0})
                  </div>
                  {(validationReport?.customApis ?? []).length === 0 ? (
                    <div className="text-stone-500">暂无自定义 API（调用 jyx3.api.register）</div>
                  ) : (
                    <div className="space-y-1">
                      {validationReport?.customApis.map((api) => (
                        <div
                          key={api.name}
                          className="flex items-center justify-between gap-2 rounded bg-stone-900/90 px-2 py-1"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-mono text-emerald-300">
                              {api.signature || `${api.name}()`}
                            </div>
                            {api.detail && (
                              <div className="truncate text-[10px] text-stone-400">{api.detail}</div>
                            )}
                          </div>
                          {focusedActiveKey && (
                            <button
                              type="button"
                              title="插入调用到当前光标位置"
                              onClick={() =>
                                getFocusedEditorHandle()?.insertSnippet(`${api.name}()\n`)
                              }
                              className="shrink-0 rounded border border-stone-700 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500"
                            >
                              插入
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-bold text-amber-300">
                    启动加载脚本 ({validationReport?.bootScriptKeys.length ?? 0}) & 控制台指令 ({validationReport?.consoleCommands.length ?? 0})
                  </div>
                  <div className="space-y-1">
                    {(validationReport?.bootScriptKeys ?? []).map((k, idx) => (
                      <div key={k} className="rounded bg-stone-900/90 px-2 py-0.5 font-mono text-fuchsia-200">
                        {idx + 1}. scripts/{k}.lua
                      </div>
                    ))}
                    {(validationReport?.consoleCommands ?? []).map((cmd) => (
                      <div key={cmd.name} className="rounded bg-stone-900/90 px-2 py-0.5 text-amber-200">
                        <code>/{cmd.name}</code>{' '}
                        <span className="text-[10px] text-stone-400">{cmd.description || cmd.usage}</span>
                      </div>
                    ))}
                    {(validationReport?.bootScriptKeys.length ?? 0) === 0 &&
                      (validationReport?.consoleCommands.length ?? 0) === 0 && (
                        <div className="text-stone-500">点击左侧「⚡核心扩展」快速创建</div>
                      )}
                  </div>
                </div>
              </div>
            )}

            {drawerTab === 'output' &&
              (!validationReport || validationReport.logs.length === 0 ? (
                <div className="flex h-full items-center justify-center font-sans text-stone-500">
                  沙盒试运行无日志输出（可在核心脚本中调用 jyx3.log(...) 调试）
                </div>
              ) : (
                <div className="space-y-0.5">
                  {validationReport.logs.map((entry, idx) => (
                    <div
                      key={`${entry.timestamp}_${idx}`}
                      className={
                        entry.level === 'error'
                          ? 'text-rose-300'
                          : entry.level === 'warn'
                            ? 'text-amber-300'
                            : 'text-stone-300'
                      }
                    >
                      [{entry.level.toUpperCase()}] {entry.scriptKey ? `[${entry.scriptKey}] ` : ''}
                      {entry.message}
                    </div>
                  ))}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Slim Snippet & VS Code Quick Tools Bar (sits cleanly below code, keeping file tabs at the very top) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-stone-800 bg-[#202020] px-3 py-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="flex items-center gap-1 text-[11px] text-stone-500">
            {focusedRole === 'core' || focusedRole === 'lib' ? (
              <>
                <Zap className="h-3 w-3 text-fuchsia-400" /> 核心扩展模板:
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3 text-amber-400/80" /> 插入模板:
              </>
            )}
          </span>
          {activeSnippets.map((snip) => (
            <button
              key={snip.id}
              type="button"
              disabled={!focusedActiveKey}
              onClick={() => getFocusedEditorHandle()?.insertSnippet(snip.code)}
              className={`rounded border border-stone-800 bg-stone-950/80 px-2 py-0.5 text-[11px] text-stone-300 transition disabled:opacity-40 ${
                focusedRole === 'core' || focusedRole === 'lib'
                  ? 'hover:border-fuchsia-500/60 hover:bg-fuchsia-500/10 hover:text-fuchsia-200'
                  : 'hover:border-amber-500/50 hover:bg-amber-500/10 hover:text-amber-200'
              }`}
            >
              + {snip.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="validate-lua-workspace-btn"
            onClick={() => void runValidation(true)}
            disabled={validating}
            title="使用 Lua 5.4 编译全部脚本并在沙盒中试运行核心扩展，校验 Hook 与自定义 API"
            className="flex items-center gap-1 rounded border border-emerald-600/60 bg-emerald-950/60 px-2 py-0.5 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-900/70 disabled:opacity-50"
          >
            <Play className="h-3 w-3" /> {validating ? '校验中…' : '校验 & 试运行'}
          </button>
          <button
            type="button"
            disabled={!focusedActiveKey}
            onClick={() => getFocusedEditorHandle()?.openSearch()}
            title="VS Code 查找与替换 (Ctrl+F / Ctrl+H)"
            className="flex items-center gap-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] text-stone-300 transition hover:border-sky-500 hover:text-sky-200 disabled:opacity-40"
          >
            <Search className="h-3 w-3" /> 查找/替换
          </button>
          <button
            type="button"
            disabled={!focusedActiveKey}
            onClick={() => getFocusedEditorHandle()?.openCommandPalette()}
            title="打开 VS Code 命令面板 (F1)"
            className="flex items-center gap-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] text-stone-300 transition hover:border-sky-500 hover:text-sky-200 disabled:opacity-40"
          >
            <Command className="h-3 w-3" /> 命令面板 (F1)
          </button>
          <button
            type="button"
            onClick={() => setShowMinimap((v) => !v)}
            title="切换右侧代码缩略图 (Minimap)"
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition ${
              showMinimap
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
            }`}
          >
            <MapIcon className="h-3 w-3" /> 缩略图
          </button>
          <button
            type="button"
            onClick={() => setWordWrap((v) => !v)}
            title="切换自动换行"
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition ${
              wordWrap
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
            }`}
          >
            <WrapText className="h-3 w-3" /> 换行
          </button>
        </div>
      </div>

      {/* Bottom VS Code Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-[#181818] px-3 py-1 text-[11px] text-stone-400">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="status-problems-toggle"
            onClick={() => setDrawerOpen((v) => !v)}
            title="展开/收起问题与扩展面板"
            className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium transition ${
              totalErrors > 0
                ? 'bg-rose-950/80 text-rose-300 hover:bg-rose-900/80'
                : totalWarnings > 0
                  ? 'bg-amber-950/80 text-amber-300 hover:bg-amber-900/80'
                  : 'bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
            }`}
          >
            {totalErrors > 0 ? (
              <AlertCircle className="h-3 w-3" />
            ) : totalWarnings > 0 ? (
              <AlertTriangle className="h-3 w-3" />
            ) : (
              <CheckCircle2 className="h-3 w-3" />
            )}
            <span>
              {validating
                ? '校验中…'
                : totalErrors > 0 || totalWarnings > 0
                  ? `${totalErrors} 错 · ${totalWarnings} 警`
                  : '校验通过'}
            </span>
            {(registeredHookCount > 0 || registeredApiCount > 0) && (
              <span className="text-[10px] text-fuchsia-300">
                · {registeredHookCount}H / {registeredApiCount}API
              </span>
            )}
          </button>

          <span className="flex items-center gap-1 text-stone-500">
            <Link2 className="h-3 w-3" /> 引用:
          </span>
          {!focusedActiveKey ? (
            <span className="text-stone-600">未选择脚本</span>
          ) : focusedRefs.length === 0 ? (
            <span className="text-stone-500">暂未绑定场景 NPC / 宝箱 / 触发器</span>
          ) : (
            focusedRefs.slice(0, 4).map((r, i) => (
              <span
                key={`${r.sceneId}-${r.label}-${i}`}
                className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300"
              >
                {r.sceneName} · {r.label}
              </span>
            ))
          )}
          {focusedRefs.length > 4 && (
            <span className="text-[10px] text-stone-500">等共 {focusedRefs.length} 处</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] text-stone-400 tabular-nums">
          <span className="font-sans text-[10px] text-amber-300/90">
            已打开 {allOpenKeys.length} 个文件{isSplitOpen ? ' · 双栏分屏' : ''}
          </span>
          <span className="hidden items-center gap-2 font-sans text-[10px] text-stone-500 xl:inline-flex">
            <span>F1 命令面板</span>
            <span>·</span>
            <span>Ctrl+F 查找</span>
            <span>·</span>
            <span>Ctrl+Space 补全</span>
          </span>
          <span className="font-semibold text-sky-300">VS Code (Monaco) · Lua 5.4</span>
          {focusedActiveKey && (
            <>
              <span>
                行 {focusedCursor.line}, 列 {focusedCursor.col}
              </span>
              <span>{focusedLineCount} 行</span>
              <span>{focusedCode.length} 字符</span>
            </>
          )}
        </div>
      </div>
    </section>
  );

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#181818]" data-script-editor-root="true">
      <DockWorkspace
        workspaceId="events"
        defaultLayout={SCRIPT_DEFAULT_DOCK_LAYOUT}
        panels={[
          {
            id: 'list',
            title: '项目工程资源管理器',
            icon: <FolderOpen className="h-3.5 w-3.5 text-amber-400" />,
            content: explorerPanel,
          },
          {
            id: 'code',
            title:
              allOpenKeys.length > 1
                ? `Lua 编辑器 (${allOpenKeys.length} 个已打开)`
                : focusedActiveKey
                  ? `scripts/${focusedActiveKey}.lua`
                  : 'VS Code Lua 编辑器',
            icon: <FileCode2 className="h-3.5 w-3.5 text-sky-400" />,
            content: editorWorkspacePanel,
          },
        ]}
      />
    </div>
  );
};
