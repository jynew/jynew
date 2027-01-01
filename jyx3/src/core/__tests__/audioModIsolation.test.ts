import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  audioEngine,
  DEFAULT_BGM_CROSSFADE_MS,
  isBuiltinMusicUrl,
  loadSavedAudioSettings,
  resolveBuiltinMusicUrl,
  resolveModMusicPrefix,
} from '../../assets/audioEngine';
import { hasIllustratedDialoguePortrait } from '../../assets/jyx2Assets';

function fileMd5Prefix(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(buf).digest('hex').slice(0, 8);
}

describe('Per-MOD audio bank isolation (JYX2 vs SAMPLE vs Roguelike)', () => {
  const originalWindow = globalThis.window;
  const originalAudio = globalThis.Audio;

  afterEach(() => {
    audioEngine.stopBgm();
    audioEngine.setMusicPrefix('musics');
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
    if (originalAudio === undefined) {
      delete (globalThis as Record<string, unknown>).Audio;
    } else {
      globalThis.Audio = originalAudio;
    }
  });

  it('keeps JYX2, SAMPLE (渡城残魂传), and Roguelike MP3 banks physically isolated on disk', () => {
    const publicAssets = path.resolve(process.cwd(), 'public', 'assets', 'jyx2');
    const jyx2Track0 = path.join(publicAssets, 'musics', '0.mp3');
    const jyx2Track16 = path.join(publicAssets, 'musics', '16.mp3');
    const jyx2Track22 = path.join(publicAssets, 'musics', '22.mp3');
    const sampleTrack0 = path.join(publicAssets, 'sample-musics', '0.mp3');
    const sampleTrack19 = path.join(publicAssets, 'sample-musics', '19.mp3');
    const sampleTrack22 = path.join(publicAssets, 'sample-musics', '22.mp3');
    const rogueTrack0 = path.join(publicAssets, 'roguelike-musics', '0.mp3');
    const rogueTrack22 = path.join(publicAssets, 'roguelike-musics', '22.mp3');

    for (const p of [
      jyx2Track0,
      jyx2Track16,
      jyx2Track22,
      sampleTrack0,
      sampleTrack19,
      sampleTrack22,
      rogueTrack0,
      rogueTrack22,
    ]) {
      expect(fs.existsSync(p), `expected audio file to exist: ${p}`).toBe(true);
    }

    if (process.env.JYX3_CI_PACKED_ASSETS === '1') {
      // In CI against re-encoded 80kbps web-assets, verify each bank remains physically distinct
      expect(fileMd5Prefix(jyx2Track0)).not.toBe(fileMd5Prefix(sampleTrack0));
      expect(fileMd5Prefix(jyx2Track22)).not.toBe(fileMd5Prefix(sampleTrack22));
      expect(fileMd5Prefix(sampleTrack0)).toBe(fileMd5Prefix(rogueTrack0));
      expect(fileMd5Prefix(sampleTrack22)).toBe(fileMd5Prefix(rogueTrack22));
    } else {
      // Authentic JYX2 tracks (must NOT be overwritten by SAMPLE / Roguelike tracks)
      expect(fileMd5Prefix(jyx2Track0)).toBe('9e363e1b');
      expect(fileMd5Prefix(jyx2Track16)).toBe('db34a391');
      expect(fileMd5Prefix(jyx2Track22)).toBe('9f4be2f1');

      // Authentic SAMPLE (渡城残魂传) tracks
      expect(fileMd5Prefix(sampleTrack0)).toBe('84bf5167');
      expect(fileMd5Prefix(sampleTrack19)).toBe('a5527a18');
      expect(fileMd5Prefix(sampleTrack22)).toBe('7e73cd1e');

      // Authentic Roguelike tracks
      expect(fileMd5Prefix(rogueTrack0)).toBe('84bf5167');
      expect(fileMd5Prefix(rogueTrack22)).toBe('7e73cd1e');
    }

    // Built-in MOD JSONs declare isolated music banks & title tracks
    const publicMods = path.resolve(process.cwd(), 'public', 'mods');
    const jyx2Mod = JSON.parse(fs.readFileSync(path.join(publicMods, 'jyx2.json'), 'utf8'));
    const sampleMod = JSON.parse(fs.readFileSync(path.join(publicMods, 'sample.json'), 'utf8'));
    const rogueMod = JSON.parse(fs.readFileSync(path.join(publicMods, 'roguelike.json'), 'utf8'));

    expect(jyx2Mod.jyx2Meta.assetMusicPrefix).toBe('musics');
    expect(jyx2Mod.jyx2Meta.titleMusicId).toBe('16');
    expect(sampleMod.jyx2Meta.assetMusicPrefix).toBe('sample-musics');
    expect(sampleMod.jyx2Meta.titleMusicId).toBe('19');
    expect(rogueMod.jyx2Meta.assetMusicPrefix).toBe('roguelike-musics');
    expect(rogueMod.jyx2Meta.titleMusicId).toBe('0');
  });

  it('resolves music prefixes and URLs accurately including fallback for missing bank tracks', () => {
    expect(resolveModMusicPrefix({ meta: { id: 'jyx2-remake' }, jyx2Meta: { assetHeadPrefix: 'head' } })).toBe(
      'musics'
    );
    expect(
      resolveModMusicPrefix({
        meta: { id: 'jyx2-sample-ducheng' },
        jyx2Meta: { assetHeadPrefix: 'sample-head', assetMusicPrefix: 'sample-musics' },
      })
    ).toBe('sample-musics');
    // Legacy local clone without explicit assetMusicPrefix still auto-infers sample-musics
    expect(
      resolveModMusicPrefix({
        meta: { id: 'jyx2-sample-ducheng-local' },
        jyx2Meta: { assetHeadPrefix: 'sample-head' },
      })
    ).toBe('sample-musics');
    expect(
      resolveModMusicPrefix({
        meta: { id: 'xiastart-roguelike' },
        jyx2Meta: { assetHeadPrefix: 'head' },
      })
    ).toBe('roguelike-musics');

    expect(resolveBuiltinMusicUrl('16', 'musics')).toBe('/assets/jyx2/musics/16.mp3');
    expect(resolveBuiltinMusicUrl('19', 'sample-musics')).toBe('/assets/jyx2/sample-musics/19.mp3');
    // SAMPLE does not have 20.mp3 -> gracefully resolves to base JYX2 bank
    expect(resolveBuiltinMusicUrl('20', 'sample-musics')).toBe('/assets/jyx2/musics/20.mp3');
    // Roguelike overrides only 0 & 22 -> other IDs resolve to base JYX2 bank
    expect(resolveBuiltinMusicUrl('0', 'roguelike-musics')).toBe('/assets/jyx2/roguelike-musics/0.mp3');
    expect(resolveBuiltinMusicUrl('22', 'roguelike-musics')).toBe('/assets/jyx2/roguelike-musics/22.mp3');
    expect(resolveBuiltinMusicUrl('5', 'roguelike-musics')).toBe('/assets/jyx2/musics/5.mp3');

    expect(isBuiltinMusicUrl('/assets/jyx2/musics/16.mp3')).toBe(true);
    expect(isBuiltinMusicUrl('/assets/jyx2/sample-musics/19.mp3')).toBe(true);
    expect(isBuiltinMusicUrl('/assets/jyx2/roguelike-musics/0.mp3')).toBe(true);
    expect(isBuiltinMusicUrl('/assets/jyx2/sfx/e01.wav')).toBe(false);
  });

  it('switches audio src cleanly when moving between MODs that share numeric track IDs', () => {
    class MockAudio {
      private _src = '';
      public loop = false;
      public volume = 1;
      public paused = true;
      public onerror: (() => void) | null = null;
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
      }
      getAttribute(attr: string) {
        return attr === 'src' ? this._src : null;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }

    (globalThis as Record<string, unknown>).window = {
      clearInterval: globalThis.clearInterval,
      setInterval: globalThis.setInterval,
    };
    (globalThis as Record<string, unknown>).Audio = MockAudio;

    audioEngine.setMuted(true);

    // 1. Play track 19 in 渡城残魂传
    audioEngine.setMusicPrefix('sample-musics');
    audioEngine.playBgm('19');
    expect(audioEngine.getCurrentBgm()).toBe('19');
    expect(audioEngine.getCurrentBgmSrc()).toBe('/assets/jyx2/sample-musics/19.mp3');

    // 2. Switch to 金庸群侠传: prefix switch invalidates stale numeric track from previous MOD
    audioEngine.setMusicPrefix('musics');
    expect(audioEngine.getCurrentBgm()).toBeNull();

    // 3. Play track 19 (大地图) in 金庸群侠传 -> MUST load /assets/jyx2/musics/19.mp3, not stay on sample-musics
    audioEngine.playBgm('19');
    expect(audioEngine.getCurrentBgm()).toBe('19');
    expect(audioEngine.getCurrentBgmSrc()).toBe('/assets/jyx2/musics/19.mp3');

    // 4. Play track 0 (离开南贤居/胡斐居) -> MUST load authentic JYX2 /assets/jyx2/musics/0.mp3
    audioEngine.playBgm('0');
    expect(audioEngine.getCurrentBgmSrc()).toBe('/assets/jyx2/musics/0.mp3');
  });

  it('persists audio mute, BGM volume, and SFX volume in localStorage across reloads', () => {
    const store = new Map<string, string>();
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;
    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevAudio = (globalThis as Record<string, unknown>).Audio;
    let playCalls = 0;

    class MockAudio {
      public loop = false;
      public volume = 1;
      public paused = true;
      public src = '';
      public onerror: (() => void) | null = null;
      getAttribute(attr: string) {
        return attr === 'src' ? this.src : null;
      }
      play() {
        playCalls++;
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }

    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    (globalThis as Record<string, unknown>).window = {
      location: { search: '' },
      clearInterval: globalThis.clearInterval,
      setInterval: globalThis.setInterval,
    };
    (globalThis as Record<string, unknown>).Audio = MockAudio;

    try {
      audioEngine.reloadSavedSettings();
      expect(audioEngine.isMuted()).toBe(false);

      // User mutes audio & tunes volumes
      audioEngine.setMuted(true);
      audioEngine.setBgmVolume(0.25);
      audioEngine.setSfxVolume(0.8);

      expect(JSON.parse(store.get(AUDIO_SETTINGS_STORAGE_KEY)!)).toEqual({
        muted: true,
        bgmVolume: 0.25,
        sfxVolume: 0.8,
      });
      expect(loadSavedAudioSettings()).toEqual({
        muted: true,
        bgmVolume: 0.25,
        sfxVolume: 0.8,
      });

      // Simulate page refresh: reload from localStorage and attempt to start title BGM
      audioEngine.setMuted(false, { persist: false });
      audioEngine.setBgmVolume(0.9, { persist: false });
      audioEngine.setSfxVolume(0.9, { persist: false });
      audioEngine.reloadSavedSettings();

      expect(audioEngine.isMuted()).toBe(true);
      expect(audioEngine.getBgmVolume()).toBe(0.25);
      expect(audioEngine.getSfxVolume()).toBe(0.8);

      playCalls = 0;
      audioEngine.playBgm('16');
      audioEngine.resumeIfNeeded();
      expect(playCalls).toBe(0);

      // URL ?mute=1 forces mute without overwriting a saved unmuted preference
      audioEngine.setMuted(false);
      ((globalThis as Record<string, unknown>).window as { location: { search: string } }).location.search = '?mute=1';
      audioEngine.reloadSavedSettings();
      expect(audioEngine.isMuted()).toBe(true);
      audioEngine.setBgmVolume(0.35);
      expect(loadSavedAudioSettings().muted).toBe(false);
      expect(loadSavedAudioSettings().bgmVolume).toBe(0.35);
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevStorage;
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).Audio = prevAudio;
    }
  });

  it('crossfades smoothly between BGM tracks instead of hard-cutting and handles mute/rapid switches', () => {
    vi.useFakeTimers();
    const created: MockAudio[] = [];

    class MockAudio {
      public src = '';
      public loop = false;
      public volume = 1;
      public paused = true;
      public onerror: (() => void) | null = null;
      constructor() {
        created.push(this);
      }
      getAttribute(attr: string) {
        return attr === 'src' ? this.src : null;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }

    (globalThis as Record<string, unknown>).window = {
      location: { search: '' },
      clearInterval: globalThis.clearInterval,
      setInterval: globalThis.setInterval,
    };
    (globalThis as Record<string, unknown>).Audio = MockAudio;

    try {
      audioEngine.setMuted(false, { persist: false });
      audioEngine.setBgmVolume(0.5, { persist: false });
      audioEngine.setMusicPrefix('musics');

      // 1. Start track 16 and let initial fade-in complete
      audioEngine.playBgm('16');
      expect(created.length).toBe(1);
      const trackA = created[0];
      expect(trackA.paused).toBe(false);
      expect(trackA.volume).toBe(0);

      vi.advanceTimersByTime(600);
      expect(trackA.volume).toBeCloseTo(0.5, 3);

      // 2. Switch to track 19 -> trackA fades out smoothly while trackB fades in from 0
      audioEngine.playBgm('19');
      expect(created.length).toBe(2);
      const trackB = created[1];
      expect(trackA.paused).toBe(false); // NOT hard-cut!
      expect(trackB.paused).toBe(false);
      expect(trackB.volume).toBe(0);

      // Mid-crossfade (~50%): both tracks audible at equal-power levels
      vi.advanceTimersByTime(DEFAULT_BGM_CROSSFADE_MS / 2);
      expect(trackA.paused).toBe(false);
      expect(trackA.volume).toBeGreaterThan(0.15);
      expect(trackA.volume).toBeLessThan(0.45);
      expect(trackB.volume).toBeGreaterThan(0.15);
      expect(trackB.volume).toBeLessThan(0.45);

      // Finish crossfade: trackA paused at volume 0, trackB steady at 0.5
      vi.advanceTimersByTime(DEFAULT_BGM_CROSSFADE_MS);
      expect(trackA.paused).toBe(true);
      expect(trackA.volume).toBe(0);
      expect(trackB.paused).toBe(false);
      expect(trackB.volume).toBeCloseTo(0.5, 3);

      // 3. Rapid double switch (19 -> 22 -> 0) and immediate mute stops ALL decks
      audioEngine.playBgm('22');
      vi.advanceTimersByTime(200);
      audioEngine.playBgm('0');
      expect(created.length).toBe(4);
      const trackC = created[2];
      const trackD = created[3];
      expect(trackB.paused).toBe(false);
      expect(trackC.paused).toBe(false);
      expect(trackD.paused).toBe(false);

      audioEngine.setMuted(true, { persist: false });
      expect(trackB.paused).toBe(true);
      expect(trackC.paused).toBe(true);
      expect(trackD.paused).toBe(true);
      expect(trackD.volume).toBe(0);
    } finally {
      audioEngine.stopBgm();
      vi.useRealTimers();
    }
  });

  it('hides 3D model-snapshot portraits in dialogue while keeping real illustrated portraits', () => {
    // JYX2 default head bank: 0..75, 109, 111, 112 are hand-drawn bust portraits
    expect(hasIllustratedDialoguePortrait('0', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('59', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('75', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('109', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('111', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('112', 'head')).toBe(true);

    // JYX2 model snapshots & tiny sprites (e.g. 85 泰山弟子, 105 道士, 106 店小二, 114 红星)
    expect(hasIllustratedDialoguePortrait('76', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('85', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('98', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('106', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('110', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('113', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('114', 'head')).toBe(false);

    // Sample-head bank: illustrated portraits allowed, 3D model snapshots filtered out
    expect(hasIllustratedDialoguePortrait('0', 'sample-head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('110', 'sample-head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('1120', 'sample-head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('150', 'sample-head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('1110', 'sample-head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('1170', 'sample-head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('1180', 'sample-head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('1190', 'sample-head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('1195', 'sample-head')).toBe(false);

    // Custom MOD asset URLs remain enabled; empty / procedural fallback keys are excluded
    expect(hasIllustratedDialoguePortrait('assets/portraits/custom.png', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('/custom/hero.webp', 'head')).toBe(true);
    expect(hasIllustratedDialoguePortrait('hero_azure', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait('', 'head')).toBe(false);
    expect(hasIllustratedDialoguePortrait(undefined, 'head')).toBe(false);
  });

  it('resumes iOS Safari interrupted AudioContext and unlocks deferred BGM on touchend and visibilitychange', async () => {
    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const playMock = vi.fn()
      .mockRejectedValueOnce(new Error('Autoplay blocked'))
      .mockResolvedValue(undefined);

    const win = Object.assign(new EventTarget(), {
      location: { search: '' },
      AudioContext: class {
        public state = 'interrupted';
        public resume = resumeMock;
        public createBuffer = () => ({ getChannelData: () => new Float32Array(1) });
      },
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
    });

    const originalDocument = globalThis.document;
    const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' });

    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal(
      'Audio',
      class {
        public src = '';
        public loop = false;
        public volume = 1;
        public paused = true;
        public onerror: unknown = null;
        public preload = '';
        public addEventListener = vi.fn();
        public removeEventListener = vi.fn();
        public play = () => {
          this.paused = false;
          return playMock().catch((err: unknown) => {
            this.paused = true;
            throw err;
          });
        };
        public pause = () => {
          this.paused = true;
        };
      }
    );

    try {
      audioEngine.setMuted(false, { persist: false });
      audioEngine.playBgm('0');
      // Wait for rejected autoplay promise microtasks so armGestureResume() attaches listeners
      await Promise.resolve();
      await Promise.resolve();
      expect(playMock).toHaveBeenCalledTimes(1);
      win.dispatchEvent(new Event('touchend'));
      await Promise.resolve();
      expect(playMock).toHaveBeenCalledTimes(2);

      // Simulate iOS Safari returning from background with an 'interrupted' AudioContext
      const engineInternal = audioEngine as unknown as {
        ctx: { state: string; resume: typeof resumeMock };
      };
      engineInternal.ctx = { state: 'interrupted', resume: resumeMock };
      doc.visibilityState = 'visible';
      doc.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      expect(resumeMock).toHaveBeenCalledTimes(1);

      // Direct resumeIfNeeded() also resumes 'interrupted' AudioContext
      audioEngine.resumeIfNeeded();
      await Promise.resolve();
      expect(resumeMock).toHaveBeenCalledTimes(2);
    } finally {
      audioEngine.stopBgm();
      if (originalDocument === undefined) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        vi.stubGlobal('document', originalDocument);
      }
      vi.unstubAllGlobals();
    }
  });
});
