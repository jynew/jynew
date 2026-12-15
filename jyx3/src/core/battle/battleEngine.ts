import {
  applyExpAndLevelUp,
  addInventoryItem,
  buildItemMap,
  createRoleInstance,
  getEffectiveStats,
  removeInventoryItem,
} from '../rpg/roleLogic';
import type {
  BattleDef,
  BattleGridConfig,
  ModPackage,
  SkillDef,
} from '../schema/modSchema';
import type { InventoryEntry, RoleInstance } from '../schema/saveSchema';

export interface GridCoord {
  col: number;
  row: number;
}

export interface BattleUnit {
  unitId: string;
  team: 'player' | 'enemy';
  role: RoleInstance;
  col: number;
  row: number;
  hasMoved: boolean;
  hasActed: boolean;
  alive: boolean;
  facingRotY: number;
  turnStartPos?: GridCoord;
  hasDeferred?: boolean;
  expGot?: number;
}

export interface CombatPopup {
  id: string;
  col: number;
  row: number;
  text: string;
  tone: 'damage' | 'heal' | 'poison' | 'info';
}

export interface BattleState {
  battleId: string;
  battleName: string;
  sceneId: string;
  canRetreat: boolean;
  round: number;
  grid: BattleGridConfig;
  units: BattleUnit[];
  turnOrder: string[];
  activeUnitIndex: number;
  status: 'ongoing' | 'victory' | 'defeat' | 'retreated';
  logs: string[];
  lastPopups: CombatPopup[];
}

export interface BattleMetaGridSource {
  battleCells?: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  battleSpawns?: Array<{ name: string; x: number; y: number; z: number }>;
}

export interface ActionResult {
  state: BattleState;
  ok: boolean;
  reason?: string;
  path?: GridCoord[];
  affectedCells?: GridCoord[];
  hitUnitIds?: string[];
  killedUnitIds?: string[];
  extraCast?: { skillId: string; targetPos: GridCoord };
  castVfx?: {
    style: SkillDef['vfxStyle'] | string;
    skillName?: string;
    from: GridCoord;
    to: GridCoord;
    cells: GridCoord[];
  };
}

export function gridKey(col: number, row: number): string {
  return `${col},${row}`;
}

export function isInsideGrid(grid: BattleGridConfig, c: GridCoord): boolean {
  return c.col >= 0 && c.col < grid.cols && c.row >= 0 && c.row < grid.rows;
}

export function manhattan(a: GridCoord, b: GridCoord): number {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

export function gridToWorld(
  grid: BattleGridConfig,
  c: GridCoord
): { x: number; y: number; z: number } {
  const exact = grid.worldCells?.[gridKey(c.col, c.row)];
  if (exact) {
    return { x: exact.x, y: exact.y, z: exact.z };
  }
  return {
    x: grid.originX + (c.col + 0.5) * grid.cellSize,
    y: 0,
    z: grid.originZ + (c.row + 0.5) * grid.cellSize,
  };
}

export function worldToGrid(
  grid: BattleGridConfig,
  x: number,
  z: number
): GridCoord | null {
  if (grid.worldCells) {
    let best: GridCoord | null = null;
    let bestD2 = (grid.cellSize * 0.85) ** 2;
    for (const [k, wp] of Object.entries(grid.worldCells)) {
      const d2 = (wp.x - x) ** 2 + (wp.z - z) ** 2;
      if (d2 <= bestD2) {
        bestD2 = d2;
        const [cs, rs] = k.split(',');
        best = { col: Number(cs), row: Number(rs) };
      }
    }
    return best;
  }
  const col = Math.floor((x - grid.originX) / grid.cellSize);
  const row = Math.floor((z - grid.originZ) / grid.cellSize);
  const coord = { col, row };
  return isInsideGrid(grid, coord) ? coord : null;
}

export function isCellBlocked(grid: BattleGridConfig, c: GridCoord): boolean {
  if (!isInsideGrid(grid, c)) return true;
  const k = gridKey(c.col, c.row);
  if (grid.cells[k] === 'blocked') return true;
  if (grid.isRealBattlebox && !grid.worldCells?.[k]) return true;
  return false;
}

export function computeFacingRotY(
  grid: BattleGridConfig,
  from: GridCoord,
  to: GridCoord
): number {
  const fw = gridToWorld(grid, from);
  const tw = gridToWorld(grid, to);
  const dx = tw.x - fw.x;
  const dz = tw.z - fw.z;
  if (Math.hypot(dx, dz) < 1e-4) return 0;
  return Math.atan2(dx, dz);
}

export function buildGridFromBattleMeta(
  meta: BattleMetaGridSource
): BattleGridConfig | null {
  const rawCells = meta.battleCells;
  if (!rawCells || rawCells.length === 0) return null;

  let minGx = Infinity;
  let maxGx = -Infinity;
  let minGz = Infinity;
  let maxGz = -Infinity;
  let minX = Infinity;
  let minZ = Infinity;

  for (const c of rawCells) {
    if (c.gx < minGx) minGx = c.gx;
    if (c.gx > maxGx) maxGx = c.gx;
    if (c.gz < minGz) minGz = c.gz;
    if (c.gz > maxGz) maxGz = c.gz;
    if (c.x < minX) minX = c.x;
    if (c.z < minZ) minZ = c.z;
  }

  const cols = Math.min(64, Math.max(6, maxGx - minGx + 1));
  const rows = Math.min(64, Math.max(6, maxGz - minGz + 1));

  // Sample median cardinal distance between adjacent grid coordinates (1.0m or 1.5m)
  const rawLookup = new Map<string, { x: number; y: number; z: number }>();
  for (const c of rawCells) {
    rawLookup.set(`${c.gx},${c.gz}`, { x: c.x, y: c.y, z: c.z });
  }
  const spacings: number[] = [];
  for (const c of rawCells) {
    const right = rawLookup.get(`${c.gx + 1},${c.gz}`);
    if (right) {
      const d = Math.hypot(right.x - c.x, right.z - c.z);
      if (d >= 0.45 && d <= 4.0) spacings.push(d);
    }
    const down = rawLookup.get(`${c.gx},${c.gz + 1}`);
    if (down) {
      const d = Math.hypot(down.x - c.x, down.z - c.z);
      if (d >= 0.45 && d <= 4.0) spacings.push(d);
    }
    if (spacings.length >= 64) break;
  }
  spacings.sort((a, b) => a - b);
  const rawMedian =
    spacings.length > 0 ? spacings[Math.floor(spacings.length / 2)] : 1.0;
  const cellSize = Math.max(
    0.5,
    Math.min(4.0, Math.round(rawMedian * 20) / 20)
  );

  const worldCells: Record<string, { x: number; y: number; z: number }> = {};
  const validList: Array<{ coord: GridCoord; x: number; y: number; z: number }> = [];
  for (const c of rawCells) {
    const col = c.gx - minGx;
    const row = c.gz - minGz;
    if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
    const k = gridKey(col, row);
    if (!worldCells[k]) {
      worldCells[k] = { x: c.x, y: c.y, z: c.z };
      validList.push({ coord: { col, row }, x: c.x, y: c.y, z: c.z });
    }
  }

  const cells: Record<string, BattleGridConfig['cells'][string]> = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = gridKey(c, r);
      cells[k] = worldCells[k] ? 'walkable' : 'blocked';
    }
  }

  const usedSpawnKeys = new Set<string>();
  const nearestFreeCell = (wx: number, wy: number, wz: number): GridCoord | null => {
    let best: GridCoord | null = null;
    let bestDist = Infinity;
    for (const v of validList) {
      const k = gridKey(v.coord.col, v.coord.row);
      if (usedSpawnKeys.has(k)) continue;
      const d2 = (v.x - wx) ** 2 + (v.z - wz) ** 2 + (v.y - wy) ** 2 * 0.25;
      if (d2 < bestDist) {
        bestDist = d2;
        best = v.coord;
      }
    }
    return best;
  };

  const resolveTeamSpawns = (
    prefix: '0' | '1',
    cellKind: 'player_spawn' | 'enemy_spawn'
  ): GridCoord[] => {
    const byIndex = new Map<number, { x: number; y: number; z: number }>();
    const re = new RegExp(`^${prefix}_(\\d+)$`);
    for (const sp of meta.battleSpawns ?? []) {
      const m = re.exec(sp.name.trim());
      if (!m) continue;
      const idx = Number(m[1]);
      if (!byIndex.has(idx)) {
        byIndex.set(idx, { x: sp.x, y: sp.y, z: sp.z });
      }
    }
    const indices = Array.from(byIndex.keys()).sort((a, b) => a - b);
    const out: GridCoord[] = [];
    for (const idx of indices) {
      const sp = byIndex.get(idx)!;
      const c = nearestFreeCell(sp.x, sp.y, sp.z);
      if (c) {
        const k = gridKey(c.col, c.row);
        usedSpawnKeys.add(k);
        cells[k] = cellKind;
        out.push(c);
      }
    }
    return out;
  };

  let playerSpawnOrder = resolveTeamSpawns('0', 'player_spawn');
  let enemySpawnOrder = resolveTeamSpawns('1', 'enemy_spawn');

  // Fallback when battleSpawns is absent or incomplete on a scene
  if ((playerSpawnOrder.length === 0 || enemySpawnOrder.length === 0) && validList.length > 0) {
    const avgX = validList.reduce((s, v) => s + v.x, 0) / validList.length;
    const avgZ = validList.reduce((s, v) => s + v.z, 0) / validList.length;
    const spanX =
      Math.max(...validList.map((v) => v.x)) - Math.min(...validList.map((v) => v.x));
    const spanZ =
      Math.max(...validList.map((v) => v.z)) - Math.min(...validList.map((v) => v.z));
    const sorted = [...validList].sort((a, b) =>
      spanX >= spanZ ? a.x - b.x || a.z - b.z : a.z - b.z || a.x - b.x
    );
    const pickNearRatio = (ratio: number, count: number, kind: 'player_spawn' | 'enemy_spawn') => {
      const anchor = sorted[Math.max(0, Math.min(sorted.length - 1, Math.floor(sorted.length * ratio)))];
      const byDist = [...validList]
        .filter((v) => !usedSpawnKeys.has(gridKey(v.coord.col, v.coord.row)))
        .sort(
          (a, b) =>
            (a.x - anchor.x) ** 2 +
            (a.z - anchor.z) ** 2 -
            ((b.x - anchor.x) ** 2 + (b.z - anchor.z) ** 2)
        );
      const picked: GridCoord[] = [];
      for (const v of byDist) {
        if (picked.length >= count) break;
        const k = gridKey(v.coord.col, v.coord.row);
        usedSpawnKeys.add(k);
        cells[k] = kind;
        picked.push(v.coord);
      }
      if (picked.length === 0) {
        const fb = nearestFreeCell(avgX, anchor.y, avgZ);
        if (fb) picked.push(fb);
      }
      return picked;
    };
    if (playerSpawnOrder.length === 0) {
      playerSpawnOrder = pickNearRatio(0.22, 6, 'player_spawn');
    }
    if (enemySpawnOrder.length === 0) {
      enemySpawnOrder = pickNearRatio(0.78, 12, 'enemy_spawn');
    }
  }

  return {
    cols,
    rows,
    cellSize,
    originX: minX - cellSize * 0.5,
    originZ: minZ - cellSize * 0.5,
    cells,
    worldCells,
    isRealBattlebox: true,
    playerSpawnOrder,
    enemySpawnOrder,
  };
}

export function getUnitAt(
  units: BattleUnit[],
  c: GridCoord
): BattleUnit | undefined {
  return units.find((u) => u.alive && u.col === c.col && u.row === c.row);
}

export function getActiveUnit(state: BattleState): BattleUnit | undefined {
  const id = state.turnOrder[state.activeUnitIndex];
  return state.units.find((u) => u.unitId === id && u.alive);
}

export function getMovePoints(unit: BattleUnit, mod: ModPackage): number {
  if (unit.role.tili <= 5) return 0;
  const itemsById = buildItemMap(mod);
  const eff = getEffectiveStats(unit.role, itemsById);
  const raw = Math.floor(eff.qinggong / 15) + 1 - Math.floor(unit.role.hurt / 40);
  return Math.max(2, Math.min(8, raw));
}

export function getSkillParamsForLevel(
  skill: SkillDef,
  level: number
): { power: number; castRange: number; coverSize: number; addMp: number; killMp: number } {
  if (skill.levels && skill.levels.length > 0) {
    const idx = Math.max(0, Math.min(skill.levels.length - 1, level - 1));
    return skill.levels[idx];
  }
  return {
    power: skill.basePower + (level - 1) * skill.levelBonus,
    castRange: skill.castRange,
    coverSize: skill.coverSize,
    addMp: 0,
    killMp: 0,
  };
}

function collectSpawnCells(
  grid: BattleGridConfig,
  kind: 'player_spawn' | 'enemy_spawn'
): GridCoord[] {
  const out: GridCoord[] = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (grid.cells[gridKey(c, r)] === kind) {
        out.push({ col: c, row: r });
      }
    }
  }
  if (out.length > 0) return out;

  const colRange =
    kind === 'player_spawn'
      ? [1, 2, 3, 0]
      : [grid.cols - 2, grid.cols - 3, grid.cols - 4, grid.cols - 1];
  for (const c of colRange) {
    for (let r = Math.max(0, Math.floor(grid.rows / 2) - 2); r < grid.rows; r++) {
      const coord = { col: Math.max(0, Math.min(grid.cols - 1, c)), row: r };
      if (!isCellBlocked(grid, coord)) {
        out.push(coord);
      }
    }
  }
  return out;
}

export function createBattleState(
  battleDef: BattleDef,
  party: RoleInstance[],
  mod: ModPackage,
  battleMeta?: BattleMetaGridSource | null
): BattleState {
  const scene = mod.scenes.find((s) => s.id === battleDef.sceneId) ?? mod.scenes[0];
  const grid: BattleGridConfig =
    (battleMeta ? buildGridFromBattleMeta(battleMeta) : null) ??
    scene?.battleGrid ?? {
      cols: 12,
      rows: 10,
      cellSize: 2.2,
      originX: -12,
      originZ: -10,
      cells: {},
    };

  const playerSpawns =
    grid.playerSpawnOrder && grid.playerSpawnOrder.length > 0
      ? grid.playerSpawnOrder
      : collectSpawnCells(grid, 'player_spawn');
  const enemySpawns =
    grid.enemySpawnOrder && grid.enemySpawnOrder.length > 0
      ? grid.enemySpawnOrder
      : collectSpawnCells(grid, 'enemy_spawn');

  const occupied = new Set<string>();
  const claimFreeCell = (preferred: GridCoord[]): GridCoord => {
    for (const c of preferred) {
      const k = gridKey(c.col, c.row);
      if (!isCellBlocked(grid, c) && !occupied.has(k)) {
        occupied.add(k);
        return c;
      }
    }
    const anchor = preferred[0] ?? { col: Math.floor(grid.cols / 2), row: Math.floor(grid.rows / 2) };
    let best: GridCoord | null = null;
    let bestD = Infinity;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const cand = { col: c, row: r };
        const k = gridKey(c, r);
        if (isCellBlocked(grid, cand) || occupied.has(k)) continue;
        const d = manhattan(cand, anchor);
        if (d < bestD) {
          bestD = d;
          best = cand;
        }
      }
    }
    if (best) {
      occupied.add(gridKey(best.col, best.row));
      return best;
    }
    return anchor;
  };

  let activeParty: RoleInstance[] = [];
  if (battleDef.autoTeamMates && battleDef.autoTeamMates.length > 0) {
    for (const cid of battleDef.autoTeamMates) {
      const inParty = party.find((p) => p.characterId === cid);
      if (inParty) {
        activeParty.push(inParty);
      } else {
        const def = mod.characters.find((c) => c.id === cid);
        if (def) activeParty.push(createRoleInstance(def));
      }
    }
  }
  if (activeParty.length === 0) {
    activeParty = party.filter((p) => p.hp > 0).slice(0, battleDef.maxPartySize);
  }
  const fallbackParty = activeParty.length > 0 ? activeParty : party.slice(0, 1);

  const units: BattleUnit[] = [];
  fallbackParty.forEach((member, idx) => {
    const pos = claimFreeCell([
      ...playerSpawns.slice(idx),
      ...playerSpawns.slice(0, idx),
    ]);
    units.push({
      unitId: `player_${member.characterId}_${idx}`,
      team: 'player',
      role: {
        ...member,
        hp: Math.max(1, member.hp),
        skills: member.skills.map((s) => ({ ...s })),
      },
      col: pos.col,
      row: pos.row,
      hasMoved: false,
      hasActed: false,
      alive: true,
      facingRotY: Math.PI / 2,
    });
  });

  battleDef.enemies.forEach((slot, idx) => {
    const charDef = mod.characters.find((c) => c.id === slot.characterId);
    if (!charDef) return;
    const role = createRoleInstance(charDef);
    if (slot.levelOverride && slot.levelOverride > role.level) {
      const diff = slot.levelOverride - role.level;
      role.level = slot.levelOverride;
      role.maxHp += diff * role.hpInc;
      role.hp = role.maxHp;
      role.attack += diff * 3;
      role.defence += diff * 2;
    }
    const pos = claimFreeCell([
      ...enemySpawns.slice(idx),
      ...enemySpawns.slice(0, idx),
    ]);
    units.push({
      unitId: `enemy_${slot.characterId}_${idx}`,
      team: 'enemy',
      role,
      col: pos.col,
      row: pos.row,
      hasMoved: false,
      hasActed: false,
      alive: true,
      facingRotY: -Math.PI / 2,
    });
  });

  // 1:1 BattleManager.AddBattleRole: orient every unit toward its nearest enemy in world space
  for (const u of units) {
    const foes = units.filter((o) => o.team !== u.team);
    if (foes.length === 0) continue;
    const uw = gridToWorld(grid, { col: u.col, row: u.row });
    let nearest = foes[0];
    let bestD2 = Infinity;
    for (const f of foes) {
      const fw = gridToWorld(grid, { col: f.col, row: f.row });
      const d2 = (fw.x - uw.x) ** 2 + (fw.z - uw.z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearest = f;
      }
    }
    u.facingRotY = computeFacingRotY(
      grid,
      { col: u.col, row: u.row },
      { col: nearest.col, row: nearest.row }
    );
  }

  const turnOrder = buildTurnOrder(units, mod);
  return {
    battleId: battleDef.id,
    battleName: battleDef.name,
    sceneId: scene?.id ?? battleDef.sceneId,
    canRetreat: battleDef.canRetreat,
    round: 1,
    grid,
    units,
    turnOrder,
    activeUnitIndex: 0,
    status: 'ongoing',
    logs: [`【${battleDef.name}】开战！`],
    lastPopups: [],
  };
}

function buildTurnOrder(units: BattleUnit[], mod: ModPackage): string[] {
  const itemsById = buildItemMap(mod);
  return units
    .filter((u) => u.alive)
    .sort((a, b) => {
      const qa = getEffectiveStats(a.role, itemsById).qinggong;
      const qb = getEffectiveStats(b.role, itemsById).qinggong;
      if (qb !== qa) return qb - qa;
      return a.team === 'player' ? -1 : 1;
    })
    .map((u) => u.unitId);
}

const CARDINAL_DIRS: GridCoord[] = [
  { col: 1, row: 0 },
  { col: -1, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: -1 },
];

export function getReachableCells(
  state: BattleState,
  unitId: string,
  mod: ModPackage
): GridCoord[] {
  const unit = state.units.find((u) => u.unitId === unitId && u.alive);
  if (!unit) return [];
  const budget = getMovePoints(unit, mod);
  const visited = new Map<string, number>();
  const queue: Array<{ c: GridCoord; dist: number }> = [
    { c: { col: unit.col, row: unit.row }, dist: 0 },
  ];
  visited.set(gridKey(unit.col, unit.row), 0);
  const result: GridCoord[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.dist > 0) result.push(cur.c);
    if (cur.dist >= budget) continue;

    for (const d of CARDINAL_DIRS) {
      const next = { col: cur.c.col + d.col, row: cur.c.row + d.row };
      if (!isInsideGrid(state.grid, next)) continue;
      if (isCellBlocked(state.grid, next)) continue;
      const occupant = getUnitAt(state.units, next);
      if (occupant && occupant.unitId !== unit.unitId) continue;

      const k = gridKey(next.col, next.row);
      const nextDist = cur.dist + 1;
      const prev = visited.get(k);
      if (prev === undefined || nextDist < prev) {
        visited.set(k, nextDist);
        queue.push({ c: next, dist: nextDist });
      }
    }
  }
  return result;
}

export function findPath(
  state: BattleState,
  unitId: string,
  from: GridCoord,
  to: GridCoord
): GridCoord[] {
  if (from.col === to.col && from.row === to.row) return [from];
  const parent = new Map<string, GridCoord | null>();
  const queue: GridCoord[] = [from];
  parent.set(gridKey(from.col, from.row), null);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.col === to.col && cur.row === to.row) {
      const path: GridCoord[] = [];
      let step: GridCoord | null = cur;
      while (step) {
        path.unshift(step);
        step = parent.get(gridKey(step.col, step.row)) ?? null;
      }
      return path;
    }

    for (const d of CARDINAL_DIRS) {
      const next = { col: cur.col + d.col, row: cur.row + d.row };
      const k = gridKey(next.col, next.row);
      if (parent.has(k)) continue;
      if (!isInsideGrid(state.grid, next) || isCellBlocked(state.grid, next)) continue;
      const occ = getUnitAt(state.units, next);
      if (occ && occ.unitId !== unitId) continue;
      parent.set(k, cur);
      queue.push(next);
    }
  }
  return [from, to];
}

export function getCastableTargets(
  caster: BattleUnit,
  skill: SkillDef,
  grid: BattleGridConfig,
  skillLevel = 1
): GridCoord[] {
  const params = getSkillParamsForLevel(skill, skillLevel);
  const castRange = params.castRange;
  const lineRange = Math.max(1, castRange, params.coverSize);
  const out: GridCoord[] = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const coord = { col: c, row: r };
      if (isCellBlocked(grid, coord)) continue;
      const dist = manhattan({ col: caster.col, row: caster.row }, coord);
      if (skill.coverType === 'LINE') {
        const dc = Math.abs(c - caster.col);
        const dr = Math.abs(r - caster.row);
        if (dist >= 1 && dist <= lineRange && (dc === 0 || dr === 0)) {
          out.push(coord);
        }
      } else if (dist <= castRange) {
        out.push(coord);
      }
    }
  }
  return out;
}

export function getActionTargetableCells(
  state: BattleState,
  unitId: string,
  mode: 'use_poison' | 'heal' | 'depoison' | 'item',
  itemId?: string,
  mod?: ModPackage
): GridCoord[] {
  const active = state.units.find((u) => u.unitId === unitId && u.alive);
  if (!active) return [];
  const origin = { col: active.col, row: active.row };

  if (mode === 'use_poison') {
    return state.units
      .filter((u) => u.alive && u.team !== active.team && manhattan(origin, { col: u.col, row: u.row }) <= 4)
      .map((u) => ({ col: u.col, row: u.row }));
  }
  if (mode === 'heal' || mode === 'depoison') {
    return state.units
      .filter((u) => u.alive && u.team === active.team && manhattan(origin, { col: u.col, row: u.row }) <= 3)
      .map((u) => ({ col: u.col, row: u.row }));
  }
  const item = itemId && mod ? buildItemMap(mod).get(itemId) : undefined;
  if (item?.type === 'hidden_weapon') {
    return state.units
      .filter((u) => u.alive && u.team !== active.team && manhattan(origin, { col: u.col, row: u.row }) <= 6)
      .map((u) => ({ col: u.col, row: u.row }));
  }
  return state.units
    .filter((u) => u.alive && u.team === active.team && manhattan(origin, { col: u.col, row: u.row }) <= 1)
    .map((u) => ({ col: u.col, row: u.row }));
}

export function getAffectedCells(
  casterPos: GridCoord,
  targetPos: GridCoord,
  skill: SkillDef,
  grid: BattleGridConfig,
  skillLevel = 1
): GridCoord[] {
  const cells: GridCoord[] = [];
  const seen = new Set<string>();
  const add = (c: GridCoord) => {
    if (!isInsideGrid(grid, c)) return;
    if (grid.isRealBattlebox && isCellBlocked(grid, c)) return;
    const k = gridKey(c.col, c.row);
    if (!seen.has(k)) {
      seen.add(k);
      cells.push(c);
    }
  };

  const size = Math.max(1, getSkillParamsForLevel(skill, skillLevel).coverSize);
  switch (skill.coverType) {
    case 'POINT': {
      if (size <= 1) {
        add(targetPos);
      } else {
        const rad = size - 1;
        for (let dr = -rad; dr <= rad; dr++) {
          for (let dc = -rad; dc <= rad; dc++) {
            if (Math.abs(dc) + Math.abs(dr) <= rad) {
              add({ col: targetPos.col + dc, row: targetPos.row + dr });
            }
          }
        }
      }
      break;
    }
    case 'LINE': {
      const dc = Math.sign(targetPos.col - casterPos.col);
      const dr = Math.sign(targetPos.row - casterPos.row);
      const stepC = dc !== 0 ? dc : dr === 0 ? 1 : 0;
      const stepR = dc === 0 ? dr : 0;
      for (let i = 1; i <= size; i++) {
        add({ col: casterPos.col + stepC * i, row: casterPos.row + stepR * i });
      }
      break;
    }
    case 'CROSS': {
      add(targetPos);
      const arm = Math.max(1, size - 1);
      for (let i = 1; i <= arm; i++) {
        add({ col: targetPos.col + i, row: targetPos.row });
        add({ col: targetPos.col - i, row: targetPos.row });
        add({ col: targetPos.col, row: targetPos.row + i });
        add({ col: targetPos.col, row: targetPos.row - i });
      }
      break;
    }
    case 'RECT': {
      const half = Math.max(1, size - 1);
      for (let dr = -half; dr <= half; dr++) {
        for (let dc = -half; dc <= half; dc++) {
          add({ col: targetPos.col + dc, row: targetPos.row + dr });
        }
      }
      break;
    }
    case 'RHOMBUS': {
      const rad = Math.max(1, size);
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dc) + Math.abs(dr) <= rad) {
            add({ col: targetPos.col + dc, row: targetPos.row + dr });
          }
        }
      }
      break;
    }
  }
  return cells;
}

export function executeMove(
  state: BattleState,
  unitId: string,
  to: GridCoord,
  mod: ModPackage
): ActionResult {
  if (state.status !== 'ongoing') {
    return { state, ok: false, reason: '战斗已结束' };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: '当前并非该角色回合' };
  }
  if (active.hasMoved) {
    return { state, ok: false, reason: '本回合已移动' };
  }
  const reachable = getReachableCells(state, unitId, mod);
  if (!reachable.some((c) => c.col === to.col && c.row === to.row)) {
    return { state, ok: false, reason: '目标格子超出移动范围' };
  }

  const path = findPath(state, unitId, { col: active.col, row: active.row }, to);
  let facingRotY = computeFacingRotY(state.grid, { col: active.col, row: active.row }, to);
  // 1:1 jyx2 post-move auto-face nearest living opponent
  const foes = state.units.filter((u) => u.alive && u.team !== active.team);
  if (foes.length > 0) {
    let nearestFoe = foes[0];
    let nearestDist = manhattan(to, { col: nearestFoe.col, row: nearestFoe.row });
    for (let i = 1; i < foes.length; i++) {
      const d = manhattan(to, { col: foes[i].col, row: foes[i].row });
      if (d < nearestDist) {
        nearestDist = d;
        nearestFoe = foes[i];
      }
    }
    if (nearestFoe.col !== to.col || nearestFoe.row !== to.row) {
      facingRotY = computeFacingRotY(state.grid, to, {
        col: nearestFoe.col,
        row: nearestFoe.row,
      });
    }
  }

  const units = state.units.map((u) =>
    u.unitId === unitId
      ? {
          ...u,
          turnStartPos: u.turnStartPos ?? { col: active.col, row: active.row },
          col: to.col,
          row: to.row,
          hasMoved: true,
          facingRotY,
        }
      : u
  );

  return {
    ok: true,
    path,
    state: {
      ...state,
      units,
      lastPopups: [],
    },
  };
}

export function revertMove(state: BattleState, unitId: string): ActionResult {
  if (state.status !== 'ongoing') {
    return { state, ok: false, reason: '战斗已结束' };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: '当前并非该角色回合' };
  }
  if (!active.hasMoved || active.hasActed || !active.turnStartPos) {
    return { state, ok: false, reason: '当前无法撤回移动' };
  }
  const origin = active.turnStartPos;
  const units = state.units.map((u) =>
    u.unitId === unitId
      ? { ...u, col: origin.col, row: origin.row, hasMoved: false, turnStartPos: undefined }
      : u
  );
  return {
    ok: true,
    state: {
      ...state,
      units,
      lastPopups: [],
    },
  };
}

export function deferTurnWait(
  state: BattleState,
  unitId: string,
  mod: ModPackage
): { state: BattleState; deferred: boolean } {
  if (state.status !== 'ongoing') return { state, deferred: false };
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) return { state, deferred: false };

  const remainingAfter = state.turnOrder
    .slice(state.activeUnitIndex + 1)
    .some((id) => {
      const u = state.units.find((x) => x.unitId === id);
      return Boolean(u && u.alive);
    });

  if (!remainingAfter || active.hasDeferred) {
    return { state: advanceTurn(state, mod), deferred: false };
  }

  const nextOrder = [
    ...state.turnOrder.slice(0, state.activeUnitIndex),
    ...state.turnOrder.slice(state.activeUnitIndex + 1),
    unitId,
  ];
  const units = state.units.map((u) =>
    u.unitId === unitId
      ? {
          ...u,
          col: u.turnStartPos ? u.turnStartPos.col : u.col,
          row: u.turnStartPos ? u.turnStartPos.row : u.row,
          hasMoved: false,
          hasActed: false,
          hasDeferred: true,
          turnStartPos: undefined,
        }
      : u
  );

  let nextIdx = state.activeUnitIndex;
  while (nextIdx < nextOrder.length) {
    const cand = units.find((u) => u.unitId === nextOrder[nextIdx]);
    if (cand && cand.alive) break;
    nextIdx++;
  }
  if (nextIdx >= nextOrder.length) {
    return { state: advanceTurn(state, mod), deferred: false };
  }
  const nextActive = units.find((u) => u.unitId === nextOrder[nextIdx]);
  if (nextActive) {
    nextActive.hasMoved = false;
    nextActive.hasActed = false;
    nextActive.turnStartPos = undefined;
  }

  return {
    deferred: true,
    state: {
      ...state,
      units,
      turnOrder: nextOrder,
      activeUnitIndex: nextIdx,
      logs: [...state.logs, `${active.role.name} 暂且观望（等待延后行动）。`].slice(-40),
      lastPopups: [],
    },
  };
}

function getWeaponMasteryStat(role: RoleInstance, skill: SkillDef): number {
  switch (skill.category) {
    case 'quanzhang':
      return role.quanzhang;
    case 'yujian':
      return role.yujian;
    case 'shuadao':
      return role.shuadao;
    case 'qimen':
      return role.qimen;
    case 'anqi':
      return role.anqi;
    case 'heal':
      return role.heal;
    case 'poison':
      return role.usePoison;
    case 'neigong':
    default:
      return Math.floor((role.quanzhang + role.yujian + role.wuxuechangshi) / 3);
  }
}

export function estimateSkillDamage(
  caster: BattleUnit,
  target: BattleUnit,
  skill: SkillDef,
  skillLevel: number,
  mod: ModPackage
): number {
  const itemsById = buildItemMap(mod);
  const casterEff = getEffectiveStats(caster.role, itemsById);
  const targetEff = getEffectiveStats(target.role, itemsById);
  const params = getSkillParamsForLevel(skill, skillLevel);
  const mastery = getWeaponMasteryStat(caster.role, skill);
  const rawAttack =
    casterEff.attack * 2.1 +
    mastery * 1.35 +
    params.power * 0.45 +
    caster.role.wuxuechangshi * 0.4;
  const mitigation = targetEff.defence * 1.35 + target.role.wuxuechangshi * 0.25;
  const hurtPenalty = Math.max(0.65, 1 - caster.role.hurt * 0.003);
  return Math.max(12, Math.round((rawAttack - mitigation * 0.55) * hurtPenalty));
}

export function executeSkill(
  state: BattleState,
  unitId: string,
  skillId: string,
  targetPos: GridCoord,
  mod: ModPackage,
  rng: () => number = Math.random,
  isExtraCast = false
): ActionResult {
  if (state.status !== 'ongoing') {
    return { state, ok: false, reason: '战斗已结束' };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: '当前并非该角色回合' };
  }
  if (active.hasActed && !isExtraCast) {
    return { state, ok: false, reason: '本回合已行动' };
  }

  const skill = mod.skills.find((s) => s.id === skillId);
  if (!skill) {
    return { state, ok: false, reason: '未找到武功配置' };
  }
  const learned = active.role.skills.find((s) => s.skillId === skillId);
  if (!learned) {
    return { state, ok: false, reason: '尚未习得该武功' };
  }
  if (active.role.mp < skill.mpCost) {
    return { state, ok: false, reason: '内力不足' };
  }
  if (active.role.tili < skill.tiliCost) {
    return { state, ok: false, reason: '体力不足' };
  }

  const castable = getCastableTargets(active, skill, state.grid, learned.level);
  if (!castable.some((c) => c.col === targetPos.col && c.row === targetPos.row)) {
    return { state, ok: false, reason: '目标不在施展范围内' };
  }

  const itemsById = buildItemMap(mod);
  const affectedCells = getAffectedCells(
    { col: active.col, row: active.row },
    targetPos,
    skill,
    state.grid,
    learned.level
  );

  const units = state.units.map((u) => ({
    ...u,
    role: { ...u.role, skills: u.role.skills.map((s) => ({ ...s })) },
  }));

  const caster = units.find((u) => u.unitId === unitId)!;
  const casterEff = getEffectiveStats(caster.role, itemsById);
  const params = getSkillParamsForLevel(skill, learned.level);
  caster.role.mp = Math.max(0, caster.role.mp - skill.mpCost);
  caster.role.tili = Math.max(0, caster.role.tili - skill.tiliCost);
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(
      state.grid,
      { col: caster.col, row: caster.row },
      targetPos
    );
  }

  const popups: CombatPopup[] = [];
  const logs: string[] = [];
  const hitUnitIds = new Set<string>();
  const killedUnitIds = new Set<string>();

  if (isExtraCast) {
    logs.push(`${caster.role.name} 发动左右互搏，再出一招【${skill.name}】！`);
  }

  const isHealSkill = skill.category === 'heal' || skill.healPower > 0 || skill.detoxPower > 0;
  const affectedSet = new Set(affectedCells.map((c) => gridKey(c.col, c.row)));

  for (const target of units) {
    if (!target.alive) continue;
    if (!affectedSet.has(gridKey(target.col, target.row))) continue;

    if (isHealSkill) {
      if (target.team !== caster.team) continue;
      const targetEff = getEffectiveStats(target.role, itemsById);
      const healAmt = Math.max(
        15,
        Math.round(
          (skill.healPower + caster.role.heal * 1.4 + learned.level * 14) *
            (0.95 + rng() * 0.1)
        )
      );
      const beforeHp = target.role.hp;
      target.role.hp = Math.min(targetEff.maxHp, target.role.hp + healAmt);
      const realHeal = target.role.hp - beforeHp;
      caster.expGot = (caster.expGot ?? 0) + Math.max(10, Math.floor(realHeal / 3));
      if (skill.detoxPower > 0 || caster.role.dePoison > 0) {
        const detox = Math.max(skill.detoxPower, Math.floor(caster.role.dePoison / 2));
        target.role.poison = Math.max(0, target.role.poison - detox);
      }
      popups.push({
        id: `p_${Date.now()}_${target.unitId}_${isExtraCast ? 1 : 0}`,
        col: target.col,
        row: target.row,
        text: `+${realHeal > 0 ? realHeal : healAmt}`,
        tone: 'heal',
      });
      logs.push(
        `${caster.role.name} 以【${skill.name}】为 ${target.role.name} 疗伤，恢复 ${realHeal} 生命！`
      );
    } else {
      if (target.team === caster.team) continue;
      const baseEst = estimateSkillDamage(caster, target, skill, learned.level, mod);
      const variance = 0.92 + rng() * 0.16;
      const damage = Math.max(12, Math.round(baseEst * variance));

      target.role.hp = Math.max(0, target.role.hp - damage);
      target.role.hurt = Math.min(
        100,
        target.role.hurt + Math.max(1, Math.floor(damage / 28))
      );
      caster.expGot = (caster.expGot ?? 0) + Math.max(12, Math.floor(damage / 2));

      // Drain MP (吸星大法 / 北冥神功 / 化功大法)
      if (params.killMp > 0) {
        const drained = Math.min(target.role.mp, params.killMp);
        target.role.mp -= drained;
        if (drained > 0) {
          popups.push({
            id: `mpd_${Date.now()}_${target.unitId}_${isExtraCast ? 1 : 0}`,
            col: target.col,
            row: target.row,
            text: `内力 -${drained}`,
            tone: 'info',
          });
        }
        if (params.addMp > 0 && drained > 0) {
          const absorbed = Math.min(drained, params.addMp);
          caster.role.mp = Math.min(casterEff.maxMp, caster.role.mp + absorbed);
          popups.push({
            id: `mpa_${Date.now()}_${caster.unitId}_${isExtraCast ? 1 : 0}`,
            col: caster.col,
            row: caster.row,
            text: `内力 +${absorbed}`,
            tone: 'heal',
          });
        }
      }

      let poisonInflicted = 0;
      const totalPoison = skill.poisonPower + casterEff.attackPoison;
      if (totalPoison > 0 && target.role.antiPoison < 85) {
        poisonInflicted = Math.max(
          0,
          Math.round(totalPoison * (1 - target.role.antiPoison / 120))
        );
        target.role.poison = Math.min(100, target.role.poison + poisonInflicted);
      }

      popups.push({
        id: `p_${Date.now()}_${target.unitId}_${isExtraCast ? 1 : 0}`,
        col: target.col,
        row: target.row,
        text: poisonInflicted > 0 ? `-${damage} 毒+${poisonInflicted}` : `-${damage}`,
        tone: poisonInflicted > 0 ? 'poison' : 'damage',
      });
      logs.push(
        `${caster.role.name} 施展【${skill.name}】，对 ${target.role.name} 造成 ${damage} 点伤害！`
      );
      hitUnitIds.add(target.unitId);

      if (target.role.hp <= 0) {
        target.alive = false;
        caster.expGot = (caster.expGot ?? 0) + 50;
        killedUnitIds.add(target.unitId);
        logs.push(`${target.role.name} 力竭倒地！`);
      }
    }
  }

  const casterSkill = caster.role.skills.find((s) => s.skillId === skillId);
  if (casterSkill && casterSkill.level < 10) {
    casterSkill.exp += 25 + Math.floor(caster.role.iq / 4);
    if (casterSkill.exp >= casterSkill.level * 100) {
      casterSkill.exp = 0;
      casterSkill.level += 1;
      logs.push(`${caster.role.name} 的【${skill.name}】精进至第 ${casterSkill.level} 重！`);
    }
  }

  if (popups.length === 0) {
    logs.push(`${caster.role.name} 挥出【${skill.name}】，但并未命中任何目标。`);
  }

  const nextStatus = evaluateBattleStatus(units);
  const canExtraCast =
    !isExtraCast &&
    nextStatus === 'ongoing' &&
    caster.role.zuoyouhubo &&
    skill.category !== 'heal' &&
    caster.role.mp >= skill.mpCost &&
    caster.role.tili >= skill.tiliCost &&
    rng() < 0.45;

  return {
    ok: true,
    affectedCells,
    hitUnitIds: Array.from(hitUnitIds),
    killedUnitIds: Array.from(killedUnitIds),
    ...(canExtraCast ? { extraCast: { skillId, targetPos } } : {}),
    castVfx: {
      style: skill.vfxStyle,
      skillName: skill.name,
      from: { col: caster.col, row: caster.row },
      to: targetPos,
      cells: affectedCells,
    },
    state: {
      ...state,
      units,
      status: nextStatus,
      logs: [...state.logs, ...logs].slice(-40),
      lastPopups: popups,
    },
  };
}

export function executeUsePoison(
  state: BattleState,
  unitId: string,
  targetPos: GridCoord
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return { state, ok: false, reason: '当前无法用毒' };
  }
  if (active.role.usePoison < 15 || active.role.tili < 8) {
    return { state, ok: false, reason: '用毒修为或体力不足' };
  }
  if (manhattan({ col: active.col, row: active.row }, targetPos) > 4) {
    return { state, ok: false, reason: '目标超出用毒距离（4格）' };
  }
  const units = state.units.map((u) => ({ ...u, role: { ...u.role } }));
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target || target.team === caster.team) {
    return { state, ok: false, reason: '请选择敌方目标' };
  }
  const inflict = Math.max(8, Math.round((caster.role.usePoison - target.role.antiPoison * 0.5) * 0.65));
  target.role.poison = Math.min(100, target.role.poison + inflict);
  caster.role.tili = Math.max(0, caster.role.tili - 8);
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  return {
    ok: true,
    hitUnitIds: [target.unitId],
    castVfx: { style: 'poison_mist', skillName: '施毒', from: { col: caster.col, row: caster.row }, to: targetPos, cells: [targetPos] },
    state: {
      ...state,
      units,
      logs: [...state.logs, `${caster.role.name} 对 ${target.role.name} 施放剧毒（+${inflict}）！`].slice(-40),
      lastPopups: [{ id: `psn_${Date.now()}`, col: target.col, row: target.row, text: `中毒 +${inflict}`, tone: 'poison' }],
    },
  };
}

export function executeHealAction(
  state: BattleState,
  unitId: string,
  targetPos: GridCoord,
  mod: ModPackage
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return { state, ok: false, reason: '当前无法医疗' };
  }
  if (active.role.heal < 15 || active.role.tili < 8) {
    return { state, ok: false, reason: '医术或体力不足' };
  }
  if (manhattan({ col: active.col, row: active.row }, targetPos) > 3) {
    return { state, ok: false, reason: '目标超出医疗距离（3格）' };
  }
  const units = state.units.map((u) => ({ ...u, role: { ...u.role } }));
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target || target.team !== caster.team) {
    return { state, ok: false, reason: '请选择我方目标' };
  }
  const eff = getEffectiveStats(target.role, buildItemMap(mod));
  const amount = Math.max(20, Math.round(caster.role.heal * 1.5));
  target.role.hp = Math.min(eff.maxHp, target.role.hp + amount);
  target.role.hurt = Math.max(0, target.role.hurt - Math.floor(caster.role.heal / 3));
  caster.role.tili = Math.max(0, caster.role.tili - 8);
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  return {
    ok: true,
    castVfx: { style: 'golden_heal', skillName: '医疗', from: { col: caster.col, row: caster.row }, to: targetPos, cells: [targetPos] },
    state: {
      ...state,
      units,
      logs: [...state.logs, `${caster.role.name} 为 ${target.role.name} 施针疗伤（+${amount}HP）！`].slice(-40),
      lastPopups: [{ id: `hl_${Date.now()}`, col: target.col, row: target.row, text: `+${amount}`, tone: 'heal' }],
    },
  };
}

export function executeDepoisonAction(
  state: BattleState,
  unitId: string,
  targetPos: GridCoord
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return { state, ok: false, reason: '当前无法解毒' };
  }
  if (active.role.dePoison < 15 || active.role.tili < 8) {
    return { state, ok: false, reason: '解毒修为或体力不足' };
  }
  if (manhattan({ col: active.col, row: active.row }, targetPos) > 3) {
    return { state, ok: false, reason: '目标超出解毒距离（3格）' };
  }
  const units = state.units.map((u) => ({ ...u, role: { ...u.role } }));
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target || target.team !== caster.team) {
    return { state, ok: false, reason: '请选择我方目标' };
  }
  const detox = Math.max(20, caster.role.dePoison);
  target.role.poison = Math.max(0, target.role.poison - detox);
  caster.role.tili = Math.max(0, caster.role.tili - 8);
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  return {
    ok: true,
    castVfx: { style: 'golden_heal', skillName: '解毒', from: { col: caster.col, row: caster.row }, to: targetPos, cells: [targetPos] },
    state: {
      ...state,
      units,
      logs: [...state.logs, `${caster.role.name} 为 ${target.role.name} 逼出毒素！`].slice(-40),
      lastPopups: [{ id: `detox_${Date.now()}`, col: target.col, row: target.row, text: `解毒-${detox}`, tone: 'heal' }],
    },
  };
}

export function executeItemInBattle(
  state: BattleState,
  unitId: string,
  itemId: string,
  targetPos: GridCoord,
  inventory: InventoryEntry[],
  mod: ModPackage
): { result: ActionResult; inventory: InventoryEntry[] } {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return {
      result: { state, ok: false, reason: '当前无法使用物品' },
      inventory,
    };
  }
  const item = buildItemMap(mod).get(itemId);
  if (!item) {
    return {
      result: { state, ok: false, reason: '物品不存在' },
      inventory,
    };
  }

  const units = state.units.map((u) => ({ ...u, role: { ...u.role } }));
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target) {
    return {
      result: { state, ok: false, reason: '该位置没有目标' },
      inventory,
    };
  }

  const popups: CombatPopup[] = [];
  const logs: string[] = [];

  if (item.type === 'consumable' && target.team === caster.team) {
    const itemsById = buildItemMap(mod);
    const eff = getEffectiveStats(target.role, itemsById);
    target.role.hp = Math.min(eff.maxHp, target.role.hp + item.hpRestore);
    target.role.mp = Math.min(eff.maxMp, target.role.mp + item.mpRestore);
    target.role.tili = Math.min(100, target.role.tili + item.tiliRestore);
    target.role.hurt = Math.max(0, target.role.hurt - item.hurtRestore);
    target.role.poison = Math.max(0, target.role.poison - item.poisonRestore);
    popups.push({
      id: `item_${Date.now()}`,
      col: target.col,
      row: target.row,
      text: item.hpRestore > 0 ? `+${item.hpRestore}` : `恢复`,
      tone: 'heal',
    });
    logs.push(`${caster.role.name} 对 ${target.role.name} 使用了【${item.name}】`);
  } else if (item.type === 'hidden_weapon' && target.team !== caster.team) {
    const dmg = Math.max(25, Math.abs(item.attack) * 2 + caster.role.anqi * 2 - target.role.defence);
    target.role.hp = Math.max(0, target.role.hp - dmg);
    if (item.poisonAttack > 0) {
      target.role.poison = Math.min(100, target.role.poison + item.poisonAttack);
    }
    if (target.role.hp <= 0) target.alive = false;
    popups.push({
      id: `item_${Date.now()}`,
      col: target.col,
      row: target.row,
      text: `-${dmg}`,
      tone: item.poisonAttack > 0 ? 'poison' : 'damage',
    });
    logs.push(`${caster.role.name} 掷出暗器【${item.name}】，击中 ${target.role.name} 造成 ${dmg} 伤害！`);
  } else {
    return {
      result: { state, ok: false, reason: '该物品不可用于此目标' },
      inventory,
    };
  }

  let nextInventory = inventory;
  if (item.consumable) {
    const removed = removeInventoryItem(inventory, itemId, 1);
    if (!removed.ok) {
      return {
        result: { state, ok: false, reason: '物品数量不足' },
        inventory,
      };
    }
    nextInventory = removed.inventory;
  }

  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  const hitUnitIds = item.type === 'hidden_weapon' ? [target.unitId] : [];
  const killedUnitIds = item.type === 'hidden_weapon' && !target.alive ? [target.unitId] : [];
  const nextStatus = evaluateBattleStatus(units);
  return {
    inventory: nextInventory,
    result: {
      ok: true,
      hitUnitIds,
      killedUnitIds,
      castVfx: {
        style: item.type === 'hidden_weapon' ? 'anqi' : 'golden_heal',
        skillName: item.name,
        from: { col: caster.col, row: caster.row },
        to: targetPos,
        cells: [targetPos],
      },
      state: {
        ...state,
        units,
        status: nextStatus,
        logs: [...state.logs, ...logs].slice(-40),
        lastPopups: popups,
      },
    },
  };
}

export function executeRest(
  state: BattleState,
  unitId: string,
  mod: ModPackage
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: '当前并非该角色回合' };
  }
  const itemsById = buildItemMap(mod);
  const units = state.units.map((u) => ({ ...u, role: { ...u.role } }));
  const unit = units.find((u) => u.unitId === unitId)!;
  const eff = getEffectiveStats(unit.role, itemsById);

  const hpGain = Math.min(eff.maxHp - unit.role.hp, Math.max(8, Math.floor(eff.maxHp * 0.06)));
  const mpGain = Math.min(eff.maxMp - unit.role.mp, Math.max(12, Math.floor(eff.maxMp * 0.12)));
  unit.role.hp += hpGain;
  unit.role.mp += mpGain;
  unit.role.tili = Math.min(100, unit.role.tili + 25);
  unit.hasMoved = true;
  unit.hasActed = true;

  const restText =
    hpGain > 0 && mpGain > 0
      ? `调息 +${hpGain}HP +${mpGain}MP`
      : hpGain > 0
        ? `调息 +${hpGain}HP`
        : mpGain > 0
          ? `调息 +${mpGain}MP`
          : '调息';
  const popups: CombatPopup[] = [
    {
      id: `rest_${Date.now()}`,
      col: unit.col,
      row: unit.row,
      text: restText,
      tone: 'heal',
    },
  ];
  if (mpGain > 0 && hpGain > 0) {
    popups.push({
      id: `rest_mp_${Date.now()}`,
      col: unit.col,
      row: unit.row,
      text: `+${mpGain}MP`,
      tone: 'info',
    });
  }
  return {
    ok: true,
    state: {
      ...state,
      units,
      logs: [...state.logs, `${unit.role.name} 原地休息，恢复体力与内力。`].slice(-40),
      lastPopups: popups,
    },
  };
}

export function retreatBattle(state: BattleState): BattleState {
  if (!state.canRetreat) return state;
  return {
    ...state,
    status: 'retreated',
    logs: [...state.logs, '全队撤离了战场！'].slice(-40),
  };
}

function evaluateBattleStatus(units: BattleUnit[]): BattleState['status'] {
  const anyPlayer = units.some((u) => u.team === 'player' && u.alive);
  const anyEnemy = units.some((u) => u.team === 'enemy' && u.alive);
  if (!anyEnemy) return 'victory';
  if (!anyPlayer) return 'defeat';
  return 'ongoing';
}

export function advanceTurn(state: BattleState, mod: ModPackage): BattleState {
  if (state.status !== 'ongoing') return state;

  const units = state.units.map((u) => ({ ...u, role: { ...u.role } }));
  const prevActive = getActiveUnit(state);
  const logs = [...state.logs];
  const popups: CombatPopup[] = [];

  // jyx2 BattleLoop.RunPosionHurtLogic: hurt / 20, poison / 10 (separate popups)
  if (prevActive) {
    const target = units.find((u) => u.unitId === prevActive.unitId);
    if (target && target.alive) {
      const hurtEffect = Math.floor(target.role.hurt / 20);
      const poisonEffect = Math.floor(target.role.poison / 10);
      if (hurtEffect > 0) {
        const dealtHurt = Math.min(Math.max(0, target.role.hp - 1), hurtEffect);
        target.role.hp -= dealtHurt;
        if (dealtHurt > 0) {
          popups.push({
            id: `hurt_${Date.now()}`,
            col: target.col,
            row: target.row,
            text: `内伤 -${dealtHurt}`,
            tone: 'damage',
          });
          logs.push(`${target.role.name} 内伤发作，损失 ${dealtHurt} 点生命！`);
        }
      }
      if (poisonEffect > 0) {
        const dealtPoison = Math.min(Math.max(0, target.role.hp - 1), poisonEffect);
        target.role.hp -= dealtPoison;
        target.role.poison = Math.max(0, target.role.poison - 5);
        if (dealtPoison > 0) {
          popups.push({
            id: `psn_${Date.now()}`,
            col: target.col,
            row: target.row,
            text: `中毒 -${dealtPoison}`,
            tone: 'poison',
          });
          logs.push(`${target.role.name} 剧毒攻心，损失 ${dealtPoison} 点生命！`);
        }
      }
    }
  }

  let nextIdx = state.activeUnitIndex + 1;
  let nextRound = state.round;
  let nextOrder = state.turnOrder;

  while (nextIdx < nextOrder.length) {
    const candidate = units.find((u) => u.unitId === nextOrder[nextIdx]);
    if (candidate && candidate.alive) break;
    nextIdx++;
  }

  if (nextIdx >= nextOrder.length) {
    nextRound += 1;
    nextOrder = buildTurnOrder(units, mod);
    nextIdx = 0;
    for (const u of units) {
      if (u.alive) {
        u.hasMoved = false;
        u.hasActed = false;
        u.hasDeferred = false;
        u.turnStartPos = undefined;
      }
    }
    logs.push(`—— 第 ${nextRound} 回合 ——`);
  } else {
    const nextUnit = units.find((u) => u.unitId === nextOrder[nextIdx]);
    if (nextUnit) {
      nextUnit.hasMoved = false;
      nextUnit.hasActed = false;
      nextUnit.turnStartPos = undefined;
    }
  }

  return {
    ...state,
    round: nextRound,
    units,
    turnOrder: nextOrder,
    activeUnitIndex: nextIdx,
    logs: logs.slice(-40),
    lastPopups: popups,
  };
}

export interface AIDecision {
  moveTo?: GridCoord;
  skillId?: string;
  targetPos?: GridCoord;
  actionKind?: 'skill' | 'heal' | 'depoison' | 'use_poison' | 'rest';
  rest: boolean;
}

export function computeBestAIAction(
  state: BattleState,
  unitId: string,
  mod: ModPackage
): AIDecision {
  const unit = state.units.find((u) => u.unitId === unitId && u.alive);
  if (!unit) return { rest: true, actionKind: 'rest' };

  const foes = state.units.filter((u) => u.alive && u.team !== unit.team);
  const allies = state.units.filter((u) => u.alive && u.team === unit.team);
  if (foes.length === 0) return { rest: true, actionKind: 'rest' };

  const candidateMoves: GridCoord[] = [
    { col: unit.col, row: unit.row },
    ...getReachableCells(state, unitId, mod),
  ];

  // Low-HP self/ally heal priority or depoison priority matching jyx2 AI
  if (unit.role.heal > 20 && unit.role.mp >= 10) {
    const woundedAlly = allies
      .filter((a) => a.role.hp < a.role.maxHp * 0.4)
      .sort((a, b) => a.role.hp / a.role.maxHp - b.role.hp / b.role.maxHp)[0];
    if (woundedAlly) {
      const reachMove = candidateMoves.find(
        (m) => manhattan(m, { col: woundedAlly.col, row: woundedAlly.row }) <= 3
      );
      if (reachMove) {
        return {
          moveTo:
            reachMove.col === unit.col && reachMove.row === unit.row ? undefined : reachMove,
          targetPos: { col: woundedAlly.col, row: woundedAlly.row },
          actionKind: 'heal',
          rest: false,
        };
      }
    }
  }
  if (unit.role.dePoison > 20 && unit.role.mp >= 5) {
    const poisonedAlly = allies.find((a) => a.role.poison >= 35);
    if (poisonedAlly) {
      const reachMove = candidateMoves.find(
        (m) => manhattan(m, { col: poisonedAlly.col, row: poisonedAlly.row }) <= 3
      );
      if (reachMove) {
        return {
          moveTo:
            reachMove.col === unit.col && reachMove.row === unit.row ? undefined : reachMove,
          targetPos: { col: poisonedAlly.col, row: poisonedAlly.row },
          actionKind: 'depoison',
          rest: false,
        };
      }
    }
  }

  const usableSkills = unit.role.skills
    .map((learned) => ({
      learned,
      def: mod.skills.find((s) => s.id === learned.skillId),
    }))
    .filter(
      (x): x is { learned: { skillId: string; level: number; exp: number }; def: SkillDef } =>
        Boolean(x.def) &&
        unit.role.mp >= x.def!.mpCost &&
        unit.role.tili >= x.def!.tiliCost
    );

  let bestScore = -Infinity;
  let bestDecision: AIDecision = { rest: true, actionKind: 'rest' };

  for (const movePos of candidateMoves) {
    const virtualCaster: BattleUnit = {
      ...unit,
      col: movePos.col,
      row: movePos.row,
    };

    for (const { def: skill, learned } of usableSkills) {
      const isHeal = skill.category === 'heal' || skill.healPower > 0;
      const targets = getCastableTargets(virtualCaster, skill, state.grid, learned.level);

      for (const targetPos of targets) {
        const affected = getAffectedCells(movePos, targetPos, skill, state.grid, learned.level);
        let score = 0;

        if (isHeal) {
          for (const c of affected) {
            const ally = allies.find((a) => a.col === c.col && a.row === c.row);
            if (ally && ally.role.hp < ally.role.maxHp * 0.65) {
              score += (ally.role.maxHp - ally.role.hp) * 1.4;
            }
          }
        } else {
          for (const c of affected) {
            const foe = foes.find((f) => f.col === c.col && f.row === c.row);
            if (foe) {
              const est = estimateSkillDamage(virtualCaster, foe, skill, learned.level, mod);
              score += est;
              if (foe.role.hp <= est) score += 180;
            }
          }
        }

        if (score > 0 && score > bestScore) {
          bestScore = score;
          bestDecision = {
            moveTo:
              movePos.col === unit.col && movePos.row === unit.row
                ? undefined
                : movePos,
            skillId: skill.id,
            targetPos,
            actionKind: 'skill',
            rest: false,
          };
        }
      }
    }
  }

  if (bestScore > 0) {
    return bestDecision;
  }

  if (unit.role.usePoison > 25 && unit.role.mp >= 5) {
    for (const movePos of candidateMoves) {
      const nearFoe = foes.find((f) => manhattan(movePos, { col: f.col, row: f.row }) <= 3);
      if (nearFoe) {
        return {
          moveTo: movePos.col === unit.col && movePos.row === unit.row ? undefined : movePos,
          targetPos: { col: nearFoe.col, row: nearFoe.row },
          actionKind: 'use_poison',
          rest: false,
        };
      }
    }
  }

  let bestDist = Infinity;
  let bestMove: GridCoord | undefined;
  for (const movePos of candidateMoves) {
    const nearest = Math.min(...foes.map((f) => manhattan(movePos, { col: f.col, row: f.row })));
    if (nearest < bestDist) {
      bestDist = nearest;
      if (movePos.col !== unit.col || movePos.row !== unit.row) {
        bestMove = movePos;
      }
    }
  }
  return { moveTo: bestMove, actionKind: 'rest', rest: true };
}

export function applyBattleVictoryRewards(
  battleDef: BattleDef,
  party: RoleInstance[],
  inventory: InventoryEntry[],
  mod: ModPackage,
  unitExpBonus?: Record<string, number>
): {
  party: RoleInstance[];
  inventory: InventoryEntry[];
  silverGain: number;
  logs: string[];
} {
  const logs: string[] = [];
  let nextInventory = [...inventory];
  const nextParty = party.map((member) => {
    const totalExp = battleDef.rewardExp + (unitExpBonus?.[member.characterId] ?? 0);
    const res = applyExpAndLevelUp(member, totalExp, mod, nextInventory);
    logs.push(`${member.name} 获得经验 +${totalExp}`);
    logs.push(...res.logs);
    for (const ci of res.craftedItems) {
      if (ci.costItemId && ci.costCount) {
        nextInventory = removeInventoryItem(nextInventory, ci.costItemId, ci.costCount).inventory;
      }
      nextInventory = addInventoryItem(nextInventory, ci.itemId, ci.count);
      const craftedDef = mod.items.find((i) => i.id === ci.itemId);
      logs.push(`${member.name} 炼制出【${craftedDef?.name ?? ci.itemId}】 × ${ci.count}`);
    }
    return res.role;
  });

  for (const drop of battleDef.rewardItems) {
    nextInventory = addInventoryItem(nextInventory, drop.itemId, drop.count);
    const item = mod.items.find((i) => i.id === drop.itemId);
    logs.push(`获得战利品：【${item?.name ?? drop.itemId}】 × ${drop.count}`);
  }
  if (battleDef.rewardSilver > 0) {
    logs.push(`获得银两：${battleDef.rewardSilver} 两`);
  }

  return {
    party: nextParty,
    inventory: nextInventory,
    silverGain: battleDef.rewardSilver,
    logs,
  };
}
