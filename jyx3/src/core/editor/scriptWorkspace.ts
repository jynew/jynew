import { t } from '../i18n';
import type { ModPackage } from '../schema/modSchema';
/**
 * Pure TypeScript VS Code-style project explorer tree & multi-tab / split-pane
 * workspace state manager for TypeScript MOD scripts (`scripts/*.ts`).
 * Zero DOM / Monaco dependencies — 100% unit-testable in Vitest.
 */

export function sortScriptKeys(keys: string[]): string[] {
  const rank = (k: string): number => {
    const n = k.replace(/\\/g, '/');
    if (n === 'index') return 0;
    if (n.startsWith('rules/')) return 1;
    if (n.startsWith('ui/')) return 2;
    if (n.startsWith('apis/')) return 3;
    if (n.startsWith('shared/')) return 4;
    if (n.startsWith('events/')) return 5;
    return 6;
  };
  return [...keys].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    const na = Number(a.split('/').pop());
    const nb = Number(b.split('/').pop());
    if (Number.isFinite(na) && Number.isFinite(nb) && a.split('/').slice(0, -1).join('/') === b.split('/').slice(0, -1).join('/')) {
      return na - nb;
    }
    return a.localeCompare(b, 'zh-Hans-CN', { numeric: true });
  });
}

export type ScriptPaneId = 'primary' | 'secondary';

export interface ScriptFolderNode {
  type: 'folder';
  id: string;
  name: string;
  /** Logical folder path prefix (e.g. "quests/chapter1") or "" for root */
  path: string;
  count: number;
  children: ScriptTreeNode[];
}

export interface ScriptFileNode {
  type: 'file';
  id: string;
  name: string;
  scriptKey: string;
  /** Full logical path with .ts suffix */
  path: string;
}

export type ScriptTreeNode = ScriptFolderNode | ScriptFileNode;

export interface ScriptSceneRef {
  sceneId: string;
  sceneName: string;
  label: string;
}

export interface ScriptWorkspaceState {
  primaryTabs: string[];
  primaryActive: string | null;
  secondaryTabs: string[];
  secondaryActive: string | null;
  focusedPane: ScriptPaneId;
}

export function createInitialScriptWorkspace(initialKey?: string | null): ScriptWorkspaceState {
  const k = initialKey?.trim() || null;
  return {
    primaryTabs: k ? [k] : [],
    primaryActive: k,
    secondaryTabs: [],
    secondaryActive: null,
    focusedPane: 'primary',
  };
}

export function normalizeScriptFolderPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..')
    .join('/');
}

export function getScriptBasename(scriptKey: string): string {
  const norm = scriptKey.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  const base = idx >= 0 ? norm.slice(idx + 1) : norm;
  return base.endsWith('.ts') ? base : `${base}.ts`;
}

export function getScriptDirname(scriptKey: string): string {
  const norm = scriptKey.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(0, idx) : '';
}

interface MutableFolder {
  name: string;
  path: string;
  folders: Map<string, MutableFolder>;
  files: ScriptFileNode[];
}

function finalizeFolder(folder: MutableFolder): ScriptFolderNode {
  const childFolders = Array.from(folder.folders.values())
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }))
    .map(finalizeFolder);

  const sortedFileKeys = sortScriptKeys(folder.files.map((f) => f.scriptKey));
  const fileByKey = new Map(folder.files.map((f) => [f.scriptKey, f]));
  const childFiles = sortedFileKeys
    .map((k) => fileByKey.get(k))
    .filter((f): f is ScriptFileNode => Boolean(f));

  const children: ScriptTreeNode[] = [...childFolders, ...childFiles];
  const count =
    childFiles.length + childFolders.reduce((acc, sub) => acc + sub.count, 0);

  return {
    type: 'folder',
    id: `folder:${folder.path}`,
    name: folder.name,
    path: folder.path,
    count,
    children,
  };
}

/**
 * Builds a VS Code-style project directory tree from flat Lua script keys
 * (e.g. "0", "quests/main_01", "npc/elder") plus optional empty folders.
 */
export function buildScriptFolderTree(
  scriptKeys: string[],
  extraFolders: string[] = []
): ScriptTreeNode[] {
  const root: MutableFolder = {
    name: 'scripts',
    path: '',
    folders: new Map(),
    files: [],
  };

  const ensureFolder = (folderPath: string): MutableFolder => {
    const clean = normalizeScriptFolderPath(folderPath);
    if (!clean) return root;
    const segments = clean.split('/');
    let cur = root;
    let acc = '';
    for (const seg of segments) {
      acc = acc ? `${acc}/${seg}` : seg;
      let next = cur.folders.get(seg);
      if (!next) {
        next = { name: seg, path: acc, folders: new Map(), files: [] };
        cur.folders.set(seg, next);
      }
      cur = next;
    }
    return cur;
  };

  for (const folder of extraFolders) {
    ensureFolder(folder);
  }

  for (const key of scriptKeys) {
    const norm = key.replace(/\\/g, '/');
    const lastSlash = norm.lastIndexOf('/');
    const dirPath = lastSlash >= 0 ? norm.slice(0, lastSlash) : '';
    const fileName = lastSlash >= 0 ? norm.slice(lastSlash + 1) : norm;
    const parent = ensureFolder(dirPath);
    parent.files.push({
      type: 'file',
      id: `file:${key}`,
      name: `${fileName}.ts`,
      scriptKey: key,
      path: `scripts/${norm}.ts`,
    });
  }

  return finalizeFolder(root).children;
}

/**
 * Groups Lua scripts into virtual folders by their referencing 3D scenes,
 * plus a trailing folder for unreferenced/common scripts.
 */
export function buildScriptSceneTree(
  scriptKeys: string[],
  refsByKey: Record<string, ScriptSceneRef[]>,
  opts?: { entryScriptKey?: string | null; coreScriptKeys?: Set<string> }
): ScriptFolderNode[] {
  const coreKeys: string[] = [];
  const libKeys: string[] = [];
  const sceneGroups = new Map<string, { sceneName: string; keys: Set<string> }>();
  const unreferenced: string[] = [];

  for (const key of scriptKeys) {
    const norm = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const isCore =
      norm === (opts?.entryScriptKey ?? 'index') ||
      opts?.coreScriptKeys?.has(key) ||
      norm.startsWith('rules/') ||
      norm.startsWith('ui/') ||
      norm.startsWith('apis/');
    const isLib = !isCore && (norm.startsWith('shared/') || norm.startsWith('lib/'));
    if (isCore) {
      coreKeys.push(key);
      continue;
    }
    if (isLib) {
      libKeys.push(key);
      continue;
    }
    const refs = refsByKey[key];
    if (!refs || refs.length === 0) {
      unreferenced.push(key);
      continue;
    }
    const seenScenes = new Set<string>();
    for (const r of refs) {
      if (seenScenes.has(r.sceneId)) continue;
      seenScenes.add(r.sceneId);
      let group = sceneGroups.get(r.sceneId);
      if (!group) {
        group = { sceneName: r.sceneName, keys: new Set() };
        sceneGroups.set(r.sceneId, group);
      }
      group.keys.add(key);
    }
  }

  const folders: ScriptFolderNode[] = [];
  if (coreKeys.length > 0) {
    const sorted = sortScriptKeys(coreKeys);
    folders.push({
      type: 'folder',
      id: 'scene:__core__',
      name: t('⚡ MOD 入口 · 规则 / UI / API'),
      path: 'scene:__core__',
      count: sorted.length,
      children: sorted.map((k) => ({
        type: 'file',
        id: `scene:__core__:file:${k}`,
        name: getScriptBasename(k),
        scriptKey: k,
        path: `scripts/${k}.ts`,
      })),
    });
  }
  if (libKeys.length > 0) {
    const sorted = sortScriptKeys(libKeys);
    folders.push({
      type: 'folder',
      id: 'scene:__lib__',
      name: t('📦 共享模块 (shared)'),
      path: 'scene:__lib__',
      count: sorted.length,
      children: sorted.map((k) => ({
        type: 'file',
        id: `scene:__lib__:file:${k}`,
        name: getScriptBasename(k),
        scriptKey: k,
        path: `scripts/${k}.ts`,
      })),
    });
  }
  const sortedScenes = Array.from(sceneGroups.entries()).sort((a, b) =>
    a[1].sceneName.localeCompare(b[1].sceneName, 'zh-Hans-CN', { numeric: true })
  );

  for (const [sceneId, group] of sortedScenes) {
    const sorted = sortScriptKeys(Array.from(group.keys));
    folders.push({
      type: 'folder',
      id: `scene:${sceneId}`,
      name: group.sceneName,
      path: `scene:${sceneId}`,
      count: sorted.length,
      children: sorted.map((k) => ({
        type: 'file',
        id: `scene:${sceneId}:file:${k}`,
        name: getScriptBasename(k),
        scriptKey: k,
        path: `scripts/${k}.ts`,
      })),
    });
  }

  if (unreferenced.length > 0) {
    const sorted = sortScriptKeys(unreferenced);
    folders.push({
      type: 'folder',
      id: 'scene:__unreferenced__',
      name: t('公共 / 未绑定场景脚本'),
      path: 'scene:__unreferenced__',
      count: sorted.length,
      children: sorted.map((k) => ({
        type: 'file',
        id: `scene:__unreferenced__:file:${k}`,
        name: getScriptBasename(k),
        scriptKey: k,
        path: `scripts/${k}.ts`,
      })),
    });
  }

  return folders;
}

export function collectAllFolderIds(nodes: ScriptTreeNode[]): string[] {
  const ids: string[] = [];
  const walk = (list: ScriptTreeNode[]) => {
    for (const n of list) {
      if (n.type === 'folder') {
        ids.push(n.id);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

export function openScriptInWorkspace(
  state: ScriptWorkspaceState,
  scriptKey: string,
  targetPane?: ScriptPaneId
): ScriptWorkspaceState {
  if (!scriptKey) return state;
  const pane: ScriptPaneId =
    targetPane ?? (state.focusedPane === 'secondary' && state.secondaryTabs.length > 0 ? 'secondary' : 'primary');

  if (pane === 'secondary') {
    const nextTabs = state.secondaryTabs.includes(scriptKey)
      ? state.secondaryTabs
      : [...state.secondaryTabs, scriptKey];
    return {
      ...state,
      secondaryTabs: nextTabs,
      secondaryActive: scriptKey,
      focusedPane: 'secondary',
    };
  }

  const nextTabs = state.primaryTabs.includes(scriptKey)
    ? state.primaryTabs
    : [...state.primaryTabs, scriptKey];
  return {
    ...state,
    primaryTabs: nextTabs,
    primaryActive: scriptKey,
    focusedPane: 'primary',
  };
}

export function openScriptSplitRight(
  state: ScriptWorkspaceState,
  scriptKey: string
): ScriptWorkspaceState {
  if (!scriptKey) return state;
  const nextSecondaryTabs = state.secondaryTabs.includes(scriptKey)
    ? state.secondaryTabs
    : [...state.secondaryTabs, scriptKey];
  return {
    ...state,
    secondaryTabs: nextSecondaryTabs,
    secondaryActive: scriptKey,
    focusedPane: 'secondary',
  };
}

export function closeScriptTab(
  state: ScriptWorkspaceState,
  pane: ScriptPaneId,
  scriptKey: string
): ScriptWorkspaceState {
  if (pane === 'secondary') {
    const idx = state.secondaryTabs.indexOf(scriptKey);
    if (idx < 0) return state;
    const nextTabs = state.secondaryTabs.filter((k) => k !== scriptKey);
    if (nextTabs.length === 0) {
      return {
        ...state,
        secondaryTabs: [],
        secondaryActive: null,
        focusedPane: 'primary',
      };
    }
    const nextActive =
      state.secondaryActive === scriptKey
        ? (nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null)
        : state.secondaryActive;
    return {
      ...state,
      secondaryTabs: nextTabs,
      secondaryActive: nextActive,
    };
  }

  const idx = state.primaryTabs.indexOf(scriptKey);
  if (idx < 0) return state;
  const nextTabs = state.primaryTabs.filter((k) => k !== scriptKey);
  if (nextTabs.length === 0 && state.secondaryTabs.length > 0) {
    // Promote secondary pane to primary cleanly
    return {
      primaryTabs: [...state.secondaryTabs],
      primaryActive: state.secondaryActive ?? state.secondaryTabs[0] ?? null,
      secondaryTabs: [],
      secondaryActive: null,
      focusedPane: 'primary',
    };
  }
  const nextActive =
    state.primaryActive === scriptKey
      ? (nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null)
      : state.primaryActive;
  return {
    ...state,
    primaryTabs: nextTabs,
    primaryActive: nextActive,
  };
}

export function closeOtherScriptTabs(
  state: ScriptWorkspaceState,
  pane: ScriptPaneId,
  keepKey: string
): ScriptWorkspaceState {
  if (pane === 'secondary') {
    if (!state.secondaryTabs.includes(keepKey)) return state;
    return {
      ...state,
      secondaryTabs: [keepKey],
      secondaryActive: keepKey,
    };
  }
  if (!state.primaryTabs.includes(keepKey)) return state;
  return {
    ...state,
    primaryTabs: [keepKey],
    primaryActive: keepKey,
  };
}

export function closeAllScriptTabs(
  state: ScriptWorkspaceState,
  pane?: ScriptPaneId
): ScriptWorkspaceState {
  if (!pane) {
    return {
      primaryTabs: [],
      primaryActive: null,
      secondaryTabs: [],
      secondaryActive: null,
      focusedPane: 'primary',
    };
  }
  if (pane === 'secondary') {
    return {
      ...state,
      secondaryTabs: [],
      secondaryActive: null,
      focusedPane: 'primary',
    };
  }
  if (state.secondaryTabs.length > 0) {
    return {
      primaryTabs: [...state.secondaryTabs],
      primaryActive: state.secondaryActive ?? state.secondaryTabs[0] ?? null,
      secondaryTabs: [],
      secondaryActive: null,
      focusedPane: 'primary',
    };
  }
  return {
    ...state,
    primaryTabs: [],
    primaryActive: null,
    focusedPane: 'primary',
  };
}

export function renameScriptInWorkspace(
  state: ScriptWorkspaceState,
  oldKey: string,
  newKey: string
): ScriptWorkspaceState {
  const dedupe = (list: string[]) => Array.from(new Set(list));
  const mapTabs = (tabs: string[]) => dedupe(tabs.map((k) => (k === oldKey ? newKey : k)));
  return {
    primaryTabs: mapTabs(state.primaryTabs),
    primaryActive: state.primaryActive === oldKey ? newKey : state.primaryActive,
    secondaryTabs: mapTabs(state.secondaryTabs),
    secondaryActive: state.secondaryActive === oldKey ? newKey : state.secondaryActive,
    focusedPane: state.focusedPane,
  };
}

export function syncWorkspaceWithAvailableKeys(
  state: ScriptWorkspaceState,
  availableKeys: string[],
  fallbackKey?: string | null
): ScriptWorkspaceState {
  const valid = new Set(availableKeys);
  let primaryTabs = state.primaryTabs.filter((k) => valid.has(k));
  let secondaryTabs = state.secondaryTabs.filter((k) => valid.has(k));
  let primaryActive: string | null =
    state.primaryActive && valid.has(state.primaryActive)
      ? state.primaryActive
      : (primaryTabs[0] ?? null);
  let secondaryActive: string | null =
    state.secondaryActive && valid.has(state.secondaryActive)
      ? state.secondaryActive
      : (secondaryTabs[0] ?? null);
  let focusedPane = state.focusedPane;

  if (primaryTabs.length === 0 && secondaryTabs.length > 0) {
    primaryTabs = secondaryTabs;
    primaryActive = secondaryActive ?? primaryTabs[0] ?? null;
    secondaryTabs = [];
    secondaryActive = null;
    focusedPane = 'primary';
  } else if (secondaryTabs.length === 0 && focusedPane === 'secondary') {
    focusedPane = 'primary';
  }

  if (primaryTabs.length === 0 && fallbackKey && valid.has(fallbackKey)) {
    primaryTabs = [fallbackKey];
    primaryActive = fallbackKey;
  }

  return {
    primaryTabs,
    primaryActive,
    secondaryTabs,
    secondaryActive,
    focusedPane,
  };
}

export function getActiveScriptKey(state: ScriptWorkspaceState): string | null {
  if (state.focusedPane === 'secondary' && state.secondaryActive) {
    return state.secondaryActive;
  }
  return state.primaryActive ?? state.secondaryActive ?? null;
}

export function listAllOpenScriptKeys(state: ScriptWorkspaceState): string[] {
  return Array.from(new Set([...state.primaryTabs, ...state.secondaryTabs]));
}

/**
 * Normalizes and validates a logical TypeScript script key (e.g. `rules/combat`, `events/intro`).
 * Strips optional leading `scripts/` prefix and trailing `.ts` extension.
 */
export function validateScriptKey(
  rawInput: string,
  existingKeys: ReadonlySet<string> | ReadonlyArray<string>,
  ignoreKey?: string
): { ok: true; key: string } | { ok: false; error: string } {
  const existing = existingKeys instanceof Set ? existingKeys : new Set(existingKeys);
  const cleaned = rawInput
    .trim()
    .replace(/\\/g, '/')
    .replace(/^scripts\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.ts$/i, '');

  if (!cleaned) {
    return { ok: false, error: t('脚本名称不能为空') };
  }
  if (/[<>:"|?*\u0000-\u001f]/.test(cleaned)) {
    return { ok: false, error: t('脚本路径包含非法字符（不可包含 < > : " | ? *）') };
  }
  const segments = cleaned.split('/');
  for (const seg of segments) {
    const s = seg.trim();
    if (!s || s === '.' || s === '..') {
      return { ok: false, error: t('脚本路径包含无效目录段（不允许空段、. 或 ..）') };
    }
  }
  const normalized = segments.map((s) => s.trim()).join('/');
  if (normalized !== ignoreKey && existing.has(normalized)) {
    return { ok: false, error: t('脚本「{key}.ts」已存在', { key: normalized }) };
  }
  return { ok: true, key: normalized };
}

/** Lists all existing logical folder paths (sorted, excluding empty root) from script keys + extra folders. */
export function listScriptFolders(
  scriptKeys: ReadonlyArray<string>,
  extraFolders: ReadonlyArray<string> = []
): string[] {
  const folders = new Set<string>();
  const addAncestors = (folderPath: string) => {
    const norm = normalizeScriptFolderPath(folderPath);
    if (!norm) return;
    const parts = norm.split('/');
    let acc = '';
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      folders.add(acc);
    }
  };
  for (const k of scriptKeys) {
    addAncestors(getScriptDirname(k));
  }
  for (const f of extraFolders) {
    addAncestors(f);
  }
  return Array.from(folders).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));
}

function rewriteTriggerScriptRef(rawRef: string | undefined, oldKey: string, newKey: string): string | undefined {
  if (!rawRef) return rawRef;
  const trimmed = rawRef.trim();
  if (!trimmed) return rawRef;
  const prefixMatch = /^(ts:|script:)/i.exec(trimmed);
  const prefix = prefixMatch ? prefixMatch[1] : '';
  const rest = prefix ? trimmed.slice(prefix.length) : trimmed;
  const hashIdx = rest.indexOf('#');
  const keyPart = (hashIdx >= 0 ? rest.slice(0, hashIdx) : rest)
    .replace(/\\/g, '/')
    .replace(/^scripts\//i, '')
    .replace(/\.ts$/i, '');
  const hashSuffix = hashIdx >= 0 ? rest.slice(hashIdx) : '';
  if (keyPart === oldKey) {
    return `${prefix}${newKey}${hashSuffix}`;
  }
  return rawRef;
}

/**
 * Renames or moves a single TypeScript script inside a mutable `ModPackage` draft and
 * updates `entryScript` plus scene/entity trigger references pointing to the old key.
 */
export function renameScriptInMod(
  draft: ModPackage,
  oldKey: string,
  newKey: string
): { ok: true; updatedRefs: number } | { ok: false; error: string } {
  const scripts = draft.scripts ?? {};
  if (scripts[oldKey] === undefined) {
    return { ok: false, error: t('未找到源脚本「{key}」', { key: oldKey }) };
  }
  if (oldKey === newKey) {
    return { ok: true, updatedRefs: 0 };
  }
  if (scripts[newKey] !== undefined) {
    return { ok: false, error: t('目标脚本「{key}.ts」已存在', { key: newKey }) };
  }
  const nextScripts: Record<string, string> = {};
  for (const [k, v] of Object.entries(scripts)) {
    nextScripts[k === oldKey ? newKey : k] = v;
  }
  draft.scripts = nextScripts;

  let updatedRefs = 0;
  if (draft.entryScript === oldKey) {
    draft.entryScript = newKey;
    updatedRefs++;
  }
  const patchRef = <T extends object, K extends keyof T>(obj: T, field: K) => {
    const prev = obj[field];
    if (typeof prev !== 'string') return;
    const next = rewriteTriggerScriptRef(prev, oldKey, newKey);
    if (next !== prev) {
      (obj as Record<string, unknown>)[field as string] = next;
      updatedRefs++;
    }
  };
  for (const sc of draft.scenes) {
    for (const npc of sc.npcs) {
      patchRef(npc, 'eventId');
      patchRef(npc, 'useItemEventId');
      patchRef(npc, 'enterEventId');
    }
    for (const ch of sc.chests) patchRef(ch, 'eventId');
    for (const tr of sc.triggers) patchRef(tr, 'eventId');
  }
  for (const ch of draft.characters) {
    patchRef(ch, 'leaveEventId');
  }
  return { ok: true, updatedRefs };
}

/**
 * Renames or moves all scripts under `oldFolder` to `newFolder` (empty string = root).
 */
export function renameScriptFolderInMod(
  draft: ModPackage,
  oldFolder: string,
  newFolder: string
): { ok: true; renamedMap: Array<{ from: string; to: string }>; updatedRefs: number } | { ok: false; error: string } {
  const srcFolder = normalizeScriptFolderPath(oldFolder);
  const dstFolder = normalizeScriptFolderPath(newFolder);
  if (!srcFolder) {
    return { ok: false, error: t('无法重命名根目录') };
  }
  if (srcFolder === dstFolder) {
    return { ok: true, renamedMap: [], updatedRefs: 0 };
  }
  if (dstFolder.startsWith(`${srcFolder}/`)) {
    return { ok: false, error: t('不能将文件夹移动到自身子目录中') };
  }
  const scripts = draft.scripts ?? {};
  const prefix = `${srcFolder}/`;
  const targets = Object.keys(scripts).filter((k) => k.startsWith(prefix));
  const pairs: Array<{ from: string; to: string }> = [];
  const movingSet = new Set(targets);
  for (const from of targets) {
    const rel = from.slice(prefix.length);
    const to = dstFolder ? `${dstFolder}/${rel}` : rel;
    if (!movingSet.has(to) && scripts[to] !== undefined) {
      return { ok: false, error: t('目标位置已存在同名脚本「{key}.ts」', { key: to }) };
    }
    pairs.push({ from, to });
  }
  let updatedRefs = 0;
  for (const pair of pairs) {
    const res = renameScriptInMod(draft, pair.from, pair.to);
    if (!res.ok) return res;
    updatedRefs += res.updatedRefs;
  }
  return { ok: true, renamedMap: pairs, updatedRefs };
}

/**
 * Deletes all scripts inside `folderPath` from `draft.scripts`.
 */
export function deleteScriptFolderInMod(
  draft: ModPackage,
  folderPath: string
): { deletedKeys: string[] } {
  const norm = normalizeScriptFolderPath(folderPath);
  if (!norm || !draft.scripts) return { deletedKeys: [] };
  const prefix = `${norm}/`;
  const deletedKeys: string[] = [];
  const nextScripts: Record<string, string> = {};
  for (const [k, v] of Object.entries(draft.scripts)) {
    if (k.startsWith(prefix)) {
      deletedKeys.push(k);
      if (draft.entryScript === k) draft.entryScript = undefined;
    } else {
      nextScripts[k] = v;
    }
  }
  draft.scripts = nextScripts;
  return { deletedKeys };
}
