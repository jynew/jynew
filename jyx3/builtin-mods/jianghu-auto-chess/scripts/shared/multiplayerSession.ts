// @mod-owned
// Transport and seat lifecycle only. No combat, rewards, rendering or sample-specific constants.
import type { Jyx3Sdk } from 'jyx3';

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
  const listeners = new Set<(value: Snapshot | null) => void>();
  let user: string | undefined;
  let seat: Resume | undefined;
  let current: Snapshot | null = null;
  let epoch = 0;
  let receivedAt = 0;
  let nativeLocked = '';
  let lastIdentityCheck = 0;
  const key = () => namespace + '.resume.' + source + '.' + (user || 'guest');
  const saved = () => sdk.storage.get<Resume>(key());
  const emit = (s: Snapshot | null) => {
    current = s;
    receivedAt = Date.now();
    for (const listener of listeners) listener(s);
    return s;
  };
  function assertActive(version: number) {
    if (version !== epoch || !sdk.game.isActive()) throw new Error('stale-request');
  }
  async function http<T>(path: string, body?: Record<string, unknown>): Promise<T> {
    const res = await sdk.net.request({
      url: baseUrl + '/' + path,
      method: body ? 'POST' : 'GET', timeoutMs: 6000, ...(body ? { body } : {}),
    });
    let response: { ok?: boolean; data?: T; error?: string } = {};
    try { response = JSON.parse(res.text); } catch { /* e.g. proxy maintenance */ }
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
      const identity = await steam<{ playerId: string }>('identity', 'GET');
      if (!/^\d{17}$/.test(identity.playerId)) throw new Error('steam-no-id');
      if (user && user !== identity.playerId) {
        epoch++;
        seat = undefined;
        emit(null);
      }
      user = identity.playerId;
      lastIdentityCheck = Date.now();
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
    nativeLocked = '';
    seat = undefined;
    emit(null);
  }
  function forget() {
    if (!seat || saved()?.roomId === seat.roomId) sdk.storage.remove(key());
    detach();
  }
  async function discard() {
    const id = seat?.roomId || saved()?.roomId;
    const account = user;
    forget();
    const version = epoch;
    if (id && native) {
      const identity = await steam<{ playerId: string; lobbyId?: string }>('identity', 'GET').catch(() => null);
      if (version === epoch && identity && identity.playerId === account && identity.lobbyId === id) {
        await steam(roomPath(id) + '/leave', 'POST').catch(() => {});
      }
    }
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
  async function enter(id?: string, name?: string) {
    if (seat) throw new Error('already-seated');
    const version = ++epoch;
    await identify();
    assertActive(version);
    const body = {
      protocol, mode, name: name || mode, displayName: options.displayName(user),
      maxPlayers: Math.max(2, Math.min(8, options.maxPlayers || 8)),
    };
    const path = id ? roomPath(id) + '/join' : 'rooms';
    if (!native) return attach(await http<Snapshot & { sessionToken: string }>(path, body), version, id);
    const info = await steam<NativeLobby>(path, 'POST', body);
    const lobbyId = info.room.id;
    try {
      assertActive(version);
      if (info.playerId !== user || (id && lobbyId !== id)) throw new Error('wrong-session');
      const granted = await auth(lobbyId, false);
      return attach(granted, version, lobbyId);
    } catch (error) {
      if (version === epoch) await steam(roomPath(lobbyId) + '/leave', 'POST').catch(() => {});
      throw error;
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
    await identify();
    const info = saved();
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
      if (Date.now() - lastIdentityCheck > 15_000) {
        // Tolerate a transient Steam outage after proof of identity. Never play an old
        // seat after the SDK reports a different signed-in account.
        lastIdentityCheck = Date.now();
        await identify().catch(() => {});
        assertActive(version);
      }
      return post('sync');
    }
    const path = roomPath(info.roomId);
    let lobby: NativeLobby;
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
    }
    assertActive(version);
    if (lobby.playerId !== user) throw new Error('wrong-session');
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
    if (!native || !s?.battle || !s.players.some((p) => p.host && p.id === s.playerId) || nativeLocked === s.room.id) return;
    await steam(roomPath(s.room.id) + '/start', 'POST', { playerIds: s.players.map((p) => p.id) });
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
    const id = seat?.roomId;
    if (id) {
      try { await request('leave', { forfeit }); }
      catch (e) {
        if (!['room-not-found', 'seat-not-found', 'session-invalid'].includes((e as Error)?.message)) throw e;
      }
      if (native) await steam(roomPath(id) + '/leave', 'POST').catch(() => {});
    }
    forget();
  }
  return {
    source, mode, identify, listRooms, saved, resume, forget, discard, detach, sync, post, confirmPost, request, lockLobby, leaveRoom,
    startMatch, setReady, createRoom: (name: string) => enter(undefined, name), joinRoom: (id: string) => enter(id),
    snapshot: () => current,
    serverTime: () => current ? current.serverTime + Math.max(0, Date.now() - receivedAt) : 0,
    subscribe(listener: (s: Snapshot | null) => void) {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
  };
}
