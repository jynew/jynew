import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useResolvedAsset, useResolvedAssetUrl } from '../../assets/assetResolver';
import { audioEngine } from '../../assets/audioEngine';
import {
  toLuaArray,
  type CustomPanelAction,
  type CustomPanelAudioCue,
  type CustomPanelCardItem,
  type CustomPanelDraftCard,
  type CustomPanelDraftSfx,
  type CustomPanelGridCell,
  type CustomPanelLayerItem,
  type CustomPanelListItem,
  type CustomPanelRarity,
  type CustomPanelSpec,
  type CustomPanelTab,
  type CustomPanelTheme,
  type CustomPanelWidget,
} from '../../core/extensions/coreHookTypes';
import { useGameStore } from '../../store/gameStore';
import {
  gridCellPosition,
  matchPanelKeyBindings,
  normalizeKeyName,
  resolvePanelTickMs,
} from '../../core/extensions/modUiInput';
import { addKeyInterceptor } from './controls/keyIntercept';
import { ItemArt, Portrait, parseRichWuxiaRuns } from './Ink';
import './customPanel.css';
import { t as tr, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const RARITY_LABELS: Record<CustomPanelRarity, string> = {
  common: '凡品',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
  mythic: '绝世',
};

const EMBER_SEEDS = [
  { x: '8%', dur: '6.8s', delay: '0s', drift: '14px' },
  { x: '17%', dur: '8.2s', delay: '-2.1s', drift: '-18px' },
  { x: '29%', dur: '7.4s', delay: '-4.2s', drift: '22px' },
  { x: '41%', dur: '6.2s', delay: '-1.3s', drift: '-12px' },
  { x: '54%', dur: '7.9s', delay: '-3.5s', drift: '16px' },
  { x: '66%', dur: '6.5s', delay: '-0.8s', drift: '-20px' },
  { x: '78%', dur: '8.6s', delay: '-5.0s', drift: '15px' },
  { x: '89%', dur: '7.1s', delay: '-2.6s', drift: '-16px' },
  { x: '23%', dur: '9.0s', delay: '-6.1s', drift: '24px' },
  { x: '72%', dur: '7.7s', delay: '-4.8s', drift: '-14px' },
];

const SPARK_VECTORS = [
  { sx: '0px', sy: '-105px' },
  { sx: '76px', sy: '-78px' },
  { sx: '108px', sy: '-8px' },
  { sx: '72px', sy: '68px' },
  { sx: '0px', sy: '98px' },
  { sx: '-72px', sy: '68px' },
  { sx: '-108px', sy: '-8px' },
  { sx: '-76px', sy: '-78px' },
];

function adaptColorForTheme(color: string | undefined, theme: CustomPanelTheme): string | undefined {
  if (!color) return undefined;
  if (theme === 'ink') {
    return `color-mix(in srgb, ${color} 58%, #1d160e)`;
  }
  return `color-mix(in srgb, ${color} 72%, #fff3d6)`;
}

function renderPanelRichText(raw: string, theme: CustomPanelTheme): React.ReactNode {
  const localized = tMod(raw);
  const runs = parseRichWuxiaRuns(String(localized ?? ''));
  if (runs.length === 0) return localized;
  return runs.map((run, idx) => {
    if (!run.color && !run.sizeEm && !run.bold && !run.italic) {
      return <React.Fragment key={idx}>{run.text}</React.Fragment>;
    }
    const style: React.CSSProperties = {};
    if (run.color) style.color = adaptColorForTheme(run.color, theme);
    if (run.sizeEm) style.fontSize = `${run.sizeEm}em`;
    if (run.italic) style.fontStyle = 'italic';
    const isBold = Boolean(run.bold || run.color);
    return (
      <span key={idx} style={style} className={isBold ? 'font-bold' : undefined}>
        {run.text}
      </span>
    );
  });
}

function normalizeRarity(raw?: string): CustomPanelRarity {
  const v = (raw ?? '').toLowerCase();
  if (v === 'mythic' || v === '绝世') return 'mythic';
  if (v === 'legendary' || v === '传说') return 'legendary';
  if (v === 'epic' || v === '史诗') return 'epic';
  if (v === 'rare' || v === '稀有') return 'rare';
  return 'common';
}

const CornerFret: React.FC<{ pos: 'tl' | 'tr' | 'bl' | 'br' }> = ({ pos }) => { useLocale(); return (
  <svg
    className={`cp-corner cp-corner--${pos}`}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M2 22V2H22M2 8H8V2M6 14V6H14"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
    />
  </svg>
); };

const CelestialAltarBackdrop: React.FC = () => { useLocale(); return (
  <div className="cp-ritual-bg" aria-hidden="true">
    <div className="cp-ritual-glow" />
    <svg className="cp-ritual-ring" viewBox="0 0 400 400" fill="none">
      <circle cx="200" cy="200" r="186" stroke="currentColor" strokeWidth="1" strokeDasharray="6 6" />
      <circle cx="200" cy="200" r="168" stroke="currentColor" strokeWidth="0.8" />
      <circle cx="200" cy="200" r="134" stroke="currentColor" strokeWidth="1" strokeDasharray="2 8" />
      <polygon
        points="200,20 327,73 380,200 327,327 200,380 73,327 20,200 73,73"
        stroke="currentColor"
        strokeWidth="0.9"
      />
      <polygon
        points="200,44 310,90 356,200 310,310 200,356 90,310 44,200 90,90"
        stroke="currentColor"
        strokeWidth="0.6"
        opacity="0.7"
      />
    </svg>
    <svg className="cp-ritual-ring cp-ritual-ring--inner" viewBox="0 0 300 300" fill="none">
      <circle cx="150" cy="150" r="132" stroke="currentColor" strokeWidth="1" strokeDasharray="10 6" />
      <circle cx="150" cy="150" r="98" stroke="currentColor" strokeWidth="0.8" />
    </svg>
    <div className="cp-embers">
      {EMBER_SEEDS.map((e, i) => (
        <span
          key={i}
          className="cp-ember"
          style={
            {
              '--x': e.x,
              '--dur': e.dur,
              '--delay': e.delay,
              '--drift': e.drift,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  </div>
); };

const CardArtVisual: React.FC<{
  artUrl?: string;
  itemIconId?: string;
  portraitId?: string;
  glyph?: string;
  name: string;
  draft?: boolean;
}> = ({ artUrl, itemIconId, portraitId, glyph, name, draft = false }) => {
  useLocale();
  const resolvedArt = useResolvedAssetUrl(artUrl);
  const displayName = tMod(name);
  if (resolvedArt) {
    return <img src={resolvedArt} alt={displayName} draggable={false} />;
  }
  if (portraitId !== undefined && portraitId !== '') {
    return <Portrait id={portraitId} name={displayName} />;
  }
  if (itemIconId !== undefined && itemIconId !== '') {
    return <ItemArt item={{ name, iconId: itemIconId }} />;
  }
  const char = (tMod(glyph) || displayName || tr('运')).trim().slice(0, 1);
  return <span className={draft ? 'cp-draft-glyph' : undefined}>{char}</span>;
};

/** MOD image (`assets/...`) or URL, resolved through the active MOD's asset resolver. */
const PanelImage: React.FC<{ src?: string; alt?: string; className?: string; style?: React.CSSProperties }> = ({
  src,
  alt = '',
  className,
  style,
}) => {
  const url = useResolvedAssetUrl(src);
  if (!url) return null;
  return <img src={url} alt={alt} className={className} style={style} draggable={false} />;
};

const PanelBackdropImage: React.FC<{ src?: string; fit?: string; opacity?: number }> = ({ src, fit, opacity }) => {
  const url = useResolvedAssetUrl(src);
  if (!url) return null;
  return (
    <div
      className="cp-bg-image"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${url}")`,
        backgroundSize: fit === 'fill' ? '100% 100%' : fit === 'contain' ? 'contain' : 'cover',
        opacity: typeof opacity === 'number' ? Math.min(1, Math.max(0, opacity)) : 1,
      }}
    />
  );
};

const PanelImageStage: React.FC<{
  widget: Extract<CustomPanelWidget, { kind: 'image' }>;
  theme: CustomPanelTheme;
  fullViewport?: boolean;
}> = ({ widget, theme, fullViewport }) => {
  const { url: resolved, pending } = useResolvedAsset(widget.src);
  const [zoomed, setZoomed] = useState(false);
  const [lightboxActual, setLightboxActual] = useState(false);
  const [actualSize, setActualSize] = useState(
    widget.sizing === 'actual' || widget.maxHeight === 'none'
  );
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const zoomable = widget.zoomable !== false;
  const isFlexibleHeight =
    widget.maxHeight === 'auto' ||
    widget.maxHeight === 'none' ||
    (fullViewport && widget.maxHeight === undefined);
  const fixedMaxHeight = isFlexibleHeight
    ? undefined
    : Math.max(120, Math.min(2400, Number(widget.maxHeight) || 440));
  const sideLines = toLuaArray<string>(widget.sideLines);
  const hasSide = Boolean(widget.sideTitle || sideLines.length > 0);

  useEffect(() => {
    setFailed(false);
    setNaturalSize(null);
  }, [resolved]);

  useEffect(() => {
    setActualSize(widget.sizing === 'actual' || widget.maxHeight === 'none');
  }, [widget.sizing, widget.maxHeight]);

  useEffect(() => {
    if (!zoomed) {
      setLightboxActual(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoomed]);

  const imgStyle: React.CSSProperties = actualSize
    ? {
        maxWidth: 'none',
        maxHeight: 'none',
        width: 'auto',
        height: 'auto',
        objectFit: 'none',
      }
    : fixedMaxHeight !== undefined
      ? {
          maxHeight: `${fixedMaxHeight}px`,
          objectFit: widget.fit === 'cover' ? 'cover' : 'contain',
        }
      : {
          maxWidth: '100%',
          maxHeight: '100%',
          width: 'auto',
          height: 'auto',
          objectFit: widget.fit === 'cover' ? 'cover' : 'contain',
        };

  return (
    <div
      className={`cp-image-stage ${hasSide ? 'cp-image-stage--split' : ''} ${
        isFlexibleHeight ? 'cp-image-stage--flex' : ''
      }`}
      data-testid="custom-panel-image-widget"
    >
      <div className={`cp-image-frame ${isFlexibleHeight ? 'cp-image-frame--flex' : ''}`}>
        {resolved && !failed && (isFlexibleHeight || widget.sizing !== undefined) && (
          <div className="cp-image-toolbar">
            {naturalSize && (
              <span className="cp-image-dims">
                {naturalSize.w}×{naturalSize.h}
              </span>
            )}
            <button
              type="button"
              className="cp-image-toggle"
              onClick={() => setActualSize((v) => !v)}
            >
              {actualSize ? tr('适应窗口') : tr('100% 原图')}
            </button>
          </div>
        )}
        <div
          className={`cp-image-viewport ${actualSize ? 'cp-image-viewport--actual' : ''} ${
            isFlexibleHeight ? 'cp-image-viewport--flex' : ''
          }`}
        >
          {resolved && !failed ? (
            <img
              src={resolved}
              alt={widget.alt ? tMod(widget.alt) : ''}
              className={`cp-image-el ${zoomable ? 'cp-image-el--zoomable' : ''} ${
                actualSize ? 'cp-image-el--actual' : ''
              }`}
              style={imgStyle}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
                }
              }}
              onClick={() => {
                if (zoomable) setZoomed(true);
              }}
              onError={() => setFailed(true)}
              draggable={false}
            />
          ) : pending ? (
            <div className="cp-image-missing">{tr('载入中...')}</div>
          ) : (
            <div className="cp-image-missing">
              {tr('图片未能加载（请检查数据包是否包含该编号的图片文件）')}
            </div>
          )}
        </div>
        {widget.caption && (
          <div className="cp-image-caption">{renderPanelRichText(widget.caption, theme)}</div>
        )}
      </div>
      {hasSide && (
        <div className="cp-image-side">
          {widget.sideTitle && (
            <div className="cp-image-side-title">{renderPanelRichText(widget.sideTitle, theme)}</div>
          )}
          {sideLines.map((ln, i) => (
            <p key={i} className="cp-image-side-line">
              {renderPanelRichText(ln, theme)}
            </p>
          ))}
        </div>
      )}
      {zoomed && resolved && !failed && (
        <div
          className={`cp-image-lightbox ${lightboxActual ? 'cp-image-lightbox--actual' : ''}`}
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomed(false)}
        >
          <img
            src={resolved}
            alt={widget.alt ? tMod(widget.alt) : ''}
            className={`cp-image-lightbox-img ${
              lightboxActual ? 'cp-image-lightbox-img--actual' : ''
            }`}
            onClick={(e) => {
              e.stopPropagation();
              setLightboxActual((v) => !v);
            }}
            draggable={false}
          />
          <div className="cp-image-lightbox-tools" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="cp-image-lightbox-mode"
              onClick={() => setLightboxActual((v) => !v)}
            >
              {lightboxActual ? tr('适应窗口') : tr('100% 原图')}
            </button>
            <button
              type="button"
              className="cp-image-lightbox-close"
              onClick={() => setZoomed(false)}
              aria-label={tr('关闭大图预览')}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/** Calls a MOD API outside the story wrapper (ticks, keys, hold buttons) and redraws the panel. */
async function callPanelApi(panelId: string, apiName: string, args: unknown[]): Promise<boolean> {
  const store = useGameStore.getState();
  const rt = store.modExtensionRuntime;
  if (!rt || rt.isDisposed() || !rt.hasCustomApi(apiName)) return false;
  try {
    await rt.callCustomApi(apiName, args);
    return true;
  } catch (err) {
    store.pushToast(
      tr('自定义 API【{apiName}】异常: {message}', { apiName, message: (err as Error).message }),
      'warn'
    );
    return false;
  } finally {
    if (useGameStore.getState().activeCustomPanel?.panelId === panelId) {
      useGameStore.getState().refreshCustomPanel();
    }
  }
}

interface CardDraftStageProps {
  widget: Extract<CustomPanelWidget, { kind: 'cardDraft' }>;
  theme: CustomPanelTheme;
  onTriggerAction: (act: CustomPanelAction) => Promise<void>;
}

const CardDraftStage: React.FC<CardDraftStageProps> = ({ widget, theme, onTriggerAction }) => {
  useLocale();
  const cards = toLuaArray<CustomPanelDraftCard>(widget.cards);
  const sfx: CustomPanelDraftSfx | undefined = widget.sfx;
  const revealMode = widget.revealMode ?? 'flip';

  const [revealedIds, setRevealedIds] = useState<Set<string>>(() =>
    revealMode === 'instant' || widget.selectedCardId
      ? new Set(cards.map((c) => c.id))
      : new Set()
  );
  const [burstMap, setBurstMap] = useState<Record<string, number>>({});
  const [pendingPickId, setPendingPickId] = useState<string | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const lastHoverSfxRef = useRef(0);
  const prevDraftIdRef = useRef<string | null>(null);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timersRef.current.delete(t);
      fn();
    }, ms);
    timersRef.current.add(t);
    return t;
  }, []);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) clearTimeout(t);
      timersRef.current.clear();
    };
  }, []);

  // Reset reveal state & play deal sounds whenever `draftId` changes (new draw or reroll)
  useEffect(() => {
    if (prevDraftIdRef.current === widget.draftId) return;
    prevDraftIdRef.current = widget.draftId;
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current.clear();

    setPendingPickId(null);
    setBurstMap({});
    const initialRevealed =
      revealMode === 'instant' || widget.selectedCardId
        ? new Set(cards.map((c) => c.id))
        : new Set<string>();
    setRevealedIds(initialRevealed);

    if (sfx?.open) {
      audioEngine.playCue(sfx.open);
    }
    if (sfx?.deal) {
      cards.forEach((_c, idx) => {
        schedule(() => audioEngine.playCue(sfx.deal), 90 + idx * 135);
      });
    }
  }, [widget.draftId, revealMode, widget.selectedCardId, cards, sfx, schedule]);

  // If external state marks a card chosen, ensure all cards show face up
  useEffect(() => {
    if (widget.selectedCardId) {
      setRevealedIds(new Set(cards.map((c) => c.id)));
    }
  }, [widget.selectedCardId, cards]);

  const flipCard = useCallback(
    (card: CustomPanelDraftCard) => {
      setRevealedIds((prev) => {
        if (prev.has(card.id)) return prev;
        const next = new Set(prev);
        next.add(card.id);
        return next;
      });
      if (sfx?.flip) {
        audioEngine.playCue(sfx.flip);
      }
      const rarity = normalizeRarity(card.rarity);
      schedule(() => {
        setBurstMap((prev) => ({ ...prev, [card.id]: Date.now() }));
        const revealCue = sfx?.revealByRarity?.[rarity];
        if (revealCue) {
          audioEngine.playCue(revealCue);
        }
      }, 185);
    },
    [sfx, schedule]
  );

  const handleRevealAll = () => {
    const unflipped = cards.filter((c) => !revealedIds.has(c.id));
    unflipped.forEach((card, idx) => {
      schedule(() => flipCard(card), idx * 210);
    });
  };

  const handlePickCard = (card: CustomPanelDraftCard) => {
    if (pendingPickId || widget.selectedCardId || card.disabled || card.action.disabled) return;
    setPendingPickId(card.id);
    const pickSfx: string | CustomPanelAudioCue | undefined = card.action.sfx ?? sfx?.select;
    if (pickSfx) {
      audioEngine.playCue(pickSfx);
    }
    schedule(() => {
      void onTriggerAction({ ...card.action, sfx: undefined }).finally(() => {
        setPendingPickId(null);
      });
    }, 430);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * 11;
    const ry = (px - 0.5) * 13;
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };

  const handleMouseEnter = () => {
    if (!sfx?.hover) return;
    const now = Date.now();
    if (now - lastHoverSfxRef.current < 95) return;
    lastHoverSfxRef.current = now;
    audioEngine.playCue(sfx.hover);
  };

  const chosenId = pendingPickId ?? widget.selectedCardId ?? null;
  const unflippedCount = cards.filter((c) => !revealedIds.has(c.id)).length;

  return (
    <div className="cp-draft-stage" data-testid="custom-panel-card-draft">
      {(widget.prompt || widget.hint || (unflippedCount > 0 && !chosenId)) && (
        <div className="cp-draft-header-row">
          {(widget.prompt || widget.hint) && (
            <div className="cp-draft-header">
              {widget.prompt && (
                <div className="cp-draft-prompt">{renderPanelRichText(widget.prompt, theme)}</div>
              )}
              {widget.hint && (
                <div className="cp-draft-hint">{renderPanelRichText(widget.hint, theme)}</div>
              )}
            </div>
          )}
          {unflippedCount > 0 && !chosenId && (
            <div className="cp-draft-controls">
              <button
                type="button"
                data-testid="custom-panel-draft-reveal-all"
                className="cp-btn cp-btn--gold"
                onClick={handleRevealAll}
              >
                <Sparkles size={15} />
                {(tMod(widget.revealAllLabel) || tr('一键全揭')).replace(/^[✦✧✨]\s*/, '')}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="cp-draft-grid">
        {cards.map((card, idx) => {
          const rarity = normalizeRarity(card.rarity);
          const rarityText = card.rarityLabel ? tMod(card.rarityLabel) : tr(RARITY_LABELS[rarity]);
          const isFlipped = revealedIds.has(card.id);
          const isChosen = chosenId === card.id;
          const isDimmed = Boolean(chosenId && !isChosen);
          const burstKey = burstMap[card.id];
          const tags = card.tags ? toLuaArray<string>(card.tags) : [];
          const isHighRarity = rarity === 'legendary' || rarity === 'mythic';

          return (
            <div
              key={`${widget.draftId}_${card.id}`}
              data-testid={`custom-panel-draft-card-${card.id}`}
              data-flipped={isFlipped ? 'true' : 'false'}
              data-rarity={rarity}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
              onMouseEnter={handleMouseEnter}
              style={{ '--deal-idx': idx } as React.CSSProperties}
              className={`cp-draft-slot cp-draft-slot--${rarity} ${
                isChosen ? 'cp-draft-slot--chosen' : ''
              } ${isDimmed ? 'cp-draft-slot--dimmed' : ''} ${
                card.disabled ? 'cp-draft-slot--disabled' : ''
              }`}
            >
              {burstKey && (
                <div key={burstKey} className="cp-draft-burst" aria-hidden="true">
                  <div className="cp-draft-shockwave" />
                  {isHighRarity && <div className="cp-draft-pillar" />}
                  {SPARK_VECTORS.map((sv, si) => (
                    <span
                      key={si}
                      className="cp-draft-spark"
                      style={{ '--sx': sv.sx, '--sy': sv.sy } as React.CSSProperties}
                    />
                  ))}
                </div>
              )}

              <div className="cp-draft-tilt">
                <div
                  className={`cp-draft-card-3d ${isFlipped ? 'cp-draft-card-3d--flipped' : ''}`}
                  onClick={() => {
                    if (!isFlipped) {
                      flipCard(card);
                    } else {
                      handlePickCard(card);
                    }
                  }}
                >
                  {/* Face-Down Card Back */}
                  <div className="cp-draft-face cp-draft-back">
                    <svg className="cp-draft-back-svg" viewBox="0 0 220 340" fill="none" aria-hidden="true">
                      <rect x="6" y="6" width="208" height="328" stroke="currentColor" strokeWidth="1" strokeDasharray="4 4" />
                      <path d="M18 34 V18 H34 M186 18 H202 V34 M18 306 V322 H34 M186 322 H202 V306" stroke="currentColor" strokeWidth="1.6" />
                      <polygon points="110,24 196,170 110,316 24,170" stroke="currentColor" strokeWidth="0.9" opacity="0.6" />
                      <circle cx="110" cy="170" r="82" stroke="currentColor" strokeWidth="0.8" strokeDasharray="3 5" />
                    </svg>
                    <div className="cp-draft-back-halo" />
                    <div className="cp-draft-back-ring">
                      <span className="cp-draft-back-title">
                        {tMod(card.cardBackTitle) || tMod(widget.cardBackTitle) || tr('天命')}
                      </span>
                    </div>
                    <div className="cp-draft-back-sub">
                      {tMod(card.cardBackSubtitle) || (isHighRarity ? tr('✦ 瑞气盈门 · 似有奇缘 ✦') : tr('气运潜藏 · 静待启封'))}
                    </div>
                    <div className="cp-draft-back-tap">
                      {card.disabled ? tr('查看详情') : tr('点击揭签')}
                    </div>
                  </div>

                  {/* Face-Up Revealed Card Front */}
                  <div className="cp-draft-face cp-draft-front">
                    <div className="cp-draft-sheen" />
                    {burstKey && <div key={`foil_${burstKey}`} className="cp-draft-foil-sweep" />}
                    {isChosen && (
                      <div className="cp-draft-chosen-stamp">
                        {card.selectedLabel ? tMod(card.selectedLabel) : tr('天命已定')}
                      </div>
                    )}

                    <div className="cp-draft-top-bar">
                      <span className="cp-draft-rarity-pill">{rarityText}</span>
                      {(card.category || card.badge) && (
                        <span className="cp-draft-category">{tMod(card.category || card.badge)}</span>
                      )}
                    </div>

                    <div className="cp-draft-titles">
                      <div className="cp-draft-title">{tMod(card.title)}</div>
                      {card.subtitle && <div className="cp-draft-sub">{tMod(card.subtitle)}</div>}
                    </div>

                    <div className="cp-draft-art-stage">
                      <div className="cp-draft-art-aura" />
                      <div className="cp-draft-art-ring">
                        <CardArtVisual
                          artUrl={card.artUrl}
                          itemIconId={card.itemIconId}
                          portraitId={card.portraitId}
                          glyph={card.glyph}
                          name={card.title}
                          draft
                        />
                      </div>
                    </div>

                    {card.highlight && (
                      <div className="cp-draft-highlight">
                        {renderPanelRichText(card.highlight, 'ritual')}
                      </div>
                    )}

                    {card.description && (
                      <div className="cp-draft-desc">
                        {renderPanelRichText(card.description, 'ritual')}
                      </div>
                    )}

                    {tags.length > 0 && (
                      <div className="cp-draft-tags">
                        {tags.map((t, ti) => (
                          <span key={`${card.id}_dtag_${ti}`} className="cp-tag">
                            {tMod(t)}
                          </span>
                        ))}
                      </div>
                    )}

                    {card.flavor && <div className="cp-draft-flavor">「{tMod(card.flavor)}」</div>}

                    <button
                      type="button"
                      className="cp-draft-cta"
                      data-testid={`custom-panel-action-${card.action.id}`}
                      disabled={
                        !isFlipped ||
                        Boolean(chosenId) ||
                        card.disabled ||
                        card.action.disabled
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePickCard(card);
                      }}
                    >
                      {isChosen
                        ? (card.selectedLabel ? tMod(card.selectedLabel) : tr('已择此天命'))
                        : card.disabled && card.disabledReason
                          ? tMod(card.disabledReason)
                          : tMod(card.action.label)}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** A text widget; with `height` it is a scrolling box that may follow its newest line. */
function TextBlock({
  height,
  stickToBottom,
  count,
  children,
}: {
  height?: number;
  stickToBottom?: boolean;
  count: number;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const fixed = Number(height) > 0 ? Math.max(80, Number(height)) : undefined;
  useLayoutEffect(() => {
    if (fixed && stickToBottom && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [fixed, stickToBottom, count]);
  return (
    <div
      ref={box}
      className={'cp-text-block' + (fixed ? ' cp-text-block--scroll' : '')}
      style={fixed ? { height: `min(${fixed}px, 60cqh)` } : undefined}
      data-scroll={fixed ? 'detail' : undefined}
      tabIndex={fixed ? 0 : undefined}
    >
      {children}
    </div>
  );
}

/**
 * Sandboxed declarative UI panel rendered on demand when a MOD calls `jyx3.ui.openPanel(panelId, params)`
 * and provides a `ui.renderCustomPanel` hook. Zero raw HTML/JS execution — styled in JYX3 Ink-Wash & Ritual Wuxia themes.
 */
export const CustomModPanelModal: React.FC = () => {
  useLocale();
  const {
    activeCustomPanel,
    modExtensionRuntime,
    runtime,
    battle,
    closeCustomPanel,
    setCustomPanelTab,
    refreshCustomPanel,
    invokeCustomLuaApi,
  } = useGameStore();

  const openedPanelKeyRef = useRef<string | null>(null);
  const openedAtRef = useRef(0);
  const specRef = useRef<CustomPanelSpec | undefined>(undefined);
  const dismissRef = useRef<(force?: boolean) => void>(() => {});
  const heldRef = useRef<Map<string, string>>(new Map());

  const spec =
    activeCustomPanel && modExtensionRuntime?.hasHook('ui.renderCustomPanel')
      ? (modExtensionRuntime.invokeHookSync(
          'ui.renderCustomPanel',
          {
            panelId: activeCustomPanel.panelId,
            activeTabId: activeCustomPanel.activeTabId,
            params: activeCustomPanel.params ?? {},
            runtime: runtime ?? undefined,
            battle: battle ?? undefined,
          },
          () => undefined
        ) as CustomPanelSpec | undefined)
      : undefined;

  useEffect(() => {
    if (!activeCustomPanel) {
      openedPanelKeyRef.current = null;
      return;
    }
    const key = activeCustomPanel.panelId;
    if (openedPanelKeyRef.current !== key) {
      openedPanelKeyRef.current = key;
      openedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (spec?.openSfx) {
        audioEngine.playCue(spec.openSfx);
      }
    }
  }, [activeCustomPanel, spec?.openSfx]);

  specRef.current = spec && typeof spec === 'object' ? spec : undefined;
  const livePanelId = activeCustomPanel && spec && typeof spec === 'object' ? activeCustomPanel.panelId : null;
  const tickMs = resolvePanelTickMs(spec?.tickMs, spec?.onTickApi);
  const tickApi = spec?.onTickApi;
  const bg = spec && typeof spec === 'object' ? spec.background : undefined;

  // Realtime panels: call `onTickApi` with [panelId, elapsedMs]; a slow tick skips beats.
  useEffect(() => {
    if (!livePanelId || tickMs === null || !tickApi) return;
    let busy = false;
    const timer = setInterval(() => {
      if (busy || (typeof document !== 'undefined' && document.hidden)) return;
      busy = true;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      void callPanelApi(livePanelId, tickApi, [livePanelId, Math.round(now - openedAtRef.current)]).finally(() => {
        busy = false;
      });
    }, tickMs);
    return () => clearInterval(timer);
  }, [livePanelId, tickMs, tickApi]);

  // Panel key bindings and Esc policy, ahead of the engine's navigation keys.
  useEffect(() => {
    if (!livePanelId) return;
    return addKeyInterceptor((event, ctx) => {
      if (ctx.scope !== 'custom-panel') return false;
      const cur = specRef.current;
      if (!cur) return false;
      const bound = matchPanelKeyBindings(cur.keyBindings, ctx.key, ctx.phase, event.repeat);
      if (bound.length > 0) {
        for (const b of bound) {
          const args = b.actionArgs ? toLuaArray<unknown>(b.actionArgs) : [livePanelId, ctx.key, ctx.phase];
          void callPanelApi(livePanelId, b.actionApi, args);
        }
        return true;
      }
      // Swallow auto-repeat / key-up of bound keys so they never leak into navigation.
      if (toLuaArray<{ key?: string }>(cur.keyBindings).some((b) => normalizeKeyName(b?.key) === ctx.key)) {
        return true;
      }
      if (ctx.key === 'escape' && ctx.phase === 'down') {
        if (cur.closeOnEsc === false) return true;
        if (cur.closeOnEsc === true && cur.closable === false) {
          dismissRef.current(true);
          return true;
        }
      }
      return false;
    });
  }, [livePanelId]);

  // Release held buttons when the panel goes away.
  useEffect(() => {
    if (!livePanelId) return;
    const held = heldRef.current;
    return () => {
      for (const [id, api] of held) void callPanelApi(livePanelId, api, [id, 'up']);
      held.clear();
    };
  }, [livePanelId]);

  if (!activeCustomPanel) return null;

  if (!spec || typeof spec !== 'object' || !spec.title) {
    return (
      <div className="ink-shade" role="alertdialog" data-layer="75" data-game-scope="custom-error">
        <section className="ink-dialog ink-paper">
          <h2>{tr('面板暂不可用')}</h2>
          <p>{tr('无法显示此作品的面板「{id}」。', { id: activeCustomPanel.panelId })}</p>
          <button
            className="ink-primary"
            data-default
            data-command="back"
            onClick={() => closeCustomPanel(activeCustomPanel.panelId)}
          >
            {tr('返回')}
          </button>
        </section>
      </div>
    );
  }

  const theme: CustomPanelTheme = spec.theme === 'ritual' ? 'ritual' : 'ink';
  const tabs = spec.tabs ? toLuaArray<CustomPanelTab>(spec.tabs) : [];
  const resolvedTabId =
    activeCustomPanel.activeTabId && tabs.some((t) => t.id === activeCustomPanel.activeTabId)
      ? activeCustomPanel.activeTabId
      : spec.activeTabId && tabs.some((t) => t.id === spec.activeTabId)
        ? spec.activeTabId
        : tabs[0]?.id;
  const activeTab = tabs.find((t) => t.id === resolvedTabId);
  const widgets = activeTab
    ? toLuaArray<CustomPanelWidget>(activeTab.widgets)
    : toLuaArray<CustomPanelWidget>(spec.widgets);
  const headerBadges = spec.headerBadges
    ? toLuaArray<{ label: string; value: string; color?: string }>(spec.headerBadges)
    : [];
  const footerActions = spec.footerActions
    ? toLuaArray<CustomPanelAction>(spec.footerActions)
    : [];
  const closable = spec.closable !== false;
  const sizeKey = spec.size ?? 'lg';

  const handleDismiss = (force = false) => {
    if (!closable && !force) return;
    const panelId = activeCustomPanel.panelId;
    const onCloseApi = spec.onCloseApi;
    const onCloseArgs = spec.onCloseArgs ? toLuaArray<unknown>(spec.onCloseArgs) : [panelId];
    closeCustomPanel(panelId);
    if (onCloseApi) {
      void invokeCustomLuaApi(onCloseApi, onCloseArgs);
    }
  };
  dismissRef.current = handleDismiss;

  const panelId = activeCustomPanel.panelId;
  const holdStart = (act: CustomPanelAction) => {
    if (!act.holdApi || act.disabled || heldRef.current.has(act.id)) return;
    heldRef.current.set(act.id, act.holdApi);
    if (act.sfx) audioEngine.playCue(act.sfx);
    void callPanelApi(panelId, act.holdApi, [act.id, 'down']);
  };
  const holdEnd = (act: CustomPanelAction) => {
    const api = heldRef.current.get(act.id);
    if (!api) return;
    heldRef.current.delete(act.id);
    void callPanelApi(panelId, api, [act.id, 'up']);
  };

  const triggerAction = async (act: CustomPanelAction) => {
    if (act.disabled || !act.actionApi) return;
    if (act.sfx) {
      audioEngine.playCue(act.sfx);
    }
    const args = act.actionArgs ? toLuaArray<unknown>(act.actionArgs) : [];
    await invokeCustomLuaApi(act.actionApi, args);
    if (act.closeAfter) {
      closeCustomPanel(activeCustomPanel.panelId);
    } else {
      refreshCustomPanel();
    }
  };

  const renderActionBtn = (act: CustomPanelAction, compact = false) => {
    const tone = act.tone ?? 'gold';
    if (act.holdApi) {
      return (
        <button
          key={act.id}
          type="button"
          disabled={act.disabled}
          data-testid={`custom-panel-action-${act.id}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            holdStart(act);
          }}
          onPointerUp={() => holdEnd(act)}
          onPointerCancel={() => holdEnd(act)}
          onLostPointerCapture={() => holdEnd(act)}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => {
            // Keyboard / gamepad activation: one press = down + up.
            if (e.detail === 0) {
              holdStart(act);
              holdEnd(act);
            }
          }}
          className={`cp-btn cp-btn--${tone} cp-btn--hold ${compact ? 'cp-btn--compact' : ''}`}
        >
          {tMod(act.label)}
        </button>
      );
    }
    return (
      <button
        key={act.id}
        type="button"
        disabled={act.disabled}
        data-testid={`custom-panel-action-${act.id}`}
        onClick={() => void triggerAction(act)}
        className={`cp-btn cp-btn--${tone} ${compact ? 'cp-btn--compact' : ''}`}
      >
        {tMod(act.label)}
      </button>
    );
  };

  const renderWidget = (w: CustomPanelWidget, idx: number) => {
    if (!w || typeof w !== 'object') return null;

    if (w.kind === 'banner') {
      const tone = w.tone ?? 'gold';
      return (
        <div key={`w_banner_${idx}`} className={`cp-banner cp-banner--${tone}`}>
          <div className="cp-banner-main">
            <div className="cp-banner-title">
              <span className="cp-banner-ornament" aria-hidden="true">
                ✦
              </span>
              <span>{renderPanelRichText(w.title, theme)}</span>
            </div>
            {w.subtitle && (
              <div className="cp-banner-sub">{renderPanelRichText(w.subtitle, theme)}</div>
            )}
          </div>
          {(w.badge || w.action) && (
            <div className="cp-banner-side">
              {w.badge && <span className="cp-banner-badge">{tMod(w.badge)}</span>}
              {w.action && renderActionBtn(w.action, true)}
            </div>
          )}
        </div>
      );
    }

    if (w.kind === 'stats') {
      const items = toLuaArray<{ label: string; value: string; sub?: string; color?: string }>(
        w.items
      );
      const cols = w.columns === 2 ? 2 : w.columns === 4 ? 4 : 3;
      return (
        <div key={`w_stats_${idx}`} className={`cp-stats cp-stats--${cols}`}>
          {items.map((st, i) => (
            <div key={`${st.label}_${i}`} className="cp-stat-cell">
              <div className="cp-stat-label">{tMod(st.label)}</div>
              <div
                className="cp-stat-value"
                style={{ color: adaptColorForTheme(st.color, theme) }}
              >
                {tMod(st.value)}
              </div>
              {st.sub && <div className="cp-stat-sub">{tMod(st.sub)}</div>}
            </div>
          ))}
        </div>
      );
    }

    if (w.kind === 'progress') {
      const max = Math.max(1, Number(w.max) || 1);
      const val = Math.max(0, Number(w.value) || 0);
      const pct = Math.min(100, Math.round((val / max) * 100));
      const fillBg =
        theme === 'ink'
          ? 'linear-gradient(90deg, #986223, #c48731 55%, #a32e24)'
          : `linear-gradient(90deg, #b8822e, ${w.color || '#f4c762'})`;
      return (
        <div key={`w_prog_${idx}`} className="cp-progress">
          <div className="cp-progress-top">
            <span className="cp-progress-label">{tMod(w.label)}</span>
            <span className="cp-progress-hint">{tMod(w.hint) || `${val} / ${max} (${pct}%)`}</span>
          </div>
          <div className="cp-progress-track">
            <div
              className="cp-progress-fill"
              style={{
                width: `${pct}%`,
                background: fillBg,
                transition:
                  typeof w.animateMs === 'number' && w.animateMs >= 0
                    ? `width ${Math.round(w.animateMs)}ms linear`
                    : undefined,
              }}
            />
          </div>
        </div>
      );
    }

    if (w.kind === 'text') {
      const lines = toLuaArray<string>(w.lines);
      return (
        <TextBlock key={`w_text_${idx}`} height={w.height} stickToBottom={w.stickToBottom} count={lines.length}>
          {lines.map((ln, i) => (
            <div key={i}>{renderPanelRichText(ln, theme)}</div>
          ))}
        </TextBlock>
      );
    }

    if (w.kind === 'cards') {
      const cards = toLuaArray<CustomPanelCardItem>(w.items);
      const cols = w.columns === 1 ? 1 : w.columns === 3 ? 3 : 2;
      return (
        <div key={`w_cards_${idx}`} className={`cp-cards cp-cards--${cols}`}>
          {cards.map((card) => {
            const tags = card.tags ? toLuaArray<string>(card.tags) : [];
            const rarity = card.rarity ? normalizeRarity(card.rarity) : undefined;
            const hasEmblem = Boolean(
              card.glyph || card.artUrl || card.itemIconId || card.portraitId
            );
            const hasPips =
              typeof card.level === 'number' &&
              typeof card.maxLevel === 'number' &&
              card.maxLevel > 0 &&
              card.maxLevel <= 10;

            return (
              <div
                key={card.id}
                data-testid={`custom-panel-card-${card.id}`}
                style={
                  card.accentColor
                    ? ({ '--card-accent': adaptColorForTheme(card.accentColor, theme) } as React.CSSProperties)
                    : undefined
                }
                className={`cp-card ${rarity ? `cp-rarity--${rarity}` : ''} ${
                  card.active ? 'cp-card--active' : ''
                } ${card.locked ? 'cp-card--locked' : ''}`}
              >
                <div className="flex flex-col gap-2.5">
                  <div className="cp-card-top">
                    {hasEmblem && (
                      <div className="cp-card-emblem" aria-hidden="true">
                        <CardArtVisual
                          artUrl={card.artUrl}
                          itemIconId={card.itemIconId}
                          portraitId={card.portraitId}
                          glyph={card.glyph}
                          name={card.title}
                        />
                      </div>
                    )}
                    <div className="cp-card-head-info">
                      <div className="cp-card-title-row">
                        <div className="cp-card-title">{tMod(card.title)}</div>
                        {card.badge && (
                          <span
                            className="cp-card-badge"
                            style={
                              !card.active && card.badgeColor
                                ? { color: adaptColorForTheme(card.badgeColor, theme) }
                                : undefined
                            }
                          >
                            {tMod(card.badge)}
                          </span>
                        )}
                      </div>
                      {card.subtitle && <div className="cp-card-subtitle">{tMod(card.subtitle)}</div>}
                    </div>
                  </div>

                  {hasPips && (
                    <div className="cp-card-pips" aria-label={tr('当前等级 {level}/{maxLevel}', { level: card.level, maxLevel: card.maxLevel })}>
                      {Array.from({ length: card.maxLevel! }, (_, pi) => (
                        <span
                          key={pi}
                          className={`cp-pip ${pi < (card.level ?? 0) ? 'cp-pip--filled' : ''}`}
                        />
                      ))}
                    </div>
                  )}

                  {card.description && (
                    <p className="cp-card-desc">{renderPanelRichText(card.description, theme)}</p>
                  )}

                  {tags.length > 0 && (
                    <div className="cp-card-tags">
                      {tags.map((t, ti) => (
                        <span key={`${card.id}_tag_${ti}`} className="cp-tag">
                          {tMod(t)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {(card.meta || card.action) && (
                  <div className="cp-card-footer">
                    <span className="cp-card-meta">
                      {card.meta ? renderPanelRichText(card.meta, theme) : ''}
                    </span>
                    {card.action && renderActionBtn(card.action, true)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (w.kind === 'cardDraft') {
      return (
        <CardDraftStage
          key={`w_draft_${idx}`}
          widget={w}
          theme={theme}
          onTriggerAction={triggerAction}
        />
      );
    }

    if (w.kind === 'list') {
      const items = toLuaArray<CustomPanelListItem>(w.items);
      return (
        <div key={`w_list_${idx}`} className="cp-list">
          {items.map((item, i) => (
            <div key={item.id ?? `${item.label}_${i}`} className="cp-list-row">
              <div className="cp-list-main">
                <div className="cp-list-label-row">
                  <span className="cp-list-label">{renderPanelRichText(item.label, theme)}</span>
                  {item.badge && <span className="cp-list-badge">{tMod(item.badge)}</span>}
                </div>
                {item.description && (
                  <div className="cp-list-desc">{renderPanelRichText(item.description, theme)}</div>
                )}
              </div>
              <div className="cp-list-right">
                {item.value && (
                  <span className="cp-list-value">{renderPanelRichText(item.value, theme)}</span>
                )}
                {item.action && renderActionBtn(item.action, true)}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (w.kind === 'actions') {
      const actions = toLuaArray<CustomPanelAction>(w.items);
      const justify =
        w.align === 'center' ? 'center' : w.align === 'right' ? 'flex-end' : 'flex-start';
      return (
        <div key={`w_acts_${idx}`} className="cp-actions-row" style={{ justifyContent: justify }}>
          {actions.map((a) => renderActionBtn(a, false))}
        </div>
      );
    }

    if (w.kind === 'grid') {
      const rows = Math.max(1, Math.min(32, Math.trunc(Number(w.rows)) || 1));
      const cols = Math.max(1, Math.min(32, Math.trunc(Number(w.cols)) || 1));
      const cells = toLuaArray<CustomPanelGridCell>(w.cells);
      const gap = Math.max(0, Number(w.gap ?? 4) || 0);
      const size = Number(w.cellSize) > 0 ? Number(w.cellSize) : undefined;
      return (
        <div
          key={`w_grid_${idx}`}
          className="cp-grid"
          data-testid={`custom-panel-grid-${idx}`}
          style={{
            gap,
            gridTemplateColumns: `repeat(${cols}, ${size ? `${size}px` : 'minmax(0, 72px)'})`,
            gridAutoRows: size ? `${size}px` : undefined,
          }}
        >
          {Array.from({ length: rows * cols }, (_, i) => {
            const cell = cells[i] ?? {};
            const { row, col } = gridCellPosition(i, cols);
            const clickable = Boolean(w.cellApi) && !cell.disabled;
            return (
              <button
                key={i}
                type="button"
                className={`cp-grid-cell ${cell.active ? 'cp-grid-cell--active' : ''}`}
                data-testid={`custom-panel-cell-${row}-${col}`}
                disabled={!clickable}
                title={cell.tooltip ? tMod(cell.tooltip) : undefined}
                style={{ color: adaptColorForTheme(cell.color, theme), background: cell.background }}
                onClick={() => {
                  if (!w.cellApi) return;
                  void triggerAction({
                    id: `cell_${row}_${col}`,
                    label: '',
                    actionApi: w.cellApi,
                    actionArgs: [panelId, row, col],
                  });
                }}
              >
                {cell.image && <PanelImage src={cell.image} className="cp-grid-img" />}
                {cell.text && <span className="cp-grid-text">{renderPanelRichText(cell.text, theme)}</span>}
              </button>
            );
          })}
        </div>
      );
    }

    if (w.kind === 'image') {
      return (
        <PanelImageStage
          key={`w_img_${idx}`}
          widget={w}
          theme={theme}
          fullViewport={sizeKey === 'full'}
        />
      );
    }

    if (w.kind === 'layer') {
      const items = toLuaArray<CustomPanelLayerItem>(w.items);
      const ratio = Number(w.aspectRatio) > 0 ? Number(w.aspectRatio) : undefined;
      return (
        <div
          key={`w_layer_${idx}`}
          className="cp-layer"
          data-testid={`custom-panel-layer-${idx}`}
          style={ratio ? { aspectRatio: String(ratio) } : { height: Number(w.height) > 0 ? Number(w.height) : 320 }}
        >
          {w.background && <PanelImage src={w.background} className="cp-layer-bg" />}
          {items.map((item, i) => {
            const clickable = Boolean(item.actionApi) && !item.disabled;
            const style: React.CSSProperties = {
              left: `${Number(item.x) || 0}%`,
              top: `${Number(item.y) || 0}%`,
              width: `${Number(item.w) || 0}%`,
              height: `${Number(item.h) || 0}%`,
              color: adaptColorForTheme(item.color, theme),
              background: item.background,
              fontSize: Number(item.fontSize) > 0 ? Number(item.fontSize) : undefined,
              transform: item.rotate ? `rotate(${Number(item.rotate) || 0}deg)` : undefined,
              opacity: typeof item.opacity === 'number' ? item.opacity : undefined,
              zIndex: typeof item.z === 'number' ? item.z : undefined,
            };
            const content = (
              <>
                {item.image && <PanelImage src={item.image} className="cp-layer-img" />}
                {item.text && <span className="cp-layer-text">{renderPanelRichText(item.text, theme)}</span>}
              </>
            );
            const itemId = item.id ?? String(i);
            return clickable ? (
              <button
                key={itemId}
                type="button"
                className="cp-layer-item cp-layer-item--action"
                data-testid={`custom-panel-layer-item-${itemId}`}
                style={style}
                onClick={() =>
                  void triggerAction({
                    id: `layer_${itemId}`,
                    label: '',
                    actionApi: item.actionApi!,
                    actionArgs: item.actionArgs ? toLuaArray<unknown>(item.actionArgs) : [panelId, itemId],
                  })
                }
              >
                {content}
              </button>
            ) : (
              <div key={itemId} className="cp-layer-item" style={style}>
                {content}
              </div>
            );
          })}
        </div>
      );
    }

    if (w.kind === 'columns') {
      const groups = toLuaArray<NonNullable<Extract<CustomPanelWidget, { kind: 'columns' }>['groups']>[number]>(w.groups);
      return (
        <div
          key={`w_cols_${idx}`}
          className="cp-columns"
          style={{ '--cp-cols': Math.max(1, groups.length) } as React.CSSProperties}
        >
          {groups.map((grp, gi) => {
            const items = toLuaArray<CustomPanelAction>(grp.items);
            return (
              <div key={grp.id ?? `col_${gi}`} className="cp-column">
                {grp.title && <div className="cp-column-title">{tMod(grp.title)}</div>}
                <div className="cp-column-items">
                  {items.map((act) => renderActionBtn(act, true))}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    if (w.kind === 'divider') {
      return (
        <div key={`w_div_${idx}`} className="cp-divider">
          <div className="cp-divider-line" />
          {w.label && <span className="cp-divider-label">◇ {tMod(w.label)} ◇</span>}
          <div className="cp-divider-line" />
        </div>
      );
    }

    return null;
  };

  return (
    <div
      data-testid={`custom-mod-panel-${spec.id}`}
      data-game-scope="custom-panel"
      data-layer="75"
      aria-label={tMod(spec.title)}
      role="dialog"
      aria-modal="true"
      onClick={() => handleDismiss()}
      className={`ink-cp-backdrop ${theme === 'ritual' ? 'ink-cp-backdrop--ritual' : ''}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`ink-cp ink-cp--${theme} ink-cp--${sizeKey}`}
      >
        {theme === 'ritual' && <CelestialAltarBackdrop />}
        {bg?.image && <PanelBackdropImage src={bg.image} fit={bg.fit} opacity={bg.opacity} />}
        <CornerFret pos="tl" />
        <CornerFret pos="tr" />
        <CornerFret pos="bl" />
        <CornerFret pos="br" />

        {/* Header */}
        <header className="cp-head">
          <div className="cp-head-title-group">
            <span className="ink-seal">{tMod(spec.seal) || tr('秘阁')}</span>
            <div className="cp-head-text">
              <h2>{tMod(spec.title)}</h2>
              {spec.subtitle && (
                <p className="cp-head-sub">{renderPanelRichText(spec.subtitle, theme)}</p>
              )}
            </div>
          </div>
          <div className="cp-head-right">
            {headerBadges.map((b, i) => (
              <div
                key={`${b.label}_${i}`}
                className="cp-plaque"
                style={
                  {
                    '--plaque-color': adaptColorForTheme(b.color, theme) || (theme === 'ink' ? 'var(--gold)' : '#f2ca74'),
                  } as React.CSSProperties
                }
              >
                <span className="cp-plaque-dot" aria-hidden="true" />
                <span className="cp-plaque-label">{tMod(b.label)}</span>
                <span className="cp-plaque-val">{tMod(b.value)}</span>
              </div>
            ))}
            {closable && (
              <button
                type="button"
                data-testid="custom-panel-close-btn"
                data-command="back"
                onClick={() => handleDismiss()}
                className="cp-close-btn"
              >
                <X size={16} /> {tr('关闭')}
              </button>
            )}
          </div>
        </header>

        {/* Optional Tabs Bar */}
        {tabs.length > 0 && (
          <nav className="cp-tabs" aria-label={tr('{title} 分类', { title: tMod(spec.title) })}>
            {tabs.map((tab, index) => {
              const isSel = tab.id === resolvedTabId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isSel}
                  data-command={[
                    tabs[(index + 1) % tabs.length] === activeTab ? 'prev' : '',
                    tabs[(index + tabs.length - 1) % tabs.length] === activeTab ? 'next' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  data-testid={`custom-panel-tab-${tab.id}`}
                  onClick={(e) => {
                    if (e.detail === 0) e.currentTarget.focus({ preventScroll: true });
                    audioEngine.playSfx('click');
                    setCustomPanelTab(tab.id);
                  }}
                  className="cp-tab-btn"
                >
                  <span>{tMod(tab.title)}</span>
                  {tab.badge && <span className="cp-tab-badge">{tMod(tab.badge)}</span>}
                </button>
              );
            })}
          </nav>
        )}

        {/* Body Widgets */}
        <div data-scroll="" key={resolvedTabId ?? spec.id} className="cp-body ink-scroll">
          {widgets.map((w, idx) => renderWidget(w, idx))}
        </div>

        {/* Optional Footer Bar */}
        {(footerActions.length > 0 || spec.footerHint) && (
          <footer className="cp-footer">
            {spec.footerHint && (
              <span className="cp-footer-hint">
                {renderPanelRichText(spec.footerHint, theme)}
              </span>
            )}
            <div className="cp-footer-btns">
              {footerActions.map((a) => renderActionBtn(a, false))}
            </div>
          </footer>
        )}
      </div>
    </div>
  );
};
