import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { packWorldTerrain } from '../src/engine/pipeline/WorldHeightField';
import type { BuiltinModKey } from '../src/core/store/builtinModsMeta';

// Only these two archived TerrainData files use the layout and vertical
// scales below. Keep user-supplied GLBs and MODs independent of the archive.
const maps = {
  jyx2: { file: '3DScene/Model/BigMapNew/Terrain/daditu.asset', cells: 4096, width: 480, base: 2.2, scale: 20 },
  sample: { file: 'Mods/SAMPLE/Terrain/1000_daditu.asset', cells: 1024, width: 256, base: 0, scale: 1000 },
};

/** Prepare optional companion assets before Vite serves or copies public/. */
export function prepareWorldTerrains(publicDir: string, keys: readonly BuiltinModKey[]) {
  const urls: Record<string, string> = {};
  for (const key of keys) {
    if (key !== 'sample' && key !== 'jyx2') continue;
    const { file, cells, width, base, scale } = maps[key];
    const source = path.resolve(publicDir, '../../jyx2/Assets', file);
    const url = `/assets/jyx2-3d/scenes/${key}/1000_daditu`;
    const target = path.join(publicDir, url + '.terrain-v1.bin');
    const meta = path.join(publicDir, url + '.meta.json');
    if (!fs.existsSync(meta) || !fs.existsSync(path.join(publicDir, url + '.glb'))) continue;
    const existing = fs.statSync(target, { throwIfNoEntry: false });
    const archive = fs.statSync(source, { throwIfNoEntry: false });
    if (archive && (!existing || existing.mtimeMs < Math.max(archive.mtimeMs, fs.statSync(meta).mtimeMs))) {
      const asset = fs.readFileSync(source);
      const count = (cells + 1) ** 2;
      const length = Buffer.alloc(4);
      length.writeUInt32LE(count);
      // Unity stores m_Heights as a length-prefixed array of signed 16-bit
      // normalized values. Reject missing/LFS pointers or unfamiliar layouts.
      const offset = asset.indexOf(length);
      if (offset < 0 || offset % 4 || offset + 4 + count * 2 > asset.length) continue;
      const samples = new Uint16Array(asset.buffer, asset.byteOffset + offset + 4, count);
      const heights = new Uint16Array(count);
      let i = 0;
      for (; i < count; i++) {
        const mm = Math.round(1000 * (base + scale * samples[i] / 32767));
        if (samples[i] > 32767 || mm >= 65535) break;
        heights[i] = mm;
      }
      if (i !== count) continue;
      const { portals } = JSON.parse(fs.readFileSync(meta, 'utf8'));
      fs.writeFileSync(target, gzipSync(packWorldTerrain(heights, cells, width, portals)));
    } else if (!existing) continue;
    urls[url + '.glb'] = url + '.terrain-v1.bin';
  }
  return urls;
}
