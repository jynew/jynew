import { describe, expect, it } from 'vitest';
import {
  buildRouteBrowserUrl,
  formatAppRouteHash,
  isMajorRouteTransition,
  parseAppRoute,
  type AppRoute,
} from '../navigation/appRoute';

describe('App URL Routing (parseAppRoute / formatAppRouteHash / buildRouteBrowserUrl)', () => {
  it('roundtrips all 5 app modes losslessly', () => {
    const routes: AppRoute[] = [
      { mode: 'store' },
      { mode: 'assets' },
      { mode: 'workshop' },
      { mode: 'title', modId: 'jyx2-sample-ducheng' },
      {
        mode: 'title',
        modId: 'my-local-mod',
        sourceId: 'local-dir-1',
        projectPath: 'D:\\jynew\\jyx3\\local-mods\\my-local-mod',
      },
      {
        mode: 'playing',
        modId: 'jyx2-remake',
        sceneId: '11_guangmingding',
      },
      {
        mode: 'playing',
        modId: 'jyx2-sample-ducheng-local',
        sceneId: '0',
        projectPath: 'D:\\jynew\\jyx3\\local-mods\\jyx2-sample-ducheng-local',
        fromEditor: true,
      },
      {
        mode: 'editor',
        modId: 'jyx2-sample-ducheng-local',
        tab: 'scene',
        sceneId: '0',
        projectPath: 'D:\\jynew\\jyx3\\local-mods\\jyx2-sample-ducheng-local',
      },
      {
        mode: 'editor',
        modId: 'jyx2-sample-ducheng-local',
        tab: 'events',
        scriptKey: 'npc_elder',
        projectPath: 'D:\\jynew\\jyx3\\local-mods\\jyx2-sample-ducheng-local',
      },
      {
        mode: 'editor',
        modId: 'fs-mod',
        tab: 'skills',
        fsHandleKey: 'handle-abc',
        fsRelativePath: 'sub/dir',
      },
      {
        mode: 'editor',
        modId: 'idb-mod',
        tab: 'characters',
        backend: 'browser-idb',
      },
    ];

    for (const route of routes) {
      const hash = formatAppRouteHash(route);
      const parsed = parseAppRoute(hash);
      expect(parsed).toEqual(route);
    }
  });

  it('preserves runtime query params like ?mute=1 while replacing legacy ?mod= links', () => {
    // Legacy deep link
    expect(parseAppRoute('', '?mute=1&mod=sample')).toEqual({
      mode: 'title',
      modId: 'sample',
    });

    // Hash takes precedence over legacy ?mod=
    expect(parseAppRoute('#/editor/my-mod?tab=events&script=0', '?mute=1&mod=sample')).toEqual({
      mode: 'editor',
      modId: 'my-mod',
      tab: 'events',
      scriptKey: '0',
    });

    // Building browser URL keeps ?mute=1 and strips ?mod=
    const url = buildRouteBrowserUrl('/', '?mute=1&mod=sample', {
      mode: 'editor',
      modId: 'my-mod',
      tab: 'events',
      scriptKey: '0',
    });
    expect(url).toBe('/?mute=1#/editor/my-mod?tab=events&script=0');

    // Store route produces clean URL with no trailing hash
    expect(buildRouteBrowserUrl('/', '?mute=1', { mode: 'store' })).toBe('/?mute=1');
    expect(buildRouteBrowserUrl('/', '', { mode: 'store' })).toBe('/');
  });

  it('classifies major transitions vs intra-page updates accurately', () => {
    const store: AppRoute = { mode: 'store' };
    const titleA: AppRoute = { mode: 'title', modId: 'mod-a' };
    const titleB: AppRoute = { mode: 'title', modId: 'mod-b' };
    const playA1: AppRoute = { mode: 'playing', modId: 'mod-a', sceneId: '0' };
    const playA2: AppRoute = { mode: 'playing', modId: 'mod-a', sceneId: '1' };
    const edScene: AppRoute = { mode: 'editor', modId: 'mod-a', tab: 'scene', sceneId: '0' };
    const edScript: AppRoute = { mode: 'editor', modId: 'mod-a', tab: 'events', scriptKey: '10' };

    expect(isMajorRouteTransition(null, store)).toBe(false);
    expect(isMajorRouteTransition(store, titleA)).toBe(true);
    expect(isMajorRouteTransition(titleA, titleB)).toBe(true);
    expect(isMajorRouteTransition(titleA, playA1)).toBe(true);
    expect(isMajorRouteTransition(playA1, playA2)).toBe(false);
    expect(isMajorRouteTransition(store, edScene)).toBe(true);
    expect(isMajorRouteTransition(edScene, edScript)).toBe(false);
    expect(isMajorRouteTransition(edScript, playA1)).toBe(true);
  });

  it('falls back gracefully on malformed hashes or invalid tab names', () => {
    expect(parseAppRoute('#/unknown/foo')).toEqual({ mode: 'store' });
    expect(parseAppRoute('#/')).toEqual({ mode: 'store' });
    expect(parseAppRoute('#/editor/my-mod?tab=bogus')).toEqual({
      mode: 'editor',
      modId: 'my-mod',
    });
  });
});
