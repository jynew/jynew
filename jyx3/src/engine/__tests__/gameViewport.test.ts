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
});
