import { create } from 'zustand';
import { audioEngine, isForcedAudioMute } from '../assets/audioEngine';
import type { ModVideoOptions, ModVideoOutcome } from '../core/extensions/coreHookTypes';

/** Fullscreen MOD video currently shown by `VideoOverlay` (`sdk.media.playVideo`, `ctx.playVideo`). */
export interface ActiveModVideo {
  id: number;
  path: string;
  skippable: boolean;
  muted: boolean;
  volume: number;
  fit: 'contain' | 'cover';
  skipLockMs: number;
}

interface MediaState {
  activeVideo: ActiveModVideo | null;
}

export const useMediaStore = create<MediaState>(() => ({ activeVideo: null }));

let videoSeq = 0;
let overlayMounts = 0;
const pending = new Map<number, { resolve: (o: ModVideoOutcome) => void; releaseBgm?: () => void }>();

/** Called by each mounted `VideoOverlay`; videos fail fast with `'error'` when none is mounted. */
export function registerVideoOverlay(): () => void {
  overlayMounts++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    overlayMounts = Math.max(0, overlayMounts - 1);
    if (overlayMounts === 0) {
      // Defer so a StrictMode remount or a title → game handover can pick the video up.
      queueMicrotask(() => {
        const active = useMediaStore.getState().activeVideo;
        if (overlayMounts === 0 && active) finishModVideo(active.id, 'error');
      });
    }
  };
}

/** Settles a video's promise and hides it. Ignores stale ids. */
export function finishModVideo(id: number, outcome: ModVideoOutcome): void {
  const entry = pending.get(id);
  if (!entry) return;
  pending.delete(id);
  entry.releaseBgm?.();
  if (useMediaStore.getState().activeVideo?.id === id) useMediaStore.setState({ activeVideo: null });
  entry.resolve(outcome);
}

/** Plays a fullscreen video; a newer video replaces (skips) the current one. */
export function playModVideo(path: string, opts: ModVideoOptions = {}): Promise<ModVideoOutcome> {
  const src = String(path ?? '').trim();
  if (!src || overlayMounts <= 0) return Promise.resolve('error');
  const current = useMediaStore.getState().activeVideo;
  if (current) finishModVideo(current.id, 'skipped');
  const id = ++videoSeq;
  const volumeOpt = Number(opts.volume);
  const skipLockOpt = opts.skipLockMs !== undefined ? Number(opts.skipLockMs) : NaN;
  const skipLockMs = Number.isFinite(skipLockOpt) ? Math.max(0, skipLockOpt) : 2000;
  return new Promise<ModVideoOutcome>((resolve) => {
    pending.set(id, {
      resolve,
      releaseBgm: opts.muteBgm === false ? undefined : audioEngine.pauseBgmForMedia(),
    });
    useMediaStore.setState({
      activeVideo: {
        id,
        path: src,
        skippable: opts.skippable !== false,
        muted: isForcedAudioMute() || audioEngine.isMuted(),
        volume: Number.isFinite(volumeOpt)
          ? Math.min(1, Math.max(0, volumeOpt))
          : Math.min(1, Math.max(0, Math.max(audioEngine.getBgmVolume(), audioEngine.getSfxVolume()))),
        fit: opts.fit === 'cover' ? 'cover' : 'contain',
        skipLockMs,
      },
    });
  });
}

/** Ends every video (session reset / leaving gameplay). */
export function stopAllModVideos(outcome: ModVideoOutcome = 'skipped'): void {
  for (const id of Array.from(pending.keys())) finishModVideo(id, outcome);
}
