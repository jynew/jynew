import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { SceneDef } from '../../core/schema/modSchema';
import type { GraphicsQuality, Jyx2TerrainSplatMeta } from '../core/types';
import type { TerrainTileImages } from './NativeTerrainSystem';

export function isYilinInn(scene: SceneDef) {
  return (
    scene.sceneGltfUrl === '/assets/jyx2-3d/scenes/sample/05_yilinlou.glb' &&
    !scene.isBattleScene &&
    !scene.isWorldMap &&
    !Object.keys(scene.sceneNodeOverrides ?? {}).length &&
    !scene.terrainEdits
  );
}

/** Optional, offline-built texture variant. No extra request on constrained profiles. */
export function yilinDetailUrl(scene: SceneDef, quality: GraphicsQuality, editor = false): string | undefined {
  if (editor || !isYilinInn(scene) || (quality !== 'high' && quality !== 'extreme')) return;
  const connection = typeof navigator === 'undefined' ? undefined :
    (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || connection?.effectiveType?.endsWith('2g')) return;
  return scene.sceneGltfUrl?.replace(/\.glb$/, '.hd.glb');
}

/** The GLB packs only the tile images. Blend masks and UV repeats remain authored metadata. */
export async function readYilinTiles(gltf: GLTF, terrain: Jyx2TerrainSplatMeta): Promise<TerrainTileImages[] | undefined> {
  const indices = gltf.parser.json.asset.extras?.terrainTiles as Record<string, number[]> | undefined;
  if (!indices) return;
  const urls = terrain.layers.flatMap(layer => layer?.url ? [layer.url] : []);
  if (urls.length !== terrain.layers.length || urls.some(url => !indices[url]?.length)) return;
  return Promise.all(urls.map(async url => {
    const [color, normal] = await Promise.all(indices[url].map(index =>
      gltf.parser.getDependency('texture', index) as Promise<THREE.Texture | null>
    ));
    if (!color) throw new Error('Missing Yilin terrain tile');
    color.colorSpace = THREE.SRGBColorSpace;
    for (const map of [color, normal]) {
      if (map) map.wrapS = map.wrapT = THREE.RepeatWrapping;
    }
    return { color, normal: normal ?? undefined };
  }));
}
