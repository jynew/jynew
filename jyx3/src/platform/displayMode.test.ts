import { afterEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

import { displayModeSupported, exitDesktopApp, getDisplayState, resolutionKey, setDisplaySettings } from './displayMode';

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';

function stubRuntime(tauri: boolean, userAgent: string) {
  vi.stubGlobal('window', tauri ? { __TAURI_INTERNALS__: {} } : {});
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
}

afterEach(() => {
  vi.unstubAllGlobals();
  invoke.mockReset();
});

describe('desktop display mode', () => {
  it('is only offered in the desktop Tauri shell', async () => {
    stubRuntime(false, DESKTOP_UA);
    expect(displayModeSupported()).toBe(false);
    expect(await getDisplayState()).toBeNull();
    stubRuntime(true, ANDROID_UA);
    expect(displayModeSupported()).toBe(false);
    expect(await setDisplaySettings({ mode: 'fullscreen' })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    stubRuntime(true, DESKTOP_UA);
    expect(displayModeSupported()).toBe(true);
  });

  it('sends the mode with a complete size or none', async () => {
    stubRuntime(true, DESKTOP_UA);
    invoke.mockResolvedValue({ supported: true, settings: { mode: 'windowed' }, resolutions: [], monitor: null });
    await setDisplaySettings({ mode: 'windowed', width: 1600, height: 900 });
    expect(invoke).toHaveBeenLastCalledWith('set_display_settings', {
      settings: { mode: 'windowed', width: 1600, height: 900 },
    });
    await setDisplaySettings({ mode: 'borderless', width: 1600 });
    expect(invoke).toHaveBeenLastCalledWith('set_display_settings', {
      settings: { mode: 'borderless', width: null, height: null },
    });
  });

  it('hides the option when the shell reports no support or fails', async () => {
    stubRuntime(true, DESKTOP_UA);
    invoke.mockResolvedValueOnce({ supported: false, settings: { mode: 'windowed' }, resolutions: [], monitor: null });
    expect(await getDisplayState()).toBeNull();
    invoke.mockRejectedValueOnce(new Error('no command'));
    expect(await getDisplayState()).toBeNull();
  });

  it('keys window sizes', () => {
    expect(resolutionKey(1920, 1080)).toBe('1920x1080');
    expect(resolutionKey(null, null)).toBe('auto');
  });

  it('exits only inside the desktop Tauri shell', async () => {
    stubRuntime(false, DESKTOP_UA);
    expect(await exitDesktopApp()).toBe(false);
    stubRuntime(true, ANDROID_UA);
    expect(await exitDesktopApp()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();

    stubRuntime(true, DESKTOP_UA);
    invoke.mockResolvedValueOnce(undefined);
    expect(await exitDesktopApp()).toBe(true);
    expect(invoke).toHaveBeenCalledWith('exit_app', undefined);
  });
});
