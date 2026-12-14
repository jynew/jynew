import { create } from 'zustand';
import { validateMod, type ModValidationResult } from '../core/mod/validateMod';
import type {
  BattleDef,
  CharacterDef,
  EventGraph,
  GridCellType,
  ItemDef,
  ModPackage,
  PropKind,
  SceneDef,
  ShopDef,
  SkillDef,
} from '../core/schema/modSchema';
import { SAMPLE_MOD } from '../data/sampleMod';
import type { EditorEntityKind, SelectedEditorTarget } from '../engine/SceneRenderer';

export type EditorTab =
  | 'scene'
  | 'events'
  | 'characters'
  | 'skills'
  | 'items'
  | 'battles'
  | 'shops'
  | 'meta';

export type GizmoMode = 'translate' | 'rotate' | 'scale';
export type GridPaintTool = 'off' | GridCellType;

interface EditorStoreState {
  mod: ModPackage;
  history: ModPackage[];
  future: ModPackage[];
  dirty: boolean;
  validation: ModValidationResult;

  activeTab: EditorTab;
  selectedSceneId: string;
  selectedTarget: SelectedEditorTarget | null;
  gizmoMode: GizmoMode;
  paintTool: GridPaintTool;
  placePropKind: PropKind | null;

  selectedEventId: string;
  selectedNodeId: string | null;
  eventViewMode: 'graph' | 'json';

  selectedCharacterId: string;
  selectedSkillId: string;
  selectedItemId: string;
  selectedBattleId: string;
  selectedShopId: string;

  loadModIntoEditor: (mod: ModPackage) => void;
  resetToSampleMod: () => void;
  mutateMod: (updater: (draft: ModPackage) => void, recordHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;
  markSaved: () => void;

  setActiveTab: (tab: EditorTab) => void;
  setSelectedSceneId: (sceneId: string) => void;
  setSelectedTarget: (target: SelectedEditorTarget | null) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setPaintTool: (tool: GridPaintTool) => void;
  setPlacePropKind: (kind: PropKind | null) => void;

  setSelectedEventId: (id: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setEventViewMode: (mode: 'graph' | 'json') => void;

  setSelectedCharacterId: (id: string) => void;
  setSelectedSkillId: (id: string) => void;
  setSelectedItemId: (id: string) => void;
  setSelectedBattleId: (id: string) => void;
  setSelectedShopId: (id: string) => void;

  // Helpers for entity creation/deletion
  updateEntityTransform: (
    target: SelectedEditorTarget,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number },
    scale: { x: number; y: number; z: number }
  ) => void;
  deleteSelectedEntity: () => void;
  createNewScene: () => void;
  addPropAt: (kind: PropKind, pos: { x: number; y: number; z: number }) => void;
  addNpcToScene: (characterId: string, pos: { x: number; y: number; z: number }) => void;
  addChestToScene: (pos: { x: number; y: number; z: number }) => void;
  addPortalToScene: (targetSceneId: string, pos: { x: number; y: number; z: number }) => void;
  addTriggerToScene: (eventId: string, pos: { x: number; y: number; z: number }) => void;
  paintBattleCell: (col: number, row: number) => void;
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function initialIds(mod: ModPackage) {
  return {
    selectedSceneId: mod.startSceneId || mod.scenes[0]?.id || '',
    selectedEventId: mod.events[0]?.id || '',
    selectedCharacterId: mod.characters[0]?.id || '',
    selectedSkillId: mod.skills[0]?.id || '',
    selectedItemId: mod.items[0]?.id || '',
    selectedBattleId: mod.battles[0]?.id || '',
    selectedShopId: mod.shops[0]?.id || '',
  };
}

export const useEditorStore = create<EditorStoreState>((set, get) => {
  const initMod = deepClone(SAMPLE_MOD);
  return {
    mod: initMod,
    history: [],
    future: [],
    dirty: false,
    validation: validateMod(initMod),

    activeTab: 'scene',
    ...initialIds(initMod),
    selectedTarget: null,
    gizmoMode: 'translate',
    paintTool: 'off',
    placePropKind: null,

    selectedNodeId: null,
    eventViewMode: 'graph',

    loadModIntoEditor: (mod) => {
      const cloned = deepClone(mod);
      set({
        mod: cloned,
        history: [],
        future: [],
        dirty: false,
        validation: validateMod(cloned),
        selectedTarget: null,
        selectedNodeId: null,
        ...initialIds(cloned),
      });
    },

    resetToSampleMod: () => {
      get().loadModIntoEditor(SAMPLE_MOD);
    },

    mutateMod: (updater, recordHistory = true) => {
      const prev = get().mod;
      const next = deepClone(prev);
      updater(next);
      const validation = validateMod(next);
      set((s) => ({
        mod: next,
        dirty: true,
        validation,
        history: recordHistory ? [...s.history.slice(-49), prev] : s.history,
        future: recordHistory ? [] : s.future,
      }));
    },

    undo: () => {
      const { history, mod, future } = get();
      if (history.length === 0) return;
      const previous = history[history.length - 1];
      set({
        mod: previous,
        history: history.slice(0, -1),
        future: [mod, ...future.slice(0, 49)],
        validation: validateMod(previous),
        dirty: true,
      });
    },

    redo: () => {
      const { future, mod, history } = get();
      if (future.length === 0) return;
      const next = future[0];
      set({
        mod: next,
        history: [...history, mod],
        future: future.slice(1),
        validation: validateMod(next),
        dirty: true,
      });
    },

    markSaved: () => set({ dirty: false }),

    setActiveTab: (activeTab) => set({ activeTab }),
    setSelectedSceneId: (selectedSceneId) =>
      set({ selectedSceneId, selectedTarget: null }),
    setSelectedTarget: (selectedTarget) => set({ selectedTarget }),
    setGizmoMode: (gizmoMode) => set({ gizmoMode }),
    setPaintTool: (paintTool) =>
      set({ paintTool, placePropKind: paintTool !== 'off' ? null : get().placePropKind }),
    setPlacePropKind: (placePropKind) =>
      set({ placePropKind, paintTool: placePropKind ? 'off' : get().paintTool }),

    setSelectedEventId: (selectedEventId) =>
      set({ selectedEventId, selectedNodeId: null }),
    setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
    setEventViewMode: (eventViewMode) => set({ eventViewMode }),

    setSelectedCharacterId: (selectedCharacterId) => set({ selectedCharacterId }),
    setSelectedSkillId: (selectedSkillId) => set({ selectedSkillId }),
    setSelectedItemId: (selectedItemId) => set({ selectedItemId }),
    setSelectedBattleId: (selectedBattleId) => set({ selectedBattleId }),
    setSelectedShopId: (selectedShopId) => set({ selectedShopId }),

    updateEntityTransform: (target, position, rotation, scale) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        if (target.kind === 'prop') {
          const item = scene.props.find((p) => p.id === target.id);
          if (item) {
            item.position = position;
            item.rotation = rotation;
            item.scale = scale;
          }
        } else if (target.kind === 'npc') {
          const item = scene.npcs.find((n) => n.id === target.id);
          if (item) {
            item.position = position;
            item.rotY = rotation.y;
          }
        } else if (target.kind === 'chest') {
          const item = scene.chests.find((c) => c.id === target.id);
          if (item) {
            item.position = position;
            item.rotY = rotation.y;
          }
        } else if (target.kind === 'portal') {
          const item = scene.portals.find((p) => p.id === target.id);
          if (item) item.position = position;
        } else if (target.kind === 'trigger') {
          const item = scene.triggers.find((t) => t.id === target.id);
          if (item) item.position = position;
        }
      });
    },

    deleteSelectedEntity: () => {
      const { selectedTarget, selectedSceneId, mutateMod } = get();
      if (!selectedTarget) return;
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        const map: Record<EditorEntityKind, () => void> = {
          prop: () => {
            scene.props = scene.props.filter((p) => p.id !== selectedTarget.id);
          },
          npc: () => {
            scene.npcs = scene.npcs.filter((p) => p.id !== selectedTarget.id);
          },
          chest: () => {
            scene.chests = scene.chests.filter((p) => p.id !== selectedTarget.id);
          },
          portal: () => {
            scene.portals = scene.portals.filter((p) => p.id !== selectedTarget.id);
          },
          trigger: () => {
            scene.triggers = scene.triggers.filter((p) => p.id !== selectedTarget.id);
          },
        };
        map[selectedTarget.kind]();
      });
      set({ selectedTarget: null });
    },

    createNewScene: () => {
      const id = `scene_${Date.now().toString(36)}`;
      get().mutateMod((draft) => {
        const scene: SceneDef = {
          id,
          name: `新场景 ${draft.scenes.length + 1}`,
          subtitle: '自定义3D江湖场景',
          isWorldMap: false,
          theme: 'village',
          groundSize: 64,
          bgmId: 'village',
          ambientColor: '#b7c9d8',
          fogColor: '#1a232e',
          spawnPoint: { x: 0, y: 0, z: 8, rotY: 3.14 },
          props: [],
          npcs: [],
          chests: [],
          portals: [],
          triggers: [],
          battleGrid: {
            cols: 12,
            rows: 10,
            cellSize: 2.2,
            originX: -12,
            originZ: -10,
            cells: {},
          },
        };
        draft.scenes.push(scene);
      });
      set({ selectedSceneId: id, selectedTarget: null });
    },

    addPropAt: (kind, pos) => {
      const id = `prop_${Date.now().toString(36)}`;
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.props.push({
          id,
          name: kind,
          kind,
          position: pos,
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        });
      });
      set({ selectedTarget: { kind: 'prop', id }, placePropKind: null });
    },

    addNpcToScene: (characterId, pos) => {
      const id = `npc_${Date.now().toString(36)}`;
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.npcs.push({
          id,
          characterId,
          position: pos,
          rotY: 0,
          interactRadius: 2.8,
          hiddenByDefault: false,
        });
      });
      set({ selectedTarget: { kind: 'npc', id } });
    },

    addChestToScene: (pos) => {
      const id = `chest_${Date.now().toString(36)}`;
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.chests.push({
          id,
          name: '秘宝木箱',
          position: pos,
          rotY: 0,
          items: draft.items[0] ? [{ itemId: draft.items[0].id, count: 1 }] : [],
          silver: 100,
        });
      });
      set({ selectedTarget: { kind: 'chest', id } });
    },

    addPortalToScene: (targetSceneId, pos) => {
      const id = `portal_${Date.now().toString(36)}`;
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        const dest = draft.scenes.find((s) => s.id === targetSceneId);
        if (!scene) return;
        scene.portals.push({
          id,
          label: `前往 ${dest?.name ?? targetSceneId}`,
          position: pos,
          radius: 2.5,
          targetSceneId,
        });
      });
      set({ selectedTarget: { kind: 'portal', id } });
    },

    addTriggerToScene: (eventId, pos) => {
      const id = `trig_${Date.now().toString(36)}`;
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.triggers.push({
          id,
          name: '区域触发器',
          position: pos,
          radius: 3.2,
          eventId,
          once: true,
          autoTrigger: true,
        });
      });
      set({ selectedTarget: { kind: 'trigger', id } });
    },

    paintBattleCell: (col, row) => {
      const { paintTool, selectedSceneId, mutateMod } = get();
      if (paintTool === 'off') return;
      const key = `${col},${row}`;
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        if (paintTool === 'walkable') {
          delete scene.battleGrid.cells[key];
        } else {
          scene.battleGrid.cells[key] = paintTool;
        }
      }, false);
    },
  };
});

export type { BattleDef, CharacterDef, EventGraph, ItemDef, ShopDef, SkillDef };
