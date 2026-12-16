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
import { createBlankMod } from '../data/blankMod';
import type { EditorEntityKind, SelectedEditorTarget } from '../engine/SceneRenderer';
import type { LocalProjectBinding } from '../platform/localWorkspace';

export type EditorTab =
  | 'scene'
  | 'events'
  | 'characters'
  | 'skills'
  | 'items'
  | 'battles'
  | 'shops'
  | 'ai'
  | 'meta';

export type GizmoMode = 'translate' | 'rotate' | 'scale';
export type GridPaintTool = 'off' | GridCellType;

export type EditorPlacementTool =
  | { kind: 'prop'; propKind: PropKind; gltfUrl?: string }
  | {
      kind: 'npc';
      characterId: string;
      entityKind?: 'npc' | 'bed' | 'object';
      eventId?: string;
    }
  | { kind: 'chest'; name?: string; silver?: number }
  | { kind: 'portal'; targetSceneId: string }
  | { kind: 'trigger'; eventId: string }
  | { kind: 'spawn' };

interface EditorStoreState {
  mod: ModPackage;
  activeProject: LocalProjectBinding | null;
  lastSavedAt: string | null;
  lastReloadedAt: string | null;
  history: ModPackage[];
  future: ModPackage[];
  transformDragStartMod: ModPackage | null;
  dirty: boolean;
  validation: ModValidationResult;

  activeTab: EditorTab;
  selectedSceneId: string;
  selectedTarget: SelectedEditorTarget | null;
  gizmoMode: GizmoMode;
  paintTool: GridPaintTool;
  placementTool: EditorPlacementTool | null;
  continuousPlace: boolean;

  selectedEventId: string;
  selectedNodeId: string | null;
  eventViewMode: 'graph' | 'json';

  selectedCharacterId: string;
  selectedSkillId: string;
  selectedItemId: string;
  selectedBattleId: string;
  selectedShopId: string;

  loadModIntoEditor: (mod: ModPackage) => void;
  loadProjectIntoEditor: (mod: ModPackage, binding: LocalProjectBinding | null) => void;
  setActiveProjectBinding: (binding: LocalProjectBinding | null) => void;
  resetToSampleMod: () => void;
  mutateMod: (updater: (draft: ModPackage) => void, recordHistory?: boolean) => void;
  applyModReplacement: (
    nextMod: ModPackage,
    recordHistory?: boolean,
    focus?: { sceneId?: string; eventId?: string }
  ) => void;
  undo: () => void;
  redo: () => void;
  markSaved: () => void;
  markReloaded: () => void;

  setActiveTab: (tab: EditorTab) => void;
  setSelectedSceneId: (sceneId: string) => void;
  setSelectedTarget: (target: SelectedEditorTarget | null) => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setPaintTool: (tool: GridPaintTool) => void;
  setPlacementTool: (tool: EditorPlacementTool | null) => void;
  setPlacePropKind: (kind: PropKind | null) => void;
  setContinuousPlace: (enabled: boolean) => void;

  setSelectedEventId: (id: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setEventViewMode: (mode: 'graph' | 'json') => void;

  setSelectedCharacterId: (id: string) => void;
  setSelectedSkillId: (id: string) => void;
  setSelectedItemId: (id: string) => void;
  setSelectedBattleId: (id: string) => void;
  setSelectedShopId: (id: string) => void;

  beginTransformDrag: () => void;
  endTransformDrag: () => void;
  updateEntityTransform: (
    target: SelectedEditorTarget,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number },
    scale: { x: number; y: number; z: number },
    recordHistory?: boolean
  ) => void;
  duplicateSelectedEntity: () => void;
  deleteSelectedEntity: () => void;
  createNewScene: () => void;
  duplicateScene: (sceneId: string) => void;
  deleteScene: (sceneId: string) => void;
  placeEntityAt: (pos: { x: number; y: number; z: number }) => void;
  addPropAt: (kind: PropKind, pos: { x: number; y: number; z: number }, gltfUrl?: string) => void;
  addNpcToScene: (
    characterId: string,
    pos: { x: number; y: number; z: number },
    opts?: { entityKind?: 'npc' | 'bed' | 'object'; eventId?: string }
  ) => void;
  addChestToScene: (
    pos: { x: number; y: number; z: number },
    opts?: { name?: string; silver?: number }
  ) => void;
  addPortalToScene: (targetSceneId: string, pos: { x: number; y: number; z: number }) => void;
  addTriggerToScene: (eventId: string, pos: { x: number; y: number; z: number }) => void;
  createQuickDialogueEventForNpc: (npcId: string) => string | null;
  paintBattleCell: (col: number, row: number) => void;
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function makeEntityId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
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
  const initMod = createBlankMod();
  return {
    mod: initMod,
    activeProject: null,
    lastSavedAt: null,
    lastReloadedAt: null,
    history: [],
    future: [],
    transformDragStartMod: null,
    dirty: false,
    validation: validateMod(initMod),

    activeTab: 'scene',
    ...initialIds(initMod),
    selectedTarget: null,
    gizmoMode: 'translate',
    paintTool: 'off',
    placementTool: null,
    continuousPlace: false,

    selectedNodeId: null,
    eventViewMode: 'graph',

    loadModIntoEditor: (mod) => {
      get().loadProjectIntoEditor(mod, null);
    },

    loadProjectIntoEditor: (mod, binding) => {
      const cloned = deepClone(mod);
      set({
        mod: cloned,
        activeProject: binding,
        lastSavedAt: null,
        lastReloadedAt: null,
        history: [],
        future: [],
        transformDragStartMod: null,
        dirty: false,
        validation: validateMod(cloned),
        selectedTarget: null,
        selectedNodeId: null,
        placementTool: null,
        paintTool: 'off',
        ...initialIds(cloned),
      });
    },

    setActiveProjectBinding: (activeProject) => set({ activeProject }),

    resetToSampleMod: () => {
      get().loadProjectIntoEditor(createBlankMod(), null);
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

    applyModReplacement: (nextMod, recordHistory = true, focus) => {
      const prev = get().mod;
      const cloned = deepClone(nextMod);
      const validation = validateMod(cloned);
      set((s) => {
        const nextSceneId =
          focus?.sceneId && cloned.scenes.some((sc) => sc.id === focus.sceneId)
            ? focus.sceneId
            : cloned.scenes.some((sc) => sc.id === s.selectedSceneId)
              ? s.selectedSceneId
              : cloned.startSceneId || cloned.scenes[0]?.id || '';
        const nextEventId =
          focus?.eventId && cloned.events.some((ev) => ev.id === focus.eventId)
            ? focus.eventId
            : cloned.events.some((ev) => ev.id === s.selectedEventId)
              ? s.selectedEventId
              : cloned.events[0]?.id || '';
        return {
          mod: cloned,
          dirty: recordHistory ? true : false,
          validation,
          history: recordHistory ? [...s.history.slice(-49), prev] : s.history,
          future: recordHistory ? [] : s.future,
          selectedSceneId: nextSceneId,
          selectedEventId: nextEventId,
          selectedTarget: null,
          selectedNodeId: null,
        };
      });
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

    markSaved: () => set({ dirty: false, lastSavedAt: new Date().toISOString() }),
    markReloaded: () => set({ dirty: false, lastReloadedAt: new Date().toISOString() }),

    setActiveTab: (activeTab) => set({ activeTab }),
    setSelectedSceneId: (selectedSceneId) =>
      set({ selectedSceneId, selectedTarget: null }),
    setSelectedTarget: (selectedTarget) => set({ selectedTarget }),
    setGizmoMode: (gizmoMode) => set({ gizmoMode }),
    setPaintTool: (paintTool) =>
      set({
        paintTool,
        placementTool: paintTool !== 'off' ? null : get().placementTool,
      }),
    setPlacementTool: (placementTool) =>
      set({
        placementTool,
        paintTool: placementTool ? 'off' : get().paintTool,
      }),
    setPlacePropKind: (kind) =>
      get().setPlacementTool(kind ? { kind: 'prop', propKind: kind } : null),
    setContinuousPlace: (continuousPlace) => set({ continuousPlace }),

    setSelectedEventId: (selectedEventId) =>
      set({ selectedEventId, selectedNodeId: null }),
    setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
    setEventViewMode: (eventViewMode) => set({ eventViewMode }),

    setSelectedCharacterId: (selectedCharacterId) => set({ selectedCharacterId }),
    setSelectedSkillId: (selectedSkillId) => set({ selectedSkillId }),
    setSelectedItemId: (selectedItemId) => set({ selectedItemId }),
    setSelectedBattleId: (selectedBattleId) => set({ selectedBattleId }),
    setSelectedShopId: (selectedShopId) => set({ selectedShopId }),

    beginTransformDrag: () => {
      set({ transformDragStartMod: deepClone(get().mod) });
    },

    endTransformDrag: () => {
      const { transformDragStartMod, mod, history } = get();
      if (!transformDragStartMod) return;
      const before = JSON.stringify(transformDragStartMod);
      const after = JSON.stringify(mod);
      if (before !== after) {
        set({
          history: [...history.slice(-49), transformDragStartMod],
          future: [],
          transformDragStartMod: null,
        });
      } else {
        set({ transformDragStartMod: null });
      }
    },

    updateEntityTransform: (target, position, rotation, scale, recordHistory = false) => {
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
        } else if (target.kind === 'spawn') {
          scene.spawnPoint = {
            x: position.x,
            y: position.y,
            z: position.z,
            rotY: rotation.y,
          };
        }
      }, recordHistory);
    },

    duplicateSelectedEntity: () => {
      const { selectedTarget, selectedSceneId, mutateMod } = get();
      if (!selectedTarget || selectedTarget.kind === 'spawn') return;
      let newId = '';
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        const offset = (pos: { x: number; y: number; z: number }) => ({
          x: Number((pos.x + 1.5).toFixed(2)),
          y: pos.y,
          z: Number((pos.z + 1.5).toFixed(2)),
        });

        if (selectedTarget.kind === 'prop') {
          const src = scene.props.find((p) => p.id === selectedTarget.id);
          if (!src) return;
          newId = makeEntityId('prop');
          scene.props.push({
            ...deepClone(src),
            id: newId,
            name: `${src.name} 副本`,
            position: offset(src.position),
          });
        } else if (selectedTarget.kind === 'npc') {
          const src = scene.npcs.find((n) => n.id === selectedTarget.id);
          if (!src) return;
          newId = makeEntityId('npc');
          scene.npcs.push({
            ...deepClone(src),
            id: newId,
            position: offset(src.position),
            embeddedInScene: false,
            targetNodePaths: undefined,
          });
        } else if (selectedTarget.kind === 'chest') {
          const src = scene.chests.find((c) => c.id === selectedTarget.id);
          if (!src) return;
          newId = makeEntityId('chest');
          scene.chests.push({
            ...deepClone(src),
            id: newId,
            name: `${src.name} 副本`,
            position: offset(src.position),
            embeddedInScene: false,
            targetNodePaths: undefined,
            chestId: undefined,
          });
        } else if (selectedTarget.kind === 'portal') {
          const src = scene.portals.find((p) => p.id === selectedTarget.id);
          if (!src) return;
          newId = makeEntityId('portal');
          scene.portals.push({
            ...deepClone(src),
            id: newId,
            label: `${src.label} 副本`,
            position: offset(src.position),
            targetNodePaths: undefined,
          });
        } else if (selectedTarget.kind === 'trigger') {
          const src = scene.triggers.find((t) => t.id === selectedTarget.id);
          if (!src) return;
          newId = makeEntityId('trig');
          scene.triggers.push({
            ...deepClone(src),
            id: newId,
            name: `${src.name} 副本`,
            position: offset(src.position),
          });
        }
      });
      if (newId) {
        set({ selectedTarget: { kind: selectedTarget.kind, id: newId } });
      }
    },

    deleteSelectedEntity: () => {
      const { selectedTarget, selectedSceneId, mutateMod } = get();
      if (!selectedTarget) return;
      const kind = selectedTarget.kind;
      if (kind === 'spawn') return;
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        const map: Record<Exclude<EditorEntityKind, 'spawn'>, () => void> = {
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
        map[kind]();
      });
      set({ selectedTarget: null });
    },

    createNewScene: () => {
      const id = makeEntityId('scene');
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

    duplicateScene: (sceneId) => {
      const src = get().mod.scenes.find((s) => s.id === sceneId);
      if (!src) return;
      const id = makeEntityId('scene');
      get().mutateMod((draft) => {
        const clone = deepClone(src);
        clone.id = id;
        clone.name = `${src.name} 副本`;
        draft.scenes.push(clone);
      });
      set({ selectedSceneId: id, selectedTarget: null });
    },

    deleteScene: (sceneId) => {
      const { mod, mutateMod } = get();
      if (mod.scenes.length <= 1) return;
      let nextSelected = '';
      mutateMod((draft) => {
        draft.scenes = draft.scenes.filter((s) => s.id !== sceneId);
        if (draft.startSceneId === sceneId && draft.scenes[0]) {
          draft.startSceneId = draft.scenes[0].id;
        }
        nextSelected = draft.scenes[0]?.id ?? '';
      });
      if (get().selectedSceneId === sceneId) {
        set({ selectedSceneId: nextSelected, selectedTarget: null });
      }
    },

    placeEntityAt: (pos) => {
      const { placementTool, continuousPlace, selectedSceneId } = get();
      if (!placementTool) return;

      if (placementTool.kind === 'prop') {
        get().addPropAt(placementTool.propKind, pos, placementTool.gltfUrl);
      } else if (placementTool.kind === 'npc') {
        get().addNpcToScene(placementTool.characterId, pos, {
          entityKind: placementTool.entityKind,
          eventId: placementTool.eventId,
        });
      } else if (placementTool.kind === 'chest') {
        get().addChestToScene(pos, {
          name: placementTool.name,
          silver: placementTool.silver,
        });
      } else if (placementTool.kind === 'portal') {
        get().addPortalToScene(placementTool.targetSceneId, pos);
      } else if (placementTool.kind === 'trigger') {
        get().addTriggerToScene(placementTool.eventId, pos);
      } else if (placementTool.kind === 'spawn') {
        get().mutateMod((draft) => {
          const scene = draft.scenes.find((s) => s.id === selectedSceneId);
          if (scene) {
            scene.spawnPoint = {
              x: pos.x,
              y: pos.y,
              z: pos.z,
              rotY: scene.spawnPoint.rotY,
            };
          }
        });
        set({
          selectedTarget: { kind: 'spawn', id: 'spawnPoint' },
          placementTool: null,
        });
        return;
      }

      if (!continuousPlace) {
        set({ placementTool: null });
      }
    },

    addPropAt: (kind, pos, gltfUrl) => {
      const id = makeEntityId('prop');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.props.push({
          id,
          name: kind,
          kind,
          ...(gltfUrl ? { gltfUrl } : {}),
          position: pos,
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        });
      });
      set({ selectedTarget: { kind: 'prop', id } });
    },

    addNpcToScene: (characterId, pos, opts) => {
      const id = makeEntityId('npc');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        const resolvedCharId =
          draft.characters.find((c) => c.id === characterId)?.id ??
          draft.characters[0]?.id ??
          characterId;
        scene.npcs.push({
          id,
          characterId: resolvedCharId,
          position: pos,
          rotY: 0,
          entityKind: opts?.entityKind ?? 'npc',
          ...(opts?.eventId ? { eventId: opts.eventId } : {}),
          interactRadius: 2.8,
          hiddenByDefault: false,
        });
      });
      set({ selectedTarget: { kind: 'npc', id } });
    },

    addChestToScene: (pos, opts) => {
      const id = makeEntityId('chest');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.chests.push({
          id,
          name: opts?.name?.trim() || '秘宝木箱',
          position: pos,
          rotY: 0,
          items: draft.items[0] ? [{ itemId: draft.items[0].id, count: 1 }] : [],
          silver: opts?.silver ?? 100,
        });
      });
      set({ selectedTarget: { kind: 'chest', id } });
    },

    addPortalToScene: (targetSceneId, pos) => {
      const id = makeEntityId('portal');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        const dest =
          draft.scenes.find((s) => s.id === targetSceneId) ?? draft.scenes[0];
        if (!scene || !dest) return;
        scene.portals.push({
          id,
          label: `前往 ${dest.name}`,
          position: pos,
          radius: 2.5,
          targetSceneId: dest.id,
        });
      });
      set({ selectedTarget: { kind: 'portal', id } });
    },

    addTriggerToScene: (eventId, pos) => {
      const id = makeEntityId('trig');
      const sceneId = get().selectedSceneId;
      let createdEventId = eventId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        if (!createdEventId) {
          if (draft.events[0]) {
            createdEventId = draft.events[0].id;
          } else {
            createdEventId = makeEntityId('ev');
            draft.events.push({
              id: createdEventId,
              name: '区域触发剧情',
              description: '',
              nodes: [
                {
                  id: 'n_start',
                  type: 'start',
                  position: { x: 80, y: 140 },
                  data: {},
                  next: 'n_msg',
                  outputs: {},
                },
                {
                  id: 'n_msg',
                  type: 'showMessage',
                  position: { x: 320, y: 140 },
                  data: { message: '踏入了未知之地……' },
                  outputs: {},
                },
              ],
            });
          }
        }
        scene.triggers.push({
          id,
          name: '区域触发器',
          position: pos,
          radius: 3.2,
          eventId: createdEventId,
          once: true,
          autoTrigger: true,
        });
      });
      set({ selectedTarget: { kind: 'trigger', id } });
    },

    createQuickDialogueEventForNpc: (npcId) => {
      const sceneId = get().selectedSceneId;
      const scene = get().mod.scenes.find((s) => s.id === sceneId);
      const npc = scene?.npcs.find((n) => n.id === npcId);
      if (!scene || !npc) return null;

      const ch = get().mod.characters.find((c) => c.id === npc.characterId);
      const npcName = npc.displayName || ch?.name || '江湖人士';
      const evId = makeEntityId('ev_npc');

      get().mutateMod((draft) => {
        const targetScene = draft.scenes.find((s) => s.id === sceneId);
        const targetNpc = targetScene?.npcs.find((n) => n.id === npcId);
        if (!targetNpc) return;
        draft.events.push({
          id: evId,
          name: `${npcName} 对话剧情`,
          description: `由场景 ${scene.name} 的 ${npcName} 触发`,
          nodes: [
            {
              id: 'n_start',
              type: 'start',
              position: { x: 80, y: 140 },
              data: {},
              next: 'n_talk',
              outputs: {},
            },
            {
              id: 'n_talk',
              type: 'talk',
              position: { x: 340, y: 140 },
              data: {
                speakerId: npc.characterId,
                text: `少侠安好，此处乃${scene.name}，有何需要老朽效劳的？`,
              },
              outputs: {},
            },
          ],
        });
        targetNpc.eventId = evId;
      });
      set({ selectedEventId: evId });
      return evId;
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
