import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioEngine } from '../../assets/audioEngine';
import { createBlankMod } from '../../data/blankMod';
import { TsModRuntime } from '../runtime/tsModRuntime';
import { JYX3_SDK_DTS } from '../../sdk/generatedSdkDts';
import type { MainHudExtraData } from '../extensions/coreHookTypes';

function createFakeAudioClass() {
  const instances: Array<{
    src: string;
    loop: boolean;
    volume: number;
    paused: boolean;
    playCalls: number;
    pauseCalls: number;
    onended: (() => void) | null;
    onerror: (() => void) | null;
    play: () => Promise<void>;
    pause: () => void;
  }> = [];

  class FakeAudio {
    src: string;
    loop = false;
    volume = 1;
    paused = true;
    playCalls = 0;
    pauseCalls = 0;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(src = '') {
      this.src = src;
      instances.push(this);
    }
    play(): Promise<void> {
      this.paused = false;
      this.playCalls += 1;
      return Promise.resolve();
    }
    pause(): void {
      this.paused = true;
      this.pauseCalls += 1;
    }
  }

  return { FakeAudio, instances };
}

describe('Generic MOD HUD & Ambient Audio Extensions', () => {
  const origWindow = globalThis.window;
  const origAudio = globalThis.Audio;

  afterEach(() => {
    audioEngine.stopAmbient();
    audioEngine.stopVoice();
    audioEngine.setMuted(false, { persist: false });
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = origWindow;
    }
    if (origAudio === undefined) {
      delete (globalThis as Record<string, unknown>).Audio;
    } else {
      (globalThis as Record<string, unknown>).Audio = origAudio;
    }
    vi.restoreAllMocks();
  });

  it('exposes playerPos, ambient audio, cornerWidgets, and minimap in generated SDK .d.ts', () => {
    expect(JYX3_SDK_DTS).toContain('getPlayerPos');
    expect(JYX3_SDK_DTS).toContain('playAmbient');
    expect(JYX3_SDK_DTS).toContain('stopAmbient');
    expect(JYX3_SDK_DTS).toContain('MainHudCornerWidget');
    expect(JYX3_SDK_DTS).toContain('MainHudMinimapSpec');
    expect(JYX3_SDK_DTS).toContain('cornerWidgets?: MainHudCornerWidget[]');
    expect(JYX3_SDK_DTS).toContain('minimap?: MainHudMinimapSpec');
  });

  it('wires sdk.state.getPlayerPos, sdk.audio.playAmbient/stopAmbient, and ui.getMainHudExtra in TsModRuntime', async () => {
    const mod = createBlankMod('HUD Ambient Test');
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('checkAmbient', () => {
            const pos = sdk.state.getPlayerPos();
            sdk.audio.playAmbient('assets/musics/26.mp3', { channel: 'weather', volume: 0.6, loop: true });
            sdk.audio.stopAmbient('weather');
            return pos;
          });
          sdk.hook('ui.getMainHudExtra', (ctx) => ({
            lines: ['坐标 ' + (ctx.playerPos ? Math.round(ctx.playerPos.x) : 'none')],
            cornerWidgets: [{
              id: 'solar-term',
              corner: 'bottom-left',
              image: 'assets/ui/901.png',
              label: '立春',
              actionApi: 'checkAmbient',
            }],
            minimap: {
              image: 'assets/ui/Shenyou.png',
              width: 112,
              height: 112,
              actionApi: 'checkAmbient',
              markers: [{ x: 0.5, y: 0.25, image: 'assets/ui/who.png', rotY: 90 }],
            },
          }));
        });
      `,
    };

    const playAmbient = vi.fn();
    const stopAmbient = vi.fn();
    const stopVoice = vi.fn();
    const pos = { x: -12.5, y: 1.2, z: 34.8, rotY: 1.57, sceneId: '0_bigmap' };

    const rt = await TsModRuntime.create(
      mod,
      {
        getMod: () => mod,
        getParty: () => [],
        getInventory: () => [],
        getFlags: () => ({}),
        getFlag: () => '',
        setFlag: () => {},
        getCurrentSceneId: () => '0_bigmap',
        getPlayerPos: () => pos,
        playAudioAmbient: playAmbient,
        stopAudioAmbient: stopAmbient,
        stopAudioVoice: stopVoice,
      } as never,
      { engineDryRun: true }
    );

    expect(rt.getLoadErrors()).toEqual([]);

    const returnedPos = await rt.callCustomApi('checkAmbient', []);
    expect(returnedPos).toEqual(pos);
    expect(playAmbient).toHaveBeenCalledWith('assets/musics/26.mp3', {
      channel: 'weather',
      volume: 0.6,
      loop: true,
    });
    expect(stopAmbient).toHaveBeenCalledWith('weather');

    const hudExtra: MainHudExtraData = rt.invokeHookSync(
      'ui.getMainHudExtra',
      { sceneId: '0_bigmap', playerPos: pos },
      () => ({} as MainHudExtraData)
    );
    expect(hudExtra.lines).toEqual(['坐标 -12']);
    expect(hudExtra.cornerWidgets).toHaveLength(1);
    expect(hudExtra.cornerWidgets?.[0].corner).toBe('bottom-left');
    expect(hudExtra.minimap?.markers?.[0]).toMatchObject({ x: 0.5, y: 0.25, rotY: 90 });

    rt.dispose();
    expect(stopAmbient).toHaveBeenLastCalledWith();
    expect(stopVoice).toHaveBeenCalledTimes(1);
  });

  it('manages multi-channel ambient audio and mute/unmute lifecycle in WuxiaAudioEngine', () => {
    const { FakeAudio, instances } = createFakeAudioClass();
    (globalThis as Record<string, unknown>).window = {
      location: { search: '' },
    };
    (globalThis as Record<string, unknown>).Audio = FakeAudio;

    audioEngine.setMuted(false, { persist: false });
    audioEngine.setSfxVolume(0.8, { persist: false });

    audioEngine.playAmbient('/assets/rain.mp3', { channel: 'weather', volume: 0.5, loop: true });
    audioEngine.playAmbient('/assets/night.mp3', { channel: 'night', volume: 0.25, loop: false });
    expect(instances).toHaveLength(2);
    expect(instances[0].loop).toBe(true);
    expect(instances[0].volume).toBeCloseTo(0.4, 4);
    expect(instances[0].playCalls).toBe(1);
    expect(instances[1].loop).toBe(false);
    expect(instances[1].volume).toBeCloseTo(0.2, 4);

    // Same raw path updates volume without spawning a duplicate Audio element
    audioEngine.playAmbient('/assets/rain.mp3', { channel: 'weather', volume: 1.0, loop: true });
    expect(instances).toHaveLength(2);
    expect(instances[0].volume).toBeCloseTo(0.8, 4);

    // Muting pauses active ambient tracks and stops active voice
    audioEngine.playVoice('/assets/voice.mp3', { volume: 1 });
    expect(instances).toHaveLength(3);
    audioEngine.setMuted(true, { persist: false });
    expect(instances[0].paused).toBe(true);
    expect(instances[1].paused).toBe(true);
    expect(instances[2].paused).toBe(true);

    // Queueing a new ambient track while muted starts it when unmuted
    audioEngine.playAmbient('/assets/fireworks.mp3', { channel: 'festival', volume: 0.5 });
    expect(instances).toHaveLength(3);
    audioEngine.setMuted(false, { persist: false });
    expect(instances).toHaveLength(4);
    expect(instances[3].src).toContain('/assets/fireworks.mp3');
    expect(instances[3].playCalls).toBe(1);

    // Stopping one channel leaves others intact; stopping all clears all
    audioEngine.stopAmbient('weather');
    expect(instances[0].paused).toBe(true);
    expect(instances[3].paused).toBe(false);
    audioEngine.stopAmbient();
    expect(instances[3].paused).toBe(true);
  });
});
