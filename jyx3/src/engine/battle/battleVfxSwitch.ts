/**
 * Per-MOD switch for skill / hit-cell battle VFX (`sdk.battle.setVfxEnabled`). Attack animations
 * and damage popups are unaffected. Session-only: MODs re-apply their own setting on startup.
 */
const disabledMods = new Set<string>();

export function setBattleVfxEnabledForMod(modId: string, enabled: boolean): void {
  if (enabled) disabledMods.delete(modId);
  else disabledMods.add(modId);
}

export function isBattleVfxEnabledForMod(modId: string | undefined | null): boolean {
  return !modId || !disabledMods.has(modId);
}
