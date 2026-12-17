import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  FileCode2,
  Folder,
  FolderOpen,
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
  getActiveScriptKey,
  getScriptBasename,
  openScriptInWorkspace,
  openScriptSplitRight,
  sortScriptKeys,
  syncWorkspaceWithAvailableKeys,
  type ScriptPaneId,
  type ScriptSceneRef,
  type ScriptTreeNode,
  type ScriptWorkspaceState,
} from '../../core/editor/scriptWorkspace';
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
  'rule' | 'ui' | 'api' | 'event' | 'shared',
  { folder: string; baseName: string; label: string; template: (stem: string) => string }
> = {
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
    selectedLuaScriptKey,
    setSelectedLuaScriptKey,
    mutateMod,
  } = useEditorStore();
  const { modExtensionRuntime, pushToast } = useGameStore();

  const scripts = useMemo(() => mod.scripts ?? {}, [mod.scripts]);
  const scriptKeys = useMemo(() => sortScriptKeys(Object.keys(scripts)), [scripts]);
  const entryKey = useMemo(() => resolveModEntryScriptKey(mod), [mod]);

  const [viewMode, setViewMode] = useState<'tree' | 'scene'>('tree');
  const [searchQuery, setSearchQuery] = useState('');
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
    if (!tabContextMenu) return;
    const close = () => setTabContextMenu(null);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
    };
  }, [tabContextMenu]);

  useEscapeKey(() => setTabContextMenu(null), Boolean(tabContextMenu));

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

  const treeNodes = useMemo<ScriptTreeNode[]>(() => {
    if (viewMode === 'scene') {
      return buildScriptSceneTree(filteredKeys, refsByKey, { entryScriptKey: entryKey });
    }
    return buildScriptFolderTree(filteredKeys);
  }, [viewMode, filteredKeys, refsByKey, entryKey]);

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

  const handleCreateScript = (kind: keyof typeof NEW_SCRIPT_TEMPLATES) => {
    setNewMenuOpen(false);
    const tpl = NEW_SCRIPT_TEMPLATES[kind];
    let stem = tpl.baseName;
    let idx = 1;
    while (scripts[`${tpl.folder}/${stem}`] !== undefined) {
      stem = `${tpl.baseName}${idx++}`;
    }
    const newKey = `${tpl.folder}/${stem}`;
    const code = tpl.template(stem);
    mutateMod((draft) => {
      draft.scripts = { ...(draft.scripts ?? {}), [newKey]: code };
      if (!draft.scripts['index'] && kind !== 'event') {
        draft.entryScript = 'index';
        draft.scripts['index'] = t('import { defineMod } from \'jyx3\';\n\nexport default defineMod((sdk) => {\n  sdk.log(\'MOD 入口已启动\');\n});\n');
      }
    });
    setExpandedFolders((prev) => new Set([...prev, `folder:${tpl.folder}`]));
    setWorkspace((prev) => openScriptInWorkspace(prev, newKey, 'primary'));
    setSelectedLuaScriptKey(newKey);
  };

  const handleDeleteScript = (key: string) => {
    mutateMod((draft) => {
      if (!draft.scripts) return;
      const copy = { ...draft.scripts };
      delete copy[key];
      draft.scripts = copy;
      if (draft.entryScript === key) {
        draft.entryScript = undefined;
      }
    });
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
        return (
          <div key={node.id}>
            <button
              type="button"
              onClick={() => toggleFolder(node.id)}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="flex w-full items-center gap-1.5 py-1 pr-2 text-left text-xs text-stone-300 hover:bg-stone-800/70"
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
              <span className="truncate font-medium">{node.name}</span>
              <span className="ml-auto text-[10px] text-stone-500">{node.count}</span>
            </button>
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
        <button
          key={node.id}
          type="button"
          onClick={() => {
            setWorkspace((prev) => openScriptInWorkspace(prev, node.scriptKey, prev.focusedPane));
            setSelectedLuaScriptKey(node.scriptKey);
          }}
          style={{ paddingLeft: `${18 + depth * 12}px` }}
          className={`group flex w-full items-center gap-1.5 py-1 pr-2 text-left text-xs transition ${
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
          <span className="truncate">{node.name}</span>
          {isEntry && (
            <span className="ml-auto rounded bg-fuchsia-500/25 px-1 text-[10px] text-fuchsia-200">
              {t('入口')}
            </span>
          )}
          {!isEntry && isCoreModule && (
            <span className="ml-auto rounded bg-violet-500/20 px-1 text-[10px] text-violet-200">
              {t('核心')}
            </span>
          )}
          {fileErrCount > 0 && (
            <span className="ml-1 rounded bg-rose-600/30 px-1 text-[10px] text-rose-200">
              {fileErrCount}{t('错')}
            </span>
          )}
          {!isCoreModule && refsCount > 0 && fileErrCount === 0 && (
            <span className="ml-auto rounded bg-emerald-600/20 px-1 text-[10px] text-emerald-300">
              {refsCount}{t('引')}
            </span>
          )}
        </button>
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
        <div className="flex items-center justify-between border-b border-stone-800 px-3 py-2">
          <span className="text-xs font-semibold tracking-wide text-stone-200">{t('TS 脚本资源管理器')}</span>
          <div className="relative">
            <button
              type="button"
              onClick={() => setNewMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-fuchsia-500/40 bg-fuchsia-500/15 px-2 py-1 text-[11px] font-medium text-fuchsia-200 hover:bg-fuchsia-500/25"
            >
              <Plus className="h-3 w-3" />
              {t('新建模块')}
            </button>
            {newMenuOpen && (
              <div className="absolute right-0 top-8 z-30 w-44 rounded-lg border border-stone-700 bg-stone-900 p-1 shadow-xl">
                {(Object.keys(NEW_SCRIPT_TEMPLATES) as Array<keyof typeof NEW_SCRIPT_TEMPLATES>).map(
                  (k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleCreateScript(k)}
                      className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-stone-200 hover:bg-stone-800"
                    >
                      <Sparkles className="h-3 w-3 text-amber-400" />
                      {NEW_SCRIPT_TEMPLATES[k].label}
                    </button>
                  )
                )}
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

        {/* Tree list */}
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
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
