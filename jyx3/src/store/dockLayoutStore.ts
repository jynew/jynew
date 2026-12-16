import { create } from 'zustand';
import {
  sanitizeDockTree,
  type DockNode,
} from '../core/editor/dockLayout';

export const DOCK_LAYOUT_STORAGE_KEY = 'jyx3_editor_dock_layouts_v1';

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
  getLayout: (
    workspaceId: string,
    panelIds: string[],
    defaultLayout: DockNode
  ) => DockNode;
  setLayout: (workspaceId: string, next: DockNode) => void;
  resetWorkspaceLayout: (workspaceId: string) => void;
  resetAllLayouts: () => void;
}

export const useDockLayoutStore = create<DockLayoutStoreState>((set, get) => ({
  layouts: readStoredLayouts(),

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

  resetWorkspaceLayout: (workspaceId) => {
    set((s) => {
      if (!(workspaceId in s.layouts)) return s;
      const updated = { ...s.layouts };
      delete updated[workspaceId];
      writeStoredLayouts(updated);
      return { layouts: updated };
    });
  },

  resetAllLayouts: () => {
    writeStoredLayouts({});
    set({ layouts: {} });
  },
}));
