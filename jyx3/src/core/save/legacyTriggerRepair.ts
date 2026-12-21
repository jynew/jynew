import type { SceneDef } from '../schema/modSchema';

type Override = { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string };

function parseLegacyId(value: string | undefined): number {
  if (!value) return -1;
  const raw = value.startsWith('lua:') ? value.slice(4) : value;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : -1;
}

/**
 * Engines before 2.0.7 resolved a scene trigger's legacy event number as its *interactive* event, so
 * `Add3EventNum(scene, trigger, 0, 0, +k)` stored `interactive = trigger.eventId` and counted the enter
 * event up from -1 (`enter = k - 1`) instead of from the trigger's own event (`trigger.eventId + k`).
 * Story chains that advance a trigger this way (e.g. JYX2 侠客岛 354 → 359) then never fire.
 *
 * Saves written by those engines carry the exact signature — a pure trigger (no NPC / chest at that
 * index) whose override has `interactiveEventId === trigger.eventId` and a small non-negative enter id
 * below it — and are repaired to `enter = trigger.eventId + (stored + 1)`. Returns the same object when
 * nothing needed fixing.
 */
export function repairLegacyTriggerOverrides(
  mod: { scenes: SceneDef[] },
  overrides: Record<string, Override> | undefined
): Record<string, Override> {
  if (!overrides) return {};
  let out: Record<string, Override> | null = null;
  for (const [key, ov] of Object.entries(overrides)) {
    const sep = key.lastIndexOf(':');
    if (sep <= 0 || !ov) continue;
    const sceneId = key.slice(0, sep);
    const idx = Number(key.slice(sep + 1));
    const scene = mod.scenes.find((s) => s.id === sceneId);
    if (!scene || !Number.isInteger(idx)) continue;
    if (scene.npcs.some((n) => n.eventIndex === idx) || scene.chests.some((c) => c.eventIndex === idx)) continue;
    const trigger = scene.triggers.find((t) => t.eventIndex === idx);
    if (!trigger?.eventId) continue;
    const base = parseLegacyId(trigger.eventId);
    if (base < 0 || ov.interactiveEventId !== trigger.eventId) continue;
    const stored = parseLegacyId(ov.enterEventId);
    if (stored < 0 || stored >= base) continue;
    out ??= { ...overrides };
    out[key] = { ...ov, interactiveEventId: '-1', enterEventId: `lua:${base + stored + 1}` };
  }
  return out ?? overrides;
}
