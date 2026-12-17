import { afterEach, describe, expect, it, vi } from 'vitest';

async function session(touch = false, saved: string | null = null) {
  vi.resetModules();
  const storage = { getItem: () => saved, setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('window', {
    matchMedia: (query: string) => ({
      matches: touch ? query.includes('coarse') : query.includes('fine'),
    }),
  });
  vi.stubGlobal('navigator', { maxTouchPoints: touch ? 5 : 0 });
  const { useControls } = await import('./controlStore');
  return { state: useControls.getState, storage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('player control preferences', () => {
  it('starts on touch, ignores an idle controller and returns to the last local input on disconnect', async () => {
    const { state } = await session(true);
    expect(state().device).toBe('touch');
    state().setPads(['Pad one'], false);
    expect(state().device).toBe('touch');
    state().useDevice('gamepad');
    expect(state().device).toBe('gamepad');
    state().useDevice('keyboard');
    expect(state().device).toBe('keyboard');
    state().useDevice('gamepad');
    state().setPads([], false);
    expect(state()).toMatchObject({ device: 'keyboard', lastInput: 'keyboard', padNames: [] });
    state().setPads(['Pad two'], false);
    expect(state().device).toBe('keyboard');
    state().useDevice('touch');
    expect(state().device).toBe('touch');
  });

  it('retains a pinned controller scheme when the API is missing and reactivates it on reconnect', async () => {
    const { state } = await session(false, '{"scheme":"gamepad","swapAB":true}');
    expect(state().device).toBe('mouse');
    state().setPads([], true);
    state().useDevice('keyboard');
    expect(state()).toMatchObject({ device: 'keyboard', unavailable: true });
    state().setPads(['Pad one', 'Pad two'], false);
    state().useDevice('touch');
    expect(state()).toMatchObject({ device: 'gamepad', unavailable: false });
    state().setPads(['Pad two'], false);
    expect(state().device).toBe('gamepad');
    state().setPads([], false);
    expect(state()).toMatchObject({ device: 'touch', prefs: { scheme: 'gamepad', swapAB: true } });
    state().setPads(['Pad three'], false);
    expect(state().device).toBe('gamepad');
  });

  it('keeps prompts pinned while listening to new input and persists settings independently of saves', async () => {
    const { state, storage } = await session(false, '{broken');
    state().setPrefs({ scheme: 'touch', leftHanded: true, stickSize: 110 });
    state().useDevice('keyboard');
    expect(state()).toMatchObject({ device: 'touch', lastInput: 'keyboard' });
    expect(storage.setItem).toHaveBeenLastCalledWith('jyx3.controls.v1', JSON.stringify(state().prefs));
    storage.setItem.mockImplementation(() => {
      throw new Error('Storage blocked');
    });
    state().setPrefs({ scheme: 'auto' });
    expect(state()).toMatchObject({
      device: 'keyboard',
      prefs: { scheme: 'auto', leftHanded: true, stickSize: 110 },
    });
  });
});
