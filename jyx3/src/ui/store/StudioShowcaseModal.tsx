import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Wand2,
} from 'lucide-react';
import studioShotAi from '../../assets/ink/studio-shot-0-ai.webp';
import studioShotScene from '../../assets/ink/studio-shot-1-scene.webp';
import studioShotBattle from '../../assets/ink/studio-shot-2-battle.webp';
import studioShotScript from '../../assets/ink/studio-shot-3-script.webp';
import studioShotData from '../../assets/ink/studio-shot-4-data.webp';
import studioShotAssets from '../../assets/ink/studio-shot-5-assets.webp';
import { useEscapeKey } from '../common/useEscapeKey';
import { Back } from '../game/controls/Controls';
import './studioShowcase.css';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export interface StudioShowcaseModalProps {
  activeProjectName?: string | null;
  onClose: () => void;
  onLaunchStudio: () => void;
}

interface StudioPosterSlide {
  id: string;
  num: string;
  tabLabel: string;
  headlineTop: string;
  headlineBottom: string;
  subtitle: string;
  image: string;
  glowRgb: string;
}

const STUDIO_POSTER_SLIDES: readonly StudioPosterSlide[] = [
  {
    id: 'ai',
    num: '01',
    tabLabel: 'AI 友好',
    headlineTop: 'AI 友好',
    headlineBottom: '对话造江湖',
    subtitle: '规范工程 · 强类型 · 热重载',
    image: studioShotAi,
    glowRgb: '235, 174, 68',
  },
  {
    id: 'scene',
    num: '02',
    tabLabel: '3D 实景',
    headlineTop: '3D 实景',
    headlineBottom: '所见即所得',
    subtitle: '拖拽布景 · 实时光影',
    image: studioShotScene,
    glowRgb: '52, 168, 120',
  },
  {
    id: 'battle',
    num: '03',
    tabLabel: '战棋沙盘',
    headlineTop: '战棋沙盘',
    headlineBottom: '一笔成阵',
    subtitle: '格网刷涂 · 敌我布阵',
    image: studioShotBattle,
    glowRgb: '68, 178, 206',
  },
  {
    id: 'script',
    num: '04',
    tabLabel: '强类型脚本',
    headlineTop: '强类型脚本',
    headlineBottom: '自由魔改',
    subtitle: 'TS 补全 · 实时校验',
    image: studioShotScript,
    glowRgb: '204, 114, 52',
  },
  {
    id: 'data',
    num: '05',
    tabLabel: '全量配表',
    headlineTop: '全量配表',
    headlineBottom: '批量直编',
    subtitle: '角色武学 · CSV 同步',
    image: studioShotData,
    glowRgb: '192, 62, 48',
  },
  {
    id: 'assets',
    num: '06',
    tabLabel: '海量资产',
    headlineTop: '海量资产',
    headlineBottom: '开箱即用',
    subtitle: '900+ 素材 · 随时导入',
    image: studioShotAssets,
    glowRgb: '176, 94, 48',
  },
];

const AUTO_ADVANCE_MS = 5200;

export const StudioShowcaseModal: React.FC<StudioShowcaseModalProps> = ({
  activeProjectName,
  onClose,
  onLaunchStudio,
}) => {
  useLocale();
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEscapeKey(onClose);

  const activeSlide = STUDIO_POSTER_SLIDES[activeIndex] ?? STUDIO_POSTER_SLIDES[0];

  const stepSlide = (delta: number) => {
    setActiveIndex(
      (prev) => (prev + delta + STUDIO_POSTER_SLIDES.length) % STUDIO_POSTER_SLIDES.length
    );
  };

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % STUDIO_POSTER_SLIDES.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [paused, activeIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSlide(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSlide(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      className="ink-shade studio-showcase-shade"
      data-game-scope="studio-tools"
      data-layer="25"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t('制作工具')}
        className="studio-showcase-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 5-Slide Poster Carousel (all text rendered in live DOM for i18n) */}
        <div
          className="studio-poster-stage"
          style={{ '--slide-glow': activeSlide.glowRgb } as React.CSSProperties}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          aria-roledescription="carousel"
          aria-label={t('侠启 STUDIO 功能轮播图')}
        >
          <div className="studio-poster-grid" aria-hidden="true" />
          <div className="studio-poster-frame" aria-hidden="true" />
          <div className="studio-poster-watermark" aria-hidden="true">
            {activeSlide.num}
          </div>

          {/* Top Bar: Brand + Close */}
          <header className="studio-poster-head">
            <div className="studio-brand-lockup">
              <span className="studio-seal" aria-hidden="true">
                {t('侠启')}
              </span>
              <div className="studio-brand-copy">
                <strong>
                  {t('侠启STUDIO')}
                </strong>
                <small>{t('官方 3D 武侠创作套件')}</small>
              </div>
            </div>

            <div className="studio-head-controls">
              {activeProjectName && (
                <span className="studio-active-project" title={t('当前已载入工程：{activeProjectName}', { activeProjectName })}>
                  <i aria-hidden="true" />
                  {t('已载入：')}{activeProjectName}
                </span>
              )}
              <Back onClick={onClose} />
            </div>
          </header>

          {/* Main 2-Column Poster Composition: Giant Left Headline + Real Studio Screenshot */}
          <div className="studio-poster-body">
            <div className="studio-poster-copy" key={activeSlide.id}>
              <span className="studio-slide-counter">
                {activeSlide.num} / 0{STUDIO_POSTER_SLIDES.length}
              </span>
              <h2 className="studio-slide-headline">
                <span>{t(activeSlide.headlineTop)}</span>
                <span>{t(activeSlide.headlineBottom)}</span>
              </h2>
              <div className="studio-accent-bar" aria-hidden="true" />
              <p className="studio-slide-subtitle">{t(activeSlide.subtitle)}</p>
            </div>

            <div className="studio-shot-carousel">
              <div className="studio-shot-viewport">
                {STUDIO_POSTER_SLIDES.map((slide, idx) => (
                  <img
                    key={slide.id}
                    src={slide.image}
                    alt={`${t(slide.headlineTop)} ${t(slide.headlineBottom)}`}
                    draggable={false}
                    className={`studio-shot-img ${idx === activeIndex ? 'is-active' : ''}`}
                    aria-hidden={idx !== activeIndex}
                  />
                ))}
              </div>

              <button
                type="button"
                className="studio-carousel-nav is-prev"
                aria-label={t('上一张')}
                onClick={() => stepSlide(-1)}
              >
                <ChevronLeft className="studio-icon-lg" />
              </button>

              <button
                type="button"
                className="studio-carousel-nav is-next"
                aria-label={t('下一张')}
                onClick={() => stepSlide(1)}
              >
                <ChevronRight className="studio-icon-lg" />
              </button>
            </div>
          </div>
        </div>

        {/* 5-Slide Switcher Bar */}
        <div className="studio-carousel-dots" role="tablist" aria-label={t('切换展示画面')}>
          {STUDIO_POSTER_SLIDES.map((slide, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`studio-carousel-pill ${isActive ? 'is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              >
                <em>{slide.num}</em>
                <span>{t(slide.tabLabel)}</span>
                {isActive && !paused && (
                  <i
                    key={`${slide.id}-${activeIndex}`}
                    className="studio-pill-progress"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Single Hero Launch CTA */}
        <footer className="studio-action-bar" aria-label={t('启动侠启STUDIO')}>
          <button
            type="button"
            className="studio-cta-launch"
            data-default=""
            onClick={onLaunchStudio}
          >
            <Wand2 className="studio-icon-md" />
            <span>
              {activeProjectName ? t('继续进入 侠启STUDIO！') : t('立即启动 侠启STUDIO！')}
            </span>
            <ArrowRight className="studio-cta-arrow" />
          </button>
        </footer>
      </section>
    </div>
  );
};
