import React, { useEffect, useRef, useState } from 'react';
import { useResolvedAsset } from '../../assets/assetResolver';
import { finishModVideo, registerVideoOverlay, useMediaStore, type ActiveModVideo } from '../../store/mediaStore';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { addKeyInterceptor } from './controls/keyIntercept';

const SKIP_KEYS = new Set(['escape', ' ', 'enter']);

const VideoPlayer: React.FC<{ video: ActiveModVideo }> = ({ video }) => {
  useLocale();
  const { url: resolvedSrc, pending } = useResolvedAsset(video.path);
  const src = pending ? '' : resolvedSrc;
  const ref = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [useCanvasMirror, setUseCanvasMirror] = useState(false);
  const [canSkip, setCanSkip] = useState(video.skipLockMs <= 0);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canSkipRef = useRef(canSkip);
  canSkipRef.current = canSkip;
  const latestAudioRef = useRef({ muted: video.muted, volume: video.volume });
  latestAudioRef.current = { muted: video.muted, volume: video.volume };

  const scheduleUnlock = (delayMs: number) => {
    if (canSkipRef.current || unlockTimerRef.current) return;
    if (delayMs <= 0) {
      setCanSkip(true);
      return;
    }
    unlockTimerRef.current = setTimeout(() => {
      unlockTimerRef.current = null;
      setCanSkip(true);
    }, delayMs);
  };

  useEffect(() => {
    if (video.skipLockMs <= 0) {
      setCanSkip(true);
      return;
    }
    setCanSkip(false);
    // Safety fallback so a stalled stream never soft-locks the overlay.
    const fallback = setTimeout(() => {
      setCanSkip(true);
    }, video.skipLockMs + 2000);
    return () => {
      clearTimeout(fallback);
      if (unlockTimerRef.current) {
        clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
    };
  }, [video.id, video.skipLockMs]);

  // Skip keys win over every other key handler while the video shows.
  // Always return true (even while locked) so keys never leak to DialogueModal behind it.
  useEffect(
    () =>
      addKeyInterceptor((event, ctx) => {
        if (ctx.phase !== 'down') return true;
        if (video.skippable && canSkipRef.current && SKIP_KEYS.has(ctx.key) && !event.repeat) {
          finishModVideo(video.id, 'skipped');
        }
        return true;
      }),
    [video.id, video.skippable]
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || !src) return;
    let cancelled = false;
    let cleanupUnmute: (() => void) | null = null;
    const armGestureUnmute = () => {
      if (cleanupUnmute || latestAudioRef.current.muted) return;
      const unmute = () => {
        cleanupUnmute?.();
        cleanupUnmute = null;
        if (!cancelled && ref.current === el && !latestAudioRef.current.muted) {
          el.muted = false;
          el.volume = latestAudioRef.current.volume;
        }
      };
      window.addEventListener('pointerdown', unmute, { capture: true, once: true });
      window.addEventListener('keydown', unmute, { capture: true, once: true });
      cleanupUnmute = () => {
        window.removeEventListener('pointerdown', unmute, true);
        window.removeEventListener('keydown', unmute, true);
      };
    };

    const { muted, volume } = latestAudioRef.current;
    el.defaultMuted = muted;
    el.muted = muted;
    el.volume = volume;
    // Set inline playback hints for mobile Safari / WebKit / X5 browsers.
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('x5-playsinline', 'true');
    el.setAttribute('playsinline', 'true');

    // Mobile browsers inside a CSS-rotated (`data-game-layout="sideways"`) or contained root can
    // freeze hardware <video> overlay surfaces on frame 1 while audio continues playing. Detect
    // sideways layout or stalled decoded frame count and smoothly mirror frames onto a <canvas>.
    const isSideways =
      typeof document !== 'undefined' && document.documentElement?.dataset?.gameLayout === 'sideways';
    setUseCanvasMirror(isSideways);
    let rvfCount = 0;
    let rvfHandle = 0;
    const vWithRvfc = el as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    const trackFrame = () => {
      if (cancelled) return;
      rvfCount++;
      if (rvfCount <= 2 && typeof vWithRvfc.requestVideoFrameCallback === 'function') {
        rvfHandle = vWithRvfc.requestVideoFrameCallback(trackFrame);
      }
    };
    if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
      rvfHandle = vWithRvfc.requestVideoFrameCallback(trackFrame);
    }
    const stallCheckTimer = window.setTimeout(() => {
      if (cancelled || !ref.current || ref.current !== el) return;
      const qualityFrames =
        typeof el.getVideoPlaybackQuality === 'function'
          ? el.getVideoPlaybackQuality().totalVideoFrames
          : rvfCount;
      if (!el.paused && el.currentTime > 0.4 && Math.max(qualityFrames, rvfCount) <= 1) {
        setUseCanvasMirror(true);
      }
    }, 650);

    const startPlayback = () => {
      if (cancelled || !ref.current || ref.current !== el) return;
      void el.play().catch((err: unknown) => {
        if (cancelled || !ref.current || ref.current !== el) return;
        if (err instanceof Error && err.name === 'AbortError') {
          // React StrictMode remounts or source switches abort play(); never permanently mute for that.
          return;
        }
        if (err instanceof Error && err.name === 'NotAllowedError') {
          // Autoplay with sound was blocked prior to a user gesture: retry muted and unmute on first gesture.
          el.muted = true;
          armGestureUnmute();
          void el.play().catch((retryErr: unknown) => {
            if (cancelled || !ref.current || ref.current !== el) return;
            if (retryErr instanceof Error && retryErr.name === 'AbortError') return;
            finishModVideo(video.id, 'error');
          });
          return;
        }
        // Fallback: retry muted once on unexpected playback errors.
        el.muted = true;
        void el.play().catch((retryErr: unknown) => {
          if (cancelled || !ref.current || ref.current !== el) return;
          if (retryErr instanceof Error && retryErr.name === 'AbortError') return;
          finishModVideo(video.id, 'error');
        });
      });
    };

    const onLoadedData = () => {
      if (!cancelled && el.paused) startPlayback();
    };
    el.addEventListener('loadeddata', onLoadedData);
    startPlayback();
    return () => {
      cancelled = true;
      window.clearTimeout(stallCheckTimer);
      if (rvfHandle && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
        try {
          vWithRvfc.cancelVideoFrameCallback(rvfHandle);
        } catch {
          // ignore
        }
      }
      el.removeEventListener('loadeddata', onLoadedData);
      cleanupUnmute?.();
      cleanupUnmute = null;
      el.pause();
    };
  }, [src, video.id]);

  // Software-composited frame blitter for mobile sideways rotation / frozen hardware video surfaces.
  useEffect(() => {
    if (!useCanvasMirror || !src) return;
    let rafId = 0;
    const draw = () => {
      const el = ref.current;
      const cv = canvasRef.current;
      if (el && cv && el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0) {
        if (cv.width !== el.videoWidth || cv.height !== el.videoHeight) {
          cv.width = el.videoWidth;
          cv.height = el.videoHeight;
        }
        const ctx = cv.getContext('2d');
        if (ctx) {
          try {
            ctx.drawImage(el, 0, 0, cv.width, cv.height);
          } catch {
            // ignore transient decode frame errors
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [useCanvasMirror, src]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.volume = video.volume;
    if (video.muted) {
      el.muted = true;
    }
  }, [video.muted, video.volume]);

  return (
    <div
      className="ink-video"
      data-game-scope="video"
      data-layer="200"
      data-testid="mod-video-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('过场视频')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        background: '#000',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: video.skippable && canSkip ? 'pointer' : 'default',
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (video.skippable && canSkipRef.current) finishModVideo(video.id, 'skipped');
      }}
    >
      {src && (
        <>
          <video
            ref={ref}
            src={src}
            autoPlay
            playsInline
            disablePictureInPicture
            muted={video.muted}
            preload="auto"
            onPlaying={() => scheduleUnlock(video.skipLockMs)}
            onEnded={() => finishModVideo(video.id, 'ended')}
            onError={() => {
              if (!pending && Boolean(src)) finishModVideo(video.id, 'error');
            }}
            style={{
              width: '100%',
              height: '100%',
              objectFit: video.fit,
              pointerEvents: 'none',
              transform: 'translate3d(0, 0, 0)',
              opacity: useCanvasMirror ? 0.001 : 1,
            }}
          />
          {useCanvasMirror && (
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: video.fit,
                pointerEvents: 'none',
              }}
            />
          )}
        </>
      )}
      {video.skippable && canSkip && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: 'max(18px, var(--safe-r, 0px))',
            bottom: 'max(14px, var(--safe-b, 0px))',
            color: '#f3ead6',
            opacity: 0.7,
            fontSize: 14,
            letterSpacing: '0.1em',
            textShadow: '0 1px 3px #000',
          }}
        >
          {t('按 Esc / 空格 或点击跳过')}
        </span>
      )}
    </div>
  );
};

/** Fullscreen layer for `sdk.media.playVideo` / `ctx.playVideo`. Mount once per screen. */
export const VideoOverlay: React.FC = () => {
  const video = useMediaStore((s) => s.activeVideo);
  useEffect(() => registerVideoOverlay(), []);
  if (!video) return null;
  return <VideoPlayer key={video.id} video={video} />;
};
