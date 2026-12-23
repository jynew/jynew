import { isTauriRuntime } from './storage';

export interface CreateTeamDebugSource {
  text: string;
  sourcePath: string;
}

const WEB_STORAGE_PREFIX = 'jyx3_create_team_debug_v1:';

function readWebStoredConfig(modId: string): CreateTeamDebugSource | null {
  try {
    const raw = localStorage.getItem(`${WEB_STORAGE_PREFIX}${modId}`);
    if (!raw) return null;
    return { text: raw, sourcePath: 'browser:localStorage' };
  } catch {
    return null;
  }
}

export function saveWebCreateTeamDebugText(modId: string, text: string | null): void {
  try {
    const key = `${WEB_STORAGE_PREFIX}${modId}`;
    if (text === null) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
  } catch {
    // ignore storage quota errors
  }
}

export async function readCreateTeamDebugFile(
  modId: string,
  opts?: { projectPath?: string; workspaceDir?: string }
): Promise<CreateTeamDebugSource | null> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<{ text: string; sourcePath: string } | null>('read_create_team_debug', {
        modId,
        projectPath: opts?.projectPath ?? null,
      });
      if (res && typeof res.text === 'string') {
        return { text: res.text, sourcePath: res.sourcePath };
      }
    } catch {
      // fall through to web storage fallback
    }
    return readWebStoredConfig(modId);
  }

  if (typeof fetch === 'function' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
    try {
      const params = new URLSearchParams({ modId });
      if (opts?.workspaceDir) params.set('dir', opts.workspaceDir);
      const resp = await fetch(`/__jyx3_fs__/create-team-debug?${params.toString()}`);
      if (resp.ok) {
        const data = (await resp.json()) as { ok?: boolean; text?: string | null; sourcePath?: string | null };
        if (data?.ok && typeof data.text === 'string') {
          return { text: data.text, sourcePath: data.sourcePath || 'CreateTeamDebug.txt' };
        }
      }
    } catch {
      // dev bridge unavailable; fall back to browser localStorage
    }
  }

  return readWebStoredConfig(modId);
}
