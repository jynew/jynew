import { create } from 'zustand';
import {
  focusDockPanel,
  sanitizeDockTree,
  type DockNode,
} from '../core/editor/dockLayout';
import type { SceneLayoutPresetId } from '../core/editor/sceneLayouts';

export const DOCK_LAYOUT_STORAGE_KEY = 'jyx3_editor_dock_layouts_v3';

function readStoredLayouts(): Record<string, DockNode> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(DOCK_LAYOUT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, DockNode>;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function writeStoredLayouts(layouts: Record<string, DockNode>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DOCK_LAYOUT_STORAGE_KEY, JSON.stringify(layouts));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

interface DockLayoutStoreState {
  layouts: Record<string, DockNode>;
  sceneLayoutPreset: SceneLayoutPresetId;
  getLayout: (
    workspaceId: string,
    panelIds: string[],
    defaultLayout: DockNode
  ) => DockNode;
  setLayout: (workspaceId: string, next: DockNode) => void;
  setSceneLayoutPreset: (presetId: SceneLayoutPresetId, layout: DockNode) => void;
  updateLayout: (
    workspaceId: string,
    panelIds: string[],
    defaultLayout: DockNode,
    updater: (current: DockNode) => DockNode
  ) => void;
  focusPanel: (
    workspaceId: string,
    panelId: string,
    panelIds: string[],
    defaultLayout: DockNode
  ) => void;
  resetWorkspaceLayout: (workspaceId: string) => void;
  resetAllLayouts: () => void;
}

export const useDockLayoutStore = create<DockLayoutStoreState>((set, get) => ({
  layouts: readStoredLayouts(),
  sceneLayoutPreset: 'unity_default',

  getLayout: (workspaceId, panelIds, defaultLayout) => {
    const stored = get().layouts[workspaceId];
    if (!stored) return defaultLayout;
    return sanitizeDockTree(stored, panelIds, defaultLayout);
  },

  setLayout: (workspaceId, next) => {
    set((s) => {
      const updated = { ...s.layouts, [workspaceId]: next };
      writeStoredLayouts(updated);
      return { layouts: updated };
    });
  },

  setSceneLayoutPreset: (presetId, layout) => {
    set((s) => {
      const updated = { ...s.layouts, scene: layout };
      writeStoredLayouts(updated);
      return { layouts: updated, sceneLayoutPreset: presetId };
    });
  },

  updateLayout: (workspaceId, panelIds, defaultLayout, updater) => {
    set((s) => {
      const stored = s.layouts[workspaceId];
      const current = stored ? sanitizeDockTree(stored, panelIds, defaultLayout) : defaultLayout;
      const next = updater(current);
      if (next === current) return s;
      const updated = { ...s.layouts, [workspaceId]: next };
      writeStoredLayouts(updated);
      return { layouts: updated };
    });
  },

  focusPanel: (workspaceId, panelId, panelIds, defaultLayout) => {
    get().updateLayout(workspaceId, panelIds, defaultLayout, (current) =>
      focusDockPanel(current, panelId)
    );
  },

  resetWorkspaceLayout: (workspaceId) => {
    set((s) => {
      const updated = { ...s.layouts };
      delete updated[workspaceId];
      writeStoredLayouts(updated);
      return {
        layouts: updated,
        ...(workspaceId === 'scene' ? { sceneLayoutPreset: 'unity_default' as const } : {}),
      };
    });
  },

  resetAllLayouts: () => {
    writeStoredLayouts({});
    set({ layouts: {}, sceneLayoutPreset: 'unity_default' });
  },
}));
