import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { useModStore } from '../../store/modStore';
import { useGameStore } from '../../store/gameStore';
import { withBasePath } from '../../platform/basePath';
import { t, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import ferryArtUrl from '../../assets/ink/ferry.webp';
import companyColorArtUrl from '../../assets/ink/company-color.webp';
import './modPreload.css';

const SLIDE_INTERVAL_MS = 5500;
const TIP_INTERVAL_MS = 6000;

export const DEFAULT_PRELOAD_ARTWORKS: readonly string[] = [
  ferryArtUrl,
  companyColorArtUrl,
];

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatElapsedTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * Builds the deduplicated slide list for the full-screen MOD preload carousel.
 * - When a MOD provides 2+ custom `loadingImages`, cycles exclusively through them.
 * - When only 0–1 image is provided (e.g. cover only), supplements with built-in ink artwork
 *   so players waiting during a multi-minute mobile preload always see a smooth gallery.
 */
export function resolvePreloadCarouselSlides(
  loadingImages?: readonly string[],
  fallbackArtworks: readonly string[] = DEFAULT_PRELOAD_ARTWORKS
): string[] {
  const normalize = (u: string): string => {
    const trimmed = u.trim();
    if (!trimmed) return '';
    return trimmed.startsWith('/') ? withBasePath(trimmed) : trimmed;
  };
  const custom = Array.from(
    new Set((loadingImages ?? []).map(normalize).filter(Boolean))
  );
  if (custom.length >= 2) return custom;
  const merged = [...custom];
  for (const fb of fallbackArtworks) {
    const url = normalize(fb);
    if (url && !merged.includes(url)) merged.push(url);
  }
  return merged;
}

/**
 * Full-screen MOD preload overlay (progress bar + multi-image custom carousel) for full load mode,
 * plus completion/offline toast notifications.
 */
export const ModInstallStatus: React.FC = () => {
  useLocale();
  const progress = useModStore((s) => s.installProgress);
  const notice = useModStore((s) => s.installNotice);
  const shownNotice = useRef(0);

  useEffect(() => {
    if (!notice || notice.id === shownNotice.current) return;
    shownNotice.current = notice.id;
    const { pushToast } = useGameStore.getState();
    if (notice.kind === 'installed') {
      pushToast(t('【{name}】已完整下载到本地', { name: notice.name }), 'success');
    } else if (notice.kind === 'updated') {
      pushToast(t('【{name}】已更新到最新版本', { name: notice.name }), 'success');
    } else if (notice.kind === 'stream-fallback') {
      pushToast(t('这个浏览器无法保存离线副本，【{name}】本次改为流式加载', { name: notice.name }), 'info');
    } else {
      pushToast(t('无法连接 MOD 源，正在运行【{name}】的本地副本', { name: notice.name }), 'info');
    }
  }, [notice]);

  const workshopReady = useModStore((s) => s.workshopReadyNotice);
  const shownWorkshopReady = useRef(0);
  useEffect(() => {
    if (!workshopReady || workshopReady.id === shownWorkshopReady.current) return;
    shownWorkshopReady.current = workshopReady.id;
    useGameStore
      .getState()
      .pushToast(t('【{name}】已下载完成，已加入「全部」作品', { name: workshopReady.name }), 'success');
  }, [workshopReady]);

  const [failedSlides, setFailedSlides] = useState<Record<string, true>>({});
  const [slideIdx, setSlideIdx] = useState(0);
  const [tipIdx, setTipIdx] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const activeKey = progress?.key ?? null;

  const allSlides = useMemo(
    () => resolvePreloadCarouselSlides(progress?.loadingImages),
    [progress?.loadingImages]
  );
  const slides = useMemo(
    () => allSlides.filter((u) => !failedSlides[u]),
    [allSlides, failedSlides]
  );

  const tips = useMemo(() => {
    if (progress?.loadingTips?.length) {
      return progress.loadingTips.map((tip) => tMod(tip));
    }
    return [
      t('正在将场景、人物模型与贴图全部预加载到本地，进入游戏后过图流畅不丢模型'),
      t('首次全量预加载可能需要几分钟，请保持页面在前台；若中断，下次进入会继续断点缓存'),
      t('预加载完成后资源将持久化保存在本地，后续再次启动该 MOD 可直接秒开'),
      t('可在大厅「数据源设置 → MOD 加载方式」中随时查看或清理已缓存的本地副本'),
    ];
  }, [progress?.loadingTips]);

  useEffect(() => {
    if (!activeKey) {
      setSlideIdx(0);
      setTipIdx(0);
      setElapsedSec(0);
      setFailedSlides({});
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeKey]);

  useEffect(() => {
    if (!activeKey || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % slides.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeKey, slides.length, slideIdx]);

  useEffect(() => {
    if (!activeKey || tips.length <= 1) return;
    const timer = window.setInterval(() => {
      setTipIdx((i) => (i + 1) % tips.length);
    }, TIP_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeKey, tips.length]);

  if (!progress) return null;

  const safeSlideIdx = slides.length > 0 ? slideIdx % slides.length : 0;
  const safeTipIdx = tips.length > 0 ? tipIdx % tips.length : 0;
  const isBytePct =
    progress.phase === 'assets' &&
    typeof progress.totalBytes === 'number' &&
    progress.totalBytes > 0;
  const pct =
    progress.phase === 'saving'
      ? 100
      : isBytePct
        ? Math.min(99, Math.round((progress.bytes / progress.totalBytes!) * 100))
        : progress.total > 0
          ? Math.min(99, Math.round((progress.done / progress.total) * 100))
          : 0;
  const isIndeterminate = progress.phase === 'checking' || progress.phase === 'package';

  const stageLabel =
    progress.stage === 'core' ? t('预加载公共资源') : t('全量预加载 MOD');
  const statusLabel =
    progress.phase === 'checking' || progress.phase === 'package'
      ? t('正在检查更新…')
      : progress.phase === 'saving'
        ? t('资源下载完毕，正在写入本地缓存…')
        : isBytePct
          ? t('正在下载 {done}/{total} 个文件 · {size} / {totalSize}', {
              done: progress.done,
              total: progress.total,
              size: formatByteSize(progress.bytes),
              totalSize: formatByteSize(progress.totalBytes!),
            })
          : t('正在下载 {done}/{total} 个文件 · {size}', {
              done: progress.done,
              total: progress.total,
              size: formatByteSize(progress.bytes),
            });

  const currentFileBase = progress.currentFile
    ? progress.currentFile.split('/').pop() || progress.currentFile
    : undefined;

  const stepSlide = (delta: number) => {
    if (slides.length <= 1) return;
    setSlideIdx((i) => (i + delta + slides.length) % slides.length);
  };

  return (
    <div
      className="mod-preload-overlay"
      role="status"
      aria-live="polite"
      data-testid="mod-install-progress"
    >
      <div className="mod-preload-stage" aria-hidden="true">
        {slides.map((src, idx) => (
          <img
            key={src}
            src={src}
            alt=""
            draggable={false}
            className={`mod-preload-slide ${idx === safeSlideIdx ? 'is-active' : ''}`}
            onError={() =>
              setFailedSlides((prev) => (prev[src] ? prev : { ...prev, [src]: true }))
            }
          />
        ))}
        <div className="mod-preload-scrim" />
        <div className="mod-preload-trim mod-preload-trim-top" />
        <div className="mod-preload-trim mod-preload-trim-bottom" />
      </div>

      <header className="mod-preload-header">
        <div className="mod-preload-brand">
          <span className="mod-preload-seal">{t('启程')}</span>
          <div className="mod-preload-titles">
            <h2 className="mod-preload-title">{t('下载 MOD：{name}', { name: progress.name })}</h2>
            {(progress.subtitle || progress.author) && (
              <p className="mod-preload-subtitle">
                {[progress.author, progress.subtitle].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>
        <div className="mod-preload-stage-pill">
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>{stageLabel}</span>
        </div>
      </header>

      {slides.length > 1 && (
        <div className="mod-preload-nav-row">
          <button
            type="button"
            className="mod-preload-arrow"
            onClick={() => stepSlide(-1)}
            aria-label={t('上一张预览图')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="mod-preload-arrow"
            onClick={() => stepSlide(1)}
            aria-label={t('下一张预览图')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <footer className="mod-preload-footer">
        <div className="mod-preload-panel">
          <div className="mod-preload-dots-row">
            <p className="mod-preload-tip">{tips[safeTipIdx]}</p>
            {slides.length > 1 && (
              <div className="mod-preload-dots" data-testid="mod-preload-dots">
                {slides.map((src, idx) => (
                  <button
                    key={src}
                    type="button"
                    className={`mod-preload-dot ${idx === safeSlideIdx ? 'is-active' : ''}`}
                    onClick={() => setSlideIdx(idx)}
                    aria-label={t('切换至第 {n} 张预览图', { n: idx + 1 })}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="mod-preload-status-row">
            <span className="mod-preload-status-text">{statusLabel}</span>
            <span className="mod-preload-pct">
              {isIndeterminate ? '…' : `${pct}%`}
            </span>
          </div>

          <div className="mod-preload-track" aria-hidden="true">
            <div
              className={`mod-preload-fill ${isIndeterminate ? 'is-indeterminate' : ''}`}
              style={{ width: `${isIndeterminate ? 34 : Math.max(2, pct)}%` }}
            />
          </div>

          <div className="mod-preload-meta-row">
            <span className="mod-preload-file">
              {currentFileBase ? t('当前文件：{file}', { file: currentFileBase }) : t('正在准备资源队列…')}
            </span>
            <span>{t('已耗时 {time}', { time: formatElapsedTime(elapsedSec) })}</span>
          </div>
          <p className="mod-preload-note">
            {t('首次全量预加载完成后，切换场景流畅不丢模型，后续进入无需重复下载')}
          </p>
        </div>
      </footer>
    </div>
  );
};
