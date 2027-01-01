/**
 * Run from jyx3: node scripts/export-yilin-hd.mjs
 * Re-encode the original material sources directly, bypassing the intermediate
 * Unity atlas/JPEG and WebP passes. Keep the shared GLB and textures untouched.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const common = '../jyx2/Assets/3DScene/Model/Common';
const base = 'public/assets/jyx2-3d/scenes/sample/05_yilinlou';
const ground = 'Ground/Ground/Textures/Plane_DefaultMaterial';
const indoor = 'BuildingParts/Shinei/Textures/Tex';
const tree = 'Plant/Tree/Textures/Tex_Tree';
// Only matched _MainTex and _BumpMap slots of the authored Unity materials.
// The packed image IDs guard against silently replacing a re-authored material.
const sources = [
  ['11_ground 1', '300617f29cec', ground + '_BaseColor', ground + '_Normal', .55],
  ['Zhuzi_01_2', '8553b80444a8', ground + '_BaseColor 5', ground + '_Normal 5', .75],
  ['KZ_Wall_3_R', '5a9b2140147e', 'Buildings/Wall/Textures/Plane_DefaultMaterial_BaseColor'],
  ['Muban_05', '3706cf1866e2', indoor + '_Muban_03-Edit', indoor + '_Muban_03_Nx', .35],
  ['Door_01_1', '14eacc90e976', indoor + '_Door_01-Edit'],
  ['Desk_03', '57019d0050f6', indoor + '_Desk_03-Edit'],
  ['Chuang_01', '6f4893b03337', indoor + '_Chuang_01-Edit'],
  ['shipai_1', 'ee9b79eb15f0', 'mode_01/Tex/Shipai_1', 'mode_01/Tex/Shipai_1n', .4],
  ['Table_11', 'ee07add084f2', 'mode_01/Tex/Table_11'],
  ['Wood_1', '16288213b429', 'mode_01/Tex/Wood_1'],
  ['Sark_1', 'b8d7bf86a545', 'mode_01/Tex/Sark_1-Edit'],
  ['Sark_4', 'd790edf8c5d3', 'mode_01/Tex/Sark_4-Edit'],
  ['Sark_7', '6c1d247ffdd6', 'Model_02/Tex/Sark_7-Edit'],
  ['Tree_14_1', 'e8621d611776', tree + '_14_1x-Edit'],
  ['Tree_20_1', '07bbfe060fd0', tree + '_20_1-Edit'],
  ['Tree_20_2', '64261046ab1d', tree + '_20_2'],
  ['Tree_20_3', 'b92116eed07d', tree + '_20_3'],
  ['Grass_01', 'e98ed5a6f0fd', 'Plant/Grass/Textures/Tex_Grass_01'],
  ['BackgroundTree_01_1', '9da37e907fc1', 'Background/Textures/Tex_BackgroundTree_01'],
];

const file = fs.readFileSync(base + '.glb');
assert.equal(file.toString('ascii', 0, 4), 'glTF');
assert.equal(file.readUInt32LE(4), 2);
const offset = 20 + file.readUInt32LE(12);
const doc = JSON.parse(file.toString('utf8', 20, offset));
assert.equal(file.readUInt32LE(offset + 4), 0x004e4942);
assert.equal(offset + 8 + file.readUInt32LE(offset), file.length);
assert(doc.extensionsUsed.includes('EXT_texture_webp'));
const chunks = [file.subarray(offset + 8)];
let length = chunks[0].length;

async function embed(source, alpha, normal = false) {
  const image = sharp(path.join(common, source + '.png'));
  const { width, height } = await image.metadata();
  if (!alpha) image.removeAlpha();
  // Preserve RGB on normal maps and fine lattice cutouts. No resampling.
  const lossless = normal || width * height <= 512 * 512;
  const bytes = await image.webp({ lossless, quality: 96, alphaQuality: 100, smartSubsample: true }).toBuffer();
  const view = { buffer: 0, byteOffset: length, byteLength: bytes.length };
  const pad = Buffer.alloc((4 - bytes.length % 4) % 4);
  chunks.push(bytes, pad);
  length += bytes.length + pad.length;
  console.log(source, width + 'x' + height, bytes.length);
  return { mimeType: 'image/webp', bufferView: doc.bufferViews.push(view) - 1 };
}

for (const [name, id, color, normal, scale] of sources) {
  const material = doc.materials.find(m => m.name === name);
  const texture = doc.textures[material.pbrMetallicRoughness.baseColorTexture.index];
  assert.equal(texture.source, texture.extensions.EXT_texture_webp.source);
  const { uri } = doc.images[texture.source];
  assert.equal(path.basename(uri), id + '.webp', name);
  const original = await sharp(path.resolve(path.dirname(base), uri)).metadata();
  doc.images[texture.source] = await embed(color, original.hasAlpha);
  if (normal) {
    const source = doc.images.push(await embed(normal, false, true)) - 1;
    const index = doc.textures.push({
      sampler: texture.sampler, source, extensions: { EXT_texture_webp: { source } },
    }) - 1;
    material.normalTexture = { index, scale };
  }
}

// Tile names and GUID prefixes are the identifiers in the original splat metadata.
// Keep the masks and tiling in the base .meta.json. Only the tile images vary.
const tiles = {};
const tileRoot = 'Ground/Ground/Textures/';
const layers = JSON.parse(fs.readFileSync(base + '.meta.json', 'utf8')).terrainSplat.layers;
for (const { url } of layers) {
  const tile = path.basename(url, '.jpg');
  const color = tile.slice(0, -9);
  const normal = {
    'Tex_Ground_15_88fc2ccb': 'Tex_Ground_15_N',
    'Tex_Ground_29-Edit_0251d5db': null,
    'Tex_Ground_02-Edit_8f14a48b': 'Tex_Ground_02_N',
  }[tile];
  assert.notEqual(normal, undefined, tile);
  const indices = [];
  for (const image of [color, normal]) {
    if (!image) continue;
    const source = doc.images.push(await embed(tileRoot + image, false, image === normal)) - 1;
    indices.push(doc.textures.push({ source, extensions: { EXT_texture_webp: { source } } }) - 1);
  }
  tiles[url] = indices;
}
doc.asset.extras = { ...doc.asset.extras, terrainTiles: tiles };

// Append images to the existing BIN. Every mesh index, UV, node, animation,
// external mesh URI and byte of the old binary chunk remains in place.
doc.buffers[0].byteLength = length;
const json = Buffer.from(JSON.stringify(doc));
const padding = Buffer.alloc((4 - json.length % 4) % 4, 0x20);
const header = Buffer.from(file.subarray(0, 20));
const bin = Buffer.from(file.subarray(offset, offset + 8));
header.writeUInt32LE(28 + json.length + padding.length + length, 8);
header.writeUInt32LE(json.length + padding.length, 12);
bin.writeUInt32LE(length, 0);
const result = Buffer.concat([header, json, padding, bin, ...chunks]);
fs.writeFileSync(base + '.hd.glb', result);
console.log('Yilin Inn HD', result.length, 'bytes');

