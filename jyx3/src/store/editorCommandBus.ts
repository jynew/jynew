import type { SceneLayoutPresetId } from '../core/editor/sceneLayouts';
import type { PropKind } from '../core/schema/modSchema';
import type { EditorCameraViewPreset } from '../engine/core/types';

export type EditorCommand =
  | {
      type: 'scene.create';
      kind: 'npc' | 'chest' | 'portal' | 'trigger' | 'prop';
      propKind?: PropKind;
    }
  | { type: 'scene.focus' }
  | { type: 'scene.snapToGround' }
  | { type: 'scene.duplicate' }
  | { type: 'scene.delete' }
  | { type: 'scene.toggleGridSnap' }
  | { type: 'scene.toggleWireframe' }
  | { type: 'scene.setView'; preset: EditorCameraViewPreset }
  | { type: 'scene.openImportModels' }
  | { type: 'scene.applyLayoutPreset'; presetId: SceneLayoutPresetId }
  | { type: 'script.closeAllTabs' }
  | { type: 'script.hotReload' }
  | { type: 'project.openTablesBundle'; initialTab: 'export' | 'import' }
  | { type: 'project.openLocalDir' }
  | { type: 'project.publishSteamWorkshop' }
  /** Opens the "export & share" dialog (self-contained `.jyx3mod.json`). */
  | { type: 'project.openShareDialog' }
  /** Opens the bundled MOD developer handbook, optionally at a heading anchor. */
  | { type: 'project.openHandbook'; anchor?: string }
  /** Shows or hides the AI assistant drawer (API Key chat mode). */
  | { type: 'ai.toggleAssistant' };

type Listener = (cmd: EditorCommand) => void;

const listeners = new Set<Listener>();

export function dispatchEditorCommand(cmd: EditorCommand): void {
  for (const fn of Array.from(listeners)) {
    fn(cmd);
  }
}

export function subscribeEditorCommands(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
