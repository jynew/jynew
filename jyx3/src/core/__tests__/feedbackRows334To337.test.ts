import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectSceneSidecarCandidates } from '../../platform/modPortableExport';

function readGlbJson(filePath: string): Record<string, any> {
  const buf = fs.readFileSync(filePath);
  expect(buf.readUInt32LE(0)).toBe(0x46546c67);
  const jsonLen = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

function findGlbNode(nodes: any[], segments: string[]): any | undefined {
  const referenced = new Set<number>();
  for (const n of nodes) {
    for (const c of n.children ?? []) referenced.add(c);
  }
  let candidates: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (!referenced.has(i)) candidates.push(i);
  }
  let found: any;
  for (const seg of segments) {
    const idx = candidates.find((i) => nodes[i]?.name === seg);
    if (idx === undefined) return undefined;
    found = nodes[idx];
    candidates = found.children ?? [];
  }
  return found;
}

const JYNEWPLUS_DIR = path.resolve(process.cwd(), 'local-mods/jynewplus');
const hasJynewplus = fs.existsSync(path.join(JYNEWPLUS_DIR, 'assets/scenes/75_taohuadao2.glb'));

describe('Rows 334-336: jynewplus scenes 68, 70, and 75 patches', () => {
  it.skipIf(!hasJynewplus)('68_kunlunpai.glb contains Level/NavigateObjs/{0,1}', () => {
    const gltf = readGlbJson(path.join(JYNEWPLUS_DIR, 'assets/scenes/68_kunlunpai.glb'));
    expect(findGlbNode(gltf.nodes, ['Level', 'NavigateObjs', '0'])).toBeDefined();
    expect(findGlbNode(gltf.nodes, ['Level', 'NavigateObjs', '1'])).toBeDefined();
  });

  it.skipIf(!hasJynewplus)('70_xiaoxiamiju.glb contains NavigateObjs/{0..3} and SM_Sculpture_05', () => {
    const gltf = readGlbJson(path.join(JYNEWPLUS_DIR, 'assets/scenes/70_xiaoxiamiju.glb'));
    for (const name of ['0', '1', '2', '3']) {
      expect(findGlbNode(gltf.nodes, ['Level', 'NavigateObjs', name])).toBeDefined();
    }
    const sculpture = findGlbNode(gltf.nodes, ['Level', 'NoCombine', 'SM_Sculpture_05']);
    expect(sculpture).toBeDefined();
    expect(sculpture.mesh).toBeTypeOf('number');
    expect(sculpture.translation[0]).toBeCloseTo(-8.4, 2);
    expect(sculpture.translation[2]).toBeCloseTo(12.92, 2);

    const scene70 = fs.readFileSync(path.join(JYNEWPLUS_DIR, 'scenes/70.scene.json'), 'utf8');
    const meta70 = fs.readFileSync(path.join(JYNEWPLUS_DIR, 'assets/scenes/70_xiaoxiamiju.meta.json'), 'utf8');
    expect(scene70).toContain('Level/NoCombine/SM_Sculpture_05');
    expect(scene70).not.toContain('Missing Prefab');
    expect(meta70).toContain('Level/NoCombine/SM_Sculpture_05');
    expect(meta70).not.toContain('SM_Sculpture_05 (Missing Prefab');
  });

  it.skipIf(!hasJynewplus)('75_taohuadao2.glb Terrain root has corrected translation and aligned meta bounds', () => {
    const gltf = readGlbJson(path.join(JYNEWPLUS_DIR, 'assets/scenes/75_taohuadao2.glb'));
    const terrain = findGlbNode(gltf.nodes, ['Terrain']);
    expect(terrain).toBeDefined();
    expect(terrain.translation).toEqual([19.4, 0, -61.6]);

    const meta = JSON.parse(
      fs.readFileSync(path.join(JYNEWPLUS_DIR, 'assets/scenes/75_taohuadao2.meta.json'), 'utf8')
    );
    expect(meta.bounds).toEqual({
      min: { x: -68.8, y: 0.0, z: -61.1 },
      max: { x: 81.9, y: 15.9233, z: 89.4 },
    });
  });
});

describe('Row 337: mobile import streaming, scene sidecars, and cardDraft layout', () => {
  it('collects optional .meta.json / .terrain-v1.bin sidecars for .glb and referenced textures for .meta.json', () => {
    const glbDeps = collectSceneSidecarCandidates('assets/scenes/Jyx2Battle_0.glb');
    expect(glbDeps.optional).toContain('assets/scenes/Jyx2Battle_0.meta.json');
    expect(glbDeps.optional).toContain('assets/scenes/Jyx2Battle_0.terrain-v1.bin');

    const metaBytes = new TextEncoder().encode(
      JSON.stringify({
        terrainSplat: {
          splatUrls: ['assets/scenes/Jyx2Battle_0.splat0.png'],
          layers: [{ url: 'assets/terrain-tiles/grass.png' }],
        },
        skybox: { baseUrl: 'assets/sky/day', ext: '.webp' },
      })
    );
    const metaDeps = collectSceneSidecarCandidates('assets/scenes/Jyx2Battle_0.meta.json', metaBytes);
    expect(metaDeps.optional).toContain('assets/scenes/Jyx2Battle_0.splat0.png');
    expect(metaDeps.optional).toContain('assets/terrain-tiles/grass.png');
    expect(metaDeps.optional).toContain('assets/sky/day_px.webp');
    expect(metaDeps.optional).toContain('assets/sky/day/nz.webp');
  });

  it('storage.ts no longer calls idbGetAll(STORE_MOD_ASSETS) and waits for tx.oncomplete in idbPut', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/platform/storage.ts'), 'utf8');
    expect(src).not.toContain('idbGetAll<StoredModAssetBlob>(STORE_MOD_ASSETS)');
    expect(src).toContain('tx.oncomplete = () => finish(true)');
    expect(src).toContain('export async function moveModAssetBlobs');
    expect(src).toContain('export async function iterateModAssetBlobs');
  });

  it('customPanel.css uses container queries (cqw/cqh) and keeps 3-col draft horizontal at >= 520px', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/game/customPanel.css'), 'utf8');
    expect(css).not.toMatch(/\.ink-cp--xl\s*\{[^}]*vw/);
    expect(css).not.toMatch(/\.ink-cp--full\s*\{[^}]*(?:vw|vh)/);
    expect(css).not.toContain('@media (max-width: 720px)');
    expect(css).toContain('@container game (max-width: 519px)');
    expect(css).toContain('@container game (max-height: 460px)');
  });
});
