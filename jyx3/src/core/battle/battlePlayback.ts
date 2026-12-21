import { z } from 'zod';
import { BattleGridConfigSchema } from '../schema/modSchema';
import { RoleInstanceSchema, RoleSkillInstanceSchema } from '../schema/saveSchema';
import type { BattlePlayback } from '../../sdk/story';
import type { BattleState, GridCoord } from './battleEngine';

/** Absolute offsets keep both viewers aligned even on a throttled tab. Scale a long
 * recording as a whole so its last action gets the same treatment as its first. */
export function playbackTimeline(actions: { move: number; duration: number }[], maxDurationMs?: number) {
  const intro = 750, outro = 650;
  const cap = Math.max(1000, Math.min(600000, Number(maxDurationMs) || 600000));
  const total = actions.reduce((t, a) => t + a.move + a.duration, intro + outro);
  const scale = Math.min(1, cap / total);
  let next = intro;
  return actions.map(({ move, duration }, i) => {
    const start = next;
    next += move + duration + (i === actions.length - 1 ? outro : 0);
    return { scale, start: Math.round(start * scale), cast: Math.round((start + move) * scale),
      end: Math.round(next * scale) };
  });
}

const id = z.string().min(1).max(256);
const coord = z.object({ col: z.number().int().nonnegative(), row: z.number().int().nonnegative() });
const cells = z.array(coord).max(512);
const vitals = { hp: z.number().nonnegative(), mp: z.number().nonnegative(), tili: z.number().nonnegative() };
const playbackSchema = z.object({
  speed: z.number().positive().optional(),
  elapsedMs: z.number().nonnegative().optional(),
  maxDurationMs: z.number().positive().optional(),
  outcome: z.enum(['victory', 'defeat']),
  initial: z.object({
    // Maps created from battle boxes can extend beyond the editor's 64-cell limit.
    grid: BattleGridConfigSchema.extend({
      cols: z.number().int().positive(), rows: z.number().int().positive(),
      originX: z.number(), originZ: z.number(), cellSize: z.number().positive(),
    }),
    units: z.array(coord.extend({
      unitId: id, team: z.enum(['player', 'enemy']), alive: z.boolean(), facingRotY: z.number(),
      hasMoved: z.boolean(), hasActed: z.boolean(),
      role: RoleInstanceSchema.extend({ skills: z.array(RoleSkillInstanceSchema).max(256) }),
    })).min(2).max(64),
    turnOrder: z.array(id).min(1).max(64),
  }),
  frames: z.array(z.object({
    actor: id, round: z.number().int().positive(), path: cells.optional(),
    cast: z.object({ skillId: id.optional(), style: id, from: coord, cells }).optional(),
    popups: z.array(coord.extend({
      id, text: z.string().max(256), tone: z.enum(['damage', 'heal', 'poison', 'info', 'hurt', 'mp', 'item']),
    })).max(256),
    updates: z.array(coord.extend({ id, facing: z.number(), alive: z.boolean(), ...vitals })).max(64),
  })).min(1).max(512),
});

/** Parse once before yielding to the renderer. The store owns only bounded copies of
 * playback fields. Omit caller-supplied sessions, hooks, inventory, and unknown properties. */
export function parseBattlePlayback(raw: unknown, characterIds: ReadonlySet<string>): BattlePlayback | null {
  const parsed = playbackSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { initial: { grid, units, turnOrder }, frames } = parsed.data;
  const area = grid.cols * grid.rows;
  if (area > 16384 || Object.keys(grid.cells).length > area ||
      Object.keys(grid.worldCells ?? {}).length > area) return null;
  const cell = (p: GridCoord) => p.col < grid.cols && p.row < grid.rows;
  const ids = new Set(units.map(u => u.unitId));
  if (ids.size !== units.length || !units.some(u => u.team === 'player') || !units.some(u => u.team === 'enemy') ||
      !units.every(u => characterIds.has(u.role.characterId) && cell(u)) ||
      new Set(turnOrder).size !== turnOrder.length || !turnOrder.every(unit => ids.has(unit))) return null;
  for (const f of frames) {
    if (!ids.has(f.actor) || (f.path && !f.path.every(cell)) ||
        (f.cast && (!cell(f.cast.from) || !f.cast.cells.every(cell))) ||
        !f.popups.every(cell) || f.updates.length > units.length ||
        !f.updates.every(u => ids.has(u.id) && cell(u))) return null;
  }
  return parsed.data;
}

export function validBattlePlayback(data: BattlePlayback, characterIds: ReadonlySet<string>): boolean {
  return !!parseBattlePlayback(data, characterIds);
}

export function scalePlaybackTiming(
  timing: { behitDelayMs: number; durationMs: number; skillNameDelayMs: number; speedFactor: number },
  scale: number, lateMs: number
) {
  const delay = (ms: number) => Math.max(0, Math.round(ms * scale - lateMs));
  const durationMs = Math.max(1, delay(timing.durationMs));
  return {
    speedFactor: timing.speedFactor * scale,
    durationMs,
    behitDelayMs: Math.min(durationMs - 1, delay(timing.behitDelayMs)),
    skillNameDelayMs: Math.min(durationMs - 1, delay(timing.skillNameDelayMs)),
  };
}

export function movePlaybackActor(state: BattleState, frame: BattlePlayback['frames'][number]): BattleState {
  const end = frame.path?.at(-1);
  return {
    ...state, round: frame.round, turnSeq: (state.turnSeq ?? 0) + 1,
    turnOrder: [frame.actor, ...state.turnOrder.filter((id) => id !== frame.actor)],
    activeUnitIndex: 0, lastPopups: [],
    units: !end ? state.units : state.units.map((u) => u.unitId === frame.actor ? { ...u, col: end.col, row: end.row } : u),
  };
}

export function applyPlaybackFrame(state: BattleState, frame: BattlePlayback['frames'][number]): BattleState {
  return {
    ...state, lastPopups: frame.popups,
    units: state.units.map((u) => {
      const patch = frame.updates.find((p) => p.id === u.unitId);
      if (!patch) return u;
      const { col, row, facing, hp, mp, tili, alive } = patch;
      return { ...u, col, row, facingRotY: facing, alive, role: { ...u.role, hp, mp, tili } };
    }),
  };
}
