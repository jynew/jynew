import type { CustomMaterialDef, ModelProfile } from '../core/schema/modSchema';

/**
 * Per-model presentation overrides of the active MOD (`ModPackage.modelProfiles`) and
 * shared custom material definitions (`ModPackage.materials`).
 *
 * The store registers a getter for the active MOD's table; the engine asks for a model URL's
 * profile when it loads a character, prop, or scattered foliage model. Keys are the exact URLs
 * models use, so a `#variant` suffix can give one GLB several profiles (e.g. re-skinned sect elites).
 */
type ProfileSource = () => Record<string, ModelProfile> | undefined;
type MaterialLibrarySource = () => Record<string, CustomMaterialDef> | undefined;

let source: ProfileSource = () => undefined;
let editorSource: ProfileSource = () => undefined;
let materialSource: MaterialLibrarySource = () => undefined;
let editorMaterialSource: MaterialLibrarySource = () => undefined;
let materialProfileRev = 0;

export function bumpMaterialProfileRevision(): number {
  materialProfileRev += 1;
  return materialProfileRev;
}

export function getMaterialProfileRevision(): number {
  return materialProfileRev;
}

export function setModelProfileSource(next: ProfileSource): void {
  source = next;
  materialProfileRev += 1;
}

export function setEditorModelProfileSource(next: ProfileSource): void {
  editorSource = next;
  materialProfileRev += 1;
}

export function setMaterialLibrarySource(next: MaterialLibrarySource): void {
  materialSource = next;
  materialProfileRev += 1;
}

export function setEditorMaterialLibrarySource(next: MaterialLibrarySource): void {
  editorMaterialSource = next;
  materialProfileRev += 1;
}

function getEffectiveProfiles(): Record<string, ModelProfile> | undefined {
  return editorSource() ?? source();
}

export function getModelProfile(modelUrl: string | undefined | null): ModelProfile | undefined {
  if (!modelUrl) return undefined;
  return editorSource()?.[modelUrl] ?? source()?.[modelUrl];
}

export function getAllCustomMaterials(): Record<string, CustomMaterialDef> {
  return editorMaterialSource() ?? materialSource() ?? {};
}

export function getCustomMaterial(id: string | undefined | null): CustomMaterialDef | undefined {
  if (!id) return undefined;
  return editorMaterialSource()?.[id] ?? materialSource()?.[id];
}

/** The model declared (`sceneSkins`) to stand in for a scene actor with one of these skinned meshes. */
export function findSceneSkinModel(skinNames: readonly string[]): string | undefined {
  if (!skinNames.length) return undefined;
  const wanted = new Set(skinNames.map((n) => n.toLowerCase()));
  for (const [url, profile] of Object.entries(getEffectiveProfiles() ?? {})) {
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
