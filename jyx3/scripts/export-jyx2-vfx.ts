import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  Jyx2VfxBurst,
  Jyx2VfxCatalog,
  Jyx2VfxColorGradient,
  Jyx2VfxFlipbookData,
  Jyx2VfxMaterialData,
  Jyx2VfxMeshObjectData,
  Jyx2VfxParticleEmitterData,
  Jyx2VfxPrefabDef,
  Jyx2VfxShaderKind,
} from '../src/core/vfx/jyx2VfxTypes';

const JYX3_ROOT = process.cwd();
const JYX2_ASSETS = path.resolve(JYX3_ROOT, '..', 'jyx2', 'Assets');
const OUT_VFX_DIR = path.join(JYX3_ROOT, 'public', 'assets', 'jyx2-3d', 'vfx');
const OUT_TEX_DIR = path.join(OUT_VFX_DIR, 'textures');
const OUT_MESH_DIR = path.join(OUT_VFX_DIR, 'meshes');
const OUT_CATALOG_PATH = path.join(OUT_VFX_DIR, 'vfx-catalog.json');

interface UnityDoc {
  classId: string;
  fileId: string;
  typeName: string;
  body: string;
}

function buildGuidMap(rootDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.name.endsWith('.meta')) {
        const assetPath = full.slice(0, -5);
        if (!fs.existsSync(assetPath)) continue;
        const txt = fs.readFileSync(full, 'utf-8');
        const m = /^guid:\s*([0-9a-f]{32})/im.exec(txt);
        if (m) map.set(m[1].toLowerCase(), assetPath);
      }
    }
  };
  walk(rootDir);
  return map;
}

function splitUnityYamlDocs(text: string): UnityDoc[] {
  const docs: UnityDoc[] = [];
  const parts = text.split(/^--- !u!/m);
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i];
    const headerMatch = /^(\d+)\s+&(-?\d+)[^\r\n]*\r?\n([A-Za-z0-9_]+):/m.exec(chunk);
    if (!headerMatch) continue;
    docs.push({
      classId: headerMatch[1],
      fileId: headerMatch[2],
      typeName: headerMatch[3],
      body: chunk.slice(headerMatch[0].length),
    });
  }
  return docs;
}

function getIndentBlock(text: string, key: string, indentSpaces: number): string | null {
  const prefix = ' '.repeat(indentSpaces) + key + ':';
  const lines = text.split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(prefix)) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  const out: string[] = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const lead = line.match(/^ */)?.[0].length ?? 0;
    const isSameLevelSeqItem = lead === indentSpaces && line.slice(lead).startsWith('- ');
    if (lead < indentSpaces || (lead === indentSpaces && !isSameLevelSeqItem)) break;
    out.push(line);
  }
  return out.join('\n');
}

function numField(block: string | null | undefined, key: string, fallback = 0): number {
  if (!block) return fallback;
  const m = new RegExp(`^\\s*${key}:\\s*([-+]?\\d*\\.?\\d+(?:e[-+]?\\d+)?)`, 'im').exec(block);
  return m ? Number(m[1]) : fallback;
}

function vec3Field(
  block: string | null | undefined,
  key: string,
  fallback: [number, number, number] = [0, 0, 0]
): [number, number, number] {
  if (!block) return fallback;
  const m = new RegExp(
    `^\\s*${key}:\\s*\\{x:\\s*([-+\\de.]+),\\s*y:\\s*([-+\\de.]+),\\s*z:\\s*([-+\\de.]+)\\}`,
    'im'
  ).exec(block);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : fallback;
}

function quatField(
  block: string | null | undefined,
  key: string
): [number, number, number, number] {
  if (!block) return [0, 0, 0, 1];
  const m = new RegExp(
    `^\\s*${key}:\\s*\\{x:\\s*([-+\\de.]+),\\s*y:\\s*([-+\\de.]+),\\s*z:\\s*([-+\\de.]+),\\s*w:\\s*([-+\\de.]+)\\}`,
    'im'
  ).exec(block);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : [0, 0, 0, 1];
}

function rgbaFromBrace(raw: string | undefined): [number, number, number, number] | null {
  if (!raw) return null;
  const m = /r:\s*([-+\de.]+),\s*g:\s*([-+\de.]+),\s*b:\s*([-+\de.]+),\s*a:\s*([-+\de.]+)/i.exec(
    raw
  );
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

function parseColor32Rgba(block: string, key: string): [number, number, number, number] | null {
  const m = new RegExp(`^\\s*${key}:\\s*\\r?\\n\\s*serializedVersion:\\s*\\d+\\r?\\n\\s*rgba:\\s*(\\d+)`, 'im').exec(
    block
  );
  if (!m) return null;
  const v = Number(m[1]) >>> 0;
  return [
    Number(((v & 0xff) / 255).toFixed(3)),
    Number((((v >>> 8) & 0xff) / 255).toFixed(3)),
    Number((((v >>> 16) & 0xff) / 255).toFixed(3)),
    Number((((v >>> 24) & 0xff) / 255).toFixed(3)),
  ];
}

function parseMinMaxCurveRange(block: string | null, defaultVal = 0): [number, number] {
  if (!block) return [defaultVal, defaultVal];
  const state = numField(block, 'minMaxState', 0);
  const scalar = numField(block, 'scalar', defaultVal);
  const minScalar = numField(block, 'minScalar', scalar);
  if (state === 3 || state === 2) {
    // Random between two constants (3) or two curves (2)
    return [Math.min(minScalar, scalar), Math.max(minScalar, scalar)];
  }
  return [scalar, scalar];
}

function parseCurveKeyframes(block: string | null): Array<[number, number]> | undefined {
  if (!block) return undefined;
  const scalar = numField(block, 'scalar', 1);
  const maxCurve = getIndentBlock(block, 'maxCurve', 6) ?? getIndentBlock(block, 'maxCurve', 8) ?? block;
  const keys: Array<[number, number]> = [];
  const rx = /time:\s*([-+\de.]+)\r?\n\s*value:\s*([-+\de.]+)/g;
  for (const m of maxCurve.matchAll(rx)) {
    keys.push([Number(Number(m[1]).toFixed(3)), Number((Number(m[2]) * scalar).toFixed(4))]);
  }
  return keys.length >= 2 ? keys : undefined;
}

function parseUnityGradient(block: string | null): Jyx2VfxColorGradient | undefined {
  if (!block) return undefined;
  const numColorKeys = Math.max(2, Math.min(8, numField(block, 'm_NumColorKeys', 2)));
  const numAlphaKeys = Math.max(2, Math.min(8, numField(block, 'm_NumAlphaKeys', 2)));
  const keys: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const km = new RegExp(`key${i}:\\s*\\{([^}]+)\\}`).exec(block);
    const rgba = rgbaFromBrace(km?.[1]);
    keys.push(rgba ?? [1, 1, 1, 1]);
  }
  const colorKeys: Array<[number, number, number, number]> = [];
  for (let i = 0; i < numColorKeys; i++) {
    const ct = numField(block, `ctime${i}`, i === 0 ? 0 : 65535) / 65535;
    colorKeys.push([
      Number(ct.toFixed(3)),
      Number(keys[i][0].toFixed(3)),
      Number(keys[i][1].toFixed(3)),
      Number(keys[i][2].toFixed(3)),
    ]);
  }
  const alphaKeys: Array<[number, number]> = [];
  for (let i = 0; i < numAlphaKeys; i++) {
    const at = numField(block, `atime${i}`, i === 0 ? 0 : 65535) / 65535;
    alphaKeys.push([Number(at.toFixed(3)), Number(keys[i][3].toFixed(3))]);
  }
  return { colorKeys, alphaKeys };
}

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'vfx';
}

function detectVfxGroup(absPath: string): string {
  const norm = absPath.replace(/\\/g, '/');
  if (norm.includes('Cartoon FX')) return 'Cartoon FX';
  if (norm.includes('Hovl Studio')) return 'Hovl Studio';
  if (norm.includes('EffectsPackage')) return 'EffectsPackage';
  if (norm.includes('DragonVFX')) return 'DragonVFX';
  if (norm.includes('Toon_Explosion')) return 'Toon Explosion';
  if (norm.includes('Jyx2Effect')) return 'Jyx2Effect';
  return 'Other';
}

const copiedTexByGuid = new Map<string, string>();
const copiedMeshByGuid = new Map<string, string>();

// Minimal pure-Node TGA (uncompressed/RLE 24/32/8-bit) -> RGBA PNG encoder
const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function convertTgaToPngBuffer(tga: Buffer): Buffer | null {
  if (tga.length < 18) return null;
  const idLen = tga[0];
  const colorMapType = tga[1];
  const imageType = tga[2];
  const colorMapOrigin = tga.readUInt16LE(3);
  const colorMapLen = tga.readUInt16LE(5);
  const colorMapBits = tga[7];
  const width = tga.readUInt16LE(12);
  const height = tga.readUInt16LE(14);
  const bpp = tga[16];
  const desc = tga[17];
  if (width <= 0 || height <= 0 || width > 4096 || height > 4096) return null;
  const bytesPerPixel = bpp >> 3;
  if (![1, 3, 4].includes(bytesPerPixel)) return null;
  const isColorMapped = imageType === 1 || imageType === 9;
  const isRle = imageType === 9 || imageType === 10 || imageType === 11;
  const isRaw = imageType === 1 || imageType === 2 || imageType === 3;
  if (!isRle && !isRaw) return null;

  let offset = 18 + idLen;
  const cmapBytesPerEntry = (colorMapBits + 7) >> 3;
  let palette: Uint8Array | null = null;
  if (colorMapType && colorMapLen > 0) {
    palette = new Uint8Array(colorMapLen * 4);
    for (let i = 0; i < colorMapLen && offset + cmapBytesPerEntry <= tga.length; i++) {
      if (cmapBytesPerEntry === 4) {
        palette[i * 4] = tga[offset + 2];
        palette[i * 4 + 1] = tga[offset + 1];
        palette[i * 4 + 2] = tga[offset];
        palette[i * 4 + 3] = tga[offset + 3];
      } else if (cmapBytesPerEntry === 3) {
        palette[i * 4] = tga[offset + 2];
        palette[i * 4 + 1] = tga[offset + 1];
        palette[i * 4 + 2] = tga[offset];
        palette[i * 4 + 3] = 255;
      } else {
        const g = tga[offset];
        palette[i * 4] = g;
        palette[i * 4 + 1] = g;
        palette[i * 4 + 2] = g;
        palette[i * 4 + 3] = 255;
      }
      offset += cmapBytesPerEntry;
    }
  }
  const totalPixels = width * height;
  const pixels = new Uint8Array(totalPixels * 4);

  const readPixelAt = (dstIdx: number) => {
    if (isColorMapped && palette && bytesPerPixel === 1) {
      const idx = (tga[offset++] ?? 0) - colorMapOrigin;
      const p = Math.max(0, Math.min(colorMapLen - 1, idx)) * 4;
      pixels[dstIdx] = palette[p];
      pixels[dstIdx + 1] = palette[p + 1];
      pixels[dstIdx + 2] = palette[p + 2];
      pixels[dstIdx + 3] = palette[p + 3];
    } else if (bytesPerPixel === 1) {
      const g = tga[offset++] ?? 0;
      pixels[dstIdx] = g;
      pixels[dstIdx + 1] = g;
      pixels[dstIdx + 2] = g;
      pixels[dstIdx + 3] = 255;
    } else if (bytesPerPixel === 3) {
      const b = tga[offset++] ?? 0;
      const g = tga[offset++] ?? 0;
      const r = tga[offset++] ?? 0;
      pixels[dstIdx] = r;
      pixels[dstIdx + 1] = g;
      pixels[dstIdx + 2] = b;
      pixels[dstIdx + 3] = 255;
    } else {
      const b = tga[offset++] ?? 0;
      const g = tga[offset++] ?? 0;
      const r = tga[offset++] ?? 0;
      const a = tga[offset++] ?? 255;
      pixels[dstIdx] = r;
      pixels[dstIdx + 1] = g;
      pixels[dstIdx + 2] = b;
      pixels[dstIdx + 3] = a;
    }
  };

  if (isRaw) {
    for (let i = 0; i < totalPixels && offset < tga.length; i++) {
      readPixelAt(i * 4);
    }
  } else {
    let i = 0;
    while (i < totalPixels && offset < tga.length) {
      const hdr = tga[offset++];
      const count = (hdr & 0x7f) + 1;
      if (hdr & 0x80) {
        const tmp = i * 4;
        readPixelAt(tmp);
        const r = pixels[tmp];
        const g = pixels[tmp + 1];
        const b = pixels[tmp + 2];
        const a = pixels[tmp + 3];
        for (let k = 1; k < count && i + k < totalPixels; k++) {
          const p = (i + k) * 4;
          pixels[p] = r;
          pixels[p + 1] = g;
          pixels[p + 2] = b;
          pixels[p + 3] = a;
        }
        i += count;
      } else {
        for (let k = 0; k < count && i < totalPixels && offset < tga.length; k++) {
          readPixelAt(i * 4);
          i++;
        }
      }
    }
  }

  // Origin bit 5: 0 = bottom-left (flip vertically for PNG top-down), 1 = top-left
  const topOrigin = (desc & 0x20) !== 0;
  if (!topOrigin) {
    const stride = width * 4;
    const flipped = new Uint8Array(pixels.length);
    for (let y = 0; y < height; y++) {
      const srcRow = (height - 1 - y) * stride;
      flipped.set(pixels.subarray(srcRow, srcRow + stride), y * stride);
    }
    return encodeRgbaToPng(width, height, flipped);
  }
  return encodeRgbaToPng(width, height, pixels);
}

function exportTextureAsset(guid: string, guidMap: Map<string, string>): string | undefined {
  const g = guid.toLowerCase();
  if (copiedTexByGuid.has(g)) return copiedTexByGuid.get(g);
  const src = guidMap.get(g);
  if (!src || !fs.existsSync(src)) return undefined;
  const ext = path.extname(src).toLowerCase();
  if (!['.png', '.tga', '.jpg', '.jpeg', '.webp'].includes(ext)) return undefined;
  const base = sanitizeSlug(path.basename(src, ext));
  fs.mkdirSync(OUT_TEX_DIR, { recursive: true });
  if (ext === '.tga') {
    const outName = `${base}_${g.slice(0, 6)}.png`;
    const dst = path.join(OUT_TEX_DIR, outName);
    const pngBuf = convertTgaToPngBuffer(fs.readFileSync(src));
    if (pngBuf) {
      fs.writeFileSync(dst, pngBuf);
      // Remove legacy .tga if previously exported
      const oldTga = path.join(OUT_TEX_DIR, `${base}_${g.slice(0, 6)}.tga`);
      if (fs.existsSync(oldTga)) fs.unlinkSync(oldTga);
      const webUrl = `/assets/jyx2-3d/vfx/textures/${outName}`;
      copiedTexByGuid.set(g, webUrl);
      return webUrl;
    }
  }
  const outName = `${base}_${g.slice(0, 6)}${ext}`;
  const dst = path.join(OUT_TEX_DIR, outName);
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) {
    fs.copyFileSync(src, dst);
  }
  const webUrl = `/assets/jyx2-3d/vfx/textures/${outName}`;
  copiedTexByGuid.set(g, webUrl);
  return webUrl;
}

function exportMeshAsset(
  fileId: string,
  guid: string,
  guidMap: Map<string, string>
): string | undefined {
  const g = guid.toLowerCase();
  if (g === '0000000000000000e000000000000000') {
    if (fileId === '10207') return 'builtin:sphere';
    if (fileId === '10202') return 'builtin:cube';
    if (fileId === '10206') return 'builtin:cylinder';
    if (fileId === '10208') return 'builtin:capsule';
    if (fileId === '10209') return 'builtin:plane';
    if (fileId === '10210') return 'builtin:quad';
    return 'builtin:quad';
  }
  if (copiedMeshByGuid.has(g)) return copiedMeshByGuid.get(g);
  const src = guidMap.get(g);
  if (!src || !fs.existsSync(src)) return undefined;
  const ext = path.extname(src).toLowerCase();
  if (!['.fbx', '.obj', '.glb', '.gltf'].includes(ext)) return undefined;
  const base = sanitizeSlug(path.basename(src, ext));
  const outName = `${base}_${g.slice(0, 6)}${ext}`;
  const dst = path.join(OUT_MESH_DIR, outName);
  fs.mkdirSync(OUT_MESH_DIR, { recursive: true });
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(src).size) {
    fs.copyFileSync(src, dst);
  }
  const webUrl = `/assets/jyx2-3d/vfx/meshes/${outName}`;
  copiedMeshByGuid.set(g, webUrl);
  return webUrl;
}

function parseMaterialFile(matGuid: string, guidMap: Map<string, string>): Jyx2VfxMaterialData {
  const fallback: Jyx2VfxMaterialData = {
    shaderKind: 'add',
    tintColor: [1, 1, 1, 1],
    emission: 1.4,
  };
  const matPath = guidMap.get(matGuid.toLowerCase());
  if (!matPath || !fs.existsSync(matPath)) return fallback;
  const txt = fs.readFileSync(matPath, 'utf-8');

  const shMatch = /m_Shader:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(txt);
  const shFileIdMatch = /m_Shader:\s*\{fileID:\s*(\d+)/i.exec(txt);
  const shPath = shMatch ? (guidMap.get(shMatch[1].toLowerCase()) ?? '') : '';
  const shLower = `${shPath} ${matPath}`.toLowerCase();

  let shaderKind: Jyx2VfxShaderKind = 'add';
  if (shLower.includes('alpha8')) {
    shaderKind = 'add_alpha8';
  } else if (shLower.includes('swordslash')) {
    shaderKind = 'sword_slash';
  } else if (shLower.includes('dissolvenoise') || shLower.includes('dissolve')) {
    shaderKind = 'dissolve';
  } else if (shLower.includes('distortion') && !shLower.includes('blenddistort')) {
    shaderKind = 'distortion';
  } else if (
    shLower.includes('alphablend') ||
    shLower.includes('alpha blend') ||
    shLower.includes('blend_centerglow') ||
    shLower.includes('blend_twosides') ||
    shLower.includes('blenddistort') ||
    shLower.includes('lit_centerglow') ||
    shLower.includes('ice.shader') ||
    shLower.includes('smoke') ||
    shLower.includes('blood') ||
    shLower.includes('debris') ||
    shLower.includes('leaves')
  ) {
    shaderKind = 'alpha_blend';
  } else if (shFileIdMatch && shFileIdMatch[1] === '200') {
    // Built-in Unity Particles/Additive or Alpha Blended
    shaderKind = shLower.includes('blend') || shLower.includes('alpha') ? 'alpha_blend' : 'add';
  }

  const getTexProp = (propNames: string[]): {
    url?: string;
    scale?: [number, number];
    offset?: [number, number];
  } => {
    for (const prop of propNames) {
      const rx = new RegExp(
        `-\\s*${prop}:\\s*\\r?\\n\\s*m_Texture:\\s*\\{([^}]*)\\}\\r?\\n\\s*m_Scale:\\s*\\{x:\\s*([-+\\de.]+),\\s*y:\\s*([-+\\de.]+)\\}\\r?\\n\\s*m_Offset:\\s*\\{x:\\s*([-+\\de.]+),\\s*y:\\s*([-+\\de.]+)\\}`,
        'i'
      );
      const m = rx.exec(txt);
      if (m) {
        const gm = /guid:\s*([0-9a-f]{32})/i.exec(m[1]);
        if (gm) {
          const url = exportTextureAsset(gm[1], guidMap);
          if (url) {
            return {
              url,
              scale: [Number(m[2]), Number(m[3])],
              offset: [Number(m[4]), Number(m[5])],
            };
          }
        }
      }
    }
    return {};
  };

  const getFloatProp = (propNames: string[], defVal: number): number => {
    for (const p of propNames) {
      const m = new RegExp(`-\\s*${p}:\\s*([-+\\de.]+)`, 'i').exec(txt);
      if (m) return Number(m[1]);
    }
    return defVal;
  };

  const getColorProp = (propNames: string[]): [number, number, number, number] | null => {
    for (const p of propNames) {
      const m = new RegExp(`-\\s*${p}:\\s*\\{([^}]+)\\}`, 'i').exec(txt);
      const c = rgbaFromBrace(m?.[1]);
      if (c) return c;
    }
    return null;
  };

  const mainTex = getTexProp(['_MainTex', '_MainTexture']);
  const noiseTex = getTexProp(['_Noise', '_Dissolve']);
  const maskTex = getTexProp(['_Mask']);
  const emissionTex = getTexProp(['_EmissionTex', '_EmissionMap']);

  let tintColor = getColorProp(['_TintColor', '_Color']) ?? [1, 1, 1, 1];
  const rimColor = getColorProp(['_RimColor']);
  if (!mainTex.url && rimColor) {
    tintColor = [rimColor[0], rimColor[1], rimColor[2], 0.92];
  }
  // Unity Particles/Additive uses 0.5 grey as neutral 1.0 multiplier (2x in shader)
  if (
    (shaderKind === 'add' || shaderKind === 'alpha_blend') &&
    Math.abs(tintColor[0] - 0.5) < 0.02 &&
    Math.abs(tintColor[1] - 0.5) < 0.02 &&
    Math.abs(tintColor[2] - 0.5) < 0.02 &&
    Math.abs(tintColor[3] - 0.5) < 0.02
  ) {
    tintColor = [1, 1, 1, 1];
  }
  const addColor = getColorProp(['_AddColor', '_RimColor']) ?? undefined;
  const speedVec = getColorProp(['_SpeedMainTexUVNoiseZW']) ?? undefined;
  const emission = Math.max(
    0.4,
    Math.min(8, getFloatProp(['_Emission', '_Glow', '_RimIntensity'], shaderKind === 'add' ? 1.5 : 1.0))
  );
  const opacity = getFloatProp(['_Opacity'], 1);
  const useCenterGlow = getFloatProp(['_Usecenterglow'], 0) > 0.5;

  return {
    shaderKind,
    ...(mainTex.url ? { mainTexUrl: mainTex.url } : {}),
    ...(mainTex.scale && (mainTex.scale[0] !== 1 || mainTex.scale[1] !== 1)
      ? { mainScale: mainTex.scale }
      : {}),
    ...(mainTex.offset && (mainTex.offset[0] !== 0 || mainTex.offset[1] !== 0)
      ? { mainOffset: mainTex.offset }
      : {}),
    ...(noiseTex.url ? { noiseTexUrl: noiseTex.url } : {}),
    ...(noiseTex.scale && (noiseTex.scale[0] !== 1 || noiseTex.scale[1] !== 1)
      ? { noiseScale: noiseTex.scale }
      : {}),
    ...(noiseTex.offset && (noiseTex.offset[0] !== 0 || noiseTex.offset[1] !== 0)
      ? { noiseOffset: noiseTex.offset }
      : {}),
    ...(maskTex.url ? { maskTexUrl: maskTex.url } : {}),
    ...(emissionTex.url ? { emissionTexUrl: emissionTex.url } : {}),
    tintColor: tintColor.map((n) => Number(n.toFixed(3))) as [number, number, number, number],
    ...(addColor && (addColor[0] > 0.01 || addColor[1] > 0.01 || addColor[2] > 0.01)
      ? { addColor: addColor.map((n) => Number(n.toFixed(3))) as [number, number, number, number] }
      : {}),
    emission: Number(emission.toFixed(2)),
    ...(opacity !== 1 ? { opacity: Number(opacity.toFixed(2)) } : {}),
    ...(speedVec && speedVec.some((v) => Math.abs(v) > 0.001)
      ? { speedUV: speedVec.map((n) => Number(n.toFixed(3))) as [number, number, number, number] }
      : {}),
    ...(useCenterGlow ? { useCenterGlow: true } : {}),
  };
}

function parsePrefab(
  prefabGuid: string,
  prefabPath: string,
  guidMap: Map<string, string>,
  usedIds: Set<string>
): Jyx2VfxPrefabDef {
  let activePath = prefabPath;
  let txt = fs.readFileSync(activePath, 'utf-8');
  let docs = splitUnityYamlDocs(txt);

  // Follow single PrefabInstance wrapper (e.g. DragonVFX/Prefabs/long2.prefab -> effect_long2.prefab)
  let wrapperScale: [number, number, number] = [1, 1, 1];
  const piDoc = docs.find((d) => d.typeName === 'PrefabInstance');
  if (piDoc && !docs.some((d) => d.typeName === 'ParticleSystem')) {
    const srcM = /m_SourcePrefab:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(piDoc.body);
    if (srcM) {
      const subPath = guidMap.get(srcM[1].toLowerCase());
      if (subPath && fs.existsSync(subPath)) {
        activePath = subPath;
        txt = fs.readFileSync(subPath, 'utf-8');
        docs = splitUnityYamlDocs(txt);
      }
    }
  }

  const goNameById = new Map<string, string>();
  const goActiveById = new Map<string, boolean>();
  const tfById = new Map<
    string,
    {
      goId: string;
      fatherId: string;
      pos: [number, number, number];
      rot: [number, number, number, number];
      scale: [number, number, number];
    }
  >();
  const tfByGoId = new Map<string, string>();
  const psByGoId = new Map<string, string>();
  const psrByGoId = new Map<string, string>();
  const mfByGoId = new Map<string, string>();
  const mrByGoId = new Map<string, string>();
  const smrByGoId = new Map<string, string>();
  const monoBehaviours: Array<{ goId: string; body: string }> = [];

  for (const doc of docs) {
    if (doc.typeName === 'GameObject') {
      const nm = /^\s*m_Name:\s*(.+)/m.exec(doc.body)?.[1]?.trim() ?? 'Node';
      const active = numField(doc.body, 'm_IsActive', 1) !== 0;
      goNameById.set(doc.fileId, nm.replace(/^"|"$/g, ''));
      goActiveById.set(doc.fileId, active);
    } else if (doc.typeName === 'Transform') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      const fatherId = /m_Father:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '0';
      tfById.set(doc.fileId, {
        goId,
        fatherId,
        pos: vec3Field(doc.body, 'm_LocalPosition', [0, 0, 0]),
        rot: quatField(doc.body, 'm_LocalRotation'),
        scale: vec3Field(doc.body, 'm_LocalScale', [1, 1, 1]),
      });
      if (goId) tfByGoId.set(goId, doc.fileId);
    } else if (doc.typeName === 'ParticleSystem') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      if (goId) psByGoId.set(goId, doc.body);
    } else if (doc.typeName === 'ParticleSystemRenderer') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      if (goId) psrByGoId.set(goId, doc.body);
    } else if (doc.typeName === 'MeshFilter') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      if (goId) mfByGoId.set(goId, doc.body);
    } else if (doc.typeName === 'MeshRenderer') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      if (goId) mrByGoId.set(goId, doc.body);
    } else if (doc.typeName === 'SkinnedMeshRenderer') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      if (goId) smrByGoId.set(goId, doc.body);
    } else if (doc.typeName === 'MonoBehaviour') {
      const goId = /m_GameObject:\s*\{fileID:\s*(-?\d+)/.exec(doc.body)?.[1] ?? '';
      monoBehaviours.push({ goId, body: doc.body });
    }
  }

  let rotateBlock = false;
  const flipbooks: Jyx2VfxFlipbookData[] = [];
  for (const mb of monoBehaviours) {
    const sm = /m_Script:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(mb.body);
    const scriptPath = sm ? (guidMap.get(sm[1].toLowerCase()) ?? '').toLowerCase() : '';
    if (scriptPath.includes('rotateblockparticles')) {
      rotateBlock = true;
    }
    if (mb.body.includes('spriteSheetMaterial:')) {
      const matM = /spriteSheetMaterial:\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(mb.body);
      if (matM) {
        const lcM = /lightColor:\s*\{([^}]+)\}/.exec(mb.body);
        const lc = rgbaFromBrace(lcM?.[1]);
        flipbooks.push({
          name: goNameById.get(mb.goId) ?? 'Flipbook',
          material: parseMaterialFile(matM[1], guidMap),
          tilesX: Math.max(1, numField(mb.body, 'uvAnimationTileX', 1)),
          tilesY: Math.max(1, numField(mb.body, 'uvAnimationTileY', 1)),
          frameCount: Math.max(1, numField(mb.body, 'spriteCount', 16)),
          fps: Math.max(4, numField(mb.body, 'framesPerSecond', 24)),
          size: vec3Field(mb.body, 'size', [2, 2, 2]),
          ...(lc && numField(mb.body, 'addLightEffect', 0) > 0
            ? {
                lightColor: [
                  Number(lc[0].toFixed(3)),
                  Number(lc[1].toFixed(3)),
                  Number(lc[2].toFixed(3)),
                ],
                lightRange: numField(mb.body, 'lightRange', 8),
              }
            : {}),
        });
      }
    }
  }

  const isActiveHierarchy = (goId: string): boolean => {
    let cur: string | undefined = goId;
    let depth = 0;
    while (cur && depth++ < 32) {
      if (goActiveById.get(cur) === false) return false;
      const tfId = tfByGoId.get(cur);
      const tf = tfId ? tfById.get(tfId) : undefined;
      if (!tf || !tf.fatherId || tf.fatherId === '0') break;
      const parentTf = tfById.get(tf.fatherId);
      cur = parentTf?.goId;
    }
    return true;
  };

  // Accumulate hierarchy localPos / localScale relative to prefab root
  const computeAccumulatedTransform = (
    goId: string
  ): {
    pos: [number, number, number];
    rot: [number, number, number, number];
    scale: [number, number, number];
  } => {
    const chain: Array<{
      pos: [number, number, number];
      rot: [number, number, number, number];
      scale: [number, number, number];
    }> = [];
    let curTfId = tfByGoId.get(goId);
    let depth = 0;
    while (curTfId && depth++ < 32) {
      const tf = tfById.get(curTfId);
      if (!tf) break;
      chain.unshift({ pos: tf.pos, rot: tf.rot, scale: tf.scale });
      if (!tf.fatherId || tf.fatherId === '0') break;
      curTfId = tf.fatherId;
    }
    if (chain.length === 0) return { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] };
    // Ignore root Transform's authoring offset if root is at top (SkillCastHelper sets root position = target + offset)
    let px = 0, py = 0, pz = 0;
    let sx = wrapperScale[0], sy = wrapperScale[1], sz = wrapperScale[2];
    const leafRot = chain[chain.length - 1].rot;
    for (let i = 0; i < chain.length; i++) {
      const c = chain[i];
      if (i > 0) {
        px += c.pos[0] * sx;
        py += c.pos[1] * sy;
        pz += c.pos[2] * sz;
      }
      sx *= c.scale[0];
      sy *= c.scale[1];
      sz *= c.scale[2];
    }
    return {
      pos: [Number(px.toFixed(3)), Number(py.toFixed(3)), Number(pz.toFixed(3))],
      rot: leafRot.map((n) => Number(n.toFixed(4))) as [number, number, number, number],
      scale: [Number(sx.toFixed(3)), Number(sy.toFixed(3)), Number(sz.toFixed(3))],
    };
  };

  const emitters: Jyx2VfxParticleEmitterData[] = [];
  let maxDuration = 0.8;

  for (const [goId, psBody] of psByGoId.entries()) {
    if (!isActiveHierarchy(goId)) continue;
    const psrBody = psrByGoId.get(goId);
    if (!psrBody || numField(psrBody, 'm_Enabled', 1) === 0) continue;

    const renderMode = numField(psrBody, 'm_RenderMode', 0);
    if (renderMode === 5) continue; // RenderMode.None

    const matM = /m_Materials:\r?\n\s*-\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(psrBody);
    const material = matM
      ? parseMaterialFile(matM[1], guidMap)
      : ({ shaderKind: 'add', tintColor: [1, 1, 1, 1], emission: 1.3 } as Jyx2VfxMaterialData);

    // Skip pure screen-space distortion passes (Three.js forward pass doesn't do grab-pass refraction)
    if (material.shaderKind === 'distortion') continue;

    let meshUrl: string | undefined;
    if (renderMode === 4) {
      const mm = /m_Mesh:\s*\{fileID:\s*(-?\d+)(?:,\s*guid:\s*([0-9a-f]{32}))?/i.exec(psrBody);
      if (mm) {
        meshUrl = exportMeshAsset(mm[1], mm[2] ?? '0000000000000000e000000000000000', guidMap);
      }
    }

    const duration = Math.max(0.1, numField(psBody, 'lengthInSec', 1));
    const simSpeed = Math.max(0.1, numField(psBody, 'simulationSpeed', 1));
    const startDelayBlock = getIndentBlock(psBody, 'startDelay', 2);
    const startDelay = parseMinMaxCurveRange(startDelayBlock, 0);
    const worldSpace = numField(psBody, 'moveWithTransform', 0) === 0;
    const scalingMode = numField(psBody, 'scalingMode', 1);

    const initMod = getIndentBlock(psBody, 'InitialModule', 2);
    const startLifetime = parseMinMaxCurveRange(
      initMod ? getIndentBlock(initMod, 'startLifetime', 4) : null,
      0.6
    );
    const startSpeed = parseMinMaxCurveRange(
      initMod ? getIndentBlock(initMod, 'startSpeed', 4) : null,
      0
    );
    const startSize = parseMinMaxCurveRange(
      initMod ? getIndentBlock(initMod, 'startSize', 4) : null,
      1
    );
    const size3DFlag = numField(initMod, 'size3D', 0) !== 0;
    let startSize3D: [number, number, number, number, number, number] | undefined;
    if (size3DFlag && initMod) {
      const sy = parseMinMaxCurveRange(getIndentBlock(initMod, 'startSizeY', 4), startSize[0]);
      const sz = parseMinMaxCurveRange(getIndentBlock(initMod, 'startSizeZ', 4), startSize[0]);
      startSize3D = [startSize[0], startSize[1], sy[0], sy[1], sz[0], sz[1]];
    }
    const startRotation = parseMinMaxCurveRange(
      initMod ? getIndentBlock(initMod, 'startRotation', 4) : null,
      0
    );
    const rot3DFlag = numField(initMod, 'rotation3D', 0) !== 0;
    let startRotation3D: [number, number, number, number, number, number] | undefined;
    if (rot3DFlag && initMod) {
      const rx = parseMinMaxCurveRange(getIndentBlock(initMod, 'startRotationX', 4), 0);
      const ry = parseMinMaxCurveRange(getIndentBlock(initMod, 'startRotationY', 4), 0);
      startRotation3D = [rx[0], rx[1], ry[0], ry[1], startRotation[0], startRotation[1]];
    }
    const gravityRange = parseMinMaxCurveRange(
      initMod ? getIndentBlock(initMod, 'gravityModifier', 4) : null,
      0
    );
    const maxParticles = Math.min(240, Math.max(1, numField(initMod, 'maxNumParticles', 64)));

    const startColorBlock = initMod ? getIndentBlock(initMod, 'startColor', 4) : null;
    const startColorMode = numField(startColorBlock, 'minMaxState', 0);
    let startColorA: [number, number, number, number] = [1, 1, 1, 1];
    let startColorB: [number, number, number, number] | undefined;
    if (startColorBlock) {
      const maxC =
        parseColor32Rgba(startColorBlock, 'maxColor') ??
        rgbaFromBrace(/maxColor:\s*\{([^}]+)\}/.exec(startColorBlock)?.[1]);
      const minC =
        parseColor32Rgba(startColorBlock, 'minColor') ??
        rgbaFromBrace(/minColor:\s*\{([^}]+)\}/.exec(startColorBlock)?.[1]);
      if (maxC) startColorA = maxC;
      if ((startColorMode === 2 || startColorMode === 3) && minC) {
        startColorB = minC;
      } else if (startColorMode === 1) {
        const grad = parseUnityGradient(getIndentBlock(startColorBlock, 'maxGradient', 6));
        if (grad && grad.colorKeys.length > 0) {
          const k0 = grad.colorKeys[0];
          const a0 = grad.alphaKeys[0]?.[1] ?? 1;
          startColorA = [k0[1], k0[2], k0[3], a0];
          if (grad.colorKeys.length > 1) {
            const k1 = grad.colorKeys[grad.colorKeys.length - 1];
            const a1 = grad.alphaKeys[grad.alphaKeys.length - 1]?.[1] ?? a0;
            startColorB = [k1[1], k1[2], k1[3], a1];
          }
        }
      }
    }

    // Emission
    const emMod = getIndentBlock(psBody, 'EmissionModule', 2);
    const emEnabled = numField(emMod, 'enabled', 1) !== 0;
    const rateOverTime = emEnabled
      ? parseMinMaxCurveRange(emMod ? getIndentBlock(emMod, 'rateOverTime', 4) : null, 0)[0]
      : 0;
    const bursts: Jyx2VfxBurst[] = [];
    if (emEnabled && emMod) {
      const burstsBlock = getIndentBlock(emMod, 'm_Bursts', 4);
      if (burstsBlock) {
        const items = burstsBlock.split(/^\s{4}-\s*serializedVersion:/m).slice(1);
        for (const item of items) {
          const t = numField(item, 'time', 0);
          const ccBlock = getIndentBlock(item, 'countCurve', 6);
          let minC = 1;
          let maxC = 1;
          if (ccBlock) {
            const r = parseMinMaxCurveRange(ccBlock, 1);
            minC = Math.max(1, Math.round(r[0]));
            maxC = Math.max(minC, Math.round(r[1]));
          } else {
            minC = Math.max(1, numField(item, 'minCount', 1));
            maxC = Math.max(minC, numField(item, 'maxCount', minC));
          }
          const cycles = Math.max(1, Math.min(8, numField(item, 'cycleCount', 1)));
          const interval = Math.max(0.01, numField(item, 'repeatInterval', 0.01));
          bursts.push({ time: t, minCount: minC, maxCount: maxC, cycles, interval });
        }
      }
      // Legacy Unity burst fields (cnt0..cnt3 / time0..time3)
      if (bursts.length === 0) {
        const bCount = numField(emMod, 'm_BurstCount', 0);
        for (let b = 0; b < bCount; b++) {
          const cnt = Math.max(1, numField(emMod, `cnt${b}`, 0));
          const tm = numField(emMod, `time${b}`, 0);
          if (cnt > 0) bursts.push({ time: tm, minCount: cnt, maxCount: cnt, cycles: 1, interval: 0.01 });
        }
      }
    }

    if (rateOverTime <= 0 && bursts.length === 0) continue;

    // Shape
    const shapeMod = getIndentBlock(psBody, 'ShapeModule', 2);
    let shape: Jyx2VfxParticleEmitterData['shape'];
    if (shapeMod && numField(shapeMod, 'enabled', 0) !== 0) {
      const radBlock = getIndentBlock(shapeMod, 'radius', 4);
      const arcBlock = getIndentBlock(shapeMod, 'arc', 4);
      shape = {
        type: numField(shapeMod, 'type', 0),
        radius: radBlock ? numField(radBlock, 'value', 1) : numField(shapeMod, 'radius', 1),
        radiusThickness: numField(shapeMod, 'radiusThickness', 1),
        angle: numField(shapeMod, 'angle', 25),
        arc: arcBlock ? numField(arcBlock, 'value', 360) : numField(shapeMod, 'arc', 360),
        length: numField(shapeMod, 'length', 5),
        scale: vec3Field(shapeMod, 'm_Scale', [1, 1, 1]),
        pos: vec3Field(shapeMod, 'm_Position', [0, 0, 0]),
        rot: vec3Field(shapeMod, 'm_Rotation', [0, 0, 0]),
        randomDir: numField(shapeMod, 'randomDirectionAmount', 0),
      };
    }

    // Velocity over lifetime
    const velMod = getIndentBlock(psBody, 'VelocityModule', 2);
    let velocity: Jyx2VfxParticleEmitterData['velocity'];
    if (velMod && numField(velMod, 'enabled', 0) !== 0) {
      velocity = {
        x: parseMinMaxCurveRange(getIndentBlock(velMod, 'x', 4), 0),
        y: parseMinMaxCurveRange(getIndentBlock(velMod, 'y', 4), 0),
        z: parseMinMaxCurveRange(getIndentBlock(velMod, 'z', 4), 0),
        orbital: [
          parseMinMaxCurveRange(getIndentBlock(velMod, 'orbitalX', 4), 0)[0],
          parseMinMaxCurveRange(getIndentBlock(velMod, 'orbitalY', 4), 0)[0],
          parseMinMaxCurveRange(getIndentBlock(velMod, 'orbitalZ', 4), 0)[0],
        ],
        radial: parseMinMaxCurveRange(getIndentBlock(velMod, 'radial', 4), 0)[0],
        worldSpace: numField(velMod, 'inWorldSpace', 0) !== 0,
      };
    }

    // Force over lifetime
    const forceMod = getIndentBlock(psBody, 'ForceModule', 2);
    let force: Jyx2VfxParticleEmitterData['force'];
    if (forceMod && numField(forceMod, 'enabled', 0) !== 0) {
      force = {
        x: parseMinMaxCurveRange(getIndentBlock(forceMod, 'x', 4), 0)[0],
        y: parseMinMaxCurveRange(getIndentBlock(forceMod, 'y', 4), 0)[0],
        z: parseMinMaxCurveRange(getIndentBlock(forceMod, 'z', 4), 0)[0],
        worldSpace: numField(forceMod, 'inWorldSpace', 0) !== 0,
      };
    }

    // ClampVelocityModule (Limit Velocity over Lifetime)
    const clampMod = getIndentBlock(psBody, 'ClampVelocityModule', 2);
    let limitVelocity: Jyx2VfxParticleEmitterData['limitVelocity'];
    if (clampMod && numField(clampMod, 'enabled', 0) !== 0) {
      limitVelocity = {
        dampen: numField(clampMod, 'dampen', 0.2),
        speed: parseMinMaxCurveRange(getIndentBlock(clampMod, 'magnitude', 4), 1)[0],
      };
    }

    // Color over lifetime
    const colMod = getIndentBlock(psBody, 'ColorModule', 2);
    let colorOverLifetime: Jyx2VfxColorGradient | undefined;
    if (colMod && numField(colMod, 'enabled', 0) !== 0) {
      const gradBlock =
        getIndentBlock(colMod, 'maxGradient', 6) ?? getIndentBlock(colMod, 'gradient', 4);
      colorOverLifetime = parseUnityGradient(gradBlock);
    }

    // Size over lifetime
    const sizeMod = getIndentBlock(psBody, 'SizeModule', 2);
    let sizeOverLifetime: Array<[number, number]> | undefined;
    if (sizeMod && numField(sizeMod, 'enabled', 0) !== 0) {
      sizeOverLifetime = parseCurveKeyframes(getIndentBlock(sizeMod, 'curve', 4));
    }

    // Rotation over lifetime
    const rotMod = getIndentBlock(psBody, 'RotationModule', 2);
    let rotOverLifetime: Jyx2VfxParticleEmitterData['rotOverLifetime'];
    if (rotMod && numField(rotMod, 'enabled', 0) !== 0) {
      const separate = numField(rotMod, 'separateAxes', 0) !== 0;
      const zRange = parseMinMaxCurveRange(getIndentBlock(rotMod, 'curve', 4), 0);
      rotOverLifetime = separate
        ? {
            x: parseMinMaxCurveRange(getIndentBlock(rotMod, 'x', 4), 0),
            y: parseMinMaxCurveRange(getIndentBlock(rotMod, 'y', 4), 0),
            z: zRange,
          }
        : { x: [0, 0], y: [0, 0], z: zRange };
    }

    // UV Texture Sheet Animation
    const uvMod = getIndentBlock(psBody, 'UVModule', 2);
    let uvSheet: Jyx2VfxParticleEmitterData['uvSheet'];
    if (uvMod && numField(uvMod, 'enabled', 0) !== 0) {
      const tx = Math.max(1, numField(uvMod, 'tilesX', 1));
      const ty = Math.max(1, numField(uvMod, 'tilesY', 1));
      if (tx > 1 || ty > 1) {
        const sf = parseMinMaxCurveRange(getIndentBlock(uvMod, 'startFrame', 4), 0);
        const ft = parseMinMaxCurveRange(getIndentBlock(uvMod, 'frameOverTime', 4), 1);
        uvSheet = {
          tilesX: tx,
          tilesY: ty,
          cycles: Math.max(1, numField(uvMod, 'cycles', 1)),
          startFrame: sf,
          frameEnd: ft[1],
        };
      }
    }

    const acc = computeAccumulatedTransform(goId);
    const estEnd = (startDelay[1] + Math.min(duration, 2.5) + startLifetime[1]) / simSpeed;
    if (estEnd > maxDuration) maxDuration = Math.min(4.5, estEnd);

    emitters.push({
      name: goNameById.get(goId) ?? 'Emitter',
      localPos: acc.pos,
      localRot: acc.rot,
      localScale: acc.scale,
      duration: Number(duration.toFixed(3)),
      startDelay,
      simulationSpeed: Number(simSpeed.toFixed(3)),
      worldSpace,
      maxParticles,
      scalingMode,
      startLifetime,
      startSpeed,
      startSize,
      ...(startSize3D ? { startSize3D } : {}),
      startRotation,
      ...(startRotation3D ? { startRotation3D } : {}),
      startColorMode,
      startColorA,
      ...(startColorB ? { startColorB } : {}),
      gravity: Number(gravityRange[0].toFixed(3)),
      rateOverTime: Number(rateOverTime.toFixed(2)),
      bursts,
      ...(shape ? { shape } : {}),
      ...(velocity ? { velocity } : {}),
      ...(force ? { force } : {}),
      ...(limitVelocity ? { limitVelocity } : {}),
      ...(colorOverLifetime ? { colorOverLifetime } : {}),
      ...(sizeOverLifetime ? { sizeOverLifetime } : {}),
      ...(rotOverLifetime ? { rotOverLifetime } : {}),
      ...(uvSheet ? { uvSheet } : {}),
      renderMode,
      velocityScale: Number(numField(psrBody, 'm_VelocityScale', 0).toFixed(3)),
      lengthScale: Number(numField(psrBody, 'm_LengthScale', 2).toFixed(3)),
      pivot: vec3Field(psrBody, 'm_Pivot', [0, 0, 0]),
      sortingOrder: numField(psrBody, 'm_SortingOrder', 0),
      ...(meshUrl ? { meshUrl } : {}),
      material,
    });
  }

  // Also capture standalone MeshRenderer / SkinnedMeshRenderer objects (like DragonVFX effect_long2.prefab!)
  const meshes: Jyx2VfxMeshObjectData[] = [];
  for (const [goId, smrBody] of smrByGoId.entries()) {
    if (!isActiveHierarchy(goId)) continue;
    const mm = /m_Mesh:\s*\{fileID:\s*(-?\d+)(?:,\s*guid:\s*([0-9a-f]{32}))?/i.exec(smrBody);
    const matM = /m_Materials:\r?\n\s*-\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(smrBody);
    const meshUrl = mm ? exportMeshAsset(mm[1], mm[2] ?? '', guidMap) : undefined;
    if (meshUrl) {
      const acc = computeAccumulatedTransform(goId);
      const name = goNameById.get(goId) ?? 'Mesh';
      meshes.push({
        name,
        meshUrl,
        localPos: acc.pos,
        localRot: acc.rot,
        localScale: acc.scale,
        material: matM
          ? parseMaterialFile(matM[1], guidMap)
          : { shaderKind: 'add', tintColor: [1, 0.78, 0.25, 1], emission: 2 },
        isDragon: /long|dragon/i.test(`${name} ${activePath}`),
      });
      maxDuration = Math.max(maxDuration, 1.8);
    }
  }
  for (const [goId, mrBody] of mrByGoId.entries()) {
    if (!isActiveHierarchy(goId) || psByGoId.has(goId)) continue;
    const mfBody = mfByGoId.get(goId);
    if (!mfBody) continue;
    const mm = /m_Mesh:\s*\{fileID:\s*(-?\d+)(?:,\s*guid:\s*([0-9a-f]{32}))?/i.exec(mfBody);
    const matM = /m_Materials:\r?\n\s*-\s*\{[^}]*guid:\s*([0-9a-f]{32})/i.exec(mrBody);
    const meshUrl = mm ? exportMeshAsset(mm[1], mm[2] ?? '', guidMap) : undefined;
    if (meshUrl) {
      const acc = computeAccumulatedTransform(goId);
      const name = goNameById.get(goId) ?? 'Mesh';
      meshes.push({
        name,
        meshUrl,
        localPos: acc.pos,
        localRot: acc.rot,
        localScale: acc.scale,
        material: matM
          ? parseMaterialFile(matM[1], guidMap)
          : { shaderKind: 'add', tintColor: [1, 1, 1, 1], emission: 1.5 },
      });
    }
  }

  for (const fb of flipbooks) {
    maxDuration = Math.max(maxDuration, fb.frameCount / Math.max(1, fb.fps));
  }

  const rawName = path.basename(prefabPath, '.prefab');
  let id = sanitizeSlug(rawName);
  if (usedIds.has(id)) {
    id = `${id}_${prefabGuid.slice(0, 4)}`;
  }
  usedIds.add(id);

  return {
    id,
    guid: prefabGuid.toLowerCase(),
    name: rawName,
    sourcePath: path.relative(JYX2_ASSETS, prefabPath).replace(/\\/g, '/'),
    group: detectVfxGroup(prefabPath),
    duration: Number(maxDuration.toFixed(2)),
    rotateBlock,
    emitters,
    ...(flipbooks.length > 0 ? { flipbooks } : {}),
    ...(meshes.length > 0 ? { meshes } : {}),
  };
}

function main(): void {
  console.log('[JYX3 VFX Exporter] Scanning jyx2 Assets GUID index...');
  const guidMap = buildGuidMap(JYX2_ASSETS);

  const referencedGuids = new Set<string>();
  for (const modFolder of ['JYX2', 'SAMPLE', 'xiastart_roguelike']) {
    const sdir = path.join(JYX2_ASSETS, 'Mods', modFolder, 'Skills');
    if (!fs.existsSync(sdir)) continue;
    for (const file of fs.readdirSync(sdir)) {
      if (!file.endsWith('.asset')) continue;
      const txt = fs.readFileSync(path.join(sdir, file), 'utf-8');
      for (const field of ['partilePrefab', 'blockPartilePrefab', 'blockPartilePrefabAdd']) {
        const m = new RegExp(`${field}:\\s*\\{[^}]*guid:\\s*([0-9a-f]{32})`, 'i').exec(txt);
        if (m) referencedGuids.add(m[1].toLowerCase());
      }
    }
  }

  fs.mkdirSync(OUT_VFX_DIR, { recursive: true });
  const prefabs: Jyx2VfxPrefabDef[] = [];
  const guidToId: Record<string, string> = {};
  const usedIds = new Set<string>();

  for (const guid of Array.from(referencedGuids).sort()) {
    const prefabPath = guidMap.get(guid);
    if (!prefabPath || !fs.existsSync(prefabPath)) {
      console.warn(`  [warn] Missing prefab for GUID ${guid}`);
      continue;
    }
    const def = parsePrefab(guid, prefabPath, guidMap, usedIds);
    prefabs.push(def);
    guidToId[guid] = def.id;
  }

  prefabs.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));

  const catalog: Jyx2VfxCatalog = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    totalCount: prefabs.length,
    guidToId,
    prefabs,
  };

  fs.writeFileSync(OUT_CATALOG_PATH, JSON.stringify(catalog, null, 2), 'utf-8');
  const totalEmitters = prefabs.reduce((s, p) => s + p.emitters.length, 0);
  console.log(
    `[JYX3 VFX Exporter] ✓ Exported ${prefabs.length} authentic JYX2 VFX prefabs (${totalEmitters} emitters, ${copiedTexByGuid.size} textures, ${copiedMeshByGuid.size} meshes) -> ${OUT_CATALOG_PATH}`
  );
}

main();
