import { isLocalModAssetPath, resolveModAssetUrlSync } from './assetResolver';
import { getItemIconDataUri, getPortraitDataUri } from './portraitGenerator';

function isDirectOrAssetUrl(raw: string): boolean {
  return /^(https?:|blob:|data:|\/)/i.test(raw) || isLocalModAssetPath(raw);
}

export function resolveImageAssetUrl(rawUrl: string | undefined): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (isLocalModAssetPath(trimmed)) {
    return resolveModAssetUrlSync(trimmed);
  }
  return trimmed;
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
    return `/assets/jyx2/${headPrefix}/${idStr}.png`;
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
    return `/assets/jyx2/items/${idStr}.png`;
  }
  return getItemIconDataUri(idStr || 'scroll');
}

export function getFallbackItemIconUrl(iconId: string | number | undefined): string {
  return getItemIconDataUri(String(iconId ?? 'scroll'));
}

export function getJyx2UiUrl(relPath: string): string {
  return `/assets/jyx2/ui/${relPath.replace(/^\/+/, '')}`;
}
