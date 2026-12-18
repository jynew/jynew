import React, { useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import pkg from '../../../package.json';
import './studioLoading.css';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export type StudioBootStage = 'hydrating' | 'launching' | 'engine' | 'scene' | 'ready';

export interface StudioLoadingScreenProps {
  visible: boolean;
  stage: StudioBootStage;
  detail?: string;
  projectName?: string | null;
}

const STAGE_META: Record<
  StudioBootStage,
  { label: string; minProgress: number; maxProgress: number; stepIndex: number }
> = {
  hydrating: {
    label: '正在恢复本地工程与工作区…',
    minProgress: 16,
    maxProgress: 42,
    stepIndex: 0,
  },
  launching: {
    label: '正在启动 侠启STUDIO 工作台…',
    minProgress: 18,
    maxProgress: 56,
    stepIndex: 0,
  },
  engine: {
    label: '正在初始化 3D 视口与编辑引擎…',
    minProgress: 62,
    maxProgress: 82,
    stepIndex: 1,
  },
  scene: {
    label: '正在载入场景与工程资产…',
    minProgress: 84,
    maxProgress: 96,
    stepIndex: 2,
  },
  ready: {
    label: '侠启STUDIO 已就绪',
    minProgress: 100,
    maxProgress: 100,
    stepIndex: 3,
  },
};

const BOOT_STEPS = ['加载工作台', '初始化 3D 引擎', '载入场景与资产'] as const;
const EXIT_DURATION_MS = 480;

export const StudioLoadingScreen: React.FC<StudioLoadingScreenProps> = ({
  visible,
  stage,
  detail,
  projectName,
}) => {
  useLocale();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [phase, setPhase] = useState<'hidden' | 'visible' | 'exiting'>(
    visible ? 'visible' : 'hidden'
  );
  const [displayProgress, setDisplayProgress] = useState<number>(STAGE_META[stage].minProgress);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setPhase('visible');
      setDisplayProgress(STAGE_META[stage].minProgress);
    } else if (phase === 'visible') {
      setPhase('exiting');
      setDisplayProgress(100);
    }
  }

  useEffect(() => {
    if (phase !== 'visible') return;
    const target = STAGE_META[stage];
    if (stage === 'ready') {
      setDisplayProgress(100);
      return;
    }
    setDisplayProgress((prev) => Math.max(prev, target.minProgress));
    const timer = window.setInterval(() => {
      setDisplayProgress((prev) => {
        const floor = Math.max(prev, target.minProgress);
        if (floor >= target.maxProgress) return floor;
        const remaining = target.maxProgress - floor;
        const step = Math.max(0.6, remaining * 0.14);
        return Math.min(target.maxProgress, floor + step);
      });
    }, 160);
    return () => window.clearInterval(timer);
  }, [phase, stage]);

  useEffect(() => {
    if (phase !== 'exiting') return;
    const timer = window.setTimeout(() => {
      setPhase('hidden');
    }, EXIT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'hidden') return null;

  const isExiting = phase === 'exiting';
  const effectiveStage: StudioBootStage = isExiting ? 'ready' : stage;
  const meta = STAGE_META[effectiveStage];
  const progressPct = isExiting || effectiveStage === 'ready' ? 100 : Math.round(displayProgress);
  const statusText = isExiting ? t(STAGE_META.ready.label) : detail || t(meta.label);
  const appVersion = pkg.version || '2.0.0';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('正在启动 侠启STUDIO')}
      data-testid="studio-loading-screen"
      data-studio-loading-phase={phase}
      data-studio-boot-stage={effectiveStage}
      className={`studio-loading-screen ${isExiting ? 'is-exiting is-ready' : ''} ${
        effectiveStage === 'ready' ? 'is-ready' : ''
      }`}
    >
      <div className="studio-loading-grid" aria-hidden="true" />
      <div className="studio-loading-sheen" aria-hidden="true" />
      <div className="studio-loading-trim-top" aria-hidden="true" />
      <div className="studio-loading-trim-bottom" aria-hidden="true" />

      <div className="studio-loading-card">
        <div className="studio-loading-brand">
          <div className="studio-loading-seal" aria-hidden="true">
            <span>{t('侠')}</span>
            <span>{t('启')}</span>
          </div>
          <div className="studio-loading-titles">
            <div className="studio-loading-title-row">
              <h1 className="studio-loading-wordmark">{t('侠启 STUDIO!')}</h1>
              <span className="studio-loading-ver">v{appVersion}</span>
            </div>
            <div className="studio-loading-sub">{t('官方 3D 武侠 MOD 创作引擎工作台')}</div>
          </div>
        </div>

        <div className="studio-loading-project-pill">
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          <span>{t('当前工程：')}</span>
          <strong>{projectName || t('空工程草稿')}</strong>
        </div>

        <div className="studio-loading-progress-area">
          <div className="studio-loading-status-row">
            <span className="studio-loading-status-left">
              <span className="studio-loading-spinner" aria-hidden="true" />
              <span className="studio-loading-status-text">{statusText}</span>
            </span>
            <span className="studio-loading-pct">{progressPct}%</span>
          </div>

          <div className="studio-loading-track" aria-hidden="true">
            <div className="studio-loading-fill" style={{ width: `${progressPct}%` }} />
          </div>

          <div className="studio-loading-steps" aria-hidden="true">
            {BOOT_STEPS.map((stepLabel, idx) => {
              const done = effectiveStage === 'ready' || idx < meta.stepIndex;
              const active = !done && idx === meta.stepIndex;
              return (
                <span
                  key={stepLabel}
                  className={`studio-loading-step ${done ? 'is-done' : active ? 'is-active' : ''}`}
                >
                  <i />
                  {t(stepLabel)}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <div className="studio-loading-footer" aria-hidden="true">
        <span>Three.js WebGL2</span>
        <span>·</span>
        <span>TypeScript 5 SDK</span>
        <span>·</span>
        <span>{t('AI 友好分片工程')}</span>
        <span>·</span>
        <span>{t('Dockable 多屏布局')}</span>
      </div>
    </div>
  );
};
