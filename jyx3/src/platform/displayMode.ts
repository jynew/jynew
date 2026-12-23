/**
 * Desktop display mode (fullscreen / borderless window / windowed + window size).
 *
 * The Rust shell (`src-tauri/src/display_mode.rs`) applies the mode, stores it in
 * `app_data_dir()/display-settings.json` and restores it at startup. Browsers and the
 * mobile apps have no such window: `displayModeSupported()` is false there and the
 * settings UI hides the option.
 */
import { detectRuntimePlatform } from '../core/runtime/enginePermissionPolicy';
import { isTauriRuntime } from './storage';

export type DisplayMode = 'fullscreen' | 'borderless' | 'windowed';
export const DISPLAY_MODES: readonly DisplayMode[] = ['fullscreen', 'borderless', 'windowed'];

export interface DisplaySettings {
  mode: DisplayMode;
  /** Physical window width for windowed mode; null/absent keeps the default size. */
  width?: number | null;
  height?: number | null;
}

export interface DisplayState {
  supported: boolean;
  settings: DisplaySettings;
  /** Window sizes (physical pixels) that fit the current monitor. */
  resolutions: [number, number][];
  monitor: [number, number] | null;
}

/** True only inside the desktop (Windows / macOS / Linux) Tauri shell. */
export function displayModeSupported(): boolean {
  if (!isTauriRuntime()) return false;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return (
    detectRuntimePlatform({
      isTauri: true,
      userAgent: nav?.userAgent ?? '',
      maxTouchPoints: nav?.maxTouchPoints ?? 0,
    }) === 'desktop'
  );
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

export async function getDisplayState(): Promise<DisplayState | null> {
  if (!displayModeSupported()) return null;
  try {
    const state = await invoke<DisplayState>('get_display_settings');
    return state.supported ? state : null;
  } catch {
    return null;
  }
}

export async function setDisplaySettings(settings: DisplaySettings): Promise<DisplayState | null> {
  if (!displayModeSupported()) return null;
  // The window size is kept across modes so switching back to windowed restores it.
  const sized = settings.width != null && settings.height != null;
  return invoke<DisplayState>('set_display_settings', {
    settings: {
      mode: settings.mode,
      width: sized ? settings.width : null,
      height: sized ? settings.height : null,
    },
  });
}

/** Stable key for a size option (`"1600x900"`, or `"auto"` for the default size). */
export function resolutionKey(width?: number | null, height?: number | null): string {
  return width && height ? `${width}x${height}` : 'auto';
}

/** Exits the desktop Tauri application cleanly. Returns `false` on web / mobile. */
export async function exitDesktopApp(): Promise<boolean> {
  if (!displayModeSupported()) return false;
  await invoke<void>('exit_app');
  return true;
}
