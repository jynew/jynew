import type { Jyx2VfxPrefabDef } from '../core/vfx/jyx2VfxTypes';

type CustomVfxSource = () => Jyx2VfxPrefabDef[] | undefined;

let activeGameSource: CustomVfxSource = () => undefined;
let activeEditorSource: CustomVfxSource = () => undefined;

/** Registered by `gameStore` for the currently played MOD (`activeMod.customVfx`). */
export function setCustomVfxSource(next: CustomVfxSource): void {
  activeGameSource = next;
}

/** Registered by Studio preview canvases so unsaved edits to `editorStore.mod.customVfx` preview live. */
export function setEditorCustomVfxSource(next: CustomVfxSource): void {
  activeEditorSource = next;
}

export function getModCustomVfxPrefabs(): Jyx2VfxPrefabDef[] {
  const ed = activeEditorSource();
  if (ed && ed.length > 0) return ed;
  return activeGameSource() ?? [];
}

export function getModCustomVfxPrefabById(id: string): Jyx2VfxPrefabDef | undefined {
  if (!id) return undefined;
  const edHit = activeEditorSource()?.find((p) => p.id === id);
  if (edHit) return edHit;
  return activeGameSource()?.find((p) => p.id === id);
}
