import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { setActiveGameRenderer } from '../../platform/activeGameRenderer';
import {
  Hammer,
  Backpack,
  Compass,
  MapPin,
  Ship,
  MessagesSquare,
  Eye,
  LockKeyhole,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { KeyHint, Back, Thumbstick } from './controls/Controls';
import { useControls } from './controls/controlStore';
import { useCommands, usePadAxes } from './controls/navigation';
import { Portrait, Meter, renderRichWuxiaText } from './Ink';
import './world.css';
import { useTactics } from './useTactics';
import {
  toLuaArray,
  type MainHudCornerWidget,
  type MainHudExtraButton,
  type MainHudExtraData,
  type MainHudExtraLine,
  type MainHudMinimapMarker,
  type MainHudMinimapSpec,
  type MainHudPartyCard,
} from '../../core/extensions/coreHookTypes';
import { getRuntimeAssetContextVersion, useResolvedAsset } from '../../assets/assetResolver';
import type { SceneDef } from '../../core/schema/modSchema';
import { expNeededForLevel } from '../../core/rpg/roleLogic';
import { SceneRenderer, type GraphicsQuality, type RendererCallbacks } from '../../engine/SceneRenderer';
import { invalidateModelAssetCache, primeSceneRequests } from '../../engine/core/AssetCache';
import { loadJyx2MotionBank } from '../../engine/character/Jyx2MotionBank';
import { canPreloadScene } from '../../platform/modLoadMode';
import { copyTextToClipboard } from '../../platform/clipboard';
import { setActiveModAssetContext } from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useMediaStore } from '../../store/mediaStore';
import { BattleHUD } from './BattleHUD';
import { CustomModPanelModal } from './CustomModPanelModal';
import { VideoOverlay } from './VideoOverlay';
import { useModHotkeys } from './useModHotkeys';
import { getPartyLeader } from '../../core/rpg/partyOrder';
import { ScreenLabelsLayer, createScreenLabelFeed } from './ScreenLabelsLayer';
import { hotkeyForAction, readHotkeyOverrides } from '../../core/extensions/modUiInput';
import { isBattleVfxEnabledForMod } from '../../engine/battle/battleVfxSwitch';
import { GameLoadingScreen } from './GameLoadingScreen';
import {
  BagModal,
  BattleSelectRoleModal,
  CastrationConfirmModal,
  DialogueModal,
  EndingModal,
  GameOverModal,
  OwnerTransferConfirmModal,
  ShopModal,
  SystemModal,
  TeamModal,
} from './GameModals';
import type { BoatPromptInfo, EngineRenderIssue } from '../../engine/core/types';
import { t as tr, tMod } from '../../core/i18n';
import { sceneEntryBlock } from '../../core/rpg/sceneEntry';
import { useLocale } from '../common/useI18n';
import { APP_META } from '../../core/meta/appMeta';

function HudResolvedImg({
  src,
  alt,
  className,
  style,
}: {
  src?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { url, pending } = useResolvedAsset(src);
  if (pending || !url) return null;
  return <img src={url} alt={alt} className={className} style={style} draggable={false} />;
}

function HudMinimapView({
  spec,
  onClick,
}: {
  spec: MainHudMinimapSpec;
  onClick?: () => void;
}) {
  const w = Math.max(48, Math.min(260, Math.round(spec.width ?? 96)));
  const h = Math.max(48, Math.min(260, Math.round(spec.height ?? 96)));
  const markers = toLuaArray<MainHudMinimapMarker>(spec.markers);
  return (
    <button
      type="button"
      className="world-minimap"
      style={{ width: w, height: h }}
      title={spec.hint ? tMod(spec.hint) : spec.title ? tMod(spec.title) : undefined}
      onClick={onClick}
    >
      <HudResolvedImg src={spec.image} alt={spec.title ? tMod(spec.title) : 'minimap'} className="world-minimap-bg" />
      {markers.map((m, i) => {
        const left = `${Math.max(0, Math.min(1, Number(m.x) || 0)) * 100}%`;
        const top = `${Math.max(0, Math.min(1, Number(m.y) || 0)) * 100}%`;
        const rot = Number.isFinite(m.rotY) ? ` rotate(${m.rotY}deg)` : '';
        return m.image ? (
          <HudResolvedImg
            key={i}
            src={m.image}
            alt={m.label ? tMod(m.label) : ''}
            className="world-minimap-marker-img"
            style={{ left, top, transform: `translate(-50%, -50%)${rot}` }}
          />
        ) : (
          <span
            key={i}
            className="world-minimap-marker-dot"
            title={m.label ? tMod(m.label) : undefined}
            style={{ left, top, backgroundColor: m.color || '#f5c451' }}
          />
        );
      })}
      {spec.badge && <span className="world-minimap-badge">{tMod(spec.badge)}</span>}
      {spec.title && <span className="world-minimap-title">{tMod(spec.title)}</span>}
    </button>
  );
}

interface FloatingPopup {
  id: string;
  x: number;
  y: number;
  text: string;
  tone: 'damage' | 'heal' | 'poison' | 'info' | 'skill' | 'hurt' | 'mp' | 'item';
  color?: string;
  scale?: number;
}

type EventItemTarget = { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string };

const WuxiaScrollMapIcon: React.FC = () => { useLocale(); return (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="2.2" y="4.2" width="2.4" height="11.6" rx="1" />
    <rect x="15.4" y="4.2" width="2.4" height="11.6" rx="1" />
    <path d="M4.6 5.6h10.8M4.6 14.4h10.8" />
    <path d="M6.4 12.2l2.3-3.4 2.1 2.4 1.3-1.7 1.6 2.7" />
  </svg>
); };

const WuxiaSwordIcon: React.FC = () => { useLocale(); return (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M16.8 3.2L15.6 7l-6.3 6.3-2.6-2.6L13 4.4l3.8-1.2z" />
    <path d="M9.7 10.3L14.6 5.4" />
    <path d="M5.3 9.7l5 5" />
    <path d="M6.5 13.5l-2.1 2.1" />
    <circle cx="3.5" cy="16.5" r="1.15" />
  </svg>
); };

const WuxiaPouchIcon: React.FC = () => { useLocale(); return (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M7.2 3.2l1.2 2.6h3.2l1.2-2.6" />
    <path d="M6.6 6.8h6.8" />
    <path d="M7.2 6.8C4.8 8.3 3.9 11.1 4.5 13.9c.5 2 2.4 3 5.5 3s5-1 5.5-3c.6-2.8-.3-5.6-2.7-7.1" />
    <path d="M10 9.6l1.7 1.7-1.7 1.7-1.7-1.7z" />
  </svg>
); };

const WuxiaSealMenuIcon: React.FC = () => { useLocale(); return (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6 2.8h8l3.2 3.2v8L14 17.2H6L2.8 14V6L6 2.8z" />
    <path d="M10 6.4l3.6 3.6-3.6 3.6L6.4 10 10 6.4z" />
    <path d="M10 2.8v2.2M10 15v2.2M2.8 10h2.2M15 10h2.2" />
  </svg>
); };

const EventTraceHudBadge: React.FC = () => {
  useLocale();
  const enabled = useGameStore((s) => s.eventTraceEnabled);
  const stack = useGameStore((s) => s.activeEventStack);
  const last = useGameStore((s) => s.lastEventTrace);
  if (!enabled) return null;
  const active = stack.length > 0 ? stack[stack.length - 1] : null;
  const fmt = (entry: NonNullable<typeof active>) => {
    const core = entry.scriptKey
      ? `${entry.id} (${entry.scriptKey}${entry.exportName ? `#${entry.exportName}` : ''})`
      : entry.id;
    const extras: string[] = [];
    if (entry.sceneId) extras.push(tr('场景 {id}', { id: entry.sceneId }));
    if (entry.eventIndex !== undefined) extras.push(tr('槽位 {id}', { id: entry.eventIndex }));
    return extras.length ? `${core} · ${extras.join(' · ')}` : core;
  };
  return (
    <div
      data-testid="event-trace-hud"
      style={{ left: 'max(12px, var(--safe-l, 0px))', top: 'max(12px, var(--safe-t, 0px))' }}
      className="pointer-events-none fixed z-[75] max-w-[min(92cqw,540px)] rounded-md border border-amber-400/50 bg-stone-950/85 px-2.5 py-1 font-mono text-[11px] leading-snug text-amber-100 shadow-lg backdrop-blur-sm"
    >
      {active ? (
        <span>
          <span className="text-emerald-300">{tr('当前脚本：')}</span>
          {fmt(active)}
          {stack.length > 1 && <span className="ml-1.5 text-stone-400">({stack.length})</span>}
        </span>
      ) : (
        <span className="text-stone-300">
          {tr('最近脚本：')}
          {last ? fmt(last) : tr('暂无')}
        </span>
      )}
    </div>
  );
};

// World-map movement can update the store every frame. Only the compass needs integer steps.
function PlayerCoordinates() {
  const x = useGameStore((s) => Math.floor(s.runtime?.playerPos.x ?? 0));
  const z = useGameStore((s) => Math.floor(s.runtime?.playerPos.z ?? 0));
  return <>{z}, {x}</>;
}

let opening: { scene: SceneDef; renderer: SceneRenderer; revision: number } | undefined;

// Browsing the title never creates a renderer. During role creation a desktop
// can prepare the static map on the same WebGL context the game will use.
export function primeStartingScene(): (() => void) | undefined {
  const { activeMod, activeModOrigin, appMode, returnToEditorAfterTest, graphicsQuality, automaticGraphics } = useGameStore.getState();
  if (appMode !== 'title' || returnToEditorAfterTest || !canPreloadScene()) return;
  const scene = activeMod.scenes.find(s => s.id === activeMod.startSceneId);
  if (!scene || scene.variants) return;
  // Direct launches can reach the title before a store binding has been set.
  // Match the gameplay context now so mounting it won't flush the primed map.
  setActiveModAssetContext(activeModOrigin?.binding ?? null, activeMod.meta.id);
  if (!primeSceneRequests(scene.sceneGltfUrl, scene.sceneMetaUrl)) return;
  void loadJyx2MotionBank();
  const revision = getRuntimeAssetContextVersion();
  // Let the name input paint and receive focus first.
  let prepared: typeof opening;
  const timer = window.setTimeout(() => {
    if (opening || revision !== getRuntimeAssetContextVersion() || useGameStore.getState().appMode !== 'title') return;
    try {
      const protagonist = activeMod.characters.find(c => c.id === activeMod.protagonistId);
      const renderer = SceneRenderer.prepareStart(scene, graphicsQuality, automaticGraphics, protagonist?.gltfUrl);
      if (renderer) opening = prepared = { scene, renderer, revision };
    } catch {
      // The normal mount handles WebGL initialization errors.
    }
  }, 180);
  return () => {
    window.clearTimeout(timer);
    const release = () => {
      if (!prepared || opening !== prepared) return;
      opening = undefined;
      prepared.renderer.dispose();
    };
    // The title unmounts just before GamePlayView's mount effect.
    if (useGameStore.getState().appMode === 'playing') window.setTimeout(release, 0);
    else release();
  };
}

function mountRenderer(scene: SceneDef | undefined, el: HTMLElement, callbacks: RendererCallbacks, quality: GraphicsQuality) {
  const prepared = opening;
  opening = undefined;
  if (prepared) {
    try {
      if (prepared.scene === scene && prepared.revision === getRuntimeAssetContextVersion() &&
          prepared.renderer.activateStart(el, callbacks)) return prepared.renderer;
    } catch {
      // A detached WebGL context may have been lost during role creation.
    }
    prepared.renderer.dispose();
  }
  return new SceneRenderer(el, callbacks, quality);
}

export const GamePlayView: React.FC = () => {
  useLocale();
  useModHotkeys();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const consoleKeyRef = useRef<() => void>(() => {});
  const tactics = useTactics(rendererRef, () => consoleKeyRef.current());

  const {
    activeMod,
    activeModOrigin,
    battle,
    activeBattleDef,
    dialogue,
    activeShopId,
    activeCustomPanel,
    ending,
    gameOver,
    pendingBattleSelect,
    pendingScriptTrust,
    pendingEnginePermission,
    pendingOwnerTransfer,
    pendingCastration,
    battleResultSummary,
    isEventRunning,
    isEventBlockingInput,
    isTimelineActive,
    cutsceneWaitActive,
    cutsceneQueue,
    battleSpeed,
    battleCameraFollow,
    interactTargetNameMode,
    pendingVfx,
    battlePopupDelayMs,
    battleStanceCue,
    battleSnapCue,
    battleUnitClipCue,
    lastMovePath,
    graphicsQuality,
    automaticGraphics,
    viewportMode,
    screenDark,
    screenVignette,
    screenRedFlash,
    returnToEditorAfterTest,
    modExtensionRuntime,
    toasts,
    pushToast,
    invokeCustomLuaApi,
    updatePlayerPos,
    setWorldBoatState,
    ackCutsceneCommands,
    resolveCutsceneCommand,
    skipCutsceneWait,
    interactWithTarget,
    triggerSceneEventById,
    teleportToScene,
    notifyBattleVisualReady,
    returnToEditor,
  } = useGameStore(useShallow(({ runtime: _runtime, ...state }) => state));

  // Movement still publishes every precise position to saves, scripts and interaction checks.
  // Keep the rest of the HUD stable when only that position changes.
  const runtime = useGameStore(useShallow((s) => {
    if (!s.runtime) return null;
    const { playerPos: _playerPos, ...state } = s.runtime;
    return state;
  }));

  // Per-frame label updates go to their own layer instead of re-rendering this whole view.
  const [labelFeed] = useState(createScreenLabelFeed);
  /** Bumped by `MainHudExtraData.refreshMs` so the MOD HUD hook is queried again. */
  const [, setHudTick] = useState(0);
  const hudRefreshMsRef = useRef(0);
  const [popups, setPopups] = useState<FloatingPopup[]>([]);
  const [nearTarget, setNearTarget] = useState<{
    kind: 'npc' | 'chest' | 'portal' | 'trigger';
    id: string;
    label: string;
    hasInteractive?: boolean;
    hasUseItem?: boolean;
  } | null>(null);
  const [boatPrompt, setBoatPrompt] = useState<BoatPromptInfo | null>(null);
  // Keep the intended recipient stable while the player chooses an item.
  const [modal, setModal] = useState<
    'none' | 'team' | 'bag' | 'system' | 'console' | 'map' | EventItemTarget
  >('none');
  // Party member a portrait click opened the team panel on.
  const [teamFocusId, setTeamFocusId] = useState<string | undefined>(undefined);
  // `sdk.ui.openBag(...)`: (re)open the plain bag; BagModal reads the request's tab / sub-tab.
  const bagRequestSeq = useGameStore((s) => s.bagRequest?.seq ?? 0);
  useEffect(() => {
    if (!bagRequestSeq) return;
    setModal('none');
    const raf = requestAnimationFrame(() => setModal('bag'));
    return () => cancelAnimationFrame(raf);
  }, [bagRequestSeq]);
  const [mapQuery, setMapQuery] = useState('');
  const [sceneLoading, setSceneLoading] = useState(false);
  const [battleLoading, setBattleLoading] = useState(false);
  const [readySceneKey, setReadySceneKey] = useState<string | null>(null);
  const [readyBattleKey, setReadyBattleKey] = useState<string | null>(null);
  const [renderIssue, setRenderIssue] = useState<EngineRenderIssue | null>(null);
  const [engineRetrySeq, setEngineRetrySeq] = useState(0);
  const activeSceneKeyRef = useRef<string | null>(null);
  const activeBattleKeyRef = useRef<string | null>(null);
  const lastLoadedBattleKeyRef = useRef<string | null>(null);
  const wasInBattleRef = useRef(false);
  const lastVfxKeyRef = useRef<number>(0);
  const lastMovePathKeyRef = useRef<number>(0);
  const lastStanceKeyRef = useRef<number>(0);
  const lastSnapKeyRef = useRef<number>(0);
  const lastClipKeyRef = useRef<number>(0);
  const lastPopupSigRef = useRef<string>('');
  const battlePopupTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const popupSeqRef = useRef(0);

  const callbacksRef = useRef({
    updatePlayerPos,
    setWorldBoatState,
    resolveCutsceneCommand,
    interactWithTarget,
    triggerSceneEventById,
    notifyBattleVisualReady,
    tactics,
  });
  callbacksRef.current = {
    updatePlayerPos,
    setWorldBoatState,
    resolveCutsceneCommand,
    interactWithTarget,
    triggerSceneEventById,
    notifyBattleVisualReady,
    tactics,
  };

  // Runs after every render: (re)starts the HUD refresh timer when `refreshMs` changes.
  const hudTimerRef = useRef<{ ms: number; id: number | null }>({ ms: 0, id: null });
  useEffect(() => {
    const ms = hudRefreshMsRef.current;
    const timer = hudTimerRef.current;
    if (ms === timer.ms) return;
    if (timer.id !== null) window.clearInterval(timer.id);
    timer.ms = ms;
    timer.id = ms ? window.setInterval(() => setHudTick((n) => (n + 1) % 1_000_000), ms) : null;
  });
  useEffect(
    () => () => {
      if (hudTimerRef.current.id !== null) window.clearInterval(hudTimerRef.current.id);
    },
    []
  );

  const editorActiveProject = useEditorStore((s) => s.activeProject);

  useEffect(() => {
    const effectiveBinding = returnToEditorAfterTest
      ? (editorActiveProject ?? activeModOrigin?.binding ?? null)
      : (activeModOrigin?.binding ?? null);
    setActiveModAssetContext(effectiveBinding, activeMod.meta.id);
  }, [returnToEditorAfterTest, editorActiveProject, activeModOrigin, activeMod.meta.id]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    primeSceneRequests(effectiveScene?.sceneGltfUrl, effectiveScene?.sceneMetaUrl);
    void loadJyx2MotionBank();
    let renderer: SceneRenderer;
    try {
      renderer = mountRenderer(
        effectiveScene,
        el,
        {
          onPlayerMove: (pos) => callbacksRef.current.updatePlayerPos(pos),
          // Fires every ~80 ms; keep the previous object when nothing changed so the HUD doesn't re-render (that made walking feel laggy while a 对话 prompt was up).
          onNearInteractable: (target) =>
            setNearTarget((prev) =>
              prev && target && prev.kind === target.kind && prev.id === target.id && prev.label === target.label &&
              prev.hasInteractive === target.hasInteractive && prev.hasUseItem === target.hasUseItem
                ? prev
                : target
            ),
          onBoatPrompt: (prompt) => setBoatPrompt(prompt),
          onBoatStateChange: (boat) => callbacksRef.current.setWorldBoatState(boat),
          onCutsceneDone: (cmdId) => callbacksRef.current.resolveCutsceneCommand(cmdId),
          onInteractClick: (target) => {
            const st = useGameStore.getState();
            const sc = st.getCurrentScene();
            if (st.runtime && sc && (target.kind === 'npc' || target.kind === 'chest' || target.kind === 'trigger')) {
              const list = target.kind === 'npc' ? sc.npcs : target.kind === 'chest' ? sc.chests : sc.triggers;
              const ent = list.find((e) => e.id === target.id);
              if (ent && ent.eventIndex !== undefined) {
                const ov = st.runtime.eventOverrides[`${sc.id}:${ent.eventIndex}`];
                const ev1 = ov?.interactiveEventId ?? (target.kind === 'trigger' ? undefined : ent.eventId);
                const ev2 = ov?.useItemEventId ?? ('useItemEventId' in ent ? ent.useItemEventId : undefined);
                const hasInt = Boolean(ev1 && ev1 !== '-1' && ev1 !== 'lua:-1');
                const hasUse = Boolean(ev2 && ev2 !== '-1' && ev2 !== 'lua:-1');
                if (!hasInt && hasUse) {
                  const lbl =
                    'displayName' in ent && ent.displayName
                      ? ent.displayName
                      : 'name' in ent && ent.name
                        ? ent.name
                        : target.id;
                  setNearTarget({
                    kind: target.kind,
                    id: target.id,
                    label: String(lbl),
                    hasInteractive: false,
                    hasUseItem: true,
                  });
                  setModal(target);
                  return;
                }
              }
            }
            setNearTarget(null);
            void callbacksRef.current.interactWithTarget(target);
          },
          onTriggerEnter: (trigId) => {
            const st = useGameStore.getState();
            if (!st.runtime || st.isEventRunning || st.battle) return false;
            void callbacksRef.current.triggerSceneEventById(trigId);
            return true;
          },
          onBattleCellHover: (coord) => callbacksRef.current.tactics.hover(coord),
          onBattleCellClick: (coord, source) => callbacksRef.current.tactics.click(coord, source),
          onBattleRightClick: () => callbacksRef.current.tactics.cancel(),
          onScreenLabels: (next) => labelFeed.set(next),
          onSceneLoading: (loading) => {
            setSceneLoading(loading);
            if (!loading && activeSceneKeyRef.current && !activeBattleKeyRef.current) {
              setReadySceneKey(activeSceneKeyRef.current);
            }
          },
          onBattleLoading: (loading, battleSessionKey) => {
            setBattleLoading(loading);
            if (!loading && battleSessionKey) {
              setReadyBattleKey(battleSessionKey);
              callbacksRef.current.notifyBattleVisualReady(battleSessionKey);
            }
          },
          onRenderIssue: (issue) => setRenderIssue(issue),
        },
        useGameStore.getState().graphicsQuality
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? 'WebGL unavailable');
      setRenderIssue({
        kind: 'webgl-init',
        severity: 'error',
        sceneId: effectiveScene?.id,
        sceneName: effectiveScene?.name,
        detail: `${msg}\nUA: ${typeof navigator !== 'undefined' ? navigator.userAgent : ''}`,
      });
      return;
    }

    setRenderIssue((prev) => (prev?.kind === 'webgl-init' ? null : prev));
    rendererRef.current = renderer;
    setActiveGameRenderer(renderer);
    renderer.setViewportMode(useGameStore.getState().viewportMode);
    renderer.setBattleCameraFollow(useGameStore.getState().battleCameraFollow);
    renderer.setDefaultRun(useControls.getState().prefs.defaultRun);
    return () => {
      setActiveGameRenderer(null);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [engineRetrySeq]);

  useEffect(() => {
    const engine = rendererRef.current;
    if (!engine) return;
    const level = engine.configureGraphicsBudget(graphicsQuality, automaticGraphics);
    engine.setGraphicsQuality(level);
    if (level !== graphicsQuality) useGameStore.setState({ graphicsQuality: level });
  }, [graphicsQuality, automaticGraphics]);

  useEffect(() => {
    const engine = rendererRef.current;
    if (!engine || !automaticGraphics) return;
    engine.watchAutomaticQuality(level => {
      if (useGameStore.getState().automaticGraphics) useGameStore.setState({ graphicsQuality: level });
    }, battle ? battleLoading : sceneLoading);
    return () => engine.watchAutomaticQuality();
  }, [automaticGraphics, Boolean(battle), battleLoading, sceneLoading]);

  useEffect(() => {
    rendererRef.current?.setViewportMode(viewportMode);
  }, [viewportMode]);

  useEffect(() => {
    rendererRef.current?.setBattleSpeed(battleSpeed);
  }, [battleSpeed]);

  useEffect(() => {
    rendererRef.current?.setBattleCameraFollow(battleCameraFollow);
  }, [battleCameraFollow]);
  const defaultRun = useControls((s) => s.prefs.defaultRun);
  useEffect(() => {
    rendererRef.current?.setDefaultRun(defaultRun);
  }, [defaultRun]);
  // A battle may pin its camera to the arena framing (`BattleDef.fixedCamera`).
  const battleFixedCamera = useGameStore((s) => Boolean(s.battle && s.activeBattleDef?.fixedCamera));
  useEffect(() => {
    rendererRef.current?.setBattleCameraFixed(battleFixedCamera);
  }, [battleFixedCamera]);

  useEffect(() => {
    return () => {
      for (const t of battlePopupTimersRef.current) clearTimeout(t);
      battlePopupTimersRef.current.clear();
    };
  }, []);

  const currentScene = activeMod.scenes.find((s) => s.id === runtime?.sceneId);
  const sceneWeather = useGameStore((s) => s.sceneWeather);
  const rawSceneVariant =
    sceneWeather &&
    sceneWeather.modId === activeMod.meta.id &&
    typeof sceneWeather.weather?.sceneVariant === 'string'
      ? sceneWeather.weather.sceneVariant
      : '';
  const desiredSceneVariant =
    rawSceneVariant && currentScene?.variants?.[rawSceneVariant] ? rawSceneVariant : '';
  const variantSwapBusy = Boolean(battle || isEventRunning || isTimelineActive || cutsceneWaitActive);
  const [appliedVariantState, setAppliedVariantState] = useState<{
    sceneId: string;
    variant: string;
  }>({
    sceneId: currentScene?.id ?? '',
    variant: desiredSceneVariant,
  });
  useEffect(() => {
    const sid = currentScene?.id ?? '';
    if (!sid) return;
    if (appliedVariantState.sceneId !== sid) {
      setAppliedVariantState({ sceneId: sid, variant: desiredSceneVariant });
    } else if (!variantSwapBusy && appliedVariantState.variant !== desiredSceneVariant) {
      setAppliedVariantState({ sceneId: sid, variant: desiredSceneVariant });
    }
  }, [
    currentScene?.id,
    desiredSceneVariant,
    variantSwapBusy,
    appliedVariantState.sceneId,
    appliedVariantState.variant,
  ]);
  const activeSceneVariant =
    appliedVariantState.sceneId === (currentScene?.id ?? '')
      ? appliedVariantState.variant
      : desiredSceneVariant;
  const effectiveScene = useMemo(() => {
    if (!currentScene) return undefined;
    const v = activeSceneVariant ? currentScene.variants?.[activeSceneVariant] : undefined;
    if (!v) return currentScene;
    return {
      ...currentScene,
      ...(v.sceneGltfUrl ? { sceneGltfUrl: v.sceneGltfUrl } : {}),
      ...(v.sceneMetaUrl ? { sceneMetaUrl: v.sceneMetaUrl } : {}),
      ...(v.theme ? { theme: v.theme } : {}),
      ...(v.ambientColor ? { ambientColor: v.ambientColor } : {}),
      ...(v.fogColor ? { fogColor: v.fogColor } : {}),
      ...(v.atmosphere
        ? { atmosphere: { ...(currentScene.atmosphere ?? {}), ...v.atmosphere } }
        : {}),
    };
  }, [currentScene, activeSceneVariant]);

  const currentSceneKey = currentScene ? `${activeMod.meta.id}:${currentScene.id}` : null;
  const currentBattleSessionKey = battle ? `${battle.battleId}:${battle.sessionId ?? 0}` : null;
  activeSceneKeyRef.current = currentSceneKey;
  activeBattleKeyRef.current = currentBattleSessionKey;
  const lastLoadedSceneKeyRef = useRef<string | null>(null);

  const battleDefForCurtain = battle
    ? (activeBattleDef ?? activeMod.battles.find((b) => b.id === battle.battleId))
    : undefined;
  const battleSceneForCurtain = battleDefForCurtain
    ? activeMod.scenes.find((s) => s.id === battleDefForCurtain.sceneId)
    : undefined;
  const effectiveBattleGltfForCurtain =
    battleDefForCurtain?.battleSceneGltfUrl ??
    (battleSceneForCurtain?.isBattleScene ? battleSceneForCurtain.sceneGltfUrl : undefined);
  const needsBattleCurtain = Boolean(
    battle &&
      effectiveBattleGltfForCurtain &&
      currentBattleSessionKey &&
      readyBattleKey !== currentBattleSessionKey
  );
  const needsSceneCurtain = Boolean(
    !battle && currentScene?.sceneGltfUrl && currentSceneKey && readySceneKey !== currentSceneKey
  );
  const showLoadingCurtain = battle
    ? battleLoading || needsBattleCurtain
    : sceneLoading || needsSceneCurtain;

  const needsPosition = showLoadingCurtain ||
    (!battle && modExtensionRuntime?.hasHook('ui.getMainHudExtra')) ||
    modExtensionRuntime?.hasHook('ui.getLoadingScreen');
  const liveRuntime = useGameStore((s) => needsPosition ? s.runtime : null);

  const handleToggleBoat = () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const wasOnBoat = renderer.isOnBoat();
    const ok = renderer.toggleBoat();
    if (wasOnBoat && !ok) {
      pushToast(tr('此处不能靠岸！'), 'warn');
    }
  };

  const device = useControls((s) => s.device);
  const lastInput = useControls((s) => s.lastInput);
  const leftHanded = useControls((s) => s.prefs.leftHanded);
  const stickSize = useControls((s) => s.prefs.stickSize);
  const saveLoadSeq = useGameStore((s) => s.saveLoadSeq);
  const pendingSaveLoadLabel = useGameStore((s) => s.pendingSaveLoadLabel);
  const lastLoadedSaveSeqRef = useRef<number>(saveLoadSeq);

  useEffect(() => {
    if (!pendingSaveLoadLabel) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        useGameStore.getState().setPendingSaveLoad(null);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [pendingSaveLoadLabel, saveLoadSeq, readySceneKey, showLoadingCurtain]);
  const [browse, setBrowse] = useState(false);
  const [worldMoreCollapsed, setWorldMoreCollapsed] = useState(() => {
    try {
      return localStorage.getItem('jyx3_world_more_collapsed_v1') === '1';
    } catch {
      return false;
    }
  });
  const toggleWorldMore = () => {
    setWorldMoreCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('jyx3_world_more_collapsed_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [battleDialog, setBattleDialog] = useState(false);
  const [sceneBanner, setSceneBanner] = useState<{
    key: string;
    title: string;
  } | null>(null);
  const lastAnnouncedSceneKeyRef = useRef<string | null>(null);
  const sceneBannerSeqRef = useRef(0);
  const padMoved = useRef(false);
  const touchInput = useRef({ x: 0, y: 0 });
  const canExplore =
    !battle &&
    !isEventBlockingInput &&
    !isTimelineActive &&
    !activeShopId &&
    !dialogue &&
    !ending &&
    !gameOver &&
    !pendingBattleSelect &&
    !pendingOwnerTransfer &&
    !pendingCastration &&
    !activeCustomPanel &&
    !pendingScriptTrust &&
    !pendingEnginePermission &&
    !cutsceneWaitActive &&
    !showLoadingCurtain &&
    !screenDark &&
    modal === 'none';

  const nearbyPortal = canExplore && nearTarget?.kind === 'portal' ? nearTarget.id : undefined;
  useEffect(() => {
    if (!nearbyPortal || !currentScene) return;
    const portal = currentScene.portals.find(p => p.id === nearbyPortal);
    const destination = portal && activeMod.scenes.find(s => s.id === portal.targetSceneId);
    if (!portal || !destination) return;
    // Passing through a trigger briefly must not start speculative downloads.
    const timer = window.setTimeout(() => {
      const current = useGameStore.getState().runtime;
      if (current?.sceneId !== currentScene.id || (portal.requiredFlag && !current.flags[portal.requiredFlag]) ||
          sceneEntryBlock(destination, portal.enterCondition, current)) return;
      rendererRef.current?.primePortal(destination, portal.targetSpawn);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [nearbyPortal, currentScene, activeMod]);

  useEffect(() => {
    if (!canExplore || lastInput === 'touch' || lastInput === 'mouse') setBrowse(false);
  }, [canExplore, lastInput]);
  useEffect(() => {
    if (!battle) setBattleDialog(false);
  }, [!!battle]);

  const partyLeader = getPartyLeader(runtime?.party, activeMod.protagonistId);
  const leadNameForScene = partyLeader?.name ? tMod(partyLeader.name) : tr('小虾米');
  const resolvedSceneTitle = currentScene
    ? currentScene.id === '70' || currentScene.name === '小虾米居'
      ? tr('{leadNameForScene}居', { leadNameForScene })
      : tMod(currentScene.name)
    : '';

  useEffect(() => {
    if (battle || showLoadingCurtain || screenDark || !currentScene || !currentSceneKey) {
      if (battle || showLoadingCurtain) {
        setSceneBanner(null);
      }
      return;
    }
    if (currentScene.isWorldMap) {
      lastAnnouncedSceneKeyRef.current = currentSceneKey;
      setSceneBanner(null);
      return;
    }
    if (lastAnnouncedSceneKeyRef.current === currentSceneKey) return;
    lastAnnouncedSceneKeyRef.current = currentSceneKey;
    const seq = ++sceneBannerSeqRef.current;
    const bannerKey = `${currentSceneKey}:${seq}`;
    setSceneBanner({
      key: bannerKey,
      title: resolvedSceneTitle,
    });
    const timer = window.setTimeout(() => {
      setSceneBanner((prev) => (prev?.key === bannerKey ? null : prev));
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [battle, showLoadingCurtain, screenDark, currentScene, currentSceneKey, resolvedSceneTitle]);
  usePadAxes((pad, dt) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const move = !!(canExplore && !browse && dt);
    if (move || padMoved.current) {
      const { x, y } = move ? pad.move : touchInput.current;
      renderer.setVirtualInput(x, y, move && pad.sprint);
      padMoved.current = move;
    }
    if (dt && ((canExplore && !browse) || (battle && !battleDialog)))
      renderer.adjustCamera(pad.look.x, pad.look.y, pad.zoom, dt);
  });
  const openConsoleFromHotkey = () => {
    const gate = useGameStore.getState().checkCanOpenConsole('hotkey');
    if (gate.allow) setModal('console');
    else if (gate.reason && !gate.hidden) useGameStore.getState().pushToast(gate.reason, 'warn');
  };
  // Backtick opens the console in battle too (JYX2 `win` / `whosyourdad` are battle commands).
  consoleKeyRef.current = openConsoleFromHotkey;
  useCommands('world', (cmd, source, key) => {
    if (!canExplore) return true;
    if (key === '`') {
      openConsoleFromHotkey();
      return true;
    }
    if (cmd === 'cycle' || cmd === 'prev') {
      setBrowse(true);
      return true;
    }
    if ((cmd === 'accept' || cmd === 'alt') && !isEventRunning) {
      if (cmd === 'accept' && boatPrompt && (boatPrompt.mode === 'disembark' || !nearTarget)) {
        handleToggleBoat();
      } else if (cmd === 'accept' && nearTarget && nearTarget.hasInteractive !== false) {
        const { kind, id } = nearTarget;
        setNearTarget(null);
        void interactWithTarget({ kind, id });
      } else if (nearTarget?.hasUseItem) setModal({ kind: nearTarget.kind, id: nearTarget.id });
      return true;
    }
    if (cmd === 'back' || cmd === 'start') {
      setModal('system');
      return true;
    }
    if (cmd === 'next') {
      setModal('bag');
      return true;
    }
    if (cmd === 'info') {
      setModal('team');
      return true;
    }
    if (cmd === 'view' && currentScene?.isWorldMap) {
      setModal('map');
      return true;
    }
    return source === 'gamepad';
  });
  useCommands('world-actions', (cmd) => {
    if (cmd === 'back' || cmd === 'prev') {
      setBrowse(false);
      return true;
    }
    return false;
  });

  const activeVideo = useMediaStore((s) => Boolean(s.activeVideo));

  // Block background 3D input while loading or any modal/dialogue/shop/ending/blocking event runs.
  // Never let an enclosing story event's isEventBlockingInput lock out an active battle!
  useEffect(() => {
    const blocked = Boolean(
      browse ||
        activeVideo ||
        battleDialog ||
        activeCustomPanel ||
        pendingScriptTrust ||
        pendingEnginePermission ||
        cutsceneWaitActive ||
        showLoadingCurtain ||
        dialogue ||
        activeShopId ||
        ending ||
        gameOver ||
        screenDark ||
        pendingBattleSelect ||
        pendingOwnerTransfer ||
        pendingCastration ||
        battleResultSummary ||
        modal !== 'none' ||
        (!battle && isEventBlockingInput)
    );
    rendererRef.current?.setInputBlocked(blocked);
    const opaqueSheetOpen = Boolean(
      activeVideo ||
        modal === 'team' ||
        modal === 'bag' ||
        (typeof modal === 'object' && modal !== null) ||
        activeShopId ||
        pendingBattleSelect
    );
    const overlayOpen = Boolean(
      modal === 'system' ||
        modal === 'console' ||
        modal === 'map' ||
        activeCustomPanel ||
        pendingOwnerTransfer ||
        pendingCastration ||
        pendingScriptTrust ||
        pendingEnginePermission
    );
    rendererRef.current?.setOverlayRenderMode(
      opaqueSheetOpen && !cutsceneWaitActive && !isTimelineActive
        ? 'paused'
        : overlayOpen && !cutsceneWaitActive && !isTimelineActive
          ? 'slow'
          : 'normal'
    );
  }, [
    browse,
    activeVideo,
    battleDialog,
    activeCustomPanel,
    pendingScriptTrust,
    pendingEnginePermission,
    cutsceneWaitActive,
    showLoadingCurtain,
    dialogue,
    activeShopId,
    ending,
    gameOver,
    screenDark,
    pendingBattleSelect,
    pendingOwnerTransfer,
    pendingCastration,
    battleResultSummary,
    modal,
    battle,
    isEventBlockingInput,
    isTimelineActive,
  ]);

  // Keep runtime scene visibility/gate flags synced BEFORE cutsceneQueue runs in the same React
  // commit, so `jyx2_ReplaceSceneObject(..., "1")` followed immediately by `jyx2_MovePlayer`
  // observes the newly shown NPCs/obstacles on the 3D scene tree (Row 265).
  useEffect(() => {
    if (!rendererRef.current || !runtime) return;
    rendererRef.current.setPlayerName(getPartyLeader(runtime.party, activeMod.protagonistId)?.name ?? tr('小虾米'));
    rendererRef.current.setRuntimeFlags({
      openedChests: runtime.openedChests,
      openedChestIds: runtime.openedChestIds,
      hiddenEntities: runtime.hiddenEntities,
      triggeredOnce: runtime.triggeredOnce,
      eventOverrides: runtime.eventOverrides,
      fixObjectFlags: runtime.fixObjectFlags,
      sceneObjectStates: runtime.sceneObjectStates,
      sceneRoleAnimations: runtime.sceneRoleAnimations ?? {},
    });
  }, [
    runtime?.openedChests,
    runtime?.openedChestIds,
    runtime?.hiddenEntities,
    runtime?.triggeredOnce,
    runtime?.eventOverrides,
    runtime?.fixObjectFlags,
    runtime?.sceneObjectStates,
    runtime?.sceneRoleAnimations,
    runtime?.party,
  ]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || cutsceneQueue.length === 0) return;
    let maxId = 0;
    for (const cmd of cutsceneQueue) {
      if (cmd.id > maxId) maxId = cmd.id;
      if (cmd.type === 'face' && cmd.dir !== undefined) {
        renderer.setPlayerFacing(cmd.dir);
      } else if (cmd.type === 'timeline' && cmd.name) {
        renderer.playCutsceneTimeline(cmd.name, cmd.tagRole, cmd.speed, {
          movePlayer: cmd.isMovePlayer,
          simple: cmd.simple,
          cmdId: cmd.waitForEnd ? cmd.id : undefined,
        });
      } else if (cmd.type === 'stop_timeline') {
        renderer.stopCutsceneTimeline(cmd.name);
      } else if (cmd.type === 'move' && cmd.targetName) {
        renderer.movePlayerToNamedNode(cmd.targetName, cmd.parentPath, cmd.targetObj);
      } else if (cmd.type === 'walk_from_to' && cmd.fromName && cmd.toName) {
        renderer.walkPlayerFromTo(cmd.fromName, cmd.toName, cmd.id);
      } else if (cmd.type === 'open_chest') {
        renderer.playChestOpenAnimation({
          cmdId: cmd.id,
          entityKey: cmd.entityKey,
          chestId: cmd.chestId,
          displayType: cmd.displayType,
          prefabKey: cmd.prefabKey,
          targetPath: cmd.targetPath,
        });
      } else if (cmd.type === 'camera_follow') {
        renderer.setCameraFollowTarget(cmd.targetPath);
      } else if (cmd.type === 'switch_anim' && cmd.rolePath !== undefined && cmd.animPath) {
        renderer.switchRoleAnimation(cmd.rolePath, cmd.animPath);
      } else if (cmd.type === 'npc_behavior' && cmd.npcId && cmd.npcAction) {
        renderer.runNpcBehaviorCommand({
          npcId: cmd.npcId,
          action: cmd.npcAction,
          position: cmd.npcPos,
          rotY: cmd.npcRotY,
          speed: cmd.speed,
          moveAnimation: cmd.npcMoveAnim,
          arriveAnimation: cmd.npcArriveAnim,
        });
      }
    }
    if (maxId > 0) ackCutsceneCommands(maxId);
  }, [cutsceneQueue, ackCutsceneCommands]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !effectiveScene) return;
    const nextSceneKey = `${activeMod.meta.id}:${effectiveScene.id}`;
    const isSameSceneVariantSwap =
      lastLoadedSceneKeyRef.current === nextSceneKey &&
      lastLoadedSaveSeqRef.current === saveLoadSeq;
    lastLoadedSceneKeyRef.current = nextSceneKey;
    lastLoadedSaveSeqRef.current = saveLoadSeq;
    if (!isSameSceneVariantSwap) {
      setNearTarget(null);
      setModal((value) => (value === 'map' || typeof value === 'object' ? 'none' : value));
      if (effectiveScene.sceneGltfUrl) {
        setReadySceneKey(null);
      }
    }
    const skillById = new Map(activeMod.skills.map((s) => [s.id, s]));
    renderer.setCharacterCatalog(
      activeMod.characters.map((c) => {
        const firstSkill = c.skills[0] ? skillById.get(c.skills[0].skillId) : undefined;
        return {
          id: c.id,
          name: c.name,
          modelStyle: c.modelStyle,
          gltfUrl: c.gltfUrl,
          defaultWeaponCode: firstSkill?.weaponCode,
          defaultSkillCategory: firstSkill?.category,
        };
      }),
      activeMod.meta.id,
      activeMod.skills,
      activeMod.items
    );
    const protStyle = getPartyLeader(runtime?.party, activeMod.protagonistId)?.modelStyle ?? 'hero';
    const protCharDef = activeMod.characters.find((c) => c.id === getPartyLeader(runtime?.party, activeMod.protagonistId)?.characterId);
    renderer.loadScene(effectiveScene, protStyle, protCharDef?.gltfUrl);
    if (runtime) {
      renderer.setPlayerName(getPartyLeader(runtime.party, activeMod.protagonistId)?.name || '小虾米');
      if (!isSameSceneVariantSwap) {
        const position = useGameStore.getState().runtime?.playerPos;
        if (position) renderer.setPlayerPosition(position);
      }
      renderer.setRuntimeFlags({
        openedChests: runtime.openedChests,
        openedChestIds: runtime.openedChestIds,
        hiddenEntities: runtime.hiddenEntities,
        triggeredOnce: runtime.triggeredOnce,
        eventOverrides: runtime.eventOverrides,
        fixObjectFlags: runtime.fixObjectFlags,
        sceneObjectStates: runtime.sceneObjectStates,
        sceneRoleAnimations: runtime.sceneRoleAnimations ?? {},
        worldBoat: runtime.worldBoat ?? null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveScene?.id, activeSceneVariant, activeMod, saveLoadSeq]);

  // A teleport that keeps the scene (carriage on the world map, story warps) moves the player in place.
  useEffect(() => {
    const w = sceneWeather && sceneWeather.modId === activeMod.meta.id ? sceneWeather.weather : null;
    rendererRef.current?.setSceneWeather(w as Parameters<SceneRenderer['setSceneWeather']>[0]);
  }, [sceneWeather, activeMod.meta.id, currentSceneKey, activeSceneVariant]);
  const playerWarp = useGameStore((s) => s.playerWarp);
  const lastAppliedWarpSeqRef = useRef<number>(useGameStore.getState().playerWarp?.seq ?? 0);
  useEffect(() => {
    if (!playerWarp || playerWarp.seq === lastAppliedWarpSeqRef.current) return;
    if (playerWarp.sceneId && playerWarp.sceneId !== currentScene?.id) return;
    lastAppliedWarpSeqRef.current = playerWarp.seq;
    rendererRef.current?.setPlayerPosition(playerWarp.pos);
  }, [playerWarp, currentScene?.id]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (!battle) {
      setReadyBattleKey(null);
      setBattleLoading(false);
      lastLoadedBattleKeyRef.current = null;
      labelFeed.set([]);
      setPopups([]);
      renderer.setMode('explore');
      renderer.syncBattle(null);
      if (wasInBattleRef.current && effectiveScene) {
        wasInBattleRef.current = false;
        const alreadyLoaded = renderer.hasLoadedExploreScene(
          effectiveScene.id,
          effectiveScene.sceneGltfUrl
        );
        if (!alreadyLoaded) {
          if (effectiveScene.sceneGltfUrl) {
            setReadySceneKey(null);
          }
          const protStyle = getPartyLeader(runtime?.party, activeMod.protagonistId)?.modelStyle ?? 'hero';
          const protCharDef = activeMod.characters.find((c) => c.id === getPartyLeader(runtime?.party, activeMod.protagonistId)?.characterId);
          renderer.loadScene(effectiveScene, protStyle, protCharDef?.gltfUrl);
        }
        if (runtime) {
          const position = useGameStore.getState().runtime?.playerPos;
          if (position) renderer.setPlayerPosition(position);
          renderer.setRuntimeFlags({
            openedChests: runtime.openedChests,
            openedChestIds: runtime.openedChestIds,
            hiddenEntities: runtime.hiddenEntities,
            triggeredOnce: runtime.triggeredOnce,
            eventOverrides: runtime.eventOverrides,
            fixObjectFlags: runtime.fixObjectFlags,
            sceneObjectStates: runtime.sceneObjectStates,
            sceneRoleAnimations: runtime.sceneRoleAnimations ?? {},
            worldBoat: runtime.worldBoat ?? null,
          });
        }
      }
      return;
    }

    wasInBattleRef.current = true;
    const battleSessionKey = `${battle.battleId}:${battle.sessionId ?? 0}`;
    const battleDef = activeBattleDef ?? activeMod.battles.find((b) => b.id === battle.battleId);
    const linkedBattleScene = battleDef
      ? activeMod.scenes.find((s) => s.id === battleDef.sceneId)
      : undefined;
    const fallbackSceneGltf = linkedBattleScene?.sceneGltfUrl;
    const effectiveBattleMetaUrl =
      battleDef?.battleSceneMetaUrl ??
      (linkedBattleScene?.isBattleScene ? linkedBattleScene.sceneMetaUrl : undefined);
    const effectiveShadowOnly =
      battleDef?.shadowOnlyNodePaths ??
      (linkedBattleScene?.isBattleScene ? linkedBattleScene.shadowOnlyNodePaths : undefined);
    renderer.setMode('battle');
    renderer.syncBattle(battle);
    if (lastLoadedBattleKeyRef.current !== battleSessionKey) {
      lastLoadedBattleKeyRef.current = battleSessionKey;
      void renderer.setBattleSceneAssets(
        battleDef?.battleSceneGltfUrl ?? fallbackSceneGltf,
        effectiveBattleMetaUrl,
        battleSessionKey,
        effectiveShadowOnly,
        linkedBattleScene?.isBattleScene || !battleDef?.battleSceneGltfUrl ||
          battleDef.battleSceneGltfUrl === fallbackSceneGltf ? linkedBattleScene : undefined
      );
    }
  }, [battle, activeBattleDef, activeMod]);

  useEffect(() => {
    if (battle) rendererRef.current?.updateBattleOverlay(tactics.overlay);
  }, [battle, tactics.overlay]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle) return;
    if (lastMovePath && lastMovePath.key !== lastMovePathKeyRef.current) {
      lastMovePathKeyRef.current = lastMovePath.key;
      renderer.playBattleUnitPath(lastMovePath.unitId, lastMovePath.path);
    }
  }, [lastMovePath, battle]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle || !battleStanceCue) return;
    if (battleStanceCue.key !== lastStanceKeyRef.current) {
      lastStanceKeyRef.current = battleStanceCue.key;
      renderer.switchBattleUnitSkillStance(
        battleStanceCue.unitId,
        battleStanceCue.category,
        battleStanceCue.weaponCode,
        battleStanceCue.skillId
      );
    }
  }, [battleStanceCue, battle]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle || !battleSnapCue) return;
    if (battleSnapCue.key !== lastSnapKeyRef.current) {
      lastSnapKeyRef.current = battleSnapCue.key;
      renderer.snapBattleUnit(battleSnapCue.unitId, battleSnapCue.coord, battleSnapCue.facingRotY);
    }
  }, [battleSnapCue, battle]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle || !battleUnitClipCue) return;
    if (battleUnitClipCue.key !== lastClipKeyRef.current) {
      lastClipKeyRef.current = battleUnitClipCue.key;
      renderer.playBattleUnitClip(battleUnitClipCue.unitId, battleUnitClipCue.clip);
    }
  }, [battleUnitClipCue, battle]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle) {
      lastVfxKeyRef.current = 0;
      lastMovePathKeyRef.current = 0;
      lastStanceKeyRef.current = 0;
      lastSnapKeyRef.current = 0;
      lastClipKeyRef.current = 0;
      lastPopupSigRef.current = '';
      for (const t of battlePopupTimersRef.current) clearTimeout(t);
      battlePopupTimersRef.current.clear();
      setPopups([]);
      return;
    }

    const schedulePopupTimeout = (delay: number, fn: () => void) => {
      const t = setTimeout(() => {
        battlePopupTimersRef.current.delete(t);
        fn();
      }, delay);
      battlePopupTimersRef.current.add(t);
    };

    let popupDelay = battlePopupDelayMs;
    if (pendingVfx && pendingVfx.key !== lastVfxKeyRef.current) {
      lastVfxKeyRef.current = pendingVfx.key;
      popupDelay = pendingVfx.behitDelayMs ?? pendingVfx.impactDelayMs ?? battlePopupDelayMs;
      renderer.playSkillVfx({
        style: pendingVfx.style,
        skillId: pendingVfx.skillId,
        skillName: pendingVfx.skillName,
        vfxConfig: pendingVfx.vfxConfig,
        castVfx: pendingVfx.castVfx,
        blockVfx: pendingVfx.blockVfx,
        blockVfxAdd: pendingVfx.blockVfxAdd,
        category: pendingVfx.category,
        weaponCode: pendingVfx.weaponCode,
        fromCell: pendingVfx.fromCell,
        cells: pendingVfx.cells,
        attackerUnitId: pendingVfx.attackerUnitId,
        targetUnitIds: pendingVfx.targetUnitIds,
        behitDelayMs: pendingVfx.behitDelayMs,
        durationMs: pendingVfx.durationMs,
        isGhostShadowOn: pendingVfx.isGhostShadowOn,
        ghostShadowColor: pendingVfx.ghostShadowColor,
        effects: isBattleVfxEnabledForMod(useGameStore.getState().activeMod.meta.id),
      });

      if (pendingVfx.skillName && pendingVfx.fromCell) {
        const fromCell = pendingVfx.fromCell;
        const skillName = pendingVfx.skillName;
        const calloutId = `skill_${pendingVfx.key}#${++popupSeqRef.current}`;
        const nameDelay = pendingVfx.skillNameDelayMs ?? 120;
        const emitCallout = () => {
          const sc = renderer.projectGridCell(fromCell);
          if (!sc) return;
          const callout: FloatingPopup = {
            id: calloutId,
            x: sc.x,
            y: sc.y - 30,
            text: `【${tMod(skillName)}】`,
            tone: 'skill',
          };
          setPopups((prev) => [...prev, callout]);
          schedulePopupTimeout(1150, () => {
            setPopups((prev) => prev.filter((item) => item.id !== calloutId));
          });
        };
        if (nameDelay > 0) schedulePopupTimeout(nameDelay, emitCallout);
        else emitCallout();
      }
    }

    const popupSig = battle.lastPopups.map((p) => p.id).join(',');
    if (battle.lastPopups.length > 0 && popupSig !== lastPopupSigRef.current) {
      lastPopupSigRef.current = popupSig;
      const items = battle.lastPopups;
      const spawnPopups = () => {
        const projected: FloatingPopup[] = [];
        const rowsByTarget = new Map<string, number>();
        for (let idx = 0; idx < items.length; idx++) {
          const p = items[idx];
          const sc = renderer.projectGridCell({ col: p.col, row: p.row });
          if (sc) {
            // Stack status and damage on the same actor. Other targets have independent baselines.
            const cell = p.col + ',' + p.row;
            const row = rowsByTarget.get(cell) ?? 0;
            rowsByTarget.set(cell, row + 1);
            projected.push({
              id: `${p.id}#${++popupSeqRef.current}`,
              x: sc.x + (row % 2) * 10,
              y: Math.max(52, sc.y - row * 26),
              text: p.text,
              tone: p.tone,
              color: p.color,
              scale: p.scale,
            });
          }
        }
        if (projected.length > 0) {
          const batchIds = new Set(projected.map((p) => p.id));
          setPopups((prev) => [...prev, ...projected]);
          schedulePopupTimeout(1180, () => {
            setPopups((prev) => prev.filter((item) => !batchIds.has(item.id)));
          });
        }
      };

      if (popupDelay > 0) {
        schedulePopupTimeout(popupDelay, spawnPopups);
      } else {
        spawnPopups();
      }
    }
  }, [pendingVfx, battle, battlePopupDelayMs]);

  if (!runtime || !currentScene) {
    if (!returnToEditorAfterTest) return null;
    return (
      <div className="pointer-events-none fixed inset-0 z-[120]">
        <button
          type="button"
          onClick={returnToEditor}
          data-testid="return-to-editor-fab"
          className="pointer-events-auto fixed top-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-amber-500/60 bg-stone-950/85 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg backdrop-blur hover:border-amber-400 hover:bg-stone-900/95 hover:text-amber-100"
        >
          <Hammer size={14} />
          {tr('返回 侠启Studio')}
        </button>
      </div>
    );
  }
  const lead = getPartyLeader(runtime.party, activeMod.protagonistId);
  const expNeed = lead ? expNeededForLevel(lead.level, lead, modExtensionRuntime) : 100;
  // Exploration HUD only: skip the MOD hook while a battle re-renders this view.
  const mainHudExtra: MainHudExtraData | null = !battle && liveRuntime && modExtensionRuntime?.hasHook('ui.getMainHudExtra')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getMainHudExtra',
        {
          sceneId: currentScene.id,
          playerPos: liveRuntime.playerPos ? { ...liveRuntime.playerPos } : null,
          runtime: liveRuntime,
          scene: currentScene,
        },
        () => null
      ) as MainHudExtraData | null)
    : null;
  const extraQuickBtns = mainHudExtra?.quickButtons
    ? toLuaArray<MainHudExtraButton>(mainHudExtra.quickButtons)
    : [];
  const cornerWidgets = toLuaArray<MainHudCornerWidget>(mainHudExtra?.cornerWidgets).filter(
    (w): w is MainHudCornerWidget => Boolean(w && typeof w.id === 'string' && w.corner)
  );
  const minimapSpec =
    mainHudExtra?.minimap && typeof mainHudExtra.minimap.image === 'string' && mainHudExtra.minimap.image
      ? mainHudExtra.minimap
      : null;
  // Key hints on quick buttons whose API a world MOD hotkey also calls (`sdk.ui.registerHotkey`).
  const modHotkeys = extraQuickBtns.length > 0 && modExtensionRuntime ? modExtensionRuntime.getHotkeys() : [];
  const hotkeyOverrides = modHotkeys.length > 0 ? readHotkeyOverrides(activeMod.meta.id) : undefined;
  const extraHudLines = toLuaArray<string | MainHudExtraLine>(mainHudExtra?.lines)
    .map((ln) => (typeof ln === 'string' ? { text: ln } : ln))
    .filter((ln): ln is MainHudExtraLine => Boolean(ln && typeof ln.text === 'string' && ln.text));
  const partyCards = toLuaArray<MainHudPartyCard>(mainHudExtra?.partyCards).filter(
    (c) => c && runtime.party.some((r) => r.characterId === String(c.characterId))
  );
  const hudRefreshMs = Number(mainHudExtra?.refreshMs) > 0 ? Math.max(250, Number(mainHudExtra?.refreshMs)) : 0;
  hudRefreshMsRef.current = hudRefreshMs;

  return (
    <div className="game-stage relative h-full w-full overflow-hidden bg-black select-none">
      {/* Three.js Canvas */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Poster-first loading curtain, programmatically customizable by MODs via `ui.getLoadingScreen` */}
      <GameLoadingScreen
        visible={showLoadingCurtain}
        deferPoster={!!(needsSceneCurtain && readySceneKey && !pendingSaveLoadLabel &&
          effectiveScene && rendererRef.current?.canDeferScenePoster(effectiveScene))}
        mod={activeMod}
        kind={battle ? 'battle' : 'scene'}
        sceneId={battle ? battleSceneForCurtain?.id ?? currentScene.id : currentScene.id}
        sceneName={
          battle
            ? battleSceneForCurtain?.name ?? resolvedSceneTitle
            : resolvedSceneTitle
        }
        battleId={battle?.battleId}
        battleName={battleDefForCurtain?.name}
        runtime={(liveRuntime ?? runtime) as unknown as Record<string, unknown>}
        hooks={modExtensionRuntime}
        transitionKey={
          battle
            ? currentBattleSessionKey ?? undefined
            : currentSceneKey ?? undefined
        }
      />

      {renderIssue && (() => {
        const titleMap: Record<EngineRenderIssue['kind'], string> = {
          'webgl-init': tr('WebGL 图形初始化失败'),
          'webgl-context-lost': tr('图形设备上下文已丢失'),
          'scene-load-failed': tr('地图场景加载失败'),
          'battle-scene-load-failed': tr('战斗场景加载失败'),
          'textures-missing': tr('地图贴图资源缺失或加载失败'),
          'shader-or-fbo-error': tr('画面渲染管线异常'),
        };
        const hintMap: Record<EngineRenderIssue['kind'], string> = {
          'webgl-init': tr('当前显卡驱动或系统环境无法创建 WebGL 画布。请更新显卡驱动、开启硬件加速，或确认 WebView2 运行库正常。'),
          'webgl-context-lost': tr('显卡驱动重置或显存不足导致渲染中断。请尝试重新加载地图或切换兼容模式。'),
          'scene-load-failed': tr('未能加载当前地图的 3D 模型文件，请重新加载；若使用 Steam 或创意工坊 MOD，请验证游戏文件完整性或重新订阅 MOD。'),
          'battle-scene-load-failed': tr('未能加载当前战斗场景模型，已阻止空场景白屏显示。请尝试重新加载或返回首页。'),
          'textures-missing': tr('部分或全部地图贴图加载失败，可能导致模型或地面显示为纯白。请验证游戏文件完整性、重新订阅工坊 MOD，或复制诊断信息反馈。'),
          'shader-or-fbo-error': renderIssue.fallbackApplied
            ? tr('当前显卡在高级后处理或着色器上不兼容，已自动切换为兼容直出渲染模式。如画面仍异常请复制诊断信息反馈。')
            : tr('当前显卡在渲染着色器时报错。请尝试切换兼容模式或更新显卡驱动。'),
        };
        const diagText = [
          `Client: v${APP_META.version}`,
          `MOD: ${activeMod.meta.name} (${activeMod.meta.id}) v${activeMod.meta.version}`,
          `Issue: ${renderIssue.kind} (${renderIssue.severity})`,
          renderIssue.sceneId ? `Scene: ${renderIssue.sceneId} ${renderIssue.sceneName ?? ''}`.trim() : '',
          renderIssue.assetUrl ? `Asset: ${renderIssue.assetUrl}` : '',
          renderIssue.failedCount !== undefined
            ? `FailedTextures: ${renderIssue.failedCount}${renderIssue.totalCount !== undefined ? `/${renderIssue.totalCount}` : ''}`
            : '',
          renderIssue.detail,
        ]
          .filter(Boolean)
          .join('\n');
        const handleReloadMap = () => {
          setRenderIssue(null);
          if (renderIssue.kind === 'webgl-init' || !rendererRef.current) {
            setEngineRetrySeq((n) => n + 1);
            return;
          }
          invalidateModelAssetCache();
          if (battle && renderIssue.kind === 'battle-scene-load-failed') {
            lastLoadedBattleKeyRef.current = null;
            const bDef = activeBattleDef ?? activeMod.battles.find((b) => b.id === battle.battleId);
            const bScene = bDef ? activeMod.scenes.find((s) => s.id === bDef.sceneId) : undefined;
            void rendererRef.current.setBattleSceneAssets(
              bDef?.battleSceneGltfUrl ?? bScene?.sceneGltfUrl,
              bDef?.battleSceneMetaUrl ?? (bScene?.isBattleScene ? bScene.sceneMetaUrl : undefined),
              `${battle.battleId}:${battle.sessionId ?? 0}`,
              bDef?.shadowOnlyNodePaths ?? (bScene?.isBattleScene ? bScene.shadowOnlyNodePaths : undefined),
              bScene?.isBattleScene || !bDef?.battleSceneGltfUrl || bDef.battleSceneGltfUrl === bScene?.sceneGltfUrl
                ? bScene
                : undefined
            );
            return;
          }
          if (effectiveScene) {
            const prot = getPartyLeader(runtime.party, activeMod.protagonistId);
            const protDef = activeMod.characters.find((c) => c.id === prot?.characterId);
            rendererRef.current.loadScene(effectiveScene, prot?.modelStyle ?? 'hero', protDef?.gltfUrl);
          }
        };
        const handleCompatMode = () => {
          rendererRef.current?.enableCompatibilityRenderMode();
          useGameStore.setState({ graphicsQuality: 'low', automaticGraphics: false });
          pushToast(tr('已切换至兼容直出渲染模式'), 'info');
          if (renderIssue.kind === 'shader-or-fbo-error') {
            setRenderIssue(null);
          }
        };
        const handleCopyDiag = () => {
          void copyTextToClipboard(diagText).then((ok) => {
            pushToast(ok ? tr('诊断信息已复制到剪贴板') : tr('复制失败，请手动选中文本框复制'), ok ? 'success' : 'warn');
          });
        };
        return (
          <div
            data-testid="render-issue-overlay"
            data-issue-kind={renderIssue.kind}
            data-game-scope="render-issue"
            role="alertdialog"
            aria-modal={renderIssue.severity === 'error'}
            className={`fixed inset-0 z-[130] flex items-center justify-center p-4 ${
              renderIssue.severity === 'warning' ? 'pointer-events-none items-end justify-end' : 'bg-black/75 backdrop-blur-sm'
            }`}
          >
            <div
              className={`pointer-events-auto w-full ${
                renderIssue.severity === 'warning' ? 'max-w-md' : 'max-w-lg'
              } rounded-lg border border-amber-500/45 bg-stone-950/95 p-5 text-stone-100 shadow-2xl`}
            >
              <div className="mb-2 flex items-center gap-2.5">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-red-400/60 bg-red-900/60 text-xs font-bold text-red-100">
                  !
                </span>
                <h2 className="text-base font-bold text-amber-200">{titleMap[renderIssue.kind]}</h2>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-stone-300">{hintMap[renderIssue.kind]}</p>
              <pre className="mb-4 max-h-40 overflow-auto rounded border border-stone-700/80 bg-black/70 p-2.5 font-mono text-[11px] leading-snug text-stone-300 whitespace-pre-wrap break-all select-text">
                {diagText}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleReloadMap}
                  className="rounded border border-amber-400/70 bg-amber-700/85 px-3 py-1.5 text-xs font-medium text-amber-50 hover:bg-amber-600"
                >
                  {tr('重新加载地图')}
                </button>
                {renderIssue.kind !== 'webgl-init' && rendererRef.current && (
                  <button
                    type="button"
                    onClick={handleCompatMode}
                    className="rounded border border-stone-600 bg-stone-800 px-3 py-1.5 text-xs font-medium text-stone-100 hover:bg-stone-700"
                  >
                    {tr('切换兼容模式')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyDiag}
                  className="rounded border border-stone-600 bg-stone-800 px-3 py-1.5 text-xs font-medium text-stone-100 hover:bg-stone-700"
                >
                  {tr('复制诊断信息')}
                </button>
                <button
                  type="button"
                  onClick={() => setRenderIssue(null)}
                  className="rounded border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-300 hover:bg-stone-800"
                >
                  {tr('忽略提示')}
                </button>
                <button
                  type="button"
                  onClick={() => useGameStore.getState().exitToStore()}
                  className="rounded border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-300 hover:bg-stone-800"
                >
                  {tr('返回首页')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ScreenVignette & DarkScence */}
      {returnToEditorAfterTest && (
        <button
          type="button"
          onClick={returnToEditor}
          data-testid="return-to-editor-fab"
          style={{ top: 'max(10px, var(--safe-t, 0px))' }}
          className="fixed left-1/2 -translate-x-1/2 z-[120] inline-flex items-center gap-1.5 rounded-full border border-amber-500/60 bg-stone-950/85 px-3 py-1 text-xs font-medium text-amber-200 shadow-lg backdrop-blur transition hover:border-amber-400 hover:bg-stone-900/95 hover:text-amber-100"
        >
          <Hammer size={13} />
          {tr('返回 侠启Studio')}
        </button>
      )}
      {screenVignette && (
        <div className="pointer-events-none fixed inset-0 z-10 bg-[radial-gradient(circle,_transparent_55%,_rgba(12,6,8,0.68)_100%)]" />
      )}
      <div
        className={`pointer-events-none fixed inset-0 z-40 bg-black transition-opacity duration-300 ${
          screenDark ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        className={`pointer-events-none fixed inset-0 z-[65] bg-red-800/45 transition-opacity duration-500 ${
          screenRedFlash ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Projected 3D Labels (Clean BigMap landmarks + Battle Unit HP Bars) */}
      <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
        <ScreenLabelsLayer feed={labelFeed} hits={tactics.preview?.hits} />
        {battle && (
          <div key={`${battle.battleId}:${battle.sessionId ?? 0}`}>
            {popups.map((p) => (
              <div
                key={p.id}
                style={{
                  left: p.x,
                  top: p.y,
                  color: p.color,
                  fontSize: p.scale ? `${1.5 * p.scale}rem` : undefined,
                  textShadow:
                    '0 2px 3px rgba(0,0,0,0.98), 0 -1px 2px rgba(0,0,0,0.95), -1px 0 2px rgba(0,0,0,0.95), 1px 0 2px rgba(0,0,0,0.95)',
                }}
                className={`ink-impact jyx2-font absolute font-bold tracking-wide whitespace-nowrap ${
                  p.tone === 'skill'
                    ? 'rounded border border-[#d8ba7c]/60 bg-black/80 px-3 py-1 text-base text-[#f3d4a6]'
                    : p.tone === 'item'
                      ? 'text-xl text-[#ffe4a7]'
                      : p.tone === 'heal'
                        ? 'text-xl text-[#ffe5a5]'
                        : p.tone === 'poison'
                          ? 'text-xl text-[#dec7ef]'
                          : p.tone === 'mp'
                            ? 'text-xl text-[#c0d3f2]'
                            : 'text-2xl text-[#fff8e2]'
                }`}
              >
                {tMod(p.text)}
              </div>
            ))}
          </div>
        )}
      </div>

      {sceneBanner && !battle && !showLoadingCurtain && (
        <div
          key={sceneBanner.key}
          className="world-scene-banner"
          role="status"
          aria-live="polite"
        >
          <div className="world-scene-banner-inner">
            <span className="world-scene-ornament" aria-hidden="true" />
            <h1 className="world-scene-title">{tMod(sceneBanner.title)}</h1>
            <span className="world-scene-ornament is-right" aria-hidden="true" />
          </div>
          <span className="world-scene-rule" aria-hidden="true" />
        </div>
      )}

      {canExplore && (
        <section
          className={'world-hud ' + (leftHanded ? 'mirror ' : '') + (browse ? 'browse' : '')}
          style={
            device === 'touch'
              ? ({
                  '--stick-size': `calc(clamp(102px, 29vmin, 164px) * ${stickSize / 100})`,
                } as React.CSSProperties)
              : undefined
          }
          data-game-scope={browse ? 'world-actions' : 'world'}
          data-free={!browse || undefined}
          data-camera={!browse || undefined}
        >
          <div className="world-head">
            {lead && (
              <div className="world-hero">
                <Portrait name={tMod(lead.name)} id={lead.portraitId} />
                <div title={`${tr('经验')} ${lead.exp} / ${expNeed}`}>
                  <b style={mainHudExtra?.leaderNameColor ? { color: mainHudExtra.leaderNameColor } : undefined}>
                    {tMod(lead.name)}
                  </b>{' '}
                  <small>{lead.level} {tr('级')}</small>
                  <Meter value={lead.exp} total={expNeed} kind="exp" />
                  <small className="sr-only">
                    {tr('经验')}　{lead.exp} / {expNeed}
                  </small>
                </div>
              </div>
            )}
            <nav className="world-nav" aria-label={tr('江湖菜单')}>
              {currentScene.isWorldMap && (
                <button data-key="m" onClick={() => setModal('map')}>
                  <WuxiaScrollMapIcon />
                  <span className="world-nav-label">{tr('地图')}</span>
                  <KeyHint keyName="M" action="view" />
                </button>
              )}
              <button data-default data-key="c" onClick={() => setModal('team')}>
                <WuxiaSwordIcon />
                <span className="world-nav-label">{tr('侠客')}</span>
                <KeyHint keyName="C" action="info" />
              </button>
              <button data-key="b" onClick={() => setModal('bag')}>
                <WuxiaPouchIcon />
                <span className="world-nav-label">{tr('背包')}</span>
                <KeyHint keyName="B" action="next" />
              </button>
              <button onClick={() => setModal('system')}>
                <WuxiaSealMenuIcon />
                <span className="world-nav-label">{tr('系统')}</span>
                <KeyHint keyName="Esc" action="start" />
              </button>
            </nav>
          </div>
          {/* Current framework + MOD version, so player screenshots identify the build. */}
          <span className="world-mod-badge" aria-hidden="true">
            {`v${APP_META.version} · ${tMod(activeMod.meta.name)}${activeMod.meta.version ? ` v${activeMod.meta.version}` : ''}`}
          </span>
          {(mainHudExtra?.difficultyBadge ||
            mainHudExtra?.statusText ||
            extraHudLines.length > 0 ||
            extraQuickBtns.length > 0) && (
            <aside className={'world-more' + (worldMoreCollapsed ? ' collapsed' : '')}>
              <button
                type="button"
                className="world-more-toggle"
                aria-expanded={!worldMoreCollapsed}
                aria-label={worldMoreCollapsed ? tr('展开快捷栏') : tr('收起快捷栏')}
                title={worldMoreCollapsed ? tr('展开快捷栏') : tr('收起快捷栏')}
                onClick={toggleWorldMore}
              >
                {worldMoreCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                <span>{worldMoreCollapsed ? tr('展开') : tr('收起')}</span>
              </button>
              {!worldMoreCollapsed && (
                <div className="world-more-body">
                  {mainHudExtra?.difficultyBadge && <span>{tMod(mainHudExtra.difficultyBadge)}</span>}
                  {mainHudExtra?.statusText && <span>{tMod(mainHudExtra.statusText)}</span>}
                  {extraHudLines.map((ln, i) =>
                    ln.actionApi ? (
                      <button
                        key={`l${i}`}
                        className="world-more-line"
                        title={ln.hint ? tMod(ln.hint) : undefined}
                        style={ln.color ? { color: ln.color } : undefined}
                        onClick={() => void invokeCustomLuaApi(String(ln.actionApi), [])}
                      >
                        {renderRichWuxiaText(tMod(ln.text), 88)}
                      </button>
                    ) : (
                      <span
                        key={`l${i}`}
                        title={ln.hint ? tMod(ln.hint) : undefined}
                        style={ln.color ? { color: ln.color } : undefined}
                      >
                        {renderRichWuxiaText(tMod(ln.text), 88)}
                      </span>
                    )
                  )}
                  {extraQuickBtns.map((btn) => (
                    <button key={btn.id} onClick={() => void invokeCustomLuaApi(btn.actionApi, [])}>
                      {tMod(btn.label)}
                      {(() => {
                        const key = hotkeyForAction(modHotkeys, btn.actionApi, 'world', hotkeyOverrides);
                        return key ? <KeyHint keyName={key} /> : null;
                      })()}
                    </button>
                  ))}
                </div>
              )}
            </aside>
          )}
          {currentScene.isWorldMap &&
            (runtime.flags['获得罗盘'] === 1 ||
              runtime.inventory.some((e) => e.itemId === '182' && e.count > 0)) && (
              <div className="world-compass">
                <Compass size={22} />
                <span>
                  {runtime.worldBoat?.onBoat ? tr('船') : tr('人')} (<PlayerCoordinates />)
                </span>
                {runtime.worldBoat && !runtime.worldBoat.onBoat && (
                  <span>
                    {tr('船 (')}{Math.round(runtime.worldBoat.z)}, {Math.round(runtime.worldBoat.x)})
                  </span>
                )}
              </div>
            )}
          {partyCards.length > 0 && (
            <div className="world-party" aria-label={tr('队伍')}>
              {partyCards.map((card) => {
                const member = runtime.party.find((r) => r.characterId === String(card.characterId));
                if (!member) return null;
                const name = tMod(card.name || member.name);
                return (
                  <button
                    key={member.characterId}
                    onClick={() =>
                      card.actionApi
                        ? void invokeCustomLuaApi(card.actionApi, [member.characterId])
                        : (setTeamFocusId(member.characterId), setModal('team'))
                    }
                  >
                    <div className="world-party-avatar">
                      <Portrait id={member.portraitId} name={name} />
                      {card.portraitCaption && (
                        <small className="world-party-caption">
                          {renderRichWuxiaText(tMod(card.portraitCaption), 88)}
                        </small>
                      )}
                    </div>
                    <span>
                      <b style={card.nameColor ? { color: card.nameColor } : undefined}>
                        {name}
                        {card.nameSuffix && (
                          <em className="world-party-lv"> {renderRichWuxiaText(tMod(card.nameSuffix), 88)}</em>
                        )}
                      </b>
                      {toLuaArray<string>(card.lines).map((ln, i) => (
                        <small key={i}>{renderRichWuxiaText(tMod(String(ln)), 88)}</small>
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {device === 'touch' && (
            <Thumbstick
              move={(v) => {
                touchInput.current = v;
                if (!padMoved.current) rendererRef.current?.setVirtualInput(v.x, v.y);
              }}
            />
          )}
          {(['bottom-left', 'bottom-right', 'top-right'] as const).map((corner) => {
            const list = cornerWidgets.filter((w) => w.corner === corner);
            if (list.length === 0) return null;
            return (
              <div key={corner} className={`world-corner-widgets world-corner-widgets--${corner}`}>
                {list.map((w) => {
                  const width = Math.max(32, Math.min(200, Math.round(w.width ?? 60)));
                  const height = Math.max(32, Math.min(200, Math.round(w.height ?? 60)));
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className="world-corner-widget"
                      title={w.hint ? tMod(w.hint) : w.label ? tMod(w.label) : undefined}
                      onClick={() =>
                        w.actionApi
                          ? void invokeCustomLuaApi(w.actionApi, w.actionArgs ?? [w.id])
                          : undefined
                      }
                    >
                      {w.image && (
                        <HudResolvedImg
                          src={w.image}
                          alt={w.label ? tMod(w.label) : w.id}
                          style={{ width, height, objectFit: 'contain' }}
                        />
                      )}
                      {w.badge && <span className="world-corner-widget-badge">{tMod(w.badge)}</span>}
                      {w.label && <small className="world-corner-widget-label">{tMod(w.label)}</small>}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {minimapSpec && (
            <HudMinimapView
              spec={minimapSpec}
              onClick={() =>
                minimapSpec.actionApi
                  ? void invokeCustomLuaApi(minimapSpec.actionApi, minimapSpec.actionArgs ?? [])
                  : undefined
              }
            />
          )}
          {!isEventRunning && (nearTarget || boatPrompt) && (
            <div className={`world-context${minimapSpec ? ' world-context--above-minimap' : ''}`}>
              {boatPrompt && (boatPrompt.mode === 'disembark' || !nearTarget) && (
                <button onClick={handleToggleBoat}>
                  <Ship size={22} />
                  {tMod(boatPrompt.label)}
                  <KeyHint keyName="Space" action="accept" />
                </button>
              )}
              {nearTarget && nearTarget.hasInteractive !== false && (
                <button
                  onClick={() => {
                    const { kind, id } = nearTarget;
                    setNearTarget(null);
                    void interactWithTarget({ kind, id });
                  }}
                >
                  {nearTarget.kind === 'portal' ? (
                    <MapPin />
                  ) : nearTarget.kind === 'chest' ? (
                    <Eye />
                  ) : (
                    <MessagesSquare />
                  )}
                  <span>
                    {nearTarget.kind === 'portal' ? (
                      tMod(nearTarget.label)
                    ) : (interactTargetNameMode === 'show'
                        ? true
                        : interactTargetNameMode === 'hide'
                          ? false
                          : activeMod?.rules?.showInteractTargetName !== false) ? (
                      <>
                        {nearTarget.kind === 'chest' ? tr('查看 · ') : tr('对话 · ')}
                        {tMod(nearTarget.label)}
                      </>
                    ) : (
                      tr('交互')
                    )}
                  </span>
                  <KeyHint keyName="Space" action="accept" />
                </button>
              )}
              {nearTarget?.hasUseItem && (
                <button
                  data-key="f"
                  onClick={() => setModal({ kind: nearTarget.kind, id: nearTarget.id })}
                >
                  <Backpack />
                  {tr('使用物品')}
                  <KeyHint keyName={nearTarget.hasInteractive === false ? 'Space' : 'F'} action="alt" />
                </button>
              )}
            </div>
          )}
          {browse && (
            <div className="world-browse">
              {tr('选择操作')}　
              <KeyHint keyName="Esc" action="back" /> {tr('返回行走')}
            </div>
          )}
        </section>
      )}

      {battle && <BattleHUD tactics={tactics} onDialogChange={setBattleDialog} />}

      {cutsceneWaitActive && !dialogue && (
        <div
          className="world-skip"
          data-game-scope="cutscene"
          data-layer="32"
          onClick={skipCutsceneWait}
        >
          <button data-command="back" data-default>
            <ChevronsRight size={18} />
            {tr('继续')}
            <KeyHint keyName="Space" action="accept" />
          </button>
        </div>
      )}

      <div className="ink-toasts" role="status">
        {toasts.map((t) => (
          <div key={t.id} className={t.tone}>
            {renderRichWuxiaText(t.text)}
          </div>
        ))}
      </div>
      <EventTraceHudBadge />
      {/* Modals */}
      <DialogueModal />
      <ShopModal />
      <CustomModPanelModal />
      <VideoOverlay />
      <EndingModal />
      <GameOverModal />
      <BattleSelectRoleModal />
      <OwnerTransferConfirmModal />
      <CastrationConfirmModal />
      {modal === 'team' && (
        <TeamModal
          initialMemberId={teamFocusId}
          onClose={() => {
            setModal('none');
            setTeamFocusId(undefined);
          }}
        />
      )}
      {modal === 'bag' && <BagModal onClose={() => setModal('none')} />}
      {typeof modal === 'object' && (
        <BagModal
          onClose={() => setModal('none')}
          onSelectForEvent={(itemId) => {
            setModal('none');
            void interactWithTarget(modal, itemId);
          }}
        />
      )}
      {modal === 'system' && <SystemModal onClose={() => setModal('none')} />}
      {modal === 'console' && <SystemModal initialView="console" onClose={() => setModal('none')} />}
      {modal === 'map' && currentScene.isWorldMap && (
        <div className="world-map" data-game-scope="map" data-layer="48">
          <div>
            <header className="ink-row">
              <h2>{tr('江湖地点索引')}</h2>
              <Back keys="m" onClick={() => setModal('none')} />
            </header>
            <input
              aria-label={tr('搜索地名')}
              type="search"
              value={mapQuery}
              onChange={(e) => setMapQuery(e.target.value)}
              placeholder={tr('搜索地名…')}
            />
            <div data-scroll="" className="map-links ink-scroll">
              {!currentScene.portals.some((p) => {
                const q = mapQuery.trim().toLowerCase();
                return !q || p.label.toLowerCase().includes(q) || tMod(p.label).toLowerCase().includes(q);
              }) && (
                <p>{tr('没有符合条件的地点')}</p>
              )}
              {currentScene.portals
                .filter((p) => {
                  const q = mapQuery.trim().toLowerCase();
                  return !q || p.label.toLowerCase().includes(q) || tMod(p.label).toLowerCase().includes(q);
                })
                .map((p) => {
                  const isLocked =
                    sceneEntryBlock({ id: p.targetSceneId, isWorldMap: false }, p.enterCondition, runtime) !== null;
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        setModal('none');
                        teleportToScene(p.targetSceneId);
                      }}
                      className="map-link"
                    >
                      <div>
                        <b>{tMod(p.label)}</b>
                        {isLocked && (
                          <small>
                            <LockKeyhole size={13} />
                            {tr('未解锁')}
                          </small>
                        )}
                      </div>
                      <div>
                        ({Math.round(p.position.z)}, {Math.round(p.position.x)})
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
