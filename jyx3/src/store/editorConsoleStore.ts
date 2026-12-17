import { create } from 'zustand';
import {
  appendConsoleEntry,
  MAX_CONSOLE_ENTRIES,
  type EditorLogEntry,
  type EditorLogLevel,
  type EditorLogSource,
} from '../core/editor/editorConsole';
import type { HierarchyTargetRef } from '../core/editor/sceneHierarchy';

export interface LogInput {
  level?: EditorLogLevel;
  source?: EditorLogSource;
  message: string;
  details?: string;
  target?: HierarchyTargetRef;
}

interface EditorConsoleStoreState {
  entries: EditorLogEntry[];
  collapse: boolean;
  autoScroll: boolean;
  clearOnSceneChange: boolean;
  captureBrowserConsole: boolean;
  showInfo: boolean;
  showWarn: boolean;
  showError: boolean;
  query: string;
  sourceFilter: EditorLogSource | 'ALL';
  selectedEntryId: string | null;

  log: (input: LogInput) => void;
  clear: () => void;
  setCollapse: (v: boolean) => void;
  setAutoScroll: (v: boolean) => void;
  setClearOnSceneChange: (v: boolean) => void;
  setCaptureBrowserConsole: (v: boolean) => void;
  setShowInfo: (v: boolean) => void;
  setShowWarn: (v: boolean) => void;
  setShowError: (v: boolean) => void;
  setQuery: (q: string) => void;
  setSourceFilter: (s: EditorLogSource | 'ALL') => void;
  setSelectedEntryId: (id: string | null) => void;
}

let logSeq = 1;

function nextLogId(): string {
  return `log_${Date.now().toString(36)}_${(logSeq++).toString(36)}`;
}

export const useEditorConsoleStore = create<EditorConsoleStoreState>((set) => ({
  entries: [],
  collapse: false,
  autoScroll: true,
  clearOnSceneChange: false,
  captureBrowserConsole: true,
  showInfo: true,
  showWarn: true,
  showError: true,
  query: '',
  sourceFilter: 'ALL',
  selectedEntryId: null,

  log: (input) => {
    const entry: EditorLogEntry = {
      id: nextLogId(),
      level: input.level ?? 'info',
      source: input.source ?? 'Editor',
      message: input.message,
      details: input.details,
      timestamp: Date.now(),
      target: input.target,
    };
    set((s) => ({
      entries: appendConsoleEntry(s.entries, entry, MAX_CONSOLE_ENTRIES),
    }));
  },

  clear: () => set({ entries: [], selectedEntryId: null }),
  setCollapse: (collapse) => set({ collapse }),
  setAutoScroll: (autoScroll) => set({ autoScroll }),
  setClearOnSceneChange: (clearOnSceneChange) => set({ clearOnSceneChange }),
  setCaptureBrowserConsole: (captureBrowserConsole) => set({ captureBrowserConsole }),
  setShowInfo: (showInfo) => set({ showInfo }),
  setShowWarn: (showWarn) => set({ showWarn }),
  setShowError: (showError) => set({ showError }),
  setQuery: (query) => set({ query }),
  setSourceFilter: (sourceFilter) => set({ sourceFilter }),
  setSelectedEntryId: (selectedEntryId) => set({ selectedEntryId }),
}));

export function editorLog(
  message: string,
  opts?: Omit<LogInput, 'message'>
): void {
  useEditorConsoleStore.getState().log({ message, ...opts });
}

function formatConsoleArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.stack || `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

let bridgeRefCount = 0;
let originalWarn: typeof console.warn | null = null;
let originalError: typeof console.error | null = null;
let reentrantGuard = false;

/**
 * Installs a ref-counted, non-intrusive browser `console.warn` / `console.error`
 * listener that forwards engine & runtime warnings/errors into the Unity Console panel.
 */
export function attachEditorConsoleBridge(): () => void {
  if (typeof window === 'undefined') return () => {};
  bridgeRefCount++;
  if (bridgeRefCount === 1) {
    originalWarn = console.warn.bind(console);
    originalError = console.error.bind(console);

    console.warn = (...args: unknown[]) => {
      originalWarn?.(...args);
      if (reentrantGuard) return;
      const st = useEditorConsoleStore.getState();
      if (!st.captureBrowserConsole) return;
      reentrantGuard = true;
      try {
        const text = args.map(formatConsoleArg).join(' ').trim();
        if (text) {
          const [firstLine, ...rest] = text.split('\n');
          const src: EditorLogSource = /three|webgl|gltf|shader|texture/i.test(text)
            ? 'Engine'
            : 'Runtime';
          st.log({
            level: 'warn',
            source: src,
            message: firstLine.slice(0, 260),
            details: rest.length > 0 ? text : undefined,
          });
        }
      } finally {
        reentrantGuard = false;
      }
    };

    console.error = (...args: unknown[]) => {
      originalError?.(...args);
      if (reentrantGuard) return;
      const st = useEditorConsoleStore.getState();
      if (!st.captureBrowserConsole) return;
      reentrantGuard = true;
      try {
        const text = args.map(formatConsoleArg).join(' ').trim();
        if (text) {
          const [firstLine, ...rest] = text.split('\n');
          const src: EditorLogSource = /three|webgl|gltf|shader|texture/i.test(text)
            ? 'Engine'
            : 'Runtime';
          st.log({
            level: 'error',
            source: src,
            message: firstLine.slice(0, 260),
            details: rest.length > 0 ? text : undefined,
          });
        }
      } finally {
        reentrantGuard = false;
      }
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    bridgeRefCount = Math.max(0, bridgeRefCount - 1);
    if (bridgeRefCount === 0) {
      if (originalWarn) console.warn = originalWarn;
      if (originalError) console.error = originalError;
      originalWarn = null;
      originalError = null;
    }
  };
}
