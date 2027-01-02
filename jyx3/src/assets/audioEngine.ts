// Hybrid Real MP3/SFX Audio Engine (per-MOD jyx2 OST banks) + Custom MOD Audio + Web Audio Pentatonic Fallback
import type {
  CustomPanelAudioCue,
  ModAudioClipOptions,
  ModAudioSynthStep,
} from '../core/extensions/coreHookTypes';
import {
  hasRuntimeAssetResolvers,
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
  subscribeRuntimeAssetContext,
} from './assetResolver';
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
export const DEFAULT_BGM_CROSSFADE_MS = 1200;
const INITIAL_BGM_FADE_IN_MS = 500;
const BGM_FADE_TICK_MS = 25;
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

/** `true` when audio is forced off for this page (`?mute=1`, automated browsers). */
export function isForcedAudioMute(): boolean {
  return detectForcedMute() === true;
}

function isContextSuspendedOrInterrupted(ctx: AudioContext): boolean {
  const state = ctx.state as string;
  return state === 'suspended' || state === 'interrupted';
}

class WuxiaAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmCleanupMap = new WeakMap<HTMLAudioElement, () => void>();
  private bgmRequestSeq = 0;
  private pendingBgmSeq: number | null = null;
  private resolvedBgmSrc: string | null = null;
  private voiceRequestSeq = 0;
  private previewRequestSeq = 0;
  private bgmFadeGain = 1;
  private bgmFadeIn: { startTime: number; durationMs: number; fromGain: number } | null = null;
  private fadingOutBgms: Array<{
    el: HTMLAudioElement;
    startGain: number;
    currentGain: number;
    startTime: number;
    durationMs: number;
  }> = [];
  private fadeTimer: number | null = null;
  private previewEl: HTMLAudioElement | null = null;
  private voiceEl: HTMLAudioElement | null = null;
  private voiceVolMul = 1;
  private ambientTracks = new Map<
    string,
    { el: HTMLAudioElement | null; raw: string; volMul: number; loop: boolean; token: number }
  >();
  private nextAmbientToken = 1;
  private savedMuted = false;
  private muted = false;
  private bgmVolume = DEFAULT_BGM_VOLUME;
  private sfxVolume = DEFAULT_SFX_VOLUME;
  private musicPrefix = DEFAULT_MUSIC_PREFIX;
  private currentTrack: string | null = null;
  private currentTrackKey: string | null = null;
  private timer: number | null = null;
  private step = 0;
  /** Last start time (ms) per clip URL, to drop identical clips started together. */
  private recentClipAt = new Map<string, number>();
  /** Clips currently playing (HTMLAudioElement voices). */
  private liveClips = 0;
  private gestureResumeArmed = false;
  private visibilityListenerArmed = false;

  constructor() {
    this.reloadSavedSettings();
    if (typeof window !== 'undefined') {
      subscribeRuntimeAssetContext(() => {
        if (this.currentTrack && isLocalModAssetPath(this.currentTrack) && !this.resolvedBgmSrc) {
          this.playBgm(this.currentTrack);
        }
        for (const [channel, entry] of Array.from(this.ambientTracks.entries())) {
          if (entry.raw && isLocalModAssetPath(entry.raw) && !entry.el) {
            this.playAmbient(entry.raw, { channel, volume: entry.volMul, loop: entry.loop });
          }
        }
      });
    }
  }

  private applyActiveBgmVolumes(): void {
    if (this.bgmAudio) {
      this.bgmAudio.volume = this.muted ? 0 : clampVolume(this.bgmVolume * this.bgmFadeGain, 0);
    }
    for (const entry of this.fadingOutBgms) {
      entry.el.volume = this.muted ? 0 : clampVolume(this.bgmVolume * entry.currentGain, 0);
    }
  }

  private stopFadeLoop(): void {
    if (this.fadeTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private disposeBgmElement(el: HTMLAudioElement | null): void {
    if (!el) return;
    const cleanup = this.bgmCleanupMap.get(el);
    if (cleanup) {
      cleanup();
      this.bgmCleanupMap.delete(el);
    }
    el.onerror = null;
    try {
      el.volume = 0;
      el.pause();
      if (typeof el.removeAttribute === 'function') {
        el.removeAttribute('src');
      } else {
        el.src = '';
      }
      if (typeof el.load === 'function') {
        el.load();
      }
    } catch {
      // ignore mock/restricted media element teardown errors
    }
  }

  private clearAllFadingOutBgms(): void {
    for (const entry of this.fadingOutBgms) {
      this.disposeBgmElement(entry.el);
    }
    this.fadingOutBgms = [];
  }

  private ensureFadeLoop(): void {
    if (this.fadeTimer !== null || typeof window === 'undefined') return;
    this.fadeTimer = window.setInterval(() => {
      this.tickBgmFade();
    }, BGM_FADE_TICK_MS);
  }

  private enqueueFadeOut(el: HTMLAudioElement, startGain: number, durationMs: number): void {
    el.onerror = null;
    if (this.muted || this.mediaPauseCount > 0 || el.paused || startGain <= 0.001 || durationMs <= 0) {
      this.disposeBgmElement(el);
      return;
    }
    this.fadingOutBgms.push({
      el,
      startGain,
      currentGain: startGain,
      startTime: Date.now(),
      durationMs,
    });
    this.ensureFadeLoop();
  }

  private startFadeIn(durationMs: number, fromGain = 0): void {
    if (this.muted || durationMs <= 0) {
      this.bgmFadeGain = 1;
      this.bgmFadeIn = null;
      this.applyActiveBgmVolumes();
      return;
    }
    this.bgmFadeGain = clampVolume(fromGain, 0);
    this.bgmFadeIn = {
      startTime: Date.now(),
      durationMs,
      fromGain: this.bgmFadeGain,
    };
    this.applyActiveBgmVolumes();
    this.ensureFadeLoop();
  }

  private tickBgmFade(): void {
    const now = Date.now();

    if (this.bgmFadeIn) {
      const elapsed = Math.max(0, now - this.bgmFadeIn.startTime);
      const t = Math.min(1, elapsed / Math.max(1, this.bgmFadeIn.durationMs));
      const eased = Math.sin(t * Math.PI * 0.5);
      this.bgmFadeGain = this.bgmFadeIn.fromGain + (1 - this.bgmFadeIn.fromGain) * eased;
      if (t >= 1) {
        this.bgmFadeGain = 1;
        this.bgmFadeIn = null;
      }
      if (this.bgmAudio) {
        this.bgmAudio.volume = this.muted ? 0 : clampVolume(this.bgmVolume * this.bgmFadeGain, 0);
      }
    }

    if (this.fadingOutBgms.length > 0) {
      const remaining: typeof this.fadingOutBgms = [];
      for (const entry of this.fadingOutBgms) {
        const elapsed = Math.max(0, now - entry.startTime);
        const t = Math.min(1, elapsed / Math.max(1, entry.durationMs));
        const eased = Math.cos(t * Math.PI * 0.5);
        entry.currentGain = entry.startGain * eased;
        if (t >= 1 || entry.currentGain <= 0.001) {
          this.disposeBgmElement(entry.el);
        } else {
          entry.el.volume = this.muted ? 0 : clampVolume(this.bgmVolume * entry.currentGain, 0);
          remaining.push(entry);
        }
      }
      this.fadingOutBgms = remaining;
    }

    if (!this.bgmFadeIn && this.fadingOutBgms.length === 0) {
      this.stopFadeLoop();
    }
  }

  private transitionToAudioTrack(
    src: string,
    opts?: {
      fallbackSrc?: string;
      trackId?: string;
      fadeMs?: number;
      hadPreviousTrack?: boolean;
    }
  ): void {
    // Enforce strict single-active-BGM invariant: immediately stop & dispose any previous deck
    // and fading decks so two BGM tracks can NEVER play concurrently (even under main-thread stalls,
    // rapid scene switches, or iOS Safari read-only volume).
    const fadeMs = opts?.fadeMs ?? INITIAL_BGM_FADE_IN_MS;
    this.stopFadeLoop();
    this.clearAllFadingOutBgms();
    this.disposeBgmElement(this.bgmAudio);
    this.bgmAudio = null;

    const nextEl = new Audio();
    nextEl.loop = true;
    this.bgmAudio = nextEl;
    this.resolvedBgmSrc = src;

    if (opts?.fallbackSrc && opts.fallbackSrc !== src) {
      const fallbackSrc = opts.fallbackSrc;
      const trackId = opts.trackId;
      nextEl.onerror = () => {
        nextEl.onerror = null;
        if (
          this.bgmAudio === nextEl &&
          (!trackId || this.currentTrack === trackId) &&
          nextEl.getAttribute('src') === src
        ) {
          // Preserve canonical `this.currentTrackKey` so subsequent playBgm(id) still deduplicates.
          this.resolvedBgmSrc = fallbackSrc;
          nextEl.src = fallbackSrc;
          if (this.currentTrack !== null && !this.muted && this.mediaPauseCount === 0) {
            void nextEl.play().catch(() => {});
          }
        }
      };
    } else {
      nextEl.onerror = null;
    }

    this.watchBgmElement(nextEl);
    nextEl.src = src;
    if (this.muted || this.mediaPauseCount > 0) {
      this.bgmFadeGain = 1;
      this.bgmFadeIn = null;
      nextEl.volume = 0;
      return;
    }

    if (fadeMs > 0) {
      this.startFadeIn(fadeMs, 0);
    } else {
      this.bgmFadeGain = 1;
      this.bgmFadeIn = null;
      nextEl.volume = this.bgmVolume;
    }
    void nextEl.play().catch(() => this.armGestureResume());
  }

  /** True while `el` is the BGM the engine wants playing (not muted, stopped or paused for media). */
  private wantsBgmPlaying(el: HTMLAudioElement): boolean {
    return this.bgmAudio === el && !this.muted && this.mediaPauseCount === 0 && this.currentTrack !== null;
  }

  /**
   * Restarts the BGM when the browser stops it behind the engine's back (a decode / network error
   * on a loop wrap, a stall, the media session pausing it). Without this the music stayed silent
   * for the rest of the battle. Pauses the engine asks for (stop, mute, media) are left alone.
   */
  private watchBgmElement(el: HTMLAudioElement): void {
    let retries = 0;
    let disposed = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const schedule = (ms: number) => {
      if (disposed) return;
      const id = setTimeout(() => {
        timers.delete(id);
        if (!disposed) recover();
      }, ms);
      timers.add(id);
    };
    const recover = () => {
      if (disposed || !this.wantsBgmPlaying(el) || !el.paused || retries >= 5) return;
      retries += 1;
      if (el.error) {
        const src = el.getAttribute('src');
        if (src) el.src = src;
      }
      void el.play().catch(() => this.armGestureResume());
    };
    const onPlaying = () => {
      retries = 0;
    };
    const onPause = () => schedule(250);
    const onError = () => schedule(500);
    const onStalled = () => schedule(1500);
    el.addEventListener?.('playing', onPlaying);
    el.addEventListener?.('pause', onPause);
    el.addEventListener?.('error', onError);
    el.addEventListener?.('stalled', onStalled);
    this.bgmCleanupMap.set(el, () => {
      disposed = true;
      for (const id of timers) clearTimeout(id);
      timers.clear();
      el.removeEventListener?.('playing', onPlaying);
      el.removeEventListener?.('pause', onPause);
      el.removeEventListener?.('error', onError);
      el.removeEventListener?.('stalled', onStalled);
    });
  }

  private ensureVisibilityListener(): void {
    if (this.visibilityListenerArmed || typeof document === 'undefined' || !document.addEventListener) return;
    this.visibilityListenerArmed = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.resumeIfNeeded();
      }
    });
  }

  /** Autoplay was refused: start the BGM on the next touch, click, or key press. */
  private armGestureResume(): void {
    if (this.gestureResumeArmed || typeof window === 'undefined') return;
    this.gestureResumeArmed = true;
    this.ensureVisibilityListener();
    const events = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
    const resume = () => {
      this.gestureResumeArmed = false;
      for (const ev of events) window.removeEventListener(ev, resume, true);
      this.resumeIfNeeded();
    };
    for (const ev of events) window.addEventListener(ev, resume, true);
  }

  /**
   * Admits one clip voice. The same file started again within 50 ms is dropped (an area hit would
   * otherwise stack identical clips into a clipped roar), and at most 12 clips play at once.
   */
  private admitClip(url: string): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = this.recentClipAt.get(url);
    if (last !== undefined && now - last < 50) return false;
    if (this.liveClips >= 12) return false;
    this.recentClipAt.set(url, now);
    if (this.recentClipAt.size > 64) {
      for (const [k, t] of this.recentClipAt) if (now - t > 1000) this.recentClipAt.delete(k);
    }
    return true;
  }

  /** Plays one clip voice and keeps the live-voice count. */
  private startClipVoice(audio: HTMLAudioElement, onFail: () => void): void {
    this.liveClips += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.liveClips = Math.max(0, this.liveClips - 1);
    };
    audio.addEventListener?.('ended', release);
    audio.addEventListener?.('error', release);
    // Safety net when neither event fires (element dropped by the browser).
    setTimeout(release, 15000);
    void audio.play().catch(() => {
      release();
      onFail();
    });
  }

  public reloadSavedSettings(): void {
    const saved = loadSavedAudioSettings();
    this.savedMuted = saved.muted ?? false;
    this.bgmVolume = saved.bgmVolume ?? DEFAULT_BGM_VOLUME;
    this.sfxVolume = saved.sfxVolume ?? DEFAULT_SFX_VOLUME;
    const forced = detectForcedMute();
    this.muted = forced !== null ? forced : this.savedMuted;
    if (this.muted) {
      this.stopFadeLoop();
      this.bgmFadeIn = null;
      this.clearAllFadingOutBgms();
      if (this.bgmAudio) {
        this.bgmAudio.volume = 0;
        this.bgmAudio.pause();
      }
    } else {
      this.applyActiveBgmVolumes();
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
    this.ensureVisibilityListener();
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (isContextSuspendedOrInterrupted(this.ctx)) {
      void this.ctx.resume().catch(() => this.armGestureResume());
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
    this.applyActiveBgmVolumes();
    if (opts?.persist !== false) {
      this.persistSettings();
    }
  }

  public setSfxVolume(vol: number, opts?: { persist?: boolean }): void {
    this.sfxVolume = clampVolume(vol, DEFAULT_SFX_VOLUME);
    if (this.voiceEl) {
      this.voiceEl.volume = this.muted ? 0 : Math.max(0, Math.min(1, this.sfxVolume * this.voiceVolMul));
    }
    for (const track of this.ambientTracks.values()) {
      if (track.el) {
        track.el.volume = this.muted ? 0 : Math.max(0, Math.min(1, this.sfxVolume * track.volMul));
      }
    }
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
    if (muted) {
      this.stopFadeLoop();
      this.bgmFadeIn = null;
      this.clearAllFadingOutBgms();
      if (this.bgmAudio) {
        this.bgmAudio.volume = 0;
        this.bgmAudio.pause();
      }
      this.stopBgmTimer();
      this.stopPreview();
      this.stopVoice();
      for (const track of this.ambientTracks.values()) {
        if (track.el) {
          track.el.volume = 0;
          track.el.pause();
        }
      }
    } else {
      if (this.currentTrack !== null && this.mediaPauseCount === 0) {
        if (this.bgmAudio) {
          this.startFadeIn(INITIAL_BGM_FADE_IN_MS, 0);
          void this.bgmAudio.play().catch(() => {});
        } else if (!/^\d+$/.test(this.currentTrack) && !isDirectAudioSource(this.currentTrack)) {
          this.startFadeIn(INITIAL_BGM_FADE_IN_MS, 0);
          this.startBgmTimer(this.currentTrack as BgmTrack);
        }
      }
      for (const [channel, track] of Array.from(this.ambientTracks.entries())) {
        if (track.el) {
          track.el.volume = Math.max(0, Math.min(1, this.sfxVolume * track.volMul));
          void track.el.play().catch(() => {});
        } else {
          this.playAmbient(track.raw, { channel, volume: track.volMul, loop: track.loop });
        }
      }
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
      this.bgmRequestSeq++;
      this.pendingBgmSeq = null;
      this.currentTrack = null;
      this.currentTrackKey = null;
      this.resolvedBgmSrc = null;
      this.stopFadeLoop();
      this.clearAllFadingOutBgms();
      this.disposeBgmElement(this.bgmAudio);
      this.bgmAudio = null;
      this.bgmFadeIn = null;
      this.bgmFadeGain = 1;
    }
  }

  public getCurrentBgmSrc(): string | null {
    return this.resolvedBgmSrc ?? this.bgmAudio?.getAttribute('src') ?? this.currentTrackKey;
  }

  public playBgm(track: string, opts?: { fadeMs?: number }): void {
    const id = String(track ?? '').trim();
    if (!id || id === '-1') return;
    const isNumeric = /^\d+$/.test(id);
    const resolvedNumericSrc = isNumeric ? resolveBuiltinMusicUrl(id, this.musicPrefix) : null;
    const trackKey = resolvedNumericSrc ?? id;

    if (
      this.currentTrackKey === trackKey &&
      (this.bgmAudio || this.timer !== null || this.pendingBgmSeq === this.bgmRequestSeq)
    ) {
      if (this.bgmAudio && this.bgmAudio.paused && !this.muted && this.mediaPauseCount === 0) {
        this.startFadeIn(opts?.fadeMs ?? INITIAL_BGM_FADE_IN_MS, 0);
        void this.bgmAudio.play().catch(() => {});
      }
      return;
    }

    const hadPreviousTrack = this.currentTrack !== null || this.timer !== null;
    const reqSeq = ++this.bgmRequestSeq;
    this.pendingBgmSeq = null;
    this.currentTrack = id;
    this.currentTrackKey = trackKey;
    this.resolvedBgmSrc = null;
    // Immediately tear down previous deck/fades/timer so nothing overlaps while a new track resolves.
    this.stopBgmTimer();
    this.stopFadeLoop();
    this.clearAllFadingOutBgms();
    this.disposeBgmElement(this.bgmAudio);
    this.bgmAudio = null;
    this.bgmFadeIn = null;

    if (typeof window === 'undefined') return;

    // Numeric track ID -> play active MOD's isolated MP3 bank (with graceful base-bank fallback)
    if (resolvedNumericSrc) {
      const fallbackSrc = withBasePath(`/assets/jyx2/${DEFAULT_MUSIC_PREFIX}/${id}.mp3`);
      this.transitionToAudioTrack(resolvedNumericSrc, {
        fallbackSrc,
        trackId: id,
        fadeMs: opts?.fadeMs,
        hadPreviousTrack,
      });
      return;
    }

    // Custom MOD audio file or direct URL (guarded by monotonic request token against async races)
    if (isDirectAudioSource(id)) {
      const playResolved = (src: string) => {
        if (reqSeq !== this.bgmRequestSeq || this.currentTrack !== id) return;
        this.pendingBgmSeq = null;
        if (!src || isLocalModAssetPath(src)) return;
        this.transitionToAudioTrack(src, {
          trackId: id,
          fadeMs: opts?.fadeMs,
          hadPreviousTrack,
        });
      };
      if (isLocalModAssetPath(id)) {
        const syncSrc = resolveModAssetUrlSync(id);
        if (syncSrc && !isLocalModAssetPath(syncSrc)) {
          playResolved(syncSrc);
        } else {
          this.pendingBgmSeq = reqSeq;
          void resolveModAssetUrlAsync(id)
            .then(playResolved)
            .catch(() => {
              if (this.pendingBgmSeq === reqSeq) this.pendingBgmSeq = null;
            });
        }
      } else {
        playResolved(withBasePath(id));
      }
      return;
    }

    const normalized = (id in PENTATONIC ? id : 'village') as BgmTrack;
    this.step = 0;
    if (!this.muted && this.mediaPauseCount === 0) {
      this.startFadeIn(opts?.fadeMs ?? INITIAL_BGM_FADE_IN_MS, 0);
      this.startBgmTimer(normalized);
    }
  }

  private mediaPauseCount = 0;

  /**
   * Pauses the background music while fullscreen media (MOD videos) plays. Returns a release
   * function; the music resumes once every holder released it. Safe to call release twice.
   */
  public pauseBgmForMedia(): () => void {
    this.mediaPauseCount++;
    this.stopFadeLoop();
    this.clearAllFadingOutBgms();
    this.stopBgmTimer();
    this.bgmAudio?.pause();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.mediaPauseCount = Math.max(0, this.mediaPauseCount - 1);
      if (this.mediaPauseCount > 0 || this.muted || this.currentTrack === null) return;
      if (this.bgmAudio && this.bgmAudio.src) {
        this.startFadeIn(INITIAL_BGM_FADE_IN_MS, 0);
        void this.bgmAudio.play().catch(() => {});
      } else if (!/^\d+$/.test(this.currentTrack) && !isDirectAudioSource(this.currentTrack)) {
        this.startFadeIn(INITIAL_BGM_FADE_IN_MS, 0);
        this.startBgmTimer(this.currentTrack as BgmTrack);
      }
    };
  }

  public resumeIfNeeded(): void {
    if (this.muted || this.mediaPauseCount > 0 || this.currentTrack === null) return;
    this.ensureVisibilityListener();
    if (this.ctx && isContextSuspendedOrInterrupted(this.ctx)) {
      void this.ctx.resume().catch(() => this.armGestureResume());
    }
    if (this.bgmAudio && this.bgmAudio.paused && this.bgmAudio.src) {
      this.startFadeIn(INITIAL_BGM_FADE_IN_MS, 0);
      void this.bgmAudio.play().catch(() => {});
    }
  }

  public getCurrentBgm(): string | null {
    return this.currentTrack;
  }

  public stopBgm(opts?: { fadeMs?: number }): void {
    this.bgmRequestSeq++;
    this.pendingBgmSeq = null;
    this.currentTrack = null;
    this.currentTrackKey = null;
    this.resolvedBgmSrc = null;
    this.stopBgmTimer();
    const fadeMs = opts?.fadeMs ?? 0;
    if (fadeMs > 0 && !this.muted && this.bgmAudio && !this.bgmAudio.paused) {
      const prev = this.bgmAudio;
      const prevGain = this.bgmFadeGain;
      this.bgmAudio = null;
      this.bgmFadeIn = null;
      this.bgmFadeGain = 1;
      this.enqueueFadeOut(prev, prevGain, fadeMs);
      return;
    }
    this.stopFadeLoop();
    this.bgmFadeIn = null;
    this.bgmFadeGain = 1;
    this.clearAllFadingOutBgms();
    this.disposeBgmElement(this.bgmAudio);
    this.bgmAudio = null;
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
      const effectiveBgm = this.bgmVolume * this.bgmFadeGain;
      if (effectiveBgm > 0.001) {
        this.pluckNote(ctx, freq, track === 'battle' || track === 'boss' ? 0.25 : 0.48, 0.08 * effectiveBgm);
        if (this.step % 4 === 0) {
          this.pluckNote(ctx, scale[0] * 0.5, 0.8, 0.05 * effectiveBgm, 'triangle');
        }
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
    const raw = String(Math.trunc(waveIndex));
    const padded = raw.padStart(2, '0');
    const localCandidates = [
      `assets/sound/e${raw}.mp3`,
      `assets/sound/e${raw}.wav`,
      `assets/musics/e${raw}.mp3`,
      `assets/musics/e${raw}.wav`,
      ...(raw !== padded
        ? [
            `assets/sound/e${padded}.mp3`,
            `assets/sound/e${padded}.wav`,
            `assets/musics/e${padded}.mp3`,
            `assets/musics/e${padded}.wav`,
          ]
        : []),
    ];
    const builtinUrl = withBasePath(`/assets/jyx2/sfx/e${padded}.wav`);
    const playBuiltin = () => {
      if (this.muted || typeof Audio === 'undefined' || !this.admitClip(builtinUrl)) return;
      const audio = new Audio(builtinUrl);
      audio.volume = this.sfxVolume;
      this.startClipVoice(audio, () => this.playSfx('slash'));
    };

    if (!hasRuntimeAssetResolvers()) {
      playBuiltin();
      return;
    }

    const tryCandidate = (idx: number) => {
      if (this.muted || typeof Audio === 'undefined') return;
      if (idx >= localCandidates.length) {
        playBuiltin();
        return;
      }
      const rel = localCandidates[idx];
      const launch = (url: string) => {
        if (this.muted || typeof Audio === 'undefined') return;
        if (!url || isLocalModAssetPath(url)) {
          tryCandidate(idx + 1);
          return;
        }
        if (!this.admitClip(url)) return;
        const audio = new Audio(url);
        audio.volume = this.sfxVolume;
        this.startClipVoice(audio, () => tryCandidate(idx + 1));
      };
      const syncUrl = resolveModAssetUrlSync(rel);
      if (syncUrl && !isLocalModAssetPath(syncUrl)) {
        launch(syncUrl);
        return;
      }
      void resolveModAssetUrlAsync(rel).then(launch, () => tryCandidate(idx + 1));
    };

    tryCandidate(0);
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
        if (!this.admitClip(url)) return;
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
        this.startClipVoice(audio, onFail);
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

  /** Stops the active single-channel voice track (if any). */
  public stopVoice(): void {
    this.voiceRequestSeq++;
    if (!this.voiceEl) return;
    try {
      this.voiceEl.pause();
      this.voiceEl.src = '';
    } catch {
      // ignore
    }
    this.voiceEl = null;
  }

  /**
   * Plays a single-channel voice clip (supports `pack://`, `assets/...`, and URLs).
   * Replaces any previously playing voice track and does not impose the 15s short-SFX cap.
   */
  public playVoice(relPath: string | undefined, opts: { volume?: number } = {}): void {
    this.stopVoice();
    if (!relPath || this.muted || typeof window === 'undefined') return;
    const raw = relPath.trim();
    if (!raw) return;
    const reqSeq = this.voiceRequestSeq;
    const volMul = Math.max(0, Math.min(1.5, opts.volume ?? 1));
    this.voiceVolMul = volMul;

    const start = (url: string) => {
      if (reqSeq !== this.voiceRequestSeq || this.muted || !url || isLocalModAssetPath(url)) return;
      this.voiceVolMul = volMul;
      const audio = new Audio(url);
      audio.volume = Math.max(0, Math.min(1, this.sfxVolume * volMul));
      this.voiceEl = audio;
      audio.onended = () => {
        if (this.voiceEl === audio) this.voiceEl = null;
      };
      audio.onerror = () => {
        if (this.voiceEl === audio) this.voiceEl = null;
      };
      void audio.play().catch(() => {
        if (this.voiceEl === audio) this.voiceEl = null;
      });
    };

    if (isLocalModAssetPath(raw)) {
      const syncUrl = resolveModAssetUrlSync(raw);
      if (syncUrl && !isLocalModAssetPath(syncUrl)) {
        start(syncUrl);
      } else {
        void resolveModAssetUrlAsync(raw)
          .then((resolved) => {
            if (resolved && !isLocalModAssetPath(resolved)) start(resolved);
          })
          .catch(() => {});
      }
      return;
    }
    if (/^(https?:|blob:|data:|jyx3mod:|\/)/i.test(raw)) {
      start(withBasePath(raw));
      return;
    }
    start(withBasePath(`/assets/${raw.replace(/^\/+/, '')}`));
  }

  /** Stops one ambient channel (or all channels when `channel` is omitted). */
  public stopAmbient(channel?: string): void {
    const targets = channel ? [channel] : Array.from(this.ambientTracks.keys());
    for (const ch of targets) {
      const entry = this.ambientTracks.get(ch);
      if (!entry) continue;
      this.ambientTracks.delete(ch);
      if (entry.el) {
        try {
          entry.el.pause();
          entry.el.src = '';
        } catch {
          // ignore
        }
      }
    }
  }

  /**
   * Plays an independent ambient audio channel (e.g. weather wind/rain, night chimes, festival fireworks).
   * Supports `pack://`, `assets/...`, and URLs; defaults to `loop: true` and `channel: 'default'`.
   */
  public playAmbient(
    relPath: string | undefined,
    opts: { channel?: string; volume?: number; loop?: boolean } = {}
  ): void {
    const channel = (opts.channel?.trim() || 'default').slice(0, 64);
    const raw = (relPath ?? '').trim();
    if (!raw) {
      this.stopAmbient(channel);
      return;
    }
    const volMul = Math.max(0, Math.min(1.5, opts.volume ?? 0.7));
    const loop = opts.loop !== false;

    const existing = this.ambientTracks.get(channel);
    if (existing && existing.raw === raw && existing.el) {
      existing.volMul = volMul;
      existing.loop = loop;
      existing.el.loop = loop;
      existing.el.volume = this.muted ? 0 : Math.max(0, Math.min(1, this.sfxVolume * volMul));
      if (!this.muted && existing.el.paused) {
        void existing.el.play().catch(() => {});
      }
      return;
    }

    this.stopAmbient(channel);
    const token = this.nextAmbientToken++;
    const entry: { el: HTMLAudioElement | null; raw: string; volMul: number; loop: boolean; token: number } = {
      el: null,
      raw,
      volMul,
      loop,
      token,
    };
    this.ambientTracks.set(channel, entry);
    if (this.muted || typeof window === 'undefined') return;

    const start = (url: string) => {
      const cur = this.ambientTracks.get(channel);
      if (!cur || cur.token !== token || this.muted || !url || isLocalModAssetPath(url)) return;
      const audio = new Audio(url);
      audio.loop = cur.loop;
      audio.volume = Math.max(0, Math.min(1, this.sfxVolume * cur.volMul));
      cur.el = audio;
      audio.onended = () => {
        if (!audio.loop && this.ambientTracks.get(channel)?.token === token) {
          this.ambientTracks.delete(channel);
        }
      };
      audio.onerror = () => {
        if (this.ambientTracks.get(channel)?.token === token) {
          this.ambientTracks.delete(channel);
        }
      };
      void audio.play().catch(() => {});
    };

    if (isLocalModAssetPath(raw)) {
      const syncUrl = resolveModAssetUrlSync(raw);
      if (syncUrl && !isLocalModAssetPath(syncUrl)) {
        start(syncUrl);
      } else {
        void resolveModAssetUrlAsync(raw).then((resolved) => {
          if (resolved && !isLocalModAssetPath(resolved)) start(resolved);
        });
      }
      return;
    }
    if (/^(https?:|blob:|data:|jyx3mod:|\/)/i.test(raw)) {
      start(withBasePath(raw));
      return;
    }
    start(withBasePath(`/assets/${raw.replace(/^\/+/, '')}`));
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
    this.previewRequestSeq++;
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
    const reqSeq = this.previewRequestSeq;

    const launch = (url: string, fallbackUrl?: string) => {
      if (reqSeq !== this.previewRequestSeq || this.muted || !url) return;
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
      else void resolveModAssetUrlAsync(raw).then((u) => launch(u)).catch(() => {});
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
