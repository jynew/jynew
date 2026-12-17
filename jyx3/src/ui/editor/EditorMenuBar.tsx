import React, { useEffect, useState } from 'react';
import { Check, FolderOpen, HardDrive, Keyboard, LogOut, X } from 'lucide-react';
import {
  SCENE_DEFAULT_DOCK_LAYOUT,
  SCENE_LAYOUT_PRESETS,
  SCENE_PANEL_IDS,
  type SceneLayoutPresetId,
  type ScenePanelId,
} from '../../core/editor/sceneLayouts';
import { useDockLayoutStore } from '../../store/dockLayoutStore';
import { dispatchEditorCommand } from '../../store/editorCommandBus';
import { editorLog } from '../../store/editorConsoleStore';
import { useEditorStore, type EditorTab } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { EditorAboutModal } from './EditorAboutModal';

interface MenuItemSpec {
  type?: 'item' | 'separator' | 'header';
  label?: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  onClick?: () => void;
}

interface TopMenuSpec {
  id: string;
  label: string;
  items: MenuItemSpec[];
}

interface EditorMenuBarProps {
  projectBadgeText: string;
  onOpenProjectModal: (mode: 'open' | 'create') => void;
  onNewBlankProject: () => void;
  onSave: () => void;
  onReloadFromDisk: () => void;
  canReloadFromDisk: boolean;
  onOpenLocalProjectDir: () => void;
  canOpenLocalProjectDir: boolean;
  onRequestDeleteCurrentProject: () => void;
  canDeleteCurrentProject: boolean;
  onOpenProjectTablesModal: (tab: 'export' | 'import') => void;
  onTriggerImportJson: () => void;
  onExportJson: () => void;
  onPublishSteamWorkshop?: () => void;
  onPlayInEditor: () => void;
  onRequestExit: () => void;
  onResetCurrentLayout: () => void;
  onResetAllLayouts: () => void;
}

const MODULE_LABELS: Array<{ id: EditorTab; label: string }> = [
  { id: 'scene', label: '3D 场景编辑器' },
  { id: 'battlefield', label: '战场棋盘编辑' },
  { id: 'assets', label: '资产中心' },
  { id: 'events', label: 'TS 脚本编辑器' },
  { id: 'data', label: '游戏逻辑配置中心 (全部数据表)' },
  { id: 'characters', label: '  · 角色库' },
  { id: 'skills', label: '  · 武学库' },
  { id: 'items', label: '  · 道具秘籍' },
  { id: 'battles', label: '  · 战斗配置' },
  { id: 'shops', label: '  · 商店货架' },
  { id: 'meta', label: '工程设置' },
];

const SCENE_PANELS_MENU: Array<{ id: ScenePanelId; label: string }> = [
  { id: 'hierarchy', label: '层级视图 (Hierarchy)' },
  { id: 'viewport', label: '3D 场景视窗 (Scene)' },
  { id: 'assets', label: '资产面板 (Assets)' },
  { id: 'console', label: '日志控制台 (Console)' },
  { id: 'inspector', label: '属性检视器 (Inspector)' },
  { id: 'terrain', label: '地编面板 (Terrain)' },
];

export const EditorMenuBar: React.FC<EditorMenuBarProps> = ({
  projectBadgeText,
  onOpenProjectModal,
  onNewBlankProject,
  onSave,
  onReloadFromDisk,
  canReloadFromDisk,
  onOpenLocalProjectDir,
  canOpenLocalProjectDir,
  onRequestDeleteCurrentProject,
  canDeleteCurrentProject,
  onOpenProjectTablesModal,
  onTriggerImportJson,
  onExportJson,
  onPublishSteamWorkshop,
  onPlayInEditor,
  onRequestExit,
  onResetCurrentLayout,
  onResetAllLayouts,
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const {
    mod,
    dirty,
    activeTab,
    history,
    future,
    validation,
    gizmoMode,
    gizmoSpace,
    selectedTargets,
    setActiveTab,
    setGizmoMode,
    setGizmoSpace,
    clearSelection,
    undo,
    redo,
    createNewScene,
    createNewBattleScene,
    setShowWalkableOverlay,
  } = useEditorStore();
  const { pushToast } = useGameStore();
  const focusDockPanel = useDockLayoutStore((s) => s.focusPanel);
  const setSceneLayoutPreset = useDockLayoutStore((s) => s.setSceneLayoutPreset);
  const sceneLayoutPreset = useDockLayoutStore((s) => s.sceneLayoutPreset);

  useEffect(() => {
    setOpenMenuId(null);
  }, [activeTab]);

  useEffect(() => {
    if (!openMenuId) return;
    const onDown = () => setOpenMenuId(null);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('pointerdown', onDown);
    };
  }, [openMenuId]);

  useEscapeKey(() => setOpenMenuId(null), Boolean(openMenuId));
  useEscapeKey(() => setHelpOpen(false), helpOpen);

  const ensureSceneAndRun = (fn: () => void) => {
    if (activeTab !== 'scene') {
      setActiveTab('scene');
      window.setTimeout(fn, 40);
    } else {
      fn();
    }
  };

  const focusScenePanel = (panelId: ScenePanelId) => {
    ensureSceneAndRun(() => {
      focusDockPanel('scene', panelId, SCENE_PANEL_IDS, SCENE_DEFAULT_DOCK_LAYOUT);
    });
  };

  const applyScenePreset = (presetId: SceneLayoutPresetId) => {
    const preset = SCENE_LAYOUT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSceneLayoutPreset(presetId, preset.build());
    editorLog(`工作区布局已切换为「${preset.label}」`, { level: 'info', source: 'Editor' });
    ensureSceneAndRun(() => {
      dispatchEditorCommand({ type: 'scene.applyLayoutPreset', presetId });
    });
  };

  const runSchemaLogCheck = () => {
    focusScenePanel('console');
    if (validation.valid && validation.warnings.length === 0) {
      editorLog('MOD Schema 校验全部通过（0 错误，0 警告）', {
        level: 'info',
        source: 'Validation',
      });
      pushToast('Schema 校验通过', 'success');
      return;
    }
    for (const err of validation.errors) {
      editorLog(`[${err.path}] ${err.message}`, {
        level: 'error',
        source: 'Validation',
      });
    }
    for (const w of validation.warnings) {
      editorLog(`[${w.path}] ${w.message}`, {
        level: 'warn',
        source: 'Validation',
      });
    }
    pushToast(
      `Schema 校验完成：${validation.errors.length} 错误 / ${validation.warnings.length} 警告`,
      validation.valid ? 'info' : 'warn'
    );
  };

  const menus: TopMenuSpec[] = [
    {
      id: 'file',
      label: '文件',
      items: [
        { label: '新建本地 MOD 工程...', onClick: () => onOpenProjectModal('create') },
        { label: '新建空白工程（空工程草稿）', onClick: onNewBlankProject },
        { label: '打开 / 管理工程...', onClick: () => onOpenProjectModal('open') },
        {
          label: '打开本地工程目录',
          disabled: !canOpenLocalProjectDir,
          onClick: onOpenLocalProjectDir,
        },
        {
          label: '删除当前本地工程...',
          danger: true,
          disabled: !canDeleteCurrentProject,
          onClick: onRequestDeleteCurrentProject,
        },
        { type: 'separator' },
        {
          label: '新建 3D 探索场景',
          onClick: () => {
            setActiveTab('scene');
            createNewScene();
            editorLog('已新建 3D 探索场景', { level: 'info', source: 'Scene' });
          },
        },
        {
          label: '新建 3D 战斗场景',
          onClick: () => {
            setActiveTab('scene');
            createNewBattleScene();
            editorLog('已新建 3D 战斗场景', { level: 'info', source: 'Scene' });
          },
        },
        { type: 'separator' },
        { label: '保存工程', shortcut: 'Ctrl+S', onClick: onSave },
        {
          label: '从磁盘重载工程',
          disabled: !canReloadFromDisk,
          onClick: onReloadFromDisk,
        },
        ...(activeTab === 'events'
          ? ([
              { type: 'separator' as const },
              {
                label: '关闭全部已打开脚本',
                onClick: () => dispatchEditorCommand({ type: 'script.closeAllTabs' }),
              },
            ] as MenuItemSpec[])
          : []),
        { type: 'separator' },
        { label: '导入 .jyx3mod.json...', onClick: onTriggerImportJson },
        { label: '导出 .jyx3mod.json', onClick: onExportJson },
        ...(onPublishSteamWorkshop
          ? ([
              { type: 'separator' as const },
              {
                label: '发布 / 更新到 Steam 创意工坊...',
                onClick: onPublishSteamWorkshop,
              },
            ] as MenuItemSpec[])
          : []),
        { type: 'separator' },
        { type: 'header', label: '项目配置表 (CSV / JSON)' },
        {
          label: '导入全部配置表 (.zip / .csv / .json)...',
          onClick: () => onOpenProjectTablesModal('import'),
        },
        {
          label: '导出全部配置表 (.zip / .json)...',
          onClick: () => onOpenProjectTablesModal('export'),
        },
        { type: 'separator' },
        { label: '退出编辑器', danger: true, onClick: onRequestExit },
      ],
    },
    {
      id: 'edit',
      label: '编辑',
      items: [
        {
          label: '撤销 (Undo)',
          shortcut: 'Ctrl+Z',
          disabled: history.length === 0,
          onClick: () => {
            if (undo()) {
              pushToast('已撤销上一步修改', 'info');
              editorLog('撤销上一步修改 (Ctrl+Z)', { level: 'info', source: 'Editor' });
            }
          },
        },
        {
          label: '重做 (Redo)',
          shortcut: 'Ctrl+Y',
          disabled: future.length === 0,
          onClick: () => {
            if (redo()) {
              pushToast('已重做修改', 'info');
              editorLog('重做修改 (Ctrl+Y)', { level: 'info', source: 'Editor' });
            }
          },
        },
        { type: 'separator' },
        {
          label: '复制选中对象',
          shortcut: 'Ctrl+D',
          disabled: activeTab !== 'scene' || selectedTargets.length === 0,
          onClick: () => dispatchEditorCommand({ type: 'scene.duplicate' }),
        },
        {
          label: '删除 / 隐藏选中对象',
          shortcut: 'Del',
          disabled: activeTab !== 'scene' || selectedTargets.length === 0,
          onClick: () => dispatchEditorCommand({ type: 'scene.delete' }),
        },
        {
          label: '清空选择',
          shortcut: 'Esc',
          disabled: activeTab !== 'scene' || selectedTargets.length === 0,
          onClick: clearSelection,
        },
        { type: 'separator' },
        { label: '实时试玩当前 MOD', onClick: onPlayInEditor },
        { label: '工程设置 (Project Settings)', onClick: () => setActiveTab('meta') },
      ],
    },
    {
      id: 'assets',
      label: '资产',
      items: [
        { label: '打开场景资产面板 (Assets)', onClick: () => focusScenePanel('assets') },
        {
          label: '导入外部 3D 模型 (.glb/.fbx/.obj)...',
          onClick: () =>
            ensureSceneAndRun(() => {
              focusDockPanel('scene', 'assets', SCENE_PANEL_IDS, SCENE_DEFAULT_DOCK_LAYOUT);
              dispatchEditorCommand({ type: 'scene.openImportModels' });
            }),
        },
        { label: '打开 MOD 资产总览中心', onClick: () => setActiveTab('assets') },
        { type: 'separator' },
        { label: '打开 TS 脚本编辑器', onClick: () => setActiveTab('events') },
        {
          label: '重新校验并热重载 TS 脚本',
          disabled: activeTab !== 'events',
          onClick: () => dispatchEditorCommand({ type: 'script.hotReload' }),
        },
        { type: 'separator' },
        { label: '执行 Schema 校验并输出到日志', onClick: runSchemaLogCheck },
      ],
    },
    {
      id: 'gameobject',
      label: '物体',
      items: [
        { type: 'header', label: '交互实体' },
        {
          label: '新建 NPC 角色',
          onClick: () =>
            ensureSceneAndRun(() => dispatchEditorCommand({ type: 'scene.create', kind: 'npc' })),
        },
        {
          label: '新建宝箱',
          onClick: () =>
            ensureSceneAndRun(() => dispatchEditorCommand({ type: 'scene.create', kind: 'chest' })),
        },
        {
          label: '新建场景传送点',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'portal' })
            ),
        },
        {
          label: '新建区域触发器',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'trigger' })
            ),
        },
        { type: 'separator' },
        { type: 'header', label: '3D 场景摆件' },
        {
          label: '飞檐凉亭 (Pavilion)',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'prop', propKind: 'pavilion' })
            ),
        },
        {
          label: '青瓦民居 (House)',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'prop', propKind: 'house' })
            ),
        },
        {
          label: '江湖山门 (Gate)',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'prop', propKind: 'gate' })
            ),
        },
        {
          label: '迎客古松 (Pine)',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'prop', propKind: 'pine' })
            ),
        },
        {
          label: '红灯笼立柱 (Lantern)',
          onClick: () =>
            ensureSceneAndRun(() =>
              dispatchEditorCommand({ type: 'scene.create', kind: 'prop', propKind: 'lantern' })
            ),
        },
        { type: 'separator' },
        {
          label: '聚焦选中物体',
          shortcut: 'F',
          disabled: activeTab !== 'scene' || selectedTargets.length === 0,
          onClick: () => dispatchEditorCommand({ type: 'scene.focus' }),
        },
        {
          label: '选中物体贴合地面',
          disabled: activeTab !== 'scene' || selectedTargets.length === 0,
          onClick: () => dispatchEditorCommand({ type: 'scene.snapToGround' }),
        },
      ],
    },
    {
      id: 'tools',
      label: '工具',
      items: [
        { type: 'header', label: '变换工具' },
        {
          label: '漫游平移 (Hand)',
          shortcut: 'Q',
          checked: gizmoMode === 'hand',
          onClick: () => ensureSceneAndRun(() => setGizmoMode('hand')),
        },
        {
          label: '移动工具 (Move)',
          shortcut: 'W',
          checked: gizmoMode === 'translate',
          onClick: () => ensureSceneAndRun(() => setGizmoMode('translate')),
        },
        {
          label: '旋转工具 (Rotate)',
          shortcut: 'E',
          checked: gizmoMode === 'rotate',
          onClick: () => ensureSceneAndRun(() => setGizmoMode('rotate')),
        },
        {
          label: '缩放工具 (Scale)',
          shortcut: 'R',
          checked: gizmoMode === 'scale',
          onClick: () => ensureSceneAndRun(() => setGizmoMode('scale')),
        },
        { type: 'separator' },
        {
          label: `切换坐标系 (当前: ${gizmoSpace === 'world' ? 'Global' : 'Local'})`,
          shortcut: 'X',
          onClick: () =>
            ensureSceneAndRun(() => setGizmoSpace(gizmoSpace === 'world' ? 'local' : 'world')),
        },
        {
          label: '切换网格吸附',
          shortcut: 'V',
          onClick: () =>
            ensureSceneAndRun(() => dispatchEditorCommand({ type: 'scene.toggleGridSnap' })),
        },
        {
          label: '切换着色 / 线框渲染',
          onClick: () =>
            ensureSceneAndRun(() => dispatchEditorCommand({ type: 'scene.toggleWireframe' })),
        },
        { type: 'separator' },
        { type: 'header', label: '地编与视角' },
        {
          label: '打开地形雕琢与地表刷',
          onClick: () => focusScenePanel('terrain'),
        },
        {
          label: '显示可行走区与寻路编辑',
          onClick: () =>
            ensureSceneAndRun(() => {
              setShowWalkableOverlay(true);
              focusDockPanel('scene', 'terrain', SCENE_PANEL_IDS, SCENE_DEFAULT_DOCK_LAYOUT);
            }),
        },
        {
          label: '重置透视视角 (Persp)',
          onClick: () =>
            ensureSceneAndRun(() => dispatchEditorCommand({ type: 'scene.setView', preset: 'persp' })),
        },
        {
          label: '俯视对齐视角 (Top)',
          onClick: () =>
            ensureSceneAndRun(() => dispatchEditorCommand({ type: 'scene.setView', preset: 'top' })),
        },
      ],
    },
    {
      id: 'window',
      label: '窗口',
      items: [
        { type: 'header', label: '3D 场景视口面板' },
        ...SCENE_PANELS_MENU.map((p) => ({
          label: p.label,
          onClick: () => focusScenePanel(p.id),
        })),
        { type: 'separator' },
        { type: 'header', label: '场景布局预设 (Layouts)' },
        ...SCENE_LAYOUT_PRESETS.map((preset) => ({
          label: preset.label,
          checked: sceneLayoutPreset === preset.id,
          onClick: () => applyScenePreset(preset.id),
        })),
        { type: 'separator' },
        { label: '重置当前工作区布局', onClick: onResetCurrentLayout },
        { label: '重置全部工作区布局', onClick: onResetAllLayouts },
        { type: 'separator' },
        { type: 'header', label: '功能模块切换' },
        ...MODULE_LABELS.map((m) => ({
          label: m.label,
          checked: activeTab === m.id,
          onClick: () => setActiveTab(m.id),
        })),
      ],
    },
    {
      id: 'help',
      label: '帮助',
      items: [
        { label: '快捷键与 Unity 视口操作指南', onClick: () => setHelpOpen(true) },
        {
          label: '输出当前工程诊断信息到 Console',
          onClick: () => {
            focusScenePanel('console');
            editorLog(
              `MOD「${mod.meta.name}」(${mod.meta.id}) · 场景 ${mod.scenes.length} · 角色 ${mod.characters.length} · 武学 ${mod.skills.length} · 道具 ${mod.items.length} · 脚本 ${Object.keys(mod.scripts ?? {}).length}`,
              { level: 'info', source: 'Editor' }
            );
          },
        },
        { type: 'separator' },
        { label: '关于 侠启Studio（版权与开源致谢）', onClick: () => setAboutOpen(true) },
      ],
    },
  ];

  return (
    <>
      <div
        data-testid="editor-menubar"
        className="relative z-40 flex h-7 shrink-0 items-center justify-between border-b border-stone-800/90 bg-[#110f0d] px-2 text-[11px] text-stone-300 select-none"
      >
        {/* Left: Brand Badge + Desktop Menu Items */}
        <div className="flex items-center gap-0.5">
          <span className="mr-1.5 flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-300">
            侠启Studio
          </span>
          {menus.map((menu) => {
            const isOpen = openMenuId === menu.id;
            return (
              <div key={menu.id} className="relative">
                <button
                  type="button"
                  data-testid={`menubar-item-${menu.id}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setOpenMenuId((cur) => (cur === menu.id ? null : menu.id));
                  }}
                  onPointerEnter={() => {
                    if (openMenuId && openMenuId !== menu.id) {
                      setOpenMenuId(menu.id);
                    }
                  }}
                  className={`rounded px-2 py-0.5 transition ${
                    isOpen
                      ? 'bg-amber-500/20 font-semibold text-amber-200'
                      : 'text-stone-300 hover:bg-stone-800 hover:text-stone-100'
                  }`}
                >
                  {menu.label}
                </button>

                {isOpen && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute top-full left-0 z-50 mt-0.5 max-h-[78vh] w-60 overflow-y-auto rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-[11px] text-stone-200 shadow-2xl backdrop-blur"
                  >
                    {menu.items.map((item, idx) => {
                      if (item.type === 'separator') {
                        return <div key={`sep_${idx}`} className="my-1 border-t border-stone-800" />;
                      }
                      if (item.type === 'header') {
                        return (
                          <div
                            key={`hdr_${idx}`}
                            className="px-3 py-0.5 text-[10px] font-semibold tracking-wide text-stone-500"
                          >
                            {item.label}
                          </div>
                        );
                      }
                      return (
                        <button
                          key={`${item.label}_${idx}`}
                          type="button"
                          disabled={item.disabled}
                          onClick={() => {
                            setOpenMenuId(null);
                            item.onClick?.();
                          }}
                          className={`flex w-full items-center justify-between gap-2 px-3 py-1 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                            item.danger
                              ? 'text-rose-300 hover:bg-rose-950/60'
                              : 'hover:bg-stone-800 hover:text-amber-100'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="flex h-3 w-3 shrink-0 items-center justify-center">
                              {item.checked && <Check className="h-3 w-3 text-amber-400" />}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.shortcut && (
                            <span className="shrink-0 font-mono text-[10px] text-stone-500">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Center/Right: Project Identity Pill + Exit Button */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenProjectModal('open')}
            title={`${mod.meta.name} · ${projectBadgeText}（点击切换或管理本地工程）`}
            className="hidden max-w-[420px] items-center gap-1.5 rounded px-2 py-0.5 text-[11px] text-stone-300 transition hover:bg-stone-800/80 hover:text-amber-200 md:flex"
          >
            <FolderOpen className="h-3 w-3 shrink-0 text-amber-400/80" />
            <span className="truncate font-semibold text-stone-100">{mod.meta.name}</span>
            {dirty && (
              <span className="shrink-0 text-[10px] font-medium text-amber-400" title="存在未保存修改">
                ●
              </span>
            )}
            <span className="hidden items-center gap-1 truncate text-[10px] text-stone-500 xl:inline-flex">
              <HardDrive className="h-2.5 w-2.5 shrink-0" />
              <span className="max-w-[200px] truncate">{projectBadgeText}</span>
            </span>
          </button>

          <span className="hidden h-3.5 w-px bg-stone-800 md:inline-block" />

          <button
            type="button"
            data-testid="editor-exit-btn"
            onClick={onRequestExit}
            title="退出 侠启Studio 并返回首页"
            className="flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11px] text-stone-400 transition hover:bg-rose-950/60 hover:text-rose-200"
          >
            <LogOut className="h-3 w-3" />
            <span>退出</span>
          </button>
        </div>
      </div>

      {/* Unity Shortcuts & Controls Help Modal */}
      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setHelpOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-2xl border border-stone-700 bg-stone-900 p-5 text-xs text-stone-200 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between border-b border-stone-800 pb-2.5">
              <span className="flex items-center gap-2 text-sm font-bold text-amber-200">
                <Keyboard className="h-4 w-4 text-amber-400" />
                侠启Studio · 场景快捷键与操作指南
              </span>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/70 p-3">
                <div className="font-semibold text-sky-300">视口相机漫游</div>
                <div className="flex justify-between">
                  <span className="text-stone-400">第一人称环视 + 飞行</span>
                  <span className="font-mono text-stone-200">右键 + WASD / QE</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">飞行加速 / 调节速度</span>
                  <span className="font-mono text-stone-200">Shift / 右键+滚轮</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">环绕目标旋转</span>
                  <span className="font-mono text-stone-200">Alt + 左键拖拽</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">平移视口</span>
                  <span className="font-mono text-stone-200">中键 / Q + 左键</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">聚焦选中物体</span>
                  <span className="font-mono text-stone-200">F / 视口双击</span>
                </div>
              </div>
              <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/70 p-3">
                <div className="font-semibold text-amber-300">变换与编辑</div>
                <div className="flex justify-between">
                  <span className="text-stone-400">漫游 / 移动 / 旋转 / 缩放</span>
                  <span className="font-mono text-stone-200">Q / W / E / R</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">切换 Global / Local</span>
                  <span className="font-mono text-stone-200">X</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">开关网格吸附</span>
                  <span className="font-mono text-stone-200">V</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">复制 / 重命名 / 删除</span>
                  <span className="font-mono text-stone-200">Ctrl+D / F2 / Del</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-400">撤销 / 重做 / 保存</span>
                  <span className="font-mono text-stone-200">Ctrl+Z / Y / S</span>
                </div>
              </div>
            </div>
            <div className="mt-3 rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-2 text-[11px] text-stone-400">
              提示：支持直接从「资产 Assets」面板拖拽 3D 素材或实体到 3D 视口落点放置；在「属性 Inspector」中按住 X/Y/Z 轴色块左右拖拽可平滑调节数值。
            </div>
          </div>
        </div>
      )}
      {aboutOpen && <EditorAboutModal onClose={() => setAboutOpen(false)} />}
    </>
  );
};
