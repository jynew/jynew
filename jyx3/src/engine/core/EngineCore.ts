import * as THREE from 'three';
import type { GraphicsQuality } from './types';

function computePixelRatio(quality: GraphicsQuality): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (quality === 'low') return Math.min(dpr, 1.0);
  if (quality === 'medium') return Math.min(dpr, 1.5);
  return Math.min(dpr, 2.0);
}

/**
 * Owns core WebGLRenderer, Scene, PerspectiveCamera, Clock, PMREMGenerator,
 * and viewport resizing. Kept thin so rendering passes live separately.
 */
export class EngineCore {
  public readonly container: HTMLElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly clock = new THREE.Clock();
  public readonly pmrem: THREE.PMREMGenerator;

  private quality: GraphicsQuality;
  private resizeListeners: Array<(w: number, h: number) => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private disposed = false;

  constructor(container: HTMLElement, quality: GraphicsQuality = 'high') {
    this.container = container;
    this.quality = quality;

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(computePixelRatio(quality));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.25, 2400);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(container);
    }
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.renderer.setPixelRatio(computePixelRatio(quality));
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.onResize();
  }

  public setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = Math.max(0.5, Math.min(2.0, exposure));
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
