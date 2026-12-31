import type { CustomAnimationClipDef } from '../core/schema/modSchema';

export const CUSTOM_CLIP_REF_PREFIX = 'clip:';

export function makeCustomClipRef(id: string): string {
  return `${CUSTOM_CLIP_REF_PREFIX}${id}`;
}

export function parseCustomClipRef(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith(CUSTOM_CLIP_REF_PREFIX)) return null;
  const id = trimmed.slice(CUSTOM_CLIP_REF_PREFIX.length).trim();
  return id || null;
}

type CustomClipsSource = () => CustomAnimationClipDef[] | undefined;

let source: CustomClipsSource = () => undefined;

export function setCustomClipsSource(next: CustomClipsSource): void {
  source = next;
}

export function getCustomClips(): CustomAnimationClipDef[] {
  return source() ?? [];
}

export function getCustomClipById(id: string): CustomAnimationClipDef | undefined {
  if (!id) return undefined;
  return source()?.find((c) => c.id === id);
}
