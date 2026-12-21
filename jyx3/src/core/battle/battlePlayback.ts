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
    return { start: Math.round(start * scale), cast: Math.round((start + move) * scale),
      end: Math.round(next * scale) };
  });
}

/** Validate a bounded, serializable action stream before entering the store's timed playback.
 * Never trust an externally supplied session id, status, asset URL or timer. */
export function validBattlePlayback(data: BattlePlayback, characterIds: ReadonlySet<string>): boolean {
  const grid = data?.initial?.grid;
  const units = data?.initial?.units;
  if (!grid || !Number.isInteger(grid.cols) || !Number.isInteger(grid.rows) ||
    grid.cols < 1 || grid.rows < 1 || grid.cols * grid.rows > 16384 ||
    ![grid.originX, grid.originZ, grid.cellSize].every(Number.isFinite) || grid.cellSize <= 0 ||
    !Array.isArray(units) || units.length < 2 || units.length > 64 ||
    !Array.isArray(data.frames) || !data.frames.length || data.frames.length > 512 ||
    (data.outcome !== 'victory' && data.outcome !== 'defeat')) return false;

  const cell = (p: GridCoord) => Number.isInteger(p?.col) && Number.isInteger(p?.row)
    && p.col >= 0 && p.col < grid.cols && p.row >= 0 && p.row < grid.rows;
  const cells = (ps: GridCoord[]) => Array.isArray(ps) && ps.length <= 512 && ps.every(cell);
  const ids = new Set<string>();
  for (const u of units) {
    if (!u?.unitId || typeof u.unitId !== 'string' || ids.has(u.unitId) || !characterIds.has(u.role?.characterId) ||
      !['player', 'enemy'].includes(u.team) || !cell(u) || !Array.isArray(u.role.skills) ||
      ![u.role.hp, u.role.maxHp, u.role.mp, u.role.tili, u.facingRotY].every(Number.isFinite)) return false;
    ids.add(u.unitId);
  }
  return units.some((u) => u.team === 'player') && units.some((u) => u.team === 'enemy') &&
    Array.isArray(data.initial.turnOrder) && data.initial.turnOrder.length > 0 &&
    data.initial.turnOrder.length <= units.length && data.initial.turnOrder.every((id) => ids.has(id)) &&
    data.frames.every((f) => f && ids.has(f.actor) && Number.isInteger(f.round) && f.round >= 1 &&
      (!f.path || cells(f.path)) &&
      (!f.cast || (typeof f.cast.style === 'string' && cell(f.cast.from) && cells(f.cast.cells))) &&
      Array.isArray(f.popups) && f.popups.length <= 256 &&
      f.popups.every((p) => cell(p) && typeof p.text === 'string' && p.text.length <= 256) &&
      Array.isArray(f.updates) && f.updates.length <= units.length &&
      f.updates.every((u) => cell(u) && ids.has(u.id) && typeof u.alive === 'boolean' &&
        [u.hp, u.mp, u.tili, u.facing].every(Number.isFinite)));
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
