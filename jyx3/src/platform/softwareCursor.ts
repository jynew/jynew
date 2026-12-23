import { displayModeSupported } from './displayMode';

const STORAGE_KEY = 'jyx3_software_cursor_v1';

type Listener = (enabled: boolean) => void;
const listeners = new Set<Listener>();

/** True only inside the desktop (Windows / macOS / Linux) Tauri shell. */
export function softwareCursorSupported(): boolean {
  return displayModeSupported();
}

export function getSoftwareCursorEnabled(): boolean {
  if (!softwareCursorSupported()) return false;
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoftwareCursorEnabled(enabled: boolean): boolean {
  if (!softwareCursorSupported()) return false;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
    }
  } catch {
    // ignore storage quota / privacy errors
  }
  for (const listener of listeners) {
    listener(enabled);
  }
  return enabled;
}

export function toggleSoftwareCursor(): boolean {
  return setSoftwareCursorEnabled(!getSoftwareCursorEnabled());
}

export function subscribeSoftwareCursor(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
