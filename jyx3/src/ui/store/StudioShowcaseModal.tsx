import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Database,
  FileCode2,
  FileUp,
  FolderCode,
  FolderPlus,
  GitBranch,
  Grid3X3,
  Layers,
  Map,
  PenLine,
  Play,
  Redo2,
  Rocket,
  ScrollText,
  Sparkles,
  Swords,
  Trash2,
  Undo2,
  UploadCloud,
  Wand2,
} from 'lucide-react';
import pkg from '../../../package.json';
import type { ResolvedStoreModItem } from '../../core/store/modSourceSchema';
import { Back } from '../game/controls/Controls';
import './studioShowcase.css';

export interface StudioShowcaseModalProps {
  activeProjectName?: string | null;
  activeSourceCount: number;
  hasSourceError: boolean;
  currentItem?: ResolvedStoreModItem;
  canEditCurrent: boolean;
  canDeleteCurrent: boolean;
  onClose: () => void;
  onLaunchStudio: () => void;
  onCreateProject: () => void;
  onOpenAssets: () => void;
  onOpenSources: () => void;
  onImportModFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onEditCurrent: () => void;
  onDeleteCurrent: () => void;
}

type StudioFeatureId = 'scene' | 'battle' | 'script' | 'data' | 'publish';

interface StudioFeatureMeta {
  id: StudioFeatureId;
  tabLabel: string;
  title: string;
  tagline: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STUDIO_FEATURES: StudioFeatureMeta[] = [
  {
    id: 'scene',
    tabLabel: '3D 场景',
    title: '3D 场景工坊',
    tagline: 'TransformGizmo 拖拽布景、地形雕琢与可行走区笔刷',
    badge: 'WYSIWYG',
    icon: Map,
  },
  {
    id: 'battle',
    tabLabel: '战场编辑',
    title: '战棋战场编排',
    tagline: '战术格子刷涂、敌我站位部署与武学范围即时预览',
    badge: 'TACTICAL',
    icon: Grid3X3,
  },
  {
    id: 'script',
    tabLabel: '脚本与剧情',
    title: 'TS 脚本 & 剧情图',
    tagline: '强类型 SDK 智能补全、钩子扩展与可视化事件节点流',
    badge: 'TS SDK',
    icon: FileCode2,
  },
  {
    id: 'data',
    tabLabel: '数据配置',
    title: '角色武学数据表',
    tagline: '角色/武学/道具/特效全量配置，支持 CSV/ZIP 批量同步',
    badge: 'SCHEMA v2',
    icon: Database,
  },
  {
    id: 'publish',
    tabLabel: '试玩与发布',
    title: '热试玩 & 一键发布',
    tagline: '秒级实机热试玩、AI 友好目录与 Steam 创意工坊直发',
    badge: 'WORKSHOP',
    icon: Rocket,
  },
];

interface ScenePreviewNode {
  id: string;
  name: string;
  kind: string;
  pos: [number, number, number];
  rotY: number;
  scale: string;
  gizmoLeft: string;
  gizmoTop: string;
}

const SCENE_NODES: ScenePreviewNode[] = [
  {
    id: 'inn',
    name: '渡城·飞檐酒楼',
    kind: '建筑预制件',
    pos: [12.4, 0.0, -8.2],
    rotY: 35,
    scale: '1.00',
    gizmoLeft: '54%',
    gizmoTop: '44%',
  },
  {
    id: 'bridge',
    name: '青石烟雨拱桥',
    kind: '地形景观',
    pos: [-4.8, -0.4, 6.5],
    rotY: 112,
    scale: '1.15',
    gizmoLeft: '32%',
    gizmoTop: '62%',
  },
  {
    id: 'npc',
    name: '侠客·令狐少侠',
    kind: '剧情 NPC',
    pos: [3.2, 0.0, 1.8],
    rotY: 180,
    scale: '1.00',
    gizmoLeft: '69%',
    gizmoTop: '60%',
  },
];

type BattleCellKind = 'walk' | 'block' | 'ally' | 'enemy';

const INITIAL_BATTLE_GRID: BattleCellKind[] = [
  'walk', 'walk', 'block', 'walk', 'walk', 'enemy', 'walk',
  'walk', 'ally', 'walk', 'walk', 'walk', 'walk', 'enemy',
  'walk', 'walk', 'walk', 'walk', 'block', 'walk', 'walk',
  'walk', 'ally', 'walk', 'walk', 'walk', 'enemy', 'walk',
  'block', 'walk', 'walk', 'walk', 'walk', 'walk', 'walk',
];

interface DataPreviewEntity {
  id: string;
  name: string;
  category: string;
  tag: string;
  vfx: string;
  hp: number;
  mp: number;
  sword: number;
  qinggong: number;
  summary: string;
}

const DATA_ENTITIES: DataPreviewEntity[] = [
  {
    id: 'linghu',
    name: '令狐少侠',
    category: '核心侠客',
    tag: '华山剑宗',
    vfx: 'sword_arc_gold · 剑气纵横',
    hp: 92,
    mp: 78,
    sword: 96,
    qinggong: 88,
    summary: '初始携带「扫叶剑法」与「玉石榴酒」，破招连击率 +18%',
  },
  {
    id: 'dugu',
    name: '独孤九剑',
    category: '绝世武学',
    tag: '御剑 · 十字3格',
    vfx: 'vfx_nine_swords · 破剑式',
    hp: 65,
    mp: 84,
    sword: 100,
    qinggong: 90,
    summary: '无视目标 35% 防御，命中后触发二次剑意追击特效',
  },
  {
    id: 'dongfang',
    name: '东方教主',
    category: '宗师首领',
    tag: '葵花魔典',
    vfx: 'vfx_crimson_needle · 绣花飞针',
    hp: 98,
    mp: 95,
    sword: 91,
    qinggong: 100,
    summary: '先手轻功极高，每回合自动恢复内力并强化暴击',
  },
];

export const StudioShowcaseModal: React.FC<StudioShowcaseModalProps> = ({
  activeProjectName,
  activeSourceCount,
  hasSourceError,
  currentItem,
  canEditCurrent,
  canDeleteCurrent,
  onClose,
  onLaunchStudio,
  onCreateProject,
  onOpenAssets,
  onOpenSources,
  onImportModFile,
  onEditCurrent,
  onDeleteCurrent,
}) => {
  const [activeFeature, setActiveFeature] = useState<StudioFeatureId>('scene');
  const [autoCycle, setAutoCycle] = useState(true);

  // Interactive preview local states
  const [selectedSceneNodeId, setSelectedSceneNodeId] = useState<string>('inn');
  const [gizmoMode, setGizmoMode] = useState<'translate' | 'rotate' | 'scale' | 'brush'>('translate');
  const [battleGrid, setBattleGrid] = useState<BattleCellKind[]>(INITIAL_BATTLE_GRID);
  const [battleCenter, setBattleCenter] = useState<number>(17); // row 2, col 3
  const [battleBrush, setBattleBrush] = useState<'aoe' | 'block' | 'ally' | 'enemy'>('aoe');
  const [selectedEntityId, setSelectedEntityId] = useState<string>('linghu');

  const appVersion = pkg.version || '0.1.0';

  useEffect(() => {
    if (!autoCycle) return;
    const timer = window.setInterval(() => {
      setActiveFeature((prev) => {
        const idx = STUDIO_FEATURES.findIndex((f) => f.id === prev);
        return STUDIO_FEATURES[(idx + 1) % STUDIO_FEATURES.length].id;
      });
    }, 6200);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  const handleSelectFeature = (id: StudioFeatureId) => {
    setAutoCycle(false);
    setActiveFeature(id);
  };

  const selectedNode =
    SCENE_NODES.find((n) => n.id === selectedSceneNodeId) ?? SCENE_NODES[0];
  const selectedEntity =
    DATA_ENTITIES.find((e) => e.id === selectedEntityId) ?? DATA_ENTITIES[0];

  const handleBattleCellClick = (index: number) => {
    setAutoCycle(false);
    if (battleBrush === 'aoe') {
      setBattleCenter(index);
      return;
    }
    setBattleGrid((prev) => {
      const next = [...prev];
      next[index] = next[index] === battleBrush ? 'walk' : battleBrush;
      return next;
    });
  };

  const isInBattleAoe = (idx: number): boolean => {
    const cr = Math.floor(battleCenter / 7);
    const cc = battleCenter % 7;
    const r = Math.floor(idx / 7);
    const c = idx % 7;
    return Math.abs(r - cr) + Math.abs(c - cc) <= 2;
  };

  return (
    <div
      className="ink-shade studio-showcase-shade"
      data-game-scope="studio-tools"
      data-layer="25"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="制作工具"
        className="studio-showcase-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Ambient corner light glow */}
        <div className="studio-ambient-glow" aria-hidden="true" />

        {/* Top Studio Brand Header */}
        <header className="studio-showcase-head">
          <div className="studio-brand-lockup">
            <span className="studio-seal" aria-hidden="true">
              侠启
            </span>
            <div className="studio-brand-titles">
              <div className="studio-brand-line">
                <h2 className="studio-hero-name">
                  侠启 <span>STUDIO！</span>
                </h2>
                <span className="studio-ver-pill">v{appVersion}</span>
                <span className="studio-tag-pill">官方 3D 武侠创作套件</span>
              </div>
              <p className="studio-brand-sub">
                《群侠传，启动！ 2.0》所见即所得 MOD 引擎工作室 · Three.js 3D + TypeScript SDK + AI 友好工程
              </p>
            </div>
          </div>
          <div className="studio-head-right">
            {activeProjectName && (
              <span className="studio-active-project" title={`当前已载入工程：${activeProjectName}`}>
                <i aria-hidden="true" />
                已载入：{activeProjectName}
              </span>
            )}
            <Back onClick={onClose} />
          </div>
        </header>

        {/* Main 2-Column Showcase Body */}
        <div className="studio-showcase-body" data-scroll="">
          {/* Left Column: Value Prop + Primary CTAs + 5 Capability Switchers */}
          <div className="studio-showcase-left">
            <div className="studio-pitch-block">
              <div className="studio-eyebrow">
                <Sparkles className="studio-icon-xs" />
                ALL-IN-ONE WUXIA CREATION SUITE
              </div>
              <h3>一念起江湖，所见即所得</h3>
              <p>
                集 3D 实景雕琢、战棋格局编排、强类型脚本扩展与一键热试玩于一体，零门槛打造属于你的原创武侠大世界。
              </p>
            </div>

            <div className="studio-primary-ctas">
              <button
                type="button"
                className="studio-cta-launch"
                data-default=""
                onClick={onLaunchStudio}
              >
                <span className="studio-cta-sheen" aria-hidden="true" />
                <Wand2 className="studio-icon-md" />
                <span className="studio-cta-text">
                  <strong>{activeProjectName ? '继续进入 侠启STUDIO！' : '立即启动 侠启STUDIO！'}</strong>
                  <small>
                    {activeProjectName
                      ? `回到「${activeProjectName}」工作台`
                      : '打开本地工程或进入创作工作台'}
                  </small>
                </span>
                <ArrowRight className="studio-cta-arrow" />
              </button>

              <button
                type="button"
                className="studio-cta-create"
                onClick={onCreateProject}
              >
                <FolderPlus className="studio-icon-sm" />
                <span>新建工程</span>
              </button>
            </div>

            <div className="studio-feature-list" role="tablist" aria-label="侠启STUDIO 核心功能预览">
              {STUDIO_FEATURES.map((feat) => {
                const Icon = feat.icon;
                const isActive = activeFeature === feat.id;
                return (
                  <button
                    key={feat.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`studio-feature-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => handleSelectFeature(feat.id)}
                  >
                    <span className="studio-feature-icon">
                      <Icon className="studio-icon-sm" />
                    </span>
                    <span className="studio-feature-copy">
                      <span className="studio-feature-title-row">
                        <strong>{feat.title}</strong>
                        <em className="studio-feature-badge">{feat.badge}</em>
                      </span>
                      <small>{feat.tagline}</small>
                    </span>
                    {isActive && autoCycle && (
                      <span className="studio-feature-progress" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Interactive Live IDE Preview Stage */}
          <div className="studio-preview-column">
            <div className="studio-ide-frame">
              {/* IDE Top Bar mimicking real EditorShell */}
              <div className="studio-ide-topbar">
                <div className="studio-ide-window-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
                <span className="studio-ide-brand">侠启STUDIO</span>
                <div className="studio-ide-tabs" role="tablist" aria-label="编辑器预览标签">
                  {STUDIO_FEATURES.map((feat) => (
                    <button
                      key={feat.id}
                      type="button"
                      role="tab"
                      aria-selected={activeFeature === feat.id}
                      className={`studio-ide-tab ${activeFeature === feat.id ? 'is-active' : ''}`}
                      onClick={() => handleSelectFeature(feat.id)}
                    >
                      {feat.tabLabel}
                    </button>
                  ))}
                </div>
                <div className="studio-ide-actions">
                  <span className="studio-ide-mini-icon" title="撤销">
                    <Undo2 className="studio-icon-xs" />
                  </span>
                  <span className="studio-ide-mini-icon" title="重做">
                    <Redo2 className="studio-icon-xs" />
                  </span>
                  <button
                    type="button"
                    className="studio-ide-play-pill"
                    onClick={() => handleSelectFeature('publish')}
                    title="预览实时热试玩与发布流程"
                  >
                    <Play className="studio-icon-xs" />
                    实时试玩
                  </button>
                </div>
              </div>

              {/* Dynamic Interactive Preview Viewport */}
              <div className="studio-ide-stage" key={activeFeature}>
                {activeFeature === 'scene' && (
                  <div className="studio-stage-scene">
                    <aside className="studio-stage-sidebar">
                      <div className="studio-panel-label">
                        <Box className="studio-icon-xs" /> 场景层级 · 渡城
                      </div>
                      <div className="studio-hierarchy-list">
                        {SCENE_NODES.map((node) => (
                          <button
                            key={node.id}
                            type="button"
                            className={`studio-hierarchy-item ${selectedNode.id === node.id ? 'is-selected' : ''}`}
                            onClick={() => {
                              setAutoCycle(false);
                              setSelectedSceneNodeId(node.id);
                            }}
                          >
                            <span className="studio-node-dot" />
                            <span>
                              <strong>{node.name}</strong>
                              <small>{node.kind}</small>
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="studio-stage-hint">点击节点体验 3D 变换联动</div>
                    </aside>

                    <div className="studio-3d-viewport">
                      <div className="studio-3d-toolbar">
                        {(
                          [
                            ['translate', '移动 W'],
                            ['rotate', '旋转 E'],
                            ['scale', '缩放 R'],
                            ['brush', '行走刷 B'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            className={gizmoMode === mode ? 'is-active' : ''}
                            onClick={() => {
                              setAutoCycle(false);
                              setGizmoMode(mode);
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {/* Stylized 3D Wuxia Viewport Illustration + Wireframe Grid */}
                      <div className="studio-3d-canvas">
                        <div className="studio-3d-sky" />
                        <div className="studio-3d-grid" />
                        <svg
                          className="studio-3d-art"
                          viewBox="0 0 420 240"
                          fill="none"
                          aria-hidden="true"
                        >
                          {/* Distant ink mountains */}
                          <path
                            d="M0 165 Q65 92 140 138 T290 112 T420 152 L420 240 L0 240 Z"
                            fill="url(#mtnGrad1)"
                          />
                          <path
                            d="M0 185 Q95 130 185 165 T360 135 L420 172 L420 240 L0 240 Z"
                            fill="url(#mtnGrad2)"
                          />
                          {/* Golden moon / sun halo */}
                          <circle cx="332" cy="56" r="24" fill="url(#sunGrad)" opacity="0.82" />
                          {/* Stylized Wuxia Pavilion (飞檐酒楼) */}
                          <g
                            className={`studio-3d-obj ${selectedNode.id === 'inn' ? 'is-focused' : ''}`}
                            transform="translate(185, 76)"
                          >
                            <path d="M-8 30 L42 6 L92 30 Q42 22 -8 30 Z" fill="#d99a45" opacity="0.92" />
                            <path d="M2 52 L42 32 L82 52 Q42 46 2 52 Z" fill="#b7772a" opacity="0.88" />
                            <rect x="14" y="52" width="56" height="40" fill="#2d241c" stroke="#f0b65c" strokeWidth="1.2" />
                            <rect x="33" y="64" width="18" height="28" fill="#f5b858" opacity="0.48" />
                            <circle cx="16" cy="58" r="3" fill="#ff6b4a" />
                            <circle cx="68" cy="58" r="3" fill="#ff6b4a" />
                          </g>
                          {/* Stylized Arched Bridge (青石拱桥) */}
                          <g
                            className={`studio-3d-obj ${selectedNode.id === 'bridge' ? 'is-focused' : ''}`}
                            transform="translate(76, 148)"
                          >
                            <path
                              d="M0 32 Q52 -6 104 32 L96 42 Q52 12 8 42 Z"
                              fill="#577280"
                              stroke="#9bd4e8"
                              strokeWidth="1.1"
                            />
                            <path d="M10 26 Q52 -10 94 26" stroke="#d5eef7" strokeWidth="1" strokeDasharray="4 3" />
                          </g>
                          {/* Hero NPC Marker */}
                          <g
                            className={`studio-3d-obj ${selectedNode.id === 'npc' ? 'is-focused' : ''}`}
                            transform="translate(278, 134)"
                          >
                            <ellipse cx="14" cy="40" rx="14" ry="5" fill="#34d399" opacity="0.32" />
                            <circle cx="14" cy="11" r="6" fill="#f6e6c9" />
                            <path d="M4 38 L14 17 L24 38 Z" fill="#c74636" stroke="#fbbf24" strokeWidth="1" />
                          </g>
                          {/* Walkable Brush Overlay */}
                          {gizmoMode === 'brush' && (
                            <ellipse
                              cx="215"
                              cy="176"
                              rx="78"
                              ry="24"
                              fill="#10b98133"
                              stroke="#34d399"
                              strokeWidth="1.5"
                              strokeDasharray="5 4"
                            />
                          )}
                          <defs>
                            <linearGradient id="mtnGrad1" x1="0" y1="90" x2="0" y2="240" gradientUnits="userSpaceOnUse">
                              <stop offset="0%" stopColor="#3c342b" stopOpacity="0.65" />
                              <stop offset="100%" stopColor="#141210" stopOpacity="0.95" />
                            </linearGradient>
                            <linearGradient id="mtnGrad2" x1="0" y1="125" x2="0" y2="240" gradientUnits="userSpaceOnUse">
                              <stop offset="0%" stopColor="#26201a" stopOpacity="0.82" />
                              <stop offset="100%" stopColor="#0f0d0b" stopOpacity="1" />
                            </linearGradient>
                            <radialGradient id="sunGrad" cx="50%" cy="50%" r="50%">
                              <stop offset="0%" stopColor="#fde68a" />
                              <stop offset="65%" stopColor="#d97706" stopOpacity="0.45" />
                              <stop offset="100%" stopColor="#d97706" stopOpacity="0" />
                            </radialGradient>
                          </defs>
                        </svg>

                        {/* Interactive 3D TransformControls Gizmo */}
                        <div
                          className={`studio-gizmo mode-${gizmoMode}`}
                          style={{ left: selectedNode.gizmoLeft, top: selectedNode.gizmoTop }}
                          aria-hidden="true"
                        >
                          <span className="gizmo-axis gizmo-y">Y</span>
                          <span className="gizmo-axis gizmo-x">X</span>
                          <span className="gizmo-axis gizmo-z">Z</span>
                          <span className="gizmo-ring" />
                          <span className="gizmo-core" />
                        </div>

                        {/* Floating Inspector Overlay */}
                        <div className="studio-inspector-card">
                          <div className="studio-inspector-title">
                            <span>{selectedNode.name}</span>
                            <em>{gizmoMode === 'brush' ? 'NavMesh 笔刷' : 'Transform'}</em>
                          </div>
                          <div className="studio-inspector-coords">
                            <span>
                              <i>X</i> {selectedNode.pos[0].toFixed(1)}
                            </span>
                            <span>
                              <i>Y</i> {selectedNode.pos[1].toFixed(1)}
                            </span>
                            <span>
                              <i>Z</i> {selectedNode.pos[2].toFixed(1)}
                            </span>
                            <span>
                              <i>Rot</i> {selectedNode.rotY}°
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeFeature === 'battle' && (
                  <div className="studio-stage-battle">
                    <div className="studio-battle-toolbar">
                      <span className="studio-panel-label">
                        <Swords className="studio-icon-xs" /> 渡城演武场 · 7×5 战棋沙盘
                      </span>
                      <div className="studio-battle-brushes">
                        {(
                          [
                            ['aoe', '武学范围'],
                            ['ally', '我方站位'],
                            ['enemy', '敌方站位'],
                            ['block', '阻挡地形'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={battleBrush === id ? 'is-active' : ''}
                            onClick={() => {
                              setAutoCycle(false);
                              setBattleBrush(id);
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="studio-battle-board-wrap">
                      <div className="studio-battle-grid" role="grid" aria-label="战棋格子预览">
                        {battleGrid.map((cell, idx) => {
                          const inAoe = isInBattleAoe(idx);
                          const isCenter = idx === battleCenter;
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`studio-battle-cell cell-${cell} ${inAoe ? 'in-aoe' : ''} ${isCenter ? 'is-center' : ''}`}
                              onClick={() => handleBattleCellClick(idx)}
                              title="点击切换格子类型或移动武学范围中心"
                            >
                              {cell === 'ally' && <span>侠</span>}
                              {cell === 'enemy' && <span>敌</span>}
                              {cell === 'block' && <span>石</span>}
                              {cell === 'walk' && isCenter && <span>剑</span>}
                            </button>
                          );
                        })}
                      </div>
                      <div className="studio-battle-legend">
                        <span>
                          <i className="leg-ally" /> 我方出生点
                        </span>
                        <span>
                          <i className="leg-enemy" /> 敌方阵营
                        </span>
                        <span>
                          <i className="leg-aoe" /> 扫叶剑法 · 菱形 2 格 AoE
                        </span>
                        <span>
                          <i className="leg-block" /> 不可通行阻挡
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {activeFeature === 'script' && (
                  <div className="studio-stage-script">
                    <div className="studio-code-pane">
                      <div className="studio-panel-label">
                        <FileCode2 className="studio-icon-xs" /> scripts/index.ts · TypeScript MOD SDK
                      </div>
                      <pre className="studio-code-block">
                        <code>
                          <span className="tok-kw">import</span> {'{ '}
                          <span className="tok-fn">defineMod</span>
                          {' } '}
                          <span className="tok-kw">from</span>{' '}
                          <span className="tok-str">'@jyx3/sdk'</span>;{'\n'}
                          {'\n'}
                          <span className="tok-kw">export default</span>{' '}
                          <span className="tok-fn">defineMod</span>({'{'}
                          {'\n'}
                          {'  '}
                          <span className="tok-fn">setup</span>(sdk) {'{'}
                          {'\n'}
                          {'    '}sdk.<span className="tok-fn">hook</span>(
                          <span className="tok-str">'battle.beforeDamage'</span>, (ctx) =&gt; {'{'}
                          {'\n'}
                          {'      '}
                          <span className="tok-kw">if</span> (ctx.skill.id ==={' '}
                          <span className="tok-str">'dugu_nine'</span>) {'{'}
                          {'\n'}
                          {'        '}ctx.damage = Math.<span className="tok-fn">round</span>(ctx.damage *{' '}
                          <span className="tok-num">1.35</span>);{'\n'}
                          {'        '}ctx.<span className="tok-fn">spawnVfx</span>(
                          <span className="tok-str">'sword_arc_gold'</span>);{'\n'}
                          {'      }'}
                          {'\n'}
                          {'    }'});{'\n'}
                          {'  }'}
                          {'\n'}
                          {'}'});
                        </code>
                      </pre>
                      <div className="studio-intellisense-popup" aria-hidden="true">
                        <div className="is-row is-hl">
                          <strong>sdk.hook</strong>
                          <span>强类型战斗/剧情钩子</span>
                        </div>
                        <div className="is-row">
                          <strong>sdk.on</strong>
                          <span>事件总线订阅</span>
                        </div>
                        <div className="is-row">
                          <strong>sdk.ui.definePanel</strong>
                          <span>自定义江湖面板</span>
                        </div>
                      </div>
                    </div>

                    <div className="studio-graph-pane">
                      <div className="studio-panel-label">
                        <GitBranch className="studio-icon-xs" /> 可视化 EventGraph 剧情流
                      </div>
                      <div className="studio-node-flow">
                        <div className="studio-flow-node tone-trigger">
                          <small>TRIGGER</small>
                          <strong>与风清扬对话</strong>
                        </div>
                        <div className="studio-flow-wire">
                          <i />
                        </div>
                        <div className="studio-flow-node tone-cond">
                          <small>CONDITION</small>
                          <strong>侠义声望 ≥ 50</strong>
                        </div>
                        <div className="studio-flow-wire">
                          <i />
                        </div>
                        <div className="studio-flow-node tone-reward">
                          <small>ACTION</small>
                          <strong>习得「独孤九剑」</strong>
                        </div>
                        <div className="studio-flow-wire">
                          <i />
                        </div>
                        <div className="studio-flow-node tone-battle">
                          <small>BATTLE</small>
                          <strong>开启思过崖切磋</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeFeature === 'data' && (
                  <div className="studio-stage-data">
                    <div className="studio-data-list">
                      <div className="studio-panel-label">
                        <ScrollText className="studio-icon-xs" /> 角色与武学配置表
                        <span className="studio-csv-pill">CSV / ZIP 同步</span>
                      </div>
                      <div className="studio-data-rows">
                        {DATA_ENTITIES.map((ent) => (
                          <button
                            key={ent.id}
                            type="button"
                            className={`studio-data-row ${selectedEntity.id === ent.id ? 'is-selected' : ''}`}
                            onClick={() => {
                              setAutoCycle(false);
                              setSelectedEntityId(ent.id);
                            }}
                          >
                            <div>
                              <strong>{ent.name}</strong>
                              <small>{ent.category}</small>
                            </div>
                            <span className="studio-data-tag">{ent.tag}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="studio-data-inspector">
                      <div className="studio-data-card-head">
                        <div>
                          <h4>{selectedEntity.name}</h4>
                          <small>{selectedEntity.category} · {selectedEntity.tag}</small>
                        </div>
                        <span className="studio-vfx-chip">
                          <Sparkles className="studio-icon-xs" />
                          {selectedEntity.vfx}
                        </span>
                      </div>

                      <div className="studio-stat-bars">
                        {(
                          [
                            ['气血上限', selectedEntity.hp, 'bar-hp'],
                            ['内力修为', selectedEntity.mp, 'bar-mp'],
                            ['御剑造诣', selectedEntity.sword, 'bar-sword'],
                            ['轻功身法', selectedEntity.qinggong, 'bar-qg'],
                          ] as const
                        ).map(([label, val, cls]) => (
                          <div className="studio-stat-row" key={label}>
                            <span>{label}</span>
                            <div className="studio-stat-track">
                              <div className={`studio-stat-fill ${cls}`} style={{ width: `${val}%` }} />
                            </div>
                            <b>{val}</b>
                          </div>
                        ))}
                      </div>

                      <p className="studio-data-summary">{selectedEntity.summary}</p>
                    </div>
                  </div>
                )}

                {activeFeature === 'publish' && (
                  <div className="studio-stage-publish">
                    <div className="studio-tree-pane">
                      <div className="studio-panel-label">
                        <FolderCode className="studio-icon-xs" /> AI 友好多文件本地工程
                      </div>
                      <ul className="studio-file-tree">
                        <li className="is-dir">local-mods/jianghu-new/</li>
                        <li className="is-highlight">
                          <span>AGENTS.md</span>
                          <em>自动生成 AI 创作指南</em>
                        </li>
                        <li>
                          <span>mod.manifest.json</span>
                          <em>工程清单与入口配置</em>
                        </li>
                        <li>
                          <span>scenes/ducheng.scene.json</span>
                          <em>独立 3D 场景文件</em>
                        </li>
                        <li>
                          <span>scripts/index.ts</span>
                          <em>热编译 TypeScript 脚本</em>
                        </li>
                        <li>
                          <span>data/*.json &amp; assets/</span>
                          <em>配置表与自定义资源</em>
                        </li>
                      </ul>
                    </div>

                    <div className="studio-pipeline-cards">
                      <div className="studio-pipe-card tone-ok">
                        <CheckCircle2 className="studio-icon-sm" />
                        <div>
                          <strong>Zod Schema 实时校验通过</strong>
                          <small>0 阻塞错误 · 自动检测断链场景、缺失立绘与脚本语法</small>
                        </div>
                      </div>
                      <div className="studio-pipe-card tone-play">
                        <Play className="studio-icon-sm" />
                        <div>
                          <strong>编辑器内秒级热试玩</strong>
                          <small>点击「实时试玩」零重启进入实机，返回无缝保留编辑草稿</small>
                        </div>
                      </div>
                      <div className="studio-pipe-card tone-upload">
                        <UploadCloud className="studio-icon-sm" />
                        <div>
                          <strong>Steam 创意工坊 &amp; 开源单包分发</strong>
                          <small>支持一键上传/更新 Steam 创意工坊，或导出 .jyx3mod.json 分享</small>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* IDE Bottom Status Bar */}
              <div className="studio-ide-statusbar">
                <span>Three.js 0.174 WebGL2</span>
                <span>TypeScript 5 SDK</span>
                <span>Dockable 多屏布局</span>
                <span>全模块 Undo / Redo</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Toolbelt: All Existing Creation Utilities */}
        <footer className="studio-utility-dock" aria-label="快捷制作工具栏">
          <span className="studio-dock-label">创作工具箱</span>
          <div className="studio-dock-actions">
            <button type="button" className="studio-dock-btn" onClick={onOpenAssets}>
              <Layers className="studio-icon-sm" />
              <span>资产中心</span>
            </button>

            <button type="button" className="studio-dock-btn" onClick={onOpenSources}>
              <Database className="studio-icon-sm" />
              <span>数据源 ({activeSourceCount})</span>
              {hasSourceError && <em className="studio-dock-warn">异常</em>}
            </button>

            <label tabIndex={0} role="button" className="studio-dock-btn">
              <FileUp className="studio-icon-sm" />
              <span>导入 MOD</span>
              <input
                type="file"
                accept=".json"
                onChange={onImportModFile}
                className="hidden"
              />
            </label>

            {currentItem && canEditCurrent && (
              <button
                type="button"
                className="studio-dock-btn studio-dock-btn-accent"
                onClick={onEditCurrent}
                title={`在 侠启STUDIO 中编辑《${currentItem.entry.name}》`}
              >
                <PenLine className="studio-icon-sm" />
                <span>编辑当前作品</span>
              </button>
            )}

            {currentItem && canDeleteCurrent && (
              <button
                type="button"
                className="studio-dock-btn studio-dock-btn-danger"
                onClick={onDeleteCurrent}
                title={`删除本地工程《${currentItem.entry.name}》`}
              >
                <Trash2 className="studio-icon-sm" />
                <span>删除当前工程</span>
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
};
