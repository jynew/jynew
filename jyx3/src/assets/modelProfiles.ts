import type { ModelProfile } from '../core/schema/modSchema';

/**
 * Per-model presentation overrides of the active MOD (`ModPackage.modelProfiles`).
 *
 * The store registers a getter for the active MOD's table; the engine asks for a model URL's
 * profile when it loads a character. Keys are the exact URLs characters use, so a `#variant`
 * suffix can give one GLB several profiles (e.g. re-skinned sect elites).
 */
type ProfileSource = () => Record<string, ModelProfile> | undefined;

let source: ProfileSource = () => undefined;

export function setModelProfileSource(next: ProfileSource): void {
  source = next;
}

export function getModelProfile(modelUrl: string | undefined | null): ModelProfile | undefined {
  if (!modelUrl) return undefined;
  return source()?.[modelUrl];
}

/** The model declared (`sceneSkins`) to stand in for a scene actor with one of these skinned meshes. */
export function findSceneSkinModel(skinNames: readonly string[]): string | undefined {
  if (!skinNames.length) return undefined;
  const wanted = new Set(skinNames.map((n) => n.toLowerCase()));
  for (const [url, profile] of Object.entries(source() ?? {})) {
    if (profile.motionRig && profile.sceneSkins?.some((n) => wanted.has(n.toLowerCase()))) return url;
  }
  return undefined;
}

/**
 * The URL to fetch for a model: drops a `#variant` suffix that only selects a profile. Keeps
 * `#node=` fragments, which address a node inside a scene GLB.
 */
export function stripModelVariant(modelUrl: string): string {
  const idx = modelUrl.indexOf('#');
  if (idx < 0 || modelUrl.startsWith('#node=', idx)) return modelUrl;
  return modelUrl.slice(0, idx);
}
