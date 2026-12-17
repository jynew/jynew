// Hybrid Real MP3/SFX Audio Engine (per-MOD jyx2 OST banks) + Custom MOD Audio + Web Audio Pentatonic Fallback
import type {
  CustomPanelAudioCue,
  ModAudioClipOptions,
  ModAudioSynthStep,
} from '../core/extensions/coreHookTypes';
import { isLocalModAssetPath, resolveModAssetUrlAsync, resolveModAssetUrlSync } from './assetResolver';
import { withBasePath } from '../platform/basePath';

const DEFAULT_MUSIC_PREFIX = 'musics';

/**
 * Known track IDs inside MOD-specific music banks so missing IDs resolve cleanly to
 * the base `/assets/jyx2/musics/<id>.mp3` without triggering HTTP 404 errors.
 */
const BUILTIN_MUSIC_BANK_TRACKS: Record<string, ReadonlySet<string>> = {
  'sample-musics': new Set([
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
    '10', '11', '12', '13', '14', '15', '16', '17', '18', '19',
    '21', '22', '23',
  ]),
  'roguelike-musics': new Set(['0', '22']),
};

export interface ModMusicMetaLike {
  meta?: { id?: string | null } | null;
  jyx2Meta?: {
    assetMusicPrefix?: string | null;
    assetHeadPrefix?: string | null;
  } | null;
}

export function normalizeMusicPrefix(prefix?: string | null): string {
  const cleaned = String(prefix ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  if (!cleaned || /[^a-zA-Z0-9_-]/.test(cleaned)) {
    return DEFAULT_MUSIC_PREFIX;
  }
  return cleaned;
}

export function resolveModMusicPrefix(mod?: ModMusicMetaLike | null): string {
  const explicit = mod?.jyx2Meta?.assetMusicPrefix?.trim();
  if (explicit) {
    return normalizeMusicPrefix(explicit);
  }
  const headPrefix = mod?.jyx2Meta?.assetHeadPrefix?.trim();
  const modId = (mod?.meta?.id ?? '').trim().toLowerCase();
  if (headPrefix === 'sample-head' || modId.startsWith('jyx2-sample')) {
    return 'sample-musics';
  }
  if (headPrefix === 'roguelike-head' || modId.startsWith('xiastart-roguelike')) {
    return 'roguelike-musics';
  }
  return DEFAULT_MUSIC_PREFIX;
}

export function resolveBuiltinMusicUrl(
  trackId: string,
  musicPrefix: string = DEFAULT_MUSIC_PREFIX
): string {
  const id = String(trackId ?? '').trim();
  const prefix = normalizeMusicPrefix(musicPrefix);
  const knownSet = BUILTIN_MUSIC_BANK_TRACKS[prefix];
  if (prefix !== DEFAULT_MUSIC_PREFIX && (!knownSet || knownSet.has(id))) {
    return withBasePath(`/assets/jyx2/${prefix}/${id}.mp3`);
  }
  return withBasePath(`/assets/jyx2/${DEFAULT_MUSIC_PREFIX}/${id}.mp3`);
}

export function isBuiltinMusicUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\/(?:[a-z0-9_-]+-)?musics\//i.test(url);
}

function isDirectAudioSource(raw: string): boolean {
  if (!raw) return false;
  if (/^(https?:|blob:|data:|\/)/i.test(raw)) return true;
  if (isLocalModAssetPath(raw)) return true;
  return /\.(mp3|wav|ogg|m4a)$/i.test(raw);
}

type BgmTrack = 'title' | 'world' | 'village' | 'manor' | 'bamboo' | 'battle' | 'boss' | 'altar';
type SfxKind = 'click' | 'slash' | 'palm' | 'heal' | 'poison' | 'chest' | 'levelup' | 'victory' | 'defeat';

const PENTATONIC: Record<BgmTrack, number[]> = {
  title: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25],
  world: [293.66, 329.63, 392.0, 440.0, 523.25, 587.33],
  village: [261.63, 293.66, 329.63, 392.0, 440.0],
  bamboo: [220.0, 261.63, 293.66, 329.63, 392.0],
  manor: [293.66, 329.63, 440.0, 493.88, 587.33],
  altar: [196.0, 220.0, 261.63, 293.66, 329.63],
  battle: [220.0, 261.63, 293.66, 329.63, 440.0, 523.25],
  boss: [196.0, 220.0, 246.94, 293.66, 329.63, 392.0],
};

export const AUDIO_SETTINGS_STORAGE_KEY = 'jyx3_audio_settings_v1';
const DEFAULT_BGM_VOLUME = 0.45;
const DEFAULT_SFX_VOLUME = 0.6;

export interface PersistedAudioSettings {
  muted?: boolean;
  bgmVolume?: number;
  sfxVolume?: number;
}

function clampVolume(vol: number, fallback: number): number {
  return Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : fallback;
}

export function loadSavedAudioSettings(): PersistedAudioSettings {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: PersistedAudioSettings = {};
    if (typeof parsed.muted === 'boolean') {
      result.muted = parsed.muted;
    }
    if (typeof parsed.bgmVolume === 'number' && Number.isFinite(parsed.bgmVolume)) {
      result.bgmVolume = clampVolume(parsed.bgmVolume, DEFAULT_BGM_VOLUME);
    }
    if (typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)) {
      result.sfxVolume = clampVolume(parsed.sfxVolume, DEFAULT_SFX_VOLUME);
    }
    return result;
  } catch {
    return {};
  }
}

function saveAudioSettings(settings: Required<PersistedAudioSettings>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota or private-mode restriction
  }
}

function detectForcedMute(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const muteParam = params.get('mute') ?? params.get('muted');
    if (params.get('unmute') === '1' || muteParam === '0' || muteParam === 'false') {
      return false;
    }
    if (muteParam === '1' || muteParam === 'true') {
      return true;
    }
  } catch {
    // ignore URLSearchParams parse issues
  }
  if (typeof navigator !== 'undefined' && navigator.webdriver === true) {
    return true;
  }
  return null;
}

class WuxiaAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private previewEl: HTMLAudioElement | null = null;
  private savedMuted = false;
  private muted = false;
  private bgmVolume = DEFAULT_BGM_VOLUME;
  private sfxVolume = DEFAULT_SFX_VOLUME;
  private musicPrefix = DEFAULT_MUSIC_PREFIX;
  private currentTrack: string | null = null;
  private currentTrackKey: string | null = null;
  private timer: number | null = null;
  private step = 0;

  constructor() {
    this.reloadSavedSettings();
  }

  public reloadSavedSettings(): void {
    const saved = loadSavedAudioSettings();
    this.savedMuted = saved.muted ?? false;
    this.bgmVolume = saved.bgmVolume ?? DEFAULT_BGM_VOLUME;
    this.sfxVolume = saved.sfxVolume ?? DEFAULT_SFX_VOLUME;
    const forced = detectForcedMute();
    this.muted = forced !== null ? forced : this.savedMuted;
    if (this.bgmAudio) {
      this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume;
      if (this.muted) {
        this.bgmAudio.pause();
      }
    }
  }

  private persistSettings(): void {
    saveAudioSettings({
      muted: this.savedMuted,
      bgmVolume: this.bgmVolume,
      sfxVolume: this.sfxVolume,
    });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getBgmVolume(): number {
    return this.bgmVolume;
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public setBgmVolume(vol: number, opts?: { persist?: boolean }): void {
    this.bgmVolume = clampVolume(vol, DEFAULT_BGM_VOLUME);
    if (this.bgmAudio) {
      this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume;
    }
    if (opts?.persist !== false) {
      this.persistSettings();
    }
  }

  public setSfxVolume(vol: number, opts?: { persist?: boolean }): void {
    this.sfxVolume = clampVolume(vol, DEFAULT_SFX_VOLUME);
    if (opts?.persist !== false) {
      this.persistSettings();
    }
  }

  public setMuted(muted: boolean, opts?: { persist?: boolean }): void {
    this.muted = muted;
    if (opts?.persist !== false) {
      this.savedMuted = muted;
      this.persistSettings();
    }
    if (this.bgmAudio) {
      this.bgmAudio.volume = muted ? 0 : this.bgmVolume;
      if (muted) {
        this.bgmAudio.pause();
      } else {
        void this.bgmAudio.play().catch(() => {});
      }
    }
    if (muted) {
      this.stopBgmTimer();
      this.stopPreview();
    } else if (this.currentTrack && !/^\d+$/.test(this.currentTrack) && !isDirectAudioSource(this.currentTrack)) {
      this.startBgmTimer(this.currentTrack as BgmTrack);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public getMusicPrefix(): string {
    return this.musicPrefix;
  }

  public setMusicPrefix(prefix?: string | null): void {
    const next = normalizeMusicPrefix(prefix);
    if (next === this.musicPrefix) return;
    this.musicPrefix = next;
    // Invalidate any numeric track from the previous MOD's music bank so switching MODs never leaks OSTs.
    if (this.currentTrack && /^\d+$/.test(this.currentTrack)) {
      this.currentTrack = null;
      this.currentTrackKey = null;
      if (this.bgmAudio) {
        this.bgmAudio.pause();
      }
    }
  }

  public getCurrentBgmSrc(): string | null {
    return this.bgmAudio?.getAttribute('src') ?? this.currentTrackKey;
  }

  public playBgm(track: string): void {
    const id = String(track ?? '').trim();
    if (!id || id === '-1') return;
    const isNumeric = /^\d+$/.test(id);
    const resolvedNumericSrc = isNumeric ? resolveBuiltinMusicUrl(id, this.musicPrefix) : null;
    const trackKey = resolvedNumericSrc ?? id;

    if (this.currentTrackKey === trackKey && (this.bgmAudio || this.timer !== null)) {
      if (this.bgmAudio && this.bgmAudio.paused && !this.muted) {
        void this.bgmAudio.play().catch(() => {});
      }
      return;
    }

    this.currentTrack = id;
    this.currentTrackKey = trackKey;
    this.stopBgmTimer();

    if (typeof window === 'undefined') return;

    // Numeric track ID -> play active MOD's isolated MP3 bank (with graceful base-bank fallback)!
    if (resolvedNumericSrc) {
      if (!this.bgmAudio) {
        this.bgmAudio = new Audio();
        this.bgmAudio.loop = true;
      }
      const fallbackSrc = withBasePath(`/assets/jyx2/${DEFAULT_MUSIC_PREFIX}/${id}.mp3`);
      const audioEl = this.bgmAudio;
      if (resolvedNumericSrc !== fallbackSrc) {
        audioEl.onerror = () => {
          audioEl.onerror = null;
          if (this.currentTrack === id && audioEl.getAttribute('src') === resolvedNumericSrc) {
            this.currentTrackKey = fallbackSrc;
            audioEl.src = fallbackSrc;
            if (!this.muted) {
              void audioEl.play().catch(() => {});
            }
          }
        };
      } else {
        audioEl.onerror = null;
      }
      audioEl.src = resolvedNumericSrc;
      audioEl.volume = this.muted ? 0 : this.bgmVolume;
      if (!this.muted) {
        void audioEl.play().catch(() => {
          // Will start automatically once user interacts
        });
      }
      return;
    }

    // Custom MOD audio file or direct URL
    if (isDirectAudioSource(id)) {
      const playResolved = (src: string) => {
        if (this.currentTrack !== id) return;
        if (!this.bgmAudio) {
          this.bgmAudio = new Audio();
          this.bgmAudio.loop = true;
        }
        this.bgmAudio.onerror = null;
        this.bgmAudio.src = src;
        this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume;
        if (!this.muted) {
          void this.bgmAudio.play().catch(() => {});
        }
      };
      if (isLocalModAssetPath(id)) {
        const syncSrc = resolveModAssetUrlSync(id);
        if (syncSrc && !isLocalModAssetPath(syncSrc)) {
          playResolved(syncSrc);
        } else {
          void resolveModAssetUrlAsync(id).then(playResolved);
        }
      } else {
        playResolved(withBasePath(id));
      }
      return;
    }

    if (this.bgmAudio) {
      this.bgmAudio.pause();
    }
    const normalized = (id in PENTATONIC ? id : 'village') as BgmTrack;
    this.step = 0;
    if (!this.muted) {
      this.startBgmTimer(normalized);
    }
  }

  public resumeIfNeeded(): void {
    if (this.muted) return;
    if (this.bgmAudio && this.bgmAudio.paused && this.bgmAudio.src) {
      void this.bgmAudio.play().catch(() => {});
    }
  }

  public getCurrentBgm(): string | null {
    return this.currentTrack;
  }

  public stopBgm(): void {
    this.currentTrack = null;
    this.currentTrackKey = null;
    this.stopBgmTimer();
    if (this.bgmAudio) {
      this.bgmAudio.onerror = null;
      this.bgmAudio.pause();
    }
  }

  private stopBgmTimer(): void {
    if (this.timer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private startBgmTimer(track: BgmTrack): void {
    this.stopBgmTimer();
    if (typeof window === 'undefined') return;
    const tempoMs = track === 'battle' || track === 'boss' ? 320 : 540;
    this.timer = window.setInterval(() => {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') return;
      const scale = PENTATONIC[track];
      const pattern =
        track === 'battle' || track === 'boss'
          ? [0, 2, 4, 3, 5, 4, 2, 1]
          : [0, 2, 3, 4, 2, 1, 0, 3];
      const noteIdx = pattern[this.step % pattern.length] % scale.length;
      const freq = scale[noteIdx];
      this.pluckNote(ctx, freq, track === 'battle' || track === 'boss' ? 0.25 : 0.48, 0.08 * this.bgmVolume);
      if (this.step % 4 === 0) {
        this.pluckNote(ctx, scale[0] * 0.5, 0.8, 0.05 * this.bgmVolume, 'triangle');
      }
      this.step += 1;
    }, tempoMs);
  }

  private pluckNote(
    ctx: AudioContext,
    freq: number,
    durationSec: number,
    gainPeak: number,
    wave: OscillatorType = 'sine'
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  public playWave(waveIndex: number): void {
    if (this.muted || typeof window === 'undefined') return;
    const audio = new Audio(withBasePath(`/assets/jyx2/sfx/e${String(waveIndex).padStart(2, '0')}.wav`));
    audio.volume = this.sfxVolume;
    void audio.play().catch(() => {
      this.playSfx('slash');
    });
  }

  public playClip(
    relPath: string | undefined,
    delayOrOpts: number | ModAudioClipOptions = 0
  ): void {
    if (!relPath || this.muted || typeof window === 'undefined') return;
    const raw = relPath.trim();
    if (!raw) return;

    const opts: ModAudioClipOptions =
      typeof delayOrOpts === 'number' ? { delay: delayOrOpts } : (delayOrOpts ?? {});
    const delaySec = Math.max(0, Number(opts.delay) || 0);
    const volMul = Math.max(0, Math.min(1.5, opts.volume ?? 1));
    const pitch = Math.max(0.5, Math.min(2, opts.pitch ?? 1));
    const fallbackSynth = opts.fallbackSynth;

    const runFallback = () => {
      if (this.muted) return;
      if (fallbackSynth && fallbackSynth.length > 0) {
        this.playSynth(fallbackSynth, volMul);
      }
    };

    const fire = () => {
      if (this.muted) return;
      const launch = (url: string) => {
        if (this.muted) return;
        if (!url || isLocalModAssetPath(url)) {
          runFallback();
          return;
        }
        const audio = new Audio(url);
        audio.volume = Math.max(0, Math.min(1, this.sfxVolume * volMul));
        if (pitch !== 1) {
          audio.playbackRate = pitch;
        }
        let fellBack = false;
        const onFail = () => {
          if (fellBack) return;
          fellBack = true;
          runFallback();
        };
        audio.onerror = onFail;
        void audio.play().catch(onFail);
      };
      if (isLocalModAssetPath(raw)) {
        const syncUrl = resolveModAssetUrlSync(raw);
        if (syncUrl && !isLocalModAssetPath(syncUrl)) {
          launch(syncUrl);
        } else {
          void resolveModAssetUrlAsync(raw).then((resolved) => {
            if (!resolved || isLocalModAssetPath(resolved)) {
              runFallback();
            } else {
              launch(resolved);
            }
          });
        }
        return;
      }
      if (/^(https?:|blob:|data:|\/)/i.test(raw)) {
        launch(withBasePath(raw));
        return;
      }
      const norm = raw.replace(/^\/+/, '').replace(/\\/g, '/');
      const url = withBasePath(norm.startsWith('assets/') ? `/${norm}` : `/assets/jyx2/sfx/${norm}`);
      launch(url);
    };
    if (delaySec > 0.01) {
      window.setTimeout(fire, Math.round(delaySec * 1000));
    } else {
      fire();
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public playSynth(steps: ModAudioSynthStep[], volume = 1): void {
    if (this.muted || !Array.isArray(steps) || steps.length === 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const baseTime = ctx.currentTime + 0.005;
    const master = Math.max(0, Math.min(1.5, volume)) * this.sfxVolume;
    if (master <= 0.001) return;

    for (const step of steps) {
      if (!step) continue;
      const delay = Math.max(0, Number(step.delay) || 0);
      const dur = Math.max(0.025, Math.min(3.5, Number(step.duration) || 0.22));
      const gainPeak = Math.max(0.001, Math.min(0.65, (Number(step.gain) || 0.22) * master));
      const startAt = baseTime + delay;
      const endAt = startAt + dur;
      const wave = step.wave ?? 'sine';

      if (wave === 'noise' || step.freq <= 0) {
        const src = ctx.createBufferSource();
        src.buffer = this.getNoiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        const f0 = Math.max(80, Number(step.freq) || 1200);
        const f1 = Math.max(80, Number(step.freqEnd) || f0);
        filter.frequency.setValueAtTime(f0, startAt);
        if (f1 !== f0) {
          filter.frequency.exponentialRampToValueAtTime(f1, endAt);
        }
        filter.Q.setValueAtTime(1.4, startAt);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(gainPeak, startAt + Math.min(0.025, dur * 0.25));
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(startAt);
        src.stop(endAt + 0.02);
      } else {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = wave;
        const f0 = Math.max(25, Number(step.freq) || 440);
        osc.frequency.setValueAtTime(f0, startAt);
        if (step.freqEnd && step.freqEnd > 20 && step.freqEnd !== f0) {
          osc.frequency.exponentialRampToValueAtTime(step.freqEnd, endAt);
        }
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.linearRampToValueAtTime(gainPeak, startAt + Math.min(0.018, dur * 0.2));
        gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(endAt + 0.03);
      }
    }
  }

  public playCue(cue: string | CustomPanelAudioCue | undefined): void {
    if (!cue || this.muted) return;
    if (typeof cue === 'string') {
      const trimmed = cue.trim();
      if (!trimmed) return;
      if (isDirectAudioSource(trimmed)) {
        this.playClip(trimmed);
      } else {
        this.playSfx(trimmed);
      }
      return;
    }
    const clip = cue.clip?.trim();
    if (clip) {
      if (isDirectAudioSource(clip)) {
        this.playClip(clip, {
          volume: cue.volume,
          pitch: cue.pitch,
          fallbackSynth: cue.synth,
        });
      } else {
        this.playSfx(clip);
      }
      return;
    }
    if (cue.synth && cue.synth.length > 0) {
      this.playSynth(cue.synth, cue.volume ?? 1);
    }
  }

  public stopPreview(): void {
    if (this.previewEl) {
      this.previewEl.pause();
      this.previewEl.src = '';
      this.previewEl = null;
    }
  }

  public previewAudio(
    source: string | undefined,
    kind: 'bgm' | 'sfx' = 'sfx',
    musicPrefix?: string | null
  ): void {
    this.stopPreview();
    if (!source || this.muted || typeof window === 'undefined') return;
    const raw = source.trim();
    if (!raw || raw === '-1') return;

    const launch = (url: string, fallbackUrl?: string) => {
      if (this.muted || !url) return;
      const el = new Audio(url);
      el.volume = kind === 'bgm' ? this.bgmVolume : this.sfxVolume;
      this.previewEl = el;
      if (fallbackUrl && fallbackUrl !== url) {
        el.onerror = () => {
          el.onerror = null;
          if (this.previewEl === el) {
            el.src = fallbackUrl;
            void el.play().catch(() => {});
          }
        };
      }
      el.addEventListener('ended', () => {
        if (this.previewEl === el) this.previewEl = null;
      });
      void el.play().catch(() => {});
    };

    if (isLocalModAssetPath(raw)) {
      const syncUrl = resolveModAssetUrlSync(raw);
      if (syncUrl && !isLocalModAssetPath(syncUrl)) launch(syncUrl);
      else void resolveModAssetUrlAsync(raw).then((u) => launch(u));
      return;
    }
    if (/^(https?:|blob:|data:|\/)/i.test(raw)) {
      launch(withBasePath(raw));
      return;
    }
    if (kind === 'bgm') {
      if (/^\d+$/.test(raw)) {
        const prefix = musicPrefix ? normalizeMusicPrefix(musicPrefix) : this.musicPrefix;
        const primaryUrl = resolveBuiltinMusicUrl(raw, prefix);
        const fallbackUrl = withBasePath(`/assets/jyx2/${DEFAULT_MUSIC_PREFIX}/${raw}.mp3`);
        launch(primaryUrl, fallbackUrl);
      } else {
        this.playSfx('click');
      }
      return;
    }
    this.playClip(raw, 0);
  }

  public playSfx(kind: SfxKind | string): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const v = this.sfxVolume * 0.22;
    switch (kind) {
      case 'slash':
        this.sweep(ctx, 640, 180, 0.16, v, 'sawtooth');
        break;
      case 'palm':
        this.sweep(ctx, 210, 72, 0.22, v * 1.2, 'triangle');
        break;
      case 'heal':
        this.pluckNote(ctx, 523.25, 0.28, v * 0.8);
        setTimeout(() => this.ctx && this.pluckNote(this.ctx, 659.25, 0.32, v * 0.8), 90);
        break;
      case 'poison':
        this.sweep(ctx, 310, 140, 0.28, v * 0.8, 'square');
        break;
      case 'chest':
      case 'levelup':
        [440, 554.37, 659.25, 880].forEach((f, idx) => {
          setTimeout(() => {
            if (this.ctx) this.pluckNote(this.ctx, f, 0.26, v * 0.85);
          }, idx * 75);
        });
        break;
      case 'victory':
        [392, 440, 523.25, 659.25, 783.99].forEach((f, idx) => {
          setTimeout(() => {
            if (this.ctx) this.pluckNote(this.ctx, f, 0.35, v * 0.9);
          }, idx * 90);
        });
        break;
      case 'defeat':
        [329.63, 293.66, 246.94, 196.0].forEach((f, idx) => {
          setTimeout(() => {
            if (this.ctx) this.pluckNote(this.ctx, f, 0.38, v * 0.9, 'triangle');
          }, idx * 120);
        });
        break;
      case 'click':
      default:
        this.pluckNote(ctx, 587.33, 0.08, v * 0.55);
        break;
    }
  }

  private sweep(
    ctx: AudioContext,
    fromFreq: number,
    toFreq: number,
    durationSec: number,
    gainPeak: number,
    wave: OscillatorType
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(fromFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), now + durationSec);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }
}

export const audioEngine = new WuxiaAudioEngine();
