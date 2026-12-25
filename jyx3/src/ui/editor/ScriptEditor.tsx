import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  FileCode2,
  FilePlus2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  WrapText,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  buildScriptFolderTree,
  buildScriptSceneTree,
  closeAllScriptTabs,
  closeOtherScriptTabs,
  closeScriptTab,
  collectAllFolderIds,
  createInitialScriptWorkspace,
  deleteScriptFolderInMod,
  getActiveScriptKey,
  getScriptBasename,
  getScriptDirname,
  listScriptFolders,
  normalizeScriptFolderPath,
  openScriptInWorkspace,
  openScriptSplitRight,
  renameScriptFolderInMod,
  renameScriptInMod,
  renameScriptInWorkspace,
  sortScriptKeys,
  syncWorkspaceWithAvailableKeys,
  validateScriptKey,
  type ScriptPaneId,
  type ScriptSceneRef,
  type ScriptTreeNode,
  type ScriptWorkspaceState,
} from '../../core/editor/scriptWorkspace';
import {
  canOpenLocalProjectDirectory,
  openLocalProjectDirectory,
} from '../../platform/localWorkspace';
import {
  parseEventTriggerRef,
  resolveModEntryScriptKey,
  validateModTsWorkspace,
  type TsWorkspaceValidationReport,
} from '../../core/runtime';
import { subscribeEditorCommands } from '../../store/editorCommandBus';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { TsCodeEditor, type TsCodeEditorHandle } from './TsCodeEditor';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const TS_SNIPPETS: Array<{ label: string; code: string }> = [
  {
    label: '+ 覆写 Hook',
    code: `\nsdk.hook('rpg.getMovePoints', (ctx, next) => {\n  const base = next(ctx);\n  return base + 2;\n}, { id: 'custom_move_bonus', priority: 10 });\n`,
  },
  {
    label: '+ 注册 API',
    code: `\nsdk.api.register('MyCustomApi', (arg?: string) => {\n  sdk.state.toast(\`调用成功：\${arg ?? 'ok'}\`, 'success');\n  return true;\n}, {\n  signature: 'MyCustomApi(arg?) -> boolean',\n  detail: '自定义 TypeScript API',\n});\n`,
  },
  {
    label: '+ 自定义伤害',
    code: `\nsdk.hook('battle.calcSkillDamage', (ctx, next) => {\n  const res = next(ctx);\n  if (ctx.caster.team === 'player') {\n    res.damage = Math.max(1, Math.round(res.damage * 1.5));\n    res.popupText = \`会心 -\${res.damage}\`;\n    res.popupTone = 'hurt';\n  }\n  return res;\n}, { id: 'custom_crit', priority: 10 });\n`,
  },
  {
    label: '+ 回合 Buff/再动',
    code: `\nsdk.hook('battle.onTurnEnd', (ctx, next) => {\n  const res = next(ctx);\n  if (ctx.unit && sdk.battle.getBuff(ctx.unit.unitId, 'extra_act') > 0) {\n    sdk.battle.removeBuff(ctx.unit.unitId, 'extra_act');\n    res.extraTurnUnitId = ctx.unit.unitId;\n  }\n  return res;\n}, { id: 'custom_extra_turn' });\n`,
  },
  {
    label: '+ 新建 UI 面板',
    code: `\nimport { defineCustomPanel } from 'jyx3';\n\nexport const registerMyPanel = defineCustomPanel('my_custom_panel', (_ctx, sdk) => ({\n  id: 'my_custom_panel',\n  title: '江湖秘境阁',\n  subtitle: '由 TypeScript 声明式构建的自定义武侠界面',\n  size: 'lg',\n  tabs: [\n    {\n      id: 'overview',\n      title: '总览',\n      widgets: [\n        { kind: 'banner', title: '自定义 UI 面板样例', subtitle: '支持多标签、统计卡、秘宝卡片与自定义 API 按钮。', tone: 'gold' },\n        { kind: 'stats', columns: 2, items: [{ label: '当前银两', value: String(sdk.state.getSilver()), color: '#FFDB00' }] },\n      ],\n    },\n  ],\n}));\n`,
  },
  {
    label: '+ 控制台指令',
    code: `\nsdk.console.register('hello', (args) => {\n  return \`你好，参数：\${args.join(' ')}\`;\n}, { usage: 'hello [text]', description: '示例自定义控制台指令' });\n`,
  },
  {
    label: '+ 读取自定义表',
    code: `\n// 读取在「数据配置」中定义的自定义数据表\nconst rows = sdk.data.table('rogue_relics').all();\nconst first = sdk.data.table('rogue_relics').get('jianxin');\nsdk.log(\`自定义表行数：\${rows.length}，首项：\${String(first?.name ?? '')}\`);\n`,
  },
  {
    label: '+ 剧情对话',
    code: `\nawait ctx.talk(0, '少侠，前路险恶，可要小心！');\nif (await ctx.showYesOrNoSelectPanel('是否接受挑战？')) {\n  await ctx.tryBattle(0);\n}\n`,
  },
];

const NEW_SCRIPT_TEMPLATES: Record<
  'blank' | 'rule' | 'ui' | 'api' | 'event' | 'shared',
  { folder: string; baseName: string; label: string; template: (stem: string) => string }
> = {
  blank: {
    folder: '',
    baseName: 'newScript',
    label: '空白脚本',
    template: (stem) => `// scripts/${stem}.ts\nexport {};\n`,
  },
  rule: {
    folder: 'rules',
    baseName: 'customRule',
    label: '核心规则 (rules/)',
    template: (stem) => `import { defineRules, type Jyx3Sdk } from 'jyx3';

export const register${stem.replace(/[^a-zA-Z0-9]/g, '') || 'Custom'} = defineRules((sdk: Jyx3Sdk) => {
  sdk.hook('rpg.getMovePoints', (ctx, next) => {
    return next(ctx) + 1;
  }, { id: '${stem}_move', priority: 10 });
});
`,
  },
  ui: {
    folder: 'ui',
    baseName: 'customPanel',
    label: '自定义 UI 面板 (ui/)',
    template: (stem) => t('import { defineCustomPanel } from \'jyx3\';\n\nexport const register{val} = defineCustomPanel(\'{stem}\', (_ctx, sdk) => ({\n  id: \'{stem2}\',\n  title: \'自定义武侠面板\',\n  subtitle: \'由 scripts/ui/{stem3}.ts 动态渲染\',\n  size: \'lg\',\n  tabs: [\n    {\n      id: \'main\',\n      title: \'概览\',\n      widgets: [\n        {\n          kind: \'banner\',\n          title: \'欢迎来到自定义面板\',\n          subtitle: \'可在编辑器中实时修改并热重载预览。\',\n          tone: \'gold\',\n        },\n        {\n          kind: \'stats\',\n          columns: 2,\n          items: [\n            { label: \'队伍人数\', value: String(sdk.state.getParty().length), color: \'#38BDF8\' },\n            { label: \'银两\', value: String(sdk.state.getSilver()), color: \'#FFDB00\' },\n          ],\n        },\n      ],\n    },\n  ],\n}));\n', { val: stem.replace(/[^a-zA-Z0-9]/g, '') || 'Panel', stem, stem2: stem, stem3: stem }),
  },
  api: {
    folder: 'apis',
    baseName: 'customApi',
    label: '自定义 API (apis/)',
    template: (stem) => t('import { defineRules, type Jyx3Sdk } from \'jyx3\';\n\nexport const register{val} = defineRules((sdk: Jyx3Sdk) => {\n  sdk.api.register(\'{stem}\', () => {\n    sdk.state.toast(\'自定义 TS API 已触发！\', \'success\');\n    return true;\n  }, {\n    signature: \'{stem2}() -> boolean\',\n    detail: \'自定义 MOD API\',\n  });\n});\n', { val: stem.replace(/[^a-zA-Z0-9]/g, '') || 'Api', stem, stem2: stem }),
  },
  event: {
    folder: 'events',
    baseName: 'new_event',
    label: '剧情事件 (events/)',
    template: () => t('import type { StoryContext } from \'jyx3\';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n  await ctx.talk(0, \'这是一段新的 TypeScript 剧情事件。\');\n}\n'),
  },
  shared: {
    folder: 'shared',
    baseName: 'helper',
    label: '共享模块 (shared/)',
    template: () => `export function formatTitle(name: string): string {
  return \`【\${name}】\`;
}
`,
  },
};

export const ScriptEditor: React.FC = () => {
  useLocale();
  const {
    mod,
    activeProject,
    selectedLuaScriptKey,
    setSelectedLuaScriptKey,
    mutateMod,
  } = useEditorStore();
  const { modExtensionRuntime, pushToast } = useGameStore();

  const scripts = useMemo(() => mod.scripts ?? {}, [mod.scripts]);
  const scriptKeys = useMemo(() => sortScriptKeys(Object.keys(scripts)), [scripts]);
  const entryKey = useMemo(() => resolveModEntryScriptKey(mod), [mod]);
  const canOpenDiskFolder = canOpenLocalProjectDirectory(activeProject);

  const [viewMode, setViewMode] = useState<'tree' | 'scene'>('tree');
  const [searchQuery, setSearchQuery] = useState('');
  const [extraFolders, setExtraFolders] = useState<string[]>([]);
  const [workspace, setWorkspace] = useState<ScriptWorkspaceState>(() =>
    createInitialScriptWorkspace(selectedLuaScriptKey || scriptKeys[0] || null)
  );
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set(['folder:', 'folder:rules', 'folder:ui', 'folder:apis', 'folder:shared', 'folder:events', 'scene:__core__', 'scene:__lib__']));
  const [wordWrap, setWordWrap] = useState(false);
  const [minimap, setMinimap] = useState(true);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'problems' | 'extensions' | 'logs'>('problems');
  const [validationReport, setValidationReport] = useState<TsWorkspaceValidationReport | null>(null);
  const [validating, setValidating] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [dragScriptKey, setDragScriptKey] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [explorerContextMenu, setExplorerContextMenu] = useState<
    | { x: number; y: number; kind: 'file'; scriptKey: string }
    | { x: number; y: number; kind: 'folder'; folderPath: string; count: number }
    | null
  >(null);
  const [fileModal, setFileModal] = useState<
    | null
    | { mode: 'newFile'; initialFolder: string; template: keyof typeof NEW_SCRIPT_TEMPLATES }
    | { mode: 'newFolder'; parentFolder: string }
    | { mode: 'renameFile'; scriptKey: string }
    | { mode: 'moveFile'; scriptKey: string }
    | { mode: 'renameFolder'; folderPath: string }
    | { mode: 'deleteFile'; scriptKey: string; refsCount: number }
    | { mode: 'deleteFolder'; folderPath: string; fileCount: number }
  >(null);
  const [modalInput, setModalInput] = useState('');
  const [modalTemplate, setModalTemplate] = useState<keyof typeof NEW_SCRIPT_TEMPLATES>('blank');
  const [modalError, setModalError] = useState<string | null>(null);
  const [tabContextMenu, setTabContextMenu] = useState<{
    x: number;
    y: number;
    pane: ScriptPaneId;
    tabKey: string;
  } | null>(null);

  const primaryEditorRef = useRef<TsCodeEditorHandle | null>(null);
  const secondaryEditorRef = useRef<TsCodeEditorHandle | null>(null);
  const workspaceRef = useRef<ScriptWorkspaceState>(workspace);
  workspaceRef.current = workspace;
  const lastModIdRef = useRef<string>(mod.meta.id);
  const lastSyncedSelectedKeyRef = useRef<string>(selectedLuaScriptKey);

  // Keep workspace synced when switching MODs or deleting/adding scripts.
  // Only fall back to auto-opening a script when switching MODs (never undo user's Close All).
  useEffect(() => {
    const modChanged = lastModIdRef.current !== mod.meta.id;
    lastModIdRef.current = mod.meta.id;
    const fallback = modChanged ? selectedLuaScriptKey || scriptKeys[0] || null : null;
    setWorkspace((prev) => syncWorkspaceWithAvailableKeys(prev, scriptKeys, fallback));
  }, [mod.meta.id, scriptKeys, selectedLuaScriptKey]);

  // Sync external store selection (e.g. Scene Inspector jumping to a newly bound script) -> open tab
  useEffect(() => {
    if (selectedLuaScriptKey === lastSyncedSelectedKeyRef.current) return;
    lastSyncedSelectedKeyRef.current = selectedLuaScriptKey;
    if (selectedLuaScriptKey && typeof scripts[selectedLuaScriptKey] === 'string') {
      setWorkspace((prev) => {
        if (prev.primaryActive === selectedLuaScriptKey || prev.secondaryActive === selectedLuaScriptKey) {
          return prev;
        }
        return openScriptInWorkspace(prev, selectedLuaScriptKey, 'primary');
      });
    }
  }, [selectedLuaScriptKey, scripts]);

  useEffect(() => {
    if (!tabContextMenu && !explorerContextMenu) return;
    const close = () => {
      setTabContextMenu(null);
      setExplorerContextMenu(null);
    };
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
    };
  }, [tabContextMenu, explorerContextMenu]);

  useEscapeKey(() => {
    setTabContextMenu(null);
    setExplorerContextMenu(null);
    setFileModal(null);
  }, Boolean(tabContextMenu || explorerContextMenu || fileModal));

  // Build scene reference index for "按场景分组"
  const refsByKey = useMemo(() => {
    const map: Record<string, ScriptSceneRef[]> = {};
    const addRef = (rawRef: string | undefined, sceneId: string, sceneName: string, label: string) => {
      if (!rawRef) return;
      const parsed = parseEventTriggerRef(rawRef, scripts);
      if (parsed.kind !== 'script' || !parsed.scriptKey) return;
      const list = map[parsed.scriptKey] ?? [];
      list.push({ sceneId, sceneName, label });
      map[parsed.scriptKey] = list;
    };
    for (const sc of mod.scenes) {
      for (const npc of sc.npcs) {
        addRef(npc.eventId, sc.id, sc.name, `NPC「${npc.displayName || npc.characterId}」`);
        addRef(npc.useItemEventId, sc.id, sc.name, t('NPC 物品「{characterId}」', { characterId: npc.displayName || npc.characterId }));
        addRef(npc.enterEventId, sc.id, sc.name, t('NPC 进入「{characterId}」', { characterId: npc.displayName || npc.characterId }));
      }
      for (const ch of sc.chests) {
        addRef(ch.eventId, sc.id, sc.name, t('宝箱「{name}」', { name: ch.name }));
      }
      for (const tr of sc.triggers) {
        addRef(tr.eventId, sc.id, sc.name, t('触发器「{name}」', { name: tr.name }));
      }
    }
    return map;
  }, [mod.scenes, scripts]);

  const filteredKeys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return scriptKeys;
    return scriptKeys.filter(
      (k) => k.toLowerCase().includes(q) || (scripts[k] ?? '').toLowerCase().includes(q)
    );
  }, [scriptKeys, scripts, searchQuery]);

  const allFolders = useMemo(
    () => listScriptFolders(scriptKeys, extraFolders),
    [scriptKeys, extraFolders]
  );

  const treeNodes = useMemo<ScriptTreeNode[]>(() => {
    if (viewMode === 'scene') {
      return buildScriptSceneTree(filteredKeys, refsByKey, { entryScriptKey: entryKey });
    }
    return buildScriptFolderTree(filteredKeys, searchQuery.trim() ? [] : extraFolders);
  }, [viewMode, filteredKeys, refsByKey, entryKey, extraFolders, searchQuery]);

  // Auto-expand matched folders when searching
  useEffect(() => {
    if (searchQuery.trim()) {
      setExpandedFolders(new Set(collectAllFolderIds(treeNodes)));
    }
  }, [searchQuery, treeNodes]);

  // Debounced live TS validation + sandbox dry-run
  const runValidation = useCallback(async () => {
    setValidating(true);
    try {
      const report = await validateModTsWorkspace(mod, { dryRunEntry: true });
      setValidationReport(report);
    } finally {
      setValidating(false);
    }
  }, [mod]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runValidation();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [runValidation]);

  const activeKey =
    workspace.focusedPane === 'secondary' && workspace.secondaryActive
      ? workspace.secondaryActive
      : workspace.primaryActive;

  const updateScriptCode = useCallback(
    (key: string, nextCode: string) => {
      mutateMod((draft) => {
        draft.scripts = { ...(draft.scripts ?? {}), [key]: nextCode };
      });
    },
    [mutateMod]
  );

  const handleHotReload = useCallback(() => {
    void runValidation();
    if (modExtensionRuntime && !modExtensionRuntime.isDisposed()) {
      modExtensionRuntime.reloadScripts(scripts, entryKey);
      pushToast(t('已重新编译并热重载 MOD TypeScript 脚本'), 'success');
    } else {
      pushToast(t('脚本已校验'), 'info');
    }
  }, [runValidation, modExtensionRuntime, scripts, entryKey, pushToast]);

  const handleCloseTab = useCallback(
    (pane: ScriptPaneId, tabKey: string) => {
      const next = closeScriptTab(workspaceRef.current, pane, tabKey);
      const nextKey = getActiveScriptKey(next) ?? '';
      lastSyncedSelectedKeyRef.current = nextKey;
      setWorkspace(next);
      setSelectedLuaScriptKey(nextKey);
    },
    [setSelectedLuaScriptKey]
  );

  const handleCloseOtherTabs = useCallback(
    (pane: ScriptPaneId, keepKey: string) => {
      const next = closeOtherScriptTabs(workspaceRef.current, pane, keepKey);
      const nextKey = getActiveScriptKey(next) ?? '';
      lastSyncedSelectedKeyRef.current = nextKey;
      setWorkspace(next);
      setSelectedLuaScriptKey(nextKey);
    },
    [setSelectedLuaScriptKey]
  );

  const handleCloseAllTabs = useCallback(
    (pane?: ScriptPaneId) => {
      const next = closeAllScriptTabs(workspaceRef.current, pane);
      const nextKey = getActiveScriptKey(next) ?? '';
      lastSyncedSelectedKeyRef.current = nextKey;
      setWorkspace(next);
      setSelectedLuaScriptKey(nextKey);
    },
    [setSelectedLuaScriptKey]
  );

  const handleHotReloadRef = useRef(handleHotReload);
  handleHotReloadRef.current = handleHotReload;

  useEffect(() => {
    return subscribeEditorCommands((cmd) => {
      if (cmd.type === 'script.closeAllTabs') {
        handleCloseAllTabs();
      } else if (cmd.type === 'script.hotReload') {
        handleHotReloadRef.current();
      }
    });
  }, [handleCloseAllTabs]);

  const handleCreateScript = (
    kind: keyof typeof NEW_SCRIPT_TEMPLATES,
    explicitKey?: string
  ) => {
    setNewMenuOpen(false);
    const tpl = NEW_SCRIPT_TEMPLATES[kind];
    let newKey = explicitKey;
    if (!newKey) {
      let stem = tpl.baseName;
      let idx = 1;
      const prefix = tpl.folder ? `${tpl.folder}/` : '';
      while (scripts[`${prefix}${stem}`] !== undefined) {
        stem = `${tpl.baseName}${idx++}`;
      }
      newKey = `${prefix}${stem}`;
    }
    const stem = newKey.split('/').pop() || 'script';
    const code = tpl.template(stem);
    mutateMod((draft) => {
      draft.scripts = { ...(draft.scripts ?? {}), [newKey!]: code };
      if (!draft.scripts['index'] && kind !== 'event' && kind !== 'blank') {
        draft.entryScript = 'index';
        draft.scripts['index'] = t('import { defineMod } from \'jyx3\';\n\nexport default defineMod((sdk) => {\n  sdk.log(\'MOD 入口已启动\');\n});\n');
      }
    });
    const dir = getScriptDirname(newKey);
    if (dir) {
      const parts = dir.split('/');
      const toExpand: string[] = [];
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        toExpand.push(`folder:${acc}`);
      }
      setExpandedFolders((prev) => new Set([...prev, ...toExpand]));
    }
    setWorkspace((prev) => openScriptInWorkspace(prev, newKey!, 'primary'));
    lastSyncedSelectedKeyRef.current = newKey;
    setSelectedLuaScriptKey(newKey);
  };

  const performDeleteScript = (key: string) => {
    mutateMod((draft) => {
      if (!draft.scripts) return;
      const copy = { ...draft.scripts };
      delete copy[key];
      draft.scripts = copy;
      if (draft.entryScript === key) {
        draft.entryScript = undefined;
      }
    });
    pushToast(t('已删除脚本 scripts/{key}.ts（可 Ctrl+Z 撤销）', { key }), 'info');
  };

  const handleDeleteScript = (key: string) => {
    const refsCount = refsByKey[key]?.length ?? 0;
    setModalError(null);
    setFileModal({ mode: 'deleteFile', scriptKey: key, refsCount });
  };

  const performRenameOrMoveScript = (oldKey: string, nextKeyRaw: string): boolean => {
    const check = validateScriptKey(nextKeyRaw, scriptKeys, oldKey);
    if (!check.ok) {
      setModalError(check.error);
      return false;
    }
    const newKey = check.key;
    if (newKey === oldKey) return true;
    let updatedRefs = 0;
    mutateMod((draft) => {
      const res = renameScriptInMod(draft, oldKey, newKey);
      if (res.ok) updatedRefs = res.updatedRefs;
    });
    setWorkspace((prev) => renameScriptInWorkspace(prev, oldKey, newKey));
    if (selectedLuaScriptKey === oldKey) {
      lastSyncedSelectedKeyRef.current = newKey;
      setSelectedLuaScriptKey(newKey);
    }
    const dir = getScriptDirname(newKey);
    if (dir) {
      setExpandedFolders((prev) => new Set([...prev, `folder:${dir}`]));
    }
    pushToast(
      updatedRefs > 0
        ? t('已移动/重命名为 scripts/{key}.ts，并同步更新 {count} 处引用', { key: newKey, count: updatedRefs })
        : t('已移动/重命名为 scripts/{key}.ts', { key: newKey }),
      'success'
    );
    return true;
  };

  const handleOpenInFolder = async (subPath: string) => {
    const res = await openLocalProjectDirectory(activeProject, subPath);
    if (!res.ok) {
      pushToast(res.error || t('无法打开所在文件夹'), 'warn');
    }
  };

  const openNewFileDialog = (initialFolder = '', template: keyof typeof NEW_SCRIPT_TEMPLATES = 'blank') => {
    setNewMenuOpen(false);
    setExplorerContextMenu(null);
    setModalError(null);
    setModalTemplate(template);
    const tpl = NEW_SCRIPT_TEMPLATES[template];
    const folder = initialFolder || tpl.folder;
    let stem = tpl.baseName;
    let idx = 1;
    const prefix = folder ? `${folder}/` : '';
    while (scripts[`${prefix}${stem}`] !== undefined) {
      stem = `${tpl.baseName}${idx++}`;
    }
    setModalInput(`${prefix}${stem}`);
    setFileModal({ mode: 'newFile', initialFolder: folder, template });
  };

  const openNewFolderDialog = (parentFolder = '') => {
    setNewMenuOpen(false);
    setExplorerContextMenu(null);
    setModalError(null);
    setModalInput(parentFolder ? `${parentFolder}/new_folder` : 'new_folder');
    setFileModal({ mode: 'newFolder', parentFolder });
  };

  const openRenameFileDialog = (scriptKey: string) => {
    setExplorerContextMenu(null);
    setModalError(null);
    setModalInput(scriptKey);
    setFileModal({ mode: 'renameFile', scriptKey });
  };

  const openMoveFileDialog = (scriptKey: string) => {
    setExplorerContextMenu(null);
    setModalError(null);
    setModalInput(getScriptDirname(scriptKey));
    setFileModal({ mode: 'moveFile', scriptKey });
  };

  const openRenameFolderDialog = (folderPath: string) => {
    setExplorerContextMenu(null);
    setModalError(null);
    setModalInput(folderPath);
    setFileModal({ mode: 'renameFolder', folderPath });
  };

  const handleSubmitFileModal = () => {
    if (!fileModal) return;
    setModalError(null);

    if (fileModal.mode === 'newFile') {
      const check = validateScriptKey(modalInput, scriptKeys);
      if (!check.ok) {
        setModalError(check.error);
        return;
      }
      handleCreateScript(modalTemplate, check.key);
      setFileModal(null);
      return;
    }

    if (fileModal.mode === 'newFolder') {
      const norm = normalizeScriptFolderPath(modalInput);
      if (!norm) {
        setModalError(t('文件夹名称不能为空'));
        return;
      }
      if (/[<>:"|?*\u0000-\u001f]/.test(norm)) {
        setModalError(t('文件夹路径包含非法字符'));
        return;
      }
      setExtraFolders((prev) => (prev.includes(norm) ? prev : [...prev, norm]));
      setExpandedFolders((prev) => new Set([...prev, `folder:${norm}`]));
      setFileModal(null);
      pushToast(t('已新建文件夹 scripts/{folder}', { folder: norm }), 'success');
      return;
    }

    if (fileModal.mode === 'renameFile') {
      if (performRenameOrMoveScript(fileModal.scriptKey, modalInput)) {
        setFileModal(null);
      }
      return;
    }

    if (fileModal.mode === 'moveFile') {
      const targetFolder = normalizeScriptFolderPath(modalInput);
      const base = getScriptBasename(fileModal.scriptKey).replace(/\.ts$/i, '');
      const nextKey = targetFolder ? `${targetFolder}/${base}` : base;
      if (performRenameOrMoveScript(fileModal.scriptKey, nextKey)) {
        setFileModal(null);
      }
      return;
    }

    if (fileModal.mode === 'renameFolder') {
      const nextFolder = normalizeScriptFolderPath(modalInput);
      if (!nextFolder) {
        setModalError(t('目标文件夹路径不能为空'));
        return;
      }
      let errMsg: string | null = null;
      let renamedPairs: Array<{ from: string; to: string }> = [];
      let updatedRefs = 0;
      mutateMod((draft) => {
        const res = renameScriptFolderInMod(draft, fileModal.folderPath, nextFolder);
        if (!res.ok) {
          errMsg = res.error;
          return;
        }
        renamedPairs = res.renamedMap;
        updatedRefs = res.updatedRefs;
      });
      if (errMsg) {
        setModalError(errMsg);
        return;
      }
      setExtraFolders((prev) =>
        prev.map((f) =>
          f === fileModal.folderPath
            ? nextFolder
            : f.startsWith(`${fileModal.folderPath}/`)
              ? `${nextFolder}/${f.slice(fileModal.folderPath.length + 1)}`
              : f
        )
      );
      setWorkspace((prev) => {
        let cur = prev;
        for (const pair of renamedPairs) {
          cur = renameScriptInWorkspace(cur, pair.from, pair.to);
        }
        return cur;
      });
      setExpandedFolders((prev) => new Set([...prev, `folder:${nextFolder}`]));
      setFileModal(null);
      pushToast(
        t('已重命名/移动文件夹为 scripts/{folder}（{count} 个脚本，更新 {refs} 处引用）', {
          folder: nextFolder,
          count: renamedPairs.length,
          refs: updatedRefs,
        }),
        'success'
      );
      return;
    }

    if (fileModal.mode === 'deleteFile') {
      performDeleteScript(fileModal.scriptKey);
      setFileModal(null);
      return;
    }

    if (fileModal.mode === 'deleteFolder') {
      let deletedCount = 0;
      mutateMod((draft) => {
        const res = deleteScriptFolderInMod(draft, fileModal.folderPath);
        deletedCount = res.deletedKeys.length;
      });
      setExtraFolders((prev) =>
        prev.filter((f) => f !== fileModal.folderPath && !f.startsWith(`${fileModal.folderPath}/`))
      );
      setFileModal(null);
      pushToast(
        t('已删除文件夹 scripts/{folder}（含 {count} 个脚本，可 Ctrl+Z 撤销）', {
          folder: fileModal.folderPath,
          count: deletedCount,
        }),
        'info'
      );
    }
  };

  const handleInsertIntoFocused = (snippet: string) => {
    const ed =
      workspace.focusedPane === 'secondary' && secondaryEditorRef.current
        ? secondaryEditorRef.current
        : primaryEditorRef.current;
    ed?.insertSnippet(snippet);
  };

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTree = (nodes: ScriptTreeNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (node.type === 'folder') {
        const isOpen = expandedFolders.has(node.id);
        const isRealFolder = viewMode === 'tree' && !node.path.startsWith('scene:');
        const isDropTarget = isRealFolder && dragOverFolder === node.path;
        return (
          <div key={node.id}>
            <div
              onClick={() => toggleFolder(node.id)}
              onContextMenu={(e) => {
                if (!isRealFolder) return;
                e.preventDefault();
                setExplorerContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  kind: 'folder',
                  folderPath: node.path,
                  count: node.count,
                });
              }}
              onDragOver={(e) => {
                if (!isRealFolder || !dragScriptKey) return;
                e.preventDefault();
                setDragOverFolder(node.path);
              }}
              onDragLeave={() => {
                if (dragOverFolder === node.path) setDragOverFolder(null);
              }}
              onDrop={(e) => {
                if (!isRealFolder || !dragScriptKey) return;
                e.preventDefault();
                setDragOverFolder(null);
                const base = getScriptBasename(dragScriptKey).replace(/\.ts$/i, '');
                const nextKey = node.path ? `${node.path}/${base}` : base;
                performRenameOrMoveScript(dragScriptKey, nextKey);
                setDragScriptKey(null);
              }}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className={`group flex w-full cursor-pointer items-center gap-1.5 py-1 pr-2 text-left text-xs transition ${
                isDropTarget
                  ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60'
                  : 'text-stone-300 hover:bg-stone-800/70'
              }`}
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-500" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-500" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500/70" />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">{node.name}</span>
              {isRealFolder && (
                <span
                  className="hidden items-center gap-0.5 group-hover:flex"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => openNewFileDialog(node.path, 'blank')}
                    title={t('在此新建脚本')}
                    className="rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-amber-200"
                  >
                    <FilePlus2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openRenameFolderDialog(node.path)}
                    title={t('重命名文件夹')}
                    className="rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-amber-200"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  {canOpenDiskFolder && (
                    <button
                      type="button"
                      onClick={() => void handleOpenInFolder(`scripts/${node.path}`)}
                      title={t('打开文件夹位置')}
                      className="rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-sky-200"
                    >
                      <FolderOpen className="h-3 w-3" />
                    </button>
                  )}
                </span>
              )}
              <span className="text-[10px] text-stone-500">{node.count}</span>
            </div>
            {isOpen && <div>{renderTree(node.children, depth + 1)}</div>}
          </div>
        );
      }

      const isActive = node.scriptKey === activeKey;
      const isEntry = node.scriptKey === entryKey;
      const isCoreModule =
        isEntry ||
        node.scriptKey.startsWith('rules/') ||
        node.scriptKey.startsWith('ui/') ||
        node.scriptKey.startsWith('apis/');
      const refsCount = refsByKey[node.scriptKey]?.length ?? 0;
      const fileErrCount =
        validationReport?.diagnostics.filter(
          (d) => d.scriptKey === node.scriptKey && d.severity === 'error'
        ).length ?? 0;

      return (
        <div
          key={node.id}
          role="button"
          tabIndex={0}
          draggable={viewMode === 'tree'}
          onDragStart={() => setDragScriptKey(node.scriptKey)}
          onDragEnd={() => {
            setDragScriptKey(null);
            setDragOverFolder(null);
          }}
          onClick={() => {
            setWorkspace((prev) => openScriptInWorkspace(prev, node.scriptKey, prev.focusedPane));
            setSelectedLuaScriptKey(node.scriptKey);
          }}
          onKeyDown={(e) => {
            if (e.key === 'F2') {
              e.preventDefault();
              openRenameFileDialog(node.scriptKey);
            } else if (e.key === 'Delete') {
              e.preventDefault();
              handleDeleteScript(node.scriptKey);
            } else if (e.key === 'Enter') {
              setWorkspace((prev) => openScriptInWorkspace(prev, node.scriptKey, prev.focusedPane));
              setSelectedLuaScriptKey(node.scriptKey);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setExplorerContextMenu({
              x: e.clientX,
              y: e.clientY,
              kind: 'file',
              scriptKey: node.scriptKey,
            });
          }}
          style={{ paddingLeft: `${18 + depth * 12}px` }}
          className={`group flex w-full cursor-pointer items-center gap-1.5 py-1 pr-2 text-left text-xs transition ${
            isActive
              ? 'bg-amber-500/20 text-[#FFDB00]'
              : 'text-stone-300 hover:bg-stone-800/60 hover:text-stone-100'
          }`}
        >
          {isCoreModule ? (
            <Zap className="h-3.5 w-3.5 shrink-0 text-fuchsia-400" />
          ) : (
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          )}
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
          <span
            className="hidden items-center gap-0.5 group-hover:flex"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => openRenameFileDialog(node.scriptKey)}
              title={t('重命名 (F2)')}
              className="rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-amber-200"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => openMoveFileDialog(node.scriptKey)}
              title={t('移动到文件夹')}
              className="rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-sky-200"
            >
              <FolderInput className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => handleDeleteScript(node.scriptKey)}
              title={t('删除文件')}
              className="rounded p-0.5 text-stone-400 hover:bg-rose-950/70 hover:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </span>
          {isEntry && (
            <span className="rounded bg-fuchsia-500/25 px-1 text-[10px] text-fuchsia-200 group-hover:hidden">
              {t('入口')}
            </span>
          )}
          {!isEntry && isCoreModule && (
            <span className="rounded bg-violet-500/20 px-1 text-[10px] text-violet-200 group-hover:hidden">
              {t('核心')}
            </span>
          )}
          {fileErrCount > 0 && (
            <span className="rounded bg-rose-600/30 px-1 text-[10px] text-rose-200">
              {fileErrCount}{t('错')}
            </span>
          )}
          {!isCoreModule && refsCount > 0 && fileErrCount === 0 && (
            <span className="rounded bg-emerald-600/20 px-1 text-[10px] text-emerald-300 group-hover:hidden">
              {refsCount}{t('引')}
            </span>
          )}
        </div>
      );
    });

  const errorCount =
    validationReport?.diagnostics.filter((d) => d.severity === 'error').length ?? 0;
  const warnCount =
    validationReport?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0;
  const hookCount = validationReport?.hooks.length ?? 0;
  const apiCount = validationReport?.customApis.length ?? 0;

  const renderPane = (pane: 'primary' | 'secondary') => {
    const tabs = pane === 'primary' ? workspace.primaryTabs : workspace.secondaryTabs;
    const paneActiveKey = pane === 'primary' ? workspace.primaryActive : workspace.secondaryActive;
    const code = paneActiveKey ? scripts[paneActiveKey] ?? '' : '';
    const isFocused = workspace.focusedPane === pane;

    return (
      <div
        className={`flex min-w-0 flex-1 flex-col ${
          pane === 'secondary' ? 'border-l border-stone-800' : ''
        }`}
        onMouseDown={() => {
          if (workspace.focusedPane !== pane) {
            setWorkspace((prev) => ({ ...prev, focusedPane: pane }));
          }
        }}
      >
        {/* Tabs bar */}
        <div className="flex h-9 shrink-0 items-center border-b border-stone-800 bg-stone-950 px-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
            {tabs.map((tabKey) => {
              const selected = tabKey === paneActiveKey;
              return (
                <div
                  key={tabKey}
                  className={`group flex shrink-0 items-center gap-1.5 rounded-t border-t-2 px-2.5 py-1 text-xs cursor-pointer ${
                    selected
                      ? isFocused
                        ? 'border-amber-400 bg-[#141210] text-amber-200'
                        : 'border-stone-600 bg-[#141210] text-stone-200'
                      : 'border-transparent text-stone-400 hover:bg-stone-900 hover:text-stone-200'
                  }`}
                  onClick={() => {
                    setWorkspace((prev) => openScriptInWorkspace(prev, tabKey, pane));
                    lastSyncedSelectedKeyRef.current = tabKey;
                    setSelectedLuaScriptKey(tabKey);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setTabContextMenu({ x: e.clientX, y: e.clientY, pane, tabKey });
                  }}
                >
                  <Code2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span className="max-w-[160px] truncate">{getScriptBasename(tabKey)}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(pane, tabKey);
                    }}
                    title={t('关闭此文件')}
                    className="rounded p-0.5 text-stone-500 hover:bg-stone-800 hover:text-stone-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {tabs.length > 0 && (
            <div className="ml-1 flex shrink-0 items-center gap-1 border-l border-stone-800/90 pl-1.5">
              {pane === 'primary' && paneActiveKey && workspace.secondaryTabs.length === 0 && (
                <button
                  type="button"
                  onClick={() => setWorkspace((prev) => openScriptSplitRight(prev, paneActiveKey))}
                  title={t('向右分屏对照编辑')}
                  className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                data-testid={pane === 'primary' ? 'script-close-all-btn' : 'script-close-secondary-all-btn'}
                onClick={() =>
                  handleCloseAllTabs(
                    workspace.secondaryTabs.length > 0 ? pane : undefined
                  )
                }
                title={
                  workspace.secondaryTabs.length > 0
                    ? t('关闭当前分栏全部已打开文件')
                    : t('全部关闭 ({tabsCount} 个已打开文件)', { tabsCount: tabs.length })
                }
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-stone-400 transition hover:bg-stone-800 hover:text-rose-300"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>{t('全部关闭')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Breadcrumb bar */}
        {paneActiveKey && (
          <div className="flex h-7 shrink-0 items-center justify-between border-b border-stone-800/80 bg-[#181512] px-3 text-[11px] text-stone-400">
            <div className="flex items-center gap-2 overflow-hidden">
              <span className="truncate font-mono text-stone-300">
                scripts/{paneActiveKey}.ts
              </span>
              {paneActiveKey === entryKey && (
                <span className="rounded border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] text-fuchsia-200">
                  {t('⚡ MOD 入口 (自动启动)')}
                </span>
              )}
              {paneActiveKey.startsWith('events/') && (
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                  {paneActiveKey}#run
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="script-breadcrumb-rename-btn"
                onClick={() => openRenameFileDialog(paneActiveKey)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-stone-400 hover:bg-stone-800 hover:text-amber-200"
                title={t('重命名此脚本 (F2)')}
              >
                <Pencil className="h-3 w-3" />
                {t('重命名')}
              </button>
              <button
                type="button"
                data-testid="script-breadcrumb-move-btn"
                onClick={() => openMoveFileDialog(paneActiveKey)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-stone-400 hover:bg-stone-800 hover:text-sky-200"
                title={t('移动到其他文件夹')}
              >
                <FolderInput className="h-3 w-3" />
                {t('移动')}
              </button>
              {canOpenDiskFolder && (
                <button
                  type="button"
                  data-testid="script-breadcrumb-open-folder-btn"
                  onClick={() => void handleOpenInFolder(`scripts/${paneActiveKey}.ts`)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-stone-400 hover:bg-stone-800 hover:text-emerald-200"
                  title={t('在系统文件管理器中打开所在位置')}
                >
                  <FolderOpen className="h-3 w-3" />
                  {t('打开位置')}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDeleteScript(paneActiveKey)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-stone-500 hover:bg-rose-950/60 hover:text-rose-300"
                title={t('删除此脚本')}
              >
                <Trash2 className="h-3 w-3" />
                {t('删除')}
              </button>
            </div>
          </div>
        )}

        {/* Monaco TypeScript Editor */}
        <div className="min-h-0 flex-1">
          {paneActiveKey ? (
            <TsCodeEditor
              ref={pane === 'primary' ? primaryEditorRef : secondaryEditorRef}
              scriptKey={paneActiveKey}
              value={code}
              allScripts={scripts}
              onChange={(next) => updateScriptCode(paneActiveKey, next)}
              onSave={handleHotReload}
              onCursorChange={(line, col) => setCursorPos({ line, col })}
              diagnostics={validationReport?.diagnostics}
              wordWrap={wordWrap}
              minimap={minimap}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-stone-500">
              <Code2 className="h-8 w-8 text-stone-700" />
              <span>{t('从左侧资源管理器选择或新建 TypeScript 脚本开始编辑')}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-stone-950 text-stone-200">
      {/* Left Explorer */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-stone-800 bg-stone-950/95">
        <div className="flex items-center justify-between border-b border-stone-800 px-2.5 py-2">
          <span className="truncate text-xs font-semibold tracking-wide text-stone-200">{t('TS 脚本资源管理器')}</span>
          <div className="relative flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="script-new-file-btn"
              onClick={() => openNewFileDialog('', 'blank')}
              title={t('新建脚本文件')}
              className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-amber-200"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-testid="script-new-folder-btn"
              onClick={() => openNewFolderDialog('')}
              title={t('新建文件夹')}
              className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-amber-200"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            {canOpenDiskFolder && (
              <button
                type="button"
                data-testid="script-open-scripts-folder-btn"
                onClick={() => void handleOpenInFolder('scripts')}
                title={t('打开 scripts 文件夹')}
                className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-sky-200"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setNewMenuOpen((v) => !v)}
              title={t('从模板快速新建模块')}
              className="inline-flex items-center gap-0.5 rounded-md border border-fuchsia-500/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-medium text-fuchsia-200 hover:bg-fuchsia-500/25"
            >
              <Plus className="h-3 w-3" />
              {t('新建')}
            </button>
            {newMenuOpen && (
              <div className="absolute right-0 top-7 z-30 w-48 rounded-lg border border-stone-700 bg-stone-900 p-1 shadow-xl">
                <button
                  type="button"
                  onClick={() => openNewFileDialog('', 'blank')}
                  className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-amber-200 hover:bg-stone-800"
                >
                  <FilePlus2 className="h-3 w-3" />
                  {t('自定义名称新建脚本…')}
                </button>
                <button
                  type="button"
                  onClick={() => openNewFolderDialog('')}
                  className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-stone-200 hover:bg-stone-800"
                >
                  <FolderPlus className="h-3 w-3 text-amber-400" />
                  {t('新建文件夹…')}
                </button>
                <div className="my-1 border-t border-stone-800" />
                {(['rule', 'ui', 'api', 'event', 'shared'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleCreateScript(k)}
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-stone-200 hover:bg-stone-800"
                  >
                    <Sparkles className="h-3 w-3 text-amber-400" />
                    {t(NEW_SCRIPT_TEMPLATES[k].label)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* View switcher */}
        <div className="grid grid-cols-2 gap-1 border-b border-stone-800 p-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setViewMode('tree')}
            className={`rounded py-1 font-medium ${
              viewMode === 'tree'
                ? 'bg-stone-800 text-amber-300'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            {t('目录树 (')}{scriptKeys.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('scene')}
            className={`rounded py-1 font-medium ${
              viewMode === 'scene'
                ? 'bg-stone-800 text-amber-300'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            {t('按场景分组')}
          </button>
        </div>

        {/* Search */}
        <div className="border-b border-stone-800 p-2">
          <div className="flex items-center gap-1.5 rounded-md border border-stone-800 bg-stone-900 px-2 py-1">
            <Search className="h-3.5 w-3.5 text-stone-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('过滤文件名或代码内容...')}
              className="w-full bg-transparent text-xs text-stone-200 placeholder:text-stone-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Tree list (drop onto empty area to move script to root) */}
        <div
          className={`min-h-0 flex-1 overflow-y-auto py-1 ${
            dragOverFolder === '' ? 'ring-1 ring-inset ring-amber-400/50' : ''
          }`}
          onDragOver={(e) => {
            if (viewMode === 'tree' && dragScriptKey) {
              e.preventDefault();
              setDragOverFolder('');
            }
          }}
          onDragLeave={() => {
            if (dragOverFolder === '') setDragOverFolder(null);
          }}
          onDrop={(e) => {
            if (viewMode !== 'tree' || !dragScriptKey) return;
            e.preventDefault();
            setDragOverFolder(null);
            const base = getScriptBasename(dragScriptKey).replace(/\.ts$/i, '');
            performRenameOrMoveScript(dragScriptKey, base);
            setDragScriptKey(null);
          }}
        >
          {treeNodes.length > 0 ? (
            renderTree(treeNodes)
          ) : (
            <div className="px-3 py-6 text-center text-xs text-stone-500">{t('无匹配脚本')}</div>
          )}
        </div>
      </aside>

      {/* Main Editor + Bottom Diagnostics/Extensions Drawer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1">
          {renderPane('primary')}
          {workspace.secondaryTabs.length > 0 && renderPane('secondary')}
        </div>

        {/* Bottom Drawer */}
        {drawerOpen && (
          <div className="flex h-44 shrink-0 flex-col border-t border-stone-800 bg-[#141210]">
            <div className="flex items-center justify-between border-b border-stone-800 px-3 py-1 text-xs">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDrawerTab('problems')}
                  className={`inline-flex items-center gap-1 border-b-2 pb-0.5 ${
                    drawerTab === 'problems'
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <AlertCircle className="h-3.5 w-3.5" />
                  {t('问题 (')}{errorCount + warnCount})
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('extensions')}
                  className={`inline-flex items-center gap-1 border-b-2 pb-0.5 ${
                    drawerTab === 'extensions'
                      ? 'border-fuchsia-400 text-fuchsia-300'
                      : 'border-transparent text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  {t('已注册扩展 (')}{hookCount} Hook · {apiCount} API)
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('logs')}
                  className={`inline-flex items-center gap-1 border-b-2 pb-0.5 ${
                    drawerTab === 'logs'
                      ? 'border-sky-400 text-sky-300'
                      : 'border-transparent text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <Terminal className="h-3.5 w-3.5" />
                  {t('沙盒日志 (')}{validationReport?.logs.length ?? 0})
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleHotReload}
                  className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[11px] text-stone-300 hover:border-amber-500/60 hover:text-amber-200"
                >
                  <Play className="h-3 w-3" />
                  {t('重新校验 & 热重载')}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded p-0.5 text-stone-500 hover:text-stone-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2.5 text-xs">
              {drawerTab === 'problems' && (
                <div className="space-y-1">
                  {validationReport && validationReport.diagnostics.length > 0 ? (
                    validationReport.diagnostics.map((d, idx) => (
                      <button
                        key={`${d.scriptKey}-${d.line}-${idx}`}
                        type="button"
                        onClick={() => {
                          setWorkspace((prev) => openScriptInWorkspace(prev, d.scriptKey, 'primary'));
                          setSelectedLuaScriptKey(d.scriptKey);
                          window.setTimeout(() => primaryEditorRef.current?.revealLine(d.line, d.column), 60);
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-stone-800/70"
                      >
                        <span
                          className={
                            d.severity === 'error'
                              ? 'font-semibold text-rose-400'
                              : 'font-semibold text-amber-400'
                          }
                        >
                          [{d.code}]
                        </span>
                        <span className="font-mono text-stone-400">
                          scripts/{d.scriptKey}.ts:{d.line}
                        </span>
                        <span className="truncate text-stone-200">{d.message}</span>
                      </button>
                    ))
                  ) : (
                    <div className="flex items-center gap-2 text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      {t('全部 TypeScript 脚本静态语法、模块导入、Hook 名称与试运行均通过（0 错误）')}
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'extensions' && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <div className="mb-1.5 font-semibold text-amber-300">
                      {t('已注册核心 Hooks (')}{hookCount})
                    </div>
                    <div className="space-y-1">
                      {(validationReport?.hooks ?? []).map((h) => (
                        <div
                          key={`${h.hookName}-${h.id}`}
                          className="flex items-center justify-between rounded bg-stone-900/80 px-2 py-1"
                        >
                          <span className="font-mono text-amber-200">{h.hookName}</span>
                          <span className="text-[10px] text-stone-500">
                            p={h.priority} · {h.scriptKey}
                          </span>
                        </div>
                      ))}
                      {hookCount === 0 && <div className="text-stone-500">{t('暂无已注册 Hook')}</div>}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 font-semibold text-sky-300">
                      {t('自定义 APIs (')}{apiCount})
                    </div>
                    <div className="space-y-1">
                      {(validationReport?.customApis ?? []).map((api) => (
                        <div
                          key={api.name}
                          className="flex items-center justify-between gap-2 rounded bg-stone-900/80 px-2 py-1"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-mono text-sky-200">
                              {api.signature || `${api.name}()`}
                            </div>
                            {api.detail && (
                              <div className="truncate text-[10px] text-stone-400">{api.detail}</div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleInsertIntoFocused(`await ctx.callApi('${api.name}');\n`)}
                            className="shrink-0 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-200 hover:border-sky-400"
                          >
                            {t('插入')}
                          </button>
                        </div>
                      ))}
                      {apiCount === 0 && <div className="text-stone-500">{t('暂无自定义 API')}</div>}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 font-semibold text-fuchsia-300">
                      {t('入口脚本 & 控制台指令 (')}{validationReport?.consoleCommands.length ?? 0})
                    </div>
                    <div className="space-y-1">
                      {entryKey ? (
                        <div className="rounded bg-stone-900/80 px-2 py-1 font-mono text-fuchsia-200">
                          {t('入口：scripts/')}{entryKey}.ts
                        </div>
                      ) : (
                        <div className="text-stone-500">{t('未配置入口脚本（纯事件模式）')}</div>
                      )}
                      {(validationReport?.consoleCommands ?? []).map((c) => (
                        <div key={c.name} className="rounded bg-stone-900/80 px-2 py-1">
                          <span className="font-mono text-emerald-300">/{c.name}</span>{' '}
                          <span className="text-stone-400">{c.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {drawerTab === 'logs' && (
                <div className="space-y-1 font-mono text-[11px]">
                  {(validationReport?.logs ?? []).map((log, idx) => (
                    <div
                      key={idx}
                      className={
                        log.level === 'error'
                          ? 'text-rose-300'
                          : log.level === 'warn'
                            ? 'text-amber-300'
                            : 'text-stone-300'
                      }
                    >
                      [{log.level.toUpperCase()}] {log.message}
                    </div>
                  ))}
                  {(validationReport?.logs.length ?? 0) === 0 && (
                    <div className="text-stone-500">{t('暂无日志输出')}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Snippet & Action Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-800 bg-stone-950 px-3 py-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 font-medium text-fuchsia-300">
            <Zap className="h-3 w-3" />
            {t('TS 快捷模板:')}
          </span>
          {TS_SNIPPETS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => handleInsertIntoFocused(s.code)}
              className="rounded border border-stone-800 bg-stone-900 px-2 py-0.5 text-stone-300 hover:border-amber-500/60 hover:text-amber-200"
            >
              {s.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(true);
                handleHotReload();
              }}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-200 hover:bg-emerald-500/25"
            >
              <Play className="h-3 w-3" />
              {validating ? t('校验中...') : t('校验 & 试运行')}
            </button>
            <button
              type="button"
              onClick={() => primaryEditorRef.current?.openFind()}
              className="rounded border border-stone-800 bg-stone-900 px-2 py-0.5 text-stone-300 hover:text-stone-100"
            >
              {t('查找')}
            </button>
            <button
              type="button"
              onClick={() => setMinimap((v) => !v)}
              className={`rounded border px-2 py-0.5 ${
                minimap
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                  : 'border-stone-800 bg-stone-900 text-stone-400'
              }`}
            >
              {t('缩略图')}
            </button>
            <button
              type="button"
              onClick={() => setWordWrap((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
                wordWrap
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                  : 'border-stone-800 bg-stone-900 text-stone-400'
              }`}
            >
              <WrapText className="h-3 w-3" />
              {t('换行')}
            </button>
          </div>
        </div>

        {/* Status Bar */}
        <div className="flex h-6 shrink-0 items-center justify-between border-t border-stone-800 bg-[#0e0c0b] px-3 text-[11px] text-stone-400">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 hover:text-stone-200"
          >
            {errorCount === 0 ? (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t('校验通过 ·')} {hookCount}H / {apiCount}API
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-rose-400">
                <AlertCircle className="h-3.5 w-3.5" />
                {errorCount} {t('错 ·')} {warnCount} {t('警')}
              </span>
            )}
          </button>
          <div className="flex items-center gap-3 font-mono text-[10px]">
            <span>{t('已打开')} {workspace.primaryTabs.length + workspace.secondaryTabs.length} {t('个文件')}</span>
            {workspace.primaryTabs.length + workspace.secondaryTabs.length > 0 && (
              <button
                type="button"
                onClick={() => handleCloseAllTabs()}
                className="font-sans text-[10px] text-stone-400 hover:text-rose-300"
                title={t('关闭所有分栏中已打开的脚本文件')}
              >
                {t('全部关闭')}
              </button>
            )}
            <span className="text-sky-300">VS Code (Monaco) · TypeScript 5</span>
            <span>
              {t('行')} {cursorPos.line}{t(', 列')} {cursorPos.col}
            </span>
          </div>
        </div>
      </div>

      {/* Explorer File / Folder Context Menu */}
      {explorerContextMenu && (
        <div
          data-testid="script-explorer-context-menu"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: Math.min(explorerContextMenu.x, window.innerWidth - 200),
            top: Math.min(explorerContextMenu.y, window.innerHeight - 240),
          }}
          className="fixed z-[115] w-48 rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-[11px] text-stone-200 shadow-2xl backdrop-blur"
        >
          {explorerContextMenu.kind === 'file' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setWorkspace((prev) => openScriptInWorkspace(prev, explorerContextMenu.scriptKey, 'primary'));
                  setSelectedLuaScriptKey(explorerContextMenu.scriptKey);
                  setExplorerContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
                {t('打开')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setWorkspace((prev) => openScriptSplitRight(prev, explorerContextMenu.scriptKey));
                  setSelectedLuaScriptKey(explorerContextMenu.scriptKey);
                  setExplorerContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <Columns2 className="h-3.5 w-3.5 text-stone-400" />
                {t('向右分屏打开')}
              </button>
              <div className="my-1 border-t border-stone-800" />
              <button
                type="button"
                onClick={() => openRenameFileDialog(explorerContextMenu.scriptKey)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <Pencil className="h-3.5 w-3.5 text-amber-400" />
                {t('重命名 (F2)')}
              </button>
              <button
                type="button"
                onClick={() => openMoveFileDialog(explorerContextMenu.scriptKey)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <FolderInput className="h-3.5 w-3.5 text-sky-300" />
                {t('移动到文件夹…')}
              </button>
              {canOpenDiskFolder && (
                <button
                  type="button"
                  onClick={() => {
                    void handleOpenInFolder(`scripts/${explorerContextMenu.scriptKey}.ts`);
                    setExplorerContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                  {t('打开所在文件夹')}
                </button>
              )}
              <div className="my-1 border-t border-stone-800" />
              <button
                type="button"
                onClick={() => {
                  handleDeleteScript(explorerContextMenu.scriptKey);
                  setExplorerContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-300 hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('删除文件')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => openNewFileDialog(explorerContextMenu.folderPath, 'blank')}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-amber-400" />
                {t('在此新建脚本…')}
              </button>
              <button
                type="button"
                onClick={() => openNewFolderDialog(explorerContextMenu.folderPath)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <FolderPlus className="h-3.5 w-3.5 text-amber-300" />
                {t('新建子文件夹…')}
              </button>
              <div className="my-1 border-t border-stone-800" />
              <button
                type="button"
                onClick={() => openRenameFolderDialog(explorerContextMenu.folderPath)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
              >
                <Pencil className="h-3.5 w-3.5 text-amber-400" />
                {t('重命名 / 移动文件夹…')}
              </button>
              {canOpenDiskFolder && (
                <button
                  type="button"
                  onClick={() => {
                    void handleOpenInFolder(`scripts/${explorerContextMenu.folderPath}`);
                    setExplorerContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-stone-800"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                  {t('打开文件夹位置')}
                </button>
              )}
              <div className="my-1 border-t border-stone-800" />
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setFileModal({
                    mode: 'deleteFolder',
                    folderPath: explorerContextMenu.folderPath,
                    fileCount: explorerContextMenu.count,
                  });
                  setExplorerContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-300 hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('删除文件夹')}
              </button>
            </>
          )}
        </div>
      )}

      {/* Script File / Folder Operation Dialog */}
      {fileModal && (
        <div
          data-testid="script-file-modal"
          onClick={() => setFileModal(null)}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-xl border border-stone-700 bg-stone-900 p-4 text-xs text-stone-100 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-amber-200">
                {fileModal.mode === 'newFile' && t('新建脚本文件')}
                {fileModal.mode === 'newFolder' && t('新建脚本文件夹')}
                {fileModal.mode === 'renameFile' && t('重命名脚本')}
                {fileModal.mode === 'moveFile' && t('移动脚本到文件夹')}
                {fileModal.mode === 'renameFolder' && t('重命名 / 移动文件夹')}
                {fileModal.mode === 'deleteFile' && t('确认删除脚本')}
                {fileModal.mode === 'deleteFolder' && t('确认删除文件夹')}
              </h4>
              <button
                type="button"
                onClick={() => setFileModal(null)}
                className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(fileModal.mode === 'deleteFile' || fileModal.mode === 'deleteFolder') ? (
              <div className="space-y-2 text-stone-300">
                {fileModal.mode === 'deleteFile' ? (
                  <>
                    <p>
                      {t('确定要删除脚本')} <code className="font-mono text-amber-300">scripts/{fileModal.scriptKey}.ts</code> {t('吗？（支持 Ctrl+Z 撤销）')}
                    </p>
                    {fileModal.refsCount > 0 && (
                      <p className="rounded border border-amber-700/60 bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-200">
                        {t('提示：当前有 {count} 处场景触发器/NPC 引用了此脚本。', { count: fileModal.refsCount })}
                      </p>
                    )}
                  </>
                ) : (
                  <p>
                    {t('确定要删除文件夹')} <code className="font-mono text-amber-300">scripts/{fileModal.folderPath}</code> {t('及其中的 {count} 个脚本吗？（支持 Ctrl+Z 撤销）', { count: fileModal.fileCount })}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {fileModal.mode === 'newFile' && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-stone-400">{t('脚本模板')}</span>
                    <select
                      value={modalTemplate}
                      onChange={(e) => {
                        const nextTpl = e.target.value as keyof typeof NEW_SCRIPT_TEMPLATES;
                        setModalTemplate(nextTpl);
                      }}
                      className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 outline-none focus:border-amber-500"
                    >
                      {(Object.keys(NEW_SCRIPT_TEMPLATES) as Array<keyof typeof NEW_SCRIPT_TEMPLATES>).map((k) => (
                        <option key={k} value={k}>
                          {t(NEW_SCRIPT_TEMPLATES[k].label)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {fileModal.mode === 'moveFile' ? (
                  <div className="space-y-2">
                    <div className="text-[11px] text-stone-400">
                      {t('源文件：')}<code className="font-mono text-stone-200">scripts/{fileModal.scriptKey}.ts</code>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-stone-400">
                        {t('目标文件夹路径（留空则移至 scripts/ 根目录）')}
                      </span>
                      <input
                        data-testid="script-file-modal-input"
                        autoFocus
                        value={modalInput}
                        onChange={(e) => setModalInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSubmitFileModal();
                        }}
                        placeholder={t('例如：rules、events/chapter1 或留空')}
                        className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 outline-none focus:border-amber-500"
                      />
                    </label>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => setModalInput('')}
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                          modalInput === ''
                            ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                            : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        scripts/ ({t('根目录')})
                      </button>
                      {allFolders.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setModalInput(f)}
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                            modalInput === f
                              ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                              : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {f}/
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-stone-400">
                      {fileModal.mode === 'newFolder' || fileModal.mode === 'renameFolder'
                        ? t('文件夹路径（相对于 scripts/）')
                        : t('脚本路径（相对于 scripts/，无需 .ts 后缀）')}
                    </span>
                    <input
                      data-testid="script-file-modal-input"
                      autoFocus
                      value={modalInput}
                      onChange={(e) => setModalInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSubmitFileModal();
                      }}
                      placeholder="rules/myRule"
                      className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 outline-none focus:border-amber-500"
                    />
                  </label>
                )}

                {modalError && (
                  <div className="rounded border border-rose-700/60 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                    {modalError}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFileModal(null)}
                className="rounded-lg border border-stone-700 bg-stone-950 px-3 py-1.5 text-stone-300 hover:bg-stone-800"
              >
                {t('取消')}
              </button>
              <button
                type="button"
                data-testid="script-file-modal-confirm"
                onClick={handleSubmitFileModal}
                className={`rounded-lg px-3 py-1.5 font-bold ${
                  fileModal.mode === 'deleteFile' || fileModal.mode === 'deleteFolder'
                    ? 'bg-rose-600 text-white hover:bg-rose-500'
                    : 'bg-amber-500 text-stone-950 hover:bg-amber-400'
                }`}
              >
                {fileModal.mode === 'deleteFile' || fileModal.mode === 'deleteFolder'
                  ? t('确认删除')
                  : t('确定')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VS Code-style Tab Context Menu */}
      {tabContextMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: Math.min(tabContextMenu.x, window.innerWidth - 190),
            top: Math.min(tabContextMenu.y, window.innerHeight - 200),
          }}
          className="fixed z-[110] w-44 rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-[11px] text-stone-200 shadow-2xl backdrop-blur"
        >
          <button
            type="button"
            onClick={() => {
              handleCloseTab(tabContextMenu.pane, tabContextMenu.tabKey);
              setTabContextMenu(null);
            }}
            className="flex w-full items-center px-3 py-1 text-left hover:bg-stone-800"
          >
            {t('关闭当前标签')}
          </button>
          <button
            type="button"
            onClick={() => {
              handleCloseOtherTabs(tabContextMenu.pane, tabContextMenu.tabKey);
              setTabContextMenu(null);
            }}
            className="flex w-full items-center px-3 py-1 text-left hover:bg-stone-800"
          >
            {t('关闭其他标签')}
          </button>
          {workspace.secondaryTabs.length > 0 && (
            <button
              type="button"
              onClick={() => {
                handleCloseAllTabs(tabContextMenu.pane);
                setTabContextMenu(null);
              }}
              className="flex w-full items-center px-3 py-1 text-left hover:bg-stone-800"
            >
              {t('关闭当前分栏全部')}
            </button>
          )}
          <div className="my-1 border-t border-stone-800" />
          <button
            type="button"
            onClick={() => {
              handleCloseAllTabs();
              setTabContextMenu(null);
            }}
            className="flex w-full items-center px-3 py-1 text-left text-rose-300 hover:bg-rose-950/60"
          >
            {t('全部关闭（所有文件）')}
          </button>
          {tabContextMenu.pane === 'primary' && (
            <>
              <div className="my-1 border-t border-stone-800" />
              <button
                type="button"
                onClick={() => {
                  setWorkspace((prev) => openScriptSplitRight(prev, tabContextMenu.tabKey));
                  setTabContextMenu(null);
                }}
                className="flex w-full items-center px-3 py-1 text-left hover:bg-stone-800"
              >
                {t('向右分屏打开')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
