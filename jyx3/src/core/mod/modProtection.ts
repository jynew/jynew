/**
 * Protected (non-editable) MOD package envelope.
 *
 * A protected `.jyx3mod.json` keeps `meta` (including `permissions` and `engineApi`) in plaintext
 * so store cards and security approval dialogs remain inspectable before decryption, while
 * encrypting the core MOD JSON payload (data, scenes, events, scripts, tables) using RFC 8439
 * ChaCha20 + SHA-256 integrity verification.
 *
 * Pure synchronous module: no DOM, no `crypto.subtle` (works on HTTP LAN and sync paths).
 */
import type { ModMeta, ModPackage } from '../schema/modSchema';
import { t as tr } from '../i18n';
import { BUNDLED_ASSETS_FIELD, base64ToBytes, bytesToBase64 } from './modBundle';

export const PROTECTED_MOD_FORMAT = 'jyx3-protected-mod/v1' as const;
export const PROTECTED_MOD_CIPHER = 'jyx3-chacha20-v1' as const;

export interface ProtectedModEnvelope {
  format: typeof PROTECTED_MOD_FORMAT;
  schemaVersion: '1.0.0';
  protected: true;
  meta: ModMeta;
  cipher: typeof PROTECTED_MOD_CIPHER;
  salt: string;
  checksum: string;
  hasEditPassword?: boolean;
  editPasswordHash?: string;
  payload: string;
  bundledAssets?: Record<string, string>;
}

export type UnpackProtectedErrorCode =
  | 'INVALID_FORMAT'
  | 'CORRUPTED'
  | 'EDIT_FORBIDDEN'
  | 'PASSWORD_REQUIRED'
  | 'WRONG_PASSWORD';

export type UnpackProtectedResult =
  | { ok: true; mod: ModPackage }
  | { ok: false; code: UnpackProtectedErrorCode; error: string };

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder();

// ---------------------------------------------------------------- Pure SHA-256

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const padLen = (64 - ((data.length + 9) % 64)) % 64;
  const buf = new Uint8Array(data.length + 1 + padLen + 8);
  buf.set(data, 0);
  buf[data.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(buf.length - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(buf.length - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, h0, false);
  odv.setUint32(4, h1, false);
  odv.setUint32(8, h2, false);
  odv.setUint32(12, h3, false);
  odv.setUint32(16, h4, false);
  odv.setUint32(20, h5, false);
  odv.setUint32(24, h6, false);
  odv.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function sha256Hex(data: Uint8Array): string {
  return bytesToHex(sha256Bytes(data));
}

// ---------------------------------------------------------------- Pure RFC 8439 ChaCha20

function rotl(x: number, n: number): number {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function quarterRound(s: Uint32Array, a: number, b: number, c: number, d: number): void {
  s[a] = (s[a] + s[b]) >>> 0; s[d] = rotl(s[d] ^ s[a], 16);
  s[c] = (s[c] + s[d]) >>> 0; s[b] = rotl(s[b] ^ s[c], 12);
  s[a] = (s[a] + s[b]) >>> 0; s[d] = rotl(s[d] ^ s[a], 8);
  s[c] = (s[c] + s[d]) >>> 0; s[b] = rotl(s[b] ^ s[c], 7);
}

function chacha20Xor(input: Uint8Array, key: Uint8Array, nonce: Uint8Array): Uint8Array {
  const kdv = new DataView(key.buffer, key.byteOffset, key.byteLength);
  const ndv = new DataView(nonce.buffer, nonce.byteOffset, nonce.byteLength);
  const base = new Uint32Array(16);
  base[0] = 0x61707865;
  base[1] = 0x3320646e;
  base[2] = 0x79622d32;
  base[3] = 0x6b206574;
  for (let i = 0; i < 8; i++) base[4 + i] = kdv.getUint32(i * 4, true);
  base[12] = 1;
  base[13] = ndv.getUint32(0, true);
  base[14] = ndv.getUint32(4, true);
  base[15] = ndv.getUint32(8, true);

  const work = new Uint32Array(16);
  const blockBytes = new Uint8Array(64);
  const bdv = new DataView(blockBytes.buffer);
  const out = new Uint8Array(input.length);

  for (let off = 0; off < input.length; off += 64) {
    work.set(base);
    for (let i = 0; i < 10; i++) {
      quarterRound(work, 0, 4, 8, 12);
      quarterRound(work, 1, 5, 9, 13);
      quarterRound(work, 2, 6, 10, 14);
      quarterRound(work, 3, 7, 11, 15);
      quarterRound(work, 0, 5, 10, 15);
      quarterRound(work, 1, 6, 11, 12);
      quarterRound(work, 2, 7, 8, 13);
      quarterRound(work, 3, 4, 9, 14);
    }
    for (let i = 0; i < 16; i++) bdv.setUint32(i * 4, (work[i] + base[i]) >>> 0, true);
    const len = Math.min(64, input.length - off);
    for (let i = 0; i < len; i++) out[off + i] = input[off + i] ^ blockBytes[i];
    base[12] = (base[12] + 1) >>> 0;
  }
  return out;
}

// ---------------------------------------------------------------- Helpers

function randomSaltBytes(): Uint8Array {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

function deriveKeyAndNonce(modId: string, saltB64: string): { key: Uint8Array; nonce: Uint8Array } {
  const key = sha256Bytes(utf8Enc.encode(`jyx3:mod-protect:v1:${modId}:${saltB64}`));
  const nonce = sha256Bytes(utf8Enc.encode(`jyx3:nonce:${saltB64}`)).subarray(0, 12);
  return { key, nonce };
}

function hashEditPassword(saltB64: string, password: string): string {
  return sha256Hex(utf8Enc.encode(`jyx3:edit:${saltB64}:${password}`));
}

function constantTimeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------- Public API

export function isProtectedModEnvelope(raw: unknown): raw is ProtectedModEnvelope {
  if (!raw || typeof raw !== 'object') return false;
  const o = raw as Record<string, unknown>;
  return (
    o.format === PROTECTED_MOD_FORMAT &&
    o.protected === true &&
    o.cipher === PROTECTED_MOD_CIPHER &&
    typeof o.salt === 'string' &&
    typeof o.checksum === 'string' &&
    typeof o.payload === 'string' &&
    Boolean(o.meta && typeof o.meta === 'object' && typeof (o.meta as { id?: unknown }).id === 'string')
  );
}

export function isProtectedModLike(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  return isProtectedModEnvelope(raw) || (raw as { protected?: unknown }).protected === true;
}

export function verifyProtectedModPassword(envelope: ProtectedModEnvelope, password: string): boolean {
  if (!envelope.hasEditPassword || !envelope.editPasswordHash) return false;
  return constantTimeEq(hashEditPassword(envelope.salt, password), envelope.editPasswordHash);
}

export function packProtectedModEnvelope(
  mod: ModPackage,
  opts?: { editPassword?: string }
): ProtectedModEnvelope {
  const { [BUNDLED_ASSETS_FIELD]: _bundled, protected: _prevProtected, ...plain } = mod as ModPackage & {
    [BUNDLED_ASSETS_FIELD]?: Record<string, string>;
    protected?: boolean;
  };
  const salt = bytesToBase64(randomSaltBytes());
  const plaintext = utf8Enc.encode(JSON.stringify(plain));
  const checksum = sha256Hex(plaintext);
  const { key, nonce } = deriveKeyAndNonce(mod.meta.id, salt);
  const ciphertext = chacha20Xor(plaintext, key, nonce);
  const pwd = opts?.editPassword?.trim();
  const envelope: ProtectedModEnvelope = {
    format: PROTECTED_MOD_FORMAT,
    schemaVersion: '1.0.0',
    protected: true,
    meta: structuredClone(mod.meta),
    cipher: PROTECTED_MOD_CIPHER,
    salt,
    checksum,
    payload: bytesToBase64(ciphertext),
  };
  if (pwd) {
    envelope.hasEditPassword = true;
    envelope.editPasswordHash = hashEditPassword(salt, pwd);
  }
  return envelope;
}

export function unpackProtectedModEnvelope(
  envelope: ProtectedModEnvelope,
  opts?: { forEdit?: boolean; editPassword?: string }
): UnpackProtectedResult {
  if (!isProtectedModEnvelope(envelope)) {
    return { ok: false, code: 'INVALID_FORMAT', error: tr('加密 MOD 格式无效') };
  }
  if (opts?.forEdit) {
    if (!envelope.hasEditPassword || !envelope.editPasswordHash) {
      return {
        ok: false,
        code: 'EDIT_FORBIDDEN',
        error: tr('该 MOD 为加密发行包，仅支持游玩，不支持编辑或克隆'),
      };
    }
    const pwd = opts.editPassword?.trim() ?? '';
    if (!pwd) {
      return {
        ok: false,
        code: 'PASSWORD_REQUIRED',
        error: tr('请输入作者设置的编辑解锁密码'),
      };
    }
    if (!verifyProtectedModPassword(envelope, pwd)) {
      return {
        ok: false,
        code: 'WRONG_PASSWORD',
        error: tr('编辑解锁密码错误'),
      };
    }
  }
  try {
    const ciphertext = base64ToBytes(envelope.payload);
    const { key, nonce } = deriveKeyAndNonce(envelope.meta.id, envelope.salt);
    const plaintext = chacha20Xor(ciphertext, key, nonce);
    if (!constantTimeEq(sha256Hex(plaintext), envelope.checksum)) {
      return {
        ok: false,
        code: 'CORRUPTED',
        error: tr('加密 MOD 数据校验失败，文件可能已损坏'),
      };
    }
    const parsed = JSON.parse(utf8Dec.decode(plaintext)) as ModPackage & { protected?: boolean };
    if (!parsed || typeof parsed !== 'object' || !parsed.meta?.id) {
      return { ok: false, code: 'CORRUPTED', error: tr('加密 MOD 数据校验失败，文件可能已损坏') };
    }
    const withAssets =
      envelope.bundledAssets && Object.keys(envelope.bundledAssets).length > 0
        ? { ...parsed, bundledAssets: envelope.bundledAssets }
        : parsed;
    if (opts?.forEdit) {
      const { protected: _drop, ...editable } = withAssets as ModPackage & { protected?: boolean };
      return { ok: true, mod: editable as ModPackage };
    }
    return { ok: true, mod: { ...withAssets, protected: true } };
  } catch {
    return {
      ok: false,
      code: 'CORRUPTED',
      error: tr('加密 MOD 数据校验失败，文件可能已损坏'),
    };
  }
}
