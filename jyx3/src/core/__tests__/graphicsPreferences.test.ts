import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../store/gameStore';

const { graphicsQuality, automaticGraphics } = useGameStore.getState();

afterEach(() => {
  vi.unstubAllGlobals();
  useGameStore.setState({ graphicsQuality, automaticGraphics });
});

describe('game graphics preferences', () => {
  it('keeps a manual quality level until Auto is selected and re-evaluates the current device', () => {
    const storage = { setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('navigator', { userAgent: 'Android Mobile', hardwareConcurrency: 4, deviceMemory: 3 });
    const { setGraphicsQuality } = useGameStore.getState();
    setGraphicsQuality('high');
    expect(storage.setItem).toHaveBeenCalledWith('jyx3_graphics_quality', 'high');
    expect(useGameStore.getState()).toMatchObject({ automaticGraphics: false, graphicsQuality: 'high' });
    setGraphicsQuality('auto');
    expect(storage.removeItem).toHaveBeenCalledWith('jyx3_graphics_quality');
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(useGameStore.getState()).toMatchObject({ automaticGraphics: true, graphicsQuality: 'low' });
  });

  it('can still switch levels when the webview denies local storage', () => {
    const reject = () => { throw new Error('storage unavailable'); };
    vi.stubGlobal('localStorage', { setItem: reject, removeItem: reject });
    useGameStore.getState().setGraphicsQuality('medium');
    expect(useGameStore.getState()).toMatchObject({ automaticGraphics: false, graphicsQuality: 'medium' });
    useGameStore.getState().setGraphicsQuality('auto');
    expect(useGameStore.getState().automaticGraphics).toBe(true);
  });
});
