import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getSoftwareCursorEnabled,
  setSoftwareCursorEnabled,
  softwareCursorSupported,
  subscribeSoftwareCursor,
  toggleSoftwareCursor,
} from './softwareCursor';

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';

function stubRuntime(tauri: boolean, userAgent: string) {
  const store = new Map<string, string>();
  vi.stubGlobal('window', tauri ? { __TAURI_INTERNALS__: {} } : {});
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('software cursor failsafe', () => {
  it('is disabled and ignored outside desktop Tauri', () => {
    stubRuntime(false, DESKTOP_UA);
    expect(softwareCursorSupported()).toBe(false);
    expect(getSoftwareCursorEnabled()).toBe(false);
    expect(setSoftwareCursorEnabled(true)).toBe(false);
    expect(getSoftwareCursorEnabled()).toBe(false);

    stubRuntime(true, ANDROID_UA);
    expect(softwareCursorSupported()).toBe(false);
    expect(toggleSoftwareCursor()).toBe(false);
  });

  it('persists toggle state and notifies subscribers on desktop Tauri', () => {
    stubRuntime(true, DESKTOP_UA);
    const seen: boolean[] = [];
    const unsub = subscribeSoftwareCursor((v) => seen.push(v));

    expect(softwareCursorSupported()).toBe(true);
    expect(getSoftwareCursorEnabled()).toBe(false);
    expect(toggleSoftwareCursor()).toBe(true);
    expect(getSoftwareCursorEnabled()).toBe(true);
    expect(setSoftwareCursorEnabled(false)).toBe(false);
    expect(getSoftwareCursorEnabled()).toBe(false);
    expect(seen).toEqual([true, false]);

    unsub();
    toggleSoftwareCursor();
    expect(seen).toEqual([true, false]);
  });
});
