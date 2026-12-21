// @mod-owned
// Transport and seat lifecycle only. No combat, rewards, rendering or sample-specific constants.
import type { Jyx3Sdk, ModNetResponse } from 'jyx3';
import { createConnectionQuality, type ServerTiming } from './connectionQuality';

// Wall-clock corrections must not skip a replay or freeze a countdown.
export const elapsedClock = () => typeof performance !== 'undefined' ? performance.now() : Date.now();

export type RoomSource = 'steam' | 'web';
export interface RoomPlayer {
  id: string;
  displayName: string;
  host: boolean;
  ready: boolean;
  connected: boolean;
}
export interface RoomSummary {
  id: string;
  name: string;
  mode: string;
  players: number;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  hostName: string;
  source: RoomSource;
}
export interface SessionSnapshot<B> {
  phase: 'room' | 'prep' | 'result' | 'finished';
  playerId: string;
  players: RoomPlayer[];
  room: RoomSummary;
  source: RoomSource;
  revision: number;
  serverTime: number;
  deadline: number;
  startAfter: number | null;
  canStart: boolean;
  battle: B | null;
}
interface Resume {
  roomId: string;
  playerId: string;
  sessionToken?: string;
}
interface NativeLobby {
  room: RoomSummary;
  playerId: string;
  ownerId: string;
  players: RoomPlayer[];
}
interface Options {
  sdk: Jyx3Sdk;
  namespace: string;
  mode: string;
  protocol: string;
  baseUrl: string;
  displayName: (steamId?: string) => string;
  maxPlayers?: number;
}
export type MultiplayerSession<B> = ReturnType<typeof createMultiplayerSession<B>>;

export function createMultiplayerSession<B>(options: Options) {
  type Snapshot = SessionSnapshot<B>;
  const { sdk, namespace, mode, protocol } = options;
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const native = sdk.net.steam;
  // Select exactly once per session. SDK or HTTP errors never create a substitute room.
  const source: RoomSource = native ? 'steam' : 'web';
  const quality = createConnectionQuality(elapsedClock);
  const listeners = new Set<(value: Snapshot | null) => void>();
  let user: string | undefined;
  let seat: Resume | undefined;
  let current: Snapshot | null = null;
  let epoch = 0;
  // Each in-flight native admission owns its own cleanup. Transfer it only when
  // the SDK is actually about to enter the same lobby on the same account.
  type Admission = { account?: string; target?: string; id?: string };
  let pendingNative: Admission | undefined;
  let receivedAt = 0;
  let nativeLocked = '';
  let nativeLobbyId: string | undefined;
  let lastIdentityCheck = 0;
  const releases = new Map<string, Promise<void>>();
  const leaveVersions = new Map<string, number>();
  const releaseKey = (account: string) => namespace + '.pendingLeave.steam.' + account;
  const key = (account = user) => namespace + '.resume.' + source + '.' + (account || 'guest');
  const saved = () => sdk.storage.get<Resume>(key());
  const emit = (s: Snapshot | null) => {
    current = s;
    receivedAt = elapsedClock();
    for (const listener of listeners) listener(s);
    return s;
  };
  function assertActive(version: number) {
    if (version !== epoch || !sdk.game.isActive()) throw new Error('stale-request');
  }
  async function http<T>(path: string, body?: Record<string, unknown>): Promise<T> {
    // Large replays include download time. Native lobby calls and ticket exchange
    // also have different semantics from a normal request to the match server.
    const sample = path.endsWith('/battle/replay') ? undefined : quality.begin();
    let res: ModNetResponse;
    try {
      res = await sdk.net.request({
        url: baseUrl + '/' + path,
        method: body ? 'POST' : 'GET', timeoutMs: 6000, ...(body ? { body } : {}),
      });
    } catch (error) {
      sample?.('offline');
      throw error;
    }
    let response: { ok?: boolean; data?: T; error?: string; timing?: ServerTiming } = {};
    try { response = JSON.parse(res.text); } catch { /* e.g. proxy maintenance */ }
    const unavailable = res.status >= 500 && response?.error !== 'server-full';
    if (res.status === 0 || res.error === 'network' || res.error === 'timeout') sample?.('offline');
    else if (unavailable) sample?.('unavailable');
    else if (res.ok && response?.ok) sample?.(undefined, response.timing);
    else sample?.('ignore');
    if (unavailable && (!response?.error || response.error === 'internal-error')) throw new Error('service-unavailable');
    if (!res.ok || !response?.ok || response.data == null) {
      throw new Error(res.status === 429 ? 'rate-limited' : response?.error || res.error || 'network');
    }
    return response.data;
  }
  async function steam<T>(path: string, method: 'GET' | 'POST', body: Record<string, unknown> = {}): Promise<T> {
    if (!native) throw new Error('steam-unavailable');
    const response = await native.request(path, method, { mode, scope: protocol, ...body });
    if (response == null) throw new Error('steam-offline');
    return response as T;
  }
  async function identify() {
    if (native) {
      const version = epoch;
      const identity = await steam<{ playerId: string; lobbyId?: string }>('identity', 'GET');
      assertActive(version);
      if (!/^\d{17}$/.test(identity.playerId)) throw new Error('steam-no-id');
      if (user && user !== identity.playerId && seat) detach();
      user = identity.playerId;
      nativeLobbyId = identity.lobbyId;
      lastIdentityCheck = elapsedClock();
    }
    return user;
  }
  async function listRooms() {
    await identify();
    const items = native ? await steam<RoomSummary[]>('rooms', 'GET') : await http<RoomSummary[]>('rooms');
    return items.filter((r) => r.source === source && r.mode === mode && r.status === 'waiting');
  }
  function detach() {
    ++epoch;
    quality.reset();
    nativeLocked = '';
    seat = undefined;
    emit(null);
  }
  function forget() {
    if (!seat || saved()?.roomId === seat.roomId) sdk.storage.remove(key());
    detach();
  }
  // The server seat and the native lobby have independent lifetimes. Keep an
  // account-scoped cleanup marker (never a ticket) across network or MOD restarts.
  function markLeave(account: string, id: string) {
    // The same ID may be re-joined while an older identity check is pending.
    // Its answer must not consume a newer request to leave that same lobby.
    leaveVersions.set(account, (leaveVersions.get(account) ?? 0) + 1);
    sdk.storage.set(releaseKey(account), id);
  }
  async function flushLeave(account: string) {
    const key = releaseKey(account);
    // A second leave may replace the marker while an SDK call is in flight.
    // All callers drain the latest marker before starting a new admission.
    for (;;) {
      const pending = releases.get(account);
      if (pending) { await pending; continue; }
      const id = sdk.storage.get<string>(key);
      if (!id) return;
      const version = leaveVersions.get(account);
      const release = (async () => {
        const identity = await steam<{ playerId: string; lobbyId?: string }>('identity', 'GET');
        if (identity.playerId !== account) throw new Error('wrong-session');
        if (identity.lobbyId === id) await steam(roomPath(id) + '/leave', 'POST');
        if (leaveVersions.get(account) === version && sdk.storage.get<string>(key) === id) {
          sdk.storage.remove(key);
          leaveVersions.delete(account);
        }
      })();
      releases.set(account, release);
      try { await release; } finally { releases.delete(account); }
    }
  }
  async function releaseLobby(id?: string, account = user) {
    if (!native || !id || !account) return;
    markLeave(account, id);
    // Local exit is always possible. enter() must finish cleanup before a new join.
    await flushLeave(account).catch(() => {});
  }
  // JoinLobby can finish after cancellation, before a newer join has obtained
  // its native response. Hand cleanup to that join, including its failure path.
  async function releaseUnclaimed(claim: Admission) {
    const { id, account } = claim;
    if (!id || !account || !/^\d{17}$/.test(account) ||
      sdk.storage.get<Resume>(key(account))?.roomId === id) return;
    const next = pendingNative;
    if (next && next !== claim && next.account === account && (next.id === id || next.target === id)) {
      next.id = id;
      return;
    }
    await releaseLobby(id, account);
  }
  async function discard() {
    const id = seat?.roomId || saved()?.roomId;
    const account = user;
    forget();
    await releaseLobby(id, account);
  }
  function attach(data: Snapshot & { sessionToken?: string }, version: number, expected?: string) {
    assertActive(version);
    const { sessionToken, ...s } = data;
    if (!s.room?.id || (expected && s.room.id !== expected) || s.source !== source ||
      (native && s.playerId !== user) || !s.players.some((p) => p.id === s.playerId)) {
      throw new Error('wrong-session');
    }
    if (!seat || seat.roomId !== s.room.id) {
      if (!sessionToken) throw new Error('session-invalid');
      seat = { roomId: s.room.id, playerId: s.playerId, sessionToken };
      // Steam always re-verifies the active account on process restart. No native bearer in saves.
      sdk.storage.set(key(), native ? { roomId: seat.roomId, playerId: seat.playerId } : seat);
    }
    if (current && (current.revision > s.revision ||
      (current.revision === s.revision && current.serverTime > s.serverTime))) return current;
    emit(s);
    return s;
  }
  const roomPath = (id: string) => 'rooms/' + encodeURIComponent(id);
  const auth = (id: string, resume: boolean) => steam<Snapshot & { sessionToken: string }>('authenticate', 'POST', {
    endpoint: baseUrl + '/steam/auth', lobbyId: id, resume,
  });
  async function enter(id?: string, name?: string | ((alias: string) => string)) {
    if (seat) throw new Error('already-seated');
    const version = ++epoch;
    quality.reset();
    await identify();
    assertActive(version);
    const account = user;
    if (native && account) {
      if (saved()) throw new Error('already-seated');
      // A runtime may have exited between native entry and server authorization.
      // Never turn a new create request into a silent reuse of the abandoned lobby.
      if (nativeLobbyId && nativeLobbyId !== id) {
        markLeave(account, nativeLobbyId);
      }
      await flushLeave(account);
    }
    assertActive(version);
    const displayName = options.displayName(account);
    const body = {
      protocol, mode, name: (typeof name === 'function' ? name(displayName) : name) || mode, displayName,
      maxPlayers: Math.max(2, Math.min(8, options.maxPlayers || 8)),
    };
    const path = id ? roomPath(id) + '/join' : 'rooms';
    if (!native) return attach(await http<Snapshot & { sessionToken: string }>(path, body), version, id);
    // A previous proof may have failed while flushLeave() was yielding.
    if (account && (releases.has(account) || sdk.storage.get(releaseKey(account)))) {
      await flushLeave(account);
      assertActive(version);
    }
    const claim: Admission = { account, target: id };
    if (id && pendingNative && pendingNative.account === account && pendingNative.id === id) {
      claim.id = id;
      pendingNative.id = undefined;
    }
    pendingNative = claim;
    try {
      const info = await steam<NativeLobby>(path, 'POST', body);
      const lobbyId = info.room.id;
      claim.account = info.playerId;
      claim.id = lobbyId;
      assertActive(version);
      if (info.playerId !== account || user !== account || (id && lobbyId !== id)) throw new Error('wrong-session');
      const granted = await auth(lobbyId, false);
      return attach(granted, version, lobbyId);
    } catch (error) {
      // Stop accepting ownership before cleanup can yield to an older join.
      if (pendingNative === claim) pendingNative = undefined;
      await releaseUnclaimed(claim);
      throw error;
    } finally {
      if (pendingNative === claim) pendingNative = undefined;
    }
  }
  async function request<T>(action: string, fields: Record<string, unknown> = {}) {
    if (!seat) throw new Error('session-invalid');
    const version = epoch;
    const data = await http<T>(roomPath(seat.roomId) + '/' + action,
      { ...fields, playerId: seat.playerId, sessionToken: seat.sessionToken });
    assertActive(version);
    return data;
  }
  async function post(action: string, fields: Record<string, unknown> = {}) {
    const version = epoch;
    const id = seat?.roomId;
    const result = await request<Snapshot>(action, fields);
    return attach(result, version, id);
  }
  // Use only for idempotent, versioned commands. A lost response may already have
  // committed. Refresh first, then let the caller decide if the same intent still applies.
  async function confirmPost(action: string, fields: Record<string, unknown>, stillPending: (s: Snapshot) => boolean) {
    const version = epoch;
    try {
      return await post(action, fields);
    } catch (error) {
      if (!['timeout', 'network'].includes((error as Error)?.message)) throw error;
      assertActive(version);
      const latest = await sync();
      assertActive(version);
      return stillPending(latest) ? post(action, fields) : latest;
    }
  }
  async function resume() {
    if (seat) return sync();
    const version = ++epoch;
    quality.reset();
    await identify();
    assertActive(version);
    const info = saved();
    if (native && user) {
      if (nativeLobbyId && info?.roomId !== nativeLobbyId) markLeave(user, nativeLobbyId);
      await flushLeave(user);
    }
    assertActive(version);
    if (!info || (native && info.playerId !== user)) throw new Error('seat-not-found');
    let snapshot: Snapshot;
    if (native) {
      snapshot = attach(await auth(info.roomId, true), version, info.roomId);
      if (snapshot.phase === 'room') return sync();
    } else {
      snapshot = attach({ ...await http<Snapshot>(roomPath(info.roomId) + '/sync', { ...info }),
        sessionToken: info.sessionToken }, version, info.roomId);
    }
    return snapshot;
  }
  async function sync(): Promise<Snapshot> {
    const version = epoch;
    const info = seat;
    if (!info) throw new Error('session-invalid');
    if (!native) return post('sync');
    if (current?.phase !== 'room') {
      if (elapsedClock() - lastIdentityCheck > 15_000) {
        // Tolerate a transient Steam outage after proof of identity. Never play an old
        // seat after the SDK reports a different signed-in account.
        lastIdentityCheck = elapsedClock();
        await identify().catch(() => {});
        assertActive(version);
      }
      return post('sync');
    }
    const path = roomPath(info.roomId);
    let lobby: NativeLobby;
    let rejoined = false;
    try {
      lobby = await steam<NativeLobby>(path, 'GET');
    } catch (error) {
      // A host can lock the lobby just as we come back. A read-only poll does not
      // extend pre-game presence, but discovers the already-started online match.
      const latest = await post('sync', { observe: true });
      if (latest.phase !== 'room') return latest;
      if (!String((error as Error)?.message || error).includes('steam-not-in-lobby')) throw error;
      await identify();
      assertActive(version);
      lobby = await steam<NativeLobby>(path + '/join', 'POST', { displayName: options.displayName(user) });
      rejoined = true;
    }
    try {
      assertActive(version);
      if (lobby.playerId !== user || lobby.room.id !== info.roomId) throw new Error('wrong-session');
    } catch (error) {
      if (rejoined) await releaseUnclaimed({ id: lobby.room.id, account: lobby.playerId });
      throw error;
    }
    const self = lobby.players.find((m) => m.id === user);
    const ready = current?.players.find((m) => m.id === user)?.ready;
    if (self && ready !== undefined && self.ready !== ready) {
      await steam(path + '/ready', 'POST', { ready });
      assertActive(version);
    }
    return post('sync', { ownerId: lobby.ownerId, members: lobby.players.map((m) => m.id) });
  }
  async function lockLobby() {
    const s = current;
    if (!native || !s?.battle || nativeLocked === s.room.id) return;
    const version = epoch;
    // Steam may elect a different owner from the frozen match roster. Every peer
    // may try to close admission, but only the current native owner can do so.
    await steam(roomPath(s.room.id) + '/lock', 'POST');
    assertActive(version);
    nativeLocked = s.room.id;
  }
  async function setReady(ready: boolean) {
    const version = epoch;
    if (native && seat) await steam(roomPath(seat.roomId) + '/ready', 'POST', { ready });
    assertActive(version);
    return post('ready', { ready });
  }
  async function startMatch() {
    const s = await sync();
    if (s.battle) return s;
    if (!s.canStart || !s.players.some((p) => p.host && p.id === s.playerId)) throw new Error('players-not-ready');
    return post('start');
  }
  async function leaveRoom(forfeit = false) {
    const version = epoch;
    if (seat) {
      const final = !forfeit && current?.phase === 'finished';
      try { await request('leave', { forfeit }); }
      catch (e) {
        assertActive(version);
        if (!final && !['room-not-found', 'seat-not-found', 'session-invalid'].includes((e as Error)?.message)) throw e;
      }
    }
    assertActive(version);
    await discard();
  }
  return {
    source, mode, identify, listRooms, saved, resume, forget, discard, detach, sync, post, confirmPost, request, lockLobby, leaveRoom,
    startMatch, setReady, createRoom: (name: string | ((alias: string) => string)) => enter(undefined, name), joinRoom: (id: string) => enter(id),
    connection: quality.read,
    snapshot: () => current,
    serverTime: () => current ? current.serverTime + Math.max(0, elapsedClock() - receivedAt) : 0,
    subscribe(listener: (s: Snapshot | null) => void) {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
  };
}
