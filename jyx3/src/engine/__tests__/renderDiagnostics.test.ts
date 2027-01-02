import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  attachResilientTexturePlugin,
  getGltfTextureReport,
  normalizeAssetUrl,
} from '../core/AssetCache';
import { ambientPass } from '../core/AmbientPass';
import { PostProcessingPipeline, verifyRenderTargetComplete, visitShaderVariants } from '../core/PostProcessingPipeline';
import { warmArrival } from '../pipeline/SceneWarmup';
import type { ComposedSceneHandle } from '../pipeline/NativeSceneComposer';
import type { SceneDef } from '../../core/schema/modSchema';
import { isChunkLoadError } from '../../platform/lazyWithRetry';
import type { EngineCore, ShaderErrorDiagnostic } from '../core/EngineCore';

function makeMockCore(opts: {
  checkFramebufferStatus?: (target: number) => number;
  hasFloat?: boolean;
  hasHalf?: boolean;
  maxSamples?: number;
}) {
  let currentTarget: THREE.WebGLRenderTarget | null = null;
  const shaderErrorListeners: Array<(info: ShaderErrorDiagnostic) => void> = [];
  const gl = {
    FRAMEBUFFER: 0x8d40,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    FRAMEBUFFER_INCOMPLETE_ATTACHMENT: 0x8cd6,
    RENDERBUFFER: 0x8d41,
    SAMPLES: 0x80a9,
    DEPTH_COMPONENT24: 0x81a6,
    RGBA16F: 0x881a,
    RGBA8: 0x8058,
    getInternalformatParameter: () => new Int32Array([4, 2, 0]),
    checkFramebufferStatus: opts.checkFramebufferStatus,
  };
  const renderer = {
    domElement: { width: 800, height: 600 },
    toneMapping: THREE.NoToneMapping,
    capabilities: { maxSamples: opts.maxSamples ?? 4 },
    extensions: {
      has: (name: string) =>
        name === 'EXT_color_buffer_float'
          ? Boolean(opts.hasFloat ?? true)
          : name === 'EXT_color_buffer_half_float'
            ? Boolean(opts.hasHalf ?? true)
            : false,
    },
    shadowMap: { enabled: false },
    getContext: () => gl,
    getRenderTarget: () => currentTarget,
    setRenderTarget: (rt: THREE.WebGLRenderTarget | null) => {
      currentTarget = rt;
    },
    render: vi.fn(),
    compile: vi.fn(),
  } as unknown as THREE.WebGLRenderer;

  const core = {
    renderer,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 100),
    isMobile: () => false,
    isContextLost: () => false,
    getQuality: () => 'high' as const,
    getExposure: () => 1.0,
    onResizeCallback: () => () => {},
    onContextRestored: () => () => {},
    onShaderError: (cb: (info: ShaderErrorDiagnostic) => void) => {
      shaderErrorListeners.push(cb);
      return () => {
        const idx = shaderErrorListeners.indexOf(cb);
        if (idx >= 0) shaderErrorListeners.splice(idx, 1);
      };
    },
    emitShaderError: (info: ShaderErrorDiagnostic) => {
      for (const cb of [...shaderErrorListeners]) cb(info);
    },
  };
  return { core: core as unknown as EngineCore & { emitShaderError: (info: ShaderErrorDiagnostic) => void }, renderer, gl };
}

describe('render white-screen diagnostics and fallbacks', () => {
  it('warms only arrival textures, without drawing or continuing uploads after a portal is claimed', async () => {
    const { core, renderer } = makeMockCore({});
    const post = new PostProcessingPipeline(core);
    const root = new THREE.Group();
    const mesh = (x: number, side = 1024) => {
      const map = new THREE.Texture({ width: side, height: side } as HTMLImageElement);
      const obj = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ map }));
      obj.position.x = x;
      root.add(obj);
      return obj;
    };
    mesh(200);
    mesh(0).visible = false;
    mesh(0, 8192);
    const resident = mesh(0).material.map;
    const first = mesh(0);
    mesh(1);
    root.updateMatrixWorld();
    const handle = { root, meta: { camera: { offset: { x: 0, y: 0, z: 5 } } } } as unknown as ComposedSceneHandle;
    const upload = vi.fn();
    Object.assign(renderer, { initTexture: upload, properties: { has: (t: THREE.Texture) => t === resident } });
    let background = true;
    const task = {
      isCancelled: () => false,
      isBackground: () => background,
      yieldToFrame: async () => { background = false; },
    };
    await warmArrival(core, post, {} as SceneDef, handle, new THREE.Vector3(), task);
    expect(upload.mock.calls).toEqual([[first.material.map]]);
    expect(root.parent).toBeNull();
    expect(renderer.render).not.toHaveBeenCalled();
    expect(renderer.compile).not.toHaveBeenCalled();
    post.dispose();
  });

  it('finishes only the abandoned portal links before dropping its shadow materials', async () => {
    const { core, renderer, gl } = makeMockCore({});
    const post = new PostProcessingPipeline(core);
    const root = new THREE.Group();
    const caster = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ map: new THREE.Texture() }));
    caster.castShadow = true;
    root.add(caster);
    const handle = { root, meta: {} } as unknown as ComposedSceneHandle;
    const programs = [{ program: 'live' }];
    const events: string[] = [];
    Object.assign(core, { getMaxAnisotropy: () => 1 });
    Object.assign(gl, {
      flush: vi.fn(), isContextLost: () => false, LINK_STATUS: 1,
      getExtension: () => ({ COMPLETION_STATUS_KHR: 2 }),
      getProgramParameter(program: string, type: number) {
        events.push(program + '.' + type);
        return program === 'colour';
      },
    });
    Object.assign(renderer, { info: { programs } });
    renderer.extensions.has = () => true;
    renderer.shadowMap.enabled = true;
    vi.spyOn(post, 'compileVisible').mockImplementation(obj => {
      programs.push({ program: obj === root ? 'colour' : 'depth' });
      if (obj && obj !== root) {
        const mesh = obj.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshDepthMaterial>;
        mesh.material.addEventListener('dispose', () => events.push('dispose'));
      }
    });
    let cancelled = false;
    await warmArrival(core, post, { theme: 'bamboo' } as SceneDef, handle, new THREE.Vector3(), {
      isCancelled: () => cancelled,
      isBackground: () => !cancelled,
      yieldToFrame: async () => { cancelled = true; },
    });
    programs.push({ program: 'later' });
    handle.releaseWarmup?.();
    expect(events).toEqual(['colour.2', 'depth.2', 'depth.1', 'dispose']);
    expect(handle.releaseWarmup).toBeUndefined();
    post.dispose();
  });

  it('submits shared materials once per layout while retaining morph, skin and instance variants', () => {
    const root = new THREE.Group();
    const camera = new THREE.Camera();
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshLambertMaterial();
    const plain = new THREE.Mesh(geometry, material);
    const instances = new THREE.InstancedMesh(geometry, material, 1);
    const coloured = new THREE.InstancedMesh(geometry, material, 1);
    coloured.setColorAt(0, new THREE.Color());
    const skin = new THREE.SkinnedMesh(geometry, material);
    const morph = plain.clone();
    morph.morphTargetInfluences = [0];
    const tangent = new THREE.Mesh(geometry.clone(), material);
    tangent.geometry.setAttribute('tangent', new THREE.Float32BufferAttribute([1, 0, 0, 1], 4));
    const alpha = new THREE.Mesh(geometry.clone(), material);
    alpha.geometry.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 0.5], 4));
    const hidden = new THREE.Group();
    hidden.add(plain.clone());
    hidden.visible = false;
    const offLayer = new THREE.Mesh();
    offLayer.layers.set(2);
    root.add(hidden, offLayer, plain, plain.clone(), instances, coloured, skin, morph, tangent, alpha);
    const submitted: THREE.Object3D[] = [];
    visitShaderVariants(root, camera, node => submitted.push(node));
    expect(submitted.map(node => node.uuid)).toEqual(
      [plain, instances, coloured, skin, morph, tangent, alpha].map(node => node.uuid)
    );
  });

  it('prelinks post-processing only when supported and restores the render target without drawing', () => {
    const { core, renderer, gl } = makeMockCore({ checkFramebufferStatus: () => 0x8cd5 });
    const post = new PostProcessingPipeline(core, 'high');
    const previous = new THREE.WebGLRenderTarget(8, 8);
    renderer.setRenderTarget(previous);
    post.primePasses();
    expect(renderer.compile).not.toHaveBeenCalled();
    vi.spyOn(renderer.extensions, 'has').mockReturnValue(true);
    Object.assign(gl, { flush: vi.fn() });
    post.primePasses();
    expect(renderer.compile).toHaveBeenCalledTimes(4);
    expect(renderer.getRenderTarget()).toBe(previous);
    expect(renderer.render).not.toHaveBeenCalled();
    post.dispose();
  });

  it('normalizes relative dot segments in asset URLs without breaking blob/data/query strings', () => {
    expect(
      normalizeAssetUrl('http://jyx3mod.localhost/tok/assets/jyx2-3d/scenes/jyx2/../../shared/tex/abc.webp?rev=2')
    ).toBe('http://jyx3mod.localhost/tok/assets/jyx2-3d/shared/tex/abc.webp?rev=2');
    expect(normalizeAssetUrl('/assets/jyx2-3d/scenes/sample/../../shared/tex/a.webp?_jyx3_r=1')).toBe(
      '/assets/jyx2-3d/shared/tex/a.webp?_jyx3_r=1'
    );
    expect(normalizeAssetUrl('blob:http://localhost/1234')).toBe('blob:http://localhost/1234');
    expect(normalizeAssetUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
  });

  it('guards ambient pass depth math and post-processing finite values without GLSL3-only builtins', () => {
    expect(ambientPass).toContain('log2(max(-p.z, 1e-4))');
    expect(ambientPass).toContain('clamp(textureLod(tDepth, uv, 0.).r, 0., 1.)');
  });

  it('skips framebuffer status failure when mock WebGL lacks checkFramebufferStatus', () => {
    const { renderer } = makeMockCore({});
    const rt = new THREE.WebGLRenderTarget(16, 16);
    expect(verifyRenderTargetComplete(renderer, rt)).toEqual({ ok: true, status: 0 });
    rt.dispose();
  });

  it('falls back to direct rendering when every offscreen FBO is incomplete', () => {
    const { core, renderer } = makeMockCore({
      checkFramebufferStatus: () => 0x8cd6, // FRAMEBUFFER_INCOMPLETE_ATTACHMENT
      hasFloat: true,
      hasHalf: true,
      maxSamples: 4,
    });
    const post = new PostProcessingPipeline(core, 'high');
    expect(post.isDirectRenderFallback()).toBe(true);
    expect(post.samples).toBe(0);
    expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    post.render();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    post.dispose();
  });

  it('falls back to direct rendering on shader error during a post-processing pass', () => {
    const { core, renderer } = makeMockCore({
      checkFramebufferStatus: () => 0x8cd5,
      hasFloat: true,
      hasHalf: true,
      maxSamples: 0,
    });
    const post = new PostProcessingPipeline(core, 'high');
    const onFallback = vi.fn();
    post.onFallbackCallback(onFallback);
    expect(post.isDirectRenderFallback()).toBe(false);

    // First scene render succeeds, then force a shader error when grade/bloom runs via quad.render
    const realRender = renderer.render as ReturnType<typeof vi.fn>;
    let callCount = 0;
    realRender.mockImplementation(() => {
      callCount++;
      if (callCount === 2) {
        core.emitShaderError({ summary: 'ERROR: 0:12: compile error', materialName: 'grade' });
      }
    });
    post.render();
    expect(post.isDirectRenderFallback()).toBe(true);
    expect(onFallback).toHaveBeenCalledTimes(1);
    post.dispose();
  });

  it('retries failed GLTF images via TextureLoader and records unrecoverable failures', async () => {
    const loader = new GLTFLoader();
    attachResilientTexturePlugin(loader);
    let capturedPlugin: { parser?: unknown } = {};
    let hookParser: {
      options: { path: string; manager: THREE.LoadingManager };
      json: { images: Array<{ uri: string }> };
      loadImageSource: (idx: number, imgLoader: THREE.Loader) => Promise<THREE.Texture>;
    } | null = null;
    loader.register((parser) => {
      hookParser = parser as unknown as typeof hookParser;
      return { name: 'Spy' };
    });

    vi.stubGlobal('self', globalThis);
    const texSpy = vi
      .spyOn(THREE.TextureLoader.prototype, 'loadAsync')
      .mockResolvedValueOnce(new THREE.Texture())
      .mockRejectedValueOnce(new Error('HTTP 404'));

    try {
      const dummyGlb = (() => {
        const json = JSON.stringify({
          asset: { version: '2.0' },
          images: [{ uri: '../../shared/tex/recovered.webp' }, { uri: '../../shared/tex/missing.webp' }],
        });
        let padded = json;
        while (padded.length % 4) padded += ' ';
        const jsonBytes = new TextEncoder().encode(padded);
        const buf = new ArrayBuffer(20 + jsonBytes.byteLength);
        const dv = new DataView(buf);
        dv.setUint32(0, 0x46546c67, true);
        dv.setUint32(4, 2, true);
        dv.setUint32(8, buf.byteLength, true);
        dv.setUint32(12, jsonBytes.byteLength, true);
        dv.setUint32(16, 0x4e4f534a, true);
        new Uint8Array(buf, 20).set(jsonBytes);
        return buf;
      })();

      const gltf = await loader.parseAsync(dummyGlb, '/assets/jyx2-3d/scenes/sample/');
      capturedPlugin.parser = hookParser;
      expect(hookParser).not.toBeNull();

      // Inject failure on first inner load: should recover via TextureLoader.loadAsync
      // GLTFLoader reads self.URL before dispatching to the image loader, even
      // for external textures. Supply the browser alias for this Node test.
      vi.stubGlobal('self', globalThis);
      const baseLoader = new THREE.ImageBitmapLoader();
      const origLoad = baseLoader.load;
      baseLoader.load = ((_u: string, _onL: unknown, _onP: unknown, onE?: (err: unknown) => void) => {
        onE?.(new Error('createImageBitmap failed'));
      }) as typeof origLoad;

      const recovered = await hookParser!.loadImageSource(0, baseLoader);
      expect(recovered).toBeInstanceOf(THREE.Texture);

      await expect(hookParser!.loadImageSource(1, baseLoader)).rejects.toThrow('HTTP 404');

      const report = getGltfTextureReport(gltf);
      expect(report).toBeDefined();
      expect(report!.total).toBe(2);
      expect(report!.failed).toBe(1);
      expect(report!.failedSamples[0].uri).toBe('../../shared/tex/missing.webp');
    } finally {
      vi.unstubAllGlobals();
      texSpy.mockRestore();
    }
  });

  it('distinguishes chunk load errors from WebGL runtime errors', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /x.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Error creating WebGL context.'))).toBe(false);
  });
});
