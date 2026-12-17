import * as THREE from 'three';
import { GRAPHICS_PROFILES } from './graphicsQuality';
import type { FrameRateMode, GraphicsQuality } from './types';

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
  const profile = GRAPHICS_PROFILES[quality];
  if (!isMobile) return Math.min(dpr, profile.pixelRatio);
  if (frameRateMode === 'high_refresh') {
    if (quality === 'low') return Math.min(dpr, 0.88);
    if (quality === 'medium') return Math.min(dpr, 1.0);
    return Math.min(dpr, 1.18);
  }
  return Math.min(dpr, profile.mobileRatio);
}

export const DRS_MIN_SCALE = 0.76;
export const DRS_MAX_SCALE = 1.0;
export const MAX_RENDER_WIDTH = 1920;
export const MAX_RENDER_HEIGHT = 1080;

/**
 * Clamps a desired devicePixelRatio so the WebGL drawing buffer never exceeds
 * 1920x1080 while preserving the container's exact aspect ratio.
 */
export function capPixelRatioToMaxResolution(
  cssWidth: number,
  cssHeight: number,
  desiredPixelRatio: number,
  maxWidth = MAX_RENDER_WIDTH,
  maxHeight = MAX_RENDER_HEIGHT
): number {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const maxAllowedRatio = Math.min(maxWidth / safeW, maxHeight / safeH);
  return Math.max(0.1, Math.min(desiredPixelRatio, maxAllowedRatio));
}

/**
 * Pure step helper for Dynamic Resolution Scaling (DRS).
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
 * Adaptive DRS & viewport resizing. Kept thin so rendering passes live separately.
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
      // The scene target owns MSAA. The canvas receives one full-screen triangle.
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.computeEffectivePixelRatio(w, h));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = this.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = GRAPHICS_PROFILES[quality].shadowSize > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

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

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public getFrameRateMode(): FrameRateMode {
    return this.frameRateMode;
  }

  public setFrameRateMode(mode: FrameRateMode): void {
    if (this.frameRateMode === mode) return;
    this.frameRateMode = mode;
    this.resetFrameBudget();
  }

  private resetFrameBudget(): void {
    this.drsScale = 1.0;
    this.frameTimeWindow = [];
    this.frameWindowSum = 0;
    this.cooldownFrames = 0;
    this.lowLoadStreak = 0;
    this.applyPixelRatioAndResize();
  }

  public setDrsEnabled(enabled: boolean): void {
    if (this.drsEnabled === enabled) return;
    this.drsEnabled = enabled;
    this.resetFrameBudget();
  }

  private computeEffectivePixelRatio(cssWidth?: number, cssHeight?: number): number {
    const w = Math.max(1, cssWidth ?? this.container.clientWidth);
    const h = Math.max(1, cssHeight ?? this.container.clientHeight);
    const base = computeBasePixelRatio(this.quality, this.mobileFlag, this.frameRateMode);
    const { width, height } = GRAPHICS_PROFILES[this.quality];
    const cappedBase = capPixelRatioToMaxResolution(w, h, base, width, height);
    return this.drsEnabled ? cappedBase * this.drsScale : cappedBase;
  }

  private applyPixelRatioAndResize(): void {
    this.onResize();
  }

  public getMaxAnisotropy(): number {
    return Math.max(1, Math.min(GRAPHICS_PROFILES[this.quality].anisotropy,
      this.renderer.capabilities.getMaxAnisotropy()));
  }

  public setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.renderer.shadowMap.enabled = GRAPHICS_PROFILES[quality].shadowSize > 0;
    this.resetFrameBudget();
  }

  public recordFrameTime(frameMs: number): void {
    const clamped = Math.max(1, Math.min(100, frameMs));
    this.frameTimeWindow.push(clamped);
    this.frameWindowSum += clamped;
    if (this.frameTimeWindow.length > 30) {
      this.frameWindowSum -= this.frameTimeWindow.shift()!;
    }
    this.avgFrameMs = this.frameWindowSum / this.frameTimeWindow.length;

    if (!this.drsEnabled || this.frameTimeWindow.length < 24) {
      return;
    }
    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }

    // RAF intervals include VSync. A stable 60 Hz display delivers 16.67 ms even
    // when a frame takes only 3 ms to draw. Only react to sustained missed frames.
    const interval = this.frameRateMode === 'high_refresh' ? 1000 / 90 : 1000 / 60;
    if (this.avgFrameMs > interval * 1.14) {
      const next = computeNextDrsScale(this.drsScale, this.avgFrameMs, this.frameRateMode);
      this.lowLoadStreak = 0;
      if (next !== this.drsScale) {
        this.drsScale = next;
        this.cooldownFrames = 45;
        this.applyPixelRatioAndResize();
      }
    } else if (this.avgFrameMs < interval * 1.04 && this.drsScale < DRS_MAX_SCALE) {
      this.lowLoadStreak++;
      if (this.lowLoadStreak >= 90) {
        const next = Math.min(DRS_MAX_SCALE, Number((this.drsScale + 0.03).toFixed(3)));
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

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.computeEffectivePixelRatio(w, h));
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
