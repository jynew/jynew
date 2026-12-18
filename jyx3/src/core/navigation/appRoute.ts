/**
 * Pure URL hash/query route parser & serializer for JYX3.
 * Zero DOM/window dependencies — safe for `src/core/` and Vitest unit tests.
 *
 * Canonical URL shapes (preserving query params like `?mute=1` in location.search):
 * - MOD 广场:     `/` (empty hash)
 * - 资产中心:     `#/assets`
 * - 创意工坊:     `#/workshop` (PC only; browsing the public Steam Workshop)
 * - MOD 主菜单:   `#/title/<modId>[?src=...&path=...]`
 * - 游戏游玩:     `#/play/<modId>[?scene=<sceneId>&src=...&path=...&test=1]`
 * - MOD 编辑器:   `#/editor/<modId>[?tab=<tab>&scene=<sceneId>&script=<key>&src=...&path=...]`
 */

export const VALID_EDITOR_TABS = [
  'scene',
  'battlefield',
  'assets',
  'events',
  'data',
  'characters',
  'skills',
  'items',
  'battles',
  'shops',
  'meta',
] as const;

export type RouteEditorTab = (typeof VALID_EDITOR_TABS)[number];

const EDITOR_TAB_SET = new Set<string>(VALID_EDITOR_TABS);

export type RouteProjectBackend = 'disk-path' | 'fs-handle' | 'browser-idb';

export type AppRoute =
  | { mode: 'store' }
  | { mode: 'assets' }
  | { mode: 'workshop' }
  | {
      mode: 'title';
      modId: string;
      sourceId?: string;
      projectPath?: string;
    }
  | {
      mode: 'playing';
      modId: string;
      sceneId?: string;
      sourceId?: string;
      projectPath?: string;
      fromEditor?: boolean;
    }
  | {
      mode: 'editor';
      modId: string;
      tab?: RouteEditorTab;
      sceneId?: string;
      battleId?: string;
      scriptKey?: string;
      sourceId?: string;
      projectPath?: string;
      fsHandleKey?: string;
      fsRelativePath?: string;
      backend?: RouteProjectBackend;
    };

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function cleanParam(val: string | null): string | undefined {
  const trimmed = val?.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeBackend(raw: string | null): RouteProjectBackend | undefined {
  if (raw === 'disk-path' || raw === 'fs-handle' || raw === 'browser-idb') {
    return raw;
  }
  return undefined;
}

function normalizeEditorTab(raw: string | null): RouteEditorTab | undefined {
  if (raw && EDITOR_TAB_SET.has(raw)) {
    return raw as RouteEditorTab;
  }
  return undefined;
}

/**
 * Parses a URL hash (e.g. `#/editor/my-mod?tab=events&script=0`) and optional query string
 * (`?mod=sample` legacy deep-link) into a typed `AppRoute`.
 */
export function parseAppRoute(rawHash: string, rawSearch = ''): AppRoute {
  const stripped = (rawHash || '').replace(/^#/, '').trim();
  if (stripped && stripped !== '/') {
    const qIdx = stripped.indexOf('?');
    const pathPart = (qIdx >= 0 ? stripped.slice(0, qIdx) : stripped).replace(/^\/+/, '');
    const queryPart = qIdx >= 0 ? stripped.slice(qIdx + 1) : '';
    const params = new URLSearchParams(queryPart);
    const segments = pathPart.split('/').filter(Boolean);
    const head = (segments[0] ?? '').toLowerCase();
    const rawId = segments.length > 1 ? safeDecode(segments.slice(1).join('/')) : '';

    if (head === 'assets') {
      return { mode: 'assets' };
    }

    if (head === 'workshop') {
      return { mode: 'workshop' };
    }

    if (head === 'title' && rawId) {
      return {
        mode: 'title',
        modId: rawId,
        sourceId: cleanParam(params.get('src')),
        projectPath: cleanParam(params.get('path')),
      };
    }

    if ((head === 'play' || head === 'playing' || head === 'game') && rawId) {
      const testFlag = params.get('test');
      return {
        mode: 'playing',
        modId: rawId,
        sceneId: cleanParam(params.get('scene')),
        sourceId: cleanParam(params.get('src')),
        projectPath: cleanParam(params.get('path')),
        fromEditor: testFlag === '1' || testFlag === 'true' ? true : undefined,
      };
    }

    if (head === 'editor') {
      const modId = rawId || cleanParam(params.get('mod')) || 'custom-blank-mod';
      return {
        mode: 'editor',
        modId,
        tab: normalizeEditorTab(params.get('tab')),
        sceneId: cleanParam(params.get('scene')),
        battleId: cleanParam(params.get('battle')),
        scriptKey: cleanParam(params.get('script')),
        sourceId: cleanParam(params.get('src')),
        projectPath: cleanParam(params.get('path')),
        fsHandleKey: cleanParam(params.get('fs')),
        fsRelativePath: cleanParam(params.get('rel')),
        backend: normalizeBackend(params.get('backend')),
      };
    }

    if (head === 'store' || head === 'home') {
      return { mode: 'store' };
    }
  }

  // Legacy query deep link: `?mod=sample` / `?mod=jyx2` / `?mod=<id>`
  if (rawSearch) {
    const searchParams = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
    const legacyMod = cleanParam(searchParams.get('mod'));
    if (legacyMod) {
      return { mode: 'title', modId: legacyMod };
    }
  }

  return { mode: 'store' };
}

/**
 * Formats a typed `AppRoute` into its canonical URL hash string.
 * Returns empty string `""` for the default MOD Hub (`store`) route.
 */
export function formatAppRouteHash(route: AppRoute): string {
  if (route.mode === 'store') {
    return '';
  }
  if (route.mode === 'assets') {
    return '#/assets';
  }
  if (route.mode === 'workshop') {
    return '#/workshop';
  }
  if (route.mode === 'title') {
    const params = new URLSearchParams();
    if (route.sourceId && route.sourceId !== 'jyx3-builtin' && route.sourceId !== 'jyx3-local-custom') {
      params.set('src', route.sourceId);
    }
    if (route.projectPath) {
      params.set('path', route.projectPath);
    }
    const qs = params.toString();
    return `#/title/${encodeURIComponent(route.modId)}${qs ? `?${qs}` : ''}`;
  }
  if (route.mode === 'playing') {
    const params = new URLSearchParams();
    if (route.sceneId) {
      params.set('scene', route.sceneId);
    }
    if (route.sourceId && route.sourceId !== 'jyx3-builtin' && route.sourceId !== 'jyx3-local-custom') {
      params.set('src', route.sourceId);
    }
    if (route.projectPath) {
      params.set('path', route.projectPath);
    }
    if (route.fromEditor) {
      params.set('test', '1');
    }
    const qs = params.toString();
    return `#/play/${encodeURIComponent(route.modId)}${qs ? `?${qs}` : ''}`;
  }
  // mode === 'editor'
  const params = new URLSearchParams();
  if (route.tab) {
    params.set('tab', route.tab);
  }
  if (route.sceneId && (!route.tab || route.tab === 'scene' || (route.tab === 'battlefield' && !route.battleId))) {
    params.set('scene', route.sceneId);
  }
  if (route.battleId && (route.tab === 'battlefield' || route.tab === 'battles')) {
    params.set('battle', route.battleId);
  }
  if (route.scriptKey && route.tab === 'events') {
    params.set('script', route.scriptKey);
  }
  if (route.sourceId && route.sourceId !== 'jyx3-builtin' && route.sourceId !== 'jyx3-local-custom') {
    params.set('src', route.sourceId);
  }
  if (route.projectPath) {
    params.set('path', route.projectPath);
  } else if (route.fsHandleKey) {
    params.set('fs', route.fsHandleKey);
    if (route.fsRelativePath) {
      params.set('rel', route.fsRelativePath);
    }
  } else if (route.backend === 'browser-idb') {
    params.set('backend', 'browser-idb');
  }
  const qs = params.toString();
  return `#/editor/${encodeURIComponent(route.modId)}${qs ? `?${qs}` : ''}`;
}

/**
 * Builds the full relative URL (`pathname + preserved search + hash`) while preserving
 * runtime flags like `?mute=1` and stripping legacy `?mod=...` once represented in hash.
 */
export function buildRouteBrowserUrl(
  pathname: string,
  search: string,
  route: AppRoute
): string {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  searchParams.delete('mod');
  const nextSearch = searchParams.toString();
  const base = `${pathname || '/'}${nextSearch ? `?${nextSearch}` : ''}`;
  const hash = formatAppRouteHash(route);
  return hash ? `${base}${hash}` : base;
}

/**
 * Returns `true` for major navigation transitions that should push a browser history entry
 * (`store` <-> `title` <-> `playing` <-> `editor` <-> `assets`, or switching MODs),
 * and `false` for intra-page updates (editor tab/scene/script changes, walking across scenes)
 * that should use `replaceState`.
 */
export function isMajorRouteTransition(prev: AppRoute | null, next: AppRoute): boolean {
  if (!prev) return false;
  if (prev.mode !== next.mode) return true;
  if ('modId' in prev && 'modId' in next && prev.modId !== next.modId) {
    return true;
  }
  return false;
}
