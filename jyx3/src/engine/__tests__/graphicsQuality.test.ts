import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeObjectSubtree, markSharedModelSubtree, retainSceneTextures } from '../core/AssetCache';
import { capPixelRatioToMaxResolution } from '../core/EngineCore';
import { initialQuality, mobileGraphicsDevice } from '../../core/store/graphicsQuality';
import { AdaptiveQuality, GRAPHICS_LEVELS, GRAPHICS_PROFILES, graphicsBackend, recommendedQuality } from '../core/graphicsQuality';
import {
  applyNativeWuxiaMaterials,
  applySceneQuality,
  checkActorOccludedFromCamera,
  createMaterialAnimationContext,
} from '../pipeline/NativeMaterialSystem';
import { addLandscapeDetails } from '../pipeline/LandscapeDetails';
import { buildShoreField } from '../pipeline/Shoreline';
import { terrainGrid } from '../pipeline/TerrainGrid';
import { addTerrainBorder } from '../pipeline/TerrainBorder';

function heightfield() {
  const geo = new THREE.PlaneGeometry(8, 8, 4, 4).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshLambertMaterial();
  mat.userData.terrainTiles = [];
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, i % 5 < 2 ? -1 : 1);
  return new THREE.Mesh(geo, mat);
}

describe('visual settings', () => {
  it('uses mobile cache and graphics hints on iPadOS, HarmonyOS and compact touch webviews', () => {
    const touch = { userAgent: 'Desktop', maxTouchPoints: 5, hardwareConcurrency: 8, deviceMemory: 4 };
    expect(mobileGraphicsDevice({ ...touch, userAgent: 'Macintosh' })).toBe(true);
    expect(mobileGraphicsDevice({ userAgent: 'HarmonyOS' })).toBe(true);
    expect(initialQuality(touch, 390)).toBe('low');
    expect(initialQuality(touch, 900)).toBe('medium');
    expect(mobileGraphicsDevice({ ...touch, maxTouchPoints: 0 }, 390)).toBe(false);
  });

  it('uses conservative tiers on small phones and entry level PCs', () => {
    expect(recommendedQuality(true, 8, 4)).toBe('low');
    expect(recommendedQuality(true, 4)).toBe('low');
    expect(recommendedQuality(true)).toBe('low');
    expect(recommendedQuality(false, 4, 4)).toBe('low');
    expect(recommendedQuality(false, 4, 8)).toBe('medium');
    expect(recommendedQuality(false, 8, 8)).toBe('high');
  });

  it('detects small or software WebGL devices even when CPU hints are optimistic', () => {
    expect(graphicsBackend(4096)).toBe('limited');
    expect(graphicsBackend(16384, 'ANGLE (Google, Vulkan 1.3 SwiftShader Device)')).toBe('software');
    expect(graphicsBackend(16384, 'llvmpipe (LLVM)')).toBe('software');
    expect(graphicsBackend(16384, 'NVIDIA Direct3D11')).toBe('hardware');
    expect(graphicsBackend(8192)).toBe('hardware');
    expect(graphicsBackend(16384, 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x000013C0))')).toBe('integrated');
    expect(graphicsBackend(8192, 'ANGLE (Intel, Intel(R) UHD Graphics 630)')).toBe('integrated');
    expect(graphicsBackend(4096, 'Intel HD Graphics')).toBe('limited');
    expect(graphicsBackend(16384, 'AMD Radeon RX 6800 XT')).toBe('hardware');
    expect(graphicsBackend(16384, 'Intel(R) Arc Graphics')).toBe('hardware');
  });

  it('allows a slower mobile cadence and falls back on sustained overload', () => {
    const monitor = new AdaptiveQuality();
    for (let i = 0; i < 252; i++) expect(monitor.sample(25, 'medium', true)).toBe('medium');
    for (let i = 0; i < 75; i++) expect(monitor.sample(40, 'medium', true)).toBe('medium');
    expect(monitor.sample(40, 'medium', true)).toBe('low');
  });

  it('prefers lower effects to sustained low resolution on a phone, but ignores a transient dip', () => {
    const monitor = new AdaptiveQuality();
    const feed = (scale: number, frames: number) => {
      for (let i = 0; i < frames; i++) expect(monitor.sample(25, 'medium', true, scale)).toBe('medium');
    };
    feed(1, 72); // startup
    feed(.84, 60);
    feed(.92, 60);
    feed(.84, 119);
    expect(monitor.sample(25, 'medium', true, .84)).toBe('low');
  });

  it('does not get stuck on a GPU delivering fewer than four frames per second', () => {
    const monitor = new AdaptiveQuality();
    let level: (typeof GRAPHICS_LEVELS)[number] = 'medium';
    for (let i = 0; i < 20; i++) level = monitor.sample(310, level, true);
    expect(level).toBe('low');
  });

  it('waits for sustained frame loss, ignores pauses and never oscillates', () => {
    const monitor = new AdaptiveQuality();
    let level: (typeof GRAPHICS_LEVELS)[number] = 'high';
    const feed = (frames: number, ms: number) => {
      for (let i = 0; i < frames; i++) level = monitor.sample(ms, level, false);
      return level;
    };
    expect(feed(120, 16)).toBe('high');
    expect(feed(50, 1000)).toBe('high');
    expect(feed(40, 40)).toBe('high');
    expect(feed(200, 16)).toBe('high');
    expect(feed(80, 40)).toBe('medium');
    expect(feed(50, 40)).toBe('medium');
    expect(feed(100, 40)).toBe('low');
    expect(feed(800, 12)).toBe('low');
  });

  it('uses bounded defaults on mobile and low memory devices', () => {
    expect(recommendedQuality(true, 8, 8)).toBe('medium');
    expect(recommendedQuality(false, 2, 16)).toBe('low');
    expect(recommendedQuality(true, 8, 2)).toBe('low');
    expect(recommendedQuality(false)).toBe('high');
    expect(GRAPHICS_LEVELS.map(level => {
      const profile = GRAPHICS_PROFILES[level];
      return 2160 * capPixelRatioToMaxResolution(3840, 2160, 2, profile.width, profile.height);
    })).toEqual([720, 900, 1080, 1080]);
    expect(GRAPHICS_LEVELS.map(q => GRAPHICS_PROFILES[q].shadowSize)).toEqual([0, 1024, 2048, 4096]);
    expect(GRAPHICS_LEVELS.map(q => GRAPHICS_PROFILES[q].contactSamples)).toEqual([0, 0, 6, 12]);
    expect(GRAPHICS_LEVELS.map(q => GRAPHICS_PROFILES[q].occlusionSamples)).toEqual([0, 8, 12, 20]);
    expect(GRAPHICS_LEVELS.map(q => GRAPHICS_PROFILES[q].shaftSteps)).toEqual([0, 0, 10, 18]);
  });

  it('retains ink, authored toon steps and diffuse occlusion at every quality level', () => {
    const actor = new THREE.Group();
    const map = new THREE.Texture(), aoMap = new THREE.Texture();
    const source = new THREE.MeshStandardMaterial({ map, aoMap, aoMapIntensity: 0.5, metalness: 1 });
    source.userData = {
      jyx2Shader: 'character', steps: 3.07, toonEffect: 1, outlineWidth: 0.01, outlineColor: '#452727',
    };
    const body = new THREE.Mesh(new THREE.BoxGeometry(), source);
    actor.add(body);
    applyNativeWuxiaMaterials(actor, { defaultShader: 'character' });
    const ink = body.userData._jyx2OutlineMesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    prop.userData.isJyx2Outline = true;
    actor.add(prop);
    const material = body.material as THREE.Material;
    expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect((material as THREE.MeshLambertMaterial).map).toBe(map);
    expect((material as THREE.MeshLambertMaterial).aoMap).toBe(aoMap);
    expect((material as THREE.MeshLambertMaterial).aoMapIntensity).toBe(0.5);
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
    material.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.uSteps.value).toBe(3.07);
    expect(shader.uniforms.uToonEffect.value).toBe(1);
    expect(shader.uniforms.uRimStrength.value).toBe(0.14);
    expect(shader.uniforms.uBrush).toBeUndefined();
    expect(shader.fragmentShader).toContain('floor( jyxDif * uSteps )');
    expect(shader.fragmentShader.match(/outgoingLight \+= .*jyxRim.*/g))
      .toEqual(['outgoingLight += diffuseColor.rgb * jyxRim * uRimStrength;']);
    for (const level of [...GRAPHICS_LEVELS, 'low'] as const) {
      applySceneQuality(actor, level);
      expect(ink.material.visible).toBe(true);
      expect(ink.material.color.getHexString()).toBe('452727');
      expect(ink.material.userData._baseOutlineNDC).toBe(0.002);
      expect(prop.material.visible).toBe(level !== 'low');
      expect(aoMap.anisotropy).toBe(GRAPHICS_PROFILES[level].anisotropy);
    }
    disposeObjectSubtree(actor);
  });

  it('changes foliage density in place and keeps hidden objects hidden', () => {
    const root = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ map: new THREE.Texture(), alphaTest: 0.4 });
    mat.userData.jyx2Converted = 'leaf';
    const mask = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
    mask.visible = false;
    const details = new THREE.InstancedMesh(mask.geometry, mat, 20);
    details.userData.isLandscapeDetail = true;
    root.add(mask, details);
    for (const level of [...GRAPHICS_LEVELS, 'low', 'high'] as const) {
      applySceneQuality(root, level);
      expect(mask.visible).toBe(false);
      expect(mat.map?.anisotropy).toBe(GRAPHICS_PROFILES[level].anisotropy);
      expect(mat.alphaToCoverage).toBe(GRAPHICS_PROFILES[level].samples > 0);
      expect(details.count).toBe(Math.round(20 * GRAPHICS_PROFILES[level].detail));
      expect(details.visible).toBe(details.count > 0);
    }
    disposeObjectSubtree(root);
  });

  it('changes cutouts on adaptive downshifts without re-uploading resident maps', () => {
    const map = new THREE.Texture();
    const mat = new THREE.MeshLambertMaterial({ map, alphaTest: 0.4 });
    mat.userData.jyx2Converted = 'leaf';
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
    applySceneQuality(mesh, 'high');
    const version = map.version;
    expect(mat.alphaToCoverage).toBe(true);
    applySceneQuality(mesh, 'low', null);
    expect(mat.alphaToCoverage).toBe(false);
    expect(map.version).toBe(version);
    expect(map.anisotropy).toBe(GRAPHICS_PROFILES.high.anisotropy);
    applySceneQuality(mesh, 'low');
    expect(map.anisotropy).toBe(1);
    disposeObjectSubtree(mesh);
  });

  it('keeps the animated grass and actor cutout shader hooks after changing tier', () => {
    const ctx = createMaterialAnimationContext();
    const mat = new THREE.MeshStandardMaterial({ name: 'Grass_01', alphaTest: 0.4 });
    mat.userData.jyx2Shader = 'grass';
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), mat);
    applyNativeWuxiaMaterials(mesh, { viewTarget: ctx.viewTarget });
    ctx.update(0, 1, new THREE.Vector3(3, 4, 5));
    for (const level of GRAPHICS_LEVELS) {
      applySceneQuality(mesh, level);
      const shader = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
      mesh.material.onBeforeCompile(shader as never, {} as never);
      expect(shader.uniforms.uActorTarget.value).toBe(ctx.viewTarget);
      expect(shader.vertexShader).toContain('jyxWindW');
      expect(shader.fragmentShader).toContain('vBladeTip');
      expect(shader.fragmentShader.includes('float fw =')).toBe(GRAPHICS_PROFILES[level].samples > 0);
    }
    // High-quality HDR may have no supported multisample format on a phone.
    applySceneQuality(mesh, 'high', 4, 0);
    expect(mesh.material.alphaToCoverage).toBe(false);
    ctx.clear();
    expect(ctx.viewTarget.y).toBeLessThan(-500);
  });

  it('only enables scene cutout when geometry actually occludes the actor from the camera', () => {
    const camPos = new THREE.Vector3(0, 8, 7);
    const actorPos = new THREE.Vector3(0, 0, 0);
    const root = new THREE.Group();

    // 1. Stone wall strictly BEHIND the actor (like standing in front of an indoor wall) -> NOT occluded
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(6, 3.2, 0.4),
      new THREE.MeshLambertMaterial()
    );
    backWall.position.set(0, 1.6, -0.8);
    root.add(backWall);

    // 2. Side wall beside the actor -> NOT occluded
    const sideWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 3.2, 4),
      new THREE.MeshLambertMaterial()
    );
    sideWall.position.set(2.5, 1.6, 2.0);
    root.add(sideWall);

    // 3. Floor plane under the actor -> NOT occluded
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial()
    );
    floor.position.set(0, 0, 0);
    root.add(floor);
    root.updateMatrixWorld(true);

    expect(checkActorOccludedFromCamera(camPos, actorPos, root)).toBe(false);

    // Material animation context keeps cutout disabled when occluded=false
    const ctx = createMaterialAnimationContext();
    ctx.update(0, 1, actorPos, { occluded: false, dt: 0.016 });
    expect(ctx.cutoutWeight.value).toBe(0);
    expect(ctx.viewTarget.y).toBeLessThan(-500);

    // 4. Add a wall strictly BETWEEN camera and actor -> occluded = true!
    const frontWall = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3.2, 0.4),
      new THREE.MeshLambertMaterial()
    );
    frontWall.position.set(0, 1.6, 1.8);
    root.add(frontWall);
    root.updateMatrixWorld(true);

    expect(checkActorOccludedFromCamera(camPos, actorPos, root)).toBe(true);

    // Smoothly ramps cutoutWeight up while occluded, then smoothly back to 0 when clear
    ctx.update(0.1, 1, actorPos, { occluded: true, dt: 0.05 });
    expect(ctx.cutoutWeight.value).toBeGreaterThan(0);
    expect(ctx.viewTarget.x).toBe(0);
    expect(ctx.viewTarget.y).toBe(0);

    ctx.update(0.3, 1, actorPos, { occluded: true, dt: 0.2 });
    expect(ctx.cutoutWeight.value).toBe(1);

    ctx.update(0.6, 1, actorPos, { occluded: false, dt: 0.25 });
    expect(ctx.cutoutWeight.value).toBe(0);
    expect(ctx.viewTarget.y).toBeLessThan(-500);

    disposeObjectSubtree(root);
  });
});

describe('scene resource ownership', () => {
  it('disposes replaced instance materials, bone textures and owned buffers exactly once', () => {
    const root = new THREE.Group();
    const source = new THREE.MeshStandardMaterial();
    const geo = new THREE.BoxGeometry();
    const mesh = new THREE.SkinnedMesh(geo, source);
    const bone = new THREE.Bone();
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    mesh.skeleton.computeBoneTexture();
    const bones = vi.spyOn(mesh.skeleton.boneTexture!, 'dispose');
    const raw = vi.spyOn(source, 'dispose');
    const sharedGeo = vi.spyOn(geo, 'dispose');
    root.add(mesh);
    markSharedModelSubtree(root);
    applyNativeWuxiaMaterials(root, { defaultShader: 'character' });
    const replacement = vi.spyOn(mesh.material, 'dispose');
    const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(), mesh.material, 4);
    const instances = vi.spyOn(inst, 'dispose');
    root.add(inst);
    disposeObjectSubtree(root);
    expect(bones).toHaveBeenCalledTimes(1);
    expect(replacement).toHaveBeenCalledTimes(1);
    expect(instances).toHaveBeenCalledTimes(1);
    expect(raw).not.toHaveBeenCalled();
    expect(sharedGeo).not.toHaveBeenCalled();
  });

  it('keeps control maps alive until both exploration and combat release them', () => {
    const world = new THREE.Group(), battle = new THREE.Group(), tile = new THREE.Texture();
    const dispose = vi.spyOn(tile, 'dispose');
    retainSceneTextures(world, [tile, tile]);
    retainSceneTextures(world, [tile]);
    retainSceneTextures(battle, [tile]);
    disposeObjectSubtree(world);
    disposeObjectSubtree(world);
    expect(dispose).not.toHaveBeenCalled();
    disposeObjectSubtree(battle);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe('native terrain presentation', () => {
  it('samples reversed grids in world space and never moves the navigation surface', () => {
    const mesh = heightfield();
    mesh.position.set(20, 3, -4);
    mesh.scale.set(-1, 2, 1);
    const grid = terrainGrid(mesh)!;
    expect(grid.sample(24, -4)).toBeCloseTo(1);
    expect(grid.sample(20, -4)).toBeCloseTo(5);
    expect(grid.sample(21, -4)).toBeCloseTo(3);
    expect(grid.sample(-100, 4)).toBeNull();
    const before = mesh.geometry.attributes.position.array.slice();
    const shore = buildShoreField(mesh, 3)!;
    expect(shore.offsets[1]).toBeGreaterThan(0);
    expect(shore.offsets[2]).toBe(0);
    expect(shore.mask.image.width).toBe(5);
    expect(mesh.geometry.attributes.position.array).toEqual(before);
    expect(buildShoreField(mesh, 9)).toBeNull();
    mesh.rotation.y = 0.1;
    expect(buildShoreField(mesh, 3)).toBeNull();
    shore.mask.dispose();
  });

  it('joins edge UVs and vertices and makes off-map terrain unpickable', () => {
    const mesh = heightfield();
    const root = new THREE.Group(), backdrop = new THREE.Group();
    root.add(mesh);
    addTerrainBorder(root, mesh, backdrop);
    expect(backdrop.children).toHaveLength(4);
    const strip = backdrop.children[0] as THREE.Mesh;
    for (const key of ['uv', 'position']) {
      const attr = strip.geometry.getAttribute(key);
      const edge = mesh.geometry.getAttribute(key);
      expect(attr.array.slice(0, 5 * attr.itemSize)).toEqual(edge.array.slice(0, 5 * attr.itemSize));
    }
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 5, -6), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(backdrop)).toHaveLength(0);
    disposeObjectSubtree(backdrop);
  });

  it('only grows petals at enabled, static flowering or golden trees', () => {
    const root = new THREE.Group(), backdrop = new THREE.Group();
    const tree = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshBasicMaterial({ name: 'Tree_09_4' }));
    tree.position.set(2, 1, 0);
    root.add(tree);
    const land = heightfield();
    const ctx = createMaterialAnimationContext();
    addLandscapeDetails(root, backdrop, new Set([tree]), land, ctx);
    tree.visible = false;
    addLandscapeDetails(root, backdrop, new Set(), land, ctx);
    expect(backdrop.children).toHaveLength(0);
    tree.visible = true;
    addLandscapeDetails(root, backdrop, new Set(), land, ctx);
    const petals = backdrop.getObjectByName('Landscape_petal');
    expect(petals).toBeInstanceOf(THREE.InstancedMesh);
    expect(ctx.windMaterials).toHaveLength(1);
    disposeObjectSubtree(backdrop);
  });
});
