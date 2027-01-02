import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Copy,
  Expand,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Monitor,
  Play,
  SlidersHorizontal,
  Sparkles,
  Store,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { useResolvedAssetUrl } from '../../../assets/assetResolver';
import { resolveImageAssetUrl } from '../../../assets/jyx2Assets';
import {
  ensureJyx2MetaDefaults,
  formatAspectRatioInfo,
} from '../../../core/editor/projectSettingsSearch';
import { withBasePath } from '../../../platform/basePath';
import {
  clearStoreEntryCoverCacheForMod,
  importModAssetFiles,
  setActiveModAssetContext,
} from '../../../platform/localWorkspace';
import { useEditorStore } from '../../../store/editorStore';
import { useGameStore } from '../../../store/gameStore';
import { useEscapeKey } from '../../common/useEscapeKey';
import { AudioAssetField, ImageAssetField } from '../AssetPreviewWidgets';
import { FieldLabel, SettingsCard } from './SettingsWidgets';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

export type BannerPreviewMode = 'full' | 'title' | 'store' | 'split';
export type BannerFitMode = 'contain' | 'cover';
export type BannerFocalPoint = 'center' | 'top' | 'bottom' | 'left' | 'right';
export type BannerBackdropMode = 'ambient' | 'dark' | 'checker';
export type BannerStageSize = 'auto' | 'compact' | 'theater';
export type TitleMockupLayout = 'ink' | 'fullbleed';

interface BannerViewPrefs {
  mode: BannerPreviewMode;
  fit: BannerFitMode;
  focal: BannerFocalPoint;
  backdrop: BannerBackdropMode;
  stageSize: BannerStageSize;
  showLogoOverlay: boolean;
  showTitleOverlay: boolean;
  titleLayout: TitleMockupLayout;
}

const PREFS_KEY = 'jyx3_project_settings_banner_prefs_v1';

const DEFAULT_PREFS: BannerViewPrefs = {
  mode: 'full',
  fit: 'contain',
  focal: 'center',
  backdrop: 'ambient',
  stageSize: 'auto',
  showLogoOverlay: true,
  showTitleOverlay: true,
  titleLayout: 'ink',
};

function loadBannerPrefs(): BannerViewPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<BannerViewPrefs>;
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return DEFAULT_PREFS;
  }
}

function saveBannerPrefs(prefs: BannerViewPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

const FOCAL_CLASSES: Record<BannerFocalPoint, string> = {
  center: 'object-center',
  top: 'object-top',
  bottom: 'object-bottom',
  left: 'object-left',
  right: 'object-right',
};

const FOCAL_LABELS: Record<BannerFocalPoint, string> = {
  top: '顶部',
  center: '居中',
  bottom: '底部',
  left: '偏左',
  right: '偏右',
};

const CHECKER_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.06) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.06) 75%)',
  backgroundSize: '18px 18px',
  backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
  backgroundColor: '#121110',
};

const CURATED_BUILTIN_BANNERS: Array<{ id: string; label: string }> = [
  { id: '/assets/jyx2/ui/roguelike-bg.png', label: '肉鸽群侠主视觉' },
  { id: '/assets/jyx2/ui/roguelike-banner.png', label: '肉鸽宽幅横图' },
  { id: '/assets/jyx2/ui/sample-bg.png', label: '渡城残魂主视觉' },
  { id: '/assets/jyx2/ui/sample-banner.png', label: '渡城宽幅横图' },
];

function classifyAssetSource(url: string): string {
  if (!url) return t('未配置');
  if (/^https?:\/\//i.test(url)) return t('外链 URL');
  if (url.startsWith('assets/')) return t('工程本地导入');
  if (url.startsWith('/assets/')) return t('内置素材库');
  return t('自定义路径');
}

/**
 * Resolves a MOD UI image field using both local workspace async resolver and static resolver.
 */
export function useModUiImage(rawUrl?: string): string {
  const asyncUrl = useResolvedAssetUrl(rawUrl);
  return useMemo(() => {
    if (!rawUrl) return '';
    return asyncUrl || resolveImageAssetUrl(rawUrl);
  }, [rawUrl, asyncUrl]);
}

const FullscreenImageLightbox: React.FC<{
  src: string;
  rawPath: string;
  title: string;
  dims: { w: number; h: number } | null;
  onClose: () => void;
}> = ({ src, rawPath, title, dims, onClose }) => {
  useLocale();
  const [actualSize, setActualSize] = useState(false);
  const [checker, setChecker] = useState(false);
  const [copied, setCopied] = useState(false);

  useEscapeKey(onClose);

  const ratioInfo = dims ? formatAspectRatioInfo(dims.w, dims.h) : null;

  const handleCopyPath = () => {
    if (!rawPath) return;
    void navigator.clipboard?.writeText(rawPath).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/88 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('{title} 全屏预览', { title })}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 bg-stone-950/90 px-4 py-2.5 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="font-bold text-amber-200">{title}</span>
          {dims && ratioInfo && (
            <span className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 font-mono text-[11px] text-stone-300">
              {dims.w} × {dims.h} · {ratioInfo.ratioText} ({ratioInfo.orientationLabel})
            </span>
          )}
          {rawPath && (
            <button
              type="button"
              onClick={handleCopyPath}
              className="hidden max-w-[320px] items-center gap-1 truncate rounded border border-stone-800 bg-stone-900 px-2 py-0.5 font-mono text-[10px] text-stone-400 hover:border-stone-700 hover:text-stone-200 sm:inline-flex"
              title={t('点击复制资源路径')}
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span className="truncate">{rawPath}</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActualSize((v) => !v)}
            className={`rounded-md border px-2.5 py-1 text-[11px] transition ${
              actualSize
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                : 'border-stone-700 bg-stone-900 text-stone-300 hover:text-white'
            }`}
          >
            {actualSize ? t('1:1 原始像素') : t('适应屏幕')}
          </button>
          <button
            type="button"
            onClick={() => setChecker((v) => !v)}
            className={`rounded-md border px-2.5 py-1 text-[11px] transition ${
              checker
                ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                : 'border-stone-700 bg-stone-900 text-stone-300 hover:text-white'
            }`}
          >
            {checker ? t('透明棋盘格') : t('深色背景')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:bg-stone-800 hover:text-white"
            aria-label={t('关闭全屏预览')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className="flex flex-1 items-center justify-center overflow-auto p-6"
        style={checker ? CHECKER_STYLE : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={src}
          alt={title}
          className={
            actualSize
              ? 'max-w-none rounded-lg shadow-2xl'
              : 'max-h-[82vh] max-w-[92vw] rounded-lg object-contain shadow-2xl'
          }
        />
      </div>
    </div>
  );
};

/**
 * Compact, 100%-uncropped Hero Banner Card displayed at the top of Project Overview.
 */
export const OverviewBannerHero: React.FC<{
  onOpenBrandingStudio: () => void;
}> = ({ onOpenBrandingStudio }) => {
  useLocale();
  const { mod, activeProject, mutateMod, registerModelAssets } = useEditorStore();
  const { pushToast } = useGameStore();
  const jm = mod.jyx2Meta;
  const bgRaw = jm?.titleBgUrl ?? '';
  const logoRaw = jm?.titleLogoUrl ?? '';
  const bgSrc = useModUiImage(bgRaw);
  const logoSrc = useModUiImage(logoRaw);

  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [imgErr, setImgErr] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDims(null);
    setImgErr(false);
  }, [bgSrc]);

  const handleImportFiles = async (files: File[]) => {
    const imgFiles = files.filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f.name));
    if (imgFiles.length === 0) {
      pushToast(t('请拖入 PNG / JPG / WebP / SVG 图片文件'), 'warn');
      return;
    }
    setUploading(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await importModAssetFiles(activeProject, mod.meta.id, imgFiles, 'ui');
      if (!res.ok || !res.primaryEntry) {
        pushToast(res.error || t('导入封面图片失败'), 'warn');
        return;
      }
      registerModelAssets(res.entries);
      clearStoreEntryCoverCacheForMod(mod.meta.id);
      mutateMod((d) => {
        ensureJyx2MetaDefaults(d).titleBgUrl = res.primaryEntry!.path;
      });
      pushToast(t('已更新标题封面【{name}】', { name: res.primaryEntry.name }), 'success');
    } finally {
      setUploading(false);
    }
  };

  const ratioInfo = dims ? formatAspectRatioInfo(dims.w, dims.h) : null;

  return (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const files = Array.from(e.dataTransfer.files ?? []);
          if (files.length > 0) void handleImportFiles(files);
        }}
        className={`relative overflow-hidden rounded-2xl border transition ${
          dragOver
            ? 'border-amber-400 bg-amber-950/20 ring-2 ring-amber-400/40'
            : 'border-stone-800/90 bg-stone-950/90'
        }`}
      >
        {/* Uncropped Adaptive Stage */}
        <div className="relative flex min-h-[220px] w-full items-center justify-center overflow-hidden bg-stone-950">
          {bgSrc && !imgErr ? (
            <>
              {/* Ambient blurred echo fills horizontal letterboxing gracefully without cropping */}
              <img
                src={bgSrc}
                alt=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-stone-950/20 via-transparent to-stone-950/60" />
              <img
                src={bgSrc}
                alt={t('{name} 封面 Banner', { name: mod.meta.name })}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setDims({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
                onError={() => setImgErr(true)}
                onDoubleClick={() => setLightboxOpen(true)}
                className="relative z-10 max-h-[380px] w-full cursor-zoom-in object-contain"
              />
            </>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-stone-800 bg-stone-900 text-stone-500">
                <ImageIcon className="h-6 w-6" />
              </div>
              <div className="text-sm font-semibold text-stone-300">{t('尚未设置封面 Banner 图')}</div>
              <p className="max-w-md text-[11px] text-stone-500">
                {t('拖入本地图片到此处，或点击下方「更换封面 / 封面工作室」上传或选用内置主视觉。')}
              </p>
            </div>
          )}

          {/* Top Floating Badges */}
          <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
              <span className="rounded-md border border-stone-700/80 bg-stone-950/80 px-2 py-0.5 text-[10px] font-medium text-amber-200 backdrop-blur-md">
                {t('完整原图预览（零裁切）')}
              </span>
              {dims && ratioInfo && (
                <span className="rounded-md border border-stone-700/70 bg-stone-950/80 px-2 py-0.5 font-mono text-[10px] text-stone-300 backdrop-blur-md">
                  {dims.w}×{dims.h} · {ratioInfo.ratioText}
                </span>
              )}
              {logoSrc && (
                <span className="rounded-md border border-emerald-600/50 bg-emerald-950/75 px-2 py-0.5 text-[10px] text-emerald-200 backdrop-blur-md">
                  {t('已配置独立 Logo')}
                </span>
              )}
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5">
              {bgSrc && !imgErr && (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="flex items-center gap-1 rounded-lg border border-stone-700/80 bg-stone-950/80 px-2.5 py-1 text-[11px] text-stone-200 backdrop-blur-md transition hover:border-amber-500/60 hover:text-amber-200"
                >
                  <ZoomIn className="h-3.5 w-3.5" /> {t('全屏查看')}
                </button>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1 rounded-lg border border-amber-500/50 bg-stone-950/80 px-2.5 py-1 text-[11px] text-amber-200 backdrop-blur-md transition hover:bg-amber-500/20 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" /> {uploading ? t('导入中...') : t('更换封面')}
              </button>
              <button
                type="button"
                onClick={onOpenBrandingStudio}
                className="flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-stone-950 shadow transition hover:bg-amber-400"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> {t('封面工作室')}
              </button>
            </div>
          </div>

          {dragOver && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-stone-950/75 backdrop-blur-xs">
              <div className="rounded-xl border-2 border-dashed border-amber-400 bg-stone-900/90 px-6 py-4 text-center">
                <Upload className="mx-auto mb-1.5 h-6 w-6 text-amber-300" />
                <div className="text-sm font-bold text-amber-200">{t('松开鼠标导入为封面 Banner')}</div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Info Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800/80 bg-stone-900/90 px-4 py-2 text-[11px] text-stone-400">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-stone-500">{t('当前封面:')}</span>
            <code className="truncate rounded bg-stone-950 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {bgRaw || t('（未设置，默认使用水墨底图或主角立绘）')}
            </code>
          </div>
          <span className="shrink-0 text-[10px] text-stone-500">
            {t('支持拖拽图片替换 · 双击大图全屏检查')}
          </span>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp,.svg"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length > 0) void handleImportFiles(files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {lightboxOpen && bgSrc && (
        <FullscreenImageLightbox
          src={bgSrc}
          rawPath={bgRaw}
          title={t('{name} · 封面 Banner', { name: mod.meta.name })}
          dims={dims}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
};

/**
 * Full-featured Banner, Logo & Title Screen Visual Studio for the Branding section.
 */
export const BannerVisualStudio: React.FC = () => {
  useLocale();
  const { mod, activeProject, mutateMod, registerModelAssets } = useEditorStore();
  const { pushToast } = useGameStore();

  const jm = mod.jyx2Meta;
  const bgRaw = jm?.titleBgUrl ?? '';
  const logoRaw = jm?.titleLogoUrl ?? '';
  const bgSrc = useModUiImage(bgRaw);
  const logoSrc = useModUiImage(logoRaw);

  const [prefs, setPrefs] = useState<BannerViewPrefs>(() => loadBannerPrefs());
  const [bgDims, setBgDims] = useState<{ w: number; h: number } | null>(null);
  const [logoDims, setLogoDims] = useState<{ w: number; h: number } | null>(null);
  const [bgErr, setBgErr] = useState(false);
  const [logoErr, setLogoErr] = useState(false);
  const [dragTarget, setDragTarget] = useState<'bg' | 'logo' | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<'bg' | 'logo' | null>(null);
  const [lightboxTarget, setLightboxTarget] = useState<'bg' | 'logo' | null>(null);

  const updatePrefs = (patch: Partial<BannerViewPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveBannerPrefs(next);
      return next;
    });
  };

  useEffect(() => {
    setBgDims(null);
    setBgErr(false);
  }, [bgSrc]);

  useEffect(() => {
    setLogoDims(null);
    setLogoErr(false);
  }, [logoSrc]);

  const importedUiAssets = useMemo(
    () =>
      (mod.assets ?? []).filter(
        (a) =>
          a.category === 'ui' &&
          (a.format === 'png' || a.format === 'jpg' || a.format === 'webp' || a.format === 'svg')
      ),
    [mod.assets]
  );

  const handleDropImport = async (target: 'bg' | 'logo', files: File[]) => {
    const imgFiles = files.filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f.name));
    if (imgFiles.length === 0) {
      pushToast(t('请拖入 PNG / JPG / WebP / SVG 图片文件'), 'warn');
      return;
    }
    setUploadingTarget(target);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await importModAssetFiles(activeProject, mod.meta.id, imgFiles, 'ui');
      if (!res.ok || !res.primaryEntry) {
        pushToast(res.error || t('导入图片失败'), 'warn');
        return;
      }
      registerModelAssets(res.entries);
      clearStoreEntryCoverCacheForMod(mod.meta.id);
      mutateMod((d) => {
        const meta = ensureJyx2MetaDefaults(d);
        if (target === 'bg') meta.titleBgUrl = res.primaryEntry!.path;
        else meta.titleLogoUrl = res.primaryEntry!.path;
      });
      pushToast(
        t('已导入并应用为{val}【{name}】', { val: target === 'bg' ? t('标题封面 Banner') : t('标题 Logo'), name: res.primaryEntry.name }),
        'success'
      );
    } finally {
      setUploadingTarget(null);
    }
  };

  const bgRatio = bgDims ? formatAspectRatioInfo(bgDims.w, bgDims.h) : null;
  const logoRatio = logoDims ? formatAspectRatioInfo(logoDims.w, logoDims.h) : null;

  const stageHeightClass =
    prefs.stageSize === 'compact'
      ? 'h-[260px]'
      : prefs.stageSize === 'theater'
        ? 'h-[480px]'
        : 'min-h-[260px]';

  const stageImgClass =
    prefs.fit === 'cover'
      ? `h-full w-full object-cover ${FOCAL_CLASSES[prefs.focal]}`
      : prefs.stageSize === 'auto'
        ? 'max-h-[480px] w-full object-contain'
        : 'h-full w-full object-contain';

  return (
    <div className="space-y-4">
      {/* Main Interactive Visual Showcase Card */}
      <SettingsCard
        title={t('封面 Banner 与多场景实时预览')}
        subtitle={t('支持完整原图零裁切预览、16:9 标题屏仿真、商城展示卡对照与透明 Logo 检视')}
        icon={<Monitor className="h-4 w-4" />}
        badge={
          bgDims && bgRatio ? (
            <span className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 font-mono text-[10px] text-amber-200">
              {bgDims.w} × {bgDims.h} · {bgRatio.ratioText} · {bgRatio.orientationLabel}
            </span>
          ) : undefined
        }
        action={
          <div className="flex items-center gap-1">
            {bgSrc && !bgErr && (
              <button
                type="button"
                onClick={() => setLightboxTarget('bg')}
                className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-200 transition hover:border-amber-500/60 hover:text-amber-200"
                title={t('全屏检查封面原图')}
              >
                <Maximize2 className="h-3.5 w-3.5" /> {t('全屏')}
              </button>
            )}
          </div>
        }
        bodyClassName="p-0"
      >
        {/* Top Flexible Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 bg-stone-950/55 px-4 py-2.5">
          {/* Preview Mode Segmented Tabs */}
          <div className="inline-flex flex-wrap items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
            {(
              [
                { id: 'full', label: t('完整原图'), icon: Expand },
                { id: 'title', label: t('16:9 标题屏'), icon: Monitor },
                { id: 'store', label: t('商城卡片'), icon: Store },
                { id: 'split', label: t('Banner / Logo 双览'), icon: Columns2 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = prefs.mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`banner-mode-${tab.id}`}
                  onClick={() => updatePrefs({ mode: tab.id })}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-amber-500 text-stone-950 font-bold shadow-xs'
                      : 'text-stone-400 hover:bg-stone-800/70 hover:text-stone-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Right-side Contextual Controls */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {prefs.mode === 'full' && (
              <>
                <div className="inline-flex items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                  {(
                    [
                      ['contain', t('完整适配')],
                      ['cover', t('智能铺满')],
                    ] as const
                  ).map(([fitId, label]) => (
                    <button
                      key={fitId}
                      type="button"
                      onClick={() => updatePrefs({ fit: fitId })}
                      className={`rounded px-2 py-0.5 text-[10px] transition ${
                        prefs.fit === fitId
                          ? 'bg-stone-700 text-amber-200 font-semibold'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {prefs.fit === 'cover' && (
                  <div className="inline-flex items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                    {(['top', 'center', 'bottom', 'left', 'right'] as const).map((pt) => (
                      <button
                        key={pt}
                        type="button"
                        onClick={() => updatePrefs({ focal: pt })}
                        className={`rounded px-1.5 py-0.5 text-[10px] transition ${
                          prefs.focal === pt
                            ? 'bg-amber-500/25 text-amber-200 font-semibold'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        {t(FOCAL_LABELS[pt])}
                      </button>
                    ))}
                  </div>
                )}

                <div className="inline-flex items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                  {(
                    [
                      ['auto', t('自适应')],
                      ['compact', t('紧凑')],
                      ['theater', t('宽展')],
                    ] as const
                  ).map(([sz, label]) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updatePrefs({ stageSize: sz })}
                      className={`rounded px-2 py-0.5 text-[10px] transition ${
                        prefs.stageSize === sz
                          ? 'bg-stone-700 text-stone-100 font-semibold'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                  {(
                    [
                      ['ambient', t('氛围')],
                      ['dark', t('暗底')],
                      ['checker', t('棋盘')],
                    ] as const
                  ).map(([bg, label]) => (
                    <button
                      key={bg}
                      type="button"
                      onClick={() => updatePrefs({ backdrop: bg })}
                      className={`rounded px-2 py-0.5 text-[10px] transition ${
                        prefs.backdrop === bg
                          ? 'bg-stone-700 text-stone-100 font-semibold'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {logoSrc && (
                  <button
                    type="button"
                    onClick={() => updatePrefs({ showLogoOverlay: !prefs.showLogoOverlay })}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] transition ${
                      prefs.showLogoOverlay
                        ? 'border-emerald-600/50 bg-emerald-950/50 text-emerald-200'
                        : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    <Layers className="h-3 w-3" /> {t('叠加 Logo')}
                  </button>
                )}
              </>
            )}

            {prefs.mode === 'title' && (
              <>
                <div className="inline-flex items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                  {(
                    [
                      ['ink', t('实机水墨右偏羽化')],
                      ['fullbleed', t('全幅暗调预览')],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => updatePrefs({ titleLayout: id })}
                      className={`rounded px-2 py-0.5 text-[10px] transition ${
                        prefs.titleLayout === id
                          ? 'bg-amber-500/25 text-amber-200 font-semibold'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => updatePrefs({ showTitleOverlay: !prefs.showTitleOverlay })}
                  className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] transition ${
                    prefs.showTitleOverlay
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {prefs.showTitleOverlay ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                  {prefs.showTitleOverlay ? t('界面叠加：开') : t('界面叠加：关')}
                </button>
              </>
            )}

            {prefs.mode === 'split' && (
              <div className="inline-flex items-center rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                {(
                  [
                    ['checker', t('透明棋盘格')],
                    ['dark', t('深色暗房')],
                    ['ambient', t('氛围背景')],
                  ] as const
                ).map(([bg, label]) => (
                  <button
                    key={bg}
                    type="button"
                    onClick={() => updatePrefs({ backdrop: bg })}
                    className={`rounded px-2 py-0.5 text-[10px] transition ${
                      prefs.backdrop === bg
                        ? 'bg-stone-700 text-stone-100 font-semibold'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Preview Stage Area */}
        <div className="p-4 sm:p-5">
          {/* MODE 1: FULL UNCROPPED PREVIEW */}
          {prefs.mode === 'full' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragTarget('bg');
              }}
              onDragLeave={() => setDragTarget(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragTarget(null);
                const files = Array.from(e.dataTransfer.files ?? []);
                if (files.length > 0) void handleDropImport('bg', files);
              }}
              style={prefs.backdrop === 'checker' ? CHECKER_STYLE : undefined}
              className={`relative flex w-full items-center justify-center overflow-hidden rounded-xl border transition ${stageHeightClass} ${
                dragTarget === 'bg'
                  ? 'border-amber-400 ring-2 ring-amber-400/40'
                  : 'border-stone-800 bg-stone-950'
              }`}
            >
              {bgSrc && !bgErr ? (
                <>
                  {prefs.backdrop === 'ambient' && prefs.fit === 'contain' && (
                    <>
                      <img
                        src={bgSrc}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-28 blur-2xl"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-stone-950/35" />
                    </>
                  )}
                  <img
                    src={bgSrc}
                    alt={t('标题封面 Banner 预览')}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                        setBgDims({ w: img.naturalWidth, h: img.naturalHeight });
                      }
                    }}
                    onError={() => setBgErr(true)}
                    onDoubleClick={() => setLightboxTarget('bg')}
                    className={`relative z-10 cursor-zoom-in transition-all ${stageImgClass}`}
                  />
                  {logoSrc && !logoErr && prefs.showLogoOverlay && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-6">
                      <img
                        src={logoSrc}
                        alt={t('标题 Logo 叠加')}
                        className="max-h-24 max-w-[65%] object-contain drop-shadow-[0_6px_22px_rgba(0,0,0,0.95)]"
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
                  <ImageIcon className="h-9 w-9 text-stone-600" />
                  <div className="text-xs font-semibold text-stone-300">
                    {bgRaw && bgErr ? t('图片未能加载，请检查路径是否正确') : t('未配置标题封面图')}
                  </div>
                  <p className="text-[11px] text-stone-500">
                    {t('可直接拖拽 PNG / JPG / WebP 图片至此区域导入，或在下方选择内置图库。')}
                  </p>
                </div>
              )}

              {dragTarget === 'bg' && (
                <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-stone-950/75 backdrop-blur-xs">
                  <div className="rounded-xl border-2 border-dashed border-amber-400 bg-stone-900/95 px-6 py-4 text-center">
                    <Upload className="mx-auto mb-1 h-6 w-6 text-amber-300" />
                    <div className="text-sm font-bold text-amber-200">{t('松开鼠标导入为封面 Banner')}</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2: 16:9 REAL TITLE SCREEN MOCKUP */}
          {prefs.mode === 'title' && (
            <div className="mx-auto w-full max-w-4xl">
              <div
                className={`relative aspect-video w-full overflow-hidden rounded-xl border border-stone-700/80 shadow-2xl ${
                  prefs.titleLayout === 'ink'
                    ? 'bg-gradient-to-br from-[#ede3cf] via-[#e2d4ba] to-[#cfbe9e] text-stone-900'
                    : 'bg-stone-950 text-stone-100'
                }`}
              >
                {/* Background art */}
                {bgSrc && !bgErr ? (
                  prefs.titleLayout === 'ink' ? (
                    <img
                      src={bgSrc}
                      alt={t('标题屏背景')}
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0) setBgDims({ w: img.naturalWidth, h: img.naturalHeight });
                      }}
                      className="pointer-events-none absolute top-0 right-0 h-full w-[64%] object-cover"
                      style={{
                        WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 26%)',
                        maskImage: 'linear-gradient(90deg, transparent, #000 26%)',
                      }}
                    />
                  ) : (
                    <>
                      <img
                        src={bgSrc}
                        alt={t('标题屏背景')}
                        onLoad={(e) => {
                          const img = e.currentTarget;
                          if (img.naturalWidth > 0) setBgDims({ w: img.naturalWidth, h: img.naturalHeight });
                        }}
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-stone-950/90 via-stone-950/45 to-stone-950/20" />
                    </>
                  )
                ) : (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-end pr-12 opacity-20">
                    <Sparkles className="h-32 w-32" />
                  </div>
                )}

                {/* Title UI Overlay */}
                {prefs.showTitleOverlay && (
                  <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-7">
                    <div className="flex flex-1 flex-col items-start justify-center gap-4">
                      <div className="w-[48%] text-center">
                        {logoSrc && !logoErr ? (
                          <img
                            src={logoSrc}
                            alt={mod.meta.name}
                            className="mx-auto max-h-24 w-full object-contain drop-shadow-md"
                          />
                        ) : (
                          <div
                            className={`text-xl font-black tracking-[0.12em] sm:text-3xl ${
                              prefs.titleLayout === 'ink'
                                ? 'text-stone-900'
                                : 'text-amber-100 drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]'
                            }`}
                          >
                            {mod.meta.name || t('未命名 MOD')}
                          </div>
                        )}
                        <div
                          className={`mt-2 flex items-center justify-center gap-2 text-[11px] tracking-[0.24em] ${
                            prefs.titleLayout === 'ink' ? 'text-stone-700' : 'text-amber-200/80'
                          }`}
                        >
                          <span className="h-px w-6 bg-current opacity-40" />
                          <span>{mod.meta.author || t('江湖行')}</span>
                          <span className="rounded-xs border border-red-700/80 bg-red-800/90 px-1 py-0.5 text-[9px] font-bold tracking-normal text-amber-50">
                            {t('江湖')}
                          </span>
                          <span className="h-px w-6 bg-current opacity-40" />
                        </div>
                      </div>

                      <div className="ml-[4%] flex w-[40%] flex-col items-center gap-1.5">
                        {[t('重新开始'), t('载入游戏'), t('游戏设置')].map((btn, idx) => (
                          <div
                            key={btn}
                            className={`w-full max-w-[150px] rounded-md border px-3 py-1 text-center text-[11px] font-semibold tracking-[0.2em] ${
                              idx === 0
                                ? prefs.titleLayout === 'ink'
                                  ? 'border-stone-800 bg-stone-900/90 text-amber-100'
                                  : 'border-amber-400/70 bg-amber-500 text-stone-950'
                                : prefs.titleLayout === 'ink'
                                  ? 'border-stone-700/40 bg-white/40 text-stone-800'
                                  : 'border-stone-600/60 bg-stone-900/65 text-stone-200'
                            }`}
                          >
                            {btn}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`flex items-center justify-between border-t pt-2 text-[10px] ${
                        prefs.titleLayout === 'ink'
                          ? 'border-stone-700/20 text-stone-700'
                          : 'border-white/10 text-stone-300/80'
                      }`}
                    >
                      <span>
                        {mod.meta.name} {t('· 版本')} {mod.meta.version}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          prefs.titleLayout === 'ink'
                            ? 'bg-stone-950/60 text-stone-200 backdrop-blur-xs'
                            : 'bg-black/40 text-stone-300'
                        }`}
                      >
                        {t('标题屏 16:9 实时仿真')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
              <p className="mt-2 text-center text-[11px] text-stone-500">
                {t('「实机水墨右偏羽化」精确还原游戏标题屏（右 64% 区域渐隐羽化），可用于检查右侧主体构图是否被左侧菜单遮挡。')}
              </p>
            </div>
          )}

          {/* MODE 3: MOD STORE HUB CARD PREVIEW */}
          {prefs.mode === 'store' && (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
              {/* Main Store Hero Spread */}
              <div className="overflow-hidden rounded-xl border border-stone-700/80 bg-[#141312] shadow-lg">
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-stone-950">
                  {logoSrc && !logoErr ? (
                    <div className="relative flex h-full w-full items-center justify-center bg-black">
                      {bgSrc && !bgErr && (
                        <img
                          src={bgSrc}
                          alt=""
                          className="absolute inset-0 h-full w-full object-cover opacity-35 blur-[2px]"
                        />
                      )}
                      <img
                        src={logoSrc}
                        alt={mod.meta.name}
                        className="relative z-10 max-h-28 w-4/5 object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.95)]"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141312] via-transparent to-black/25" />
                    </div>
                  ) : bgSrc && !bgErr ? (
                    <>
                      <img
                        src={bgSrc}
                        alt={mod.meta.name}
                        className="h-full w-full object-cover"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141312] via-black/15 to-transparent" />
                    </>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1b1510] via-[#101218] to-[#0a0b0e]">
                      <span className="text-2xl font-bold tracking-[0.2em] text-amber-300/90">
                        {mod.meta.name}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-end justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-stone-100">
                        {mod.meta.name || t('未命名 MOD')}
                      </span>
                      <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        v{mod.meta.version}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-400">
                      {mod.meta.author || t('群侠传创作者')} · {mod.scenes.length} {t('场景 ·')}{' '}
                      {mod.characters.length} {t('角色')}
                    </div>
                    <p className="line-clamp-2 text-xs text-stone-300/90">
                      {mod.meta.description || t('暂无作品简介，可在「工程概览与元信息」中补充。')}
                    </p>
                    {mod.meta.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {mod.meta.tags.slice(0, 5).map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-300">
                      {t('详情')}
                    </span>
                    <span className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950">
                      <Play className="h-3.5 w-3.5 fill-current" /> {t('进入游戏')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Store Sidebar List Item Preview */}
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-stone-800 bg-stone-950/75 p-4">
                <div className="space-y-3">
                  <div className="text-[11px] font-semibold text-stone-300">{t('商城侧栏条目效果')}</div>
                  <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2">
                    <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg border border-stone-700 bg-stone-950">
                      {bgSrc && !bgErr ? (
                        <img src={bgSrc} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] text-amber-300">
                          {mod.meta.name.slice(0, 2)}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-stone-100">
                        {mod.meta.name}
                      </div>
                      <div className="truncate text-[10px] text-stone-400">
                        {mod.meta.author} {t('· 本地工程')}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-stone-800 bg-stone-900/70 p-2.5 text-[10px] leading-relaxed text-stone-400">
                  <div className="mb-1 font-semibold text-stone-300">{t('构图建议')}</div>
                  <div>{t('• 推荐封面比例：16:9（如 1920×1080 或 1280×720）')}</div>
                  <div>{t('• 如同时设置独立 Logo，商城大卡将优先以 Logo 为居中主体')}</div>
                </div>
              </div>
            </div>
          )}

          {/* MODE 4: SIDE-BY-SIDE BANNER + LOGO INSPECTION */}
          {prefs.mode === 'split' && (
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Left: Banner Dropzone */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-stone-200">
                    {t('标题封面 Banner')} <code className="text-stone-500">titleBgUrl</code>
                  </span>
                  <div className="flex items-center gap-2">
                    {bgDims && bgRatio && (
                      <span className="font-mono text-[10px] text-stone-400">
                        {bgDims.w}×{bgDims.h} ({bgRatio.ratioText})
                      </span>
                    )}
                    {bgSrc && !bgErr && (
                      <button
                        type="button"
                        onClick={() => setLightboxTarget('bg')}
                        className="text-amber-300 hover:underline"
                      >
                        {t('全屏')}
                      </button>
                    )}
                  </div>
                </div>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragTarget('bg');
                  }}
                  onDragLeave={() => setDragTarget(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragTarget(null);
                    const files = Array.from(e.dataTransfer.files ?? []);
                    if (files.length > 0) void handleDropImport('bg', files);
                  }}
                  style={prefs.backdrop === 'checker' ? CHECKER_STYLE : undefined}
                  className={`relative flex h-64 items-center justify-center overflow-hidden rounded-xl border ${
                    dragTarget === 'bg'
                      ? 'border-amber-400 ring-2 ring-amber-400/40'
                      : 'border-stone-800 bg-stone-950'
                  }`}
                >
                  {bgSrc && !bgErr ? (
                    <img
                      src={bgSrc}
                      alt="Banner"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0) setBgDims({ w: img.naturalWidth, h: img.naturalHeight });
                      }}
                      onError={() => setBgErr(true)}
                      onDoubleClick={() => setLightboxTarget('bg')}
                      className="h-full w-full cursor-zoom-in object-contain p-2"
                    />
                  ) : (
                    <div className="text-center text-xs text-stone-500">
                      <ImageIcon className="mx-auto mb-1 h-7 w-7 opacity-50" />
                      {t('拖入 Banner 图片至此')}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Logo Dropzone */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-stone-200">
                    {t('标题 Logo 图')} <code className="text-stone-500">titleLogoUrl</code>
                  </span>
                  <div className="flex items-center gap-2">
                    {logoDims && logoRatio && (
                      <span className="font-mono text-[10px] text-stone-400">
                        {logoDims.w}×{logoDims.h} ({logoRatio.ratioText})
                      </span>
                    )}
                    {logoSrc && !logoErr && (
                      <button
                        type="button"
                        onClick={() => setLightboxTarget('logo')}
                        className="text-amber-300 hover:underline"
                      >
                        {t('全屏')}
                      </button>
                    )}
                  </div>
                </div>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragTarget('logo');
                  }}
                  onDragLeave={() => setDragTarget(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragTarget(null);
                    const files = Array.from(e.dataTransfer.files ?? []);
                    if (files.length > 0) void handleDropImport('logo', files);
                  }}
                  style={prefs.backdrop === 'checker' ? CHECKER_STYLE : undefined}
                  className={`relative flex h-64 items-center justify-center overflow-hidden rounded-xl border ${
                    dragTarget === 'logo'
                      ? 'border-amber-400 ring-2 ring-amber-400/40'
                      : 'border-stone-800 bg-stone-950'
                  }`}
                >
                  {logoSrc && !logoErr ? (
                    <img
                      src={logoSrc}
                      alt="Logo"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0) setLogoDims({ w: img.naturalWidth, h: img.naturalHeight });
                      }}
                      onError={() => setLogoErr(true)}
                      onDoubleClick={() => setLightboxTarget('logo')}
                      className="max-h-full max-w-full cursor-zoom-in object-contain p-4"
                    />
                  ) : (
                    <div className="text-center text-xs text-stone-500">
                      <Sparkles className="mx-auto mb-1 h-7 w-7 opacity-50" />
                      {t('未配置透明 Logo（留空时自动使用 MOD 名称排版）')}
                      <div className="mt-1 text-[10px] text-stone-600">{t('可拖入透明底 PNG / SVG')}</div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Telemetry Footer */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-800/80 bg-stone-950/70 px-3 py-2 text-[11px] text-stone-400">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {t('来源：')}<strong className="text-stone-200">{classifyAssetSource(bgRaw)}</strong>
              </span>
              {bgDims && bgRatio && (
                <span>
                  {t('尺寸：')}
                  <strong className="font-mono text-stone-200">
                    {bgDims.w} × {bgDims.h}
                  </strong>{' '}
                  ({bgRatio.ratioText} · {bgRatio.orientationLabel})
                </span>
              )}
              {uploadingTarget && (
                <span className="text-amber-300">{t('正在导入并写入工程资产目录...')}</span>
              )}
            </div>
            <span className="text-[10px] text-stone-500">
              {t('双击画布可全屏 1:1 检查像素 · 支持直接拖放图片文件导入')}
            </span>
          </div>
        </div>
      </SettingsCard>

      {/* Asset Configuration & Quick Presets Card */}
      <SettingsCard
        title={t('封面图、Logo 与标题配乐配置')}
        subtitle={t('上传本地图片、挑选内置图库或直接填写资源路径')}
        icon={<ImageIcon className="h-4 w-4" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-stone-800/80 bg-stone-950/50 p-3.5">
              <ImageAssetField
                label={t('标题背景图 / Banner (titleBgUrl)')}
                value={bgRaw}
                category="ui"
                placeholder={t('/assets/jyx2/ui/roguelike-bg.png 或 assets/ui/...')}
                onChange={(v) =>
                  mutateMod((d) => {
                    ensureJyx2MetaDefaults(d).titleBgUrl = v || undefined;
                  })
                }
              />
            </div>

            <div className="rounded-xl border border-stone-800/80 bg-stone-950/50 p-3.5">
              <ImageAssetField
                label={t('标题 Logo 图 (titleLogoUrl)')}
                value={logoRaw}
                category="ui"
                placeholder={t('透明底 PNG / SVG（留空则使用标题文字）')}
                onChange={(v) =>
                  mutateMod((d) => {
                    ensureJyx2MetaDefaults(d).titleLogoUrl = v || undefined;
                  })
                }
              />
            </div>
          </div>

          {/* Quick Pick Visual Strip for Curated Built-in + Imported UI Images */}
          <div className="space-y-2">
            <FieldLabel
              label={t('快速切换封面素材')}
              hint={t('点击缩略图一键应用为 titleBgUrl（完整缩略预览，不裁切）')}
            />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {CURATED_BUILTIN_BANNERS.map((preset) => {
                const selected = bgRaw === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        ensureJyx2MetaDefaults(d).titleBgUrl = preset.id;
                      })
                    }
                    className={`group overflow-hidden rounded-lg border text-left transition ${
                      selected
                        ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50'
                        : 'border-stone-800 bg-stone-950 hover:border-stone-600'
                    }`}
                  >
                    <div className="flex aspect-video w-full items-center justify-center bg-stone-950 p-1">
                      <img
                        src={withBasePath(preset.id)}
                        alt={t(preset.label)}
                        loading="lazy"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1 border-t border-stone-800/80 px-2 py-1">
                      <span className="truncate text-[10px] text-stone-300">{t(preset.label)}</span>
                      {selected && <Check className="h-3 w-3 shrink-0 text-amber-400" />}
                    </div>
                  </button>
                );
              })}

              {importedUiAssets.slice(0, 6).map((asset) => {
                const selected = bgRaw === asset.path;
                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        ensureJyx2MetaDefaults(d).titleBgUrl = asset.path;
                      })
                    }
                    className={`group overflow-hidden rounded-lg border text-left transition ${
                      selected
                        ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50'
                        : 'border-stone-800 bg-stone-950 hover:border-stone-600'
                    }`}
                  >
                    <div className="flex aspect-video w-full items-center justify-center bg-stone-950 p-1">
                      <ImportedUiMiniThumb path={asset.path} alt={asset.name} />
                    </div>
                    <div className="flex items-center justify-between gap-1 border-t border-stone-800/80 px-2 py-1">
                      <span className="truncate text-[10px] text-emerald-300">
                        {t('[本地]')} {asset.name}
                      </span>
                      {selected && <Check className="h-3 w-3 shrink-0 text-amber-400" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Title BGM */}
          <div className="rounded-xl border border-stone-800/80 bg-stone-950/50 p-3.5">
            <AudioAssetField
              label={t('标题界面背景音乐 (titleMusicId)')}
              value={jm?.titleMusicId ?? '16'}
              kind="bgm"
              onChange={(v) =>
                mutateMod((d) => {
                  ensureJyx2MetaDefaults(d).titleMusicId = v || '16';
                })
              }
            />
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title={t('随机加载图池')}
        subtitle={t('切入场景或战斗时，若目标未配置专属加载图，将从此随机图池中抽取背景图。')}
      >
        <div className="space-y-4">
          <LoadingImagePoolField
            label={t('场景随机加载图池 (sceneLoadingImages)')}
            values={mod.meta.sceneLoadingImages ?? []}
            onChange={(next) =>
              mutateMod((d) => {
                d.meta.sceneLoadingImages = next.length > 0 ? next : undefined;
              })
            }
          />
          <LoadingImagePoolField
            label={t('战斗随机加载图池 (battleLoadingImages)')}
            values={mod.meta.battleLoadingImages ?? []}
            onChange={(next) =>
              mutateMod((d) => {
                d.meta.battleLoadingImages = next.length > 0 ? next : undefined;
              })
            }
          />
          <LoadingImagePoolField
            label={t('通用随机加载图池 (loadingImages)')}
            values={mod.meta.loadingImages ?? []}
            onChange={(next) =>
              mutateMod((d) => {
                d.meta.loadingImages = next.length > 0 ? next : undefined;
              })
            }
          />
        </div>
      </SettingsCard>

      {lightboxTarget === 'bg' && bgSrc && (
        <FullscreenImageLightbox
          src={bgSrc}
          rawPath={bgRaw}
          title={t('{name} · 封面 Banner', { name: mod.meta.name })}
          dims={bgDims}
          onClose={() => setLightboxTarget(null)}
        />
      )}
      {lightboxTarget === 'logo' && logoSrc && (
        <FullscreenImageLightbox
          src={logoSrc}
          rawPath={logoRaw}
          title={t('{name} · 标题 Logo', { name: mod.meta.name })}
          dims={logoDims}
          onClose={() => setLightboxTarget(null)}
        />
      )}
    </div>
  );
};

const ImportedUiMiniThumb: React.FC<{ path: string; alt: string }> = ({ path, alt }) => {
  useLocale();
  const src = useModUiImage(path);
  return src ? (
    <img src={src} alt={alt} className="h-full w-full object-contain" />
  ) : (
    <ImageIcon className="h-4 w-4 text-stone-600" />
  );
};

const LoadingImagePoolField: React.FC<{
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
}> = ({ label, values, onChange }) => {
  useLocale();
  const [draft, setDraft] = useState('');
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <FieldLabel label={label} />
        <span className="text-[11px] text-stone-500">{values.length}</span>
      </div>
      {values.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {values.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="flex items-center gap-2 rounded-lg border border-stone-800 bg-stone-950/70 p-2"
            >
              <div className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-stone-900">
                <ImportedUiMiniThumb path={url} alt={url} />
              </div>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-stone-300">
                {url}
              </span>
              <button
                type="button"
                onClick={() => onChange(values.filter((_, i) => i !== idx))}
                className="shrink-0 rounded p-1 text-stone-500 hover:bg-stone-800 hover:text-rose-300"
                title={t('删除')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <ImageAssetField
            label={t('添加加载图')}
            value={draft}
            category="ui"
            placeholder="assets/ui/loading_01.jpg"
            onChange={(nextVal) => {
              const trimmed = nextVal.trim();
              if (!trimmed) {
                setDraft('');
                return;
              }
              if (!values.includes(trimmed)) onChange([...values, trimmed]);
              setDraft('');
            }}
          />
        </div>
      </div>
    </div>
  );
};
