import React, { useEffect, useMemo, useState } from 'react';
import { useResolvedAsset } from '../../assets/assetResolver';
import { resolveImageAssetUrl } from '../../assets/jyx2Assets';
import type { CoreHookInvoker, LoadingScreenKind } from '../../core/extensions/coreHookTypes';
import {
  resolveLoadingScreenState,
  type ResolvedLoadingScreenState,
} from '../../core/extensions/loadingScreen';
import type { ModPackage } from '../../core/schema/modSchema';
import { Portrait, sampleId } from './Ink';
import './title.css';
import './loadingScreen.css';
import { t, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export interface GameLoadingScreenProps {
  visible: boolean;
  /** Hold the last complete frame briefly for an already prepared map. */
  deferPoster?: boolean;
  mod: ModPackage;
  kind: LoadingScreenKind;
  sceneId?: string;
  sceneName?: string;
  battleId?: string;
  battleName?: string;
  runtime?: Record<string, unknown>;
  hooks?: CoreHookInvoker | null;
  transitionKey?: string;
}

interface LoadingDisplaySnapshot {
  state: ResolvedLoadingScreenState;
  bgSrc?: string;
  logoSrc?: string;
  modId: string;
  modName: string;
  modAuthor?: string;
  protagonistPortraitId?: string;
  protagonistName?: string;
}

type LoadingPhase = 'hidden' | 'pending' | 'visible' | 'exiting';

const EXIT_DURATION_MS = 140;
const PREPARED_MAP_GRACE_MS = 100;

export const GameLoadingScreen: React.FC<GameLoadingScreenProps> = ({
  visible,
  deferPoster,
  mod,
  kind,
  sceneId,
  sceneName,
  battleId,
  battleName,
  runtime,
  hooks,
  transitionKey,
}) => {
  useLocale();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevTransitionKey, setPrevTransitionKey] = useState(transitionKey);
  const [phase, setPhase] = useState<LoadingPhase>(visible ? 'visible' : 'hidden');
  const [animCycle, setAnimCycle] = useState(visible ? 1 : 0);
  const [exitSnapshot, setExitSnapshot] = useState<LoadingDisplaySnapshot | null>(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setPhase(deferPoster && kind === 'scene' && phase === 'hidden' ? 'pending' : 'visible');
      setAnimCycle((c) => c + 1);
      setPrevTransitionKey(transitionKey);
      setExitSnapshot(null);
    } else if (phase === 'pending') {
      setPhase('hidden');
    } else if (phase === 'visible') {
      setPhase('exiting');
    }
  } else if (visible && transitionKey !== prevTransitionKey) {
    setPhase('visible');
    setPrevTransitionKey(transitionKey);
    setAnimCycle((c) => c + 1);
  }

  const effectiveSeed = `${transitionKey || `${kind}:${sceneId || battleId || ''}`}#${animCycle}`;
  const liveState = useMemo(
    () =>
      resolveLoadingScreenState({
        mod,
        kind,
        sceneId,
        sceneName,
        battleId,
        battleName,
        runtime,
        hooks,
        seed: effectiveSeed,
      }),
    [mod, kind, sceneId, sceneName, battleId, battleName, runtime, hooks, effectiveSeed]
  );

  const bgAsset = useResolvedAsset(liveState.backgroundUrl);
  // The engine still locks input and waits for a real frame. If the map
  // takes longer than expected, fall back to the usual loading screen.
  const custom = liveState.hasCustomBackground || hooks?.hasHook('ui.getLoadingScreen');
  if (visible && phase === 'pending' && custom) setPhase('visible');
  useEffect(() => {
    if (phase !== 'pending') return;
    let frame = 0;
    const timer = window.setTimeout(() => {
      // A synchronous first GPU submission may itself outlast the timer.
      // Give the engine its two frame callbacks before showing a late poster.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setPhase(p => p === 'pending' ? 'visible' : p));
      });
    }, PREPARED_MAP_GRACE_MS);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [phase]);
  const liveBgSrc = bgAsset.pending
    ? undefined
    : bgAsset.url || resolveImageAssetUrl(liveState.backgroundUrl);
  const logoAsset = useResolvedAsset(liveState.logoUrl);
  const liveLogoSrc = logoAsset.pending
    ? undefined
    : logoAsset.url || resolveImageAssetUrl(liveState.logoUrl);

  const protDef = useMemo(
    () => mod.characters.find((c) => c.id === mod.protagonistId) ?? mod.characters[0],
    [mod.characters, mod.protagonistId]
  );

  // Keep a frozen copy of the latest visible payload so exit animation never flickers or swaps copy mid-fade.
  useEffect(() => {
    if (!visible || phase !== 'visible') return;
    setExitSnapshot({
      state: liveState,
      bgSrc: liveBgSrc,
      logoSrc: liveLogoSrc,
      modId: mod.meta.id,
      modName: mod.meta.name,
      modAuthor: mod.meta.author,
      protagonistPortraitId: protDef?.portraitId,
      protagonistName: protDef?.name,
    });
  }, [
    visible,
    phase,
    liveState,
    liveBgSrc,
    liveLogoSrc,
    mod.meta.id,
    mod.meta.name,
    mod.meta.author,
    protDef?.portraitId,
    protDef?.name,
  ]);

  useEffect(() => {
    if (phase !== 'exiting') return;
    const timer = window.setTimeout(() => {
      setPhase('hidden');
      setExitSnapshot(null);
    }, EXIT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const activeDisplay: LoadingDisplaySnapshot =
    phase === 'exiting' && exitSnapshot
      ? exitSnapshot
      : {
          state: liveState,
          bgSrc: liveBgSrc,
          logoSrc: liveLogoSrc,
          modId: mod.meta.id,
          modName: mod.meta.name,
          modAuthor: mod.meta.author,
          protagonistPortraitId: protDef?.portraitId,
          protagonistName: protDef?.name,
        };

  const {
    state,
    bgSrc,
    logoSrc,
    modId,
    modName: rawModName,
    modAuthor: rawModAuthor,
    protagonistPortraitId,
    protagonistName: rawProtagonistName,
  } = activeDisplay;
  const modName = tMod(rawModName);
  const modAuthor = rawModAuthor ? tMod(rawModAuthor) : undefined;
  const protagonistName = rawProtagonistName ? tMod(rawProtagonistName) : undefined;
  const titleText = tMod(state.title);
  const subtitleText = state.subtitle ? tMod(state.subtitle) : undefined;
  const sealText = state.seal ? tMod(state.seal) : undefined;
  const tipText = state.tip ? tMod(state.tip) : undefined;
  const loadingStatusText = tMod(state.loadingText);

  const [bgFailed, setBgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setBgFailed(false);
  }, [bgSrc]);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoSrc]);

  if (phase === 'hidden' || phase === 'pending') return null;

  const isExiting = phase === 'exiting';
  const showBg = Boolean(bgSrc && !bgFailed);
  const showLogo = Boolean(logoSrc && !logoFailed);
  const isContain = state.backgroundFit !== 'cover';
  const useTitleArt = !state.hasCustomBackground && state.theme === 'poster';
  const isSample = modId === sampleId;
  const showDestinationTitle = Boolean(titleText && titleText !== modName);

  return (
    <div
      data-game-scope={visible ? 'loading' : undefined}
      data-layer="110"
      data-loading-theme={state.theme}
      data-loading-mode={useTitleArt ? 'title-art' : 'custom'}
      data-loading-phase={phase}
      aria-hidden={!visible}
      style={
        {
          '--loading-bg': state.backgroundColor,
          '--loading-accent': state.accentColor,
          '--loading-scrim': String(state.overlayOpacity),
        } as React.CSSProperties
      }
      className={`game-curtain game-loading-screen fixed inset-0 z-[60] overflow-hidden ${
        isExiting ? 'is-exiting pointer-events-none' : 'is-entering pointer-events-auto'
      }`}
    >
      {useTitleArt ? (
        <div key={animCycle} className="game-loading-stage game-loading-stage-title">
          {/* Full Main-Menu Key Art (same composition as TitleScreen without any buttons or footer controls) */}
          <div className="game-loading-title-canvas ink-title ink-paper">
            {isSample ? (
              <div className="title-company game-loading-title-art" />
            ) : showBg ? (
              <img
                className="title-cover game-loading-title-art"
                alt=""
                src={bgSrc}
                draggable={false}
                onError={() => setBgFailed(true)}
              />
            ) : protagonistPortraitId ? (
              <div className="title-solo game-loading-title-art">
                <Portrait
                  id={protagonistPortraitId}
                  name={protagonistName || modName}
                  large
                />
              </div>
            ) : null}

            {/* Warm golden paper sheen sweeping diagonally on enter */}
            <div className="game-loading-sheen game-loading-sheen-paper" aria-hidden="true" />
            {/* Subtle antique-gold top/bottom edge hairlines */}
            <div className="game-loading-trim-top" aria-hidden="true" />
            <div className="game-loading-trim-bottom" aria-hidden="true" />

            <div className="title-main game-loading-title-main">
              <div className="title-type game-loading-title-brand">
                {showLogo ? (
                  <img
                    src={logoSrc}
                    alt={modName}
                    draggable={false}
                    onError={() => setLogoFailed(true)}
                  />
                ) : isSample ? (
                  <div className="title-calligraphy" role="img" aria-label={modName} />
                ) : (
                  <h1>{modName}</h1>
                )}
                <div className="title-motto">
                  {isSample ? t('借躯追魂　七日破局') : modAuthor || modName}
                </div>
              </div>

              {/* Non-interactive ink-on-rice-paper loading indicator occupying the quiet lower-left space */}
              <div className="game-loading-title-cue">
                {(showDestinationTitle || sealText) && (
                  <div className="game-loading-title-dest">
                    {sealText && <span className="ink-seal game-loading-seal">{sealText}</span>}
                    {showDestinationTitle && (
                      <span className="game-loading-title-scene">{titleText}</span>
                    )}
                  </div>
                )}
                {tipText && <p className="game-loading-title-tip">{tipText}</p>}
                <div className="game-loading-title-status">
                  <span className="game-loading-dot" aria-hidden="true" />
                  <span>{loadingStatusText}</span>
                </div>
              </div>
            </div>
          </div>

          {!state.hideProgressBar && (
            <div
              className={`game-loading-progress ${isExiting ? 'is-complete' : ''}`}
              aria-hidden="true"
            >
              <i />
            </div>
          )}
        </div>
      ) : (
        <div key={animCycle} className="game-loading-stage">
          {/* Solid / gradient base ink veil */}
          <div className="game-loading-veil" aria-hidden="true" />

          {/* Ambient color-matched blurred aura behind full uncropped custom poster */}
          {showBg && isContain && (
            <img
              src={bgSrc}
              alt=""
              draggable={false}
              aria-hidden="true"
              className="game-loading-backdrop"
            />
          )}

          {/* Full uncropped custom poster (or explicit cover mode if overridden by MOD) */}
          {showBg && (
            <div className="game-loading-poster-wrap">
              <img
                src={bgSrc}
                alt=""
                draggable={false}
                onError={() => setBgFailed(true)}
                className={`game-loading-poster ${isContain ? 'fit-contain' : 'fit-cover'}`}
              />
            </div>
          )}

          {/* Refined bottom-weighted scrim so full painting stays bright & clear */}
          <div className="game-loading-scrim" aria-hidden="true" />

          {/* Diagonal golden brush-light sheen sweep on enter */}
          <div className="game-loading-sheen" aria-hidden="true" />

          {/* Subtle editorial gold horizon lines */}
          <div className="game-loading-trim-top" aria-hidden="true" />
          <div className="game-loading-trim-bottom" aria-hidden="true" />

          {/* Floating warm gold wuxia dust motes */}
          <div className="game-loading-motes" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>

          {state.theme === 'cinematic' && (
            <>
              <div className="game-loading-bar-top" aria-hidden="true" />
              <div className="game-loading-bar-bottom" aria-hidden="true" />
            </>
          )}

          <div className="game-loading-content">
            <div className="game-loading-meta">
              {sealText && <span className="ink-seal game-loading-seal">{sealText}</span>}
              <div className="game-loading-copy">
                {showLogo && state.theme !== 'minimal' && (
                  <img
                    src={logoSrc}
                    alt={modName}
                    draggable={false}
                    onError={() => setLogoFailed(true)}
                    className="game-loading-logo"
                  />
                )}
                <div className="game-loading-title-row">
                  {titleText && <h2 className="game-loading-title">{titleText}</h2>}
                  {subtitleText && <span className="game-loading-subtitle">{subtitleText}</span>}
                </div>
                {tipText && <p className="game-loading-tip">{tipText}</p>}
              </div>
            </div>

            <div className="game-loading-status">
              <span className="game-loading-dot" aria-hidden="true" />
              <span>{loadingStatusText}</span>
            </div>
          </div>

          {!state.hideProgressBar && (
            <div
              className={`game-loading-progress ${isExiting ? 'is-complete' : ''}`}
              aria-hidden="true"
            >
              <i />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
