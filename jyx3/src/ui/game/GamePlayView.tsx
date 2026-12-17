import React, { useEffect, useRef, useState } from 'react';
import { Hammer } from 'lucide-react';
import { getJyx2UiUrl } from '../../assets/jyx2Assets';
import {
  getActionTargetableCells,
  getAffectedCells,
  getActiveUnit,
  getCastableTargets,
  getReachableCells,
  getSkillParamsForLevel,
  type GridCoord,
} from '../../core/battle/battleEngine';
import {
  toLuaArray,
  type MainHudExtraButton,
  type MainHudExtraData,
} from '../../core/extensions/coreHookTypes';
import { expNeededForLevel } from '../../core/rpg/roleLogic';
import {
  SceneRenderer,
  type ScreenLabelItem,
} from '../../engine/SceneRenderer';
import { setActiveModAssetContext } from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { BattleHUD } from './BattleHUD';
import { CustomModPanelModal } from './CustomModPanelModal';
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
import type { BoatPromptInfo } from '../../engine/core/types';

interface FloatingPopup {
  id: string;
  x: number;
  y: number;
  text: string;
  tone: 'damage' | 'heal' | 'poison' | 'info' | 'skill' | 'hurt' | 'mp' | 'item';
}

export const GamePlayView: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);

  const {
    activeMod,
    activeModOrigin,
    runtime,
    battle,
    activeBattleDef,
    dialogue,
    activeShopId,
    ending,
    gameOver,
    pendingBattleSelect,
    pendingOwnerTransfer,
    pendingCastration,
    battleResultSummary,
    isEventRunning,
    isEventBlockingInput,
    isTimelineActive,
    cutsceneWaitActive,
    cutsceneQueue,
    battleUi,
    autoBattle,
    battleSpeed,
    pendingVfx,
    battlePopupDelayMs,
    battleStanceCue,
    battleSnapCue,
    battleUnitClipCue,
    lastMovePath,
    graphicsQuality,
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
    closeShop,
    performBattleMove,
    performBattleSkill,
    performBattleItem,
    performBattleUsePoison,
    performBattleHeal,
    performBattleDepoison,
    notifyBattleVisualReady,
    returnToEditor,
  } = useGameStore();

  const [labels, setLabels] = useState<ScreenLabelItem[]>([]);
  const [popups, setPopups] = useState<FloatingPopup[]>([]);
  const [nearTarget, setNearTarget] = useState<{
    kind: 'npc' | 'chest' | 'portal';
    id: string;
    label: string;
    hasInteractive?: boolean;
    hasUseItem?: boolean;
  } | null>(null);
  const [hoverCell, setHoverCell] = useState<GridCoord | null>(null);
  const [boatPrompt, setBoatPrompt] = useState<BoatPromptInfo | null>(null);
  const [modal, setModal] = useState<'none' | 'team' | 'bag' | 'system' | 'console' | 'useitem' | 'map'>('none');
  const [mapQuery, setMapQuery] = useState('');
  const [sceneLoading, setSceneLoading] = useState<{ loading: boolean; name?: string }>({
    loading: false,
  });
  const [battleLoading, setBattleLoading] = useState<{ loading: boolean; name?: string }>({
    loading: false,
  });
  const [readySceneKey, setReadySceneKey] = useState<string | null>(null);
  const [readyBattleKey, setReadyBattleKey] = useState<string | null>(null);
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

  const handleBattleCancelOrUndo = () => {
    const st = useGameStore.getState();
    if (!st.battle || st.battleUi.mode === 'animating') return;
    const active = getActiveUnit(st.battle);
    if (!active || active.team !== 'player' || st.autoBattle || active.hasActed) return;
    if (st.battleUi.mode !== 'menu') {
      st.setBattleMode({ mode: 'menu' });
    } else if (active.hasMoved) {
      st.performBattleUndoMove();
    }
  };

  const callbacksRef = useRef({
    updatePlayerPos,
    setWorldBoatState,
    resolveCutsceneCommand,
    interactWithTarget,
    triggerSceneEventById,
    performBattleMove,
    performBattleSkill,
    performBattleItem,
    performBattleUsePoison,
    performBattleHeal,
    performBattleDepoison,
    notifyBattleVisualReady,
    handleBattleCancelOrUndo,
  });
  callbacksRef.current = {
    updatePlayerPos,
    setWorldBoatState,
    resolveCutsceneCommand,
    interactWithTarget,
    triggerSceneEventById,
    performBattleMove,
    performBattleSkill,
    performBattleItem,
    performBattleUsePoison,
    performBattleHeal,
    performBattleDepoison,
    notifyBattleVisualReady,
    handleBattleCancelOrUndo,
  };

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

    const renderer = new SceneRenderer(el, {
      onPlayerMove: (pos) => callbacksRef.current.updatePlayerPos(pos),
      onNearInteractable: (target) => setNearTarget(target),
      onBoatPrompt: (prompt) => setBoatPrompt(prompt),
      onBoatStateChange: (boat) => callbacksRef.current.setWorldBoatState(boat),
      onCutsceneDone: (cmdId) => callbacksRef.current.resolveCutsceneCommand(cmdId),
      onInteractClick: (target) => {
        const st = useGameStore.getState();
        const sc = st.getCurrentScene();
        if (st.runtime && sc && (target.kind === 'npc' || target.kind === 'chest')) {
          const list = target.kind === 'npc' ? sc.npcs : sc.chests;
          const ent = list.find((e) => e.id === target.id);
          if (ent && ent.eventIndex !== undefined) {
            const ov = st.runtime.eventOverrides[`${sc.id}:${ent.eventIndex}`];
            const ev1 = ov?.interactiveEventId ?? ent.eventId;
            const ev2 = ov?.useItemEventId ?? ent.useItemEventId;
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
              setModal('useitem');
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
      onBattleCellHover: (coord) => setHoverCell(coord),
      onBattleCellClick: (coord) => {
        const st = useGameStore.getState();
        if (!st.battle || st.battleUi.mode === 'animating' || st.battleUi.mode === 'menu') return;
        const active = getActiveUnit(st.battle);
        if (!active || active.team !== 'player' || st.autoBattle || active.hasActed) return;
        if (st.battleUi.mode === 'move') {
          callbacksRef.current.performBattleMove(coord);
        } else if (st.battleUi.mode === 'skill' && st.battleUi.selectedSkillId) {
          callbacksRef.current.performBattleSkill(st.battleUi.selectedSkillId, coord);
        } else if (st.battleUi.mode === 'item' && st.battleUi.selectedItemId) {
          callbacksRef.current.performBattleItem(st.battleUi.selectedItemId, coord);
        } else if (st.battleUi.mode === 'use_poison') {
          callbacksRef.current.performBattleUsePoison(coord);
        } else if (st.battleUi.mode === 'heal') {
          callbacksRef.current.performBattleHeal(coord);
        } else if (st.battleUi.mode === 'depoison') {
          callbacksRef.current.performBattleDepoison(coord);
        }
      },
      onBattleRightClick: () => callbacksRef.current.handleBattleCancelOrUndo(),
      onScreenLabels: (next) => setLabels(next),
      onSceneLoading: (loading, sceneName) => {
        setSceneLoading({ loading, name: sceneName });
        if (!loading && activeSceneKeyRef.current && !activeBattleKeyRef.current) {
          setReadySceneKey(activeSceneKeyRef.current);
        }
      },
      onBattleLoading: (loading, battleSessionKey, battleName) => {
        setBattleLoading({ loading, name: battleName });
        if (!loading && battleSessionKey) {
          setReadyBattleKey(battleSessionKey);
          callbacksRef.current.notifyBattleVisualReady(battleSessionKey);
        }
      },
    });

    rendererRef.current = renderer;
    renderer.setGraphicsQuality(useGameStore.getState().graphicsQuality);
    renderer.setViewportMode(useGameStore.getState().viewportMode);
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setGraphicsQuality(graphicsQuality);
  }, [graphicsQuality]);

  useEffect(() => {
    rendererRef.current?.setViewportMode(viewportMode);
  }, [viewportMode]);

  useEffect(() => {
    rendererRef.current?.setBattleSpeed(battleSpeed);
  }, [battleSpeed]);

  useEffect(() => {
    if (!battle || battleUi.mode === 'menu' || battleUi.mode === 'animating') {
      setHoverCell(null);
    }
  }, [battle, battleUi.mode]);

  useEffect(() => {
    return () => {
      for (const t of battlePopupTimersRef.current) clearTimeout(t);
      battlePopupTimersRef.current.clear();
    };
  }, []);

  const currentScene = activeMod.scenes.find((s) => s.id === runtime?.sceneId);
  const currentSceneKey = currentScene ? `${activeMod.meta.id}:${currentScene.id}` : null;
  const currentBattleSessionKey = battle ? `${battle.battleId}:${battle.sessionId ?? 0}` : null;
  activeSceneKeyRef.current = currentSceneKey;
  activeBattleKeyRef.current = currentBattleSessionKey;

  const battleDefForCurtain = battle
    ? activeBattleDef ?? activeMod.battles.find((b) => b.id === battle.battleId)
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
    !battle &&
      currentScene?.sceneGltfUrl &&
      currentSceneKey &&
      readySceneKey !== currentSceneKey
  );
  const showLoadingCurtain = battle
    ? battleLoading.loading || needsBattleCurtain
    : sceneLoading.loading || needsSceneCurtain;
  const loadingText = battle
    ? battleLoading.name || battle.battleName
    : sceneLoading.name || currentScene?.name;

  const handleToggleBoat = () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const wasOnBoat = renderer.isOnBoat();
    const ok = renderer.toggleBoat();
    if (wasOnBoat && !ok) {
      pushToast('此处不能靠岸！', 'warn');
    }
  };

  // Block background 3D input while loading or any modal/dialogue/shop/ending/blocking event runs.
  // Never let an enclosing story event's isEventBlockingInput lock out an active battle!
  useEffect(() => {
    const blocked = Boolean(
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
  }, [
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
        renderer.playCutsceneTimeline(cmd.name, cmd.tagRole, cmd.speed);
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
      }
    }
    if (maxId > 0) ackCutsceneCommands(maxId);
  }, [cutsceneQueue, ackCutsceneCommands]);

  // Original jyx2 PC keyboard bindings (RewiredInputManager.prefab: Space/Enter, F, C, B, Escape)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const st = useGameStore.getState();
      if (st.cutsceneWaitActive && !st.dialogue) {
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          skipCutsceneWait();
        }
        return;
      }
      if (
        showLoadingCurtain ||
        st.dialogue ||
        st.ending ||
        st.gameOver ||
        st.screenDark ||
        st.pendingBattleSelect ||
        st.pendingOwnerTransfer ||
        st.pendingCastration ||
        st.battleResultSummary
      ) {
        return;
      }

      const k = e.key.toLowerCase();

      if (st.battle) {
        if (e.key === 'Escape') {
          e.preventDefault();
          handleBattleCancelOrUndo();
        } else if (k === 'e') {
          e.preventDefault();
          st.toggleAutoBattle();
        } else if (e.key === ' ' || e.key === 'Home') {
          e.preventDefault();
          rendererRef.current?.recenterBattleCamera();
        }
        return;
      }

      if (st.activeShopId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeShop();
        }
        return;
      }

      if (modal !== 'none') {
        if (e.key === 'Escape') {
          e.preventDefault();
          setModal('none');
        } else if (k === 'c' && modal === 'team') {
          e.preventDefault();
          setModal('none');
        } else if (k === 'b' && modal === 'bag') {
          e.preventDefault();
          setModal('none');
        } else if (k === 'm' && modal === 'map') {
          e.preventDefault();
          setModal('none');
        } else if (e.key === '`' && modal === 'console') {
          e.preventDefault();
          setModal('none');
        }
        return;
      }

      if (st.isEventBlockingInput) return;

      if ((e.key === ' ' || e.key === 'Enter') && boatPrompt && (boatPrompt.mode === 'disembark' || !nearTarget)) {
        e.preventDefault();
        handleToggleBoat();
      } else if ((e.key === ' ' || e.key === 'Enter') && nearTarget) {
        e.preventDefault();
        if (nearTarget.hasInteractive !== false) {
          const targetSnap = { kind: nearTarget.kind, id: nearTarget.id };
          setNearTarget(null);
          void interactWithTarget(targetSnap);
        } else if (nearTarget.hasUseItem) {
          setModal('useitem');
        }
      } else if (k === 'f' && nearTarget?.hasUseItem) {
        e.preventDefault();
        setModal('useitem');
      } else if (k === 'm' && useGameStore.getState().getCurrentScene()?.isWorldMap) {
        e.preventDefault();
        setModal((m) => (m === 'map' ? 'none' : 'map'));
      } else if (k === 'c') {
        e.preventDefault();
        setModal('team');
      } else if (k === 'b') {
        e.preventDefault();
        setModal('bag');
      } else if (e.key === '`') {
        e.preventDefault();
        setModal('console');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setModal('system');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nearTarget, boatPrompt, modal, showLoadingCurtain, interactWithTarget, closeShop, pushToast]);

  useEffect(() => {
    setNearTarget(null);
    const renderer = rendererRef.current;
    if (!renderer || !currentScene) return;
    if (currentScene.sceneGltfUrl) {
      setReadySceneKey(null);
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
      })
    );
    const protStyle = runtime?.party[0]?.modelStyle ?? 'hero';
    const protCharDef = activeMod.characters.find((c) => c.id === runtime?.party[0]?.characterId);
    renderer.loadScene(currentScene, protStyle, protCharDef?.gltfUrl);
    if (runtime) {
      renderer.setPlayerName(runtime.party[0]?.name ?? '小虾米');
      renderer.setPlayerPosition(runtime.playerPos);
      renderer.setRuntimeFlags({
        openedChests: runtime.openedChests,
        openedChestIds: runtime.openedChestIds,
        hiddenEntities: runtime.hiddenEntities,
        triggeredOnce: runtime.triggeredOnce,
        eventOverrides: runtime.eventOverrides,
        fixObjectFlags: runtime.fixObjectFlags,
        sceneObjectStates: runtime.sceneObjectStates,
        worldBoat: runtime.worldBoat ?? null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentScene?.id, activeMod]);

  useEffect(() => {
    if (!rendererRef.current || !runtime) return;
    rendererRef.current.setPlayerName(runtime.party[0]?.name ?? '小虾米');
    rendererRef.current.setRuntimeFlags({
      openedChests: runtime.openedChests,
      openedChestIds: runtime.openedChestIds,
      hiddenEntities: runtime.hiddenEntities,
      triggeredOnce: runtime.triggeredOnce,
      eventOverrides: runtime.eventOverrides,
      fixObjectFlags: runtime.fixObjectFlags,
      sceneObjectStates: runtime.sceneObjectStates,
    });
  }, [
    runtime?.openedChests,
    runtime?.openedChestIds,
    runtime?.hiddenEntities,
    runtime?.triggeredOnce,
    runtime?.eventOverrides,
    runtime?.fixObjectFlags,
    runtime?.sceneObjectStates,
    runtime?.party,
  ]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (!battle) {
      setReadyBattleKey(null);
      setBattleLoading({ loading: false });
      lastLoadedBattleKeyRef.current = null;
      renderer.setMode('explore');
      renderer.syncBattle(null);
      if (wasInBattleRef.current && currentScene) {
        wasInBattleRef.current = false;
        if (currentScene.sceneGltfUrl) {
          setReadySceneKey(null);
        }
        const protStyle = runtime?.party[0]?.modelStyle ?? 'hero';
        const protCharDef = activeMod.characters.find((c) => c.id === runtime?.party[0]?.characterId);
        renderer.loadScene(currentScene, protStyle, protCharDef?.gltfUrl);
        if (runtime) {
          renderer.setPlayerPosition(runtime.playerPos);
          renderer.setRuntimeFlags({
            openedChests: runtime.openedChests,
            openedChestIds: runtime.openedChestIds,
            hiddenEntities: runtime.hiddenEntities,
            triggeredOnce: runtime.triggeredOnce,
            eventOverrides: runtime.eventOverrides,
            fixObjectFlags: runtime.fixObjectFlags,
            sceneObjectStates: runtime.sceneObjectStates,
            worldBoat: runtime.worldBoat ?? null,
          });
        }
      }
      return;
    }

    wasInBattleRef.current = true;
    const battleSessionKey = `${battle.battleId}:${battle.sessionId ?? 0}`;
    const battleDef =
      activeBattleDef ?? activeMod.battles.find((b) => b.id === battle.battleId);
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
    const active = getActiveUnit(battle);
    let reachable: GridCoord[] = [];
    let castable: GridCoord[] = [];
    let inaccessible: GridCoord[] = [];
    let affected: GridCoord[] = [];

    const showPhase2Tiles =
      active &&
      active.team === 'player' &&
      !autoBattle &&
      !active.hasActed &&
      battle.status === 'ongoing' &&
      battleUi.mode !== 'menu' &&
      battleUi.mode !== 'animating';

    if (showPhase2Tiles) {
      if (battleUi.mode === 'move' && !active.hasMoved) {
        reachable = [
          { col: active.col, row: active.row },
          ...getReachableCells(battle, active.unitId, activeMod, modExtensionRuntime),
        ];
      } else if (battleUi.mode === 'skill' && battleUi.selectedSkillId) {
        const skill = activeMod.skills.find((s) => s.id === battleUi.selectedSkillId);
        const learned = active.role.skills.find((s) => s.skillId === battleUi.selectedSkillId);
        if (skill) {
          const lv = learned?.level ?? 1;
          const params = getSkillParamsForLevel(skill, lv);
          castable = getCastableTargets(active, skill, battle.grid, lv);
          if (skill.coverType === 'LINE') {
            inaccessible = [{ col: active.col, row: active.row }];
          }
          if (hoverCell && castable.some((c) => c.col === hoverCell.col && c.row === hoverCell.row)) {
            affected = getAffectedCells(
              { col: active.col, row: active.row },
              hoverCell,
              skill,
              battle.grid,
              lv,
              modExtensionRuntime
            );
          } else if (skill.coverType === 'CROSS' && params.castRange === 0) {
            affected = getAffectedCells(
              { col: active.col, row: active.row },
              { col: active.col, row: active.row },
              skill,
              battle.grid,
              lv,
              modExtensionRuntime
            );
          }
        }
      } else if (
        battleUi.mode === 'item' ||
        battleUi.mode === 'use_poison' ||
        battleUi.mode === 'heal' ||
        battleUi.mode === 'depoison'
      ) {
        castable = getActionTargetableCells(
          battle,
          active.unitId,
          battleUi.mode,
          battleUi.selectedItemId,
          activeMod,
          modExtensionRuntime
        );
        if (hoverCell && castable.some((c) => c.col === hoverCell.col && c.row === hoverCell.row)) {
          affected = [hoverCell];
        }
      }
    }

    renderer.syncBattle(battle, { reachable, castable, inaccessible, affected, hoverCell });
    if (lastLoadedBattleKeyRef.current !== battleSessionKey) {
      lastLoadedBattleKeyRef.current = battleSessionKey;
      void renderer.setBattleSceneAssets(
        battleDef?.battleSceneGltfUrl ?? fallbackSceneGltf,
        effectiveBattleMetaUrl,
        battleSessionKey,
        effectiveShadowOnly
      );
    }
  }, [battle, activeBattleDef, battleUi, autoBattle, hoverCell, activeMod, modExtensionRuntime]);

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
        battleStanceCue.weaponCode
      );
    }
  }, [battleStanceCue, battle]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle || !battleSnapCue) return;
    if (battleSnapCue.key !== lastSnapKeyRef.current) {
      lastSnapKeyRef.current = battleSnapCue.key;
      renderer.snapBattleUnit(
        battleSnapCue.unitId,
        battleSnapCue.coord,
        battleSnapCue.facingRotY
      );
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
        vfxConfig: pendingVfx.vfxConfig,
        castVfx: pendingVfx.castVfx,
        blockVfx: pendingVfx.blockVfx,
        blockVfxAdd: pendingVfx.blockVfxAdd,
        category: pendingVfx.category,
        weaponCode: pendingVfx.weaponCode,
        fromCell: pendingVfx.fromCell,
        cells: pendingVfx.cells,
        attackerUnitId: pendingVfx.attackerUnitId,
        behitDelayMs: pendingVfx.behitDelayMs,
        durationMs: pendingVfx.durationMs,
        isGhostShadowOn: pendingVfx.isGhostShadowOn,
        ghostShadowColor: pendingVfx.ghostShadowColor,
      });

      if (pendingVfx.skillName && pendingVfx.fromCell) {
        const fromCell = pendingVfx.fromCell;
        const skillName = pendingVfx.skillName;
        const calloutId = `skill_${pendingVfx.key}`;
        const nameDelay = pendingVfx.skillNameDelayMs ?? 120;
        const emitCallout = () => {
          const sc = renderer.projectGridCell(fromCell);
          if (!sc) return;
          const callout: FloatingPopup = {
            id: calloutId,
            x: sc.x,
            y: sc.y - 30,
            text: `【${skillName}】`,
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
        for (let idx = 0; idx < items.length; idx++) {
          const p = items[idx];
          const sc = renderer.projectGridCell({ col: p.col, row: p.row });
          if (sc) {
            const jitterX = items.length > 1 ? Math.round((Math.random() - 0.5) * 26) : 0;
            const jitterY = idx * -16;
            projected.push({
              id: p.id,
              x: sc.x + jitterX,
              y: sc.y + jitterY,
              text: p.text,
              tone: p.tone,
            });
          }
        }
        if (projected.length > 0) {
          setPopups((prev) => [...prev, ...projected]);
          schedulePopupTimeout(1180, () => {
            setPopups((prev) =>
              prev.filter((item) => !projected.some((p) => p.id === item.id))
            );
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

  if (!runtime || !currentScene) return null;
  const lead = runtime.party[0];
  const expNeed = lead ? expNeededForLevel(lead.level, lead, modExtensionRuntime) : 100;
  const mainHudExtra: MainHudExtraData | null = modExtensionRuntime?.hasHook('ui.getMainHudExtra')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getMainHudExtra',
        { runtime, scene: currentScene },
        () => null
      ) as MainHudExtraData | null)
    : null;
  const extraQuickBtns = mainHudExtra?.quickButtons
    ? toLuaArray<MainHudExtraButton>(mainHudExtra.quickButtons)
    : [];

  return (
    <div className="relative h-full w-full overflow-hidden bg-black select-none">
      {/* Three.js Canvas */}
      <div ref={containerRef} className="h-full w-full" />

      {/* 1:1 LoadingPanelCanvas solid opaque black curtain: instant cover on load start, clean fade-out once GPU & textures are ready */}
      <div
        className={`fixed inset-0 z-[60] flex items-center justify-center bg-black ${
          showLoadingCurtain
            ? 'pointer-events-auto opacity-100 transition-none'
            : 'pointer-events-none opacity-0 transition-opacity duration-200'
        }`}
      >
        <div className="jyx2-font text-xl tracking-[0.25em] text-stone-200">
          {loadingText ? `载入【${loadingText}】…` : '载入中…'}
        </div>
      </div>

      {/* ScreenVignette & DarkScence */}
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
        {labels.map((lbl) => (
          <div
            key={lbl.id}
            style={{
              left: 0,
              top: 0,
              transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, -100%)`,
            }}
            className="absolute"
          >
            {lbl.kind === 'unit' ? (
              <div className="flex flex-col items-center">
                {(lbl.active || lbl.hovered || lbl.team === 'player') && (
                  <span
                    className="jyx2-font mb-0.5 text-xs tracking-wide drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]"
                    style={{
                      color: lbl.active ? '#FF9610' : lbl.hovered ? '#FDE047' : '#FFFFFF',
                    }}
                  >
                    {lbl.title}
                  </span>
                )}
                <div
                  style={{
                    backgroundImage: `url(${getJyx2UiUrl('Common/image-progressback.png')})`,
                    backgroundSize: '100% 100%',
                  }}
                  className="relative h-2 w-14 overflow-hidden p-[1px] shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                >
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, Math.round((lbl.hpPct ?? 1) * 100)))}%`,
                    }}
                    className="h-full bg-amber-200/85 transition-all duration-700 ease-out"
                  />
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, Math.round((lbl.hpPct ?? 1) * 100)))}%`,
                      backgroundColor:
                        (lbl.poison ?? 0) > 0
                          ? lbl.team === 'player'
                            ? '#22D3EE'
                            : '#D800BD'
                          : lbl.team === 'player'
                            ? '#4ADE80'
                            : '#EE2616',
                    }}
                    className="absolute inset-y-[1px] left-[1px] transition-all duration-150"
                  />
                </div>
              </div>
            ) : (
              <div className="jyx2-font text-sm tracking-wider text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                {lbl.title}
              </div>
            )}
          </div>
        ))}

        {popups.map((p) => (
          <div
            key={p.id}
            style={{
              left: p.x,
              top: p.y,
              textShadow:
                '0 2px 3px rgba(0,0,0,0.98), 0 -1px 2px rgba(0,0,0,0.95), -1px 0 2px rgba(0,0,0,0.95), 1px 0 2px rgba(0,0,0,0.95)',
            }}
            className={`animate-float-up jyx2-font absolute -translate-x-1/2 font-bold tracking-wide whitespace-nowrap ${
              p.tone === 'skill'
                ? 'rounded border border-amber-400/50 bg-black/75 px-2 py-0.5 text-sm text-[#FFDB00]'
                : p.tone === 'item'
                  ? 'text-xl text-[#FDE047]'
                  : p.tone === 'heal'
                    ? 'text-xl text-[#6EE7B7]'
                    : p.tone === 'poison'
                      ? 'text-xl text-[#4ADE80]'
                      : p.tone === 'mp'
                        ? 'text-xl text-[#60A5FA]'
                        : 'text-2xl text-white'
            }`}
          >
            {p.text}
          </div>
        ))}
      </div>

      {/* 1:1 MainUIPanel.prefab + InteractUIPanel.prefab */}
      {!battle && !activeShopId && !ending && !gameOver && !screenDark && !isTimelineActive && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
          {/* Top Bar matching MainUIPanel.prefab (flush Image-left & flush Image-right, only 侠客 / 背包 / 系统) */}
          <div className="flex items-start justify-between">
            {/* Image-left: Protagonist Name (#FF9610) + Level + Exp + MapName (White) */}
            {lead && (
              <div className="pointer-events-auto jyx2-frame-sm jyx2-font flex flex-wrap items-center gap-x-5 gap-y-0.5 px-5 py-1.5 text-left text-xl tracking-wider md:text-2xl">
                <span style={{ color: '#FF9610' }}>{lead.name}</span>
                <span className="text-white">{lead.level}级</span>
                <span className="text-white">
                  经验：{lead.exp}/{expNeed}
                </span>
                <span className="text-white">
                  {currentScene.id === '70' || currentScene.name === '小虾米居'
                    ? `${lead.name}居`
                    : currentScene.name}
                </span>
                {mainHudExtra?.difficultyBadge && (
                  <span className="rounded border border-amber-400/50 bg-amber-950/75 px-2 py-0.5 text-sm text-[#FFDB00]">
                    {mainHudExtra.difficultyBadge}
                  </span>
                )}
                {mainHudExtra?.statusText && (
                  <span className="text-base text-amber-200">{mainHudExtra.statusText}</span>
                )}
              </div>
            )}

            {/* Image-right: 侠客 / 背包 / 系统 (+ MOD custom quick buttons) */}
            <div className="pointer-events-auto flex items-start">
              {extraQuickBtns.map((btn) => (
                <button
                  key={btn.id}
                  onClick={() => {
                    if (!dialogue && !isEventBlockingInput) {
                      void invokeCustomLuaApi(btn.actionApi, []);
                    }
                  }}
                  className="jyx2-btn mr-2 px-3 py-1 text-base"
                  style={{ color: '#FFDB00' }}
                >
                  {btn.label}
                </button>
              ))}
              {returnToEditorAfterTest && (
                <button
                  onClick={returnToEditor}
                  className="jyx2-btn mr-2 flex items-center gap-1 px-3 py-1 text-base"
                  style={{ color: '#38bdf8' }}
                >
                  <Hammer className="h-3.5 w-3.5" />
                  <span>返回编辑器</span>
                </button>
              )}

              <div className="jyx2-frame-sm jyx2-font flex items-center gap-7 px-6 py-1.5 text-xl tracking-widest md:text-2xl">
                <button
                  onClick={() => {
                    if (!dialogue && !isEventBlockingInput) setModal('team');
                  }}
                  className="transition hover:brightness-125"
                  style={{ color: '#FF9610' }}
                >
                  侠客
                </button>
                <button
                  onClick={() => {
                    if (!dialogue && !isEventBlockingInput) setModal('bag');
                  }}
                  className="transition hover:brightness-125"
                  style={{ color: '#FF9610' }}
                >
                  背包
                </button>
                <button
                  onClick={() => {
                    if (!dialogue && !isEventBlockingInput) setModal('system');
                  }}
                  className="transition hover:brightness-125"
                  style={{ color: '#FF9610' }}
                >
                  系统
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Row: Compass (BigMap) / Coarse-Pointer D-Pad + InteractUIPanel (Bottom-Right) */}
          <div className="flex items-end justify-between px-4 pb-5">
            <div className="flex flex-col gap-2">
              {currentScene.isWorldMap &&
                (runtime.flags['获得罗盘'] === 1 ||
                  runtime.inventory.some((e) => e.itemId === '182' && e.count > 0)) && (
                  <div className="pointer-events-auto jyx2-frame-sm jyx2-font flex items-center gap-3 px-3 py-0.5 text-base text-white">
                    {runtime.worldBoat?.onBoat ? (
                      <span>
                        船({Math.floor(runtime.playerPos.z)},{Math.floor(runtime.playerPos.x)})
                      </span>
                    ) : (
                      <>
                        <span>
                          人({Math.floor(runtime.playerPos.z)},{Math.floor(runtime.playerPos.x)})
                        </span>
                        {runtime.worldBoat && (
                          <span className="text-sky-300">
                            船({Math.round(runtime.worldBoat.z)},{Math.round(runtime.worldBoat.x)})
                          </span>
                        )}
                      </>
                    )}
                  </div>
                )}

              {/* Touch-only Virtual D-Pad matching original mobile UI */}
              <div className="pointer-events-auto hidden grid-cols-3 gap-1 rounded bg-black/50 p-1.5 [@media(pointer:coarse)]:grid">
                <div />
                <button
                  onPointerDown={() => rendererRef.current?.setVirtualInput(0, -1)}
                  onPointerUp={() => rendererRef.current?.setVirtualInput(0, 0)}
                  onPointerLeave={() => rendererRef.current?.setVirtualInput(0, 0)}
                  className="h-9 w-9 rounded border border-white/30 bg-black/70 text-xs text-white"
                >
                  ▲
                </button>
                <div />
                <button
                  onPointerDown={() => rendererRef.current?.setVirtualInput(-1, 0)}
                  onPointerUp={() => rendererRef.current?.setVirtualInput(0, 0)}
                  onPointerLeave={() => rendererRef.current?.setVirtualInput(0, 0)}
                  className="h-9 w-9 rounded border border-white/30 bg-black/70 text-xs text-white"
                >
                  ◀
                </button>
                <div />
                <button
                  onPointerDown={() => rendererRef.current?.setVirtualInput(1, 0)}
                  onPointerUp={() => rendererRef.current?.setVirtualInput(0, 0)}
                  onPointerLeave={() => rendererRef.current?.setVirtualInput(0, 0)}
                  className="h-9 w-9 rounded border border-white/30 bg-black/70 text-xs text-white"
                >
                  ▶
                </button>
                <div />
                <button
                  onPointerDown={() => rendererRef.current?.setVirtualInput(0, 1)}
                  onPointerUp={() => rendererRef.current?.setVirtualInput(0, 0)}
                  onPointerLeave={() => rendererRef.current?.setVirtualInput(0, 0)}
                  className="h-9 w-9 rounded border border-white/30 bg-black/70 text-xs text-white"
                >
                  ▼
                </button>
                <div />
              </div>
            </div>

            {/* 1:1 InteractUIPanel (Anchored Bottom-Right: InteractiveButton1 / InteractiveButton2 + Boat Prompt) */}
            {!dialogue && !isEventRunning && !isEventBlockingInput && modal === 'none' && (nearTarget || boatPrompt) && (
              <div className="pointer-events-auto flex flex-col items-end gap-2 pr-2 pb-2">
                {boatPrompt && (boatPrompt.mode === 'disembark' || !nearTarget) && (
                  <button
                    onClick={handleToggleBoat}
                    className="jyx2-btn flex min-w-[200px] items-center justify-between gap-2 px-5 py-1.5 text-2xl tracking-wider"
                  >
                    <span>{boatPrompt.label}</span>
                    <span className="text-xs text-[#FFDB00]">[Space]</span>
                  </button>
                )}
                {nearTarget && nearTarget.hasInteractive !== false && (
                  <button
                    onClick={() => {
                      const targetSnap = { kind: nearTarget.kind, id: nearTarget.id };
                      setNearTarget(null);
                      void interactWithTarget(targetSnap);
                    }}
                    className="jyx2-btn flex min-w-[200px] items-center justify-between gap-2 px-5 py-1.5 text-2xl tracking-wider"
                  >
                    <span>
                      {nearTarget.kind === 'portal'
                        ? nearTarget.label
                        : nearTarget.kind === 'chest'
                          ? `查看 · ${nearTarget.label}`
                          : `对话 · ${nearTarget.label}`}
                    </span>
                    <span className="text-xs text-[#FFDB00]">[Space]</span>
                  </button>
                )}
                {nearTarget?.hasUseItem && (
                  <button
                    onClick={() => setModal('useitem')}
                    className="jyx2-btn flex min-w-[200px] items-center justify-between gap-2 px-5 py-1.5 text-2xl tracking-wider"
                  >
                    <span>使用物品</span>
                    <span className="text-xs text-[#FFDB00]">
                      {nearTarget.hasInteractive === false ? '[Space]' : '[F]'}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {battle && (
        <BattleHUD
          hoverCell={hoverCell}
          onCancelOrUndo={handleBattleCancelOrUndo}
          onFocusUnit={(uid) => rendererRef.current?.focusBattleUnit(uid)}
        />
      )}

      {/* Cutscene Wait Skip Overlay (allows instant click/Space skip during Timeline pauses) */}
      {cutsceneWaitActive && !dialogue && (
        <div
          onClick={skipCutsceneWait}
          className="fixed inset-0 z-30 flex cursor-pointer items-end justify-center pb-6"
        >
          <div className="jyx2-frame-sm jyx2-font px-5 py-1.5 text-sm tracking-wider text-[#FFDB00]">
            剧情演出中… 点击或按空格键继续
          </div>
        </div>
      )}

      {/* Toast Stack (framed with jyx2 image-kuangjy) */}
      <div className="pointer-events-none fixed right-4 top-16 z-50 space-y-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`jyx2-frame-sm jyx2-font px-4 py-1 text-base tracking-wide ${
              t.tone === 'warn'
                ? 'text-red-300'
                : t.tone === 'success'
                  ? 'text-[#EFCB28]'
                  : 'text-white'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Modals */}
      <DialogueModal />
      <ShopModal />
      <CustomModPanelModal />
      <EndingModal />
      <GameOverModal />
      <BattleSelectRoleModal />
      <OwnerTransferConfirmModal />
      <CastrationConfirmModal />
      {modal === 'team' && <TeamModal onClose={() => setModal('none')} />}
      {modal === 'bag' && <BagModal onClose={() => setModal('none')} />}
      {modal === 'useitem' && nearTarget && (
        <BagModal
          onClose={() => setModal('none')}
          onSelectForEvent={(itemId) => {
            setModal('none');
            void interactWithTarget({ kind: nearTarget.kind, id: nearTarget.id }, itemId);
          }}
        />
      )}
      {modal === 'system' && <SystemModal onClose={() => setModal('none')} />}
      {modal === 'console' && (
        <SystemModal initialView="console" onClose={() => setModal('none')} />
      )}
      {modal === 'map' && currentScene.isWorldMap && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="jyx2-frame flex max-h-[82vh] w-full max-w-2xl flex-col p-5">
            <div className="flex items-center justify-between gap-3 border-b border-white/15 pb-3">
              <h2 className="jyx2-font text-2xl text-[#FF9610]">江湖地点索引</h2>
              <input
                value={mapQuery}
                onChange={(e) => setMapQuery(e.target.value)}
                placeholder="搜索地名…"
                className="jyx2-frame-sm jyx2-font w-44 bg-transparent px-3 py-0.5 text-sm text-white focus:outline-none"
              />
              <button
                onClick={() => setModal('none')}
                className="jyx2-btn px-4 py-1 text-base"
              >
                关闭
              </button>
            </div>
            <div className="mt-4 grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3">
              {currentScene.portals
                .filter((p) => !mapQuery.trim() || p.label.includes(mapQuery.trim()))
                .map((p) => {
                  const isLocked =
                    !runtime.flags.openall &&
                    runtime.flags[`SceneEntraceCondition_${p.targetSceneId}`] !== 0 &&
                    ((p.enterCondition === 1) ||
                      (p.enterCondition === 2 && !runtime.party.some((r) => r.qinggong >= 75)));
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        setModal('none');
                        teleportToScene(p.targetSceneId);
                      }}
                      className={`jyx2-frame-sm jyx2-selection px-3 py-2 text-left ${
                        isLocked ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="jyx2-font text-lg text-[#FF9610]">{p.label}</span>
                        {isLocked && (
                          <span className="text-[11px] text-amber-300">未解锁</span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-300">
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
