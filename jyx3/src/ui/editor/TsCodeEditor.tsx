import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type * as MonacoNS from 'monaco-editor';
import type { ModExtensionDiagnostic } from '../../core/extensions/coreHookTypes';
import { useEditorStore } from '../../store/editorStore';
import { t } from '../../core/i18n';

export interface TsCodeEditorHandle {
  insertSnippet: (text: string) => void;
  focus: () => void;
  openFind: () => void;
  openCommandPalette: () => void;
  revealLine: (line: number, column?: number) => void;
}

export interface TsCodeEditorProps {
  scriptKey: string;
  value: string;
  allScripts: Record<string, string>;
  onChange: (nextValue: string) => void;
  onSave?: () => void;
  onCursorChange?: (line: number, column: number) => void;
  diagnostics?: ModExtensionDiagnostic[];
  readOnly?: boolean;
  wordWrap?: boolean;
  minimap?: boolean;
}

export const TsCodeEditor = React.forwardRef<TsCodeEditorHandle, TsCodeEditorProps>(
  (
    {
      scriptKey,
      value,
      allScripts,
      onChange,
      onSave,
      onCursorChange,
      diagnostics,
      readOnly = false,
      wordWrap = false,
      minimap = true,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const editorRef = useRef<MonacoNS.editor.IStandaloneCodeEditor | null>(null);
    const monacoRef = useRef<typeof MonacoNS | null>(null);
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    const onCursorRef = useRef(onCursorChange);
    const ignoreNextChangeRef = useRef(false);
    const [loading, setLoading] = useState(true);
    const [loadErr, setLoadErr] = useState<string | null>(null);
    const customTables = useEditorStore((s) => s.mod.customTables);

    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
    onCursorRef.current = onCursorChange;

    useImperativeHandle(ref, () => ({
      insertSnippet: (text: string) => {
        const ed = editorRef.current;
        if (!ed) return;
        const sel = ed.getSelection();
        if (!sel) return;
        ed.executeEdits('jyx3-snippet', [
          { range: sel, text, forceMoveMarkers: true },
        ]);
        ed.focus();
      },
      focus: () => editorRef.current?.focus(),
      openFind: () => {
        editorRef.current?.getAction('actions.find')?.run();
      },
      openCommandPalette: () => {
        editorRef.current?.trigger('keyboard', 'editor.action.quickCommand', {});
      },
      revealLine: (line: number, column = 1) => {
        const ed = editorRef.current;
        if (!ed) return;
        ed.revealPositionInCenter({ lineNumber: Math.max(1, line), column: Math.max(1, column) });
        ed.setPosition({ lineNumber: Math.max(1, line), column: Math.max(1, column) });
        ed.focus();
      },
    }));

    // Lazy-load Monaco TS bundle on mount
    useEffect(() => {
      let cancelled = false;
      let disposeEditor: (() => void) | null = null;

      (async () => {
        try {
          const setupMod = await import('./monacoTsSetup');
          if (cancelled || !containerRef.current) return;
          const monaco = setupMod.ensureMonacoTypeScriptConfigured();
          monacoRef.current = monaco;
          setupMod.syncModScriptsToMonaco(allScripts, scriptKey);
          setupMod.syncCustomTablesDtsToMonaco(useEditorStore.getState().mod.customTables);

          const uri = setupMod.getScriptModelUri(scriptKey);
          let model = monaco.editor.getModel(uri);
          if (!model) {
            model = monaco.editor.createModel(value, 'typescript', uri);
          } else if (model.getValue() !== value) {
            model.setValue(value);
          }

          const editor = monaco.editor.create(containerRef.current, {
            model,
            theme: 'jyx3-wuxia-dark',
            readOnly,
            automaticLayout: true,
            fontSize: 13,
            lineHeight: 21,
            fontFamily: "'Cascadia Code', 'Fira Code', 'JetBrains Mono', Consolas, monospace",
            tabSize: 2,
            insertSpaces: true,
            wordWrap: wordWrap ? 'on' : 'off',
            minimap: { enabled: minimap },
            scrollBeyondLastLine: false,
            smoothScrolling: true,
            bracketPairColorization: { enabled: true },
            suggestOnTriggerCharacters: true,
            quickSuggestions: { other: true, comments: false, strings: true },
          });
          editorRef.current = editor;

          const changeSub = editor.onDidChangeModelContent(() => {
            if (ignoreNextChangeRef.current) return;
            const curModel = editor.getModel();
            if (curModel) onChangeRef.current(curModel.getValue());
          });

          const cursorSub = editor.onDidChangeCursorPosition((ev) => {
            onCursorRef.current?.(ev.position.lineNumber, ev.position.column);
          });

          editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
            onSaveRef.current?.();
          });

          setLoading(false);
          disposeEditor = () => {
            changeSub.dispose();
            cursorSub.dispose();
            editor.dispose();
            editorRef.current = null;
          };
        } catch (err) {
          if (!cancelled) {
            setLoadErr(err instanceof Error ? err.message : String(err));
            setLoading(false);
          }
        }
      })();

      return () => {
        cancelled = true;
        disposeEditor?.();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Switch active TS model when scriptKey or external value changes
    useEffect(() => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      if (!editor || !monaco) return;

      void import('./monacoTsSetup').then((setupMod) => {
        setupMod.syncModScriptsToMonaco(allScripts, scriptKey);
        const uri = setupMod.getScriptModelUri(scriptKey);
        let model = monaco.editor.getModel(uri);
        if (!model) {
          model = monaco.editor.createModel(value, 'typescript', uri);
        }
        if (editor.getModel() !== model) {
          ignoreNextChangeRef.current = true;
          editor.setModel(model);
          ignoreNextChangeRef.current = false;
        }
        if (model.getValue() !== value) {
          ignoreNextChangeRef.current = true;
          const pos = editor.getPosition();
          model.setValue(value);
          if (pos) editor.setPosition(pos);
          ignoreNextChangeRef.current = false;
        }
      });
    }, [scriptKey, value, allScripts]);

    // Sync custom data table definitions into Monaco IntelliSense
    useEffect(() => {
      if (!monacoRef.current) return;
      void import('./monacoTsSetup').then((setupMod) => {
        setupMod.syncCustomTablesDtsToMonaco(customTables);
      });
    }, [customTables]);

    // Sync editor options
    useEffect(() => {
      editorRef.current?.updateOptions({
        readOnly,
        wordWrap: wordWrap ? 'on' : 'off',
        minimap: { enabled: minimap },
      });
    }, [readOnly, wordWrap, minimap]);

    // Sync custom JYX3 hook / runtime markers alongside Monaco native TypeScript diagnostics
    useEffect(() => {
      const editor = editorRef.current;
      const monaco = monacoRef.current;
      const model = editor?.getModel();
      if (!monaco || !model) return;
      const list = (diagnostics ?? []).filter((d) => d.scriptKey === scriptKey);
      const markers: MonacoNS.editor.IMarkerData[] = list.map((d) => ({
        startLineNumber: Math.max(1, d.line),
        startColumn: Math.max(1, d.column),
        endLineNumber: Math.max(1, d.endLine ?? d.line),
        endColumn: Math.max(2, d.endColumn ?? d.column + 12),
        message: `[${d.code}] ${d.message}`,
        severity:
          d.severity === 'error'
            ? monaco.MarkerSeverity.Error
            : d.severity === 'warning'
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        source: t('侠启Studio'),
      }));
      monaco.editor.setModelMarkers(model, 'jyx3-mod', markers);
    }, [diagnostics, scriptKey]);

    if (loadErr) {
      return (
        <div className="flex h-full flex-col bg-stone-950 p-4 text-xs text-rose-300">
          <div className="mb-2 font-semibold">{t('Monaco TypeScript 编辑器加载失败（已切换纯文本模式）：')}{loadErr}</div>
          <textarea
            value={value}
            readOnly={readOnly}
            onChange={(e) => onChange(e.target.value)}
            className="flex-1 resize-none rounded border border-stone-800 bg-stone-900 p-3 font-mono text-xs text-stone-200 focus:outline-none"
          />
        </div>
      );
    }

    return (
      <div className="relative h-full w-full overflow-hidden bg-[#141210]">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-[#141210] text-xs text-stone-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-amber-500/30 border-t-amber-400" />
            {t('正在启动 VS Code (Monaco) TypeScript 语言服务…')}
          </div>
        )}
        <div ref={containerRef} className="h-full w-full" />
      </div>
    );
  }
);

TsCodeEditor.displayName = 'TsCodeEditor';
