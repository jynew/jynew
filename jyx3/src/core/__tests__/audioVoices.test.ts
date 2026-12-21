import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioEngine } from '../../assets/audioEngine';

type Listener = () => void;

class MockAudio {
  static created: MockAudio[] = [];
  private _src = '';
  private listeners = new Map<string, Listener[]>();
  public loop = false;
  public volume = 1;
  public paused = true;
  public error: unknown = null;
  public playbackRate = 1;
  public onerror: (() => void) | null = null;
  public plays = 0;
  constructor(src?: string) {
    if (src) this._src = src;
    MockAudio.created.push(this);
  }
  get src() {
    return this._src;
  }
  set src(val: string) {
    this._src = val;
  }
  getAttribute(attr: string) {
    return attr === 'src' ? this._src : null;
  }
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener() {}
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  play() {
    this.plays += 1;
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

describe('audio voices', () => {
  const originalWindow = globalThis.window;
  const originalAudio = globalThis.Audio;

  beforeEach(() => {
    vi.useFakeTimers();
    MockAudio.created = [];
    (globalThis as Record<string, unknown>).window = {
      clearInterval: globalThis.clearInterval,
      setInterval: globalThis.setInterval,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as Record<string, unknown>).Audio = MockAudio;
    audioEngine.setMuted(false, { persist: false });
  });

  afterEach(() => {
    audioEngine.stopBgm();
    vi.useRealTimers();
    if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else globalThis.window = originalWindow;
    if (originalAudio === undefined) delete (globalThis as Record<string, unknown>).Audio;
    else globalThis.Audio = originalAudio;
  });

  it('starts one voice when an area hit plays the same clip for every target', () => {
    for (let i = 0; i < 8; i++) audioEngine.playClip('behit.wav');
    expect(MockAudio.created.filter((a) => a.src.includes('behit')).length).toBe(1);
    vi.advanceTimersByTime(60);
    audioEngine.playClip('behit.wav');
    expect(MockAudio.created.filter((a) => a.src.includes('behit')).length).toBe(2);
  });

  it('restarts the BGM when the browser pauses it, but not after stopBgm', async () => {
    audioEngine.playBgm('5', { fadeMs: 0 });
    const bgm = MockAudio.created.at(-1)!;
    expect(bgm.plays).toBe(1);
    bgm.pause();
    bgm.emit('pause');
    vi.advanceTimersByTime(300);
    expect(bgm.plays).toBe(2);

    audioEngine.stopBgm();
    bgm.emit('pause');
    vi.advanceTimersByTime(300);
    expect(bgm.plays).toBe(2);
  });
});
