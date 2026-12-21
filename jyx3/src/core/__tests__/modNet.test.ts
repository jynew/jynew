import { describe, expect, it, vi } from 'vitest';
import { buildModNetUrl, isModNetUrlAllowed, performModNetRequest } from '../runtime/modNet';
import { TsModRuntime } from '../runtime/tsModRuntime';
import { createBlankMod } from '../../data/blankMod';
import { getSteamLobbyTransport } from '../../platform/steamNetworking';
import { ModNetworkSchema, ModPackageSchema } from '../schema/modSchema';

describe('sdk.net.request allowlist', () => {
  const allow = ['https://example.com/api/', 'http://LOCALHOST:8080'];

  it('matches declared prefixes only', () => {
    expect(isModNetUrlAllowed('https://example.com/api/', allow)).toBe(true);
    expect(isModNetUrlAllowed('https://example.com/api/list.php?x=1', allow)).toBe(true);
    expect(isModNetUrlAllowed('https://EXAMPLE.com/api/a', allow)).toBe(true);
    expect(isModNetUrlAllowed('https://example.com/apix', allow)).toBe(false);
    expect(isModNetUrlAllowed('https://example.com/', allow)).toBe(false);
    expect(isModNetUrlAllowed('http://example.com/api/', allow)).toBe(false);
    expect(isModNetUrlAllowed('https://example.com.evil.net/api/', allow)).toBe(false);
    expect(isModNetUrlAllowed('https://user:pw@example.com/api/', allow)).toBe(false);
    expect(isModNetUrlAllowed('http://localhost:8080/x', allow)).toBe(true);
    expect(isModNetUrlAllowed('http://localhost:8080', allow)).toBe(true);
    expect(isModNetUrlAllowed('http://localhost:8081/x', allow)).toBe(false);
    expect(isModNetUrlAllowed('file:///c:/x', ['file:///'])).toBe(false);
    expect(isModNetUrlAllowed('https://example.com/api/', undefined)).toBe(false);
  });

  it('appends query params', () => {
    expect(buildModNetUrl('https://a.com/x?mode=1', { page: 2, q: '小 虾', skip: undefined })).toBe(
      'https://a.com/x?mode=1&page=2&q=%E5%B0%8F+%E8%99%BE'
    );
  });

  it('refuses undeclared URLs without fetching', async () => {
    const fetchImpl = vi.fn();
    const res = await performModNetRequest({ url: 'https://other.com/' }, allow, fetchImpl as unknown as typeof fetch);
    expect(res).toMatchObject({ ok: false, status: 0, error: 'not-allowed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends GET / POST and returns text', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":1}', { status: 200 }));
    const res = await performModNetRequest(
      { url: 'https://example.com/api/up', method: 'POST', body: { a: 1 }, headers: { Cookie: 'x', Accept: 'text/plain' } },
      allow,
      fetchImpl as unknown as typeof fetch
    );
    expect(res).toMatchObject({ ok: true, status: 200, text: '{"ok":1}' });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({ accept: 'text/plain', 'content-type': 'application/json' });
  });

  it('reports network failures instead of throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const res = await performModNetRequest({ url: 'https://example.com/api/' }, allow, fetchImpl as unknown as typeof fetch);
    expect(res).toMatchObject({ ok: false, status: 0, error: 'network' });
  });

  it('exposes Steam only in the native Steam distribution, including when it is offline', () => {
    try {
      vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
      expect(getSteamLobbyTransport()).toBeUndefined();
      vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, __JYX3_STEAM_LOBBIES__: true });
      expect(getSteamLobbyTransport()?.available()).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });

  it('orders Steam requests across a runtime switch and continues after a failed command', async () => {
    const order: string[] = [];
    let unblock!: () => void;
    const held = new Promise<void>(resolve => { unblock = resolve; });
    const invoke = async (_cmd: string, { request }: { request: { path: string } }) => {
      order.push(request.path);
      if (request.path === 'rooms') await held;
      if (request.path === 'rooms/old/join') throw new Error('steam-room-closed');
      return request.path;
    };
    try {
      vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke }, __JYX3_STEAM_LOBBIES__: true });
      const old = getSteamLobbyTransport()!;
      const list = old.request('rooms', 'GET');
      const join = expect(old.request('rooms/old/join', 'POST')).rejects.toThrow('steam-room-closed');
      const release = getSteamLobbyTransport()!.request('release', 'POST');
      const next = getSteamLobbyTransport()!.request('rooms/new/join', 'POST');
      await vi.waitFor(() => expect(order).toEqual(['rooms']));
      unblock();
      await Promise.all([list, join, release, next]);
      expect(order).toEqual(['rooms', 'rooms/old/join', 'release', 'rooms/new/join']);
    } finally {
      unblock();
      vi.unstubAllGlobals();
    }
  });

  it('requires an explicit per-MOD lobby scope and an allowed endpoint before native requests', async () => {
    const mod = createBlankMod();
    mod.scripts = {};
    const request = vi.fn(async () => ({}));
    const adapter = { getMod: () => mod, steamLobbyTransport: { available: () => true, request } };
    const disabled = TsModRuntime.createSync(mod, adapter);
    expect(disabled.getSdk().net.steam).toBeUndefined();
    disabled.dispose();
    mod.network = { allow, steamLobby: 'v1' };
    const rt = TsModRuntime.createSync(mod, adapter);
    const sdk = rt.getSdk();
    const steam = sdk.net.steam!;
    const endpoint = 'https://example.com/api/auth';
    await expect(steam.request('identity', 'GET', { scope: 'unrelated/v1' })).rejects.toThrow(/scope/);
    for (const path of ['/authenticate', 'authenticate/', 'authenticate?test']) {
      await expect(steam.request(path, 'POST', { endpoint })).rejects.toThrow(/invalid-steam-request/);
    }
    await expect(steam.request('authenticate', 'POST', { endpoint: 'https://example.com/other' }))
      .rejects.toThrow(/endpoint-not-allowed/);
    expect(request).not.toHaveBeenCalled();
    await steam.request('authenticate', 'POST', { endpoint });
    expect(request).toHaveBeenCalledWith('authenticate', 'POST', { endpoint, scope: mod.meta.id + '/v1' });
    rt.dispose();
    expect(steam.available()).toBe(false);
    expect(await steam.request('identity', 'GET')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('cancels a sleeping MOD on unload and never resumes an abandoned callback', async () => {
    vi.useFakeTimers();
    const mod = createBlankMod();
    mod.scripts = {};
    const rt = TsModRuntime.createSync(mod);
    try {
      const api = rt.getSdk().game;
      const late = vi.fn();
      const timers = vi.getTimerCount();
      void api.delay(30000).then(late);
      expect(vi.getTimerCount()).toBe(timers + 1);
      rt.dispose();
      expect(vi.getTimerCount()).toBe(timers);
      await vi.advanceTimersByTimeAsync(60000);
      expect(late).not.toHaveBeenCalled();
      expect(api.isActive()).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it('validates the manifest network block', () => {
    expect(ModNetworkSchema.safeParse({ allow: ['https://example.com/api/'] }).success).toBe(true);
    expect(ModNetworkSchema.safeParse({ allow: ['ftp://example.com/'] }).success).toBe(false);
    expect(ModNetworkSchema.safeParse({ allow, steamLobby: 'another/v1' }).success).toBe(false);
    expect(ModPackageSchema.shape.network).toBeDefined();
  });
});
