import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultTerrainEdits } from '../../core/editor/terrainBrush';
import { isWalkableSurfaceMesh } from '../character/CharacterController';
import { disposeObjectSubtree } from '../core/AssetCache';
import { getGroundDetail } from '../pipeline/GroundDetail';
import { addLandscapeDetails } from '../pipeline/LandscapeDetails';
import { applyNativeWuxiaMaterials, applySceneQuality, createMaterialAnimationContext } from '../pipeline/NativeMaterialSystem';
import { applyTerrainEditsToMesh, disposeEditableTerrainOverlay, upgradeTerrainMaterial } from '../pipeline/NativeTerrainSystem';
import { rockFloor, updateRockFloor } from '../pipeline/RockFooting';
import * as textures from '../wuxiaTextures';

function field() {
  return new THREE.Mesh(new THREE.PlaneGeometry(8, 8, 4, 4).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial());
}

function compile(material: THREE.Material) {
  const shader = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as never, {} as never);
  return shader;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('terrain detail and layer weights', () => {
  it('shares one mipmapped, wrapping texture for grass, gravel and grit', () => {
    const tile = getGroundDetail();
    expect(getGroundDetail()).toBe(tile);
    expect(tile.generateMipmaps).toBe(true);
    expect(tile.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(tile.wrapS).toBe(THREE.RepeatWrapping);
    expect(tile.wrapT).toBe(THREE.RepeatWrapping);
    expect(tile.image.data.byteLength).toBeLessThanOrEqual(1024 * 1024);
    for (let i = 0; i < 4; ++i) {
      const values = (tile.image.data as Uint8Array).filter((_, j) => j % 4 === i);
      expect(values.some(x => x < 78)).toBe(true);
      expect(values.some(x => x > 178)).toBe(true);
    }
  });

  it.each([1, 2, 5, 8])('binds only the %i authored layers and preserves the painted mask', count => {
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_url, done) => {
      const tex = new THREE.Texture();
      done?.(tex);
      return tex;
    });
    vi.spyOn(textures, 'getTerrainPaintAtlasTexture').mockReturnValue(new THREE.Texture() as THREE.CanvasTexture);
    const terrain = field();
    upgradeTerrainMaterial(terrain, {
      splatUrls: count > 4 ? ['mask0.png', 'mask1.png'] : ['mask0.png'],
      layers: Array.from({ length: count }, (_, i) => ({
        url: i ? `stone${i}.png` : 'Tex_Ground_15_grass.png', repeatX: 5, repeatY: 8,
      })),
    });
    applyTerrainEditsToMesh(terrain);
    const { fragmentShader, uniforms } = compile(terrain.material);
    expect(uniforms.uGroundDetail.value).toBe(getGroundDetail());
    expect(uniforms.uSplat0.value.colorSpace).toBe(THREE.NoColorSpace);
    expect(uniforms.uSplat0.value.generateMipmaps).toBe(true);
    expect(Boolean(uniforms.uSplat1)).toBe(count > 4);
    expect(uniforms.uRepeats.value).toHaveLength(count);
    expect(uniforms[`uLayer${count}`]).toBeUndefined();
    expect(fragmentShader.includes('textureLod(uSplat0')).toBe(count > 1);
    expect(fragmentShader.includes('textureLod(uSplat1')).toBe(count > 4);
    expect(fragmentShader).toContain('mix(jyxGrassCover, jyxW0.r / jyxWSum, jyxAlpha)');
    if (count === 2) expect(fragmentShader).toContain('float wSum = w0.r + w0.g;');
    disposeEditableTerrainOverlay(terrain);
    disposeObjectSubtree(terrain);
  });

  it('hides the empty desert leaf cards without hiding the trunk or unrelated default materials', () => {
    const tree = new THREE.Group(), root = new THREE.Group();
    tree.name = 'Tree_06';
    const bark = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ name: 'Tree_06_Bark' }));
    const cards = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ name: 'DefaultJyx2Mat' }));
    const other = cards.clone();
    tree.add(bark, cards);
    root.add(tree, other);
    applyNativeWuxiaMaterials(root);
    expect(bark.visible && bark.castShadow).toBe(true);
    expect(cards.visible || cards.castShadow).toBe(false);
    expect(other.visible).toBe(true);
    disposeObjectSubtree(root);
  });

  it('keeps meadow shoots outside gate paths, out of picking and optional by tier', () => {
    const terrain = field();
    terrain.scale.x = -1;
    const control = new THREE.Texture();
    terrain.material.userData.meadow = { control, gate: new THREE.Vector4(0, 0, 1, 0) };
    const plants = new THREE.Group(), root = new THREE.Group();
    plants.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ name: 'Flowers_01' })));
    addLandscapeDetails(plants, root, new Set(), terrain, createMaterialAnimationContext());
    const grass = root.getObjectByName('Landscape_shoot') as THREE.InstancedMesh;
    expect(grass.count).toBeGreaterThan(0);
    expect(isWalkableSurfaceMesh(grass, root)).toBe(false);
    const { uniforms } = compile(grass.material as THREE.Material);
    expect(uniforms.uMeadow.value).toBe(control);
    const corner = new THREE.Vector2(4, -4).applyMatrix3(uniforms.uMeadowUv.value);
    expect(corner.toArray()).toEqual([0, 1]);
    for (let i = 0; i < grass.count; ++i) {
      const matrix = new THREE.Matrix4();
      grass.getMatrixAt(i, matrix);
      expect(Math.abs(matrix.elements[14])).toBeGreaterThanOrEqual(1.95);
    }
    const full = grass.count;
    applySceneQuality(root, 'low');
    expect(grass.count).toBe(0);
    applySceneQuality(root, 'extreme');
    expect(grass.count).toBe(full);
    disposeObjectSubtree(plants);
    disposeObjectSubtree(root);
    disposeObjectSubtree(terrain);
  });
});

describe('rock foot blending', () => {
  it('feathers only thin aprons and keeps their original walkable geometry', () => {
    const root = new THREE.Group(), terrain = field();
    const rock = (name: string) => {
      const mat = new THREE.MeshStandardMaterial({ name });
      mat.userData = { jyx2Shader: 'mktoon', outlineWidth: .02 };
      return new THREE.Mesh(new THREE.BoxGeometry(), mat);
    };
    const skirt = rock('UnderRock_2'), wall = rock('HugeRock_2');
    const original = skirt.geometry;
    root.add(skirt, wall);
    applyNativeWuxiaMaterials(root, { terrainMesh: terrain });
    const { uniforms } = compile(skirt.material);
    expect(uniforms.uFootHeights.value).toBe(rockFloor(terrain, 'UnderRock_1')?.heights);
    expect(skirt.geometry).toBe(original);
    expect(skirt.castShadow).toBe(false);
    expect(skirt.material.transparent).toBe(true);
    expect(skirt.material.depthWrite).toBe(true);
    expect(skirt.userData._jyx2OutlineMesh).toBeUndefined();
    expect(isWalkableSurfaceMesh(skirt, root)).toBe(true);
    expect(wall.material.transparent).toBe(false);
    expect(wall.castShadow).toBe(true);
    expect(wall.userData._jyx2OutlineMesh).toBeDefined();
    expect(compile(wall.material).uniforms.uFootHeights).toBeUndefined();
    expect(rockFloor(new THREE.Mesh(new THREE.BoxGeometry()), 'UnderRock_1')).toBeUndefined();
    disposeObjectSubtree(root);
    disposeObjectSubtree(terrain);
  });

  it('follows a mirrored and translated battle grid, sculpt and undo, with one shared height map', () => {
    vi.spyOn(textures, 'getTerrainPaintAtlasTexture').mockReturnValue(new THREE.Texture() as THREE.CanvasTexture);
    const root = new THREE.Group(), terrain = field();
    root.add(terrain);
    terrain.scale.set(-1, 2, 1);
    const floor = rockFloor(terrain, 'UnderRock_1')!;
    const released = vi.spyOn(floor.heights, 'dispose');
    root.position.set(8, 150, -3);
    updateRockFloor(terrain);
    expect(floor.rect.toArray()).toEqual([12, -7, -.1, .1]);
    expect(floor.base.toArray()).toEqual([150, .1]);
    const edits = createDefaultTerrainEdits({ minX: 4, maxX: 12, minZ: -7, maxZ: 1 }, 64);
    edits.heightDeltas['32,32'] = .375;
    const center = () => THREE.DataUtils.fromHalfFloat((floor.heights.image.data as Uint16Array)[12]);
    applyTerrainEditsToMesh(terrain, edits);
    expect(center()).toBeCloseTo(.375);
    applyTerrainEditsToMesh(terrain, null);
    expect(center()).toBe(0);
    const version = floor.heights.version;
    applyTerrainEditsToMesh(terrain, null);
    expect(floor.heights.version).toBe(version);
    expect(rockFloor(terrain, 'UnderRock_2')).toBe(floor);
    disposeEditableTerrainOverlay(terrain);
    disposeObjectSubtree(root);
    expect(released).toHaveBeenCalledTimes(1);
  });
});
