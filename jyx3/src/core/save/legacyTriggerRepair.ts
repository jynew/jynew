import type { SceneDef, ShopDef } from '../schema/modSchema';
import { isAncestorUnityNodePath, isSelfUnityNodePath, normalizeLegacyUnityPath } from '../rpg/sceneObjects';

type Override = { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string; visible?: boolean };
type SlotIndex = 0 | 1 | 2;
type SlotField = 'interactiveEventId' | 'useItemEventId' | 'enterEventId';

const SLOT_FIELDS: readonly SlotField[] = ['interactiveEventId', 'useItemEventId', 'enterEventId'];

interface RepairableMod {
  scenes: SceneDef[];
  scripts?: Record<string, string>;
  shops?: ShopDef[];
  characters?: Array<{ id: string; leaveEventId?: string }>;
}

interface ParsedAdd3 {
  sc: number;
  idx: number;
  v: [number, number, number];
}

interface ParsedMod {
  sc: number;
  idx: number;
  ev: [number, number, number];
}

interface ParsedScript {
  id: number;
  add3: ParsedAdd3[];
  mods: ParsedMod[];
  joins: number[];
}

interface Add3SourceEntry {
  scriptId: number;
  ownerScenes: Set<string>;
  selfChecks: Array<{
    sceneId: string;
    eventIndex: number;
    slot: SlotIndex;
    postStates: Set<number>;
  }>;
  deltas: Array<{
    sc: number;
    idx: number;
    slot: SlotIndex;
    delta: number;
  }>;
}

interface ScriptAdd3Graph {
  sources: Add3SourceEntry[];
  slotInitial: Map<string, number>;
  pureTriggerIds: Set<string>;
  scriptExists: Set<number>;
}

const graphCache = new WeakMap<object, ScriptAdd3Graph>();

function parseLegacyId(value: string | undefined): number {
  if (!value) return -1;
  const raw = value.startsWith('lua:') ? value.slice(4) : value;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : -1;
}

function parseExplicitSlotValue(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  if (raw === '-1' || raw === 'lua:-1') return -1;
  const n = parseLegacyId(raw);
  return n >= 0 ? n : undefined;
}

function slotKeyOf(sceneId: string, eventIndex: number, slot: SlotIndex): string {
  return `${sceneId}:${eventIndex}:${slot}`;
}

function isPureTrigger(scene: SceneDef, eventIndex: number): boolean {
  if (scene.npcs.some((n) => n.eventIndex === eventIndex)) return false;
  if (scene.chests.some((c) => c.eventIndex === eventIndex)) return false;
  return scene.triggers.some((t) => t.eventIndex === eventIndex);
}

function getSlotDefaultId(scene: SceneDef | undefined, eventIndex: number, slot: SlotIndex): number {
  if (!scene) return -1;
  const npc = scene.npcs.find((n) => n.eventIndex === eventIndex);
  const chest = scene.chests.find((c) => c.eventIndex === eventIndex);
  const trigger = scene.triggers.find((t) => t.eventIndex === eventIndex);
  if (slot === 0) return parseLegacyId(npc?.eventId ?? chest?.eventId);
  if (slot === 1) return parseLegacyId(npc?.useItemEventId ?? chest?.useItemEventId);
  return parseLegacyId(npc?.enterEventId ?? chest?.enterEventId ?? trigger?.eventId);
}

function getLeaveEventScriptId(leaveEventId: string | undefined): number {
  if (!leaveEventId) return -1;
  const raw = leaveEventId.startsWith('lua:') ? leaveEventId.slice(4) : leaveEventId;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : -1;
}

function buildScriptAdd3Graph(mod: RepairableMod): ScriptAdd3Graph {
  const scriptsRec = mod.scripts!;
  const cached = graphCache.get(scriptsRec);
  if (cached) return cached;

  const scripts = new Map<number, ParsedScript>();
  const scriptExists = new Set<number>();

  const add3Re = /(?:ctx\.add3EventNum|Add3EventNum)\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/g;
  const modRe = /(?:ctx\.modifyEvent|ModifyEvent)\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*-?\d+\s*,\s*-?\d+\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\b/g;
  const joinRe = /(?:ctx\.join|Join)\(\s*(\d+)\s*\)/g;

  for (const [key, code] of Object.entries(scriptsRec)) {
    const m = /^events\/(\d+)$/.exec(key);
    if (!m || typeof code !== 'string') continue;
    const id = Number(m[1]);
    scriptExists.add(id);

    const add3: ParsedAdd3[] = [];
    for (const am of code.matchAll(add3Re)) {
      add3.push({
        sc: Number(am[1]),
        idx: Number(am[2]),
        v: [Number(am[3]), Number(am[4]), Number(am[5])],
      });
    }

    const mods: ParsedMod[] = [];
    for (const mm of code.matchAll(modRe)) {
      mods.push({
        sc: Number(mm[1]),
        idx: Number(mm[2]),
        ev: [Number(mm[3]), Number(mm[4]), Number(mm[5])],
      });
    }

    const joins: number[] = [];
    for (const jm of code.matchAll(joinRe)) {
      joins.push(Number(jm[1]));
    }

    scripts.set(id, { id, add3, mods, joins });
  }

  const leaveByRole = new Map<number, number>();
  for (const ch of mod.characters ?? []) {
    const roleId = Number(ch.id);
    const leaveId = getLeaveEventScriptId(ch.leaveEventId);
    if (Number.isInteger(roleId) && roleId >= 0 && leaveId >= 0) {
      leaveByRole.set(roleId, leaveId);
    }
  }

  const slotInitial = new Map<string, number>();
  const scriptSlots = new Map<number, Set<string>>();
  const pureTriggerIds = new Set<string>();

  const attach = (evId: number, sc: string, idx: number, slot: SlotIndex): boolean => {
    if (evId < 0) return false;
    const k = slotKeyOf(sc, idx, slot);
    let set = scriptSlots.get(evId);
    if (!set) {
      set = new Set();
      scriptSlots.set(evId, set);
    }
    if (set.has(k)) return false;
    set.add(k);
    return true;
  };

  for (const scene of mod.scenes) {
    const sc = scene.id;
    for (const n of scene.npcs) {
      if (n.eventIndex === undefined) continue;
      const i = parseLegacyId(n.eventId);
      const u = parseLegacyId(n.useItemEventId);
      const e = parseLegacyId(n.enterEventId);
      slotInitial.set(slotKeyOf(sc, n.eventIndex, 0), i);
      slotInitial.set(slotKeyOf(sc, n.eventIndex, 1), u);
      slotInitial.set(slotKeyOf(sc, n.eventIndex, 2), e);
      attach(i, sc, n.eventIndex, 0);
      attach(u, sc, n.eventIndex, 1);
      attach(e, sc, n.eventIndex, 2);
    }
    for (const c of scene.chests) {
      if (c.eventIndex === undefined) continue;
      const i = parseLegacyId(c.eventId);
      const u = parseLegacyId(c.useItemEventId);
      const e = parseLegacyId(c.enterEventId);
      slotInitial.set(slotKeyOf(sc, c.eventIndex, 0), i);
      slotInitial.set(slotKeyOf(sc, c.eventIndex, 1), u);
      slotInitial.set(slotKeyOf(sc, c.eventIndex, 2), e);
      attach(i, sc, c.eventIndex, 0);
      attach(u, sc, c.eventIndex, 1);
      attach(e, sc, c.eventIndex, 2);
    }
    for (const t of scene.triggers) {
      if (t.eventIndex === undefined) continue;
      const e = parseLegacyId(t.eventId);
      slotInitial.set(slotKeyOf(sc, t.eventIndex, 2), e);
      attach(e, sc, t.eventIndex, 2);
      if (isPureTrigger(scene, t.eventIndex)) {
        pureTriggerIds.add(`${sc}:${t.eventIndex}`);
      }
    }
  }

  // Fixed-point propagate dynamic script attachments via modifyEvent.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [sid, scObj] of scripts) {
      const owners = scriptSlots.get(sid);
      for (const m of scObj.mods) {
        if (m.sc >= 0 && m.idx >= 0) {
          for (const slot of [0, 1, 2] as const) {
            if (m.ev[slot] >= 0 && attach(m.ev[slot], String(m.sc), m.idx, slot)) {
              changed = true;
            }
          }
        } else if (m.sc === -2 && owners) {
          for (const ok of owners) {
            const parts = ok.split(':');
            const osc = parts[0];
            const oidx = Number(parts[1]);
            const tidx = m.idx === -2 ? oidx : m.idx;
            if (tidx < 0) continue;
            for (const slot of [0, 1, 2] as const) {
              if (m.ev[slot] >= 0 && attach(m.ev[slot], osc, tidx, slot)) {
                changed = true;
              }
            }
          }
        }
      }
    }
  }

  // Track every script that writes to a given slot (sc:idx:slot -> Array<{ byScript, toEv }>).
  const slotWriters = new Map<string, Array<{ byScript: number; toEv: number }>>();
  const recordWriter = (k: string, byScript: number, toEv: number) => {
    let arr = slotWriters.get(k);
    if (!arr) {
      arr = [];
      slotWriters.set(k, arr);
    }
    arr.push({ byScript, toEv });
  };

  for (const [sid, scObj] of scripts) {
    const owners = scriptSlots.get(sid);
    for (const m of scObj.mods) {
      if (m.sc >= 0 && m.idx >= 0) {
        for (const slot of [0, 1, 2] as const) {
          if (m.ev[slot] !== -2) {
            recordWriter(slotKeyOf(String(m.sc), m.idx, slot), sid, m.ev[slot]);
          }
        }
      } else if (m.sc === -2 && owners) {
        const seen = new Set<string>();
        for (const ok of owners) {
          const parts = ok.split(':');
          const osc = parts[0];
          const oidx = Number(parts[1]);
          const tidx = m.idx === -2 ? oidx : m.idx;
          if (tidx < 0) continue;
          for (const slot of [0, 1, 2] as const) {
            const toEv = m.ev[slot];
            if (toEv === -2) continue;
            const tk = slotKeyOf(osc, tidx, slot);
            const dedupe = `${tk}>${toEv}`;
            if (seen.has(dedupe)) continue;
            seen.add(dedupe);
            recordWriter(tk, sid, toEv);
          }
        }
      }
    }
  }

  // Helper: extract all modifyEvent targets written by script `scriptId` for a specific slot.
  const getScriptWritesForSlot = (
    scriptId: number,
    targetSceneId: string,
    targetEventIndex: number,
    targetSlot: SlotIndex
  ): number[] => {
    const scObj = scripts.get(scriptId);
    if (!scObj) return [];
    const results: number[] = [];
    for (const m of scObj.mods) {
      const toEv = m.ev[targetSlot];
      if (toEv === -2) continue;
      if (m.sc >= 0 && m.idx >= 0) {
        if (String(m.sc) === targetSceneId && m.idx === targetEventIndex) {
          results.push(toEv);
        }
      } else if (m.sc === -2) {
        const owners = scriptSlots.get(scriptId);
        if (!owners) continue;
        for (const ok of owners) {
          const parts = ok.split(':');
          const osc = parts[0];
          const oidx = Number(parts[1]);
          const tidx = m.idx === -2 ? oidx : m.idx;
          if (osc === targetSceneId && tidx === targetEventIndex) {
            results.push(toEv);
            break;
          }
        }
      }
    }
    return results;
  };

  const sources: Add3SourceEntry[] = [];

  for (const [sid, scObj] of scripts) {
    const deltas: Add3SourceEntry['deltas'] = [];
    for (const a of scObj.add3) {
      for (const slot of [0, 1, 2] as const) {
        if (a.v[slot] > 0) {
          deltas.push({ sc: a.sc, idx: a.idx, slot, delta: a.v[slot] });
        }
      }
    }
    if (deltas.length === 0) continue;

    const owners = scriptSlots.get(sid);
    if (!owners || owners.size === 0) continue;

    const ownerScenes = new Set<string>();
    const selfChecks: Add3SourceEntry['selfChecks'] = [];

    for (const ok of owners) {
      const parts = ok.split(':');
      const osc = parts[0];
      const oidx = Number(parts[1]);
      const oslot = Number(parts[2]) as SlotIndex;
      ownerScenes.add(osc);

      // Collect direct self-transition targets written by S onto its own slot `ok`.
      const initialNext = new Set<number>();
      for (const toEv of getScriptWritesForSlot(sid, osc, oidx, oslot)) {
        if (toEv !== sid && toEv !== -2) {
          initialNext.add(toEv);
        }
      }
      if (initialNext.size === 0) continue;

      // BFS forward through post-completion scripts (including leaveEventId scripts triggered by join()).
      const postStates = new Set<number>();
      const postScripts = new Set<number>();
      const queue: number[] = [];

      for (const ev of initialNext) {
        if (!postStates.has(ev)) {
          postStates.add(ev);
          if (ev >= 0) queue.push(ev);
        }
      }

      while (queue.length > 0) {
        const curEv = queue.shift()!;
        if (postScripts.has(curEv)) continue;
        postScripts.add(curEv);

        const nextTargets = getScriptWritesForSlot(curEv, osc, oidx, oslot);
        for (const nxt of nextTargets) {
          if (!postStates.has(nxt)) {
            postStates.add(nxt);
            if (nxt >= 0) queue.push(nxt);
          }
        }

        const curScript = scripts.get(curEv);
        if (curScript) {
          for (const roleId of curScript.joins) {
            const leaveEv = leaveByRole.get(roleId);
            if (leaveEv === undefined) continue;
            if (!postScripts.has(leaveEv)) {
              queue.push(leaveEv);
            }
          }
        }
      }

      // Exclude the source script itself, initial slot value, and any value written by unrelated scripts.
      postStates.delete(sid);
      const initVal = slotInitial.get(ok);
      if (initVal !== undefined && initVal >= 0) {
        postStates.delete(initVal);
      }

      const writers = slotWriters.get(ok) ?? [];
      for (const w of writers) {
        if (w.byScript === sid || postScripts.has(w.byScript)) continue;
        postStates.delete(w.toEv);
      }

      if (postStates.size > 0) {
        selfChecks.push({ sceneId: osc, eventIndex: oidx, slot: oslot, postStates });
      }
    }

    // Only keep sources that have at least one unambiguous self-modification check.
    if (selfChecks.length === 0) continue;

    // Verify every owner slot that S directly modifies yielded a non-empty postStates set.
    let allModdedSlotsValid = true;
    for (const ok of owners) {
      const parts = ok.split(':');
      const osc = parts[0];
      const oidx = Number(parts[1]);
      const oslot = Number(parts[2]) as SlotIndex;
      const directWrites = getScriptWritesForSlot(sid, osc, oidx, oslot).filter(
        (toEv) => toEv !== sid && toEv !== -2
      );
      if (directWrites.length > 0) {
        if (!selfChecks.some((c) => c.sceneId === osc && c.eventIndex === oidx && c.slot === oslot)) {
          allModdedSlotsValid = false;
          break;
        }
      }
    }
    if (!allModdedSlotsValid) continue;

    sources.push({ scriptId: sid, ownerScenes, selfChecks, deltas });
  }

  const graph: ScriptAdd3Graph = { sources, slotInitial, pureTriggerIds, scriptExists };
  graphCache.set(scriptsRec, graph);
  return graph;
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
    if (!isPureTrigger(scene, idx)) continue;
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

/**
 * Repairs legacy save state across both pre-2.0.3 (dropped `v2`/`v3` in `add3EventNum`) and
 * 2.0.3–2.0.7 (re-based trigger enter counters from -1) engines.
 *
 * Phase 1 runs the existing pure-trigger re-base repair.
 * Phase 2 reconciles every `add3EventNum` prerequisite chain generically from `mod.scenes` +
 * `mod.scripts` + `mod.characters` (no hardcoded scene or event IDs): if a source script's own
 * post-completion state is present in `eventOverrides`, its positive `add3EventNum` deltas are
 * ensured to be reflected in the target slot or remote counter.
 */
export function repairLegacyEventState(
  mod: RepairableMod,
  eventOverrides: Record<string, Override> | undefined,
  eventCounters: Record<string, number> | undefined
): {
  eventOverrides: Record<string, Override>;
  eventCounters: Record<string, number>;
} {
  const baseOverrides = repairLegacyTriggerOverrides(mod, eventOverrides);
  const baseCounters = eventCounters ?? {};
  if (!mod.scripts) {
    return { eventOverrides: baseOverrides, eventCounters: baseCounters };
  }

  const graph = buildScriptAdd3Graph(mod);
  if (graph.sources.length === 0) {
    return { eventOverrides: baseOverrides, eventCounters: baseCounters };
  }

  // Accumulate completed deltas per target (sceneId:eventIndex:slot), distinguishing local vs remote.
  const localCompleted = new Map<string, number>();
  const remoteCompleted = new Map<string, number>();

  for (const src of graph.sources) {
    // Source script is considered completed iff ALL of its self-modified slots hold a disjoint postState.
    let completed = true;
    for (const check of src.selfChecks) {
      const ov = baseOverrides[`${check.sceneId}:${check.eventIndex}`];
      const field = SLOT_FIELDS[check.slot];
      const explicitVal = parseExplicitSlotValue(ov?.[field]);
      if (explicitVal === undefined || !check.postStates.has(explicitVal)) {
        completed = false;
        break;
      }
    }
    if (!completed) continue;

    for (const d of src.deltas) {
      if (d.sc === -2) {
        for (const osc of src.ownerScenes) {
          const k = slotKeyOf(osc, d.idx, d.slot);
          localCompleted.set(k, (localCompleted.get(k) ?? 0) + d.delta);
        }
      } else if (d.sc >= 0 && d.idx >= 0) {
        const k = slotKeyOf(String(d.sc), d.idx, d.slot);
        remoteCompleted.set(k, (remoteCompleted.get(k) ?? 0) + d.delta);
      }
    }
  }

  let nextOverrides: Record<string, Override> | null = null;
  let nextCounters: Record<string, number> | null = null;

  // Apply local (sc === -2) delta reconciliation to eventOverrides.
  for (const [key, completedDelta] of localCompleted) {
    const parts = key.split(':');
    const sceneId = parts[0];
    const eventIndex = Number(parts[1]);
    const slot = Number(parts[2]) as SlotIndex;
    const scene = mod.scenes.find((s) => s.id === sceneId);
    const base = getSlotDefaultId(scene, eventIndex, slot);
    if (base < 0) continue;

    const ovKey = `${sceneId}:${eventIndex}`;
    const curOv = (nextOverrides ?? baseOverrides)[ovKey];
    const field = SLOT_FIELDS[slot];
    const explicitVal = parseExplicitSlotValue(curOv?.[field]);
    // Already explicitly cleared (e.g. consumer script already ran).
    if (explicitVal === -1) continue;

    const expected = base + completedDelta;
    if (!graph.scriptExists.has(expected)) continue;

    const currentEffective = explicitVal !== undefined ? explicitVal : base;
    if (currentEffective >= expected) continue;

    nextOverrides ??= { ...baseOverrides };
    const updated: Override = { ...curOv, [field]: `lua:${expected}` };

    if (slot === 2 && graph.pureTriggerIds.has(ovKey)) {
      const trig = scene?.triggers.find((t) => t.eventIndex === eventIndex);
      if (trig?.eventId && updated.interactiveEventId === trig.eventId) {
        updated.interactiveEventId = '-1';
      }
    }
    nextOverrides[ovKey] = updated;
  }

  // Apply remote (sc >= 0) delta reconciliation to eventCounters.
  for (const [key, completedDelta] of remoteCompleted) {
    const parts = key.split(':');
    const sceneId = parts[0];
    const eventIndex = Number(parts[1]);
    const slot = Number(parts[2]) as SlotIndex;
    const ovKey = `${sceneId}:${eventIndex}`;
    const curOv = (nextOverrides ?? baseOverrides)[ovKey];
    const field = SLOT_FIELDS[slot];
    // If consumer script already overrode this slot (e.g. cleared to -1 or moved to a later event), skip.
    if (parseExplicitSlotValue(curOv?.[field]) !== undefined) continue;

    const curCounter = (nextCounters ?? baseCounters)[key] ?? 0;
    if (curCounter < completedDelta) {
      nextCounters ??= { ...baseCounters };
      nextCounters[key] = completedDelta;
    }
    if (slot === 0) {
      const curAlias = (nextCounters ?? baseCounters)[ovKey] ?? 0;
      if (curAlias < completedDelta) {
        nextCounters ??= { ...baseCounters };
        nextCounters[ovKey] = completedDelta;
      }
    }
  }

  return {
    eventOverrides: nextOverrides ?? baseOverrides,
    eventCounters: nextCounters ?? baseCounters,
  };
}

/**
 * Event-slot triggers (`trig.eventIndex !== undefined`) belong to mutable scene slots controlled by
 * `ModifyEvent` / `Add3EventNum` and must never stay permanently blocked by `triggeredOnce`.
 */
export function pruneSlotTriggeredOnce(
  mod: Pick<RepairableMod, 'scenes'>,
  triggeredOnce: string[] | undefined
): string[] {
  if (!triggeredOnce?.length) return [];
  const slotTriggerIds = new Set<string>();
  for (const scene of mod.scenes) {
    for (const trig of scene.triggers) {
      if (trig.eventIndex !== undefined) slotTriggerIds.add(trig.id);
    }
  }
  if (slotTriggerIds.size === 0) return triggeredOnce;
  const pruned = triggeredOnce.filter((id) => !slotTriggerIds.has(id));
  return pruned.length === triggeredOnce.length ? triggeredOnce : pruned;
}

/**
 * Finds the roaming merchant event ID (e.g. `lua:938`): the script that invokes `WeiShop` /
 * `weiShop` without calling `ModifyEvent` / `modifyEvent`. Falls back to `'lua:938'`.
 */
export function resolveRoamingMerchantEventId(
  mod: Pick<RepairableMod, 'scripts'>
): string {
  const fromScripts = Object.entries(mod.scripts ?? {})
    .filter(([, code]) => /\bweiShop\s*\(/i.test(code) && !/\bmodifyEvent\s*\(/i.test(code))
    .map(([key]) => {
      const bare = key.replace(/^events\//, '');
      return bare.startsWith('lua:') || bare.startsWith('ts:') ? bare : `lua:${bare}`;
    });
  if (fromScripts.length === 1) return fromScripts[0];

  return 'lua:938';
}

function isObjectVisibleInScene(
  sceneId: string,
  npc: SceneDef['npcs'][number],
  sceneObjectStates: Record<string, boolean>,
  ov: Override | undefined
): boolean {
  if (ov?.visible === false) return false;
  if (ov?.visible === true) return true;
  const paths = npc.targetNodePaths ?? [];
  if (paths.length > 0) {
    const prefix = `${sceneId}:`;
    let anySelfState: boolean | undefined;
    let blockedByAncestor = false;
    for (const rawPath of paths) {
      const cleanPath = normalizeLegacyUnityPath(rawPath.replace(/^Level\//, ''));
      let selfState: boolean | undefined;
      for (const k of [`${prefix}${rawPath}`, `${prefix}${cleanPath}`, `${prefix}Level/${cleanPath}`]) {
        if (k in sceneObjectStates) selfState = sceneObjectStates[k];
      }
      let ancFalse = false;
      for (const [fullKey, val] of Object.entries(sceneObjectStates)) {
        if (!fullKey.startsWith(prefix)) continue;
        const storedTarget = normalizeLegacyUnityPath(fullKey.slice(prefix.length).replace(/^Level\//, ''));
        if (isSelfUnityNodePath(cleanPath, storedTarget)) {
          if (selfState === undefined) selfState = val;
        } else if (isAncestorUnityNodePath(cleanPath, storedTarget) && val === false) {
          ancFalse = true;
        }
      }
      if (ancFalse) blockedByAncestor = true;
      else if (selfState !== undefined) anySelfState = selfState;
    }
    if (blockedByAncestor && anySelfState === undefined) return false;
    if (anySelfState !== undefined) return anySelfState;
    if (blockedByAncestor) return false;
  }
  return !npc.hiddenByDefault;
}

/**
 * Repairs legacy saves where a roaming shopkeeper (e.g. 韦小宝) is visible in a shop scene but
 * carries a stale `interactiveEventId: '-1'` override (or unpatched empty `npc.eventId`).
 */
export function repairRoamingShopKeepers(
  mod: Pick<RepairableMod, 'scenes' | 'shops' | 'scripts'>,
  sceneObjectStates: Record<string, boolean> | undefined,
  eventOverrides: Record<string, Override> | undefined,
  hiddenEntities: string[] | undefined
): {
  eventOverrides: Record<string, Override>;
  hiddenEntities: string[];
} {
  const states = sceneObjectStates ?? {};
  const overrides = eventOverrides ?? {};
  const hiddenList = hiddenEntities ?? [];
  const shops = mod.shops ?? [];
  if (!shops.length) {
    return { eventOverrides: overrides, hiddenEntities: hiddenList };
  }
  const merchantEventId = resolveRoamingMerchantEventId(mod);
  let nextOverrides: Record<string, Override> | null = null;
  let nextHiddenSet: Set<string> | null = null;

  for (const shop of shops) {
    const slot = Number(shop.triggerEventId);
    if (shop.triggerEventId === undefined || !Number.isInteger(slot) || slot < 0) continue;
    const scene = mod.scenes.find((s) => s.id === shop.id);
    const npc = scene?.npcs.find((n) => n.eventIndex === slot);
    if (!scene || !npc) continue;
    const ovKey = `${scene.id}:${slot}`;
    const curOv = (nextOverrides ?? overrides)[ovKey];
    if (!isObjectVisibleInScene(scene.id, npc, states, curOv)) continue;
    const effInter = curOv?.interactiveEventId ?? npc.eventId;
    if (effInter && effInter !== '-1' && effInter !== 'lua:-1') continue;

    nextOverrides ??= { ...overrides };
    nextOverrides[ovKey] = {
      ...curOv,
      interactiveEventId: merchantEventId,
      useItemEventId: '-1',
      enterEventId: '-1',
    };
    if (hiddenList.includes(npc.id)) {
      nextHiddenSet ??= new Set(hiddenList);
      nextHiddenSet.delete(npc.id);
    }
  }

  return {
    eventOverrides: nextOverrides ?? overrides,
    hiddenEntities: nextHiddenSet ? Array.from(nextHiddenSet) : hiddenList,
  };
}
