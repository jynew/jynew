import { isLocalModAssetPath, resolveModAssetUrlSync } from './assetResolver';
import { getItemIconDataUri, getPortraitDataUri } from './portraitGenerator';
import { withBasePath } from '../platform/basePath';

function isDirectOrAssetUrl(raw: string): boolean {
  return /^(https?:|blob:|data:|jyx3mod:|\/)/i.test(raw) || isLocalModAssetPath(raw);
}

/**
 * Built-in head IDs that are hand-drawn bust portraits in the default `head` bank
 * (beyond the contiguous 0..75 illustrated range).
 * IDs 76..108, 110, 113, 114 are 3D model snapshots or tiny pixel sprites rather than drawn portraits.
 */
const HEAD_BANK_HIGH_ILLUSTRATED_IDS = new Set(['109', '111', '112']);

/**
 * Built-in head IDs in `sample-head` (渡城残魂传) that are 3D model snapshots
 * rather than illustrated character portraits.
 */
const SAMPLE_HEAD_MODEL_SNAPSHOT_IDS = new Set(['150', '1110', '1170', '1180', '1190', '1195']);

/**
 * Returns true only when the given portraitId corresponds to an illustrated portrait
 * suitable for displaying beside dialogue boxes (excluding crude 3D model snapshots
 * and tiny placeholder sprites).
 */
export function hasIllustratedDialoguePortrait(
  portraitId: string | number | undefined | null,
  headPrefix = 'head'
): boolean {
  const idStr = String(portraitId ?? '').trim();
  if (!idStr) return false;
  if (isDirectOrAssetUrl(idStr)) return true;

  if (/^\d+$/.test(idStr)) {
    const num = Number(idStr);
    const prefix = headPrefix.trim().toLowerCase() || 'head';
    if (prefix === 'head') {
      if (num >= 0 && num <= 75) return true;
      return HEAD_BANK_HIGH_ILLUSTRATED_IDS.has(idStr);
    }
    if (prefix === 'sample-head') {
      return !SAMPLE_HEAD_MODEL_SNAPSHOT_IDS.has(idStr);
    }
    return true;
  }

  // Non-numeric non-URL keys (e.g. legacy procedural SVG fallbacks) are not illustrated portraits.
  return false;
}

export function resolveImageAssetUrl(rawUrl: string | undefined): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (isLocalModAssetPath(trimmed)) {
    return resolveModAssetUrlSync(trimmed);
  }
  return withBasePath(trimmed);
}

export function getPortraitUrl(
  portraitId: string | number | undefined,
  name = '侠',
  headPrefix = 'head'
): string {
  const idStr = String(portraitId ?? '').trim();
  if (idStr && isDirectOrAssetUrl(idStr)) {
    return resolveImageAssetUrl(idStr);
  }
  if (/^\d+$/.test(idStr)) {
    return withBasePath(`/assets/jyx2/${headPrefix}/${idStr}.png`);
  }
  return getPortraitDataUri(idStr || 'hero_azure', name);
}

export function getFallbackPortraitUrl(
  portraitId: string | number | undefined,
  name = '侠'
): string {
  return getPortraitDataUri(String(portraitId ?? 'hero_azure'), name);
}

export function getItemIconUrl(iconId: string | number | undefined): string {
  const idStr = String(iconId ?? '').trim();
  if (idStr && isDirectOrAssetUrl(idStr)) {
    return resolveImageAssetUrl(idStr);
  }
  if (/^\d+$/.test(idStr)) {
    return withBasePath(`/assets/jyx2/items/${idStr}.png`);
  }
  return getItemIconDataUri(idStr || 'scroll');
}

export function getFallbackItemIconUrl(iconId: string | number | undefined): string {
  return getItemIconDataUri(String(iconId ?? 'scroll'));
}

export function getJyx2UiUrl(relPath: string): string {
  return withBasePath(`/assets/jyx2/ui/${relPath.replace(/^\/+/, '')}`);
}
