import { isTauriRuntime } from './storage';

export interface SteamLobbyTransport {
  available: () => boolean;
  request: (path: string, method: 'GET' | 'POST', body?: unknown) => Promise<unknown | null>;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/**
 * Steam desktop builds use the native Steamworks lobby interface. Web builds leave this transport
 * absent and use the MOD's REST endpoint instead.
 */
export function getSteamLobbyTransport(): SteamLobbyTransport | undefined {
  if (!isTauriRuntime() || !(window as Window & { __JYX3_STEAM_LOBBIES__?: boolean }).__JYX3_STEAM_LOBBIES__) {
    return undefined;
  }
  return {
    available: () => true,
    // Propagate errors. Treating an SDK disconnect as an empty response can silently
    // migrate a lobby to a different transport and split the players.
    request: (path, method, body) => tauriInvoke<unknown>('steam_lobby_request', {
      request: { path, method, body: body ?? null },
    }),
  };
}
