import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  audioEngine,
  isBuiltinMusicUrl,
  loadSavedAudioSettings,
  resolveBuiltinMusicUrl,
  resolveModMusicPrefix,
} from '../../assets/audioEngine';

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
});
