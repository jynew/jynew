import { create } from 'zustand';
import { audioEngine } from '../assets/audioEngine';
import { fetchSceneMeta } from '../engine/core/AssetCache';
import {
  advanceTurn,
  applyBattleVictoryRewards,
  computeBestAIAction,
  createBattleState,
  deferTurnWait,
  executeDepoisonAction,
  executeHealAction,
  executeItemInBattle,
  executeMove,
  executeRest,
  executeSkill,
  executeUsePoison,
  getActiveUnit,
  retreatBattle,
  revertMove,
  type BattleState,
  type GridCoord,
} from '../core/battle/battleEngine';
import { runEventGraph, type EventRuntimeBridge } from '../core/events/eventRunner';
import {
  runJyx2LuaScript,
  type Jyx2LuaBridgeHost,
} from '../core/events/luaEventRunner';
import {
  addInventoryItem,
  applyExpAndLevelUp,
  createRoleInstance,
  depoisonAllyOutOfBattle,
  healAllyOutOfBattle,
  removeInventoryItem,
  restParty,
  useItemOnRole,
} from '../core/rpg/roleLogic';
import type { BattleDef, ModPackage, SceneDef, SkillCategory } from '../core/schema/modSchema';
import type { GameSaveData, InventoryEntry, RoleInstance } from '../core/schema/saveSchema';
import { SAMPLE_MOD } from '../data/sampleMod';
import {
  deleteStoredMod,
  listSaveSlots,
  listStoredMods,
  saveGameSlot,
  saveStoredMod,
} from '../platform/storage';

export type AppMode = 'title' | 'playing' | 'editor';

export interface CutsceneCommand {
  id: number;
  type: 'face' | 'timeline' | 'stop_timeline' | 'move';
  dir?: number;
  name?: string;
  tagRole?: string;
  speed?: number;
  targetName?: string;
}

export type DialoguePrompt =
  | {
      kind: 'talk';
      speakerId: string;
      speakerName: string;
      portraitId: string;
      text: string;
      side: 'left' | 'right';
      resolve: () => void;
    }
  | {
      kind: 'message';
      text: string;
      resolve: () => void;
    }
  | {
      kind: 'yesno';
      prompt: string;
      resolve: (yes: boolean) => void;
    }
  | {
      kind: 'choice';
      prompt: string;
      options: string[];
      resolve: (index: number) => void;
    };

export interface EndingState {
  title: string;
  summary: string;
  endingKind: 'good' | 'neutral' | 'bad';
  resolve: () => void;
}

export interface EventOverride {
  interactiveEventId?: string;
  useItemEventId?: string;
  enterEventId?: string;
  visible?: boolean;
  eventNum?: number;
}

export interface GameRuntimeState {
  sceneId: string;
  playerPos: { x: number; y: number; z: number; rotY: number };
  lastWorldPos?: { x: number; y: number; z: number; rotY: number };
  silver: number;
  party: RoleInstance[];
  inventory: InventoryEntry[];
  flags: Record<string, boolean | number | string>;
  openedChests: string[];
  triggeredOnce: string[];
  hiddenEntities: string[];
  eventOverrides: Record<string, EventOverride>;
  questLog: string[];
  startedAtMs: number;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warn';
}

export interface BattleUiMode {
  mode: 'idle' | 'move' | 'skill' | 'item' | 'use_poison' | 'heal' | 'depoison';
  selectedSkillId?: string;
  selectedItemId?: string;
}

export interface BattleMovePathPayload {
  unitId: string;
  path: GridCoord[];
  key: number;
}

export interface BattleResultSummary {
  battleName: string;
  outcome: 'victory' | 'defeat' | 'retreated';
  lines: string[];
  resolve: () => void;
}

import type { GraphicsQuality, ViewportMode } from '../engine/core/types';

function loadSavedQuality(): GraphicsQuality {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('jyx3_graphics_quality') : null;
    if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'extreme') return raw;
  } catch {
    // Ignore storage restriction
  }
  return 'extreme';
}

function loadSavedViewportMode(): ViewportMode {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('jyx3_viewport_mode') : null;
    if (raw === 'topdown' || raw === 'topdown_close' || raw === 'follow') return raw;
  } catch {
    // Ignore storage restriction
  }
  return 'topdown';
}

interface PendingVfxPayload {
  style: string;
  skillName?: string;
  category?: SkillCategory;
  fromCell?: GridCoord;
  cells: GridCoord[];
  attackerUnitId?: string;
  impactDelayMs?: number;
  key: number;
}

interface GameStoreState {
  appMode: AppMode;
  returnToEditorAfterTest: boolean;
  activeMod: ModPackage;
  builtinMods: Array<{ id: string; label: string; subtitle: string; url?: string }>;
  loadingMod: boolean;
  customMods: ModPackage[];
  saves: GameSaveData[];
  runtime: GameRuntimeState | null;
  battle: BattleState | null;
  battleBanner: string | null;
  battleUi: BattleUiMode;
  autoBattle: boolean;
  battleSpeed: 1 | 2;
  graphicsQuality: GraphicsQuality;
  viewportMode: ViewportMode;
  battleResultSummary: BattleResultSummary | null;
  pendingVfx: PendingVfxPayload | null;
  lastMovePath: BattleMovePathPayload | null;
  dialogue: DialoguePrompt | null;
  activeShopId: string | null;
  shopResolve: (() => void) | null;
  ending: EndingState | null;
  isEventRunning: boolean;
  cutsceneWaitActive: boolean;
  cutsceneQueue: CutsceneCommand[];
  screenDark: boolean;
  screenVignette: boolean;
  toasts: ToastMessage[];
  audioMuted: boolean;

  initPersistence: () => Promise<void>;
  selectBuiltinMod: (modId: string) => Promise<void>;
  setActiveMod: (mod: ModPackage) => void;
  saveCustomMod: (mod: ModPackage) => Promise<void>;
  removeCustomMod: (modId: string) => Promise<void>;
  setAppMode: (mode: AppMode) => void;
  toggleAudio: () => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setViewportMode: (mode: ViewportMode) => void;
  pushToast: (text: string, tone?: 'info' | 'success' | 'warn') => void;
  ackCutsceneCommands: (upToId: number) => void;
  skipCutsceneWait: () => void;
  runDebugCommand: (rawCmd: string) => Promise<boolean>;

  startNewGame: (
    protagonistRole?: RoleInstance,
    fromEditor?: boolean,
    startSceneOverride?: string
  ) => void;
  exitToTitle: () => void;
  returnToEditor: () => void;

  getCurrentScene: () => SceneDef | undefined;
  updatePlayerPos: (pos: { x: number; y: number; z: number; rotY: number }) => void;
  interactWithTarget: (
    target: { kind: 'npc' | 'chest' | 'portal'; id: string },
    useItemId?: string
  ) => Promise<void>;
  triggerSceneEventById: (triggerId: string) => Promise<void>;
  runEventById: (
    eventId: string,
    ctx?: { eventIndex?: number; entityKey?: string; useItemId?: string }
  ) => Promise<void>;
  teleportToScene: (sceneId: string) => void;

  useOrEquipInventoryItem: (itemId: string, roleIndex: number) => void;
  healPartyMemberOutOfBattle: (healerIdx: number, targetIdx: number) => void;
  depoisonPartyMemberOutOfBattle: (healerIdx: number, targetIdx: number) => void;
  leavePartyMember: (roleIdx: number) => Promise<void>;
  buyShopItem: (shopId: string, itemId: string) => void;
  closeShop: () => void;

  saveToSlot: (slotId: string, label?: string) => Promise<void>;
  loadFromSave: (save: GameSaveData) => void;

  // Battle actions
  setBattleMode: (ui: BattleUiMode) => void;
  notifyBattleVisualReady: (battleId: string) => void;
  toggleAutoBattle: () => void;
  toggleBattleSpeed: () => void;
  performBattleMove: (to: GridCoord) => void;
  performBattleUndoMove: () => boolean;
  performBattleSkill: (skillId: string, targetPos: GridCoord) => void;
  performBattleItem: (itemId: string, targetPos: GridCoord) => void;
  performBattleSelfItem: (itemId: string) => void;
  performBattleUsePoison: (targetPos: GridCoord) => void;
  performBattleHeal: (targetPos: GridCoord) => void;
  performBattleDepoison: (targetPos: GridCoord) => void;
  performBattleWait: () => void;
  performBattleRest: () => void;
  performBattleEndTurn: () => void;
  performBattleRetreat: () => void;
}

let battlePromiseResolver: ((outcome: 'victory' | 'defeat' | 'retreated') => void) | null = null;
let battleVisualReadyResolver: ((battleId: string) => void) | null = null;
let pendingVisualReadyBattleId: string | null = null;
let cutsceneWaitResolver: (() => void) | null = null;
let nextCutsceneCmdId = 1;
const loadedBuiltinCache = new Map<string, ModPackage>();

function cloneMod(mod: ModPackage): ModPackage {
  return JSON.parse(JSON.stringify(mod)) as ModPackage;
}

function getOverrideKey(sceneId: string, eventIndex: number): string {
  return `${sceneId}:${eventIndex}`;
}

function resolveSubSceneEntranceSpawn(
  scene: SceneDef,
  isStartScene: boolean,
  worldMapScene?: SceneDef
): { x: number; y: number; z: number; rotY: number } {
  if (isStartScene) {
    const worldPortal = worldMapScene?.portals.find((p) => p.targetSceneId === scene.id);
    if (worldPortal?.targetSpawn) {
      return { ...worldPortal.targetSpawn };
    }
    const leavePortal = scene.portals.find((p) => p.label.includes('离开')) ?? scene.portals[0];
    if (leavePortal) {
      const inwardRotY = Math.atan2(-leavePortal.position.x, -leavePortal.position.z);
      return {
        x: leavePortal.position.x,
        y: leavePortal.position.y,
        z: leavePortal.position.z,
        rotY: Number.isFinite(inwardRotY) ? inwardRotY : Math.PI,
      };
    }
  }
  return { ...scene.spawnPoint };
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  appMode: 'title',
  returnToEditorAfterTest: false,
  activeMod: cloneMod(SAMPLE_MOD),
  builtinMods: [
    {
      id: 'jyx2-remake',
      label: '金庸群侠传 3D 重制版',
      subtitle: '85场景 · 320角色 · 1020原版剧情 · 14本天书主线',
      url: '/mods/jyx2.json',
    },
    {
      id: 'jyx2-sample-ducheng',
      label: '渡城残魂传 (样例MOD)',
      subtitle: '21场景 · 61角色 · 249段原版剧情',
      url: '/mods/sample.json',
    },
    {
      id: SAMPLE_MOD.meta.id,
      label: SAMPLE_MOD.meta.name,
      subtitle: '5场景 · 可视化节点图示例工程',
    },
  ],
  loadingMod: typeof window !== 'undefined',
  customMods: [],
  saves: [],
  runtime: null,
  battle: null,
  battleBanner: null,
  battleUi: { mode: 'move' },
  autoBattle: false,
  battleSpeed: 1,
  graphicsQuality: loadSavedQuality(),
  viewportMode: loadSavedViewportMode(),
  battleResultSummary: null,
  pendingVfx: null,
  lastMovePath: null,
  dialogue: null,
  activeShopId: null,
  shopResolve: null,
  ending: null,
  isEventRunning: false,
  cutsceneWaitActive: false,
  cutsceneQueue: [],
  screenDark: false,
  screenVignette: false,
  toasts: [],
  audioMuted: false,

  initPersistence: async () => {
    try {
      const [customMods, saves] = await Promise.all([listStoredMods(), listSaveSlots()]);
      set({ customMods, saves });

      // Auto-load real JYX2 remake mod on first boot
      if (get().activeMod.meta.id === SAMPLE_MOD.meta.id && !loadedBuiltinCache.has('jyx2-remake')) {
        await get().selectBuiltinMod('jyx2-remake');
      }
    } finally {
      set({ loadingMod: false });
    }
  },

  selectBuiltinMod: async (modId) => {
    if (modId === SAMPLE_MOD.meta.id) {
      set({ activeMod: cloneMod(SAMPLE_MOD) });
      audioEngine.playBgm('title');
      return;
    }
    const cached = loadedBuiltinCache.get(modId);
    if (cached) {
      set({ activeMod: cloneMod(cached) });
      audioEngine.playBgm(cached.jyx2Meta?.titleMusicId ?? 'title');
      return;
    }
    const entry = get().builtinMods.find((m) => m.id === modId);
    if (!entry?.url || typeof fetch === 'undefined') return;
    set({ loadingMod: true });
    try {
      const resp = await fetch(entry.url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const pkg = (await resp.json()) as ModPackage;
      loadedBuiltinCache.set(modId, pkg);
      set({ activeMod: cloneMod(pkg), loadingMod: false });
      audioEngine.playBgm(pkg.jyx2Meta?.titleMusicId ?? 'title');
    } catch {
      set({ loadingMod: false });
    }
  },

  setActiveMod: (mod) => {
    set({ activeMod: cloneMod(mod) });
  },

  saveCustomMod: async (mod) => {
    await saveStoredMod(mod);
    const customMods = await listStoredMods();
    set({ customMods, activeMod: cloneMod(mod) });
  },

  removeCustomMod: async (modId) => {
    await deleteStoredMod(modId);
    const customMods = await listStoredMods();
    set({ customMods });
  },

  setAppMode: (mode) => {
    set({ appMode: mode });
  },

  toggleAudio: () => {
    const muted = audioEngine.toggleMute();
    set({ audioMuted: muted });
  },

  setGraphicsQuality: (quality) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('jyx3_graphics_quality', quality);
    } catch {
      // Ignore storage restriction
    }
    set({ graphicsQuality: quality });
  },

  setViewportMode: (viewportMode) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('jyx3_viewport_mode', viewportMode);
    } catch {
      // Ignore storage restriction
    }
    set({ viewportMode });
  },

  ackCutsceneCommands: (upToId) => {
    set((s) => ({
      cutsceneQueue: s.cutsceneQueue.filter((c) => c.id > upToId),
    }));
  },

  skipCutsceneWait: () => {
    const fn = cutsceneWaitResolver;
    cutsceneWaitResolver = null;
    set({ cutsceneWaitActive: false });
    fn?.();
  },

  runDebugCommand: async (rawCmd) => {
    const raw = rawCmd.trim();
    if (!raw) return false;
    const { pushToast, activeMod, teleportToScene, runEventById } = get();
    if (raw === 'openall') {
      set((s) =>
        s.runtime
          ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, openall: true } } }
          : s
      );
      pushToast('大地图已解锁全部地点', 'success');
      return false;
    }
    const tpMatch = /^tp\s+(\S+)$/i.exec(raw);
    if (tpMatch) {
      const target = activeMod.scenes.find(
        (s) => s.id === tpMatch[1] || s.unitySceneName === tpMatch[1] || s.name === tpMatch[1]
      );
      if (target) {
        teleportToScene(target.id);
        return true;
      }
      pushToast(`未找到场景：${tpMatch[1]}`, 'warn');
      return false;
    }
    const evMatch = /^event\s+(\S+)$/i.exec(raw);
    if (evMatch) {
      await runEventById(evMatch[1]);
      return true;
    }
    const btlMatch = /^battle\s+(\S+)$/i.exec(raw);
    if (btlMatch) {
      const targetBattle = get().activeMod.battles.find(
        (b) => b.id === btlMatch[1] || b.name === btlMatch[1]
      );
      if (targetBattle && get().runtime) {
        void initBattleSession(targetBattle, get, set).then(() => {
          const curScene = get().getCurrentScene();
          audioEngine.playBgm(curScene?.bgmId ?? '19');
        });
        return true;
      }
      pushToast(`未找到战斗：${btlMatch[1]}`, 'warn');
      return false;
    }
    pushToast('支持指令：tp 28 | event lua:1 | battle 0 | openall', 'info');
    return false;
  },

  pushToast: (text, tone = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, text, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3200);
  },

  startNewGame: (protagonistRole, fromEditor = false, startSceneOverride) => {
    const mod = get().activeMod;
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId) ?? mod.characters[0];
    const mainRole = protagonistRole ? { ...protagonistRole } : createRoleInstance(protDef);
    const party: RoleInstance[] = [mainRole];

    for (const pid of mod.startingPartyIds) {
      if (pid === protDef.id) continue;
      const def = mod.characters.find((c) => c.id === pid);
      if (def) party.push(createRoleInstance(def));
    }

    const startSceneId = startSceneOverride || mod.startSceneId;
    const scene = mod.scenes.find((s) => s.id === startSceneId) ?? mod.scenes[0];
    const spawn = scene?.spawnPoint ?? { x: 0, y: 0, z: 8, rotY: 0 };

    audioEngine.playBgm(scene?.bgmId ?? '19');

    set({
      appMode: 'playing',
      returnToEditorAfterTest: fromEditor,
      battle: null,
      battleResultSummary: null,
      dialogue: null,
      activeShopId: null,
      ending: null,
      isEventRunning: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
      runtime: {
        sceneId: scene.id,
        playerPos: { ...spawn },
        silver: mod.startingSilver,
        party,
        inventory: mod.startingItems.map((i) => ({ ...i })),
        flags: {},
        openedChests: [],
        triggeredOnce: [],
        hiddenEntities: [],
        eventOverrides: {},
        questLog: [`踏入【${mod.meta.name}】江湖`],
        startedAtMs: Date.now(),
      },
    });

    // Only auto-run enter triggers immediately on non-GLB scenes (GLB scenes trigger after 3D compose completes)
    const enterTrig = scene?.triggers[0];
    if (enterTrig && enterTrig.autoTrigger && !scene?.sceneGltfUrl) {
      setTimeout(() => {
        void get().triggerSceneEventById(enterTrig.id);
      }, 450);
    }
  },

  exitToTitle: () => {
    battlePromiseResolver = null;
    cutsceneWaitResolver?.();
    cutsceneWaitResolver = null;
    const mod = get().activeMod;
    audioEngine.playBgm(mod.jyx2Meta?.titleMusicId ?? 'title');
    set({
      appMode: 'title',
      returnToEditorAfterTest: false,
      battle: null,
      battleResultSummary: null,
      dialogue: null,
      activeShopId: null,
      ending: null,
      isEventRunning: false,
      cutsceneWaitActive: false,
      cutsceneQueue: [],
      screenDark: false,
      screenVignette: false,
    });
  },

  returnToEditor: () => {
    battlePromiseResolver = null;
    audioEngine.stopBgm();
    set({
      appMode: 'editor',
      returnToEditorAfterTest: false,
      battle: null,
      battleResultSummary: null,
      dialogue: null,
      activeShopId: null,
      ending: null,
      isEventRunning: false,
    });
  },

  getCurrentScene: () => {
    const { activeMod, runtime } = get();
    if (!runtime) return undefined;
    return activeMod.scenes.find((s) => s.id === runtime.sceneId);
  },

  updatePlayerPos: (pos) => {
    set((s) => (s.runtime ? { runtime: { ...s.runtime, playerPos: pos } } : s));
  },

  teleportToScene: (sceneId) => {
    const { activeMod, runtime, pushToast } = get();
    if (!runtime) return;
    const prevScene = activeMod.scenes.find((s) => s.id === runtime.sceneId);
    const prevSceneId = runtime.sceneId;
    const nextScene = activeMod.scenes.find((s) => s.id === sceneId);
    if (!nextScene) return;
    const worldScene = activeMod.scenes.find((s) => s.isWorldMap);

    let nextLastWorldPos = runtime.lastWorldPos;
    if (prevScene?.isWorldMap && !nextScene.isWorldMap) {
      nextLastWorldPos = { ...runtime.playerPos };
    }

    let spawn =
      prevSceneId !== nextScene.id && nextScene.id === activeMod.startSceneId
        ? resolveSubSceneEntranceSpawn(nextScene, true, worldScene)
        : { ...nextScene.spawnPoint };

    if (nextScene.isWorldMap && prevSceneId !== nextScene.id) {
      const originPortal = nextScene.portals.find((p) => p.targetSceneId === prevSceneId);
      const nearSavedWorld =
        nextLastWorldPos &&
        originPortal &&
        Math.hypot(
          nextLastWorldPos.x - originPortal.position.x,
          nextLastWorldPos.z - originPortal.position.z
        ) <= 24;
      if (nearSavedWorld && nextLastWorldPos) {
        spawn = { ...nextLastWorldPos };
      } else if (prevScene) {
        const exitPortal = prevScene.portals.find((p) => p.targetSceneId === nextScene.id);
        if (exitPortal?.targetSpawn) {
          spawn = { ...exitPortal.targetSpawn };
        } else if (originPortal && prevSceneId !== '70') {
          spawn = {
            x: originPortal.position.x - 1.2,
            y: originPortal.position.y,
            z: originPortal.position.z - 1.5,
            rotY: 0.785,
          };
        }
      }
    }
    audioEngine.playBgm(nextScene.bgmId);
    set({
      runtime: {
        ...runtime,
        sceneId: nextScene.id,
        playerPos: spawn,
        lastWorldPos: nextLastWorldPos,
      },
    });
    pushToast(`到达【${nextScene.name}】`, 'info');
  },

  interactWithTarget: async (target, useItemId) => {
    const state = get();
    if (!state.runtime || state.isEventRunning || state.battle) return;
    const scene = state.getCurrentScene();
    if (!scene) return;

    if (target.kind === 'npc') {
      const npc = scene.npcs.find((n) => n.id === target.id);
      if (!npc) return;
      const ov =
        npc.eventIndex !== undefined
          ? state.runtime.eventOverrides[getOverrideKey(scene.id, npc.eventIndex)]
          : undefined;
      const evId = useItemId
        ? ov?.useItemEventId ?? npc.useItemEventId
        : ov?.interactiveEventId ?? npc.eventId;

      if (evId && evId !== '-1' && evId !== 'lua:-1') {
        await get().runEventById(evId, {
          eventIndex: npc.eventIndex,
          entityKey: npc.id,
          useItemId,
        });
      } else if (!useItemId) {
        const ch = state.activeMod.characters.find((c) => c.id === npc.characterId);
        await new Promise<void>((resolve) => {
          set({
            dialogue: {
              kind: 'talk',
              speakerId: npc.characterId,
              speakerName: npc.displayName ?? ch?.name ?? '江湖人士',
              portraitId: ch?.portraitId ?? '0',
              text: ch?.bio || '幸会，少侠！',
              side: 'left',
              resolve,
            },
          });
        });
        set({ dialogue: null });
      }
      return;
    }

    if (target.kind === 'chest') {
      const chest = scene.chests.find((c) => c.id === target.id);
      if (!chest) return;
      if (state.runtime.openedChests.includes(chest.id)) {
        state.pushToast('此箱已空。', 'info');
        return;
      }
      if (chest.requiredFlag && !state.runtime.flags[chest.requiredFlag]) {
        state.pushToast('宝箱封印未解，尚无法开启！', 'warn');
        return;
      }

      if (chest.eventId) {
        audioEngine.playSfx('chest');
        set((s) =>
          s.runtime
            ? {
                runtime: {
                  ...s.runtime,
                  openedChests: [...s.runtime.openedChests, chest.id],
                },
              }
            : s
        );
        await get().runEventById(chest.eventId, {
          eventIndex: chest.eventIndex,
          entityKey: chest.id,
        });
        return;
      }

      audioEngine.playSfx('chest');
      let inv = [...state.runtime.inventory];
      const rewardLines: string[] = [];
      for (const entry of chest.items) {
        inv = addInventoryItem(inv, entry.itemId, entry.count);
        const item = state.activeMod.items.find((i) => i.id === entry.itemId);
        rewardLines.push(`【${item?.name ?? entry.itemId}】 × ${entry.count}`);
      }
      if (chest.silver > 0) rewardLines.push(`银两 ${chest.silver} 两`);

      set((s) =>
        s.runtime
          ? {
              runtime: {
                ...s.runtime,
                silver: s.runtime.silver + chest.silver,
                inventory: inv,
                openedChests: [...s.runtime.openedChests, chest.id],
              },
            }
          : s
      );

      await new Promise<void>((resolve) => {
        set({
          dialogue: {
            kind: 'message',
            text: `开启【${chest.name}】，获得：${rewardLines.join('、') || '空空如也'}`,
            resolve,
          },
        });
      });
      set({ dialogue: null });
      return;
    }

    if (target.kind === 'portal') {
      const portal = scene.portals.find((p) => p.id === target.id);
      if (!portal) return;
      if (portal.requiredFlag && !state.runtime.flags[portal.requiredFlag]) {
        state.pushToast('前方道路尚未打通。', 'warn');
        return;
      }
      // Check jyx2 EnterCondition=1 (locked until unlocked by OpenScene / openall)
      const nextScene = state.activeMod.scenes.find((s) => s.id === portal.targetSceneId);
      if (!nextScene) return;
      if (
        !nextScene.isWorldMap &&
        portal.enterCondition === 1 &&
        !state.runtime.flags.openall &&
        state.runtime.flags[`SceneEntraceCondition_${nextScene.id}`] !== 0
      ) {
        state.pushToast('尚不知此地去向，可往各客栈向店小二打听江湖风声。', 'warn');
        return;
      }
      // Check jyx2 EnterCondition=2 (Qinggong >= 75 e.g. 摩天崖)
      if (portal.enterCondition === 2 && !state.runtime.flags.openall) {
        const hasQinggong = state.runtime.party.some((r) => r.qinggong >= 75);
        if (!hasQinggong) {
          state.pushToast('山崖陡峭，需要队中有人轻功 ≥ 75 方可攀登！', 'warn');
          return;
        }
      }
      let nextLastWorldPos = state.runtime.lastWorldPos;
      if (scene.isWorldMap && !nextScene.isWorldMap) {
        nextLastWorldPos = { ...state.runtime.playerPos };
      }

      const worldScene = state.activeMod.scenes.find((s) => s.isWorldMap);
      let spawn =
        portal.targetSpawn ??
        (!nextScene.isWorldMap && nextScene.id === state.activeMod.startSceneId
          ? resolveSubSceneEntranceSpawn(nextScene, true, worldScene)
          : nextScene.spawnPoint);

      if (nextScene.isWorldMap && scene.id !== nextScene.id) {
        const originPortal = nextScene.portals.find((p) => p.targetSceneId === scene.id);
        const nearSavedWorld =
          nextLastWorldPos &&
          originPortal &&
          Math.hypot(
            nextLastWorldPos.x - originPortal.position.x,
            nextLastWorldPos.z - originPortal.position.z
          ) <= 24;
        if (nearSavedWorld && nextLastWorldPos) {
          spawn = { ...nextLastWorldPos };
        } else if (!portal.targetSpawn && scene.id !== '70' && originPortal) {
          spawn = {
            x: originPortal.position.x - 1.2,
            y: originPortal.position.y,
            z: originPortal.position.z - 1.5,
            rotY: 0.785,
          };
        }
      }
      audioEngine.playSfx('click');
      audioEngine.playBgm(nextScene.bgmId);
      set((s) =>
        s.runtime
          ? {
              runtime: {
                ...s.runtime,
                sceneId: nextScene.id,
                playerPos: { ...spawn },
                lastWorldPos: nextLastWorldPos,
              },
            }
          : s
      );
      state.pushToast(`进入【${nextScene.name}】`, 'info');
    }
  },

  triggerSceneEventById: async (triggerId) => {
    const state = get();
    if (!state.runtime || state.isEventRunning || state.battle) return;
    const scene = state.getCurrentScene();
    const trig = scene?.triggers.find((t) => t.id === triggerId);
    if (!trig) return;
    if (trig.once && state.runtime.triggeredOnce.includes(trig.id)) return;
    const ov =
      trig.eventIndex !== undefined && scene
        ? state.runtime.eventOverrides[getOverrideKey(scene.id, trig.eventIndex)]
        : undefined;
    const effectiveEventId = ov?.enterEventId ?? trig.eventId;
    if (!effectiveEventId || effectiveEventId === '-1' || effectiveEventId === 'lua:-1') return;
    if (trig.once) {
      set((s) =>
        s.runtime
          ? {
              runtime: {
                ...s.runtime,
                triggeredOnce: [...s.runtime.triggeredOnce, trig.id],
              },
            }
          : s
      );
    }
    await get().runEventById(effectiveEventId, { eventIndex: trig.eventIndex });
  },

  runEventById: async (eventId, ctx = {}) => {
    const state = get();
    if (state.isEventRunning) return;

    // 1. Handle real jyx2 Lua script events (`lua:<scriptKey>`)
    if (eventId.startsWith('lua:')) {
      const key = eventId.slice(4);
      const luaCode = state.activeMod.luaScripts?.[key];
      if (!luaCode) return;

      set({ isEventRunning: true });
      const sceneIdNow = state.runtime?.sceneId ?? state.activeMod.startSceneId;
      const moneyItemId = state.activeMod.jyx2Meta?.moneyItemId ?? '174';

      const findPartyOrDef = (roleId: number) => {
        const sid = String(roleId);
        const rt = get().runtime;
        const member = rt?.party.find((p) => p.characterId === sid);
        if (member) return member;
        return get().activeMod.characters.find((c) => c.id === sid);
      };

      const mutatePartyRole = (roleId: number, fn: (role: RoleInstance) => void) => {
        const sid = String(roleId);
        set((s) => {
          if (!s.runtime) return s;
          const party = s.runtime.party.map((r) => {
            if (r.characterId !== sid) return r;
            const copy = { ...r, skills: r.skills.map((sk) => ({ ...sk })) };
            fn(copy);
            return copy;
          });
          return { runtime: { ...s.runtime, party } };
        });
      };

      const luaHost: Jyx2LuaBridgeHost = {
        currentSceneId: sceneIdNow,
        currentEventIndex: ctx.eventIndex ?? 0,
        currentUseItemId: ctx.useItemId,
        talk: async (roleId, content, _talkName, talkType = 0) => {
          const mod = get().activeMod;
          const rt = get().runtime;
          const sid = String(roleId);
          const ch = mod.characters.find((c) => c.id === sid);
          const storyFixName = mod.jyx2Meta?.storyIdNameFixes?.[sid];
          const name =
            sid === mod.protagonistId
              ? rt?.party[0]?.name || ch?.name || '小虾米'
              : storyFixName || ch?.name || `角色${sid}`;
          const portraitId = storyFixName ? sid : ch?.portraitId ?? sid;
          await new Promise<void>((resolve) => {
            if (talkType === 2 || talkType === 3) {
              set({
                dialogue: {
                  kind: 'message',
                  text: content,
                  resolve,
                },
              });
            } else {
              set({
                dialogue: {
                  kind: 'talk',
                  speakerId: sid,
                  speakerName: name,
                  portraitId,
                  text: content,
                  side: talkType === 1 || sid === mod.protagonistId ? 'right' : 'left',
                  resolve,
                },
              });
            }
          });
          set({ dialogue: null });
        },
        askYesNo: async (prompt) => {
          const yes = await new Promise<boolean>((resolve) => {
            set({ dialogue: { kind: 'yesno', prompt, resolve } });
          });
          set({ dialogue: null });
          return yes;
        },
        showSelectPanel: async (_roleId, prompt, options) => {
          const idx = await new Promise<number>((resolve) => {
            set({
              dialogue: {
                kind: 'choice',
                prompt: prompt || '请选择：',
                options: options.length > 0 ? options : ['确定'],
                resolve,
              },
            });
          });
          set({ dialogue: null });
          return idx;
        },
        showMessage: async (msg) => {
          await new Promise<void>((resolve) => {
            set({ dialogue: { kind: 'message', text: msg, resolve } });
          });
          set({ dialogue: null });
        },
        showToast: (msg) => get().pushToast(msg, 'info'),
        showEthics: async () => {
          const pinde = get().runtime?.party[0]?.pinde ?? 50;
          await luaHost.showMessage(`你的道德指数为：${pinde}`);
        },
        showRepute: async () => {
          const sw = get().runtime?.party[0]?.shengwang ?? 0;
          await luaHost.showMessage(`你的声望指数为：${sw}`);
        },
        weiShop: async () => {
          const curSceneId = get().runtime?.sceneId ?? '';
          const shop = get().activeMod.shops.find((sh) => sh.id === curSceneId);
          if (!shop) return;
          await new Promise<void>((resolve) => {
            set({ activeShopId: shop.id, shopResolve: resolve });
          });
          set({ activeShopId: null, shopResolve: null });
        },
        tryBattle: async (battleId) => {
          const { activeMod, runtime } = get();
          const bDef = activeMod.battles.find((b) => b.id === String(battleId));
          if (!bDef || !runtime) return false;
          const outcome = await initBattleSession(bDef, get, set);
          const curScene = get().getCurrentScene();
          audioEngine.playBgm(curScene?.bgmId ?? '19');
          return outcome === 'victory';
        },
        darkScene: async () => {
          set({ screenDark: true });
          await new Promise((r) => setTimeout(r, 260));
        },
        lightScene: async () => {
          set({ screenDark: false });
          await new Promise((r) => setTimeout(r, 260));
        },
        screenVignette: (on) => set({ screenVignette: on }),
        openScene: async (sid) => {
          const targetId = String(sid);
          const sc = get().activeMod.scenes.find((s) => s.id === targetId);
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    flags: {
                      ...s.runtime.flags,
                      [`SceneEntraceCondition_${targetId}`]: 0,
                    },
                  },
                }
              : s
          );
          if (sc) get().pushToast(`大地图开启新地点：【${sc.name}】`, 'success');
        },
        showEndScene: async () => {
          audioEngine.playSfx('victory');
          await new Promise<void>((resolve) => {
            set({
              ending: {
                title: '十四天书归位 · 功德圆满',
                summary:
                  '你集齐十四部天书，击败江湖群雄登上武林至高殿堂，一段传奇终于落幕！',
                endingKind: 'good',
                resolve,
              },
            });
          });
          set({ ending: null });
        },
        backToMainMenu: () => {
          get().exitToTitle();
        },
        playMusic: (id) => audioEngine.playBgm(String(id)),
        playWave: (id) => audioEngine.playWave(id),
        waitSeconds: async (sec) => {
          const ms = Math.round(Math.min(4.2, Math.max(0.15, sec)) * 1000);
          set({ cutsceneWaitActive: true });
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              if (cutsceneWaitResolver === finish) cutsceneWaitResolver = null;
              set({ cutsceneWaitActive: false });
              resolve();
            };
            cutsceneWaitResolver = finish;
            const timer = setTimeout(finish, ms);
          });
        },
        setRoleFace: (dir) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'face', dir },
            ],
          }));
        },
        playTimeline: (name, _playMode, _isMovePlayer, tagRole, speed) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'timeline', name, tagRole, speed },
            ],
          }));
        },
        stopTimeline: (name) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'stop_timeline', name },
            ],
          }));
        },
        movePlayer: (targetName) => {
          set((s) => ({
            cutsceneQueue: [
              ...s.cutsceneQueue,
              { id: nextCutsceneCmdId++, type: 'move', targetName },
            ],
          }));
        },
        addItem: (itemId, count, showHint) => {
          const sid = String(itemId);
          const itemDef = get().activeMod.items.find((i) => i.id === sid);
          set((s) => {
            if (!s.runtime) return s;
            let nextSilver = s.runtime.silver;
            let nextInv = s.runtime.inventory;
            if (sid === moneyItemId) {
              nextSilver = Math.max(0, nextSilver + count);
            }
            if (count > 0) {
              nextInv = addInventoryItem(nextInv, sid, count);
            } else if (count < 0) {
              nextInv = removeInventoryItem(nextInv, sid, Math.abs(count)).inventory;
            }
            return {
              runtime: { ...s.runtime, silver: nextSilver, inventory: nextInv },
            };
          });
          if (showHint && count > 0) {
            audioEngine.playSfx('chest');
            get().pushToast(`获得【${itemDef?.name ?? `物品${sid}`}】 × ${count}`, 'success');
          }
        },
        haveItem: (itemId) => {
          const sid = String(itemId);
          return Boolean(get().runtime?.inventory.some((i) => i.itemId === sid && i.count > 0));
        },
        useItemMatch: (itemId) => {
          return ctx.useItemId === String(itemId);
        },
        join: (roleId, showHint) => {
          const sid = String(roleId);
          const { activeMod, runtime } = get();
          if (!runtime || runtime.party.some((p) => p.characterId === sid)) return;
          const def = activeMod.characters.find((c) => c.id === sid);
          if (!def) return;
          set({
            runtime: {
              ...runtime,
              party: [...runtime.party, createRoleInstance(def)],
            },
          });
          if (showHint) {
            audioEngine.playSfx('levelup');
            get().pushToast(`【${def.name}】加入了队伍！`, 'success');
          }
        },
        leave: (roleId, showHint) => {
          const sid = String(roleId);
          const ch = get().activeMod.characters.find((c) => c.id === sid);
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    party: s.runtime.party.filter((p) => p.characterId !== sid),
                  },
                }
              : s
          );
          if (showHint && ch) get().pushToast(`【${ch.name}】离开了队伍`, 'info');
        },
        inTeam: (roleId) =>
          Boolean(get().runtime?.party.some((p) => p.characterId === String(roleId))),
        teamIsFull: () => (get().runtime?.party.length ?? 0) >= 6,
        getTeamMembersCount: () => get().runtime?.party.length ?? 0,
        getTeamTotalLevel: () =>
          (get().runtime?.party ?? []).reduce((sum, r) => sum + r.level, 0),
        getTeamMaxLevel: () =>
          Math.max(1, ...(get().runtime?.party ?? []).map((r) => r.level)),
        judgeFemaleInTeam: () =>
          Boolean(get().runtime?.party.some((p) => p.sex === 'female')),
        allLeave: () => {
          set((s) =>
            s.runtime
              ? { runtime: { ...s.runtime, party: s.runtime.party.slice(0, 1) } }
              : s
          );
        },
        rest: () => {
          const { activeMod, runtime } = get();
          if (!runtime) return;
          audioEngine.playSfx('heal');
          set({ runtime: { ...runtime, party: restParty(runtime.party, activeMod) } });
        },
        restTeam: () => luaHost.rest(),
        zeroAllMp: () => {
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    party: s.runtime.party.map((r) => ({ ...r, mp: 0 })),
                  },
                }
              : s
          );
        },
        getMoneyCount: () => get().runtime?.silver ?? 0,
        judgeMoney: (n) => (get().runtime?.silver ?? 0) >= n,
        addEthics: (v) =>
          mutatePartyRole(0, (r) => {
            r.pinde = Math.max(0, Math.min(100, r.pinde + v));
          }),
        addRepute: (v) =>
          mutatePartyRole(0, (r) => {
            r.shengwang = Math.max(0, Math.min(999, r.shengwang + v));
          }),
        judgeEthics: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.pinde ?? 50;
          return v >= low && v <= high;
        },
        judgeAttack: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.attack ?? 20;
          return v >= low && v <= high;
        },
        judgeIQ: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.iq ?? 50;
          return v >= low && v <= high;
        },
        judgeHeal: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.heal ?? 0;
          return v >= low && v <= high;
        },
        judgeQuanzhang: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.quanzhang ?? 0;
          return v >= low && v <= high;
        },
        judgeYujian: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.yujian ?? 0;
          return v >= low && v <= high;
        },
        judgeQimen: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.qimen ?? 0;
          return v >= low && v <= high;
        },
        judgeDefence: (rid, low, high) => {
          const v = findPartyOrDef(rid)?.defence ?? 0;
          return v >= low && v <= high;
        },
        judgeSexual: (sex) =>
          (get().runtime?.party[0]?.sex === 'female' ? 1 : 0) === sex,
        getRoleLevel: (rid) => findPartyOrDef(rid)?.level ?? 1,
        addExp: (rid, v, showHint) => {
          const mod = get().activeMod;
          mutatePartyRole(rid, (r) => {
            const res = applyExpAndLevelUp(r, v, mod);
            Object.assign(r, res.role);
            if (showHint && res.logs[0]) get().pushToast(res.logs[0], 'success');
          });
        },
        addHp: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.maxHp = Math.min(999, Math.max(1, r.maxHp + v));
            r.hp = Math.min(r.maxHp, Math.max(1, r.hp + v));
          }),
        addMp: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.maxMp = Math.min(999, Math.max(0, r.maxMp + v));
            r.mp = Math.min(r.maxMp, Math.max(0, r.mp + v));
          }),
        addAttack: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.attack = Math.min(100, Math.max(1, r.attack + v));
          }),
        addDefence: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.defence = Math.min(100, Math.max(0, r.defence + v));
          }),
        addSpeed: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.qinggong = Math.min(100, Math.max(1, r.qinggong + v));
          }),
        addHeal: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.heal = Math.min(100, Math.max(0, r.heal + v));
          }),
        addQuanzhang: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.quanzhang = Math.min(100, Math.max(0, r.quanzhang + v));
          }),
        addYujian: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.yujian = Math.min(100, Math.max(0, r.yujian + v));
          }),
        addShuadao: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.shuadao = Math.min(100, Math.max(0, r.shuadao + v));
          }),
        addAnqi: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.anqi = Math.min(100, Math.max(0, r.anqi + v));
          }),
        addQimen: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.qimen = Math.min(100, Math.max(0, r.qimen + v));
          }),
        addWuchang: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.wuxuechangshi = Math.min(100, Math.max(0, r.wuxuechangshi + v));
          }),
        addAptitude: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.iq = Math.min(100, Math.max(1, r.iq + v));
          }),
        addAttackPoison: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.attackPoison = Math.min(100, Math.max(0, r.attackPoison + v));
          }),
        addAntiPoison: (rid, v) =>
          mutatePartyRole(rid, (r) => {
            r.antiPoison = Math.min(100, Math.max(0, r.antiPoison + v));
          }),
        addAttr: (rid, attr, v, disp) => {
          mutatePartyRole(rid, (r) => {
            const rec = r as unknown as Record<string, unknown>;
            if (typeof rec[attr] === 'number') {
              rec[attr] = Math.max(0, (rec[attr] as number) + v);
            }
          });
          if (disp) get().pushToast(`${disp} ${v >= 0 ? '+' : ''}${v}`, 'success');
        },
        learnMagic2: (rid, magicId, noDisplay) => {
          const mid = String(magicId);
          const skDef = get().activeMod.skills.find((s) => s.id === mid);
          mutatePartyRole(rid, (r) => {
            if (!r.skills.some((s) => s.skillId === mid)) {
              r.skills.push({ skillId: mid, level: 1, exp: 0 });
            }
          });
          if (!noDisplay && skDef) {
            get().pushToast(`习得武学【${skDef.name}】！`, 'success');
          }
        },
        setOneMagic: (rid, idx, magicId, level) => {
          const mid = String(magicId);
          mutatePartyRole(rid, (r) => {
            r.skills[Math.max(0, idx)] = {
              skillId: mid,
              level: Math.max(1, Math.min(10, level)),
              exp: 0,
            };
          });
        },
        setPersonMpPro: (rid, val) =>
          mutatePartyRole(rid, (r) => {
            r.mpType = val === 0 ? 'yin' : val === 1 ? 'yang' : 'harmony';
          }),
        setSexual: (rid, val) =>
          mutatePartyRole(rid, (r) => {
            r.sex = val === 1 ? 'female' : 'male';
          }),
        setOneUsePoi: (rid, val) =>
          mutatePartyRole(rid, (r) => {
            r.usePoison = val;
          }),
        npcGetItem: () => {},
        roleUseItem: (rid, itemId) => {
          const item = get().activeMod.items.find((i) => i.id === String(itemId));
          if (!item) return;
          mutatePartyRole(rid, (r) => {
            const res = useItemOnRole(r, item, get().activeMod);
            Object.assign(r, res.role);
          });
        },
        setFlag: (k, v) =>
          set((s) =>
            s.runtime ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [k]: v } } } : s
          ),
        getFlag: (k) => String(get().runtime?.flags[k] ?? ''),
        setFlagInt: (k, v) =>
          set((s) =>
            s.runtime ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [k]: v } } } : s
          ),
        getFlagInt: (k) => Number(get().runtime?.flags[k] ?? 0) || 0,
        modifyEvent: (
          sc,
          evIdx,
          canPass,
          _chg,
          iEv,
          uEv,
          eEv,
          _p0,
          _p1,
          _p2
        ) => {
          const rt = get().runtime;
          if (!rt) return;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const targetIdx = evIdx === -2 ? ctx.eventIndex ?? 0 : evIdx;
          const ovKey = getOverrideKey(targetSc, targetIdx);
          const cur = rt.eventOverrides[ovKey] ?? {};
          const nextOv: EventOverride = { ...cur };
          if (iEv !== -2) nextOv.interactiveEventId = iEv === -1 ? '-1' : `lua:${iEv}`;
          if (uEv !== -2) nextOv.useItemEventId = uEv === -1 ? '-1' : `lua:${uEv}`;
          if (eEv !== -2) nextOv.enterEventId = eEv === -1 ? '-1' : `lua:${eEv}`;
          if (canPass === 0) nextOv.visible = false;
          else if (canPass === 1) nextOv.visible = true;

          set((s) => {
            if (!s.runtime) return s;
            const hidden = new Set(s.runtime.hiddenEntities);
            if (ctx.entityKey && targetIdx === ctx.eventIndex) {
              if (canPass === 0) hidden.add(ctx.entityKey);
              else if (canPass === 1) hidden.delete(ctx.entityKey);
            }
            return {
              runtime: {
                ...s.runtime,
                hiddenEntities: Array.from(hidden),
                eventOverrides: { ...s.runtime.eventOverrides, [ovKey]: nextOv },
              },
            };
          });
        },
        judgeEventNum: (evIdx, value) => {
          const rt = get().runtime;
          if (!rt) return false;
          const ov = rt.eventOverrides[getOverrideKey(rt.sceneId, evIdx)];
          const cur = ov?.interactiveEventId ?? `lua:${evIdx}`;
          return cur === `lua:${value}` || (value === -1 && cur === '-1');
        },
        judgePointEventNum: (evIdx, targetEv, value) => {
          const rt = get().runtime;
          if (!rt) return false;
          const ov = rt.eventOverrides[getOverrideKey(rt.sceneId, evIdx)];
          const cur = ov?.interactiveEventId ?? `lua:${evIdx}`;
          return cur === `lua:${targetEv}` || (ov?.eventNum ?? 0) === value;
        },
        add3EventNum: (sc, evIdx, v1) => {
          const rt = get().runtime;
          if (!rt) return;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const ovKey = getOverrideKey(targetSc, evIdx);
          const cur = rt.eventOverrides[ovKey] ?? {};
          set((s) =>
            s.runtime
              ? {
                  runtime: {
                    ...s.runtime,
                    eventOverrides: {
                      ...s.runtime.eventOverrides,
                      [ovKey]: { ...cur, eventNum: (cur.eventNum ?? 0) + v1 },
                    },
                  },
                }
              : s
          );
        },
        checkEventCount: (sc, evIdx, targetEv) => {
          const rt = get().runtime;
          if (!rt) return 0;
          const targetSc = sc === -2 ? rt.sceneId : String(sc);
          const ov = rt.eventOverrides[getOverrideKey(targetSc, evIdx)];
          return ov?.interactiveEventId === `lua:${targetEv}` ? 1 : 0;
        },
        replaceSceneObject: (sc, objPath, stateVal) => {
          const rt = get().runtime;
          if (!rt) return;
          const targetSc = !sc || sc === '' ? rt.sceneId : String(sc);
          const scDef = get().activeMod.scenes.find((s) => s.id === targetSc);
          if (!scDef) return;
          const matchedNpcs = scDef.npcs.filter((n) =>
            n.targetNodePaths?.some((p) => p === objPath || p.endsWith('/' + objPath))
          );
          if (matchedNpcs.length === 0) return;
          const hide = stateVal === '' || stateVal === '0' || stateVal === 'false';
          set((s) => {
            if (!s.runtime) return s;
            const nextHidden = new Set(s.runtime.hiddenEntities);
            for (const n of matchedNpcs) {
              if (hide) {
                nextHidden.add(n.id);
                nextHidden.delete(`show:${n.id}`);
              } else {
                nextHidden.delete(n.id);
                nextHidden.add(`show:${n.id}`);
              }
            }
            return { runtime: { ...s.runtime, hiddenEntities: Array.from(nextHidden) } };
          });
        },
        openAllScene: () => {
          set((s) =>
            s.runtime
              ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, openall: true } } }
              : s
          );
          get().pushToast('天下场景已全数开启！', 'success');
        },
        judge14BooksPlaced: () => {
          const inv = get().runtime?.inventory ?? [];
          let count = 0;
          for (let id = 144; id <= 157; id++) {
            if (inv.some((e) => e.itemId === String(id) && e.count > 0)) count += 1;
          }
          return count >= 14;
        },
        askSoftStar: async () => {
          const yes = await luaHost.askYesNo('软体之星木桩：休息可恢复全部体力与气血，是否休息？');
          if (yes) {
            luaHost.rest();
            await luaHost.showMessage('在小虾米居安稳歇息了一晚，精神饱满！');
          }
        },
        checkBookAndRepute: () => {
          const sw = get().runtime?.party[0]?.shengwang ?? 0;
          return sw >= 200 || luaHost.judge14BooksPlaced();
        },
        dead: () => {
          get().pushToast('重伤不治，重返起点！', 'warn');
          get().exitToTitle();
        },
      };

      try {
        await runJyx2LuaScript(luaCode, luaHost);
      } catch (err) {
        get().pushToast(`剧情脚本异常: ${(err as Error).message}`, 'warn');
      } finally {
        cutsceneWaitResolver?.();
        cutsceneWaitResolver = null;
        set((s) => ({
          isEventRunning: false,
          cutsceneWaitActive: false,
          cutsceneQueue: [
            ...s.cutsceneQueue,
            { id: nextCutsceneCmdId++, type: 'stop_timeline' },
          ],
          dialogue: null,
          screenDark: false,
        }));
      }
      return;
    }

    // 2. Visual Node Graph event
    const graph = state.activeMod.events.find((e) => e.id === eventId);
    if (!graph) return;

    set({ isEventRunning: true });

    const bridge: EventRuntimeBridge = {
      talk: async (speakerId, speakerName, text) => {
        const mod = get().activeMod;
        const rt = get().runtime;
        const ch = mod.characters.find((c) => c.id === speakerId);
        const resolvedName =
          speakerName ||
          (speakerId === mod.protagonistId ? rt?.party[0]?.name : undefined) ||
          ch?.name ||
          '江湖人';
        const portraitId = ch?.portraitId ?? '0';
        await new Promise<void>((resolve) => {
          set({
            dialogue: {
              kind: 'talk',
              speakerId,
              speakerName: resolvedName,
              portraitId,
              text,
              side: speakerId === mod.protagonistId ? 'right' : 'left',
              resolve,
            },
          });
        });
        set({ dialogue: null });
      },
      choice: async (prompt, options) => {
        const picked = await new Promise<number>((resolve) => {
          set({
            dialogue: { kind: 'choice', prompt, options, resolve },
          });
        });
        set({ dialogue: null });
        return picked;
      },
      askYesNo: async (prompt) => {
        const yes = await new Promise<boolean>((resolve) => {
          set({
            dialogue: { kind: 'yesno', prompt, resolve },
          });
        });
        set({ dialogue: null });
        return yes;
      },
      showMessage: async (message) => {
        await new Promise<void>((resolve) => {
          set({
            dialogue: { kind: 'message', text: message, resolve },
          });
        });
        set({ dialogue: null });
      },
      startBattle: async (battleId) => {
        const { activeMod, runtime } = get();
        const battleDef = activeMod.battles.find((b) => b.id === battleId);
        if (!battleDef || !runtime) return 'defeat';
        const outcome = await initBattleSession(battleDef, get, set);
        const scene = get().getCurrentScene();
        audioEngine.playBgm(scene?.bgmId ?? '19');
        return outcome;
      },
      addItem: (itemId, count) => {
        set((s) =>
          s.runtime
            ? {
                runtime: {
                  ...s.runtime,
                  inventory: addInventoryItem(s.runtime.inventory, itemId, count),
                },
              }
            : s
        );
      },
      removeItem: (itemId, count) => {
        const rt = get().runtime;
        if (!rt) return false;
        const res = removeInventoryItem(rt.inventory, itemId, count);
        if (res.ok) {
          set({ runtime: { ...rt, inventory: res.inventory } });
        }
        return res.ok;
      },
      hasItem: (itemId, minCount) => {
        const rt = get().runtime;
        if (!rt) return false;
        const found = rt.inventory.find((i) => i.itemId === itemId);
        return (found?.count ?? 0) >= minCount;
      },
      joinTeam: (characterId) => {
        const { activeMod, runtime } = get();
        if (!runtime) return;
        if (runtime.party.some((p) => p.characterId === characterId)) return;
        const def = activeMod.characters.find((c) => c.id === characterId);
        if (!def) return;
        audioEngine.playSfx('levelup');
        set({
          runtime: {
            ...runtime,
            party: [...runtime.party, createRoleInstance(def)],
          },
        });
      },
      leaveTeam: (characterId) => {
        set((s) =>
          s.runtime
            ? {
                runtime: {
                  ...s.runtime,
                  party: s.runtime.party.filter((p) => p.characterId !== characterId),
                },
              }
            : s
        );
      },
      isInTeam: (characterId) => {
        return Boolean(get().runtime?.party.some((p) => p.characterId === characterId));
      },
      modifyStat: (target, stat, delta) => {
        set((s) => {
          if (!s.runtime) return s;
          const party = s.runtime.party.map((role, idx) => {
            const match = target === 'protagonist' ? idx === 0 : role.characterId === target;
            if (!match) return role;
            const copy = { ...role } as Record<string, unknown>;
            if (typeof copy[stat] === 'number') {
              copy[stat] = Math.max(0, (copy[stat] as number) + delta);
            }
            return copy as unknown as RoleInstance;
          });
          return { runtime: { ...s.runtime, party } };
        });
      },
      setFlag: (key, value) => {
        set((s) =>
          s.runtime
            ? { runtime: { ...s.runtime, flags: { ...s.runtime.flags, [key]: value } } }
            : s
        );
      },
      getFlag: (key) => get().runtime?.flags[key],
      rest: async () => {
        const { activeMod, runtime } = get();
        if (!runtime) return;
        audioEngine.playSfx('heal');
        set({ runtime: { ...runtime, party: restParty(runtime.party, activeMod) } });
      },
      openShop: async (shopId) => {
        await new Promise<void>((resolve) => {
          set({ activeShopId: shopId, shopResolve: resolve });
        });
        set({ activeShopId: null, shopResolve: null });
      },
      teleport: async (sceneId, x, y, z, rotY = 0) => {
        const nextScene = get().activeMod.scenes.find((s) => s.id === sceneId);
        if (!nextScene) return;
        audioEngine.playBgm(nextScene.bgmId);
        set((s) =>
          s.runtime
            ? {
                runtime: {
                  ...s.runtime,
                  sceneId,
                  playerPos: { x, y, z, rotY },
                },
              }
            : s
        );
      },
      setEntityVisible: (entityId, visible) => {
        set((s) => {
          if (!s.runtime) return s;
          const setHidden = new Set(s.runtime.hiddenEntities);
          if (visible) {
            setHidden.delete(entityId);
            setHidden.add(`show:${entityId}`);
          } else {
            setHidden.add(entityId);
            setHidden.delete(`show:${entityId}`);
          }
          return { runtime: { ...s.runtime, hiddenEntities: Array.from(setHidden) } };
        });
      },
      playAudio: (kind, id) => {
        if (kind === 'bgm') audioEngine.playBgm(id);
        else audioEngine.playSfx(id);
      },
      endGame: async (title, summary, endingKind) => {
        audioEngine.playSfx(endingKind === 'bad' ? 'defeat' : 'victory');
        await new Promise<void>((resolve) => {
          set({ ending: { title, summary, endingKind, resolve } });
        });
        set({ ending: null });
      },
    };

    try {
      await runEventGraph(graph, bridge);
    } finally {
      set({ isEventRunning: false });
    }
  },

  useOrEquipInventoryItem: (itemId, roleIndex) => {
    const { activeMod, runtime, pushToast } = get();
    if (!runtime) return;
    const item = activeMod.items.find((i) => i.id === itemId);
    const role = runtime.party[roleIndex];
    if (!item || !role) return;

    const res = useItemOnRole(role, item, activeMod);
    if (!res.ok) {
      pushToast(res.message, 'warn');
      return;
    }

    let nextInv = runtime.inventory;
    if (res.consumed) {
      nextInv = removeInventoryItem(runtime.inventory, itemId, 1).inventory;
    }
    const nextParty = runtime.party.map((r, idx) => (idx === roleIndex ? res.role : r));
    audioEngine.playSfx(item.type === 'consumable' ? 'heal' : 'click');
    set({ runtime: { ...runtime, party: nextParty, inventory: nextInv } });
    pushToast(res.message, 'success');
  },

  healPartyMemberOutOfBattle: (healerIdx, targetIdx) => {
    const { runtime, activeMod, pushToast } = get();
    if (!runtime) return;
    const healer = runtime.party[healerIdx];
    const target = runtime.party[targetIdx];
    if (!healer || !target) return;
    const res = healAllyOutOfBattle(healer, target, activeMod);
    if (!res.ok) {
      pushToast(res.message, 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const nextParty = runtime.party.map((r, idx) =>
      idx === healerIdx ? res.healer : idx === targetIdx ? res.target : r
    );
    set({ runtime: { ...runtime, party: nextParty } });
    pushToast(res.message, 'success');
  },

  depoisonPartyMemberOutOfBattle: (healerIdx, targetIdx) => {
    const { runtime, pushToast } = get();
    if (!runtime) return;
    const healer = runtime.party[healerIdx];
    const target = runtime.party[targetIdx];
    if (!healer || !target) return;
    const res = depoisonAllyOutOfBattle(healer, target);
    if (!res.ok) {
      pushToast(res.message, 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const nextParty = runtime.party.map((r, idx) =>
      idx === healerIdx ? res.healer : idx === targetIdx ? res.target : r
    );
    set({ runtime: { ...runtime, party: nextParty } });
    pushToast(res.message, 'success');
  },

  leavePartyMember: async (roleIdx) => {
    const { runtime, activeMod, pushToast } = get();
    if (!runtime || roleIdx <= 0) return;
    const member = runtime.party[roleIdx];
    if (!member) return;
    const def = activeMod.characters.find((c) => c.id === member.characterId);
    if (def?.leaveEventId && activeMod.luaScripts?.[def.leaveEventId]) {
      await get().runEventById(`lua:${def.leaveEventId}`);
      return;
    }
    set({
      runtime: {
        ...runtime,
        party: runtime.party.filter((_, idx) => idx !== roleIdx),
      },
    });
    pushToast(`${member.name} 已离队`, 'info');
  },

  buyShopItem: (shopId, itemId) => {
    const { activeMod, runtime, pushToast } = get();
    if (!runtime) return;
    const shop = activeMod.shops.find((s) => s.id === shopId);
    const entry = shop?.items.find((i) => i.itemId === itemId);
    const item = activeMod.items.find((i) => i.id === itemId);
    if (!entry || !item) return;

    if (runtime.silver < entry.price) {
      pushToast('银两不足！', 'warn');
      return;
    }
    audioEngine.playSfx('chest');
    set({
      runtime: {
        ...runtime,
        silver: runtime.silver - entry.price,
        inventory: addInventoryItem(runtime.inventory, itemId, 1),
      },
    });
    pushToast(`购入【${item.name}】（-${entry.price}两）`, 'success');
  },

  closeShop: () => {
    const resolver = get().shopResolve;
    set({ activeShopId: null, shopResolve: null });
    resolver?.();
  },

  saveToSlot: async (slotId, label) => {
    const { activeMod, runtime, pushToast } = get();
    if (!runtime) return;
    const scene = get().getCurrentScene();
    const save: GameSaveData = {
      version: '1.0.0',
      slotId,
      label: label || `${scene?.name ?? '江湖'} · ${runtime.party[0]?.name ?? '侠客'}`,
      modId: activeMod.meta.id,
      modName: activeMod.meta.name,
      savedAt: new Date().toISOString(),
      playtimeSec: Math.round((Date.now() - runtime.startedAtMs) / 1000),
      sceneId: runtime.sceneId,
      sceneName: scene?.name ?? runtime.sceneId,
      playerPos: { ...runtime.playerPos },
      lastWorldPos: runtime.lastWorldPos ? { ...runtime.lastWorldPos } : undefined,
      silver: runtime.silver,
      party: runtime.party,
      inventory: runtime.inventory,
      flags: runtime.flags,
      openedChests: runtime.openedChests,
      triggeredOnce: runtime.triggeredOnce,
      hiddenEntities: runtime.hiddenEntities,
      eventOverrides: runtime.eventOverrides,
      questLog: runtime.questLog,
    };
    await saveGameSlot(save);
    const saves = await listSaveSlots();
    set({ saves });
    pushToast(`已保存至【${save.label}】`, 'success');
  },

  loadFromSave: (save) => {
    const { activeMod, customMods, pushToast, selectBuiltinMod } = get();
    if (activeMod.meta.id !== save.modId) {
      void selectBuiltinMod(save.modId);
    }
    const targetMod =
      activeMod.meta.id === save.modId
        ? activeMod
        : loadedBuiltinCache.get(save.modId) ??
          customMods.find((m) => m.meta.id === save.modId) ??
          activeMod;
    const scene = targetMod.scenes.find((s) => s.id === save.sceneId) ?? targetMod.scenes[0];
    audioEngine.playBgm(scene?.bgmId ?? '19');
    set({
      appMode: 'playing',
      activeMod: cloneMod(targetMod),
      battle: null,
      battleResultSummary: null,
      dialogue: null,
      activeShopId: null,
      ending: null,
      runtime: {
        sceneId: scene.id,
        playerPos: { ...save.playerPos },
        lastWorldPos: save.lastWorldPos ? { ...save.lastWorldPos } : undefined,
        silver: save.silver,
        party: save.party,
        inventory: save.inventory,
        flags: save.flags,
        openedChests: save.openedChests,
        triggeredOnce: save.triggeredOnce,
        hiddenEntities: save.hiddenEntities,
        eventOverrides: save.eventOverrides ?? {},
        questLog: save.questLog,
        startedAtMs: Date.now() - save.playtimeSec * 1000,
      },
    });
    pushToast(`已读取存档：${save.label}`, 'success');
  },

  // ===== BATTLE ACTIONS =====

  setBattleMode: (battleUi) => set({ battleUi }),

  notifyBattleVisualReady: (battleId) => {
    pendingVisualReadyBattleId = battleId;
    const fn = battleVisualReadyResolver;
    if (fn) {
      battleVisualReadyResolver = null;
      fn(battleId);
    }
  },

  toggleAutoBattle: () => {
    const next = !get().autoBattle;
    set({ autoBattle: next });
    const battle = get().battle;
    if (next && battle && battle.status === 'ongoing') {
      const active = getActiveUnit(battle);
      if (active && active.team === 'player') {
        setTimeout(() => runAITurnForUnit(get, set), get().battleSpeed === 2 ? 90 : 220);
      }
    }
  },

  toggleBattleSpeed: () => {
    set((s) => ({ battleSpeed: s.battleSpeed === 1 ? 2 : 1 }));
  },

  performBattleMove: (to) => {
    const { battle, activeMod, pushToast } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const res = executeMove(battle, active.unitId, to, activeMod);
    if (!res.ok) {
      pushToast(res.reason ?? '无法移动', 'warn');
      return;
    }
    audioEngine.playSfx('click');
    const updatedActive = getActiveUnit(res.state);
    const firstUsableSkill = updatedActive?.role.skills.find((sk) => {
      const def = activeMod.skills.find((s) => s.id === sk.skillId);
      return def && updatedActive.role.mp >= def.mpCost && updatedActive.role.tili >= def.tiliCost;
    });
    set({
      battle: res.state,
      lastMovePath: res.path
        ? { unitId: active.unitId, path: res.path, key: Date.now() }
        : null,
      battleUi: firstUsableSkill
        ? { mode: 'skill', selectedSkillId: firstUsableSkill.skillId }
        : { mode: 'idle' },
    });
  },

  performBattleUndoMove: () => {
    const { battle } = get();
    if (!battle) return false;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player' || !active.hasMoved || active.hasActed) return false;
    const res = revertMove(battle, active.unitId);
    if (!res.ok) return false;
    audioEngine.playSfx('click');
    set({ battle: res.state, lastMovePath: null, battleUi: { mode: 'move' } });
    return true;
  },

  performBattleSkill: (skillId, targetPos) => {
    const { battle, activeMod, pushToast } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const res = executeSkill(battle, active.unitId, skillId, targetPos, activeMod);
    if (!res.ok) {
      pushToast(res.reason ?? '无法施招', 'warn');
      return;
    }
    const style = res.castVfx?.style ?? 'slash';
    audioEngine.playSfx(
      style === 'golden_heal'
        ? 'heal'
        : style === 'poison_mist'
          ? 'poison'
          : style === 'palm'
            ? 'palm'
            : 'slash'
    );
    const skillDef = activeMod.skills.find((s) => s.id === skillId);
    const impactDelayMs = get().battleSpeed === 2 ? 130 : 240;
    const hadKill = (res.killedUnitIds?.length ?? 0) > 0;
    set({
      battle: res.state,
      battleUi: { mode: 'idle' },
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            skillName: res.castVfx.skillName ?? skillDef?.name,
            category: skillDef?.category,
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            impactDelayMs,
            key: Date.now(),
          }
        : null,
    });
    if (res.state.status !== 'ongoing') {
      checkBattleResolution(get, set);
    } else {
      schedulePostActionAdvance(get, set, hadKill);
    }
  },

  performBattleItem: (itemId, targetPos) => {
    const { battle, runtime, activeMod, pushToast } = get();
    if (!battle || !runtime) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const { result, inventory } = executeItemInBattle(
      battle,
      active.unitId,
      itemId,
      targetPos,
      runtime.inventory,
      activeMod
    );
    if (!result.ok) {
      pushToast(result.reason ?? '无法使用物品', 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const itemDef = activeMod.items.find((i) => i.id === itemId);
    const impactDelayMs = get().battleSpeed === 2 ? 130 : 240;
    const hadKill = (result.killedUnitIds?.length ?? 0) > 0;
    set({
      battle: result.state,
      runtime: { ...runtime, inventory },
      battleUi: { mode: 'idle' },
      pendingVfx: {
        style: itemDef?.type === 'hidden_weapon' ? 'anqi' : 'golden_heal',
        skillName: itemDef?.name,
        category: itemDef?.type === 'hidden_weapon' ? 'anqi' : 'heal',
        fromCell: { col: active.col, row: active.row },
        cells: [targetPos],
        attackerUnitId: active.unitId,
        impactDelayMs,
        key: Date.now(),
      },
    });
    if (result.state.status !== 'ongoing') {
      checkBattleResolution(get, set);
    } else {
      schedulePostActionAdvance(get, set, hadKill);
    }
  },

  performBattleSelfItem: (itemId) => {
    const { battle } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    get().performBattleItem(itemId, { col: active.col, row: active.row });
  },

  performBattleUsePoison: (targetPos) => {
    const { battle, pushToast } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const res = executeUsePoison(battle, active.unitId, targetPos);
    if (!res.ok) {
      pushToast(res.reason ?? '无法用毒', 'warn');
      return;
    }
    audioEngine.playSfx('poison');
    const impactDelayMs = get().battleSpeed === 2 ? 130 : 240;
    set({
      battle: res.state,
      battleUi: { mode: 'idle' },
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            skillName: res.castVfx.skillName ?? '施毒',
            category: 'poison',
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            impactDelayMs,
            key: Date.now(),
          }
        : null,
    });
    if (res.state.status !== 'ongoing') {
      checkBattleResolution(get, set);
    } else {
      schedulePostActionAdvance(get, set);
    }
  },

  performBattleHeal: (targetPos) => {
    const { battle, activeMod, pushToast } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const res = executeHealAction(battle, active.unitId, targetPos, activeMod);
    if (!res.ok) {
      pushToast(res.reason ?? '无法医疗', 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const impactDelayMs = get().battleSpeed === 2 ? 130 : 240;
    set({
      battle: res.state,
      battleUi: { mode: 'idle' },
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            skillName: res.castVfx.skillName ?? '医疗',
            category: 'heal',
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            impactDelayMs,
            key: Date.now(),
          }
        : null,
    });
    schedulePostActionAdvance(get, set);
  },

  performBattleDepoison: (targetPos) => {
    const { battle, pushToast } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const res = executeDepoisonAction(battle, active.unitId, targetPos);
    if (!res.ok) {
      pushToast(res.reason ?? '无法解毒', 'warn');
      return;
    }
    audioEngine.playSfx('heal');
    const impactDelayMs = get().battleSpeed === 2 ? 130 : 240;
    set({
      battle: res.state,
      battleUi: { mode: 'idle' },
      pendingVfx: res.castVfx
        ? {
            style: res.castVfx.style,
            skillName: res.castVfx.skillName ?? '解毒',
            category: 'heal',
            fromCell: res.castVfx.from,
            cells: res.castVfx.cells,
            attackerUnitId: active.unitId,
            impactDelayMs,
            key: Date.now(),
          }
        : null,
    });
    schedulePostActionAdvance(get, set);
  },

  performBattleWait: () => {
    const { battle, activeMod, autoBattle, battleSpeed } = get();
    if (!battle || battle.status !== 'ongoing') return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    audioEngine.playSfx('click');
    const res = deferTurnWait(battle, active.unitId, activeMod);
    set({ battle: res.state, lastMovePath: null, battleUi: { mode: 'move' } });
    const nextActive = getActiveUnit(res.state);
    if (nextActive && (nextActive.team === 'enemy' || autoBattle)) {
      setTimeout(() => runEnemyTurnLoop(get, set), battleSpeed === 2 ? 90 : 220);
    }
  },

  performBattleRest: () => {
    const { battle, activeMod } = get();
    if (!battle) return;
    const active = getActiveUnit(battle);
    if (!active || active.team !== 'player') return;
    const res = executeRest(battle, active.unitId, activeMod);
    if (res.ok) {
      audioEngine.playSfx('heal');
      set({ battle: res.state, battleUi: { mode: 'idle' } });
      schedulePostActionAdvance(get, set);
    }
  },

  performBattleEndTurn: () => {
    const { battle, activeMod, autoBattle, battleSpeed } = get();
    if (!battle || battle.status !== 'ongoing') return;
    const next = advanceTurn(battle, activeMod);
    set({ battle: next, lastMovePath: null, battleUi: { mode: 'move' } });
    const nextActive = getActiveUnit(next);
    if (nextActive && (nextActive.team === 'enemy' || autoBattle)) {
      setTimeout(() => runEnemyTurnLoop(get, set), battleSpeed === 2 ? 90 : 220);
    }
  },

  performBattleRetreat: () => {
    const { battle } = get();
    if (!battle || !battle.canRetreat) return;
    const next = retreatBattle(battle);
    set({ battle: next });
    checkBattleResolution(get, set);
  },
}));

async function initBattleSession(
  battleDef: BattleDef,
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void
): Promise<'victory' | 'defeat' | 'retreated'> {
  const { activeMod, runtime } = get();
  if (!runtime) return 'defeat';
  const battleMeta = battleDef.battleSceneMetaUrl
    ? await fetchSceneMeta(battleDef.battleSceneMetaUrl).catch(() => null)
    : null;
  const bState = createBattleState(battleDef, runtime.party, activeMod, battleMeta);
  pendingVisualReadyBattleId = null;
  audioEngine.playBgm(battleDef.bgmId || '5');
  set({
    battle: bState,
    battleUi: { mode: 'move' },
    autoBattle: false,
    battleBanner: null,
    lastMovePath: null,
    pendingVfx: null,
  });

  if (typeof window !== 'undefined' && battleDef.battleSceneGltfUrl && pendingVisualReadyBattleId !== bState.battleId) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        battleVisualReadyResolver = null;
        resolve();
      };
      battleVisualReadyResolver = (id) => {
        if (id === bState.battleId) done();
      };
      const timer = setTimeout(done, 2600);
    });
  }

  if (get().battle?.battleId !== bState.battleId) {
    return 'retreated';
  }
  set({ battleBanner: '战斗开始' });
  setTimeout(() => {
    if (get().battle?.battleId === bState.battleId) {
      set({ battleBanner: null });
    }
  }, 1450);

  return new Promise<'victory' | 'defeat' | 'retreated'>((resolve) => {
    battlePromiseResolver = resolve;
    const first = getActiveUnit(bState);
    if (first && (first.team === 'enemy' || get().autoBattle)) {
      setTimeout(() => runEnemyTurnLoop(get, set), get().battleSpeed === 2 ? 260 : 520);
    }
  });
}

function schedulePostActionAdvance(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void,
  hadKill = false
): void {
  const { battleSpeed, activeMod } = get();
  const baseDelay = battleSpeed === 2 ? 440 : 840;
  const delay = baseDelay + (hadKill ? (battleSpeed === 2 ? 260 : 450) : 0);
  setTimeout(() => {
    const latest = get().battle;
    if (!latest || latest.status !== 'ongoing') return;
    const next = advanceTurn(latest, activeMod);
    set({ battle: next, lastMovePath: null, battleUi: { mode: 'move' } });
    const nextActive = getActiveUnit(next);
    if (nextActive && (nextActive.team === 'enemy' || get().autoBattle)) {
      setTimeout(() => runEnemyTurnLoop(get, set), get().battleSpeed === 2 ? 120 : 260);
    }
  }, delay);
}

function runAITurnForUnit(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void
): void {
  const { battle, activeMod, battleSpeed } = get();
  if (!battle || battle.status !== 'ongoing') return;
  const unit = getActiveUnit(battle);
  if (!unit) return;

  const decision = computeBestAIAction(battle, unit.unitId, activeMod);
  let cur = battle;
  let movedSteps = 0;

  if (decision.moveTo && !unit.hasMoved) {
    const moveRes = executeMove(cur, unit.unitId, decision.moveTo, activeMod);
    if (moveRes.ok) {
      cur = moveRes.state;
      movedSteps = Math.max(1, (moveRes.path?.length ?? 2) - 1);
      set({
        battle: cur,
        lastMovePath: moveRes.path
          ? { unitId: unit.unitId, path: moveRes.path, key: Date.now() }
          : null,
      });
    }
  }

  const executeStep2 = () => {
    const curBattle = get().battle;
    if (!curBattle || curBattle.status !== 'ongoing') return;
    let after = curBattle;
    let hadKill = false;
    const speedNow = get().battleSpeed;
    const impactDelayMs = speedNow === 2 ? 130 : 240;

    if (decision.skillId && decision.targetPos) {
      const skillDef = activeMod.skills.find((s) => s.id === decision.skillId);
      const skillRes = executeSkill(
        after,
        unit.unitId,
        decision.skillId,
        decision.targetPos,
        activeMod
      );
      if (skillRes.ok) {
        after = skillRes.state;
        hadKill = (skillRes.killedUnitIds?.length ?? 0) > 0;
        audioEngine.playSfx(
          skillRes.castVfx?.style === 'poison_mist' ? 'poison' : 'slash'
        );
        set({
          battle: after,
          pendingVfx: skillRes.castVfx
            ? {
                style: skillRes.castVfx.style,
                skillName: skillRes.castVfx.skillName ?? skillDef?.name,
                category: skillDef?.category,
                fromCell: skillRes.castVfx.from,
                cells: skillRes.castVfx.cells,
                attackerUnitId: unit.unitId,
                impactDelayMs,
                key: Date.now(),
              }
            : null,
        });
      }
    } else {
      const restRes = executeRest(after, unit.unitId, activeMod);
      if (restRes.ok) after = restRes.state;
      set({ battle: after });
    }

    if (after.status !== 'ongoing') {
      checkBattleResolution(get, set);
      return;
    }

    const baseDelay = speedNow === 2 ? 420 : 800;
    const delay = baseDelay + (hadKill ? (speedNow === 2 ? 260 : 450) : 0);
    setTimeout(() => {
      const latest = get().battle;
      if (!latest || latest.status !== 'ongoing') return;
      const advanced = advanceTurn(latest, activeMod);
      set({ battle: advanced, lastMovePath: null, battleUi: { mode: 'move' } });
      const nextActive = getActiveUnit(advanced);
      if (nextActive && (nextActive.team === 'enemy' || get().autoBattle)) {
        setTimeout(() => runEnemyTurnLoop(get, set), get().battleSpeed === 2 ? 110 : 240);
      }
    }, delay);
  };

  if (movedSteps > 0) {
    const moveWaitMs = Math.max(
      260,
      Math.min(1350, movedSteps * (battleSpeed === 2 ? 95 : 165))
    );
    setTimeout(executeStep2, moveWaitMs);
  } else {
    executeStep2();
  }
}

function runEnemyTurnLoop(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void
): void {
  const { battle, autoBattle } = get();
  if (!battle || battle.status !== 'ongoing') return;
  const unit = getActiveUnit(battle);
  if (!unit) return;
  if (unit.team === 'player' && !autoBattle) return;
  runAITurnForUnit(get, set);
}

function checkBattleResolution(
  get: () => GameStoreState,
  set: (partial: Partial<GameStoreState>) => void
): void {
  const { battle, runtime, activeMod } = get();
  if (!battle || battle.status === 'ongoing' || !runtime) return;

  const battleDef = activeMod.battles.find((b) => b.id === battle.battleId);
  let summaryLines: string[] = [];

  if (battle.status === 'victory') {
    audioEngine.playSfx('victory');
    const syncedParty = runtime.party.map((member) => {
      const unit = battle.units.find(
        (u) => u.team === 'player' && u.role.characterId === member.characterId
      );
      if (!unit) return member;
      return {
        ...unit.role,
        hp: Math.max(1, unit.role.hp),
        tili: Math.max(40, unit.role.tili),
      };
    });

    if (battleDef) {
      const rewards = applyBattleVictoryRewards(
        battleDef,
        syncedParty,
        runtime.inventory,
        activeMod
      );
      summaryLines = rewards.logs;
      set({
        runtime: {
          ...runtime,
          party: rewards.party,
          inventory: rewards.inventory,
          silver: runtime.silver + rewards.silverGain,
        },
      });
    } else {
      set({ runtime: { ...runtime, party: syncedParty } });
    }
  } else if (battle.status === 'defeat') {
    audioEngine.playSfx('defeat');
    summaryLines = ['胜败乃兵家常事，全队气血暂恢复三成。'];
    const revived = runtime.party.map((p) => ({
      ...p,
      hp: Math.max(10, Math.floor(p.maxHp * 0.3)),
    }));
    set({ runtime: { ...runtime, party: revived } });
  } else {
    summaryLines = ['全队撤离战场。'];
  }

  const outcome = battle.status;
  const finishDelayMs = get().battleSpeed === 2 ? 520 : 1050;
  setTimeout(() => {
    set({
      battleResultSummary: {
        battleName: battle.battleName,
        outcome,
        lines: summaryLines.length > 0 ? summaryLines : ['战斗结束'],
        resolve: () => {
          set({ battleResultSummary: null, battle: null, battleBanner: null, autoBattle: false });
          battlePromiseResolver?.(outcome);
          battlePromiseResolver = null;
        },
      },
    });
  }, finishDelayMs);
}
