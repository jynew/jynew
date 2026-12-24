import React, { useEffect, useRef, useState } from 'react';
import { useResolvedAssetUrl } from '../../assets/assetResolver';
import { finishModVideo, registerVideoOverlay, useMediaStore, type ActiveModVideo } from '../../store/mediaStore';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { addKeyInterceptor } from './controls/keyIntercept';

const SKIP_KEYS = new Set(['escape', ' ', 'enter']);

const VideoPlayer: React.FC<{ video: ActiveModVideo }> = ({ video }) => {
  useLocale();
  const src = useResolvedAssetUrl(video.path);
  const ref = useRef<HTMLVideoElement | null>(null);
  const [canSkip, setCanSkip] = useState(video.skipLockMs <= 0);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canSkipRef = useRef(canSkip);
  canSkipRef.current = canSkip;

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
    el.muted = video.muted;
    el.volume = video.volume;
    void el.play().catch(() => {
      // Autoplay with sound can be refused without a user gesture: retry muted.
      if (!ref.current || ref.current !== el) return;
      el.muted = true;
      void el.play().catch(() => finishModVideo(video.id, 'error'));
    });
    return () => {
      el.pause();
    };
  }, [src, video.id, video.muted, video.volume]);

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
        <video
          ref={ref}
          src={src}
          playsInline
          muted={video.muted}
          preload="auto"
          onPlaying={() => scheduleUnlock(video.skipLockMs)}
          onEnded={() => finishModVideo(video.id, 'ended')}
          onError={() => finishModVideo(video.id, 'error')}
          style={{ width: '100%', height: '100%', objectFit: video.fit, pointerEvents: 'none' }}
        />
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
