import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type * as MonacoNS from 'monaco-editor';
import type { ModExtensionDiagnostic } from '../../core/extensions/coreHookTypes';

export interface LuaCodeEditorHandle {
  insertSnippet: (snippet: string) => void;
  focus: () => void;
  revealPosition: (line: number, column?: number) => void;
  openSearch: () => void;
  openCommandPalette: () => void;
  undo: () => boolean;
  redo: () => boolean;
}

interface LuaCodeEditorProps {
  /** Namespace isolating models across MOD switches (e.g. mod.meta.id). */
  namespace?: string;
  /** Unique script key (e.g. "1" or "quests/intro"). */
  scriptKey?: string;
  value: string;
  onChange: (next: string) => void;
  diagnostics?: ModExtensionDiagnostic[];
  placeholder?: string;
  readOnly?: boolean;
  minimap?: boolean;
  wordWrap?: boolean;
  onCursorChange?: (pos: { line: number; col: number }) => void;
  onFocus?: () => void;
}

type MonacoSetupModule = typeof import('./monacoLuaSetup');

let monacoLoadPromise: Promise<{
  monaco: typeof MonacoNS;
  langId: string;
  themeId: string;
}> | null = null;

function loadMonacoLazy() {
  if (!monacoLoadPromise) {
    monacoLoadPromise = import('./monacoLuaSetup').then((mod: MonacoSetupModule) => ({
      monaco: mod.ensureMonacoLuaConfigured(),
      langId: mod.JYX_LUA_LANG_ID,
      themeId: mod.JYX_VSCODE_THEME_ID,
    }));
  }
  return monacoLoadPromise;
}

/**
 * Shared Monaco ITextModel registry across open tabs and split panes.
 * - Preserves per-file undo/redo history while switching tabs.
 * - Enables real-time synchronized editing when the same script is open in both split panes.
 */
const sharedLuaModels = new Map<string, MonacoNS.editor.ITextModel>();

export function buildLuaModelId(namespace: string, scriptKey: string): string {
  return `${namespace}::${scriptKey}`;
}

export function disposeLuaModel(namespace: string, scriptKey: string): void {
  const id = buildLuaModelId(namespace, scriptKey);
  const model = sharedLuaModels.get(id);
  if (model) {
    if (!model.isDisposed()) model.dispose();
    sharedLuaModels.delete(id);
  }
}

export function pruneUnusedLuaModels(keepModelIds: Set<string>): void {
  for (const [id, model] of sharedLuaModels.entries()) {
    if (!keepModelIds.has(id)) {
      if (!model.isDisposed()) model.dispose();
      sharedLuaModels.delete(id);
    }
  }
}

function getOrCreateSharedModel(
  monaco: typeof MonacoNS,
  modelId: string,
  initialValue: string,
  langId: string
): MonacoNS.editor.ITextModel {
  const existing = sharedLuaModels.get(modelId);
  if (existing && !existing.isDisposed()) {
    return existing;
  }
  const created = monaco.editor.createModel(initialValue, langId);
  sharedLuaModels.set(modelId, created);
  return created;
}

export const LuaCodeEditor = forwardRef<LuaCodeEditorHandle, LuaCodeEditorProps>(
  (
    {
      namespace = 'default',
      scriptKey = 'default',
      value,
      onChange,
      diagnostics,
      placeholder,
      readOnly = false,
      minimap = true,
      wordWrap = false,
      onCursorChange,
      onFocus,
    },
    ref
  ) => {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<MonacoNS.editor.IStandaloneCodeEditor | null>(null);
    const monacoRef = useRef<typeof MonacoNS | null>(null);
    const langIdRef = useRef<string>('jyx-lua');
    const activeModelIdRef = useRef<string>(buildLuaModelId(namespace, scriptKey));
    const viewStatesRef = useRef<Map<string, MonacoNS.editor.ICodeEditorViewState | null>>(
      new Map()
    );
    const [loading, setLoading] = useState(true);

    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onCursorChangeRef = useRef(onCursorChange);
    onCursorChangeRef.current = onCursorChange;
    const onFocusRef = useRef(onFocus);
    onFocusRef.current = onFocus;
    const valueRef = useRef(value);
    valueRef.current = value;
    const suppressEmitRef = useRef(false);

    const targetModelId = buildLuaModelId(namespace, scriptKey);

    // Lazy-load Monaco and mount the VS Code editor once per pane
    useEffect(() => {
      let disposed = false;
      const container = mountRef.current;
      if (!container) return;

      void loadMonacoLazy().then(({ monaco, langId, themeId }) => {
        if (disposed || !mountRef.current) return;
        monacoRef.current = monaco;
        langIdRef.current = langId;

        const initId = activeModelIdRef.current;
        const initialModel = getOrCreateSharedModel(monaco, initId, valueRef.current, langId);
        if (initialModel.getValue() !== valueRef.current) {
          suppressEmitRef.current = true;
          try {
            initialModel.setValue(valueRef.current);
          } finally {
            suppressEmitRef.current = false;
          }
        }

        const instance = monaco.editor.create(mountRef.current, {
          model: initialModel,
          theme: themeId,
          automaticLayout: true,
          readOnly,
          placeholder,
          fontSize: 13,
          lineHeight: 21,
          fontFamily:
            'Cascadia Code, Consolas, "Fira Code", Menlo, Monaco, "Microsoft YaHei", monospace',
          fontLigatures: true,
          tabSize: 2,
          insertSpaces: true,
          detectIndentation: false,
          minimap: { enabled: minimap, scale: 1, showSlider: 'mouseover' },
          wordWrap: wordWrap ? 'on' : 'off',
          scrollBeyondLastLine: true,
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          renderLineHighlight: 'all',
          lineNumbers: 'on',
          folding: true,
          foldingHighlight: true,
          showFoldingControls: 'mouseover',
          bracketPairColorization: { enabled: true },
          guides: { indentation: true, bracketPairs: true },
          stickyScroll: { enabled: true },
          quickSuggestions: { other: true, comments: false, strings: true },
          suggestOnTriggerCharacters: true,
          parameterHints: { enabled: true },
          hover: { enabled: 'on', delay: 220 },
          contextmenu: true,
          padding: { top: 10, bottom: 32 },
        });

        editorRef.current = instance;
        setLoading(false);

        const contentDisp = instance.onDidChangeModelContent(() => {
          if (suppressEmitRef.current) return;
          const next = instance.getValue();
          if (next !== valueRef.current) {
            onChangeRef.current(next);
          }
        });

        const cursorDisp = instance.onDidChangeCursorPosition((e) => {
          onCursorChangeRef.current?.({
            line: e.position.lineNumber,
            col: e.position.column,
          });
        });

        const focusDisp = instance.onDidFocusEditorWidget(() => {
          onFocusRef.current?.();
        });

        (instance as unknown as { __jyxDisposables?: MonacoNS.IDisposable[] }).__jyxDisposables = [
          contentDisp,
          cursorDisp,
          focusDisp,
        ];
      });

      return () => {
        disposed = true;
        const inst = editorRef.current;
        if (inst) {
          const disps = (inst as unknown as { __jyxDisposables?: MonacoNS.IDisposable[] })
            .__jyxDisposables;
          disps?.forEach((d) => d.dispose());
          // Detach shared model before disposing editor so sibling split panes keep editing safely
          inst.setModel(null);
          inst.dispose();
          editorRef.current = null;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Switch active Monaco model while preserving each file's cursor, scroll, folds & undo history
    useEffect(() => {
      const prevId = activeModelIdRef.current;
      activeModelIdRef.current = targetModelId;

      const editor = editorRef.current;
      const monaco = monacoRef.current;
      if (!editor || !monaco) return;

      if (prevId && prevId !== targetModelId) {
        viewStatesRef.current.set(prevId, editor.saveViewState());
      }

      const nextModel = getOrCreateSharedModel(
        monaco,
        targetModelId,
        valueRef.current,
        langIdRef.current
      );

      suppressEmitRef.current = true;
      try {
        if (nextModel.getValue() !== valueRef.current) {
          nextModel.setValue(valueRef.current);
        }
        if (editor.getModel() !== nextModel) {
          editor.setModel(nextModel);
        }
        const saved = viewStatesRef.current.get(targetModelId);
        if (saved) {
          editor.restoreViewState(saved);
        } else {
          editor.setScrollTop(0);
          editor.setPosition({ lineNumber: 1, column: 1 });
        }
        const pos = editor.getPosition();
        if (pos) {
          onCursorChangeRef.current?.({ line: pos.lineNumber, col: pos.column });
        }
      } finally {
        suppressEmitRef.current = false;
      }
    }, [targetModelId]);

    // Sync external value changes (global Undo/Redo, disk reload, AI patch)
    useEffect(() => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model || model.isDisposed()) return;
      if (model.getValue() !== value) {
        suppressEmitRef.current = true;
        try {
          const pos = editor.getPosition();
          model.setValue(value);
          if (pos) editor.setPosition(pos);
        } finally {
          suppressEmitRef.current = false;
        }
      }
    }, [value]);

    // Sync validation diagnostics into Monaco squiggly markers
    useEffect(() => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      const model = editor?.getModel();
      if (!editor || !monaco || !model || model.isDisposed()) return;
      const lineCount = Math.max(1, model.getLineCount());
      const markers: MonacoNS.editor.IMarkerData[] = (diagnostics ?? []).map((d) => {
        const startLine = Math.max(1, Math.min(lineCount, d.line || 1));
        const maxCol = Math.max(1, model.getLineMaxColumn(startLine));
        const startCol = Math.max(1, Math.min(maxCol, d.column || 1));
        const endLine = d.endLine ? Math.max(startLine, Math.min(lineCount, d.endLine)) : startLine;
        const endMaxCol = Math.max(1, model.getLineMaxColumn(endLine));
        const endCol = d.endColumn
          ? Math.max(startCol + 1, Math.min(endMaxCol, d.endColumn))
          : Math.max(startCol + 1, endMaxCol);
        return {
          startLineNumber: startLine,
          startColumn: startCol,
          endLineNumber: endLine,
          endColumn: endCol,
          message: d.message,
          code: d.code,
          source: d.source,
          severity:
            d.severity === 'error'
              ? monaco.MarkerSeverity.Error
              : d.severity === 'warning'
                ? monaco.MarkerSeverity.Warning
                : monaco.MarkerSeverity.Info,
        };
      });
      monaco.editor.setModelMarkers(model, 'jyx3-lua-validator', markers);
    }, [diagnostics, targetModelId, loading]);

    // Sync runtime editor options (readOnly, minimap, wordWrap)
    useEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.updateOptions({
        readOnly,
        minimap: { enabled: minimap, scale: 1, showSlider: 'mouseover' },
        wordWrap: wordWrap ? 'on' : 'off',
      });
    }, [readOnly, minimap, wordWrap]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          editorRef.current?.focus();
        },
        revealPosition: (line: number, column = 1) => {
          const ed = editorRef.current;
          const model = ed?.getModel();
          if (!ed || !model || model.isDisposed()) return;
          const safeLine = Math.max(1, Math.min(model.getLineCount(), line));
          const safeCol = Math.max(1, Math.min(model.getLineMaxColumn(safeLine), column));
          ed.revealPositionInCenter({ lineNumber: safeLine, column: safeCol });
          ed.setPosition({ lineNumber: safeLine, column: safeCol });
          ed.focus();
        },
        openSearch: () => {
          const ed = editorRef.current;
          if (!ed) return;
          ed.focus();
          void ed.getAction('actions.find')?.run();
        },
        openCommandPalette: () => {
          const ed = editorRef.current;
          if (!ed) return;
          ed.focus();
          void ed.getAction('editor.action.quickCommand')?.run();
        },
        undo: () => {
          const ed = editorRef.current;
          if (!ed) return false;
          ed.trigger('toolbar', 'undo', null);
          return true;
        },
        redo: () => {
          const ed = editorRef.current;
          if (!ed) return false;
          ed.trigger('toolbar', 'redo', null);
          return true;
        },
        insertSnippet: (snippet: string) => {
          const ed = editorRef.current;
          const model = ed?.getModel();
          if (!ed || !model || readOnly) return;
          const sel = ed.getSelection();
          if (!sel) return;
          const linePrefix = model.getValueInRange({
            startLineNumber: sel.startLineNumber,
            startColumn: 1,
            endLineNumber: sel.startLineNumber,
            endColumn: sel.startColumn,
          });
          const text =
            linePrefix.trim().length > 0 && snippet.includes('\n') ? `\n${snippet}` : snippet;
          ed.executeEdits('jyx3-snippet', [
            {
              range: sel,
              text,
              forceMoveMarkers: true,
            },
          ]);
          ed.focus();
        },
      }),
      [readOnly]
    );

    return (
      <div
        className="relative flex min-h-0 flex-1 overflow-hidden bg-[#1e1e1e]"
        data-lua-editor="true"
        data-editor-engine="monaco-vscode"
        data-script-key={scriptKey}
      >
        {loading && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 bg-[#1e1e1e] text-xs text-stone-400">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-sky-400/30 border-t-sky-400" />
            正在启动 VS Code (Monaco) Lua 编辑器…
          </div>
        )}
        <div ref={mountRef} className="h-full w-full" />
      </div>
    );
  }
);

LuaCodeEditor.displayName = 'LuaCodeEditor';
