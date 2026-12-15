import React, { useEffect, useRef, useState } from 'react';
import { Hammer } from 'lucide-react';
import { getJyx2UiUrl } from '../../assets/jyx2Assets';
import {
  getActionTargetableCells,
  getAffectedCells,
  getActiveUnit,
  getCastableTargets,
  getReachableCells,
  type GridCoord,
} from '../../core/battle/battleEngine';
import { expNeededForLevel } from '../../core/rpg/roleLogic';
import {
  SceneRenderer,
  type ScreenLabelItem,
} from '../../engine/SceneRenderer';
import { useGameStore } from '../../store/gameStore';
import { BattleHUD } from './BattleHUD';
import {
  BagModal,
  DialogueModal,
  EndingModal,
  ShopModal,
  SystemModal,
  TeamModal,
} from './GameModals';

interface FloatingPopup {
  id: string;
  x: number;
  y: number;
  text: string;
  tone: 'damage' | 'heal' | 'poison' | 'info' | 'skill';
}

export const GamePlayView: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);

  const {
    activeMod,
    runtime,
    battle,
    dialogue,
    activeShopId,
    ending,
    isEventRunning,
    cutsceneWaitActive,
    cutsceneQueue,
    battleUi,
    battleSpeed,
    pendingVfx,
    lastMovePath,
    graphicsQuality,
    viewportMode,
    screenDark,
    screenVignette,
    returnToEditorAfterTest,
    toasts,
    updatePlayerPos,
    ackCutsceneCommands,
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
  const [modal, setModal] = useState<'none' | 'team' | 'bag' | 'system' | 'useitem' | 'map'>('none');
  const [mapQuery, setMapQuery] = useState('');
  const [sceneLoading, setSceneLoading] = useState<{ loading: boolean; name?: string }>({
    loading: false,
  });
  const [readySceneKey, setReadySceneKey] = useState<string | null>(null);
  const [readyBattleId, setReadyBattleId] = useState<string | null>(null);
  const activeSceneKeyRef = useRef<string | null>(null);
  const activeBattleIdRef = useRef<string | null>(null);
  const wasInBattleRef = useRef(false);
  const lastVfxKeyRef = useRef<number>(0);
  const lastPopupSigRef = useRef<string>('');

  const handleBattleCancelOrUndo = () => {
    const st = useGameStore.getState();
    if (!st.battle) return;
    const active = getActiveUnit(st.battle);
    if (!active || active.team !== 'player' || st.autoBattle || active.hasActed) return;
    if (
      st.battleUi.mode === 'skill' ||
      st.battleUi.mode === 'item' ||
      st.battleUi.mode === 'use_poison' ||
      st.battleUi.mode === 'heal' ||
      st.battleUi.mode === 'depoison'
    ) {
      st.setBattleMode({ mode: active.hasMoved ? 'idle' : 'move' });
    } else if (active.hasMoved) {
      st.performBattleUndoMove();
    }
  };

  const callbacksRef = useRef({
    updatePlayerPos,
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

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const renderer = new SceneRenderer(el, {
      onPlayerMove: (pos) => callbacksRef.current.updatePlayerPos(pos),
      onNearInteractable: (target) => setNearTarget(target),
      onInteractClick: (target) => void callbacksRef.current.interactWithTarget(target),
      onTriggerEnter: (trigId) => void callbacksRef.current.triggerSceneEventById(trigId),
      onBattleCellHover: (coord) => setHoverCell(coord),
      onBattleCellClick: (coord) => {
        const st = useGameStore.getState();
        if (!st.battle) return;
        const active = getActiveUnit(st.battle);
        if (!active || active.team !== 'player' || st.autoBattle) return;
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
        if (!loading) {
          if (activeBattleIdRef.current) {
            const bid = activeBattleIdRef.current;
            setReadyBattleId(bid);
            callbacksRef.current.notifyBattleVisualReady(bid);
          } else if (activeSceneKeyRef.current) {
            setReadySceneKey(activeSceneKeyRef.current);
          }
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

  const currentScene = activeMod.scenes.find((s) => s.id === runtime?.sceneId);
  const currentSceneKey = currentScene ? `${activeMod.meta.id}:${currentScene.id}` : null;
  activeSceneKeyRef.current = currentSceneKey;
  activeBattleIdRef.current = battle?.battleId ?? null;

  const battleDefForCurtain = battle
    ? activeMod.battles.find((b) => b.id === battle.battleId)
    : undefined;
  const needsBattleCurtain = Boolean(
    battle &&
      battleDefForCurtain?.battleSceneGltfUrl &&
      readyBattleId !== battle.battleId
  );
  const needsSceneCurtain = Boolean(
    !battle &&
      currentScene?.sceneGltfUrl &&
      currentSceneKey &&
      readySceneKey !== currentSceneKey
  );
  const showLoadingCurtain = sceneLoading.loading || needsBattleCurtain || needsSceneCurtain;

  // Block background 3D exploration input while loading or any modal/dialogue/shop/ending/event runs
  useEffect(() => {
    const blocked = Boolean(
      showLoadingCurtain || dialogue || activeShopId || ending || modal !== 'none' || isEventRunning
    );
    rendererRef.current?.setInputBlocked(blocked);
  }, [showLoadingCurtain, dialogue, activeShopId, ending, modal, isEventRunning]);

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
        renderer.movePlayerToNamedNode(cmd.targetName);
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
      if (st.dialogue || st.ending) return;

      const k = e.key.toLowerCase();

      if (st.battle) {
        if (e.key === 'Escape') {
          e.preventDefault();
          handleBattleCancelOrUndo();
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
        }
        return;
      }

      if (st.isEventRunning) return;

      if ((e.key === ' ' || e.key === 'Enter') && nearTarget) {
        e.preventDefault();
        if (nearTarget.hasInteractive !== false) {
          void interactWithTarget({ kind: nearTarget.kind, id: nearTarget.id });
        } else if (nearTarget.hasUseItem) {
          setModal('useitem');
        }
      } else if (k === 'f' && nearTarget?.hasUseItem) {
        e.preventDefault();
        setModal('useitem');
      } else if (k === 'c') {
        e.preventDefault();
        setModal('team');
      } else if (k === 'b') {
        e.preventDefault();
        setModal('bag');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setModal('system');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nearTarget, modal, interactWithTarget, closeShop]);

  useEffect(() => {
    setNearTarget(null);
    const renderer = rendererRef.current;
    if (!renderer || !currentScene) return;
    if (currentScene.sceneGltfUrl) {
      setReadySceneKey(null);
    }
    renderer.setCharacterCatalog(
      activeMod.characters.map((c) => ({
        id: c.id,
        name: c.name,
        modelStyle: c.modelStyle,
        gltfUrl: c.gltfUrl,
      }))
    );
    const protStyle = runtime?.party[0]?.modelStyle ?? 'hero';
    const protCharDef = activeMod.characters.find((c) => c.id === runtime?.party[0]?.characterId);
    renderer.loadScene(currentScene, protStyle, protCharDef?.gltfUrl);
    if (runtime) {
      renderer.setPlayerName(runtime.party[0]?.name ?? '小虾米');
      renderer.setPlayerPosition(runtime.playerPos);
      renderer.setRuntimeFlags({
        openedChests: runtime.openedChests,
        hiddenEntities: runtime.hiddenEntities,
        triggeredOnce: runtime.triggeredOnce,
        eventOverrides: runtime.eventOverrides,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentScene?.id, activeMod]);

  useEffect(() => {
    if (!rendererRef.current || !runtime) return;
    rendererRef.current.setPlayerName(runtime.party[0]?.name ?? '小虾米');
    rendererRef.current.setRuntimeFlags({
      openedChests: runtime.openedChests,
      hiddenEntities: runtime.hiddenEntities,
      triggeredOnce: runtime.triggeredOnce,
      eventOverrides: runtime.eventOverrides,
    });
  }, [runtime?.openedChests, runtime?.hiddenEntities, runtime?.triggeredOnce, runtime?.eventOverrides, runtime?.party]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (!battle) {
      setReadyBattleId(null);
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
            hiddenEntities: runtime.hiddenEntities,
            triggeredOnce: runtime.triggeredOnce,
            eventOverrides: runtime.eventOverrides,
          });
        }
      }
      return;
    }

    wasInBattleRef.current = true;
    const battleDef = activeMod.battles.find((b) => b.id === battle.battleId);
    void renderer.setBattleSceneAssets(
      battleDef?.battleSceneGltfUrl,
      battleDef?.battleSceneMetaUrl,
      battle.battleId
    );
    renderer.setMode('battle');
    const active = getActiveUnit(battle);
    let reachable: GridCoord[] = [];
    let castable: GridCoord[] = [];
    let affected: GridCoord[] = [];

    if (active && active.team === 'player' && battle.status === 'ongoing') {
      if (battleUi.mode === 'move' && !active.hasMoved) {
        reachable = getReachableCells(battle, active.unitId, activeMod);
      } else if (battleUi.mode === 'skill' && battleUi.selectedSkillId && !active.hasActed) {
        const skill = activeMod.skills.find((s) => s.id === battleUi.selectedSkillId);
        const learned = active.role.skills.find((s) => s.skillId === battleUi.selectedSkillId);
        if (skill) {
          const lv = learned?.level ?? 1;
          castable = getCastableTargets(active, skill, battle.grid, lv);
          if (hoverCell && castable.some((c) => c.col === hoverCell.col && c.row === hoverCell.row)) {
            affected = getAffectedCells(
              { col: active.col, row: active.row },
              hoverCell,
              skill,
              battle.grid,
              lv
            );
          }
        }
      } else if (
        (battleUi.mode === 'item' ||
          battleUi.mode === 'use_poison' ||
          battleUi.mode === 'heal' ||
          battleUi.mode === 'depoison') &&
        !active.hasActed
      ) {
        castable = getActionTargetableCells(
          battle,
          active.unitId,
          battleUi.mode,
          battleUi.selectedItemId,
          activeMod
        );
        if (hoverCell && castable.some((c) => c.col === hoverCell.col && c.row === hoverCell.row)) {
          affected = [hoverCell];
        }
      }
    }

    renderer.syncBattle(battle, { reachable, castable, affected, hoverCell });
  }, [battle, battleUi, hoverCell, activeMod]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle) return;
    if (lastMovePath) {
      renderer.playBattleUnitPath(lastMovePath.unitId, lastMovePath.path);
    }
  }, [lastMovePath, battle]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !battle) {
      lastVfxKeyRef.current = 0;
      lastPopupSigRef.current = '';
      return;
    }

    let impactDelay = 0;
    if (pendingVfx && pendingVfx.key !== lastVfxKeyRef.current) {
      lastVfxKeyRef.current = pendingVfx.key;
      impactDelay = pendingVfx.impactDelayMs ?? 0;
      renderer.playSkillVfx({
        style: pendingVfx.style,
        category: pendingVfx.category,
        fromCell: pendingVfx.fromCell,
        cells: pendingVfx.cells,
        attackerUnitId: pendingVfx.attackerUnitId,
      });

      if (pendingVfx.skillName && pendingVfx.fromCell) {
        const sc = renderer.projectGridCell(pendingVfx.fromCell);
        if (sc) {
          const calloutId = `skill_${pendingVfx.key}`;
          const callout: FloatingPopup = {
            id: calloutId,
            x: sc.x,
            y: sc.y - 30,
            text: `【${pendingVfx.skillName}】`,
            tone: 'skill',
          };
          setPopups((prev) => [...prev, callout]);
          setTimeout(() => {
            setPopups((prev) => prev.filter((item) => item.id !== calloutId));
          }, 1150);
        }
      }
    }

    const popupSig = battle.lastPopups.map((p) => p.id).join(',');
    if (battle.lastPopups.length > 0 && popupSig !== lastPopupSigRef.current) {
      lastPopupSigRef.current = popupSig;
      const items = battle.lastPopups;
      const spawnPopups = () => {
        const projected: FloatingPopup[] = [];
        for (const p of items) {
          const sc = renderer.projectGridCell({ col: p.col, row: p.row });
          if (sc) {
            projected.push({
              id: p.id,
              x: sc.x,
              y: sc.y,
              text: p.text,
              tone: p.tone,
            });
          }
        }
        if (projected.length > 0) {
          setPopups((prev) => [...prev, ...projected]);
          setTimeout(() => {
            setPopups((prev) =>
              prev.filter((item) => !projected.some((p) => p.id === item.id))
            );
          }, 1180);
        }
      };

      if (impactDelay > 0) {
        setTimeout(spawnPopups, impactDelay);
      } else {
        spawnPopups();
      }
    }
  }, [pendingVfx, battle]);

  if (!runtime || !currentScene) return null;
  const lead = runtime.party[0];
  const expNeed = lead ? expNeededForLevel(lead.level) : 100;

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
          {sceneLoading.name ? `载入【${sceneLoading.name}】…` : '载入中…'}
        </div>
      </div>

      {/* ScreenVignette & DarkScence */}
      {screenVignette && (
        <div className="pointer-events-none fixed inset-0 z-10 bg-[radial-gradient(circle,_transparent_45%,_rgba(0,0,0,0.85)_100%)]" />
      )}
      <div
        className={`pointer-events-none fixed inset-0 z-40 bg-black transition-opacity duration-300 ${
          screenDark ? 'opacity-100' : 'opacity-0'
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
                  className="h-2 w-14 p-[1px] shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                >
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
                    className="h-full transition-all duration-200"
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
                : p.tone === 'heal'
                  ? 'text-xl text-emerald-300'
                  : p.tone === 'poison'
                    ? 'text-xl text-purple-300'
                    : 'text-2xl text-white'
            }`}
          >
            {p.text}
          </div>
        ))}
      </div>

      {/* 1:1 MainUIPanel.prefab + InteractUIPanel.prefab (hidden during dialogue/shop/battle/cutscene) */}
      {!battle && !dialogue && !activeShopId && !isEventRunning && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
          {/* Top Bar matching MainUIPanel.prefab (flush Image-left & flush Image-right, only 侠客 / 背包 / 系统) */}
          <div className="flex items-start justify-between">
            {/* Image-left: Protagonist Name (#FF9610) + Level + Exp + MapName (White) */}
            {lead && (
              <button
                onClick={() => setModal('team')}
                className="pointer-events-auto jyx2-frame-sm jyx2-font flex flex-wrap items-center gap-x-5 gap-y-0.5 px-5 py-1.5 text-left text-xl tracking-wider transition hover:brightness-110 md:text-2xl"
              >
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
              </button>
            )}

            {/* Image-right: 侠客 / 背包 / 系统 ONLY */}
            <div className="pointer-events-auto flex items-start">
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
                  onClick={() => setModal('team')}
                  className="transition hover:brightness-125"
                  style={{ color: '#FF9610' }}
                >
                  侠客
                </button>
                <button
                  onClick={() => setModal('bag')}
                  className="transition hover:brightness-125"
                  style={{ color: '#FF9610' }}
                >
                  背包
                </button>
                <button
                  onClick={() => setModal('system')}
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
              {currentScene.isWorldMap && (
                <div className="pointer-events-auto flex items-center gap-3">
                  <span className="jyx2-font text-lg text-white">
                    人({Math.round(runtime.playerPos.z)},{Math.round(runtime.playerPos.x)})
                  </span>
                  <button
                    onClick={() => setModal('map')}
                    className="jyx2-btn px-3 py-0.5 text-sm"
                  >
                    地点索引
                  </button>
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

            {/* 1:1 InteractUIPanel (Anchored Bottom-Right: InteractiveButton1 / InteractiveButton2) */}
            {nearTarget && (
              <div className="pointer-events-auto flex flex-col items-end gap-2 pr-2 pb-2">
                {nearTarget.hasUseItem && (
                  <button
                    onClick={() => setModal('useitem')}
                    className="jyx2-btn min-w-[200px] px-5 py-1.5 text-center text-2xl tracking-wider"
                  >
                    使用物品
                  </button>
                )}
                {nearTarget.hasInteractive !== false && (
                  <button
                    onClick={() =>
                      void interactWithTarget({ kind: nearTarget.kind, id: nearTarget.id })
                    }
                    className="jyx2-btn min-w-[200px] px-5 py-1.5 text-center text-2xl tracking-wider"
                  >
                    {nearTarget.kind === 'portal'
                      ? nearTarget.label
                      : `交互 · ${nearTarget.label}`}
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
      <EndingModal />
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
                .map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setModal('none');
                      teleportToScene(p.targetSceneId);
                    }}
                    className="jyx2-frame-sm jyx2-selection px-3 py-2 text-left"
                  >
                    <div className="jyx2-font text-lg text-[#FF9610]">{p.label}</div>
                    <div className="text-[11px] text-stone-300">
                      ({Math.round(p.position.z)}, {Math.round(p.position.x)})
                    </div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
