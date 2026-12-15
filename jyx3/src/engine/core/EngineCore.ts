import * as THREE from 'three';
import { initAssetLoaders } from './AssetCache';
import type { EnginePerfStats, FrameRateMode, GraphicsQuality, VisualStyle } from './types';

export function detectMobileBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) {
    return true;
  }
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 1;
  const minDim = Math.min(window.innerWidth || 1024, window.innerHeight || 1024);
  return hasTouch && minDim <= 540;
}

export function computeBasePixelRatio(
  quality: GraphicsQuality,
  isMobile: boolean,
  frameRateMode: FrameRateMode
): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (!isMobile) {
    if (quality === 'low') return Math.min(dpr, 1.0);
    if (quality === 'medium') return Math.min(dpr, 1.25);
    if (quality === 'high') return Math.min(dpr, 1.5);
    return Math.min(dpr, 2.0);
  }
  if (frameRateMode === 'high_refresh') {
    if (quality === 'low') return Math.min(dpr, 0.88);
    if (quality === 'medium') return Math.min(dpr, 1.0);
    return Math.min(dpr, 1.18);
  }
  // Mobile steady60 (e.g. Redmi K80 2K 120Hz): crisp 900p-1080p equivalent without burning 2K+ fill rate
  if (quality === 'low') return Math.min(dpr, 1.0);
  if (quality === 'medium') return Math.min(dpr, 1.25);
  return Math.min(dpr, 1.5);
}

export const DRS_MIN_SCALE = 0.76;
export const DRS_MAX_SCALE = 1.0;

/**
 * Pure step helper for Dynamic Resolution Scaling (DRS).
 * Steps resolution down cleanly under sustained frame budget pressure, and recovers slowly when headroom returns.
 */
export function computeNextDrsScale(
  currentScale: number,
  avgFrameMs: number,
  frameRateMode: FrameRateMode
): number {
  const targetBudgetMs = frameRateMode === 'high_refresh' ? 9.2 : 13.8;
  if (avgFrameMs > targetBudgetMs) {
    return Math.max(DRS_MIN_SCALE, Number((currentScale - 0.06).toFixed(3)));
  }
  if (avgFrameMs < targetBudgetMs * 0.72 && currentScale < DRS_MAX_SCALE) {
    return Math.min(DRS_MAX_SCALE, Number((currentScale + 0.03).toFixed(3)));
  }
  return currentScale;
}

/**
 * Owns core WebGLRenderer, Scene, PerspectiveCamera, Clock, PMREMGenerator,
 * Adaptive DRS, VisualStyle & FrameRateMode state.
 */
export class EngineCore {
  public readonly container: HTMLElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly clock = new THREE.Clock();
  public readonly pmrem: THREE.PMREMGenerator;

  private readonly mobileFlag: boolean;
  private quality: GraphicsQuality;
  private visualStyle: VisualStyle = 'nextgen_aa';
  private frameRateMode: FrameRateMode = 'steady60';
  private drsEnabled = true;
  private drsScale = 1.0;
  private exposure = 1.0;
  private resizeListeners: Array<(w: number, h: number) => void> = [];
  private exposureListeners: Array<(exp: number) => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private disposed = false;

  private frameTimeWindow: number[] = [];
  private frameWindowSum = 0;
  private avgFrameMs = 16.6;
  private cooldownFrames = 0;
  private lowLoadStreak = 0;

  constructor(container: HTMLElement, quality: GraphicsQuality = 'extreme') {
    this.container = container;
    this.quality = quality;
    this.mobileFlag = detectMobileBrowser();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // PostProcessingPipeline FXAA / hardware AA handles smoothing without MSAA resolve stalls
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.computeEffectivePixelRatio());
    this.renderer.toneMapping =
      quality === 'low' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = this.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    initAssetLoaders(this.renderer);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, w / h, 0.25, 2400);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(container);
    }
  }

  public isMobile(): boolean {
    return this.mobileFlag;
  }

  public computeEffectivePixelRatio(): number {
    const base = computeBasePixelRatio(this.quality, this.mobileFlag, this.frameRateMode);
    const scale = this.drsEnabled ? this.drsScale : 1.0;
    return Math.max(0.65, base * scale);
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public getVisualStyle(): VisualStyle {
    return this.visualStyle;
  }

  public setVisualStyle(style: VisualStyle): void {
    this.visualStyle = style;
    this.applyRendererToneMapping();
  }

  public getFrameRateMode(): FrameRateMode {
    return this.frameRateMode;
  }

  public setFrameRateMode(mode: FrameRateMode): void {
    if (this.frameRateMode === mode) return;
    this.frameRateMode = mode;
    this.drsScale = 1.0;
    this.cooldownFrames = 30;
    this.lowLoadStreak = 0;
    this.applyPixelRatioAndResize();
  }

  public isDrsEnabled(): boolean {
    return this.drsEnabled;
  }

  public setDrsEnabled(enabled: boolean): void {
    this.drsEnabled = enabled;
    if (!enabled) this.drsScale = 1.0;
    this.applyPixelRatioAndResize();
  }

  public getDrsScale(): number {
    return this.drsScale;
  }

  public getMaxAnisotropy(): number {
    const hw = this.renderer.capabilities.getMaxAnisotropy();
    if (this.mobileFlag) {
      if (this.quality === 'low') return 1;
      if (this.frameRateMode === 'high_refresh') return Math.min(2, hw);
      return Math.min(4, hw);
    }
    if (this.quality === 'extreme') return Math.min(16, hw);
    if (this.quality === 'high') return Math.min(8, hw);
    if (this.quality === 'medium') return Math.min(4, hw);
    return 1;
  }

  private applyRendererToneMapping(): void {
    if (this.quality === 'low') {
      this.renderer.toneMapping =
        this.visualStyle === 'nextgen_aa'
          ? THREE.ACESFilmicToneMapping
          : THREE.NeutralToneMapping;
    } else {
      // High/medium/extreme run final tone mapping inside PostProcessingPipeline
      this.renderer.toneMapping = THREE.NoToneMapping;
    }
  }

  private applyPixelRatioAndResize(): void {
    this.renderer.setPixelRatio(this.computeEffectivePixelRatio());
    this.onResize();
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.drsScale = 1.0;
    this.applyRendererToneMapping();
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.applyPixelRatioAndResize();
  }

  public getExposure(): number {
    return this.exposure;
  }

  public setExposure(exposure: number): void {
    this.exposure = Math.max(0.5, Math.min(2.0, exposure));
    this.renderer.toneMappingExposure = this.exposure;
    for (const cb of this.exposureListeners) cb(this.exposure);
  }

  public onExposureCallback(cb: (exp: number) => void): () => void {
    this.exposureListeners.push(cb);
    return () => {
      this.exposureListeners = this.exposureListeners.filter((x) => x !== cb);
    };
  }

  public setEnvironmentTarget(rt: THREE.WebGLRenderTarget | null): void {
    if (this.envRenderTarget && this.envRenderTarget !== rt) {
      this.envRenderTarget.dispose();
    }
    this.envRenderTarget = rt;
    this.scene.environment = rt ? rt.texture : null;
  }

  public onResizeCallback(cb: (w: number, h: number) => void): () => void {
    this.resizeListeners.push(cb);
    return () => {
      this.resizeListeners = this.resizeListeners.filter((x) => x !== cb);
    };
  }

  /**
   * Tracks real RAF frame delta and dynamically adjusts resolution when enabled.
   */
  public recordFrameTime(frameMs: number): void {
    const clamped = Math.max(1, Math.min(100, frameMs));
    this.frameTimeWindow.push(clamped);
    this.frameWindowSum += clamped;
    if (this.frameTimeWindow.length > 30) {
      this.frameWindowSum -= this.frameTimeWindow.shift()!;
    }
    this.avgFrameMs = this.frameWindowSum / this.frameTimeWindow.length;

    if (!this.drsEnabled || this.quality === 'low' || this.frameTimeWindow.length < 24) {
      return;
    }
    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }

    const budget = this.frameRateMode === 'high_refresh' ? 9.2 : 13.8;
    if (this.avgFrameMs > budget) {
      const next = computeNextDrsScale(this.drsScale, this.avgFrameMs, this.frameRateMode);
      this.lowLoadStreak = 0;
      if (next !== this.drsScale) {
        this.drsScale = next;
        this.cooldownFrames = 45;
        this.applyPixelRatioAndResize();
      }
    } else if (this.avgFrameMs < budget * 0.72 && this.drsScale < DRS_MAX_SCALE) {
      this.lowLoadStreak++;
      if (this.lowLoadStreak >= 90) {
        const next = computeNextDrsScale(this.drsScale, this.avgFrameMs, this.frameRateMode);
        this.lowLoadStreak = 0;
        if (next !== this.drsScale) {
          this.drsScale = next;
          this.cooldownFrames = 60;
          this.applyPixelRatioAndResize();
        }
      }
    } else {
      this.lowLoadStreak = 0;
    }
  }

  public getPerfStats(sceneStats?: { drawCalls: number; triangles: number }): EnginePerfStats {
    const info = this.renderer.info;
    return {
      fps: Math.round(1000 / Math.max(1, this.avgFrameMs)),
      frameMs: Number(this.avgFrameMs.toFixed(1)),
      drawCalls: sceneStats ? sceneStats.drawCalls : info.render.calls,
      triangles: sceneStats ? sceneStats.triangles : info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      drsScale: Number(this.drsScale.toFixed(2)),
      dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
      visualStyle: this.visualStyle,
      frameRateMode: this.frameRateMode,
    };
  }

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    for (const cb of this.resizeListeners) cb(w, h);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.resizeObserver?.disconnect();
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.pmrem.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
