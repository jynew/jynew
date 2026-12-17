import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { JYX3_SDK_DTS } from '../../sdk/generatedSdkDts';
import { generateCustomTablesDtsAugmentation } from '../../core/editor/customTables';
import type { CustomTableDef } from '../../core/schema/modSchema';

export type MonacoModule = typeof monaco;

let initialized = false;
let sdkLibDisposable: monaco.IDisposable | null = null;
let customTablesLibDisposable: monaco.IDisposable | null = null;
let lastCustomTablesDts = '';
const syncedScriptUris = new Map<string, string>();

/**
 * Lazily initializes Monaco Editor's native TypeScript language service (`ts.worker`),
 * registers the JYX3 Wuxia Dark theme, and injects `declare module 'jyx3'` (`JYX3_SDK_DTS`).
 */
export function ensureMonacoTypeScriptConfigured(): MonacoModule {
  if (initialized) return monaco;
  initialized = true;

  if (typeof self !== 'undefined') {
    const g = self as unknown as {
      MonacoEnvironment?: { getWorker: (moduleId: string, label: string) => Worker };
    };
    g.MonacoEnvironment = {
      getWorker(_moduleId: string, label: string) {
        if (label === 'typescript' || label === 'javascript') {
          return new tsWorker();
        }
        return new editorWorker();
      },
    };
  }

  monaco.editor.defineTheme('jyx3-wuxia-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6A9955', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'C586C0', fontStyle: 'bold' },
      { token: 'type', foreground: '4EC9B0' },
      { token: 'string', foreground: 'CE9178' },
      { token: 'number', foreground: 'B5CEA8' },
      { token: 'identifier', foreground: 'D4D4D4' },
    ],
    colors: {
      'editor.background': '#141210',
      'editor.foreground': '#E7E5E4',
      'editor.lineHighlightBackground': '#26211C88',
      'editor.selectionBackground': '#B4530966',
      'editorCursor.foreground': '#F59E0B',
      'editorLineNumber.foreground': '#78716C',
      'editorLineNumber.activeForeground': '#FBBF24',
      'editorWidget.background': '#1C1917',
      'editorWidget.border': '#44403C',
      'editorSuggestWidget.background': '#1C1917',
      'editorSuggestWidget.border': '#57534E',
      'editorSuggestWidget.selectedBackground': '#78350F88',
      'minimap.background': '#110F0E',
    },
  });

  const tsDefaults = monaco.typescript.typescriptDefaults;
  tsDefaults.setEagerModelSync(true);
  tsDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });
  tsDefaults.setCompilerOptions({
    target: monaco.typescript.ScriptTarget.ESNext,
    module: monaco.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    allowNonTsExtensions: true,
    strict: true,
    noEmit: true,
    esModuleInterop: true,
    skipLibCheck: true,
    lib: ['es2022'],
    baseUrl: 'file:///',
    paths: {
      jyx3: ['file:///node_modules/jyx3/index.d.ts'],
      '@jyx3/sdk': ['file:///node_modules/jyx3/index.d.ts'],
    },
  });

  sdkLibDisposable?.dispose();
  sdkLibDisposable = tsDefaults.addExtraLib(
    JYX3_SDK_DTS,
    'file:///node_modules/jyx3/index.d.ts'
  );

  return monaco;
}

export function getScriptModelUri(scriptKey: string): monaco.Uri {
  const clean = scriptKey.replace(/\\/g, '/').replace(/^\/+/, '');
  return monaco.Uri.parse(`file:///scripts/${clean}.ts`);
}

/**
 * Syncs all scripts of the active MOD into Monaco's TypeScript virtual file system
 * so cross-file `import ... from '../shared/rogueData'` gets full IntelliSense & Go-to-Definition.
 */
export function syncModScriptsToMonaco(
  scripts: Record<string, string>,
  activeScriptKey?: string
): void {
  ensureMonacoTypeScriptConfigured();
  const tsDefaults = monaco.typescript.typescriptDefaults;
  const currentKeys = new Set<string>();

  for (const [key, code] of Object.entries(scripts)) {
    const uriStr = getScriptModelUri(key).toString();
    currentKeys.add(uriStr);
    // Avoid overwriting an actively open Monaco text model that the user is typing in
    const existingModel = monaco.editor.getModel(monaco.Uri.parse(uriStr));
    if (existingModel && key === activeScriptKey) {
      syncedScriptUris.set(uriStr, existingModel.getValue());
      continue;
    }
    if (syncedScriptUris.get(uriStr) !== code) {
      syncedScriptUris.set(uriStr, code);
      if (existingModel) {
        if (existingModel.getValue() !== code) {
          existingModel.setValue(code);
        }
      } else {
        // Register as extraLib for non-open files so cross-file imports resolve immediately without creating 1000+ editor models
        tsDefaults.addExtraLib(code, uriStr);
      }
    }
  }

  for (const oldUri of Array.from(syncedScriptUris.keys())) {
    if (!currentKeys.has(oldUri)) {
      syncedScriptUris.delete(oldUri);
    }
  }
}

/**
 * Syncs per-MOD custom data table TypeScript definitions into Monaco so
 * `sdk.data.table(...)` gets live IntelliSense whenever table schemas change.
 */
export function syncCustomTablesDtsToMonaco(tables: readonly CustomTableDef[] | undefined): void {
  ensureMonacoTypeScriptConfigured();
  const dts = generateCustomTablesDtsAugmentation(tables);
  if (dts === lastCustomTablesDts) return;
  lastCustomTablesDts = dts;
  customTablesLibDisposable?.dispose();
  customTablesLibDisposable = null;
  if (dts) {
    customTablesLibDisposable = monaco.typescript.typescriptDefaults.addExtraLib(
      dts,
      'file:///node_modules/jyx3/custom-tables.d.ts'
    );
  }
}
