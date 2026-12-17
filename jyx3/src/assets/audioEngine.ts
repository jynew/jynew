// Hybrid Real MP3/SFX Audio Engine (per-MOD jyx2 OST banks) + Custom MOD Audio + Web Audio Pentatonic Fallback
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

function detectDefaultMuted(): boolean {
  if (typeof window === 'undefined') return false;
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
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}

class WuxiaAudioEngine {
  private ctx: AudioContext | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private previewEl: HTMLAudioElement | null = null;
  private muted = detectDefaultMuted();
  private bgmVolume = 0.45;
  private sfxVolume = 0.6;
  private musicPrefix = DEFAULT_MUSIC_PREFIX;
  private currentTrack: string | null = null;
  private currentTrackKey: string | null = null;
  private timer: number | null = null;
  private step = 0;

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

  public setBgmVolume(vol: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, vol));
    if (this.bgmAudio) {
      this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume;
    }
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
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

  public playClip(relPath: string | undefined, delaySec = 0): void {
    if (!relPath || this.muted || typeof window === 'undefined') return;
    const raw = relPath.trim();
    const fire = () => {
      if (this.muted) return;
      const launch = (url: string) => {
        if (this.muted || !url) return;
        const audio = new Audio(url);
        audio.volume = this.sfxVolume;
        void audio.play().catch(() => {});
      };
      if (isLocalModAssetPath(raw)) {
        const syncUrl = resolveModAssetUrlSync(raw);
        if (syncUrl && !isLocalModAssetPath(syncUrl)) {
          launch(syncUrl);
        } else {
          void resolveModAssetUrlAsync(raw).then(launch);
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
