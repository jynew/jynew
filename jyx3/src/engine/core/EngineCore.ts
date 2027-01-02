import * as THREE from 'three';
import { detectMobileBrowser, GRAPHICS_PROFILES, MOBILE_DETAIL_SCALE } from './graphicsQuality';
import type { FrameRateMode, GraphicsQuality } from './types';

export { detectMobileBrowser } from './graphicsQuality';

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
export const DRS_MIN_SCALE_MOBILE = 0.6;
export const DRS_MAX_SCALE = 1.0;
export const MAX_RENDER_WIDTH = 1920;
export const MAX_RENDER_HEIGHT = 1080;
const SOFTWARE_LIMIT = { width: 640, height: 360 };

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
  frameRateMode: FrameRateMode,
  isMobile = false
): number {
  const minScale = isMobile ? DRS_MIN_SCALE_MOBILE : DRS_MIN_SCALE;
  const targetBudgetMs = frameRateMode === 'high_refresh' ? 9.2 : 13.8;
  if (avgFrameMs > targetBudgetMs) {
    return Math.max(minScale, Number((currentScale - (isMobile ? 0.08 : 0.06)).toFixed(3)));
  }
  if (avgFrameMs < targetBudgetMs * 0.72 && currentScale < DRS_MAX_SCALE) {
    return Math.min(DRS_MAX_SCALE, Number((currentScale + 0.03).toFixed(3)));
  }
  return currentScale;
}

export class WebGLInitError extends Error {
  constructor(message: string, public readonly causeError?: unknown) {
    super(message);
    this.name = 'WebGLInitError';
  }
}

export interface ShaderErrorDiagnostic {
  summary: string;
  materialName: string;
}

/**
 * Owns core WebGLRenderer, Scene, PerspectiveCamera, Clock, PMREMGenerator,
 * Adaptive DRS & viewport resizing. Kept thin so rendering passes live separately.
 */
export class EngineCore {
  private host: HTMLElement;
  public get container(): HTMLElement { return this.host; }
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly clock = new THREE.Clock();
  public readonly pmrem: THREE.PMREMGenerator;

  private readonly mobileFlag: boolean;
  private quality: GraphicsQuality;
  private frameRateMode: FrameRateMode = 'steady60';
  private drsEnabled = true;
  private automaticBudget = false;
  private softwareBudget = false;
  private drsScale = 1.0;
  private exposure = 1.0;
  private resizeListeners: Array<(w: number, h: number) => void> = [];
  private exposureListeners: Array<(exp: number) => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private resizePending = false;
  private forceRedrawPending = false;
  private resizeRetryTimer: number | null = null;
  private resizeSettleTimer: number | null = null;
  private lastAppliedW = 0;
  private lastAppliedH = 0;
  private lastAppliedDpr = 0;
  private contextLost = false;
  private contextLostListeners: Array<() => void> = [];
  private contextRestoredListeners: Array<() => void> = [];
  private shaderErrorListeners: Array<(info: ShaderErrorDiagnostic) => void> = [];
  private reportedShaderErrors = new Set<string>();
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private disposed = false;

  private frameTimeWindow: number[] = [];
  private frameWindowSum = 0;
  private avgFrameMs = 16.6;
  private cooldownFrames = 0;
  private lowLoadStreak = 0;

  constructor(container: HTMLElement, quality: GraphicsQuality = 'extreme') {
    this.host = container;
    this.quality = quality;
    this.mobileFlag = detectMobileBrowser();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    try {
      this.renderer = new THREE.WebGLRenderer({
        // The scene target owns MSAA. The canvas receives one full-screen triangle.
        antialias: false,
        powerPreference: 'high-performance',
      });
    } catch (primaryErr) {
      try {
        this.renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
          failIfMajorPerformanceCaveat: false,
        });
      } catch (fallbackErr) {
        const msg = fallbackErr instanceof Error
          ? fallbackErr.message
          : primaryErr instanceof Error
            ? primaryErr.message
            : String(fallbackErr ?? primaryErr ?? 'WebGL unavailable');
        throw new WebGLInitError(msg, fallbackErr);
      }
    }
    this.renderer.debug.onShaderError = (gl, program, glVertexShader, glFragmentShader) => {
      const programLog = gl.getProgramInfoLog(program)?.trim() || '';
      const vertLog = gl.getShaderInfoLog(glVertexShader)?.trim() || '';
      const fragLog = gl.getShaderInfoLog(glFragmentShader)?.trim() || '';
      const snippet = (fragLog || vertLog || programLog).split(/\r?\n/).slice(0, 4).join(' | ');
      const dedupeKey = snippet.slice(0, 180) || `gl_err_${gl.getError()}`;
      if (this.reportedShaderErrors.has(dedupeKey)) return;
      this.reportedShaderErrors.add(dedupeKey);
      console.error(
        `[JYX3 WebGL Shader Error] ${snippet}\nProgram: ${programLog}\nVertex: ${vertLog}\nFragment: ${fragLog}`
      );
      const info: ShaderErrorDiagnostic = {
        summary: snippet || `WebGL shader link failed (gl.getError=${gl.getError()})`,
        materialName: '',
      };
      for (const cb of this.shaderErrorListeners) cb(info);
    };
    const initDpr = this.computeEffectivePixelRatio(w, h);
    this.renderer.setPixelRatio(initDpr);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.lastAppliedW = w;
    this.lastAppliedH = h;
    this.lastAppliedDpr = initDpr;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = this.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = GRAPHICS_PROFILES[quality].shadowSize > 0;
    this.renderer.shadowMap.type = this.mobileFlag ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, w / h, 0.25, 2400);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    try {
      this.pmrem.compileEquirectangularShader();
    } catch (err) {
      console.warn('[EngineCore] PMREM equirectangular shader precompile skipped:', err);
    }

    window.addEventListener('resize', this.scheduleResize);
    window.addEventListener('jyx3-native-resize', this.handleNativeResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleResize());
      this.resizeObserver.observe(container);
    }
  }

  /** Move a detached start screen's canvas into the real game viewport. */
  public attachTo(container: HTMLElement): void {
    this.resizeObserver?.unobserve(this.host);
    this.host = container;
    container.appendChild(this.renderer.domElement);
    this.resizeObserver?.observe(container);
    this.applyResizeNow();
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

  /** Pure CPU rasterizers need a smaller initial target even on a large
   * display. Keep this independent of DOM/UI resolution and manual settings. */
  public setAutomaticBudget(automatic: boolean, software: boolean): void {
    const limitSoftware = automatic && software;
    if (this.automaticBudget === automatic && this.softwareBudget === limitSoftware) return;
    this.automaticBudget = automatic;
    this.softwareBudget = limitSoftware;
    this.resetFrameBudget();
  }

  public getResolutionLimit(quality: GraphicsQuality): { width: number; height: number } {
    return this.softwareBudget && quality === 'low' ? SOFTWARE_LIMIT : GRAPHICS_PROFILES[quality];
  }

  public getResolutionScale(): number {
    return this.drsEnabled ? this.drsScale : 1;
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
    const { width, height } = this.getResolutionLimit(this.quality);
    const cappedBase = capPixelRatioToMaxResolution(w, h, base, width, height);
    return cappedBase * this.getResolutionScale();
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
    // when a frame takes only 3 ms to draw. Only react to sustained missed frames, and use wider
    // hysteresis on mobile so DRS does not oscillate FBO dimensions and shimmer cutout foliage.
    const interval = this.frameRateMode === 'high_refresh' ? 1000 / 90 : 1000 / 60;
    const stepDownMult = this.mobileFlag ? 1.18 : 1.14;
    // On small screens a CPU stall can otherwise leave a 60 FPS game at
    // 60% resolution. Keep the full emergency range for genuinely slow GPUs.
    const mobileAuto = this.mobileFlag && this.automaticBudget
      && this.frameRateMode === 'steady60' && !this.softwareBudget;
    const floor = mobileAuto && this.avgFrameMs <= 1000 / 36 ? MOBILE_DETAIL_SCALE : 0;
    const recovering = mobileAuto && this.drsScale < MOBILE_DETAIL_SCALE;
    if (this.avgFrameMs > interval * stepDownMult && this.drsScale > floor) {
      const next = Math.max(floor, computeNextDrsScale(this.drsScale, this.avgFrameMs, this.frameRateMode, this.mobileFlag));
      this.lowLoadStreak = 0;
      if (next !== this.drsScale) {
        this.drsScale = next;
        this.cooldownFrames = mobileAuto
          ? Math.min(60, Math.ceil(1000 / this.avgFrameMs))
          : this.mobileFlag ? 60 : 45;
        this.applyPixelRatioAndResize();
      }
    } else if (this.avgFrameMs < (recovering ? 1000 / 45 : interval * 1.04) && this.drsScale < DRS_MAX_SCALE) {
      this.lowLoadStreak++;
      if (this.lowLoadStreak >= (this.mobileFlag && !recovering ? 180 : 90)) {
        const next = Math.min(recovering ? MOBILE_DETAIL_SCALE : DRS_MAX_SCALE,
          Number((this.drsScale + (recovering ? 0.08 : 0.03)).toFixed(3)));
        this.lowLoadStreak = 0;
        if (next !== this.drsScale) {
          this.drsScale = next;
          this.cooldownFrames = this.mobileFlag && !recovering ? 120 : 60;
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

  public isContextLost(): boolean {
    return this.contextLost;
  }

  public onContextLost(cb: () => void): () => void {
    this.contextLostListeners.push(cb);
    return () => {
      this.contextLostListeners = this.contextLostListeners.filter((x) => x !== cb);
    };
  }

  public onContextRestored(cb: () => void): () => void {
    this.contextRestoredListeners.push(cb);
    return () => {
      this.contextRestoredListeners = this.contextRestoredListeners.filter((x) => x !== cb);
    };
  }

  public onShaderError(cb: (info: ShaderErrorDiagnostic) => void): () => void {
    this.shaderErrorListeners.push(cb);
    return () => {
      this.shaderErrorListeners = this.shaderErrorListeners.filter((x) => x !== cb);
    };
  }

  public getDiagnosticsSummary(): string {
    const { renderer } = this;
    const gl = renderer.getContext();
    const isWebGL2 = renderer.capabilities.isWebGL2;
    let unmaskedVendor = '';
    let unmaskedRenderer = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        unmaskedVendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? '');
        unmaskedRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '');
      }
    } catch {
      // ignore restricted driver queries
    }
    const extFloat = renderer.extensions.has('EXT_color_buffer_float');
    const extHalf = renderer.extensions.has('EXT_color_buffer_half_float');
    const el = renderer.domElement;
    return [
      `GPU: ${unmaskedRenderer || 'unknown'}${unmaskedVendor ? ` (${unmaskedVendor})` : ''}`,
      `WebGL: ${isWebGL2 ? '2.0' : '1.0'} | maxTex=${renderer.capabilities.maxTextureSize} | maxSamples=${renderer.capabilities.maxSamples}`,
      `HDR: float=${extFloat ? '1' : '0'}, half=${extHalf ? '1' : '0'}`,
      `Canvas: ${el.width}x${el.height} | Quality: ${this.quality} | ContextLost: ${this.contextLost ? 'yes' : 'no'}`,
    ].join('\n');
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    for (const cb of this.contextLostListeners) cb();
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.lastAppliedW = 0;
    this.lastAppliedH = 0;
    this.lastAppliedDpr = 0;
    for (const cb of this.contextRestoredListeners) cb();
    // Defer resize to the start of the next render tick so the canvas is never cleared out-of-band.
    this.resizePending = true;
  };

  private scheduleResize = (): void => {
    if (this.disposed) return;
    this.resizePending = true;
    if (typeof window !== 'undefined') {
      if (this.resizeSettleTimer !== null) window.clearTimeout(this.resizeSettleTimer);
      this.resizeSettleTimer = window.setTimeout(() => {
        this.resizeSettleTimer = null;
        if (this.disposed) return;
        this.forceRedrawPending = true;
        this.resizePending = true;
      }, 120);
    }
  };

  private handleNativeResize = (): void => {
    if (this.disposed) return;
    this.forceRedrawPending = true;
    this.resizePending = true;
  };

  public requestForceRedraw(): void {
    if (this.disposed) return;
    this.forceRedrawPending = true;
    this.resizePending = true;
  }

  private onResize = (): void => {
    this.scheduleResize();
  };

  /**
   * Synchronously applies any queued viewport/DRS resize right BEFORE rendering a frame.
   * Returns `true` when `renderer.setSize(...)` actually ran (clearing the drawing buffer)
   * or when a native window resize requested a forced redraw, signaling the loop to draw
   * immediately even during modal throttling.
   */
  public flushPendingResize(): boolean {
    if ((!this.resizePending && !this.forceRedrawPending) || this.disposed || this.contextLost) {
      return false;
    }
    this.resizePending = false;
    const resized = this.applyResizeNow();
    if (this.forceRedrawPending) {
      this.forceRedrawPending = false;
      if (!resized && this.lastAppliedW >= 16 && this.lastAppliedH >= 16) {
        this.renderer.setViewport(0, 0, this.lastAppliedW, this.lastAppliedH);
      }
      return true;
    }
    return resized;
  }

  private applyResizeNow(): boolean {
    if (this.disposed || this.contextLost) return false;
    const rawW = this.container.clientWidth;
    const rawH = this.container.clientHeight;
    // Skip transient 0x0 / minimized Win32 style-switch frames so FBOs never shrink to 1x1.
    if (rawW < 16 || rawH < 16) {
      if (this.resizeRetryTimer === null && typeof window !== 'undefined') {
        this.resizeRetryTimer = window.setTimeout(() => {
          this.resizeRetryTimer = null;
          this.scheduleResize();
        }, 120);
      }
      return false;
    }
    const dpr = this.computeEffectivePixelRatio(rawW, rawH);
    if (
      rawW === this.lastAppliedW &&
      rawH === this.lastAppliedH &&
      Math.abs(dpr - this.lastAppliedDpr) < 1e-3
    ) {
      return false;
    }
    this.lastAppliedW = rawW;
    this.lastAppliedH = rawH;
    this.lastAppliedDpr = dpr;
    this.camera.aspect = rawW / rawH;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(rawW, rawH, false);
    for (const cb of this.resizeListeners) cb(rawW, rawH);
    return true;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizePending = false;
    this.forceRedrawPending = false;
    if (this.resizeRetryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.resizeRetryTimer);
      this.resizeRetryTimer = null;
    }
    if (this.resizeSettleTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.resizeSettleTimer);
      this.resizeSettleTimer = null;
    }
    window.removeEventListener('resize', this.scheduleResize);
    window.removeEventListener('jyx3-native-resize', this.handleNativeResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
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
