import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindGameViewport,
  canvasFraction,
  gameBounds,
  gameDelta,
  viewportTurn,
} from '../core/gameViewport';

let release: (() => void) | undefined;
function viewport(mobile: boolean, tauri = false) {
  const win = new EventTarget();
  if (tauri) Object.assign(win, { __TAURI_INTERNALS__: {} });
  const media = Object.assign(new EventTarget(), { matches: true });
  const dataset: Record<string, string> = {};
  const orientation = {
    lock: vi.fn().mockRejectedValue(new Error('Fullscreen required')),
    unlock: vi.fn(),
  };
  vi.stubGlobal('window', win);
  const doc = Object.assign(new EventTarget(), {
    fullscreenElement: null as unknown,
    exitFullscreen: vi.fn(() => Promise.resolve()),
    documentElement: {
      dataset,
      requestFullscreen: vi.fn(function (this: unknown) {
        doc.fullscreenElement = this;
        return Promise.resolve();
      }),
    },
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('matchMedia', () => media);
  vi.stubGlobal('navigator', {
    maxTouchPoints: mobile ? 5 : 0,
    userAgent: mobile ? 'Mobile' : 'Desktop',
  });
  vi.stubGlobal('screen', { orientation });
  const onTurn = vi.fn();
  win.addEventListener(viewportTurn, onTurn);
  release = bindGameViewport();
  return { win, doc, media, orientation, dataset, onTurn };
}
afterEach(() => {
  release?.();
  release = undefined;
  vi.unstubAllGlobals();
});

describe('phone landscape viewport', () => {
  it('keeps DOM focus, joystick deltas and board picking in the same coordinates without a system lock', async () => {
    const { win, media, orientation, dataset, onTurn } = viewport(true);
    await Promise.resolve();
    expect(orientation.lock).toHaveBeenCalledWith('landscape');
    expect(dataset.gameLayout).toBe('sideways');
    const rect = { top: 20, left: 10, right: 400, width: 390, height: 844 } as DOMRect;
    expect(gameDelta(-8, 14)).toEqual({ x: 14, y: 8 });
    expect(canvasFraction(rect, 302.5, 653)).toEqual({ x: 0.75, y: 0.25 });
    expect(gameBounds({ getBoundingClientRect: () => rect } as HTMLElement)).toMatchObject({
      x: 20,
      y: -400,
      width: 844,
      height: 390,
    });
    media.matches = false;
    win.dispatchEvent(new Event('resize'));
    media.dispatchEvent(new Event('change'));
    expect(onTurn).toHaveBeenCalledTimes(2);
    expect(dataset.gameLayout).toBe('normal');
    expect(gameDelta(-8, 14)).toEqual({ x: -8, y: 14 });
    expect(canvasFraction(rect, 302.5, 653)).toEqual({ x: 0.75, y: 0.75 });
    release?.();
    release = undefined;
    expect(dataset.gameLayout).toBeUndefined();
    expect(orientation.unlock).not.toHaveBeenCalled();
  });
  it('does not rotate a narrow desktop window or request a phone lock on it', () => {
    const { dataset, orientation, onTurn } = viewport(false);
    expect(dataset.gameLayout).toBe('normal');
    expect(orientation.lock).not.toHaveBeenCalled();
    expect(onTurn).not.toHaveBeenCalled();
  });
  it('enters fullscreen on a phone tap, again after the player leaves it, and exits on release', async () => {
    const { doc } = viewport(true);
    const request = doc.documentElement.requestFullscreen;
    expect(request).not.toHaveBeenCalled();
    doc.dispatchEvent(new Event('touchend'));
    await Promise.resolve();
    expect(request).toHaveBeenCalledWith({ navigationUI: 'hide' });
    doc.dispatchEvent(new Event('click'));
    expect(request).toHaveBeenCalledTimes(1);
    doc.fullscreenElement = null;
    doc.dispatchEvent(new Event('click'));
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    release?.();
    release = undefined;
    expect(doc.exitFullscreen).toHaveBeenCalled();
  });
  it('never requests fullscreen on desktop', () => {
    const { doc } = viewport(false);
    doc.dispatchEvent(new Event('click'));
    expect(doc.documentElement.requestFullscreen).not.toHaveBeenCalled();
  });
  it('never requests fullscreen inside the Tauri shell, but still keeps the landscape layout', async () => {
    const { doc, dataset, orientation } = viewport(true, true);
    doc.dispatchEvent(new Event('touchend'));
    doc.dispatchEvent(new Event('click'));
    doc.dispatchEvent(new Event('click'));
    await Promise.resolve();
    expect(doc.documentElement.requestFullscreen).not.toHaveBeenCalled();
    expect(dataset.gameLayout).toBe('sideways');
    expect(orientation.lock).toHaveBeenCalledWith('landscape');
    release?.();
    release = undefined;
    expect(doc.exitFullscreen).not.toHaveBeenCalled();
  });

  it('syncs --app-vw/--app-vh from viewport and visualViewport, skips while editing an input, and cleans up', () => {
    const win = Object.assign(new EventTarget(), {
      innerWidth: 393,
      innerHeight: 852,
      visualViewport: new EventTarget(),
    });
    const vars = new Map<string, string>();
    const style = {
      setProperty: (k: string, v: string) => vars.set(k, v),
      removeProperty: (k: string) => vars.delete(k),
    };
    const doc = Object.assign(new EventTarget(), {
      fullscreenElement: null as unknown,
      activeElement: null as unknown,
      exitFullscreen: vi.fn(() => Promise.resolve()),
      documentElement: { dataset: {} as Record<string, string>, style },
    });
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }));
    vi.stubGlobal('navigator', { maxTouchPoints: 5, userAgent: 'iPhone' });
    vi.stubGlobal('screen', { orientation: undefined });

    release = bindGameViewport();
    expect(vars.get('--app-vw')).toBe('393px');
    expect(vars.get('--app-vh')).toBe('852px');

    // Simulate opening the iOS virtual keyboard while an INPUT has focus: must NOT overwrite --app-vh
    win.innerHeight = 480;
    doc.activeElement = { tagName: 'INPUT', isContentEditable: false };
    win.visualViewport.dispatchEvent(new Event('resize'));
    expect(vars.get('--app-vh')).toBe('852px');

    // Once input blurs, visualViewport resize updates normally
    doc.activeElement = null;
    win.innerHeight = 760;
    win.visualViewport.dispatchEvent(new Event('resize'));
    expect(vars.get('--app-vh')).toBe('760px');

    // Cleanup removes custom properties
    release();
    release = undefined;
    expect(vars.has('--app-vw')).toBe(false);
    expect(vars.has('--app-vh')).toBe(false);
  });

  it('prevents iOS Safari pinch gestures on phones only and cleans up listeners', () => {
    const phone = viewport(true);
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      const ev = new Event(type, { cancelable: true });
      phone.doc.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
    }
    release?.();
    release = undefined;
    const afterRelease = new Event('gesturestart', { cancelable: true });
    phone.doc.dispatchEvent(afterRelease);
    expect(afterRelease.defaultPrevented).toBe(false);

    const desktop = viewport(false);
    const deskEv = new Event('gesturestart', { cancelable: true });
    desktop.doc.dispatchEvent(deskEv);
    expect(deskEv.defaultPrevented).toBe(false);
  });

  it('handles iPhone Safari without requestFullscreen API cleanly', () => {
    const win = Object.assign(new EventTarget(), { innerWidth: 393, innerHeight: 852 });
    const doc = Object.assign(new EventTarget(), {
      fullscreenElement: null as unknown,
      exitFullscreen: vi.fn(() => Promise.resolve()),
      documentElement: { dataset: {} as Record<string, string> },
    });
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }));
    vi.stubGlobal('navigator', { maxTouchPoints: 5, userAgent: 'iPhone' });
    vi.stubGlobal('screen', { orientation: undefined });

    release = bindGameViewport();
    expect(doc.documentElement.dataset.gameLayout).toBe('sideways');
    expect(() => doc.dispatchEvent(new Event('touchend'))).not.toThrow();
    expect(() => doc.dispatchEvent(new Event('click'))).not.toThrow();
  });
});
