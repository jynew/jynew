import { overridable } from '../../runtime/engineOverrides';
import {
  ENGINE_FORCE_AI_TAG,
  SKIP_NEXT_TURN_TAG,
  toLuaArray,
  type BattleActionKind,
  type BattleExtraUnitSpec,
  type BattleHudExtraData,
  type CoreHookInvoker,
  type DamageHookResult,
  type SkillSupportHookResult,
  type SpawnBattleUnitOptions,
} from '../../extensions/coreHookTypes';
import {
  applyCraftedItemsToInventory,
  applyExpAndLevelUp,
  addInventoryItem,
  buildItemMap,
  createRoleInstance,
  getEffectiveStats,
  getRoleMaxTili,
  removeInventoryItem,
  resolveSupportEffect,
  applySupportDelta,
} from './roleLogic';
import {
  EMPTY_BUFF_STATS,
  defaultBuffTick,
  getBuffDef,
  scaleDamageByBuffs,
  setBuffTurnsOn,
  sumBuffStats,
  type BuffStatTotals,
  type BuffTickOutcome,
} from '../../battle/battleBuffs';
import type {
  BattleDef,
  BattleGridConfig,
  ItemDef,
  ModPackage,
  SkillDef,
} from '../../schema/modSchema';
import type { InventoryEntry, RoleInstance } from '../../schema/saveSchema';
import { t, tMod } from '../../i18n';
import { getModRules } from '../../rules/modRules';

let nextPopupSeq = 0;
function makePopupId(prefix: string, suffix?: string): string {
  nextPopupSeq += 1;
  return suffix ? `${prefix}_${Date.now()}_${suffix}_${nextPopupSeq}` : `${prefix}_${Date.now()}_${nextPopupSeq}`;
}

export interface GridCoord {
  col: number;
  row: number;
}

export interface BattleUnit {
  /**
   * The unit's own supply (enemies, summons). An AI unit that has it spends from it;
   * party members without it use the party bag.
   */
  items?: InventoryEntry[];
  unitId: string;
  team: 'player' | 'enemy';
  role: RoleInstance;
  col: number;
  row: number;
  hasMoved: boolean;
  /** Steps already spent moving during the current round (preserved across Wait / deferTurnWait). */
  movedSteps?: number;
  hasActed: boolean;
  alive: boolean;
  facingRotY: number;
  turnStartPos?: GridCoord;
  turnStartFacingRotY?: number;
  turnStartMovedSteps?: number;
  isWaiting?: boolean;
  hasDeferred?: boolean;
  expGot?: number;
  buffs?: Record<string, number>;
  /** Turns left of buffs with a duration (`BuffDef.duration`), counted on this unit's turns. */
  buffTurns?: Record<string, number>;
  tags?: Record<string, unknown>;
}

export interface CombatPopup {
  id: string;
  col: number;
  row: number;
  text: string;
  tone: 'damage' | 'heal' | 'poison' | 'info' | 'hurt' | 'mp' | 'item';
  /** CSS colour replacing the tone's own (critical hits, special effects). */
  color?: string;
  /** Font scale relative to a normal damage number (1); clamped to 0.5..2.5. */
  scale?: number;
}

/** `color` / `scale` of a popup returned by a MOD hook, with invalid values dropped. */
function popupStyle(color: unknown, scale: unknown): Pick<CombatPopup, 'color' | 'scale'> {
  return {
    ...(typeof color === 'string' && color.trim() ? { color: color.trim() } : {}),
    ...(typeof scale === 'number' && Number.isFinite(scale) ? { scale: Math.max(0.5, Math.min(2.5, scale)) } : {}),
  };
}

export interface BattleState {
  /** Timed, read-only actions supplied by a replay, with no local input or AI resolution. */
  recorded?: boolean;
  /** Looping battle-wide VFX prefab ids (weather…), set by MODs via `sdk.battle.setAmbientVfx`. */
  ambientVfx?: string[];
  battleId: string;
  sessionId?: number;
  battleName: string;
  sceneId: string;
  canRetreat: boolean;
  round: number;
  turnSeq?: number;
  grid: BattleGridConfig;
  units: BattleUnit[];
  turnOrder: string[];
  activeUnitIndex: number;
  status: 'ongoing' | 'victory' | 'defeat' | 'retreated';
  logs: string[];
  lastPopups: CombatPopup[];
  extraTurnQueue?: string[];
  extraTurnRestore?: { unitId: string; origIndex: number; origHasActed: boolean };
}

export interface BattleMetaGridSource {
  battleCells?: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  battleBoxes?: Array<{
    name: string;
    cells: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  }>;
  battleSpawns?: Array<{ group?: string; name: string; x: number; y: number; z: number }>;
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
    skillId?: string;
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

export interface BattleGridRenderTile {
  col: number;
  row: number;
  x: number;
  y: number;
  z: number;
  cellType: BattleGridConfig['cells'][string] | undefined;
}

/**
 * Computes the 3D world positions of every editable/renderable tile in a `BattleGridConfig`.
 * For baked real battleboxes (`isRealBattlebox && worldCells`), void cells outside `worldCells`
 * are excluded so non-existent cave-wall / sky void cells are never rendered at bogus coordinates.
 */
export function computeBattleGridRenderTiles(
  grid: BattleGridConfig,
  fallbackY = 0
): BattleGridRenderTile[] {
  const worldCells = grid.worldCells;
  const hasRealWorldCells = Boolean(
    grid.isRealBattlebox && worldCells && Object.keys(worldCells).length > 0
  );

  let effectiveFallbackY = fallbackY;
  if (worldCells) {
    const ys = Object.values(worldCells)
      .map((p) => p.y)
      .filter((y) => Number.isFinite(y))
      .sort((a, b) => a - b);
    if (ys.length > 0) {
      effectiveFallbackY = ys[Math.floor(ys.length / 2)];
    }
  }

  const tiles: BattleGridRenderTile[] = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const key = gridKey(c, r);
      const exact = worldCells?.[key];
      if (hasRealWorldCells && !exact) {
        continue;
      }
      const pos = exact
        ? { x: exact.x, y: exact.y, z: exact.z }
        : {
            x: grid.originX + (c + 0.5) * grid.cellSize,
            y: effectiveFallbackY,
            z: grid.originZ + (r + 0.5) * grid.cellSize,
          };
      tiles.push({
        col: c,
        row: r,
        x: pos.x,
        y: pos.y + 0.12,
        z: pos.z,
        cellType: grid.cells[key],
      });
    }
  }
  return tiles;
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

type BattleSpawnEntry = NonNullable<BattleMetaGridSource['battleSpawns']>[number];

function resolveBattleSpawnGroup(
  allSpawns: BattleSpawnEntry[],
  battleId?: string
): BattleSpawnEntry[] {
  if (!battleId) return [];
  const targetGroup = `battle${battleId}`;
  let grouped = allSpawns.filter((sp) => sp.group === targetGroup);
  if (grouped.length === 0 && /^\d+$/.test(battleId) && battleId.length > 4) {
    const suffixGroup = `battle${battleId.slice(-4)}`;
    grouped = allSpawns.filter((sp) => sp.group === suffixGroup);
  }
  return grouped;
}

function selectBattleBoxCells(
  meta: BattleMetaGridSource,
  battleId?: string
): Array<{ gx: number; gz: number; x: number; y: number; z: number }> | undefined {
  const nonEmptyBoxes = (meta.battleBoxes ?? []).filter(
    (b) => Array.isArray(b.cells) && b.cells.length > 0
  );
  if (nonEmptyBoxes.length === 0) return meta.battleCells;
  if (nonEmptyBoxes.length === 1) return nonEmptyBoxes[0].cells;

  const allSpawns = meta.battleSpawns ?? [];
  const groupedSpawns = resolveBattleSpawnGroup(allSpawns, battleId);
  const defaultAnchors = allSpawns.filter(
    (sp) =>
      (sp.group === 'default' || !sp.group) &&
      (sp.name.trim() === '0' || sp.name.trim() === '1')
  );
  const anchors =
    groupedSpawns.length > 0
      ? groupedSpawns
      : defaultAnchors.length > 0
        ? defaultAnchors
        : allSpawns;

  if (anchors.length === 0) return nonEmptyBoxes[0].cells;

  let bestCells = nonEmptyBoxes[0].cells;
  let bestContained = -1;
  let bestDistSum = Infinity;

  for (const box of nonEmptyBoxes) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const c of box.cells) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
    }

    let contained = 0;
    let distSum = 0;
    for (const sp of anchors) {
      if (
        sp.x >= minX - 1.5 &&
        sp.x <= maxX + 1.5 &&
        sp.z >= minZ - 1.5 &&
        sp.z <= maxZ + 1.5
      ) {
        contained++;
      }
      let minD2 = Infinity;
      for (const c of box.cells) {
        const d2 = (c.x - sp.x) ** 2 + (c.z - sp.z) ** 2;
        if (d2 < minD2) minD2 = d2;
      }
      distSum += minD2;
    }

    if (
      contained > bestContained ||
      (contained === bestContained && distSum < bestDistSum)
    ) {
      bestContained = contained;
      bestDistSum = distSum;
      bestCells = box.cells;
    }
  }

  return bestCells;
}

export function buildGridFromBattleMeta(
  meta: BattleMetaGridSource,
  battleId?: string
): BattleGridConfig | null {
  const rawCells = selectBattleBoxCells(meta, battleId);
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

  const allSpawns = meta.battleSpawns ?? [];
  const targetGroup = battleId ? `battle${battleId}` : undefined;
  let groupedPool = resolveBattleSpawnGroup(allSpawns, battleId);
  const defaultPool = allSpawns.filter((sp) => sp.group === 'default' || !sp.group);
  const findDefaultAnchor = (prefix: '0' | '1') =>
    defaultPool.find((sp) => sp.name.trim() === prefix);

  const maxAnchorDist = Math.max(3.0, cellSize * 2.5);
  const minXZDistToBox = (wx: number, wz: number): number => {
    let bestD2 = Infinity;
    for (const v of validList) {
      const d2 = (v.x - wx) ** 2 + (v.z - wz) ** 2;
      if (d2 < bestD2) bestD2 = d2;
    }
    return Math.sqrt(bestD2);
  };
  const isNearBox = (sp: { x: number; z: number } | undefined): boolean =>
    Boolean(sp && minXZDistToBox(sp.x, sp.z) <= maxAnchorDist);

  const rawPlayerDefaultAnchor = findDefaultAnchor('0');
  const rawEnemyDefaultAnchor = findDefaultAnchor('1');
  const validPlayerDefaultAnchor = isNearBox(rawPlayerDefaultAnchor)
    ? rawPlayerDefaultAnchor
    : undefined;
  const validEnemyDefaultAnchor = isNearBox(rawEnemyDefaultAnchor)
    ? rawEnemyDefaultAnchor
    : undefined;

  // When no explicit battle{id} (or 4-digit suffix) group exists and default has no indexed slots,
  // allow falling back to the generic `battle9999` formation if default anchors are out-of-box or
  // `battle9999` is the sole non-default group on the scene and sits inside this battlebox.
  if (groupedPool.length === 0) {
    const defaultHasIndexed = defaultPool.some((sp) => /^[01]_\d+$/.test(sp.name.trim()));
    const nonDefaultGroups = new Set(
      allSpawns
        .filter((sp) => sp.group && sp.group !== 'default')
        .map((sp) => sp.group!)
    );
    const shouldTryGeneric9999 =
      !defaultHasIndexed &&
      ((!validPlayerDefaultAnchor && !validEnemyDefaultAnchor) ||
        (nonDefaultGroups.size === 1 && nonDefaultGroups.has('battle9999')));
    if (shouldTryGeneric9999) {
      const b9999 = allSpawns.filter((sp) => sp.group === 'battle9999');
      const hasInBoxP = b9999.some((sp) => /^0_\d+$/.test(sp.name.trim()) && isNearBox(sp));
      const hasInBoxE = b9999.some((sp) => /^1_\d+$/.test(sp.name.trim()) && isNearBox(sp));
      if (hasInBoxP && hasInBoxE) {
        groupedPool = b9999;
      }
    }
  }

  // Match V1 BattleLoader.cs FindSpawnPosition():
  // 1) Look for explicit `battle{battleId}/{team}_{index}` slots first.
  // 2) Otherwise only check ungrouped/default indexed slots — never steal another `battle<otherId>`
  //    group when `battleId` is specified (only allow `allSpawns` when `battleId` is absent and no
  //    default indexed slots or default team anchors exist, e.g. editor preview / minimal fixtures).
  const collectExplicitTeamSlots = (
    prefix: '0' | '1',
    cellKind: 'player_spawn' | 'enemy_spawn'
  ): GridCoord[] => {
    const re = new RegExp(`^${prefix}_(\\d+)$`);
    const extractIndexed = (pool: typeof allSpawns) => {
      const byIndex = new Map<number, { x: number; y: number; z: number }>();
      for (const sp of pool) {
        const m = re.exec(sp.name.trim());
        if (!m) continue;
        const idx = Number(m[1]);
        if (!byIndex.has(idx)) {
          byIndex.set(idx, { x: sp.x, y: sp.y, z: sp.z });
        }
      }
      return byIndex;
    };

    let byIndex = groupedPool.length > 0 ? extractIndexed(groupedPool) : new Map();
    if (byIndex.size === 0) {
      byIndex = extractIndexed(defaultPool);
    }
    if (byIndex.size === 0 && !targetGroup && !findDefaultAnchor(prefix)) {
      byIndex = extractIndexed(allSpawns);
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

  // Pass 1: Reserve all explicit indexed slots for both teams first, then reserve each team's
  // primary default anchor cell before overflow expansion so tight arenas (e.g. Jyx2Battle_2)
  // never let one team's overflow steal the opposing team's primary anchor cell.
  let playerSpawnOrder = collectExplicitTeamSlots('0', 'player_spawn');
  let enemySpawnOrder = collectExplicitTeamSlots('1', 'enemy_spawn');

  const explicitPlayerCount = playerSpawnOrder.length;
  const explicitEnemyCount = enemySpawnOrder.length;

  const centroidOf = (
    coords: GridCoord[]
  ): { x: number; y: number; z: number } | undefined => {
    if (coords.length === 0) return undefined;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let n = 0;
    for (const c of coords) {
      const w = worldCells[gridKey(c.col, c.row)];
      if (!w) continue;
      sx += w.x;
      sy += w.y;
      sz += w.z;
      n++;
    }
    return n > 0 ? { x: sx / n, y: sy / n, z: sz / n } : undefined;
  };
  const playerExplicitCenter = centroidOf(playerSpawnOrder);
  const enemyExplicitCenter = centroidOf(enemySpawnOrder);

  if (playerSpawnOrder.length === 0 && validPlayerDefaultAnchor) {
    const c = nearestFreeCell(
      validPlayerDefaultAnchor.x,
      validPlayerDefaultAnchor.y,
      validPlayerDefaultAnchor.z
    );
    if (c) {
      const k = gridKey(c.col, c.row);
      usedSpawnKeys.add(k);
      cells[k] = 'player_spawn';
      playerSpawnOrder.push(c);
    }
  }
  if (enemySpawnOrder.length === 0 && validEnemyDefaultAnchor) {
    const c = nearestFreeCell(
      validEnemyDefaultAnchor.x,
      validEnemyDefaultAnchor.y,
      validEnemyDefaultAnchor.z
    );
    if (c) {
      const k = gridKey(c.col, c.row);
      usedSpawnKeys.add(k);
      cells[k] = 'enemy_spawn';
      enemySpawnOrder.push(c);
    }
  }

  // Pass 2: Interleaved overflow expansion around valid team anchors.
  // Skip overflow for teams that already have a full explicit formation (>=6 / >=12) so stale or
  // swapped `default` anchors never pollute explicit battle{id} formations (createBattleState
  // already falls back to the nearest free cell if an extreme encounter exceeds explicit slots).
  const MAX_PLAYER_SPAWN_SLOTS = 16;
  const MAX_ENEMY_SPAWN_SLOTS = 48;
  const PLAYER_EXPLICIT_FULL_THRESHOLD = 6;
  const ENEMY_EXPLICIT_FULL_THRESHOLD = 12;

  const pickOverflowAnchor = (
    explicitCount: number,
    fullThreshold: number,
    rawDefault: { x: number; y: number; z: number } | undefined,
    validDefault: { x: number; y: number; z: number } | undefined,
    ownCenter: { x: number; y: number; z: number } | undefined,
    oppCenter: { x: number; y: number; z: number } | undefined
  ): { x: number; y: number; z: number } | undefined => {
    if (explicitCount >= fullThreshold) return undefined;
    if (explicitCount === 0) return validDefault;
    // Partial explicit group: preserve exact single-slot behavior when meta has no default anchor
    if (!rawDefault) return undefined;
    if (validDefault) {
      const conflictsWithOpp =
        ownCenter &&
        oppCenter &&
        Math.hypot(validDefault.x - oppCenter.x, validDefault.z - oppCenter.z) <
          Math.hypot(validDefault.x - ownCenter.x, validDefault.z - ownCenter.z);
      if (!conflictsWithOpp) return validDefault;
    }
    return ownCenter;
  };

  const playerOverflowAnchor = pickOverflowAnchor(
    explicitPlayerCount,
    PLAYER_EXPLICIT_FULL_THRESHOLD,
    rawPlayerDefaultAnchor,
    validPlayerDefaultAnchor,
    playerExplicitCenter,
    enemyExplicitCenter
  );
  const enemyOverflowAnchor = pickOverflowAnchor(
    explicitEnemyCount,
    ENEMY_EXPLICIT_FULL_THRESHOLD,
    rawEnemyDefaultAnchor,
    validEnemyDefaultAnchor,
    enemyExplicitCenter,
    playerExplicitCenter
  );

  const sortCandidatesNear = (
    anchor: { x: number; y: number; z: number } | undefined
  ) =>
    anchor
      ? [...validList].sort(
          (a, b) =>
            (a.x - anchor.x) ** 2 +
            (a.z - anchor.z) ** 2 -
            ((b.x - anchor.x) ** 2 + (b.z - anchor.z) ** 2)
        )
      : [];

  const playerCandidates = sortCandidatesNear(playerOverflowAnchor);
  const enemyCandidates = sortCandidatesNear(enemyOverflowAnchor);
  let pi = 0;
  let ei = 0;
  const takeNext = (
    candidates: typeof validList,
    cursor: number,
    out: GridCoord[],
    limit: number,
    cellKind: 'player_spawn' | 'enemy_spawn'
  ): { cursor: number; picked: boolean } => {
    if (out.length >= limit) return { cursor, picked: false };
    while (cursor < candidates.length) {
      const v = candidates[cursor++];
      const k = gridKey(v.coord.col, v.coord.row);
      if (usedSpawnKeys.has(k)) continue;
      usedSpawnKeys.add(k);
      cells[k] = cellKind;
      out.push(v.coord);
      return { cursor, picked: true };
    }
    return { cursor, picked: false };
  };
  while (true) {
    const r0 = takeNext(
      playerCandidates,
      pi,
      playerSpawnOrder,
      MAX_PLAYER_SPAWN_SLOTS,
      'player_spawn'
    );
    pi = r0.cursor;
    const r1 = takeNext(
      enemyCandidates,
      ei,
      enemySpawnOrder,
      MAX_ENEMY_SPAWN_SLOTS,
      'enemy_spawn'
    );
    ei = r1.cursor;
    if (!r0.picked && !r1.picked) break;
  }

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

export function getMovePoints(
  unit: BattleUnit,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): number {
  // `BuffDef.perStack.movePoints` adds to whatever the default or the MOD's hook decided.
  const withBuffMoves = (n: number) =>
    unit.role.tili <= 5 || (!unit.buffs && !hooks?.hasHook('battle.getBuffStats'))
      ? n
      : Math.max(0, n + Math.trunc(unitBuffStats(unit, hooks).movePoints));
  const defaultMove = () => {
    if (unit.role.tili <= 5) return 0;
    const itemsById = buildItemMap(mod);
    const eff = getEffectiveStats(unit.role, itemsById, hooks);
    const qinggong = eff.qinggong + unitBuffStats(unit, hooks).qinggong;
    return Math.max(0, Math.floor(qinggong / 15) - Math.floor(unit.role.hurt / 40));
  };
  if (hooks?.hasHook('rpg.getMovePoints')) {
    const out = hooks.invokeHookSync(
      'rpg.getMovePoints',
      { unit, role: unit.role },
      () => defaultMove()
    );
    const num = Number(out);
    if (Number.isFinite(num)) return withBuffMoves(Math.max(0, Math.floor(num)));
  }
  return withBuffMoves(defaultMove());
}

export function getActionRange(
  ability: number,
  mode: 'heal' | 'depoison' | 'use_poison' | 'anqi' = 'heal',
  unit?: BattleUnit,
  hooks?: CoreHookInvoker | null
): number {
  const defaultRange = (ab: number) => Math.floor(Math.max(0, ab) / 15) + 1;
  if (hooks?.hasHook('rpg.getActionRange')) {
    const out = hooks.invokeHookSync(
      'rpg.getActionRange',
      { mode, ability, unit },
      (ctx) => defaultRange(Number(ctx.ability) || ability)
    );
    const num = Number(out);
    if (Number.isFinite(num)) return Math.max(0, Math.floor(num));
  }
  return defaultRange(ability);
}

export function getUsableBattleSkills(
  unit: BattleUnit,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): RoleInstance['skills'] {
  const defaultSkills = () =>
    unit.role.skills.filter((sk) => Boolean(mod.skills.find((s) => s.id === sk.skillId)));
  if (hooks?.hasHook('battle.getUsableSkills')) {
    const out = hooks.invokeHookSync(
      'battle.getUsableSkills',
      { unit, skills: defaultSkills() },
      (ctx) => toLuaArray<RoleInstance['skills'][number]>(ctx.skills)
    );
    return toLuaArray<RoleInstance['skills'][number]>(out).filter(
      (s) => s && typeof s.skillId === 'string'
    );
  }
  return defaultSkills();
}

export function getSkillTiliCost(skill: SkillDef): number {
  if (skill.damageType === 0 || skill.damageType === 1) return 3;
  if (skill.damageType === 2 || skill.damageType === 3) return 2;
  if (skill.damageType === 4) return 4;
  return skill.tiliCost;
}

export function getSkillMinTiliToUse(skill: SkillDef): number {
  return skill.damageType !== undefined ? 10 : skill.tiliCost;
}

export function getSkillNeedMp(skill: SkillDef, level: number): number {
  if (skill.damageType !== undefined) {
    return skill.mpCost * Math.floor((Math.max(1, level) + 1) / 2);
  }
  return skill.mpCost;
}

const ENEMY_ROLE_NUMBER_KEYS = new Set<keyof RoleInstance>([
  'sex', 'level', 'exp', 'hp', 'maxHp', 'mp', 'maxMp', 'tili', 'hurt', 'poison', 'attack', 'defence',
  'qinggong', 'iq', 'heal', 'usePoison', 'dePoison', 'antiPoison', 'quanzhang', 'yujian',
  'shuadao', 'qimen', 'anqi', 'wuxuechangshi', 'pinde', 'shengwang', 'attackPoison', 'hpInc',
]);

/**
 * Applies a battle slot's `role` override (BattleDef.enemies[].role / dynamic battle specs) to a
 * freshly created enemy. Unknown keys are ignored; `hp`/`mp` follow the new max unless given.
 */
export function applyEnemyRoleOverride(
  role: RoleInstance,
  patch: Record<string, unknown> | undefined,
  name?: string
): RoleInstance {
  const next: RoleInstance = { ...role, skills: role.skills.map((s) => ({ ...s })) };
  if (name) next.name = name;
  if (!patch) return next;
  for (const [key, raw] of Object.entries(patch)) {
    if (ENEMY_ROLE_NUMBER_KEYS.has(key as keyof RoleInstance)) {
      const num = Number(raw);
      if (Number.isFinite(num)) (next as unknown as Record<string, number>)[key] = Math.trunc(num);
    }
  }
  if (typeof patch.mpType === 'string' && ['yin', 'yang', 'harmony'].includes(patch.mpType)) {
    next.mpType = patch.mpType as RoleInstance['mpType'];
  }
  if (typeof patch.zuoyouhubo === 'boolean') next.zuoyouhubo = patch.zuoyouhubo;
  for (const key of ['weaponId', 'armorId', 'xiulianItemId'] as const) {
    if (typeof patch[key] === 'string') next[key] = patch[key] as string;
    else if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] == null) next[key] = undefined;
  }
  if (typeof patch.name === 'string' && patch.name) next.name = patch.name;
  if (Array.isArray(patch.skills)) {
    next.skills = patch.skills
      .filter((s): s is { skillId: unknown; level?: unknown } => Boolean(s) && typeof s === 'object')
      .map((s) => ({
        skillId: String(s.skillId),
        level: Math.max(1, Math.min(getModRules().maxSkillLevel, Math.trunc(Number(s.level) || 1))),
        exp: 0,
      }))
      .filter((s) => s.skillId && s.skillId !== 'undefined');
  }
  if (patch.hp === undefined) next.hp = next.maxHp;
  if (patch.mp === undefined) next.mp = next.maxMp;
  next.hp = Math.max(1, Math.min(next.maxHp, next.hp));
  next.mp = Math.max(0, Math.min(next.maxMp, next.mp));
  return next;
}

function finiteInt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : undefined;
}

/** MP drain / gain a damage hook asked for (吸内、北冥), with popups. */
function applyDamageMpDeltas(
  caster: BattleUnit,
  target: BattleUnit,
  extra: Partial<DamageHookResult>,
  popups: CombatPopup[],
  casterMaxMp?: number,
  targetMaxMp?: number
): void {
  const caps = getModRules().attrCaps;
  const maxMpDelta = finiteInt(extra.casterMaxMpDelta) ?? 0;
  if (maxMpDelta !== 0) {
    const casterMaxMpCap =
      caster.team === 'player'
        ? Math.max(caster.role.maxMp, caps.maxMp)
        : Number.MAX_SAFE_INTEGER;
    caster.role.maxMp = Math.max(0, Math.min(casterMaxMpCap, caster.role.maxMp + maxMpDelta));
  }
  const tMax = Math.max(target.role.maxMp, targetMaxMp ?? target.role.maxMp);
  const cMax = Math.max(caster.role.maxMp, (casterMaxMp ?? caster.role.maxMp) + maxMpDelta);
  const tDelta = finiteInt(extra.targetMpDelta) ?? 0;
  if (tDelta !== 0) {
    target.role.mp = Math.max(0, Math.min(tMax, target.role.mp + tDelta));
    popups.push({ id: makePopupId('tmp', target.unitId), col: target.col, row: target.row, text: `${tDelta > 0 ? '+' : ''}${tDelta}`, tone: 'mp' });
  }
  const cDelta = finiteInt(extra.casterMpDelta) ?? 0;
  if (cDelta !== 0) {
    caster.role.mp = Math.max(0, Math.min(cMax, caster.role.mp + cDelta));
    popups.push({ id: makePopupId('cmp', caster.unitId), col: caster.col, row: caster.row, text: `${cDelta > 0 ? '+' : ''}${cDelta}`, tone: 'mp' });
  }
}

export function calMaxLevelByMp(mp: number, maxLevel: number, mpCost: number): number {
  const clampedMax = Math.max(1, Math.min(getModRules().maxSkillLevel, maxLevel));
  if (mpCost <= 0) return clampedMax;
  const maxIdx = clampedMax - 1;
  const idx = Math.max(0, Math.min(maxIdx, Math.floor(mp / (mpCost * 2)) * 2 - 1));
  return idx + 1;
}

export function getSkillParamsForLevel(
  skill: SkillDef,
  level: number
): { power: number; castRange: number; coverSize: number; addMp: number; killMp: number } {
  if (skill.levels && skill.levels.length > 0) {
    const idx = Math.max(0, Math.min(skill.levels.length - 1, level - 1));
    const raw = skill.levels[idx];
    if (skill.coverType === 'LINE') {
      return {
        power: raw.power,
        castRange: 1,
        coverSize: Math.max(1, raw.castRange),
        addMp: raw.addMp,
        killMp: raw.killMp,
      };
    }
    if (skill.coverType === 'CROSS') {
      return {
        power: raw.power,
        castRange: 0,
        coverSize: Math.max(1, raw.castRange),
        addMp: raw.addMp,
        killMp: raw.killMp,
      };
    }
    if (skill.coverType === 'POINT') {
      return {
        power: raw.power,
        castRange: raw.castRange,
        coverSize: 1,
        addMp: raw.addMp,
        killMp: raw.killMp,
      };
    }
    return {
      power: raw.power,
      castRange: raw.castRange,
      coverSize: Math.max(0, raw.coverSize - 1),
      addMp: raw.addMp,
      killMp: raw.killMp,
    };
  }
  if (skill.coverType === 'LINE') {
    return {
      power: skill.basePower + (level - 1) * skill.levelBonus,
      castRange: 1,
      coverSize: Math.max(1, skill.coverSize),
      addMp: 0,
      killMp: 0,
    };
  }
  if (skill.coverType === 'POINT') {
    return {
      power: skill.basePower + (level - 1) * skill.levelBonus,
      castRange: skill.castRange,
      coverSize: 1,
      addMp: 0,
      killMp: 0,
    };
  }
  if (skill.coverType === 'RECT') {
    return {
      power: skill.basePower + (level - 1) * skill.levelBonus,
      castRange: skill.castRange,
      coverSize: Math.max(0, skill.coverSize - 1),
      addMp: 0,
      killMp: 0,
    };
  }
  return {
    power: skill.basePower + (level - 1) * skill.levelBonus,
    castRange: skill.castRange,
    coverSize: Math.max(1, skill.coverSize),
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

function cloneUnit(u: BattleUnit): BattleUnit {
  return {
    ...u,
    role: {
      ...u.role,
      skills: u.role.skills.map((s) => ({ ...s })),
    },
    ...(u.buffs ? { buffs: { ...u.buffs } } : {}),
    ...(u.buffTurns ? { buffTurns: { ...u.buffTurns } } : {}),
    ...(u.tags ? { tags: { ...u.tags } } : {}),
    ...(u.items ? { items: u.items.map((e) => ({ ...e })) } : {}),
  };
}

/** Changes `sdk.battle.updateUnit` may make to a unit on the field. */
export interface BattleUnitPatch {
  /** Role fields to set (hp / mp are kept within their max; skills replace the list). */
  role?: Partial<RoleInstance>;
  /** Tags to merge; a `null` value removes that tag. */
  tags?: Record<string, unknown>;
  /** Replaces the unit's own supply (`[]` empties it, `null` removes it). */
  items?: InventoryEntry[] | null;
}

const NUMERIC_ROLE_KEYS_NOT_PATCHABLE = new Set(['characterId']);

/** Applies a `BattleUnitPatch` in place (the unit belongs to a working copy of the battle). */
export function applyBattleUnitPatch(
  unit: BattleUnit,
  patch: BattleUnitPatch,
  mod?: ModPackage,
  hooks?: CoreHookInvoker | null
): void {
  if (patch.role && typeof patch.role === 'object') {
    const role = unit.role as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch.role)) {
      if (NUMERIC_ROLE_KEYS_NOT_PATCHABLE.has(k) || v === undefined) continue;
      if (k === 'skills') {
        if (Array.isArray(v)) {
          unit.role.skills = v
            .filter((s) => s && s.skillId != null)
            .map((s) => ({
              skillId: String(s.skillId),
              level: Math.max(1, Math.min(getModRules().maxSkillLevel, Math.floor(Number(s.level) || 1))),
              exp: Math.max(0, Math.floor(Number(s.exp) || 0)),
            }));
        }
        continue;
      }
      const cur = role[k];
      if (typeof cur === 'number') {
        if (typeof v === 'number' && Number.isFinite(v)) role[k] = Math.trunc(v);
      } else if (cur === undefined || typeof cur === typeof v) {
        role[k] = structuredClone(v);
      }
    }
    unit.role.maxHp = Math.max(1, unit.role.maxHp);
    const eff = mod ? getEffectiveStats(unit.role, cachedItemMap(mod), hooks) : null;
    const maxHpCap = Math.max(unit.role.maxHp, eff?.maxHp ?? unit.role.maxHp);
    const maxMpCap = Math.max(unit.role.maxMp, eff?.maxMp ?? unit.role.maxMp);
    unit.role.hp = Math.max(0, Math.min(maxHpCap, unit.role.hp));
    unit.role.mp = Math.max(0, Math.min(maxMpCap, unit.role.mp));
    if (unit.role.hp <= 0) unit.alive = false;
  }
  if (patch.tags && typeof patch.tags === 'object') {
    const tags = { ...(unit.tags ?? {}) };
    for (const [k, v] of Object.entries(patch.tags)) {
      if (v === null) delete tags[k];
      else tags[k] = structuredClone(v);
    }
    unit.tags = tags;
  }
  if (patch.items === null) delete unit.items;
  else if (Array.isArray(patch.items)) {
    unit.items = patch.items
      .filter((e) => e && e.itemId != null && Number(e.count) >= 1)
      .map((e) => ({ itemId: String(e.itemId), count: Math.floor(Number(e.count)) }));
  }
}

/** A unit's buff totals (`BuffDef.perStack` × stacks), as the MOD's `battle.getBuffStats` hook adjusts them. */
function unitBuffStats(unit: BattleUnit, hooks?: CoreHookInvoker | null): BuffStatTotals {
  const base = unit.buffs ? sumBuffStats(unit) : EMPTY_BUFF_STATS;
  if (!hooks?.hasHook('battle.getBuffStats')) return base;
  const out = hooks.invokeHookSync('battle.getBuffStats', { unit, stats: { ...base } }, (ctx) => ctx.stats);
  if (!out || typeof out !== 'object') return base;
  const o = out as Partial<Record<keyof BuffStatTotals, unknown>>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    attack: num(o.attack, base.attack),
    defence: num(o.defence, base.defence),
    qinggong: num(o.qinggong, base.qinggong),
    movePoints: num(o.movePoints, base.movePoints),
    damageDealtPct: num(o.damageDealtPct, base.damageDealtPct),
    damageTakenPct: num(o.damageTakenPct, base.damageTakenPct),
  };
}

/** `buffTurns` after a hook: the hook's own edit wins, else live `sdk.battle.*` changes; only held buffs. */
function mergedBuffTurns(
  returned: unknown,
  live: Record<string, number> | undefined,
  snap: Record<string, number> | undefined,
  buffs: Record<string, number> | undefined
): { buffTurns: Record<string, number> | undefined } {
  const ret = returned && typeof returned === 'object' ? (returned as Record<string, unknown>) : undefined;
  const src = !ret || stableJson(ret) === stableJson(snap) ? live : ret;
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(src ?? {})) {
    const n = Math.trunc(Number(v));
    if (Number.isFinite(n) && n > 0 && (buffs?.[id] ?? 0) > 0) out[id] = n;
  }
  return { buffTurns: Object.keys(out).length ? out : undefined };
}

/** What a `battle.onBuffTick` hook returned, over the engine's default outcome. */
function normalizeBuffTick(out: unknown, base: BuffTickOutcome): BuffTickOutcome {
  if (!out || typeof out !== 'object') return base;
  const o = out as Partial<Record<keyof BuffTickOutcome, unknown>>;
  const int = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : d);
  const turns = o.turns === null ? undefined : o.turns === undefined ? base.turns : int(o.turns, base.turns ?? 0) || undefined;
  return {
    hp: int(o.hp, base.hp),
    mp: int(o.mp, base.mp),
    poison: int(o.poison, base.poison),
    stacks: Math.max(0, int(o.stacks, base.stacks)),
    turns,
    expired: typeof o.expired === 'boolean' ? o.expired : base.expired,
  };
}

/**
 * Ticks the declared buffs of one unit that tick in `phase` (its turn start or end): per-turn HP / MP /
 * poison, countdown and expiry, each through the MOD's `battle.onBuffTick` hook. Buff damage never
 * kills (HP stays ≥ 1, like poison). Mutates `units`.
 */
function tickUnitBuffs(
  state: BattleState,
  units: BattleUnit[],
  unitId: string,
  phase: 'turnStart' | 'turnEnd',
  hooks?: CoreHookInvoker | null,
  mod?: ModPackage
): { popups: CombatPopup[]; logs: string[] } {
  const popups: CombatPopup[] = [];
  const logs: string[] = [];
  const unit = units.find((u) => u.unitId === unitId);
  if (!unit?.alive || !unit.buffs) return { popups, logs };
  const unitEff = mod ? getEffectiveStats(unit.role, cachedItemMap(mod), hooks) : null;
  const maxHpCap = Math.max(unit.role.maxHp, unitEff?.maxHp ?? unit.role.maxHp);
  const maxMpCap = Math.max(unit.role.maxMp, unitEff?.maxMp ?? unit.role.maxMp);
  const working: BattleState = { ...state, units };
  for (const [id, stacks] of Object.entries({ ...unit.buffs })) {
    if (!(stacks > 0)) continue;
    const def = getBuffDef(id);
    if (!def || (def.tickOn ?? 'turnEnd') !== phase) continue;
    const turns = unit.buffTurns?.[id];
    const base = defaultBuffTick(def, stacks, turns);
    const res = hooks?.hasHook('battle.onBuffTick')
      ? normalizeBuffTick(
          runWithBattle(hooks, working, () =>
            hooks.invokeHookSync(
              'battle.onBuffTick',
              { state: working, unit, buffId: id, def, phase, stacks, turns, result: { ...base } },
              (ctx) => ctx.result
            )
          ),
          base
        )
      : base;
    const name = tMod(unit.role.name);
    const buffName = tMod(def.name);
    const at = { col: unit.col, row: unit.row };
    if (res.hp < 0) {
      const loss = Math.min(Math.max(0, unit.role.hp - 1), -res.hp);
      if (loss > 0) {
        unit.role.hp -= loss;
        popups.push({ id: makePopupId(`buff_${id}_hp`), ...at, text: `-${loss}`, tone: 'damage' });
        logs.push(t('{name} 受【{buff}】影响，损失 {n} 点生命。', { name, buff: buffName, n: loss }));
      }
    } else if (res.hp > 0) {
      const gain = Math.min(res.hp, Math.max(0, maxHpCap - unit.role.hp));
      if (gain > 0) {
        unit.role.hp += gain;
        popups.push({ id: makePopupId(`buff_${id}_hp`), ...at, text: `+${gain}`, tone: 'heal' });
        logs.push(t('{name} 受【{buff}】影响，恢复 {n} 点生命。', { name, buff: buffName, n: gain }));
      }
    }
    if (res.mp) {
      const mp = Math.max(0, Math.min(maxMpCap, unit.role.mp + res.mp));
      if (mp !== unit.role.mp) {
        popups.push({ id: makePopupId(`buff_${id}_mp`), ...at, text: (mp > unit.role.mp ? '+' : '') + (mp - unit.role.mp), tone: 'mp' });
        unit.role.mp = mp;
      }
    }
    if (res.poison) {
      unit.role.poison = Math.max(0, Math.min(getModRules().attrCaps.poison, unit.role.poison + res.poison));
    }
    if (res.stacks <= 0) {
      const rest: Record<string, number> = { ...unit.buffs };
      delete rest[id];
      unit.buffs = rest;
      setBuffTurnsOn(unit, id, undefined);
      logs.push(t('{name} 的【{buff}】消失了。', { name, buff: buffName }));
    } else {
      unit.buffs = { ...unit.buffs, [id]: res.stacks };
      setBuffTurnsOn(unit, id, res.turns);
    }
  }
  return { popups, logs };
}

function runWithBattle<T>(
  hooks: CoreHookInvoker | null | undefined,
  state: BattleState,
  fn: () => T
): T {
  return hooks?.withActiveBattle ? hooks.withActiveBattle(state, fn) : fn();
}

// ---- Battle speed (player setting; `sdk.battle.setSpeed`) ----

export const BATTLE_SPEED_MIN = 0.5;
export const BATTLE_SPEED_MAX = 8;
/** Speeds the HUD speed button cycles through unless a MOD sets its own (`rules.battleSpeedSteps`). */
export const DEFAULT_BATTLE_SPEED_STEPS: readonly number[] = [1, 2, 3];

/** Clamps a speed scale to 0.5–8 (step 0.05); anything invalid becomes 1. */
export function clampBattleSpeed(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.max(BATTLE_SPEED_MIN, Math.min(BATTLE_SPEED_MAX, n)) * 20) / 20;
}

/** Multiplier for animation waits at a speed scale (1× → 1, 2× → 0.55, as before; 4× → ≈0.30). */
export function battleSpeedFactor(speed: number): number {
  return Math.pow(0.55, Math.log2(clampBattleSpeed(speed)));
}

/** The step after `current` in `steps` (wraps around). */
export function nextBattleSpeed(current: number, steps: readonly number[] = DEFAULT_BATTLE_SPEED_STEPS): number {
  const list = Array.from(new Set(steps.map(clampBattleSpeed))).sort((a, b) => a - b);
  if (list.length === 0) return 1;
  const cur = clampBattleSpeed(current);
  return list.find((s) => s > cur + 1e-6) ?? list[0];
}

// ---- AI control / action gating ----

/** Whether the AI plays this unit's turn: enemies, Auto-Battle, or the `engine.forceAI` tag. */
export function isUnitAIControlled(unit: BattleUnit, autoBattle: boolean): boolean {
  return unit.team === 'enemy' || autoBattle || Boolean(unit.tags?.[ENGINE_FORCE_AI_TAG]);
}

/**
 * Built-in commands a MOD hid or disabled for `unit` (`ui.getBattleHudExtra` →
 * `hiddenActions` + `disabledActions`). Action entry points refuse these, AI included.
 */
export function getBlockedBattleActions(
  state: BattleState,
  unit: BattleUnit,
  hooks?: CoreHookInvoker | null
): Set<BattleActionKind> {
  const blocked = new Set<BattleActionKind>();
  if (!hooks?.hasHook('ui.getBattleHudExtra')) return blocked;
  const out = runWithBattle(hooks, state, () =>
    hooks.invokeHookSync('ui.getBattleHudExtra', { battle: state, activeUnit: unit }, () => null)
  ) as BattleHudExtraData | null;
  if (!out || typeof out !== 'object') return blocked;
  for (const k of [...toLuaArray<string>(out.hiddenActions), ...toLuaArray<string>(out.disabledActions)]) {
    blocked.add(String(k) as BattleActionKind);
  }
  return blocked;
}

function blockedActionResult(state: BattleState): ActionResult {
  return { state, ok: false, reason: t('该行动当前不可用') };
}

function isActionBlocked(
  state: BattleState,
  unit: BattleUnit,
  kinds: BattleActionKind[],
  hooks?: CoreHookInvoker | null
): boolean {
  if (!hooks?.hasHook('ui.getBattleHudExtra')) return false;
  const blocked = getBlockedBattleActions(state, unit, hooks);
  return kinds.some((k) => blocked.has(k));
}

// ---- Spawning / team changes (`sdk.battle.spawnUnit`, `battle.onPartySelected` extra units) ----

function isSpawnCellFree(grid: BattleGridConfig, units: BattleUnit[], c: GridCoord): boolean {
  return !isCellBlocked(grid, c) && !units.some((u) => u.alive && u.col === c.col && u.row === c.row);
}

function nearestFreeCell(grid: BattleGridConfig, units: BattleUnit[], from: GridCoord, allowSelf: boolean): GridCoord {
  if (allowSelf && isSpawnCellFree(grid, units, from)) return from;
  const maxRad = Math.max(grid.cols, grid.rows) * 2;
  for (let rad = 1; rad <= maxRad; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      const dc = rad - Math.abs(dr);
      for (const c of dc === 0 ? [0] : [dc, -dc]) {
        const cand = { col: from.col + c, row: from.row + dr };
        if (isSpawnCellFree(grid, units, cand)) return cand;
      }
    }
  }
  return from;
}

/** Builds the role of a unit to spawn (see `SpawnBattleUnitOptions` for the order of steps). */
export function buildSpawnRole(
  mod: ModPackage,
  units: BattleUnit[],
  opts: SpawnBattleUnitOptions
): RoleInstance | null {
  let role: RoleInstance;
  const source = opts.cloneOfUnitId ? units.find((u) => u.unitId === String(opts.cloneOfUnitId)) : undefined;
  if (source) {
    role = structuredClone(source.role);
  } else {
    const ch =
      mod.characters.find((c) => c.id === String(opts.characterId ?? '')) ??
      (opts.cloneOfUnitId ? undefined : mod.characters[0]);
    if (!ch) return null;
    role = createRoleInstance(ch);
  }
  const scale = opts.attrScale;
  const r = role as unknown as Record<string, number>;
  const scaleField = (key: string, f: number) => {
    if (typeof r[key] !== 'number' || !Number.isFinite(f) || f < 0) return;
    r[key] = Math.round(r[key] * f);
  };
  if (typeof scale === 'number' && scale > 0 && scale !== 1) {
    for (const key of ['maxHp', 'maxMp', 'attack', 'defence', 'hp', 'mp']) scaleField(key, scale);
  } else if (scale && typeof scale === 'object') {
    for (const [key, f] of Object.entries(scale)) {
      if (key === 'level' || key === 'skills') continue;
      scaleField(key, Number(f));
      if (key === 'maxHp' && scale.hp === undefined) scaleField('hp', Number(f));
      if (key === 'maxMp' && scale.mp === undefined) scaleField('mp', Number(f));
    }
  }
  role.maxHp = Math.max(1, role.maxHp);
  const spawnItems = cachedItemMap(mod);
  const preEff = getEffectiveStats(role, spawnItems);
  role.hp = Math.max(1, Math.min(Math.max(role.maxHp, preEff.maxHp), role.hp));
  role.mp = Math.max(0, Math.min(Math.max(role.maxMp, preEff.maxMp), role.mp));
  if (opts.role && typeof opts.role === 'object') {
    const patch = opts.role as Record<string, unknown>;
    // Keep current hp / mp unless the override changes them or their max.
    const keepHp = patch.hp === undefined && patch.maxHp === undefined ? role.hp : undefined;
    const keepMp = patch.mp === undefined && patch.maxMp === undefined ? role.mp : undefined;
    role = applyEnemyRoleOverride(role, patch);
    const postEff = getEffectiveStats(role, spawnItems);
    const maxHpCap = Math.max(role.maxHp, postEff.maxHp);
    const maxMpCap = Math.max(role.maxMp, postEff.maxMp);
    if (keepHp !== undefined) role.hp = Math.max(1, Math.min(maxHpCap, keepHp));
    if (keepMp !== undefined) role.mp = Math.max(0, Math.min(maxMpCap, keepMp));
    if (Array.isArray(patch.skills)) {
      // Keep the exp of skills given as full entries.
      role.skills = role.skills.map((s, i) => {
        const raw = (patch.skills as Array<{ exp?: unknown }>)[i];
        const exp = Number(raw?.exp);
        return Number.isFinite(exp) ? { ...s, exp: Math.max(0, Math.trunc(exp)) } : s;
      });
    }
  }
  if (opts.name) role.name = String(opts.name);
  if (typeof opts.hpRatio === 'number' && opts.hpRatio > 0 && opts.hpRatio <= 1) {
    const ratioEff = getEffectiveStats(role, spawnItems);
    role.hp = Math.max(1, Math.round(Math.max(role.maxHp, ratioEff.maxHp) * opts.hpRatio));
  }
  return role;
}

/**
 * Adds a unit to `state` in place (units + turn order) and returns it, or `null` when neither
 * `characterId` nor `cloneOfUnitId` resolves.
 */
export function spawnBattleUnitInState(
  mod: ModPackage,
  state: Pick<BattleState, 'grid' | 'units' | 'turnOrder'>,
  opts: SpawnBattleUnitOptions
): BattleUnit | null {
  const role = buildSpawnRole(mod, state.units, opts);
  if (!role) return null;
  const source = opts.cloneOfUnitId ? state.units.find((u) => u.unitId === String(opts.cloneOfUnitId)) : undefined;
  const team: 'player' | 'enemy' = opts.team === 'enemy' || opts.team === 'player' ? opts.team : (source?.team ?? 'player');
  const near = opts.nearUnitId ? state.units.find((u) => u.unitId === String(opts.nearUnitId)) : undefined;
  const hasPos = typeof opts.col === 'number' && typeof opts.row === 'number';
  const anchor: GridCoord = hasPos
    ? { col: Math.trunc(opts.col as number), row: Math.trunc(opts.row as number) }
    : near
      ? { col: near.col, row: near.row }
      : { col: Math.floor(state.grid.cols / 2), row: Math.floor(state.grid.rows / 2) };
  const pos = nearestFreeCell(state.grid, state.units, anchor, !near || hasPos);

  const used = new Set(state.units.map((u) => u.unitId));
  let uid = opts.unitId && !used.has(String(opts.unitId)) ? String(opts.unitId) : '';
  if (!uid) {
    const prefix = opts.unitIdPrefix ? String(opts.unitIdPrefix) : `${team}_spawn_${role.characterId}`;
    let n = state.units.length + 1;
    while (used.has(`${prefix}_${n}`)) n++;
    uid = `${prefix}_${n}`;
  }
  const buffs = opts.buffs && typeof opts.buffs === 'object'
    ? Object.fromEntries(Object.entries(opts.buffs).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]))
    : {};
  const unit: BattleUnit = {
    unitId: uid,
    team,
    role,
    col: pos.col,
    row: pos.row,
    facingRotY: near?.facingRotY ?? (team === 'player' ? 0 : Math.PI),
    hasMoved: false,
    hasActed: false,
    isWaiting: false,
    alive: true,
    buffs,
    tags: opts.tags && typeof opts.tags === 'object' ? structuredClone(opts.tags) : {},
  };
  state.units.push(unit);
  if (!state.turnOrder.includes(uid)) state.turnOrder.push(uid);
  return unit;
}

/** Moves a unit to the other side in place (charm, defection…). Returns `false` if it is not on the field. */
export function setBattleUnitTeam(state: Pick<BattleState, 'units'>, unitId: string, team: 'player' | 'enemy'): boolean {
  const u = state.units.find((x) => x.unitId === String(unitId));
  if (!u || (team !== 'player' && team !== 'enemy')) return false;
  u.team = team;
  return true;
}

function stableJson(v: unknown): string {
  if (!v || typeof v !== 'object') return '';
  const keys = Object.keys(v as Record<string, unknown>).sort();
  if (keys.length === 0) return '';
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (v as Record<string, unknown>)[k];
  return JSON.stringify(out);
}

function normalizeUnitsFromHook(
  raw: unknown,
  fallback: BattleUnit[],
  preHookSnap?: BattleUnit[]
): BattleUnit[] {
  const arr = toLuaArray<BattleUnit>(raw);
  if (arr.length === 0) return fallback;
  const byId = new Map(fallback.map((u) => [u.unitId, u]));
  const snapById = preHookSnap ? new Map(preHookSnap.map((u) => [u.unitId, u])) : null;
  const seenIds = new Set<string>();
  const result = arr.map((u) => {
    seenIds.add(u.unitId);
    const fb = byId.get(u.unitId);
    const snap = snapById?.get(u.unitId);
    const baseRole = fb?.role ?? u.role;
    const roleSkills =
      u.role?.skills !== undefined
        ? toLuaArray<RoleInstance['skills'][number]>(u.role.skills).map((s) => ({
            skillId: String(s.skillId),
            level: Number(s.level) || 1,
            exp: Number(s.exp) || 0,
          }))
        : baseRole.skills;

    const parseBuffs = (src: unknown): Record<string, number> | undefined => {
      if (!src || typeof src !== 'object') return undefined;
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) out[k] = n;
      }
      return Object.keys(out).length > 0 ? out : undefined;
    };

    const returnedBuffs = parseBuffs(u.buffs);
    const liveBuffs = fb?.buffs;
    const snapBuffs = snap?.buffs;
    // 3-way merge: if Lua didn't mutate `u.buffs` directly (matches pre-hook snapshot), preserve live `jyx3.battle.setBuff` mutations!
    const finalBuffs =
      snap && stableJson(returnedBuffs) === stableJson(snapBuffs)
        ? liveBuffs
        : (returnedBuffs ?? liveBuffs);

    const returnedTags =
      u.tags && typeof u.tags === 'object' && Object.keys(u.tags as Record<string, unknown>).length > 0
        ? { ...(u.tags as Record<string, unknown>) }
        : undefined;
    const liveTags = fb?.tags;
    const snapTags = snap?.tags;
    const finalTags =
      snap && stableJson(returnedTags) === stableJson(snapTags)
        ? liveTags
        : (returnedTags ?? liveTags);

    return {
      ...(fb ?? {}),
      ...u,
      role: {
        ...baseRole,
        ...(u.role ?? {}),
        skills: roleSkills,
      },
      ...(finalBuffs ? { buffs: { ...finalBuffs } } : { buffs: undefined }),
      ...mergedBuffTurns(u.buffTurns, fb?.buffTurns, snap?.buffTurns, finalBuffs),
      ...(finalTags ? { tags: { ...finalTags } } : { tags: undefined }),
    } as BattleUnit;
  });

  // Preserve units spawned via `jyx3.battle.spawnUnit(...)` during the hook
  if (snapById) {
    for (const fb of fallback) {
      if (!seenIds.has(fb.unitId) && !snapById.has(fb.unitId)) {
        result.push(fb);
      }
    }
  }
  return result;
}

function normalizePopupsFromHook(
  raw: unknown,
  prefix: string,
  defaultCoord?: GridCoord
): CombatPopup[] {
  const arr = toLuaArray<Partial<CombatPopup>>(raw);
  const out: CombatPopup[] = [];
  const seenIds = new Set<string>();
  arr.forEach((p, idx) => {
    if (!p || typeof p.text !== 'string' || !p.text) return;
    const tone =
      p.tone === 'damage' ||
      p.tone === 'heal' ||
      p.tone === 'poison' ||
      p.tone === 'info' ||
      p.tone === 'hurt' ||
      p.tone === 'mp' ||
      p.tone === 'item'
        ? p.tone
        : 'info';
    const rawId = typeof p.id === 'string' && p.id ? p.id : makePopupId(prefix, String(idx));
    const uniqueId = seenIds.has(rawId) ? makePopupId(rawId, String(idx)) : rawId;
    seenIds.add(uniqueId);
    out.push({
      id: uniqueId,
      col: typeof p.col === 'number' ? p.col : (defaultCoord?.col ?? 0),
      row: typeof p.row === 'number' ? p.row : (defaultCoord?.row ?? 0),
      text: p.text,
      tone,
      ...popupStyle(p.color, p.scale),
    });
  });
  return out;
}

let nextBattleSessionSeq = 1;

export interface CreateBattleStateOptions {
  extraUnits?: BattleExtraUnitSpec[];
  /** Live saved roles (`runtime.allRoles` overlaid with `runtime.party`) used for enemies and non-party guests. */
  allRoles?: Record<string, RoleInstance>;
  /** Resolved live enemy item supplies (accounting for joined initial item transfers and `NPCGetItem`). */
  roleItems?: Record<string, InventoryEntry[]>;
}

function cloneAndRecoverRole(
  source: RoleInstance,
  itemsById: Map<string, ItemDef>,
  hooks?: CoreHookInvoker | null
): RoleInstance {
  const cloned: RoleInstance = {
    ...source,
    skills: source.skills.map((s) => ({ ...s })),
  };
  const eff = getEffectiveStats(cloned, itemsById, hooks);
  cloned.hp = Math.max(1, eff.maxHp);
  cloned.mp = Math.max(0, eff.maxMp);
  cloned.tili = getRoleMaxTili(cloned, hooks);
  cloned.hurt = 0;
  cloned.poison = 0;
  return cloned;
}

function createBattleStateImpl(
  battleDef: BattleDef,
  party: RoleInstance[],
  mod: ModPackage,
  battleMeta?: BattleMetaGridSource | null,
  hooks?: CoreHookInvoker | null,
  opts?: CreateBattleStateOptions
): BattleState {
  const scene = mod.scenes.find((s) => s.id === battleDef.sceneId) ?? mod.scenes[0];
  const hasCustomBattleSceneGrid =
    Boolean(scene?.isBattleScene && scene.battleGrid && Object.keys(scene.battleGrid.cells).length > 0);
  const grid: BattleGridConfig =
    battleDef.battleGrid ??
    (hasCustomBattleSceneGrid ? scene.battleGrid : null) ??
    (battleMeta ? buildGridFromBattleMeta(battleMeta, battleDef.id) : null) ??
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

  const itemsById = cachedItemMap(mod);
  let activeParty: RoleInstance[] = [];
  if (battleDef.autoTeamMates && battleDef.autoTeamMates.length > 0) {
    for (const cid of battleDef.autoTeamMates) {
      const inParty = party.find((p) => p.characterId === cid);
      if (inParty) {
        activeParty.push(inParty);
      } else {
        const fromAll = opts?.allRoles?.[cid];
        if (fromAll) {
          activeParty.push(cloneAndRecoverRole(fromAll, itemsById, hooks));
        } else {
          const def = mod.characters.find((c) => c.id === cid);
          if (def) activeParty.push(createRoleInstance(def));
        }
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
    const liveRole = opts?.allRoles?.[slot.characterId];
    if (!charDef && !liveRole) return;
    let role = liveRole
      ? cloneAndRecoverRole(liveRole, itemsById, hooks)
      : createRoleInstance(charDef!);
    if (slot.levelOverride && slot.levelOverride > role.level) {
      const diff = slot.levelOverride - role.level;
      role.level = slot.levelOverride;
      role.maxHp += diff * role.hpInc;
      role.hp = Math.max(role.hp, role.maxHp);
      role.attack += diff * 3;
      role.defence += diff * 2;
    }
    if (slot.role || slot.name) role = applyEnemyRoleOverride(role, slot.role, slot.name);
    const pos = claimFreeCell([
      ...enemySpawns.slice(idx),
      ...enemySpawns.slice(0, idx),
    ]);
    const enemyItems =
      slot.items !== undefined
        ? slot.items
        : (opts?.roleItems?.[slot.characterId] ?? charDef?.items);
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
      ...(slot.tags ? { tags: structuredClone(slot.tags) } : {}),
      ...(enemyItems?.length ? { items: enemyItems.map((e) => ({ ...e })) } : {}),
    });
  });

  // Extra units a MOD adds at deployment (`battle.onPartySelected` → `extraUnits`: summons, guests).
  const extraUnits = toLuaArray<BattleExtraUnitSpec>(opts?.extraUnits ?? []);
  extraUnits.forEach((spec, idx) => {
    if (!spec || typeof spec !== 'object') return;
    const team = spec.team === 'enemy' ? 'enemy' : 'player';
    const near = spec.nearCharacterId
      ? units.find((u) => u.team === team && u.role.characterId === String(spec.nearCharacterId))
      : undefined;
    const hasPos = typeof spec.col === 'number' && typeof spec.row === 'number';
    const spawns = team === 'player' ? playerSpawns : enemySpawns;
    const offset = units.filter((u) => u.team === team).length;
    const pos = hasPos || near ? null : claimFreeCell([...spawns.slice(offset), ...spawns.slice(0, offset)]);
    const tags = { ...(spec.tags ?? {}), ...(spec.controlledBy === 'ai' ? { [ENGINE_FORCE_AI_TAG]: true } : {}) };
    const unit = spawnBattleUnitInState(
      mod,
      { grid, units, turnOrder: [] },
      {
        ...spec,
        team,
        ...(pos ? { col: pos.col, row: pos.row } : {}),
        ...(near ? { nearUnitId: near.unitId } : {}),
        unitIdPrefix: spec.unitIdPrefix ?? `${team}_extra_${spec.characterId ?? spec.cloneOfUnitId ?? idx}`,
        tags,
      }
    );
    if (unit) occupied.add(gridKey(unit.col, unit.row));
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

  const turnOrder = buildTurnOrder(units, mod, 1, hooks);
  const baseState: BattleState = {
    battleId: battleDef.id,
    sessionId: nextBattleSessionSeq++,
    battleName: battleDef.name,
    sceneId: scene?.id ?? battleDef.sceneId,
    canRetreat: battleDef.canRetreat,
    round: 1,
    turnSeq: 1,
    grid,
    units,
    turnOrder,
    activeUnitIndex: 0,
    status: evaluateBattleStatus(units),
    logs: [t('【{name}】开战！', { name: tMod(battleDef.name) })],
    lastPopups: [],
  };

  if (hooks?.hasHook('battle.onInit')) {
    const preSnap = baseState.units.map(cloneUnit);
    const out = runWithBattle(hooks, baseState, () =>
      hooks.invokeHookSync(
        'battle.onInit',
        { battleDef, state: baseState },
        () => baseState
      )
    );
    if (out && typeof out === 'object') {
      const nextUnits = out.units
        ? normalizeUnitsFromHook(out.units, baseState.units, preSnap)
        : baseState.units;
      const rawOrder = out.turnOrder ? toLuaArray<string>(out.turnOrder).map(String) : baseState.turnOrder;
      const validOrder = rawOrder.filter((id) => nextUnits.some((u) => u.unitId === id && u.alive));
      for (const u of nextUnits) {
        if (u.alive && !validOrder.includes(u.unitId)) validOrder.push(u.unitId);
      }
      const nextOrder = validOrder.length > 0 ? validOrder : buildTurnOrder(nextUnits, mod, 1, hooks);
      const nextLogs = out.logs ? toLuaArray<string>(out.logs).map(String) : baseState.logs;
      return {
        ...baseState,
        units: nextUnits,
        turnOrder: nextOrder,
        status: evaluateBattleStatus(nextUnits),
        logs: nextLogs.slice(-40),
      };
    }
  }
  return baseState;
}
export const createBattleState = overridable('battle.createBattleState', createBattleStateImpl);


function buildTurnOrderImpl(
  units: BattleUnit[],
  mod: ModPackage,
  round = 1,
  hooks?: CoreHookInvoker | null
): string[] {
  const defaultOrder = (curUnits: BattleUnit[]): string[] => {
    const itemsById = buildItemMap(mod);
    return curUnits
      .filter((u) => u.alive)
      .sort((a, b) => {
        const qa = getEffectiveStats(a.role, itemsById, hooks).qinggong;
        const qb = getEffectiveStats(b.role, itemsById, hooks).qinggong;
        if (qb !== qa) return qb - qa;
        const na = Number(a.role.characterId);
        const nb = Number(b.role.characterId);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
          return na - nb;
        }
        return a.role.characterId.localeCompare(b.role.characterId);
      })
      .map((u) => u.unitId);
  };
  if (hooks?.hasHook('battle.sortTurnOrder')) {
    const out = hooks.invokeHookSync(
      'battle.sortTurnOrder',
      { units: units.filter((u) => u.alive), round },
      () => defaultOrder(units)
    );
    const list = toLuaArray<string>(out)
      .map(String)
      .filter((id) => units.some((u) => u.unitId === id && u.alive));
    if (list.length > 0) {
      // Ensure any alive unit omitted by custom sorter is appended cleanly
      const seen = new Set(list);
      for (const u of units) {
        if (u.alive && !seen.has(u.unitId)) list.push(u.unitId);
      }
      return list;
    }
  }
  return defaultOrder(units);
}
const buildTurnOrder = overridable('battle.buildTurnOrder', buildTurnOrderImpl);


export function isLastUnactedRole(state: BattleState, unitId: string): boolean {
  const idx = state.turnOrder.indexOf(unitId);
  if (idx < 0) return true;
  for (let i = idx + 1; i < state.turnOrder.length; i++) {
    const u = state.units.find((x) => x.unitId === state.turnOrder[i]);
    if (!u || !u.alive) continue;
    return Boolean(u.hasActed);
  }
  return true;
}

const CARDINAL_DIRS: GridCoord[] = [
  { col: 1, row: 0 },
  { col: -1, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: -1 },
];

export function getRemainingMovePoints(
  unit: BattleUnit,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): number {
  return Math.max(0, getMovePoints(unit, mod, hooks) - (unit.movedSteps ?? 0));
}

function getReachableCellsImpl(
  state: BattleState,
  unitId: string,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): GridCoord[] {
  const unit = state.units.find((u) => u.unitId === unitId && u.alive);
  if (!unit) return [];
  const budget = getRemainingMovePoints(unit, mod, hooks);
  if (budget <= 0) return [];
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
export const getReachableCells = overridable('battle.getReachableCells', getReachableCellsImpl);


function findPathImpl(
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
export const findPath = overridable('battle.findPath', findPathImpl);


export function getCastableTargets(
  caster: BattleUnit,
  skill: SkillDef,
  grid: BattleGridConfig,
  skillLevel = 1
): GridCoord[] {
  const params = getSkillParamsForLevel(skill, skillLevel);
  if (skill.coverType === 'LINE') {
    const out: GridCoord[] = [];
    for (const d of CARDINAL_DIRS) {
      const coord = { col: caster.col + d.col, row: caster.row + d.row };
      if (!isCellBlocked(grid, coord)) {
        out.push(coord);
      }
    }
    return out;
  }
  const origin = { col: caster.col, row: caster.row };
  if (params.castRange === 0) {
    return isCellBlocked(grid, origin) ? [] : [origin];
  }
  const out: GridCoord[] = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const coord = { col: c, row: r };
      if (isCellBlocked(grid, coord)) continue;
      if (manhattan(origin, coord) <= params.castRange) {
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
  mod?: ModPackage,
  hooks?: CoreHookInvoker | null
): GridCoord[] {
  const active = state.units.find((u) => u.unitId === unitId && u.alive);
  if (!active) return [];
  const origin = { col: active.col, row: active.row };

  if (mode === 'item') {
    const item = itemId && mod ? buildItemMap(mod).get(itemId) : undefined;
    if (item?.type !== 'hidden_weapon') {
      return isCellBlocked(state.grid, origin) ? [] : [origin];
    }
  }

  const ability =
    mode === 'use_poison'
      ? active.role.usePoison
      : mode === 'heal'
        ? active.role.heal
        : mode === 'depoison'
          ? active.role.dePoison
          : active.role.anqi;
  const rangeMode = mode === 'item' ? 'anqi' : mode;
  const range = getActionRange(ability, rangeMode, active, hooks);

  const out: GridCoord[] = [];
  for (let r = 0; r < state.grid.rows; r++) {
    for (let c = 0; c < state.grid.cols; c++) {
      const coord = { col: c, row: r };
      if (isCellBlocked(state.grid, coord)) continue;
      if (manhattan(origin, coord) <= range) {
        out.push(coord);
      }
    }
  }
  return out;
}

function getAffectedCellsImpl(
  casterPos: GridCoord,
  targetPos: GridCoord,
  skill: SkillDef,
  grid: BattleGridConfig,
  skillLevel = 1,
  hooks?: CoreHookInvoker | null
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

  const params = getSkillParamsForLevel(skill, skillLevel);
  switch (skill.coverType) {
    case 'POINT': {
      add(targetPos);
      break;
    }
    case 'LINE': {
      const dc = targetPos.col - casterPos.col;
      const dr = targetPos.row - casterPos.row;
      if (dc === 0 && dr === 0) break;
      const stepC = Math.abs(dc) >= Math.abs(dr) ? Math.sign(dc) : 0;
      const stepR = Math.abs(dc) >= Math.abs(dr) ? 0 : Math.sign(dr);
      const len = Math.max(1, params.coverSize);
      for (let i = 1; i <= len; i++) {
        add({ col: casterPos.col + stepC * i, row: casterPos.row + stepR * i });
      }
      break;
    }
    case 'CROSS': {
      if (params.castRange === 0) {
        const arm = Math.max(1, params.coverSize);
        for (let i = 1; i <= arm; i++) {
          add({ col: targetPos.col + i, row: targetPos.row });
          add({ col: targetPos.col - i, row: targetPos.row });
          add({ col: targetPos.col, row: targetPos.row + i });
          add({ col: targetPos.col, row: targetPos.row - i });
        }
      } else {
        add(targetPos);
        const arm = Math.max(1, params.coverSize - 1);
        for (let i = 1; i <= arm; i++) {
          add({ col: targetPos.col + i, row: targetPos.row });
          add({ col: targetPos.col - i, row: targetPos.row });
          add({ col: targetPos.col, row: targetPos.row + i });
          add({ col: targetPos.col, row: targetPos.row - i });
        }
      }
      break;
    }
    case 'RECT': {
      const rad = Math.max(0, params.coverSize);
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          add({ col: targetPos.col + dc, row: targetPos.row + dr });
        }
      }
      break;
    }
    case 'RHOMBUS': {
      const rad = Math.max(0, params.coverSize);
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
  if (hooks?.hasHook('battle.getSkillCoverCells')) {
    const out = hooks.invokeHookSync(
      'battle.getSkillCoverCells',
      { casterPos, targetPos, skill, skillLevel, cells },
      (ctx) => toLuaArray<GridCoord>(ctx.cells)
    );
    const customCells = toLuaArray<GridCoord>(out);
    const deduped: GridCoord[] = [];
    const customSeen = new Set<string>();
    for (const c of customCells) {
      if (!c || typeof c.col !== 'number' || typeof c.row !== 'number') continue;
      const coord = { col: Math.trunc(c.col), row: Math.trunc(c.row) };
      if (!isInsideGrid(grid, coord)) continue;
      if (grid.isRealBattlebox && isCellBlocked(grid, coord)) continue;
      const k = gridKey(coord.col, coord.row);
      if (!customSeen.has(k)) {
        customSeen.add(k);
        deduped.push(coord);
      }
    }
    return deduped;
  }
  return cells;
}
export const getAffectedCells = overridable('battle.getAffectedCells', getAffectedCellsImpl);


export function executeMove(
  state: BattleState,
  unitId: string,
  to: GridCoord,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): ActionResult {
  if (state.status !== 'ongoing') {
    return { state, ok: false, reason: t('战斗已结束') };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: t('当前并非该角色回合') };
  }
  if (active.hasMoved) {
    return { state, ok: false, reason: t('本回合已移动') };
  }
  if (isActionBlocked(state, active, ['move'], hooks)) return blockedActionResult(state);
  const reachable = getReachableCells(state, unitId, mod, hooks);
  if (!reachable.some((c) => c.col === to.col && c.row === to.row)) {
    return { state, ok: false, reason: t('目标格子超出移动范围') };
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

  const spentSteps = Math.max(1, path.length - 1);
  const units = state.units.map((u) =>
    u.unitId === unitId
      ? {
          ...u,
          turnStartPos: u.turnStartPos ?? { col: active.col, row: active.row },
          turnStartFacingRotY: u.turnStartFacingRotY ?? active.facingRotY,
          turnStartMovedSteps: u.turnStartMovedSteps ?? (u.movedSteps ?? 0),
          col: to.col,
          row: to.row,
          movedSteps: (u.movedSteps ?? 0) + spentSteps,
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
    return { state, ok: false, reason: t('战斗已结束') };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: t('当前并非该角色回合') };
  }
  if (!active.hasMoved || active.hasActed || !active.turnStartPos) {
    return { state, ok: false, reason: t('当前无法撤回移动') };
  }
  const origin = active.turnStartPos;
  const units = state.units.map((u) =>
    u.unitId === unitId
      ? {
          ...u,
          col: origin.col,
          row: origin.row,
          facingRotY: u.turnStartFacingRotY ?? u.facingRotY,
          movedSteps: u.turnStartMovedSteps ?? 0,
          hasMoved: false,
          turnStartPos: undefined,
          turnStartFacingRotY: undefined,
          turnStartMovedSteps: undefined,
        }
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
  _mod: ModPackage,
  hooks?: CoreHookInvoker | null
): { state: BattleState; deferred: boolean } {
  if (state.status !== 'ongoing') return { state, deferred: false };
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) return { state, deferred: false };
  if (isActionBlocked(state, active, ['wait'], hooks)) return { state, deferred: false };

  if (isLastUnactedRole(state, unitId)) {
    return { state, deferred: false };
  }

  const aliveOrder = state.turnOrder.filter((id) => {
    const u = state.units.find((x) => x.unitId === id);
    return Boolean(u && u.alive);
  });
  const rest = aliveOrder.filter((id) => id !== unitId);
  let firstActedIdx = rest.findIndex((id) => {
    const u = state.units.find((x) => x.unitId === id);
    return Boolean(u && u.hasActed);
  });
  if (firstActedIdx < 0) firstActedIdx = rest.length;

  const nextOrder = [
    ...rest.slice(0, firstActedIdx),
    unitId,
    ...rest.slice(firstActedIdx),
  ];

  const units = state.units.map((u) =>
    u.unitId === unitId
      ? {
          ...u,
          isWaiting: true,
          hasDeferred: true,
          turnStartPos: undefined,
          turnStartFacingRotY: undefined,
          turnStartMovedSteps: undefined,
        }
      : u
  );

  return {
    deferred: true,
    state: {
      ...state,
      units,
      turnOrder: nextOrder,
      activeUnitIndex: 0,
      turnSeq: (state.turnSeq ?? 1) + 1,
      logs: [...state.logs, t('{name} 暂且观望（等待延后行动）。', { name: tMod(active.role.name) })].slice(-40),
      lastPopups: [],
    },
  };
}

function getTotalWuXueChangShi(
  units: BattleUnit[],
  team: 'player' | 'enemy',
  itemsById?: Map<string, ItemDef>,
  hooks?: CoreHookInvoker | null
): number {
  let total = 0;
  for (const u of units) {
    if (!u.alive || u.role.hp <= 0 || u.team !== team) continue;
    const wuxue = itemsById
      ? getEffectiveStats(u.role, itemsById, hooks).wuxuechangshi
      : u.role.wuxuechangshi;
    if (wuxue < 80) continue;
    total += wuxue;
  }
  return total * 2;
}

const WEAPON_SKILL_SYNERGIES: Array<[string, string, number]> = [
  ['玄铁剑', '玄铁剑法', 100],
  ['君子剑', '玉女素心剑', 50],
  ['淑女剑', '玉女素心剑', 50],
  ['血刀', '血刀大法', 50],
  ['冷月宝刀', '胡家刀法', 70],
  ['金蛇剑', '金蛇剑法', 80],
  ['霹雳狂刀', '霹雳刀法', 100],
];

function getWeaponSkillExtraAttack(
  weaponName: string | undefined,
  skillName: string
): number {
  if (!weaponName) return 0;
  for (const [w, s, bonus] of WEAPON_SKILL_SYNERGIES) {
    if (weaponName === w && skillName === s) return bonus;
  }
  return 0;
}

/**
 * Item lookup for hot paths (AI scoring calls `estimateSkillDamage` thousands of times per turn):
 * rebuilt only when the MOD's item list is replaced or changes length. Read-only.
 */
const itemMapCache = new WeakMap<readonly ItemDef[], { size: number; map: Map<string, ItemDef> }>();
function cachedItemMap(mod: ModPackage): Map<string, ItemDef> {
  const items = mod.items;
  const hit = itemMapCache.get(items);
  if (hit && hit.size === items.length) return hit.map;
  const map = buildItemMap(mod);
  itemMapCache.set(items, { size: items.length, map });
  return map;
}

function estimateSkillDamageImpl(
  caster: BattleUnit,
  target: BattleUnit,
  skill: SkillDef,
  skillLevel: number,
  mod: ModPackage,
  opts?: { units?: BattleUnit[]; targetCenterPos?: GridCoord; state?: BattleState; precomputedExtraAtk?: number },
  hooks?: CoreHookInvoker | null
): number {
  const runEstimateHook = (branch: 'damage' | 'drainMp', baseDamage: number): Partial<DamageHookResult> | number | null => {
    if (!hooks?.hasHook('battle.calcSkillDamage')) return null;
    // Estimates must never change the fight: hooks get copies, and `sdk.battle.*` writes land on a
    // throwaway copy of the battle.
    const pool = opts?.state?.units ?? opts?.units ?? [caster, target];
    // Only a sandbox needs every unit copied; otherwise the hook sees just caster and target
    // (copying the whole field per estimate made AI turns on big battles stall).
    const units = opts?.state ? pool.map(cloneUnit) : null;
    const pick = (id: string, fallback: BattleUnit): BattleUnit =>
      units
        ? (units.find((u) => u.unitId === id) ?? cloneUnit(fallback))
        : cloneUnit(pool.find((u) => u.unitId === id) ?? fallback);
    const c = pick(caster.unitId, caster);
    const tg = target.unitId === caster.unitId ? c : pick(target.unitId, target);
    // A caller may pass a caster standing elsewhere (preview after a move): keep its position.
    c.col = caster.col;
    c.row = caster.row;
    const sandbox: BattleState | null = opts?.state && units
      ? { ...opts.state, units, turnOrder: [...opts.state.turnOrder], logs: [], lastPopups: [] }
      : null;
    const effectiveLevel =
      skill.damageType !== undefined ? calMaxLevelByMp(caster.role.mp, skillLevel, skill.mpCost) : skillLevel;
    const ctx = {
      caster: c,
      target: tg,
      skill,
      skillLevel: branch === 'drainMp' ? skillLevel : effectiveLevel,
      rawSkillLevel: skillLevel,
      skillExp: caster.role.skills.find((s) => s.skillId === skill.id)?.exp ?? 0,
      baseDamage,
      branch,
      casterPos: { col: caster.col, row: caster.row },
      targetPos: { col: target.col, row: target.row },
      aimPos: opts?.targetCenterPos ?? { col: target.col, row: target.row },
      distance: manhattan({ col: caster.col, row: caster.row }, { col: target.col, row: target.row }),
      isExtraCast: false,
      isEstimate: true,
      ...(sandbox ? { state: sandbox } : {}),
    };
    const invoke = () =>
      hooks.invokeHookSync('battle.calcSkillDamage', ctx, () =>
        branch === 'drainMp' ? { damage: 0, targetMpDelta: -baseDamage } : { damage: baseDamage }
      );
    return (sandbox ? runWithBattle(hooks, sandbox, invoke) : invoke()) as Partial<DamageHookResult> | number | null;
  };

  if (skill.damageType === 1) {
    const params = getSkillParamsForLevel(skill, skillLevel);
    const base = Math.max(0, params.killMp);
    const out = runEstimateHook('drainMp', base);
    if (out && typeof out === 'object') {
      if (out.dodged || out.immune) return 0;
      const drain = finiteInt(out.targetMpDelta);
      return drain !== undefined ? Math.max(0, -drain) : base;
    }
    return base;
  }
  const itemsById = cachedItemMap(mod);
  const weapon = caster.role.weaponId ? itemsById.get(caster.role.weaponId) : undefined;
  const armor = caster.role.armorId ? itemsById.get(caster.role.armorId) : undefined;

  const computeBaseEstimate = (): number => {
    if (skill.damageType === 0 && skill.mpCost > 0 && caster.role.mp <= skill.mpCost) {
      return 5;
    }
    const weaponAtk = weapon?.attack ?? 0;
    const armorAtk = armor?.attack ?? 0;
    const effectiveLevel =
      skill.damageType !== undefined
        ? calMaxLevelByMp(caster.role.mp, skillLevel, skill.mpCost)
        : skillLevel;
    const params = getSkillParamsForLevel(skill, effectiveLevel);
    const casterWuxue = getEffectiveStats(caster.role, itemsById, hooks).wuxuechangshi;
    const targetWuxue = getEffectiveStats(target.role, itemsById, hooks).wuxuechangshi;
    const totalWuxue = opts?.units
      ? getTotalWuXueChangShi(opts.units, caster.team, itemsById, hooks)
      : casterWuxue >= 80
        ? casterWuxue * 2
        : 0;
    const totalWuxue2 = opts?.units
      ? getTotalWuXueChangShi(opts.units, target.team, itemsById, hooks)
      : targetWuxue >= 80
        ? targetWuxue * 2
        : 0;
    const defaultExtra = getWeaponSkillExtraAttack(weapon?.name, skill.name);
    const extraAtk =
      opts?.precomputedExtraAtk !== undefined
        ? opts.precomputedExtraAtk
        : hooks?.hasHook('battle.getExtraAttack')
          ? Number(
              hooks.invokeHookSync(
                'battle.getExtraAttack',
                { caster, skill, weapon: weapon ?? null, armor: armor ?? null },
                () => defaultExtra
              )
            ) || 0
          : defaultExtra;
    const targetEff = getEffectiveStats(target.role, itemsById, hooks);
    const casterBuffs = unitBuffStats(caster, hooks);
    const targetBuffs = unitBuffStats(target, hooks);

    const attack =
      Math.floor(((caster.role.attack + casterBuffs.attack) * 3 + params.power) / 2) +
      weaponAtk +
      armorAtk +
      extraAtk +
      totalWuxue;
    const defence = targetEff.defence + targetBuffs.defence + totalWuxue2;

    let v = Math.trunc(((attack - defence * 3) * 2) / 3);
    if (v <= 0) {
      v = Math.floor(attack / 10);
    }
    if (v <= 0) {
      v = 0;
    } else {
      v = v + Math.floor(caster.role.tili / 15) + Math.floor(target.role.hurt / 20);
    }

    let dist = Math.max(1, manhattan({ col: caster.col, row: caster.row }, { col: target.col, row: target.row }));
    if (
      opts?.targetCenterPos &&
      (skill.coverType === 'RECT' || skill.coverType === 'RHOMBUS')
    ) {
      dist += manhattan(opts.targetCenterPos, { col: target.col, row: target.row });
    }
    if (dist <= 10) {
      v = Math.trunc((v * (100 - (dist - 1) * 3)) / 100);
    } else {
      v = Math.trunc((v * 2) / 3);
    }
    return scaleDamageByBuffs(Math.max(1, v), casterBuffs.damageDealtPct, targetBuffs.damageTakenPct);
  };

  const baseDamage = computeBaseEstimate();
  if (hooks?.hasHook('battle.calcSkillDamage')) {
    const out = runEstimateHook('damage', baseDamage);
    if (typeof out === 'number' && Number.isFinite(out)) {
      return Math.max(0, Math.floor(out));
    }
    if (out && typeof out === 'object') {
      const res = out as Partial<DamageHookResult>;
      if (res.dodged || res.immune) return 0;
      if (typeof res.damage === 'number' && Number.isFinite(res.damage)) {
        return Math.max(0, Math.floor(res.damage));
      }
    }
  }
  return baseDamage;
}
export const estimateSkillDamage = overridable('battle.estimateSkillDamage', estimateSkillDamageImpl);

export interface ItemDamageEstimate {
  hpLoss: number;
  mpLoss?: number;
  dodged?: boolean;
  immune?: boolean;
}

/**
 * Estimates hidden-weapon item damage without mutating live battle state or units.
 * Passes `isEstimate: true` to `battle.calcItemDamage` on a cloned sandbox state.
 */
export function estimateItemDamage(
  state: BattleState,
  caster: BattleUnit,
  target: BattleUnit,
  item: ItemDef,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): ItemDamageEstimate {
  const itemsById = cachedItemMap(mod);
  const casterEff = getEffectiveStats(caster.role, itemsById, hooks);
  const targetEff = getEffectiveStats(target.role, itemsById, hooks);
  const a = Math.min(3, Math.ceil(target.role.hurt / 33));
  const anqiAddHp = item.hpRestore < 0 ? item.hpRestore : -Math.max(30, Math.abs(item.attack));
  // Deterministic midpoint (rng = 0.5 -> Math.floor(0.5 * 5) = 2)
  const v = Math.trunc(
    (Math.trunc(anqiAddHp / (4 - a)) - 2 - casterEff.anqi * 2) / 3
  );
  const baseDamage = Math.max(1, -v);
  const caps = getModRules().attrCaps;
  const basePoison =
    item.poisonAttack > 0 && targetEff.antiPoison < caps.antiPoison
      ? Math.max(0, Math.min(caps.poison, Math.floor((Math.floor((item.poisonAttack + casterEff.anqi) / 2) - targetEff.antiPoison) / 2)))
      : 0;
  let res: Partial<DamageHookResult> = { damage: baseDamage };
  if (hooks?.hasHook('battle.calcItemDamage')) {
    const units = state.units.map(cloneUnit);
    const c = units.find((u) => u.unitId === caster.unitId) ?? cloneUnit(caster);
    const tg = target.unitId === caster.unitId ? c : (units.find((u) => u.unitId === target.unitId) ?? cloneUnit(target));
    c.col = caster.col;
    c.row = caster.row;
    const sandbox: BattleState = { ...state, units, turnOrder: [...state.turnOrder], logs: [], lastPopups: [] };
    const out = runWithBattle(hooks, sandbox, () =>
      hooks.invokeHookSync(
        'battle.calcItemDamage',
        {
          state: sandbox,
          caster: c,
          target: tg,
          item,
          baseDamage,
          basePoison,
          casterPos: { col: c.col, row: c.row },
          targetPos: { col: tg.col, row: tg.row },
          distance: manhattan({ col: c.col, row: c.row }, { col: tg.col, row: tg.row }),
          isEstimate: true,
        },
        () => ({ damage: baseDamage })
      )
    );
    if (typeof out === 'number' && Number.isFinite(out)) res = { damage: out };
    else if (out && typeof out === 'object') res = out as Partial<DamageHookResult>;
  }
  const dodged = Boolean(res.dodged);
  const immune = Boolean(res.immune);
  const hpLoss = dodged || immune ? 0 : Math.max(0, finiteInt(res.damage) ?? baseDamage);
  const rawMpDelta = finiteInt(res.targetMpDelta) ?? 0;
  const mpLoss = rawMpDelta < 0 ? Math.min(target.role.mp, Math.max(0, -rawMpDelta)) : undefined;
  return {
    hpLoss,
    ...(mpLoss !== undefined && mpLoss > 0 ? { mpLoss } : {}),
    ...(dodged ? { dodged: true } : {}),
    ...(immune ? { immune: true } : {}),
  };
}


function executeSkillImpl(
  state: BattleState,
  unitId: string,
  rawSkillId: string,
  rawTargetPos: GridCoord,
  mod: ModPackage,
  rng: () => number = Math.random,
  isExtraCast = false,
  hooks?: CoreHookInvoker | null
): ActionResult {
  if (state.status !== 'ongoing') {
    return { state, ok: false, reason: t('战斗已结束') };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: t('当前并非该角色回合') };
  }
  if (active.hasActed && !isExtraCast) {
    return { state, ok: false, reason: t('本回合已行动') };
  }
  if (!isExtraCast && isActionBlocked(state, active, ['attack'], hooks)) {
    return blockedActionResult(state);
  }

  let skillId = rawSkillId;
  let targetPos = rawTargetPos;
  let swappedByHook = false;
  if (hooks?.hasHook('battle.beforeSkillCast')) {
    const pre = hooks.invokeHookSync(
      'battle.beforeSkillCast',
      { state, unit: active, skillId, targetPos, isExtraCast },
      () => ({ cancel: false, skillId, targetPos })
    ) as { cancel?: boolean; reason?: string; skillId?: string; targetPos?: GridCoord } | null;
    if (pre && typeof pre === 'object') {
      if (pre.cancel) {
        return { state, ok: false, reason: pre.reason ? String(pre.reason) : t('无法施展该武功') };
      }
      if (typeof pre.skillId === 'string' && pre.skillId && pre.skillId !== skillId) {
        skillId = pre.skillId;
        swappedByHook = true;
      }
      if (pre.targetPos && typeof pre.targetPos.col === 'number' && typeof pre.targetPos.row === 'number') {
        targetPos = { col: Math.trunc(pre.targetPos.col), row: Math.trunc(pre.targetPos.row) };
      }
    }
  }

  const skill = mod.skills.find((s) => s.id === skillId);
  if (!skill) {
    return { state, ok: false, reason: t('未找到武功配置') };
  }
  const learned =
    active.role.skills.find((s) => s.skillId === skillId) ??
    (swappedByHook || isExtraCast ? { skillId, level: getModRules().maxSkillLevel, exp: 0 } : undefined);
  if (!learned) {
    return { state, ok: false, reason: t('尚未习得该武功') };
  }
  const minTili = getSkillMinTiliToUse(skill);
  let tiliCost = getSkillTiliCost(skill);
  if (!isExtraCast && !swappedByHook && active.role.mp < skill.mpCost) {
    return { state, ok: false, reason: t('内力不足') };
  }
  if (!isExtraCast && active.role.tili < minTili) {
    return { state, ok: false, reason: t('体力不足') };
  }

  if (!isExtraCast && !swappedByHook) {
    const castable = getCastableTargets(active, skill, state.grid, learned.level);
    if (!castable.some((c) => c.col === targetPos.col && c.row === targetPos.row)) {
      return { state, ok: false, reason: t('目标不在施展范围内') };
    }
  }

  const randInt = (min: number, maxInclusive: number) =>
    min + Math.floor(rng() * (maxInclusive - min + 1));

  const itemsById = buildItemMap(mod);
  const preCastMp = active.role.mp;
  let effectiveLevel =
    skill.damageType !== undefined
      ? calMaxLevelByMp(preCastMp, learned.level, skill.mpCost)
      : learned.level;

  let units = state.units.map(cloneUnit);
  const workingTurnOrder = [...state.turnOrder];
  const workingExtraQueue = [...(state.extraTurnQueue ?? [])];

  let caster = units.find((u) => u.unitId === unitId)!;
  const casterEff = getEffectiveStats(caster.role, itemsById, hooks);
  let needMp = getSkillNeedMp(skill, learned.level);
  let castExpGain = 2;
  let skillExpGain = 1 + randInt(0, 1);
  const popups: CombatPopup[] = [];
  const logs: string[] = [];
  const workingState: BattleState = {
    ...state,
    units,
    turnOrder: workingTurnOrder,
    extraTurnQueue: workingExtraQueue,
    logs,
    lastPopups: popups,
  };

  if (hooks?.hasHook('battle.onCastMp')) {
    const castRes = runWithBattle(hooks, workingState, () =>
      hooks.invokeHookSync(
        'battle.onCastMp',
        { caster, skill, skillLevel: learned.level, effectiveLevel, needMp, tiliCost, expGot: castExpGain, skillExpGain },
        (c) => ({ needMp: c.needMp, expGot: c.expGot, skillExpGain: c.skillExpGain })
      )
    ) as {
      needMp?: number;
      tiliCost?: number;
      effectiveLevel?: number;
      expGot?: number;
      skillExpGain?: number;
      logs?: unknown;
    } | null;
    if (castRes && typeof castRes === 'object') {
      if (typeof castRes.tiliCost === 'number' && Number.isFinite(castRes.tiliCost)) {
        tiliCost = Math.max(0, Math.floor(castRes.tiliCost));
      }
      if (typeof castRes.effectiveLevel === 'number' && Number.isFinite(castRes.effectiveLevel)) {
        effectiveLevel = Math.max(1, Math.min(getModRules().maxSkillLevel, Math.floor(castRes.effectiveLevel)));
      }
      if (typeof castRes.needMp === 'number' && Number.isFinite(castRes.needMp)) {
        needMp = Math.max(0, Math.floor(castRes.needMp));
      }
      if (typeof castRes.expGot === 'number' && Number.isFinite(castRes.expGot)) {
        castExpGain = Math.max(0, Math.floor(castRes.expGot));
      }
      if (typeof castRes.skillExpGain === 'number' && Number.isFinite(castRes.skillExpGain)) {
        skillExpGain = Math.max(0, Math.floor(castRes.skillExpGain));
      }
      logs.push(...toLuaArray<string>(castRes.logs).map(String));
    }
  }

  const affectedCells = getAffectedCells(
    { col: active.col, row: active.row },
    targetPos,
    skill,
    state.grid,
    effectiveLevel,
    hooks
  );
  const params = getSkillParamsForLevel(skill, effectiveLevel);

  caster.role.mp = Math.max(0, caster.role.mp - needMp);
  if (!isExtraCast) {
    caster.role.tili = Math.max(0, caster.role.tili - tiliCost);
  }
  caster.expGot = (caster.expGot ?? 0) + castExpGain;
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(
      state.grid,
      { col: caster.col, row: caster.row },
      targetPos
    );
  }

  const hitUnitIds = new Set<string>();
  const killedUnitIds = new Set<string>();

  if (isExtraCast) {
    logs.push(t('{name} 发动左右互搏，再出一招【{name2}】！', { name: tMod(caster.role.name), name2: tMod(skill.name) }));
  }

  const isDrainMp = skill.damageType === 1;
  const isHealSkill =
    skill.damageType === 4 ||
    (!isDrainMp &&
      skill.damageType !== 0 &&
      (skill.category === 'heal' || skill.healPower > 0 || skill.detoxPower > 0));
  const affectedSet = new Set(affectedCells.map((c) => gridKey(c.col, c.row)));
  const totalWuxueCaster = getTotalWuXueChangShi(units, caster.team);
  const casterWeapon = caster.role.weaponId ? itemsById.get(caster.role.weaponId) : undefined;
  const casterArmor = caster.role.armorId ? itemsById.get(caster.role.armorId) : undefined;
  const defaultExtraAtk = getWeaponSkillExtraAttack(casterWeapon?.name, skill.name);
  const extraAtk = hooks?.hasHook('battle.getExtraAttack')
    ? Number(
        hooks.invokeHookSync(
          'battle.getExtraAttack',
          { caster, skill, weapon: casterWeapon ?? null, armor: casterArmor ?? null },
          () => defaultExtraAtk
        )
      ) || 0
    : defaultExtraAtk;

  for (let uIdx = 0; uIdx < units.length; uIdx++) {
    const target = units[uIdx];
    if (!target.alive) continue;
    if (!affectedSet.has(gridKey(target.col, target.row))) continue;

    if (isHealSkill) {
      if (target.team !== caster.team) continue;
      const targetEff = getEffectiveStats(target.role, itemsById, hooks);
      const healAmt = Math.max(
        15,
        Math.round(
          (skill.healPower + caster.role.heal * 1.4 + learned.level * 14) *
            (0.95 + rng() * 0.1)
        )
      );
      if (hooks?.hasHook('battle.calcSkillSupport')) {
        const detox =
          skill.detoxPower > 0 || caster.role.dePoison > 0
            ? Math.max(skill.detoxPower, Math.floor(caster.role.dePoison / 3))
            : 0;
        const base = {
          hp: Math.min(targetEff.maxHp, target.role.hp + healAmt) - target.role.hp,
          mp: 0,
          hurt: 0,
          poison: -Math.min(target.role.poison, detox),
        };
        const out = runWithBattle(hooks, workingState, () =>
          hooks.invokeHookSync(
            'battle.calcSkillSupport',
            {
              state: workingState,
              caster,
              target,
              skill,
              skillLevel: effectiveLevel,
              rawSkillLevel: learned.level,
              isExtraCast,
              isEstimate: false,
              base: { ...base },
            },
            () => base
          )
        ) as SkillSupportHookResult | null;
        const res: SkillSupportHookResult = out && typeof out === 'object' ? out : {};
        const caps = getModRules().attrCaps;
        const beforeHp = target.role.hp;
        const dMp = finiteInt(res.mp) ?? base.mp;
        target.role.hp = Math.max(0, Math.min(targetEff.maxHp, target.role.hp + (finiteInt(res.hp) ?? base.hp)));
        target.role.mp = Math.max(0, Math.min(targetEff.maxMp, target.role.mp + dMp));
        target.role.hurt = Math.max(0, Math.min(caps.hurt, target.role.hurt + (finiteInt(res.hurt) ?? base.hurt)));
        target.role.poison = Math.max(0, Math.min(caps.poison, target.role.poison + (finiteInt(res.poison) ?? base.poison)));
        const realHeal = target.role.hp - beforeHp;
        caster.expGot = (caster.expGot ?? 0) + Math.max(1, Math.floor(Math.max(0, realHeal) / 5));
        if (realHeal > 0 || res.popupText) {
          popups.push({
            id: makePopupId('p', `${target.unitId}_${isExtraCast ? 1 : 0}`),
            col: target.col,
            row: target.row,
            text: res.popupText ? String(res.popupText) : t('医疗+{val}', { val: Math.max(0, realHeal) }),
            tone: res.popupTone ?? 'heal',
            ...popupStyle(res.popupColor, res.popupScale),
          });
        }
        if (res.extraPopups) {
          popups.push(...normalizePopupsFromHook(res.extraPopups, `sp_${target.unitId}`, { col: target.col, row: target.row }));
        }
        const hookLogs = res.logs ? toLuaArray<string>(res.logs).map(String) : [];
        if (realHeal > 0) {
          logs.push(
            t('{name} 以【{name2}】为 {name3} 疗伤，恢复 {realHeal} 生命！', { name: tMod(caster.role.name), name2: tMod(skill.name), name3: tMod(target.role.name), realHeal })
          );
        } else if (hookLogs.length === 0) {
          logs.push(t('{name} 施展【{name2}】！', { name: tMod(caster.role.name), name2: tMod(skill.name) }));
        }
        if (hookLogs.length > 0) logs.push(...hookLogs);
        if (target.role.hp <= 0 && target.alive) {
          target.alive = false;
          killedUnitIds.add(target.unitId);
          logs.push(t('{name} 力竭倒地！', { name: tMod(target.role.name) }));
          runWithBattle(hooks, workingState, () => {
            hooks.emitHookSync('battle.onUnitDeath', { state: workingState, unit: target, killer: caster });
          });
        }
        continue;
      }
      const beforeHp = target.role.hp;
      target.role.hp = Math.min(targetEff.maxHp, target.role.hp + healAmt);
      const realHeal = target.role.hp - beforeHp;
      caster.expGot = (caster.expGot ?? 0) + Math.max(1, Math.floor(realHeal / 5));
      if (skill.detoxPower > 0 || caster.role.dePoison > 0) {
        const detox = Math.max(skill.detoxPower, Math.floor(caster.role.dePoison / 3));
        target.role.poison = Math.max(0, target.role.poison - detox);
      }
      popups.push({
        id: makePopupId('p', `${target.unitId}_${isExtraCast ? 1 : 0}`),
        col: target.col,
        row: target.row,
        text: t('医疗+{val}', { val: realHeal > 0 ? realHeal : healAmt }),
        tone: 'heal',
      });
      logs.push(
        t('{name} 以【{name2}】为 {name3} 疗伤，恢复 {realHeal} 生命！', { name: tMod(caster.role.name), name2: tMod(skill.name), name3: tMod(target.role.name), realHeal })
      );
    } else if (isDrainMp) {
      if (target.team === caster.team) continue;
      const drainRaw = Math.max(0, params.killMp + randInt(0, 2) - randInt(0, 2));
      const drained = Math.min(target.role.mp, drainRaw);
      const liveCasterEff = getEffectiveStats(caster.role, itemsById, hooks);
      const drainMaxMpCap =
        caster.team === 'player'
          ? Math.max(caster.role.maxMp, getModRules().attrCaps.maxMp)
          : Number.MAX_SAFE_INTEGER;
      if (hooks?.hasHook('battle.calcSkillDamage')) {
        let addMax = 0;
        let casterGain = 0;
        if (drainRaw > 0 && params.addMp > 0) {
          const halfAdd = Math.floor(params.addMp / 2);
          addMax = halfAdd >= 2 ? randInt(0, halfAdd - 1) : 0;
          const nextBaseMax = Math.min(drainMaxMpCap, caster.role.maxMp + addMax);
          const actualAddMax = Math.max(0, nextBaseMax - caster.role.maxMp);
          const addMpVal = Math.max(0, params.addMp + randInt(0, 2) - randInt(0, 2));
          const maxCasterMp = Math.max(nextBaseMax, liveCasterEff.maxMp + actualAddMax);
          casterGain = Math.min(maxCasterMp, Math.max(0, caster.role.mp + addMpVal)) - caster.role.mp;
          addMax = actualAddMax;
        }
        const defaults: DamageHookResult = {
          damage: 0,
          targetMpDelta: -drained,
          casterMpDelta: casterGain,
          casterMaxMpDelta: addMax,
        };
        const out = runWithBattle(hooks, workingState, () =>
          hooks.invokeHookSync(
            'battle.calcSkillDamage',
            {
              caster,
              target,
              skill,
              skillLevel: effectiveLevel,
              rawSkillLevel: learned.level,
              skillExp: learned.exp,
              baseDamage: drained,
              branch: 'drainMp',
              casterPos: { col: caster.col, row: caster.row },
              targetPos: { col: target.col, row: target.row },
              aimPos: targetPos,
              distance: manhattan({ col: caster.col, row: caster.row }, { col: target.col, row: target.row }),
              extraAtk,
              isExtraCast,
              isEstimate: false,
              state: workingState,
            },
            () => ({ ...defaults })
          )
        );
        const res: Partial<DamageHookResult> =
          typeof out === 'number' && Number.isFinite(out)
            ? { ...defaults, damage: out }
            : out && typeof out === 'object'
              ? { ...defaults, ...(out as Partial<DamageHookResult>) }
              : defaults;
        if (res.dodged || res.immune) {
          const text = res.popupText || (res.dodged ? t('闪避') : t('免疫'));
          popups.push({ id: makePopupId('p', `${target.unitId}_${isExtraCast ? 1 : 0}`), col: target.col, row: target.row, text, tone: res.popupTone || 'info', ...popupStyle(res.popupColor, res.popupScale) });
          logs.push(t('{name} {popupText}了 {name2} 的【{name3}】！', { name: tMod(target.role.name), popupText: text, name2: tMod(caster.role.name), name3: tMod(skill.name) }));
          if (res.logs) logs.push(...toLuaArray<string>(res.logs).map(String));
          continue;
        }
        const maxDelta = finiteInt(res.casterMaxMpDelta) ?? 0;
        if (maxDelta !== 0) {
          caster.role.maxMp = Math.max(0, Math.min(drainMaxMpCap, caster.role.maxMp + maxDelta));
        }
        const tBefore = target.role.mp;
        const targetDrainEff = getEffectiveStats(target.role, itemsById, hooks);
        target.role.mp = Math.max(
          0,
          Math.min(Math.max(target.role.maxMp, targetDrainEff.maxMp), target.role.mp + (finiteInt(res.targetMpDelta) ?? 0))
        );
        const realDrain = tBefore - target.role.mp;
        if (realDrain > 0) {
          popups.push({ id: makePopupId('mpd', `${target.unitId}_${isExtraCast ? 1 : 0}`), col: target.col, row: target.row, text: t('内力-{drained}', { drained: realDrain }), tone: 'mp' });
        }
        const cDelta = finiteInt(res.casterMpDelta) ?? 0;
        if (cDelta !== 0 || (drainRaw > 0 && params.addMp > 0)) {
          const cBefore = caster.role.mp;
          const casterAfterEff = getEffectiveStats(caster.role, itemsById, hooks);
          const casterMpCap = Math.max(caster.role.maxMp, casterAfterEff.maxMp);
          caster.role.mp = Math.max(0, Math.min(casterMpCap, caster.role.mp + cDelta));
          const deltaMp = caster.role.mp - cBefore;
          if (deltaMp >= 0) {
            popups.push({ id: makePopupId('mpa', `${caster.unitId}_${isExtraCast ? 1 : 0}`), col: caster.col, row: caster.row, text: t('内力+{deltaMp}', { deltaMp }), tone: 'mp' });
          }
        }
        const hpDamage = Math.max(0, finiteInt(res.damage) ?? 0);
        if (hpDamage > 0) {
          target.role.hp = Math.max(0, target.role.hp - hpDamage);
          popups.push({ id: makePopupId('p', `${target.unitId}_${isExtraCast ? 1 : 0}`), col: target.col, row: target.row, text: res.popupText || `-${hpDamage}`, tone: res.popupTone || 'damage', ...popupStyle(res.popupColor, res.popupScale) });
        }
        const hurtOverride = finiteInt(res.hurt);
        const hurtAdd = hurtOverride !== undefined ? Math.max(0, hurtOverride) : Math.floor(hpDamage / 10);
        if (hurtAdd > 0) {
          target.role.hurt = Math.max(0, Math.min(getModRules().attrCaps.hurt, target.role.hurt + hurtAdd));
        }
        let poisonInflicted = 0;
        const poisonOverride = finiteInt(res.poison);
        if (poisonOverride !== undefined) {
          poisonInflicted = Math.max(0, poisonOverride);
        } else {
          const addPoison = effectiveLevel * skill.poisonPower + casterEff.attackPoison;
          const antiCap = getModRules().attrCaps.antiPoison;
          if (addPoison > 0 && target.role.antiPoison <= addPoison && target.role.antiPoison <= Math.floor(antiCap * 0.9)) {
            poisonInflicted = Math.min(getModRules().attrCaps.poison, Math.max(0, Math.floor(addPoison / 15)));
          }
        }
        if (poisonInflicted > 0) {
          target.role.poison = Math.min(getModRules().attrCaps.poison, target.role.poison + poisonInflicted);
          caster.expGot = (caster.expGot ?? 0) + 1;
          popups.push({
            id: makePopupId('pp', `${target.unitId}_${isExtraCast ? 1 : 0}`),
            col: target.col,
            row: target.row,
            text: t('中毒+{poisonInflicted}', { poisonInflicted }),
            tone: 'poison',
          });
        }
        if (res.extraPopups) {
          popups.push(...normalizePopupsFromHook(res.extraPopups, `xp_${target.unitId}`, { col: target.col, row: target.row }));
        }
        const reflectDmg = typeof res.reflectDamage === 'number' && res.reflectDamage > 0 ? Math.floor(res.reflectDamage) : 0;
        if (reflectDmg > 0 && caster.alive) {
          caster.role.hp = Math.max(1, caster.role.hp - reflectDmg);
          popups.push({
            id: makePopupId('ref', caster.unitId),
            col: caster.col,
            row: caster.row,
            text: t('反弹-{reflectDamage}', { reflectDamage: reflectDmg }),
            tone: 'hurt',
          });
        }
        const lifesteal = typeof res.lifestealHp === 'number' && res.lifestealHp > 0 ? Math.floor(res.lifestealHp) : 0;
        if (lifesteal > 0 && caster.alive) {
          caster.role.hp = Math.min(casterEff.maxHp, caster.role.hp + lifesteal);
          popups.push({
            id: makePopupId('ls', caster.unitId),
            col: caster.col,
            row: caster.row,
            text: t('吸血+{lifestealHp}', { lifestealHp: lifesteal }),
            tone: 'heal',
          });
        }
        for (const r of res.redirect ?? []) {
          const other = units.find((u) => u.unitId === String(r?.unitId) && u.alive);
          const amount = finiteInt(r?.damage);
          if (!other || amount === undefined || amount <= 0) continue;
          other.role.hp = Math.max(0, other.role.hp - amount);
          popups.push({
            id: makePopupId('rd', other.unitId),
            col: other.col,
            row: other.row,
            text: r.popupText ? String(r.popupText) : `-${amount}`,
            tone: 'damage',
          });
          if (other.role.hp <= 0) {
            other.alive = false;
            killedUnitIds.add(other.unitId);
            logs.push(t('{name} 力竭倒地！', { name: tMod(other.role.name) }));
            runWithBattle(hooks, workingState, () => {
              hooks.emitHookSync('battle.onUnitDeath', { state: workingState, unit: other, killer: caster });
            });
          }
        }
        for (const id of res.endUnitTurn ?? []) {
          const u = units.find((x) => x.unitId === String(id));
          if (u) u.tags = { ...(u.tags ?? {}), [SKIP_NEXT_TURN_TAG]: true };
        }
        hitUnitIds.add(target.unitId);
        logs.push(
          t('{name} 施展【{name2}】，吸取 {name3} {drained} 点内力！', { name: tMod(caster.role.name), name2: tMod(skill.name), name3: tMod(target.role.name), drained: realDrain })
        );
        if (res.logs) logs.push(...toLuaArray<string>(res.logs).map(String));
        const killedDrain = target.role.hp <= 0 && target.alive;
        if (killedDrain) {
          target.alive = false;
          caster.expGot = (caster.expGot ?? 0) + target.role.level * 10;
          killedUnitIds.add(target.unitId);
          logs.push(t('{name} 力竭倒地！', { name: tMod(target.role.name) }));
          runWithBattle(hooks, workingState, () => {
            hooks.emitHookSync('battle.onUnitDeath', { state: workingState, unit: target, killer: caster });
          });
        }
        if (hooks.hasHook('battle.afterSkillHit')) {
          const preHitSnap = units.map(cloneUnit);
          const afterHit = runWithBattle(hooks, workingState, () =>
            hooks.invokeHookSync(
              'battle.afterSkillHit',
              {
                state: workingState,
                caster,
                target,
                skill,
                skillLevel: effectiveLevel,
                damage: hpDamage,
                killed: killedDrain,
                isExtraCast,
              },
              () => ({})
            )
          ) as { state?: BattleState; popups?: unknown; logs?: unknown } | null;
          if (afterHit && typeof afterHit === 'object') {
            if (afterHit.state?.units) {
              units = normalizeUnitsFromHook(afterHit.state.units, workingState.units, preHitSnap);
              workingState.units = units;
              caster = units.find((u) => u.unitId === unitId) ?? caster;
            }
            if (afterHit.popups) {
              popups.push(
                ...normalizePopupsFromHook(afterHit.popups, `ah_${target.unitId}`, {
                  col: target.col,
                  row: target.row,
                })
              );
            }
            if (afterHit.logs) {
              logs.push(...toLuaArray<string>(afterHit.logs).map(String));
            }
          }
        }
        continue;
      }
      target.role.mp -= drained;
      if (drained > 0) {
        popups.push({
          id: makePopupId('mpd', `${target.unitId}_${isExtraCast ? 1 : 0}`),
          col: target.col,
          row: target.row,
          text: t('内力-{drained}', { drained }),
          tone: 'mp',
        });
      }
      if (drainRaw > 0 && params.addMp > 0) {
        const halfAdd = Math.floor(params.addMp / 2);
        const addMax = halfAdd >= 2 ? randInt(0, halfAdd - 1) : 0;
        caster.role.maxMp = Math.min(drainMaxMpCap, caster.role.maxMp + addMax);
        const addMpVal = Math.max(0, params.addMp + randInt(0, 2) - randInt(0, 2));
        const casterAfterEff = getEffectiveStats(caster.role, itemsById, hooks);
        const maxCasterMp = Math.max(caster.role.maxMp, casterAfterEff.maxMp);
        const finalMp = Math.min(maxCasterMp, Math.max(0, caster.role.mp + addMpVal));
        const deltaMp = finalMp - caster.role.mp;
        caster.role.mp = finalMp;
        if (deltaMp >= 0) {
          popups.push({
            id: makePopupId('mpa', `${caster.unitId}_${isExtraCast ? 1 : 0}`),
            col: caster.col,
            row: caster.row,
            text: t('内力+{deltaMp}', { deltaMp }),
            tone: 'mp',
          });
        }
      }
      const drainAddPoison = effectiveLevel * skill.poisonPower + casterEff.attackPoison;
      const drainAntiCap = getModRules().attrCaps.antiPoison;
      if (
        drainAddPoison > 0 &&
        target.role.antiPoison <= drainAddPoison &&
        target.role.antiPoison <= Math.floor(drainAntiCap * 0.9)
      ) {
        const poisonInflicted = Math.min(
          getModRules().attrCaps.poison,
          Math.max(0, Math.floor(drainAddPoison / 15))
        );
        if (poisonInflicted > 0) {
          target.role.poison = Math.min(getModRules().attrCaps.poison, target.role.poison + poisonInflicted);
          caster.expGot = (caster.expGot ?? 0) + 1;
          popups.push({
            id: makePopupId('pp', `${target.unitId}_${isExtraCast ? 1 : 0}`),
            col: target.col,
            row: target.row,
            text: t('中毒+{poisonInflicted}', { poisonInflicted }),
            tone: 'poison',
          });
        }
      }
      hitUnitIds.add(target.unitId);
      logs.push(
        t('{name} 施展【{name2}】，吸取 {name3} {drained} 点内力！', { name: tMod(caster.role.name), name2: tMod(skill.name), name3: tMod(target.role.name), drained })
      );
    } else {
      if (target.team === caster.team) continue;
      let baseDamage = 0;
      if (skill.mpCost > 0 && preCastMp <= skill.mpCost) {
        baseDamage = 1 + randInt(0, 9);
      } else {
        const weaponAtk = casterWeapon?.attack ?? 0;
        const armorAtk = casterArmor?.attack ?? 0;
        const casterBuffs = unitBuffStats(caster, hooks);
        const targetBuffs = unitBuffStats(target, hooks);
        const attack =
          Math.floor(((caster.role.attack + casterBuffs.attack) * 3 + params.power) / 2) +
          weaponAtk +
          armorAtk +
          extraAtk +
          totalWuxueCaster;
        const targetEff = getEffectiveStats(target.role, itemsById, hooks);
        const totalWuxueTarget = getTotalWuXueChangShi(units, target.team);
        const defence = targetEff.defence + targetBuffs.defence + totalWuxueTarget;

        let v =
          Math.trunc(((attack - defence * 3) * 2) / 3) +
          randInt(0, 19) -
          randInt(0, 19);
        if (v <= 0) {
          v = Math.floor(attack / 10) + randInt(0, 3) - randInt(0, 3);
        }
        if (v <= 0) {
          v = 0;
        } else {
          v = v + Math.floor(caster.role.tili / 15) + Math.floor(target.role.hurt / 20);
        }

        let dist = Math.max(
          1,
          manhattan({ col: caster.col, row: caster.row }, { col: target.col, row: target.row })
        );
        if (skill.coverType === 'RECT' || skill.coverType === 'RHOMBUS') {
          dist += manhattan(targetPos, { col: target.col, row: target.row });
        }
        if (dist <= 10) {
          v = Math.trunc((v * (100 - (dist - 1) * 3)) / 100);
        } else {
          v = Math.trunc((v * 2) / 3);
        }
        baseDamage = scaleDamageByBuffs(Math.max(1, v), casterBuffs.damageDealtPct, targetBuffs.damageTakenPct);
      }

      let damage = baseDamage;
      let popupText = `-${damage}`;
      let popupTone: CombatPopup['tone'] = 'damage';
      let dodgedOrImmune = false;
      let reflectDamage = 0;
      let lifestealHp = 0;
      let extra: Partial<DamageHookResult> = {};

      if (hooks?.hasHook('battle.calcSkillDamage')) {
        const dmgOut = runWithBattle(hooks, workingState, () =>
          hooks.invokeHookSync(
            'battle.calcSkillDamage',
            {
              caster,
              target,
              skill,
              skillLevel: effectiveLevel,
              rawSkillLevel: learned.level,
              skillExp: learned.exp,
              baseDamage,
              branch: 'damage',
              casterPos: { col: caster.col, row: caster.row },
              targetPos: { col: target.col, row: target.row },
              aimPos: targetPos,
              distance: manhattan({ col: caster.col, row: caster.row }, { col: target.col, row: target.row }),
              extraAtk,
              isExtraCast,
              isEstimate: false,
              state: workingState,
            },
            () => ({ damage: baseDamage })
          )
        );
        if (typeof dmgOut === 'number' && Number.isFinite(dmgOut)) {
          damage = Math.max(0, Math.floor(dmgOut));
          popupText = `-${damage}`;
        } else if (dmgOut && typeof dmgOut === 'object') {
          const dObj = dmgOut as Partial<DamageHookResult>;
          extra = dObj;
          if (dObj.dodged) {
            damage = 0;
            dodgedOrImmune = true;
            popupText = dObj.popupText || t('闪避');
            popupTone = dObj.popupTone || 'info';
          } else if (dObj.immune) {
            damage = 0;
            dodgedOrImmune = true;
            popupText = dObj.popupText || t('免疫');
            popupTone = dObj.popupTone || 'info';
          } else {
            if (typeof dObj.damage === 'number' && Number.isFinite(dObj.damage)) {
              damage = Math.max(0, Math.floor(dObj.damage));
            }
            popupText = dObj.popupText || `-${damage}`;
            popupTone = dObj.popupTone || 'damage';
          }
          if (typeof dObj.reflectDamage === 'number' && dObj.reflectDamage > 0) {
            reflectDamage = Math.floor(dObj.reflectDamage);
          }
          if (typeof dObj.lifestealHp === 'number' && dObj.lifestealHp > 0) {
            lifestealHp = Math.floor(dObj.lifestealHp);
          }
          if (dObj.extraPopups) {
            popups.push(
              ...normalizePopupsFromHook(dObj.extraPopups, `xp_${target.unitId}`, {
                col: target.col,
                row: target.row,
              })
            );
          }
          if (dObj.logs) {
            logs.push(...toLuaArray<string>(dObj.logs).map(String));
          }
        }
      }

      if (!dodgedOrImmune) {
        target.role.hp = Math.max(0, target.role.hp - damage);
        const hurtAdd = finiteInt(extra.hurt) ?? Math.floor(damage / 10);
        target.role.hurt = Math.max(0, Math.min(getModRules().attrCaps.hurt, target.role.hurt + hurtAdd));
        caster.expGot = (caster.expGot ?? 0) + 2 + Math.floor(damage / 5);

        let poisonInflicted = 0;
        const targetEff = getEffectiveStats(target.role, itemsById, hooks);
        const poisonOverride = finiteInt(extra.poison);
        if (poisonOverride !== undefined) {
          poisonInflicted = Math.max(0, poisonOverride);
        } else {
          const addPoison = effectiveLevel * skill.poisonPower + casterEff.attackPoison;
          const antiCap = getModRules().attrCaps.antiPoison;
          if (addPoison > 0 && targetEff.antiPoison <= addPoison && targetEff.antiPoison <= Math.floor(antiCap * 0.9)) {
            poisonInflicted = Math.min(getModRules().attrCaps.poison, Math.max(0, Math.floor(addPoison / 15)));
          }
        }
        if (poisonInflicted > 0) {
          target.role.poison = Math.min(getModRules().attrCaps.poison, target.role.poison + poisonInflicted);
        }
        applyDamageMpDeltas(caster, target, extra, popups, casterEff.maxMp, targetEff.maxMp);

        if (poisonInflicted > 0) {
          popups.push({
            id: makePopupId('pp', `${target.unitId}_${isExtraCast ? 1 : 0}`),
            col: target.col,
            row: target.row,
            text: t('中毒+{poisonInflicted}', { poisonInflicted }),
            tone: 'poison',
          });
        }
        logs.push(
          t('{name} 施展【{name2}】，对 {name3} 造成 {damage} 点伤害！', { name: tMod(caster.role.name), name2: tMod(skill.name), name3: tMod(target.role.name), damage })
        );
        hitUnitIds.add(target.unitId);
      } else {
        logs.push(t('{name} {popupText}了 {name2} 的【{name3}】！', { name: tMod(target.role.name), popupText, name2: tMod(caster.role.name), name3: tMod(skill.name) }));
      }

      popups.push({
        id: makePopupId('p', `${target.unitId}_${isExtraCast ? 1 : 0}`),
        col: target.col,
        row: target.row,
        text: popupText,
        tone: popupTone,
        ...popupStyle(extra.popupColor, extra.popupScale),
      });

      if (reflectDamage > 0 && caster.alive) {
        caster.role.hp = Math.max(1, caster.role.hp - reflectDamage);
        popups.push({
          id: makePopupId('ref', caster.unitId),
          col: caster.col,
          row: caster.row,
          text: t('反弹-{reflectDamage}', { reflectDamage }),
          tone: 'hurt',
        });
      }
      if (lifestealHp > 0 && caster.alive) {
        caster.role.hp = Math.min(casterEff.maxHp, caster.role.hp + lifestealHp);
        popups.push({
          id: makePopupId('ls', caster.unitId),
          col: caster.col,
          row: caster.row,
          text: t('吸血+{lifestealHp}', { lifestealHp }),
          tone: 'heal',
        });
      }

      for (const r of extra.redirect ?? []) {
        const other = units.find((u) => u.unitId === String(r?.unitId) && u.alive);
        const amount = finiteInt(r?.damage);
        if (!other || amount === undefined || amount <= 0) continue;
        other.role.hp = Math.max(0, other.role.hp - amount);
        popups.push({
          id: makePopupId('rd', other.unitId),
          col: other.col,
          row: other.row,
          text: r.popupText ? String(r.popupText) : `-${amount}`,
          tone: 'damage',
        });
        if (other.role.hp <= 0) {
          other.alive = false;
          killedUnitIds.add(other.unitId);
          logs.push(t('{name} 力竭倒地！', { name: tMod(other.role.name) }));
          runWithBattle(hooks, workingState, () => {
            hooks?.emitHookSync('battle.onUnitDeath', { state: workingState, unit: other, killer: caster });
          });
        }
      }
      for (const id of extra.endUnitTurn ?? []) {
        const u = units.find((x) => x.unitId === String(id));
        if (u) u.tags = { ...(u.tags ?? {}), [SKIP_NEXT_TURN_TAG]: true };
      }

      const killedNow = target.role.hp <= 0;
      if (killedNow) {
        target.alive = false;
        caster.expGot = (caster.expGot ?? 0) + target.role.level * 10;
        killedUnitIds.add(target.unitId);
        logs.push(t('{name} 力竭倒地！', { name: tMod(target.role.name) }));
        runWithBattle(hooks, workingState, () => {
          hooks?.emitHookSync('battle.onUnitDeath', {
            state: workingState,
            unit: target,
            killer: caster,
          });
        });
      }

      if (hooks?.hasHook('battle.afterSkillHit')) {
        const preHitSnap = units.map(cloneUnit);
        const afterHit = runWithBattle(hooks, workingState, () =>
          hooks.invokeHookSync(
            'battle.afterSkillHit',
            {
              state: workingState,
              caster,
              target,
              skill,
              skillLevel: effectiveLevel,
              damage,
              killed: killedNow,
              isExtraCast,
            },
            () => ({})
          )
        ) as { state?: BattleState; popups?: unknown; logs?: unknown } | null;
        if (afterHit && typeof afterHit === 'object') {
          if (afterHit.state?.units) {
            units = normalizeUnitsFromHook(afterHit.state.units, workingState.units, preHitSnap);
            workingState.units = units;
            caster = units.find((u) => u.unitId === unitId) ?? caster;
          }
          if (afterHit.popups) {
            popups.push(
              ...normalizePopupsFromHook(afterHit.popups, `ah_${target.unitId}`, {
                col: target.col,
                row: target.row,
              })
            );
          }
          if (afterHit.logs) {
            logs.push(...toLuaArray<string>(afterHit.logs).map(String));
          }
        }
      }
    }
  }

  const casterSkill = caster.role.skills.find((s) => s.skillId === skillId);
  if (casterSkill && casterSkill.level < getModRules().maxSkillLevel && skillExpGain > 0) {
    casterSkill.exp += skillExpGain;
    if (casterSkill.exp >= 100) {
      casterSkill.exp = 0;
      casterSkill.level += 1;
      logs.push(t('{name} 的【{name2}】精进至第 {level} 重！', { name: tMod(caster.role.name), name2: tMod(skill.name), level: casterSkill.level }));
    }
  }

  if (popups.length === 0) {
    logs.push(t('{name} 挥出【{name2}】，但并未命中任何目标。', { name: tMod(caster.role.name), name2: tMod(skill.name) }));
  }

  const nextStatus = judgeBattleStatus(state, units, hooks);
  const defaultDoubleAttack =
    Boolean(caster.role.zuoyouhubo) &&
    (skill.damageType === undefined
      ? skill.category !== 'heal'
      : skill.damageType === 0 || skill.damageType === 1);
  const canExtraCast =
    !isExtraCast &&
    nextStatus === 'ongoing' &&
    (hooks?.hasHook('battle.canDoubleAttack')
      ? Boolean(
          runWithBattle(hooks, workingState, () =>
            hooks.invokeHookSync(
              'battle.canDoubleAttack',
              { caster, skill, state: workingState },
              () => defaultDoubleAttack
            )
          )
        )
      : defaultDoubleAttack);

  return {
    ok: true,
    affectedCells,
    hitUnitIds: Array.from(hitUnitIds),
    killedUnitIds: Array.from(killedUnitIds),
    ...(canExtraCast ? { extraCast: { skillId, targetPos } } : {}),
    castVfx: {
      style: skill.vfxStyle,
      skillName: skill.name,
      skillId: skill.id,
      from: { col: caster.col, row: caster.row },
      to: targetPos,
      cells: affectedCells,
    },
    state: {
      ...state,
      units,
      turnOrder: workingState.turnOrder,
      extraTurnQueue:
        workingState.extraTurnQueue && workingState.extraTurnQueue.length > 0
          ? workingState.extraTurnQueue
          : undefined,
      status: nextStatus,
      logs: [...state.logs, ...logs].slice(-40),
      lastPopups: popups,
    },
  };
}
export const executeSkill = overridable('battle.executeSkill', executeSkillImpl);


export function executeUsePoison(
  state: BattleState,
  unitId: string,
  targetPos: GridCoord,
  hooks?: CoreHookInvoker | null,
  mod?: ModPackage
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return { state, ok: false, reason: t('当前无法用毒') };
  }
  if (isActionBlocked(state, active, ['use_poison'], hooks)) return blockedActionResult(state);
  const itemsById = mod ? cachedItemMap(mod) : null;
  const activeUsePoison = itemsById
    ? getEffectiveStats(active.role, itemsById, hooks).usePoison
    : active.role.usePoison;
  if (activeUsePoison < 20 || active.role.tili < 10) {
    return { state, ok: false, reason: t('用毒修为或体力不足') };
  }
  const range = getActionRange(activeUsePoison, 'use_poison', active, hooks);
  if (manhattan({ col: active.col, row: active.row }, targetPos) > range) {
    return { state, ok: false, reason: t('目标超出用毒距离（{range}格）', { range }) };
  }
  const units = state.units.map(cloneUnit);
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target || target.team === caster.team) {
    return { state, ok: false, reason: t('请选择敌方目标') };
  }
  const targetEff = itemsById ? getEffectiveStats(target.role, itemsById, hooks) : null;
  const targetAntiPoison = targetEff ? targetEff.antiPoison : target.role.antiPoison;
  const targetMaxHp = targetEff ? targetEff.maxHp : target.role.maxHp;
  const effect = runWithBattle(hooks, state, () =>
    resolveSupportEffect(
      { mode: 'use_poison', inBattle: true, caster: caster.role, target: target.role, state, casterUnit: caster, targetUnit: target },
      { hp: 0, hurt: 0, poison: Math.max(0, Math.floor((activeUsePoison - targetAntiPoison) / 4)), mp: 0, tili: 2 },
      hooks
    )
  );
  const poisonBefore = target.role.poison;
  applySupportDelta(target.role, effect, targetMaxHp);
  const inflict = target.role.poison - poisonBefore;
  caster.role.tili = Math.max(0, caster.role.tili - effect.tili);
  caster.expGot = (caster.expGot ?? 0) + (inflict > 0 ? 1 : 0);
  if (target.role.hp <= 0) target.alive = false;
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  return {
    ok: true,
    hitUnitIds: [target.unitId],
    castVfx: { style: 'poison_mist', skillName: t('施毒'), from: { col: caster.col, row: caster.row }, to: targetPos, cells: [targetPos] },
    state: {
      ...state,
      units,
      logs: [...state.logs, t('{name} 对 {name2} 施放剧毒（+{inflict}）！', { name: tMod(caster.role.name), name2: tMod(target.role.name), inflict }), ...effect.logs].slice(-40),
      lastPopups: [{ id: makePopupId('psn'), col: target.col, row: target.row, text: effect.popupText ?? t('中毒+{inflict}', { inflict }), tone: 'poison' }],
    },
  };
}

export function executeHealAction(
  state: BattleState,
  unitId: string,
  targetPos: GridCoord,
  mod: ModPackage,
  rng: () => number = Math.random,
  hooks?: CoreHookInvoker | null
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return { state, ok: false, reason: t('当前无法医疗') };
  }
  if (isActionBlocked(state, active, ['heal'], hooks)) return blockedActionResult(state);
  const itemsById = cachedItemMap(mod);
  const casterHeal = getEffectiveStats(active.role, itemsById, hooks).heal;
  if (casterHeal < 20 || active.role.tili < 50) {
    return { state, ok: false, reason: t('医术或体力不足') };
  }
  const range = getActionRange(casterHeal, 'heal', active, hooks);
  if (manhattan({ col: active.col, row: active.row }, targetPos) > range) {
    return { state, ok: false, reason: t('目标超出医疗距离（{range}格）', { range }) };
  }
  const units = state.units.map(cloneUnit);
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target || target.team !== caster.team) {
    return { state, ok: false, reason: t('请选择我方目标') };
  }

  const targetMaxHp = getEffectiveStats(target.role, itemsById, hooks).maxHp;
  const base = { hp: 0, hurt: 0, poison: 0, mp: 0, tili: 4 };
  if (target.role.hurt <= casterHeal + 20) {
    const a = Math.max(1, Math.ceil(target.role.hurt / 25));
    const addHp = Math.floor((casterHeal * (5 - a)) / (6 - a)) + Math.floor(rng() * 5);
    base.hp = Math.min(targetMaxHp, target.role.hp + addHp) - target.role.hp;
    base.hurt = -Math.min(target.role.hurt, addHp);
  }
  const effect = runWithBattle(hooks, state, () =>
    resolveSupportEffect(
      { mode: 'heal', inBattle: true, caster: caster.role, target: target.role, state, casterUnit: caster, targetUnit: target },
      base,
      hooks
    )
  );
  const beforeHp = target.role.hp;
  const beforeHurt = target.role.hurt;
  applySupportDelta(target.role, effect, targetMaxHp);
  const realHeal = target.role.hp - beforeHp;
  let popupText = t('伤重难医');
  let tone: CombatPopup['tone'] = 'info';
  if (realHeal > 0 || target.role.hurt < beforeHurt) {
    caster.expGot = (caster.expGot ?? 0) + 1;
    popupText = t('医疗+{realHeal}', { realHeal });
    tone = 'heal';
  }
  if (effect.popupText) popupText = effect.popupText;
  if (target.role.hp <= 0) target.alive = false;
  caster.role.tili = Math.max(0, caster.role.tili - effect.tili);
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  return {
    ok: true,
    castVfx: { style: 'golden_heal', skillName: t('医疗'), from: { col: caster.col, row: caster.row }, to: targetPos, cells: [targetPos] },
    state: {
      ...state,
      units,
      logs: [...state.logs, t('{name} 为 {name2} 施针疗伤（+{realHeal}HP）！', { name: tMod(caster.role.name), name2: tMod(target.role.name), realHeal }), ...effect.logs].slice(-40),
      lastPopups: [{ id: makePopupId('hl'), col: target.col, row: target.row, text: popupText, tone }],
    },
  };
}

export function executeDepoisonAction(
  state: BattleState,
  unitId: string,
  targetPos: GridCoord,
  rng: () => number = Math.random,
  hooks?: CoreHookInvoker | null,
  mod?: ModPackage
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return { state, ok: false, reason: t('当前无法解毒') };
  }
  if (isActionBlocked(state, active, ['depoison'], hooks)) return blockedActionResult(state);
  const itemsById = mod ? cachedItemMap(mod) : null;
  const casterDePoison = itemsById
    ? getEffectiveStats(active.role, itemsById, hooks).dePoison
    : active.role.dePoison;
  if (casterDePoison < 20 || active.role.tili < 10) {
    return { state, ok: false, reason: t('解毒修为或体力不足') };
  }
  const range = getActionRange(casterDePoison, 'depoison', active, hooks);
  if (manhattan({ col: active.col, row: active.row }, targetPos) > range) {
    return { state, ok: false, reason: t('目标超出解毒距离（{range}格）', { range }) };
  }
  const units = state.units.map(cloneUnit);
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target || target.team !== caster.team) {
    return { state, ok: false, reason: t('请选择我方目标') };
  }

  const targetMaxHp = itemsById
    ? getEffectiveStats(target.role, itemsById, hooks).maxHp
    : target.role.maxHp;
  const base = { hp: 0, hurt: 0, poison: 0, mp: 0, tili: 2 };
  if (target.role.poison <= casterDePoison + 20) {
    const raw =
      Math.floor(casterDePoison / 3) +
      Math.floor(rng() * 10) -
      Math.floor(rng() * 10);
    base.poison = -Math.max(0, Math.min(target.role.poison, raw));
  }
  const effect = runWithBattle(hooks, state, () =>
    resolveSupportEffect(
      { mode: 'depoison', inBattle: true, caster: caster.role, target: target.role, state, casterUnit: caster, targetUnit: target },
      base,
      hooks
    )
  );
  const poisonBefore = target.role.poison;
  applySupportDelta(target.role, effect, targetMaxHp);
  const detox = poisonBefore - target.role.poison;
  let popupText = t('毒深难解');
  let tone: CombatPopup['tone'] = 'info';
  if (detox > 0) {
    caster.expGot = (caster.expGot ?? 0) + 1;
    popupText = t('中毒-{detox}', { detox });
    tone = 'poison';
  }
  if (effect.popupText) popupText = effect.popupText;
  if (target.role.hp <= 0) target.alive = false;
  caster.role.tili = Math.max(0, caster.role.tili - effect.tili);
  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  return {
    ok: true,
    castVfx: { style: 'golden_heal', skillName: t('解毒'), from: { col: caster.col, row: caster.row }, to: targetPos, cells: [targetPos] },
    state: {
      ...state,
      units,
      logs: [...state.logs, t('{name} 为 {name2} 逼出毒素（-{detox}）！', { name: tMod(caster.role.name), name2: tMod(target.role.name), detox }), ...effect.logs].slice(-40),
      lastPopups: [{ id: makePopupId('detox'), col: target.col, row: target.row, text: popupText, tone }],
    },
  };
}

export function executeItemInBattle(
  state: BattleState,
  unitId: string,
  itemId: string,
  targetPos: GridCoord,
  inventory: InventoryEntry[],
  mod: ModPackage,
  rng: () => number = Math.random,
  hooks?: CoreHookInvoker | null
): { result: ActionResult; inventory: InventoryEntry[] } {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed) {
    return {
      result: { state, ok: false, reason: t('当前无法使用物品') },
      inventory,
    };
  }
  const item = buildItemMap(mod).get(itemId);
  if (!item) {
    return {
      result: { state, ok: false, reason: t('物品不存在') },
      inventory,
    };
  }
  if (isActionBlocked(state, active, item.type === 'hidden_weapon' ? ['item', 'anqi'] : ['item'], hooks)) {
    return { result: blockedActionResult(state), inventory };
  }

  const units = state.units.map(cloneUnit);
  const caster = units.find((u) => u.unitId === unitId)!;
  const target = getUnitAt(units, targetPos);
  if (!target) {
    return {
      result: { state, ok: false, reason: t('该位置没有目标') },
      inventory,
    };
  }

  const popups: CombatPopup[] = [];
  const logs: string[] = [];

  if (item.type === 'consumable' && target.team === caster.team) {
    const itemsById = cachedItemMap(mod);
    const eff = getEffectiveStats(target.role, itemsById, hooks);
    const caps = getModRules().attrCaps;
    const maxTiliCap = Math.max(target.role.tili, getRoleMaxTili(target.role, hooks));
    const prevHp = target.role.hp;
    const prevMaxHp = target.role.maxHp;
    const prevMp = target.role.mp;
    const prevMaxMp = target.role.maxMp;
    const prevTili = target.role.tili;
    const prevHurt = target.role.hurt;
    const prevPoison = target.role.poison;

    let baseHpDelta = 0;
    let hurtAfterHp = prevHurt;
    if (item.hpRestore > 0) {
      let add = item.hpRestore - Math.floor(prevHurt / 2) + Math.floor(rng() * 10);
      if (add <= 0) add = 5 + Math.floor(rng() * 5);
      hurtAfterHp = Math.max(0, prevHurt - Math.floor(item.hpRestore / 4));
      baseHpDelta = Math.min(eff.maxHp, prevHp + add) - prevHp;
    }
    const targetMaxHpCap =
      target.team === 'player' ? Math.max(prevMaxHp, caps.maxHp) : Number.MAX_SAFE_INTEGER;
    const targetMaxMpCap =
      target.team === 'player' ? Math.max(prevMaxMp, caps.maxMp) : Number.MAX_SAFE_INTEGER;
    const base = {
      hp: baseHpDelta,
      maxHp: Math.min(targetMaxHpCap, prevMaxHp + item.maxHp) - prevMaxHp,
      mp: Math.min(eff.maxMp + item.maxMp, prevMp + item.mpRestore) - prevMp,
      maxMp: Math.min(targetMaxMpCap, prevMaxMp + item.maxMp) - prevMaxMp,
      tili: Math.min(maxTiliCap, prevTili + item.tiliRestore) - prevTili,
      hurt: Math.max(0, hurtAfterHp - item.hurtRestore) - prevHurt,
      poison: Math.max(0, prevPoison - Math.floor(item.poisonRestore / 2)) - prevPoison,
    };

    let res: {
      hp?: number;
      maxHp?: number;
      mp?: number;
      maxMp?: number;
      tili?: number;
      hurt?: number;
      poison?: number;
      extraPopups?: unknown;
      logs?: unknown;
    } = base;
    if (hooks?.hasHook('battle.calcConsumableEffect')) {
      const hookState: BattleState = { ...state, units, logs, lastPopups: popups };
      const out = runWithBattle(hooks, hookState, () =>
        hooks.invokeHookSync(
          'battle.calcConsumableEffect',
          { state: hookState, caster, target, item, base, isEstimate: false },
          () => base
        )
      );
      if (out && typeof out === 'object') {
        res = out as typeof res;
      }
    }

    const finalMaxHpDelta = finiteInt(res.maxHp) ?? base.maxHp;
    const finalMaxMpDelta = finiteInt(res.maxMp) ?? base.maxMp;
    const finalHpDelta = finiteInt(res.hp) ?? base.hp;
    const finalMpDelta = finiteInt(res.mp) ?? base.mp;
    const finalTiliDelta = finiteInt(res.tili) ?? base.tili;
    const finalHurtDelta = finiteInt(res.hurt) ?? base.hurt;
    const finalPoisonDelta = finiteInt(res.poison) ?? base.poison;

    target.role.maxHp = Math.max(1, Math.min(targetMaxHpCap, prevMaxHp + finalMaxHpDelta));
    target.role.maxMp = Math.max(0, Math.min(targetMaxMpCap, prevMaxMp + finalMaxMpDelta));
    target.role.hp = Math.max(
      0,
      Math.min(Math.max(target.role.maxHp, eff.maxHp + Math.max(0, finalMaxHpDelta)), prevHp + finalHpDelta)
    );
    target.role.mp = Math.max(
      0,
      Math.min(Math.max(target.role.maxMp, eff.maxMp + Math.max(0, finalMaxMpDelta)), prevMp + finalMpDelta)
    );
    target.role.tili = Math.max(0, Math.min(maxTiliCap, prevTili + finalTiliDelta));
    target.role.hurt = Math.max(0, Math.min(caps.hurt, prevHurt + finalHurtDelta));
    target.role.poison = Math.max(0, Math.min(caps.poison, prevPoison + finalPoisonDelta));

    const hpDelta = target.role.hp - prevHp;
    const mpDelta = target.role.mp - prevMp;
    const tiliDelta = target.role.tili - prevTili;

    popups.push({
      id: makePopupId('item', 'name'),
      col: caster.col,
      row: caster.row,
      text: item.name,
      tone: 'item',
    });
    if (hpDelta > 0) {
      popups.push({
        id: makePopupId('item', 'hp'),
        col: target.col,
        row: target.row,
        text: t('生命+{hpDelta}', { hpDelta }),
        tone: 'heal',
      });
    }
    if (mpDelta > 0) {
      popups.push({
        id: makePopupId('item', 'mp'),
        col: target.col,
        row: target.row,
        text: t('内力+{mpDelta}', { mpDelta }),
        tone: 'mp',
      });
    }
    if (tiliDelta > 0) {
      popups.push({
        id: makePopupId('item', 'tili'),
        col: target.col,
        row: target.row,
        text: t('体力+{tiliDelta}', { tiliDelta }),
        tone: 'hurt',
      });
    }
    if (res.extraPopups) {
      popups.push(...normalizePopupsFromHook(res.extraPopups, `xc_${target.unitId}`, { col: target.col, row: target.row }));
    }
    logs.push(t('{name} 使用了【{name2}】', { name: tMod(caster.role.name), name2: tMod(item.name) }));
    if (res.logs) logs.push(...toLuaArray<string>(res.logs).map(String));
  } else if (item.type === 'hidden_weapon' && target.team !== caster.team) {
    const itemsById = cachedItemMap(mod);
    const casterEff = getEffectiveStats(caster.role, itemsById, hooks);
    const targetEff = getEffectiveStats(target.role, itemsById, hooks);
    const anqiRange = getActionRange(casterEff.anqi, 'anqi', caster, hooks);
    if (manhattan({ col: caster.col, row: caster.row }, targetPos) > anqiRange) {
      return {
        result: { state, ok: false, reason: t('目标超出暗器射程（{anqiRange}格）', { anqiRange }) },
        inventory,
      };
    }
    const a = Math.min(3, Math.ceil(target.role.hurt / 33));
    const anqiAddHp = item.hpRestore < 0 ? item.hpRestore : -Math.max(30, Math.abs(item.attack));
    const v = Math.trunc(
      (Math.trunc(anqiAddHp / (4 - a)) - Math.floor(rng() * 5) - casterEff.anqi * 2) / 3
    );
    const baseDamage = Math.max(1, -v);
    const caps = getModRules().attrCaps;
    const basePoison =
      item.poisonAttack > 0 && targetEff.antiPoison < caps.antiPoison
        ? Math.max(0, Math.min(caps.poison, Math.floor((Math.floor((item.poisonAttack + casterEff.anqi) / 2) - targetEff.antiPoison) / 2)))
        : 0;
    let res: Partial<DamageHookResult> = { damage: baseDamage };
    if (hooks?.hasHook('battle.calcItemDamage')) {
      const hookState: BattleState = { ...state, units, logs, lastPopups: popups };
      const out = runWithBattle(hooks, hookState, () =>
        hooks.invokeHookSync(
          'battle.calcItemDamage',
          {
            state: hookState,
            caster,
            target,
            item,
            baseDamage,
            basePoison,
            casterPos: { col: caster.col, row: caster.row },
            targetPos: { col: target.col, row: target.row },
            distance: manhattan({ col: caster.col, row: caster.row }, { col: target.col, row: target.row }),
            isEstimate: false,
          },
          () => ({ damage: baseDamage })
        )
      );
      if (typeof out === 'number' && Number.isFinite(out)) res = { damage: out };
      else if (out && typeof out === 'object') res = out as Partial<DamageHookResult>;
    }
    const dodged = Boolean(res.dodged || res.immune);
    const dmg = dodged ? 0 : Math.max(0, finiteInt(res.damage) ?? baseDamage);
    let poisonAdd = 0;
    if (!dodged) {
      target.role.hp = Math.max(0, target.role.hp - dmg);
      const hurtAdd = finiteInt(res.hurt) ?? Math.floor(dmg / 4);
      target.role.hurt = Math.max(0, Math.min(caps.hurt, target.role.hurt + hurtAdd));
      caster.expGot = (caster.expGot ?? 0) + 2 + Math.floor(dmg / 5);
      poisonAdd = Math.max(0, finiteInt(res.poison) ?? basePoison);
      if (poisonAdd > 0) target.role.poison = Math.min(caps.poison, target.role.poison + poisonAdd);
      applyDamageMpDeltas(caster, target, res, popups, casterEff.maxMp, targetEff.maxMp);
      const reflect = finiteInt(res.reflectDamage) ?? 0;
      if (reflect > 0) {
        caster.role.hp = Math.max(1, caster.role.hp - reflect);
        popups.push({ id: makePopupId('ref', caster.unitId), col: caster.col, row: caster.row, text: t('反弹-{reflectDamage}', { reflectDamage: reflect }), tone: 'hurt' });
      }
      const lifesteal = finiteInt(res.lifestealHp) ?? 0;
      if (lifesteal > 0) {
        caster.role.hp = Math.min(casterEff.maxHp, caster.role.hp + lifesteal);
        popups.push({ id: makePopupId('ls', caster.unitId), col: caster.col, row: caster.row, text: t('吸血+{lifestealHp}', { lifestealHp: lifesteal }), tone: 'heal' });
      }
    }
    if (target.role.hp <= 0) {
      target.alive = false;
      caster.expGot = (caster.expGot ?? 0) + target.role.level * 10;
    }
    const popupText = res.popupText
      ? String(res.popupText)
      : res.dodged
        ? t('闪避')
        : res.immune
          ? t('免疫')
          : `-${dmg}`;
    popups.push({
      id: makePopupId('item'),
      col: target.col,
      row: target.row,
      text: popupText,
      tone: res.popupTone ?? (dodged ? 'info' : 'damage'),
      ...popupStyle(res.popupColor, res.popupScale),
    });
    if (poisonAdd > 0) {
      popups.push({
        id: makePopupId('item', 'psn'),
        col: target.col,
        row: target.row,
        text: t('中毒+{poisonAdd}', { poisonAdd }),
        tone: 'poison',
      });
    }
    if (res.extraPopups) {
      popups.push(...normalizePopupsFromHook(res.extraPopups, `xi_${target.unitId}`, { col: target.col, row: target.row }));
    }
    if (dodged) {
      logs.push(t('{name} {popupText}了 {name2} 的【{name3}】！', { name: tMod(target.role.name), popupText, name2: tMod(caster.role.name), name3: tMod(item.name) }));
    } else {
      logs.push(t('{name} 掷出暗器【{name2}】，击中 {name3} 造成 {dmg} 伤害！', { name: tMod(caster.role.name), name2: tMod(item.name), name3: tMod(target.role.name), dmg }));
    }
    if (res.logs) logs.push(...toLuaArray<string>(res.logs).map(String));
  } else {
    return {
      result: { state, ok: false, reason: t('该物品不可用于此目标') },
      inventory,
    };
  }

  let nextInventory = inventory;
  if (item.consumable) {
    const removed = removeInventoryItem(inventory, itemId, 1);
    if (!removed.ok) {
      return {
        result: { state, ok: false, reason: t('物品数量不足') },
        inventory,
      };
    }
    nextInventory = removed.inventory;
  }

  caster.hasActed = true;
  if (targetPos.col !== caster.col || targetPos.row !== caster.row) {
    caster.facingRotY = computeFacingRotY(state.grid, { col: caster.col, row: caster.row }, targetPos);
  }
  const hitUnitIds =
    item.type === 'hidden_weapon' && !popups.some((p) => p.text === t('闪避') || p.text === t('免疫'))
      ? [target.unitId]
      : [];
  const killedUnitIds = item.type === 'hidden_weapon' && !target.alive ? [target.unitId] : [];
  const nextStatus = judgeBattleStatus(state, units, hooks);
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
  mod: ModPackage,
  rng: () => number = Math.random,
  hooks?: CoreHookInvoker | null
): ActionResult {
  if (state.status !== 'ongoing') {
    return { state, ok: false, reason: t('战斗已结束') };
  }
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId) {
    return { state, ok: false, reason: t('当前并非该角色回合') };
  }
  if (active.hasActed) {
    return { state, ok: false, reason: t('本回合已行动') };
  }
  if (isActionBlocked(state, active, ['rest'], hooks)) return blockedActionResult(state);

  const defaultRest = (): ActionResult => {
    const itemsById = buildItemMap(mod);
    const units = state.units.map(cloneUnit);
    const unit = units.find((u) => u.unitId === unitId)!;
    const eff = getEffectiveStats(unit.role, itemsById, hooks);

    const prevTili = unit.role.tili;
    const addTili = 3 + Math.floor(rng() * 3);
    unit.role.tili = Math.min(Math.max(unit.role.tili, getRoleMaxTili(unit.role, hooks)), unit.role.tili + addTili);
    const tiliGain = unit.role.tili - prevTili;

    let hpGain = 0;
    let mpGain = 0;
    if (unit.role.tili > 30) {
      const maxR = Math.max(0, Math.floor(unit.role.tili / 10) - 3);
      const addHpMp = 3 + (maxR > 0 ? Math.floor(rng() * (maxR + 1)) : 0);
      const prevHp = unit.role.hp;
      const prevMp = unit.role.mp;
      unit.role.hp = Math.min(eff.maxHp, unit.role.hp + addHpMp);
      unit.role.mp = Math.min(eff.maxMp, unit.role.mp + addHpMp);
      hpGain = unit.role.hp - prevHp;
      mpGain = unit.role.mp - prevMp;
    }

    unit.hasMoved = true;
    unit.hasActed = true;

    const popups: CombatPopup[] = [];
    if (hpGain > 0 || mpGain > 0) {
      const parts: string[] = [];
      if (hpGain > 0) parts.push(`+${hpGain}HP`);
      if (mpGain > 0) parts.push(`+${mpGain}MP`);
      if (tiliGain > 0) parts.push(t('+{tiliGain}体力', { tiliGain }));
      popups.push({
        id: makePopupId('rest'),
        col: unit.col,
        row: unit.row,
        text: t('调息 {val}', { val: parts.join(' ') }),
        tone: 'heal',
      });
    } else {
      popups.push({
        id: makePopupId('rest'),
        col: unit.col,
        row: unit.row,
        text: tiliGain > 0 ? t('体力+{tiliGain}', { tiliGain }) : t('休息'),
        tone: 'info',
      });
    }

    return {
      ok: true,
      state: {
        ...state,
        units,
        logs: [...state.logs, t('{name} 原地休息，略作调息。', { name: tMod(unit.role.name) })].slice(-40),
        lastPopups: popups,
      },
    };
  };

  if (hooks?.hasHook('battle.onRest')) {
    const out = hooks.invokeHookSync(
      'battle.onRest',
      { state, unit: active },
      () => {
        const d = defaultRest();
        return { state: d.state, popups: d.state.lastPopups, logs: [] as string[] };
      }
    ) as { state?: BattleState; popups?: unknown; logs?: unknown } | null;
    if (out && typeof out === 'object') {
      const nextUnits = out.state?.units
        ? normalizeUnitsFromHook(out.state.units, state.units.map(cloneUnit))
        : state.units.map(cloneUnit);
      const u = nextUnits.find((x) => x.unitId === unitId);
      if (u) {
        u.hasMoved = true;
        u.hasActed = true;
      }
      const nextPopups = out.popups
        ? normalizePopupsFromHook(out.popups, 'rest', { col: active.col, row: active.row })
        : (out.state?.lastPopups ?? []);
      const extraLogs = out.logs ? toLuaArray<string>(out.logs).map(String) : [];
      const baseLogs = out.state?.logs ? toLuaArray<string>(out.state.logs).map(String) : state.logs;
      return {
        ok: true,
        state: {
          ...state,
          units: nextUnits,
          logs: [...baseLogs, ...extraLogs].slice(-40),
          lastPopups: nextPopups,
        },
      };
    }
  }
  return defaultRest();
}

/**
 * Start of the active unit's turn: buffs that tick on turn start, then inner injury / poison and the
 * MOD's `battle.onTurnStart`.
 */
export function applyStartOfTurnPoisonHurt(
  state: BattleState,
  hooks?: CoreHookInvoker | null,
  mod?: ModPackage
): { state: BattleState; triggered: boolean; skipTurn?: boolean } {
  if (state.status !== 'ongoing') return { state, triggered: false };
  const active = getActiveUnit(state);
  if (!active?.buffs) return startOfTurnInjuries(state, hooks);
  const units = state.units.map(cloneUnit);
  const tick = tickUnitBuffs(state, units, active.unitId, 'turnStart', hooks, mod);
  if (!tick.popups.length && !tick.logs.length) return startOfTurnInjuries({ ...state, units }, hooks);
  const ticked: BattleState = { ...state, units, logs: [...state.logs, ...tick.logs].slice(-40), lastPopups: tick.popups };
  const res = startOfTurnInjuries(ticked, hooks);
  return {
    ...res,
    triggered: true,
    state: { ...res.state, lastPopups: res.triggered ? [...tick.popups, ...res.state.lastPopups] : tick.popups },
  };
}

function startOfTurnInjuries(
  state: BattleState,
  hooks?: CoreHookInvoker | null
): { state: BattleState; triggered: boolean; skipTurn?: boolean } {
  if (state.status !== 'ongoing') return { state, triggered: false };
  const active = getActiveUnit(state);
  if (!active) return { state, triggered: false };
  if (active.tags?.[SKIP_NEXT_TURN_TAG]) {
    // A hit handed this unit's turn away (`endUnitTurn`): consume the mark and pass.
    const units = state.units.map((u) => {
      if (u.unitId !== active.unitId) return u;
      const tags = { ...(u.tags ?? {}) };
      delete tags[SKIP_NEXT_TURN_TAG];
      return { ...u, tags };
    });
    return {
      triggered: true,
      skipTurn: true,
      state: { ...state, units, logs: [...state.logs, t('{name} 本回合无法行动。', { name: tMod(active.role.name) })].slice(-40) },
    };
  }

  const defaultStart = (): { state: BattleState; triggered: boolean; skipTurn?: boolean } => {
    const hurtEffect = Math.floor(active.role.hurt / 20);
    const poisonEffect = Math.floor(active.role.poison / 10);
    if (hurtEffect <= 0 && poisonEffect <= 0) {
      return { state, triggered: false };
    }

    const units = state.units.map(cloneUnit);
    const target = units.find((u) => u.unitId === active.unitId);
    if (!target || !target.alive) return { state, triggered: false };

    let hp = target.role.hp;
    const hurtEffectRst = Math.min(hp, Math.max(0, hurtEffect));
    hp -= hurtEffectRst;
    const poisonEffectRst = Math.min(hp, Math.max(0, poisonEffect));
    hp -= poisonEffectRst;
    if (hp < 1) hp = 1;
    target.role.hp = hp;

    const popups: CombatPopup[] = [];
    const logs = [...state.logs];
    if (hurtEffectRst > 0) {
      popups.push({
        id: makePopupId('hurt'),
        col: target.col,
        row: target.row,
        text: `-${hurtEffectRst}`,
        tone: 'hurt',
      });
      logs.push(t('{name} 内伤发作，损失 {hurtEffectRst} 点生命！', { name: tMod(target.role.name), hurtEffectRst }));
    }
    if (poisonEffectRst > 0) {
      popups.push({
        id: makePopupId('psn', '1'),
        col: target.col,
        row: target.row,
        text: `-${poisonEffectRst}`,
        tone: 'poison',
      });
      logs.push(t('{name} 剧毒攻心，损失 {poisonEffectRst} 点生命！', { name: tMod(target.role.name), poisonEffectRst }));
    }

    const triggered = hurtEffectRst > 0 || poisonEffectRst > 0;
    return {
      triggered,
      state: {
        ...state,
        units,
        logs: logs.slice(-40),
        lastPopups: popups,
      },
    };
  };

  if (hooks?.hasHook('battle.onTurnStart')) {
    const startUnits = state.units.map(cloneUnit);
    const preSnap = startUnits.map(cloneUnit);
    const startWorking: BattleState = {
      ...state,
      units: startUnits,
      turnOrder: [...state.turnOrder],
      extraTurnQueue: [...(state.extraTurnQueue ?? [])],
      logs: [...state.logs],
      lastPopups: [],
    };
    const startActive = startUnits.find((u) => u.unitId === active.unitId) ?? active;
    const out = runWithBattle(hooks, startWorking, () =>
      hooks.invokeHookSync(
        'battle.onTurnStart',
        { state: startWorking, unit: startActive },
        () => {
          const d = defaultStart();
          const mergedUnits = d.state.units.map((du) => {
            const live = startWorking.units.find((lu) => lu.unitId === du.unitId);
            return live ? { ...du, buffs: live.buffs, buffTurns: live.buffTurns, tags: live.tags } : du;
          });
          startWorking.units = mergedUnits;
          return {
            state: { ...d.state, units: mergedUnits },
            skipTurn: false,
            popups: d.state.lastPopups,
            logs: [] as string[],
            triggered: d.triggered,
          };
        }
      )
    ) as {
      state?: BattleState;
      skipTurn?: boolean;
      skipText?: string;
      popups?: unknown;
      logs?: unknown;
      triggered?: boolean;
    } | null;

    if (out && typeof out === 'object') {
      const nextUnits = out.state?.units
        ? normalizeUnitsFromHook(out.state.units, startWorking.units, preSnap)
        : startWorking.units;
      const popups = [
        ...startWorking.lastPopups,
        ...(out.popups
          ? normalizePopupsFromHook(out.popups, 'ts', { col: active.col, row: active.row })
          : (out.state?.lastPopups ?? [])),
      ];
      const skipTurn = Boolean(out.skipTurn);
      if (skipTurn && out.skipText) {
        popups.push({
          id: makePopupId('skip'),
          col: active.col,
          row: active.row,
          text: String(out.skipText),
          tone: 'info',
        });
      }
      const extraLogs = out.logs ? toLuaArray<string>(out.logs).map(String) : [];
      const baseLogs = out.state?.logs
        ? toLuaArray<string>(out.state.logs).map(String)
        : startWorking.logs;
      const triggered = Boolean(out.triggered) || popups.length > 0 || skipTurn;
      return {
        triggered,
        skipTurn,
        state: {
          ...state,
          units: nextUnits,
          turnOrder: startWorking.turnOrder,
          extraTurnQueue:
            startWorking.extraTurnQueue && startWorking.extraTurnQueue.length > 0
              ? startWorking.extraTurnQueue
              : undefined,
          status: judgeBattleStatus(state, nextUnits, hooks),
          logs: [...baseLogs, ...extraLogs].slice(-40),
          lastPopups: popups,
        },
      };
    }
  }
  return defaultStart();
}

export function retreatBattle(state: BattleState): BattleState {
  if (!state.canRetreat) return state;
  return {
    ...state,
    status: 'retreated',
    logs: [...state.logs, t('全队撤离了战场！')].slice(-40),
  };
}

function evaluateBattleStatusImpl(units: BattleUnit[]): BattleState['status'] {
  const anyPlayer = units.some((u) => u.team === 'player' && u.alive);
  const anyEnemy = units.some((u) => u.team === 'enemy' && u.alive);
  if (!anyEnemy) return 'victory';
  if (!anyPlayer) return 'defeat';
  return 'ongoing';
}
const evaluateBattleStatus = overridable('battle.evaluateBattleStatus', evaluateBattleStatusImpl);

const BATTLE_STATUSES: ReadonlySet<string> = new Set(['ongoing', 'victory', 'defeat', 'retreated']);

/**
 * The engine's verdict on whether the fight is over, re-judged by the MOD's `battle.checkStatus`
 * hook (surrender after N rounds, fights that end on a condition instead of a wipe...).
 */
function judgeBattleStatus(
  state: BattleState,
  units: BattleUnit[],
  hooks?: CoreHookInvoker | null
): BattleState['status'] {
  const defaultStatus = evaluateBattleStatus(units);
  if (!hooks?.hasHook('battle.checkStatus')) return defaultStatus;
  const out = hooks.invokeHookSync(
    'battle.checkStatus',
    { state: { ...state, units }, defaultStatus },
    (ctx) => ctx.defaultStatus
  );
  return typeof out === 'string' && BATTLE_STATUSES.has(out) ? (out as BattleState['status']) : defaultStatus;
}


function advanceTurnImpl(
  state: BattleState,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): BattleState {
  if (state.status !== 'ongoing') return state;

  let units = state.units.map(cloneUnit);
  let logs = [...state.logs];
  const endPopups: CombatPopup[] = [];
  const frontId = state.turnOrder[state.activeUnitIndex] ?? state.turnOrder[0];
  let prevActive = frontId ? units.find((u) => u.unitId === frontId) : undefined;
  const wasWaiting = Boolean(prevActive?.isWaiting);
  let extraTurnQueue = [...(state.extraTurnQueue ?? [])];
  let nextOrder = [...state.turnOrder];

  // Buffs that tick at the end of the bearer's turn (a unit that chose to wait has not ended its turn).
  if (prevActive?.alive && !wasWaiting) {
    const tick = tickUnitBuffs(state, units, prevActive.unitId, 'turnEnd', hooks, mod);
    endPopups.push(...tick.popups);
    logs.push(...tick.logs);
  }

  // Run `battle.onTurnEnd` hook before advancing queue (supports passive regen, burn, buff expiry, 强制再动!)
  if (prevActive && hooks?.hasHook('battle.onTurnEnd')) {
    const preEndSnap = units.map(cloneUnit);
    const endWorking: BattleState = {
      ...state,
      units,
      turnOrder: nextOrder,
      extraTurnQueue,
      logs,
      lastPopups: endPopups,
    };
    const endRes = runWithBattle(hooks, endWorking, () =>
      hooks.invokeHookSync(
        'battle.onTurnEnd',
        { state: endWorking, unit: prevActive, wasWaiting },
        () => ({ state: endWorking })
      )
    ) as {
      state?: BattleState;
      extraTurnUnitId?: string;
      popups?: unknown;
      logs?: unknown;
    } | null;
    if (endRes && typeof endRes === 'object') {
      if (endRes.state?.units) {
        units = normalizeUnitsFromHook(endRes.state.units, endWorking.units, preEndSnap);
        prevActive = frontId ? units.find((u) => u.unitId === frontId) : undefined;
      }
      if (endRes.popups) {
        endPopups.push(
          ...normalizePopupsFromHook(endRes.popups, 'te', {
            col: prevActive?.col ?? 0,
            row: prevActive?.row ?? 0,
          })
        );
      }
      if (endRes.logs) {
        logs.push(...toLuaArray<string>(endRes.logs).map(String));
      }
      if (typeof endRes.extraTurnUnitId === 'string' && endRes.extraTurnUnitId) {
        extraTurnQueue.push(endRes.extraTurnUnitId);
      }
    }
  }

  let nextRestore = state.extraTurnRestore;

  if (prevActive) {
    prevActive.hasMoved = false;
    prevActive.movedSteps = 0;
    prevActive.isWaiting = false;
    prevActive.turnStartPos = undefined;
    prevActive.turnStartFacingRotY = undefined;
    prevActive.turnStartMovedSteps = undefined;

    if (nextRestore && nextRestore.unitId === prevActive.unitId) {
      // Completing an extra turn: restore unit back to its original queue slot & acted state
      const restore = nextRestore;
      nextRestore = undefined;
      nextOrder = nextOrder.filter((id) => id !== prevActive!.unitId);
      if (prevActive.alive) {
        const pos = Math.max(0, Math.min(nextOrder.length, restore.origIndex));
        nextOrder.splice(pos, 0, prevActive.unitId);
        prevActive.hasActed = restore.origHasActed;
      }
    } else {
      prevActive.hasActed = true;
      nextOrder = nextOrder.filter((id) => id !== frontId);
      if (prevActive.alive) {
        nextOrder.push(prevActive.unitId);
      }
    }
  }

  nextOrder = nextOrder.filter((id) => Boolean(units.find((u) => u.unitId === id && u.alive)));
  const nextStatus = judgeBattleStatus(state, units, hooks);
  let nextRound = state.round;

  // Check if any queued extra turn (强制再动) should fire next without disturbing normal turn order!
  while (extraTurnQueue.length > 0 && nextStatus === 'ongoing') {
    const candId = extraTurnQueue.shift()!;
    const cand = units.find((u) => u.unitId === candId && u.alive);
    if (!cand) continue;
    const origIdx = nextOrder.indexOf(cand.unitId);
    const origHasActed = cand.hasActed;
    nextOrder = nextOrder.filter((id) => id !== cand.unitId);
    nextOrder.unshift(cand.unitId);
    cand.hasActed = false;
    cand.hasMoved = false;
    cand.movedSteps = 0;
    cand.isWaiting = false;
    cand.turnStartPos = undefined;
    cand.turnStartFacingRotY = undefined;
    cand.turnStartMovedSteps = undefined;
    endPopups.push({
      id: makePopupId('ext', cand.unitId),
      col: cand.col,
      row: cand.row,
      text: t('额外回合'),
      tone: 'info',
    });
    return {
      ...state,
      round: nextRound,
      turnSeq: (state.turnSeq ?? 1) + 1,
      units,
      turnOrder: nextOrder,
      activeUnitIndex: 0,
      status: nextStatus,
      logs: logs.slice(-40),
      lastPopups: endPopups,
      extraTurnQueue: extraTurnQueue.length > 0 ? extraTurnQueue : undefined,
      extraTurnRestore: {
        unitId: cand.unitId,
        origIndex: origIdx >= 0 ? origIdx : nextOrder.length - 1,
        origHasActed,
      },
    };
  }

  const nextFront = nextOrder[0]
    ? units.find((u) => u.unitId === nextOrder[0] && u.alive)
    : undefined;

  if (!nextFront) {
    return {
      ...state,
      round: nextRound,
      turnSeq: (state.turnSeq ?? 1) + 1,
      units,
      turnOrder: nextOrder,
      activeUnitIndex: 0,
      status: nextStatus,
      logs: logs.slice(-40),
      lastPopups: endPopups,
      extraTurnQueue: undefined,
      extraTurnRestore: nextRestore,
    };
  }

  if (nextFront.hasActed) {
    nextRound += 1;
    for (const u of units) {
      if (u.alive) {
        u.hasMoved = false;
        u.movedSteps = 0;
        u.hasActed = false;
        u.hasDeferred = false;
        u.isWaiting = false;
        u.turnStartPos = undefined;
        u.turnStartFacingRotY = undefined;
        u.turnStartMovedSteps = undefined;
      }
    }
    nextOrder = buildTurnOrder(units, mod, nextRound, hooks);
    logs.push(t('—— 第 {nextRound} 回合 ——', { nextRound }));
  } else {
    // Allow waiting units to continue spending any remaining move points (Row 292).
    if (!nextFront.isWaiting) {
      nextFront.movedSteps = 0;
    }
    nextFront.hasMoved = false;
    nextFront.turnStartPos = undefined;
    nextFront.turnStartFacingRotY = undefined;
    nextFront.turnStartMovedSteps = undefined;
    nextFront.isWaiting = false;
  }

  return {
    ...state,
    round: nextRound,
    turnSeq: (state.turnSeq ?? 1) + 1,
    units,
    turnOrder: nextOrder,
    activeUnitIndex: 0,
    status: nextStatus,
    logs: logs.slice(-40),
    lastPopups: endPopups,
    extraTurnQueue: undefined,
    extraTurnRestore: nextRestore,
  };
}
export const advanceTurn = overridable('battle.advanceTurn', advanceTurnImpl);


export interface AIDecision {
  moveTo?: GridCoord;
  skillId?: string;
  targetPos?: GridCoord;
  actionKind?: 'skill' | 'heal' | 'depoison' | 'use_poison' | 'rest' | 'item' | 'wait' | 'custom';
  /** `actionKind: 'item'`: item to use on `targetPos` (the unit's own cell when omitted). */
  itemId?: string;
  /** `actionKind: 'custom'`: id handed to `battle.aiCustomAction`. */
  customId?: string;
  rest: boolean;
}

const AI_ACTION_KINDS: ReadonlySet<string> = new Set(['skill', 'heal', 'depoison', 'use_poison', 'rest', 'item', 'wait', 'custom']);

/**
 * Runs a MOD-defined AI action (`battle.decideAI` returned `actionKind: 'custom'`). The hook runs
 * with the battle bound, so `sdk.battle.*` changes land in the returned state. The unit's turn
 * ends unless the hook returns `endTurn: false`.
 */
export function executeAICustomAction(
  state: BattleState,
  unitId: string,
  customId: string,
  targetPos: GridCoord | undefined,
  hooks?: CoreHookInvoker | null
): ActionResult {
  const active = getActiveUnit(state);
  if (!active || active.unitId !== unitId || active.hasActed || !hooks?.hasHook('battle.aiCustomAction')) {
    return { state, ok: false, reason: t('当前无法行动') };
  }
  const working: BattleState = { ...state, units: state.units.map(cloneUnit), logs: [...state.logs], lastPopups: [] };
  const unit = working.units.find((u) => u.unitId === unitId)!;
  const out = runWithBattle(hooks, working, () =>
    hooks.invokeHookSync('battle.aiCustomAction', { state: working, unit, customId, targetPos }, () => ({}))
  ) as { ok?: boolean; endTurn?: boolean; logs?: unknown; popups?: unknown } | null;
  if (out && out.ok === false) return { state, ok: false, reason: t('当前无法行动') };
  if (out?.logs) working.logs.push(...toLuaArray<string>(out.logs).map(String));
  if (out?.popups) {
    working.lastPopups.push(...normalizePopupsFromHook(out.popups, `ai_${unitId}`, { col: unit.col, row: unit.row }));
  }
  if (out?.endTurn !== false) unit.hasActed = true;
  if (targetPos && (targetPos.col !== unit.col || targetPos.row !== unit.row)) {
    unit.facingRotY = computeFacingRotY(working.grid, { col: unit.col, row: unit.row }, targetPos);
  }
  return {
    ok: true,
    state: { ...working, status: judgeBattleStatus(working, working.units, hooks), logs: working.logs.slice(-40) },
  };
}

function computeFoePathDistanceMap(
  state: BattleState,
  unitId: string,
  foes: BattleUnit[],
  ignoreOtherUnits = false
): Map<string, number> {
  const occupied = new Set<string>();
  if (!ignoreOtherUnits) {
    for (const u of state.units) {
      if (!u.alive || u.unitId === unitId) continue;
      if (foes.some((f) => f.unitId === u.unitId)) continue;
      occupied.add(gridKey(u.col, u.row));
    }
  }
  const dist = new Map<string, number>();
  const queue: GridCoord[] = [];
  for (const f of foes) {
    const k = gridKey(f.col, f.row);
    if (!dist.has(k)) {
      dist.set(k, 0);
      queue.push({ col: f.col, row: f.row });
    }
  }
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const curDist = dist.get(gridKey(cur.col, cur.row))!;
    for (const d of CARDINAL_DIRS) {
      const next = { col: cur.col + d.col, row: cur.row + d.row };
      if (!isInsideGrid(state.grid, next) || isCellBlocked(state.grid, next)) continue;
      const k = gridKey(next.col, next.row);
      if (dist.has(k) || occupied.has(k)) continue;
      dist.set(k, curDist + 1);
      queue.push(next);
    }
  }
  return dist;
}

function computeBestAIActionImpl(
  state: BattleState,
  unitId: string,
  mod: ModPackage,
  hooks?: CoreHookInvoker | null
): AIDecision {
  const unit = state.units.find((u) => u.unitId === unitId && u.alive);
  if (!unit) return { rest: true, actionKind: 'rest' };

  const computeDefault = (): AIDecision => {
    const foes = state.units.filter((u) => u.alive && u.team !== unit.team);
    const allies = state.units.filter((u) => u.alive && u.team === unit.team);
    if (foes.length === 0) return { rest: true, actionKind: 'rest' };

    const candidateMoves: GridCoord[] = [
      { col: unit.col, row: unit.row },
      ...getReachableCells(state, unitId, mod, hooks),
    ];

    const aiItemsById = cachedItemMap(mod);
    const unitEff = getEffectiveStats(unit.role, aiItemsById, hooks);
    if (unit.team === 'enemy' && unit.items?.length && !isActionBlocked(state, unit, ['item'], hooks)) {
      let bestItemId: string | undefined;
      let bestItemScore = 0;
      for (const entry of unit.items) {
        if (!entry || entry.count <= 0) continue;
        const itemDef = aiItemsById.get(entry.itemId);
        if (!itemDef || itemDef.type !== 'consumable') continue;
        let score = 0;
        if (unitEff.maxHp > 0 && unit.role.hp < unitEff.maxHp * 0.35 && itemDef.hpRestore > 0) {
          const need = unitEff.maxHp - unit.role.hp;
          score += Math.min(itemDef.hpRestore, need) - itemDef.hpRestore * 0.05;
          if (unit.role.hp < unitEff.maxHp * 0.15) score *= 3;
        }
        if (unitEff.maxMp > 0 && unit.role.mp < unitEff.maxMp * 0.2 && itemDef.mpRestore > 0) {
          const need = unitEff.maxMp - unit.role.mp;
          score += Math.min(itemDef.mpRestore, need) * 0.5 - itemDef.mpRestore * 0.05;
        }
        if (unit.role.poison >= 50 && itemDef.poisonRestore > 0) {
          score += Math.min(itemDef.poisonRestore, unit.role.poison) - itemDef.poisonRestore * 0.05;
        }
        if (unit.role.tili < 15 && itemDef.tiliRestore > 0) {
          score += Math.min(itemDef.tiliRestore, 100 - unit.role.tili) - itemDef.tiliRestore * 0.05;
        }
        if (score > bestItemScore) {
          bestItemScore = score;
          bestItemId = entry.itemId;
        }
      }
      if (bestItemId) {
        let fleePos: GridCoord = { col: unit.col, row: unit.row };
        let bestFleeDist = -1;
        for (const m of candidateMoves) {
          const d = Math.min(...foes.map((f) => manhattan(m, { col: f.col, row: f.row })));
          if (d > bestFleeDist) {
            bestFleeDist = d;
            fleePos = m;
          }
        }
        const same = fleePos.col === unit.col && fleePos.row === unit.row;
        return {
          moveTo: same ? undefined : fleePos,
          targetPos: fleePos,
          actionKind: 'item',
          itemId: bestItemId,
          rest: false,
        };
      }
    }

    const allyMaxHp = (a: BattleUnit) => Math.max(1, getEffectiveStats(a.role, aiItemsById, hooks).maxHp);
    if (unitEff.heal >= 20 && unit.role.tili >= 50) {
      const healRange = getActionRange(unitEff.heal, 'heal', unit, hooks);
      const woundedAlly = allies
        .filter((a) => a.role.hp < allyMaxHp(a) * 0.4 && a.role.hurt <= unitEff.heal + 20)
        .sort((a, b) => a.role.hp / allyMaxHp(a) - b.role.hp / allyMaxHp(b))[0];
      if (woundedAlly) {
        const reachMove = candidateMoves.find(
          (m) => manhattan(m, { col: woundedAlly.col, row: woundedAlly.row }) <= healRange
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
    if (unitEff.dePoison >= 20 && unit.role.tili >= 10) {
      const detoxRange = getActionRange(unitEff.dePoison, 'depoison', unit, hooks);
      const poisonedAlly = allies.find(
        (a) => a.role.poison >= 35 && a.role.poison <= unitEff.dePoison + 20
      );
      if (poisonedAlly) {
        const reachMove = candidateMoves.find(
          (m) => manhattan(m, { col: poisonedAlly.col, row: poisonedAlly.row }) <= detoxRange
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

    const usableSkills = getUsableBattleSkills(unit, mod, hooks)
      .map((learned) => ({
        learned,
        def: mod.skills.find((s) => s.id === learned.skillId),
      }))
      .filter(
        (x): x is { learned: { skillId: string; level: number; exp: number }; def: SkillDef } =>
          Boolean(x.def) &&
          unit.role.mp >= x.def!.mpCost &&
          unit.role.tili >= getSkillMinTiliToUse(x.def!)
      );

    let bestScore = -Infinity;
    let bestDecision: AIDecision = { rest: true, actionKind: 'rest' };
    const decide = (movePos: GridCoord, skillId: string, targetPos: GridCoord): AIDecision => ({
      moveTo: movePos.col === unit.col && movePos.row === unit.row ? undefined : movePos,
      skillId,
      targetPos,
      actionKind: 'skill',
      rest: false,
    });
    const at = (c: GridCoord) => c.col * 4096 + c.row;
    const allyAt = new Map(allies.map((a) => [at(a), a] as const));
    const foeAt = new Map(foes.map((f) => [at(f), f] as const));
    // Except for lines, the covered cells follow from the aimed cell alone: many moves share each aim.
    const coverByAim = new Map<SkillDef, Map<number, { affected: GridCoord[]; hit: BattleUnit[] }>>();
    const coverAt = (movePos: GridCoord, targetPos: GridCoord, skill: SkillDef, level: number) => {
      let byAim = coverByAim.get(skill);
      if (!byAim) coverByAim.set(skill, (byAim = new Map()));
      const cached = skill.coverType === 'LINE' ? undefined : byAim.get(at(targetPos));
      if (cached) return cached;
      const affected = getAffectedCells(movePos, targetPos, skill, state.grid, level, hooks);
      const hit: BattleUnit[] = [];
      for (const c of affected) {
        const foe = foeAt.get(at(c));
        if (foe) hit.push(foe);
      }
      const cover = { affected, hit };
      if (skill.coverType !== 'LINE') byAim.set(at(targetPos), cover);
      return cover;
    };

    const supportEstCache = new Map<string, number>();
    const hasSupportHook = Boolean(hooks?.hasHook('battle.calcSkillSupport'));
    const hasStrategyHook = Boolean(hooks?.hasHook('battle.getSkillAIStrategy'));
    const poisonCap = getModRules().attrCaps.poison;
    const unitMaxHp = Math.max(1, unitEff.maxHp);

    // Match V1 `AIManager.GetMoveAndCastPos` strategy selection (with optional MOD hook e.g. FarCast).
    const resolveSkillAIStrategy = (skill: SkillDef): 'short' | 'normal' => {
      const dt = skill.damageType ?? 0;
      const defaultStrategy: 'short' | 'normal' =
        dt === 0 ? 'short' : dt === 2 ? (unit.role.hp > unitMaxHp * 0.5 ? 'short' : 'normal') : 'normal';
      if (!hasStrategyHook) return defaultStrategy;
      const out = hooks!.invokeHookSync(
        'battle.getSkillAIStrategy',
        { state, caster: unit, skill },
        () => defaultStrategy
      );
      return out === 'normal' || out === 'short' ? out : defaultStrategy;
    };

    const attackCandidates: Array<{
      movePos: GridCoord;
      caster: BattleUnit;
      skill: SkillDef;
      level: number;
      targetPos: GridCoord;
      hit: BattleUnit[];
    }> = [];

    // Stage 1 (V1 `AIManager.GetMoveAndCastPos`):
    // - Heal skills pick best ally recovery candidate across reachable cells.
    // - Attack skills pick ONE purely geometric `(movePos, targetPos, hit)` per skill by hit count
    //   and `AIStrategy` distance (never inspecting target HP / defence / damage), matching V1
    //   so tanks in front draw aggro instead of AI chasing low-HP targets across the map (#row354).
    for (const { def: skill, learned } of usableSkills) {
      const isHeal = skill.category === 'heal' || skill.healPower > 0 || skill.damageType === 4;
      if (isHeal) {
        for (const movePos of candidateMoves) {
          const virtualCaster: BattleUnit = { ...unit, col: movePos.col, row: movePos.row };
          const targets = getCastableTargets(virtualCaster, skill, state.grid, learned.level);
          for (const targetPos of targets) {
            const { affected } = coverAt(movePos, targetPos, skill, learned.level);
            let score = 0;
            for (const c of affected) {
              const ally = allyAt.get(at(c));
              const aMaxHp = ally ? allyMaxHp(ally) : 0;
              if (ally && ally.role.hp < aMaxHp * 0.65) {
                if (hasSupportHook) {
                  const cacheKey = `${skill.id}:${ally.unitId}`;
                  let estHp = supportEstCache.get(cacheKey);
                  if (estHp === undefined) {
                    const baseHp = Math.max(0, aMaxHp - ally.role.hp);
                    const estOut = runWithBattle(hooks!, state, () =>
                      hooks!.invokeHookSync(
                        'battle.calcSkillSupport',
                        {
                          state,
                          caster: virtualCaster,
                          target: ally,
                          skill,
                          skillLevel: learned.level,
                          rawSkillLevel: learned.level,
                          isExtraCast: false,
                          isEstimate: true,
                          base: { hp: baseHp, mp: 0, hurt: 0, poison: 0 },
                        },
                        () => ({ hp: baseHp })
                      )
                    ) as SkillSupportHookResult | null;
                    estHp = Math.max(0, finiteInt(estOut?.hp) ?? 0);
                    supportEstCache.set(cacheKey, estHp);
                  }
                  if (estHp <= 0) continue;
                  score += Math.min(estHp, aMaxHp - ally.role.hp) * 1.4;
                } else {
                  score += (aMaxHp - ally.role.hp) * 1.4;
                }
              }
            }
            if (score > 0 && score > bestScore) {
              bestScore = score;
              bestDecision = decide(movePos, skill.id, targetPos);
            }
          }
        }
        continue;
      }

      const strategy = resolveSkillAIStrategy(skill);
      const strategyMul = strategy === 'short' ? 1 : 0;
      const params = getSkillParamsForLevel(skill, learned.level);

      // Self-only point skill: advance when >50% HP, retreat otherwise (V1 AIManager.lua:495-508).
      if (skill.coverType === 'POINT' && params.castRange === 0 && params.coverSize === 0) {
        const wantNear = unit.role.hp / unitMaxHp > 0.5;
        let chosen = candidateMoves[0];
        let bestD = wantNear ? Infinity : -1;
        for (const m of candidateMoves) {
          const d = Math.min(...foes.map((f) => manhattan(m, f)));
          if (wantNear ? d < bestD : d > bestD) {
            bestD = d;
            chosen = m;
          }
        }
        const virtualCaster: BattleUnit = { ...unit, col: chosen.col, row: chosen.row };
        const { hit } = coverAt(chosen, chosen, skill, learned.level);
        if (hit.length > 0) {
          attackCandidates.push({
            movePos: chosen,
            caster: virtualCaster,
            skill,
            level: learned.level,
            targetPos: chosen,
            hit,
          });
        }
        continue;
      }

      let bestLock: {
        movePos: GridCoord;
        targetPos: GridCoord;
        hit: BattleUnit[];
      } | null = null;

      if (skill.coverType === 'POINT') {
        let minDist = Infinity;
        let maxDist = -Infinity;
        for (const movePos of candidateMoves) {
          let aimDist = params.castRange + 1;
          let aimFoe: BattleUnit | null = null;
          let totalDist = 0;
          for (const f of foes) {
            const d = manhattan(movePos, f);
            totalDist += d;
            if (d < aimDist && !isCellBlocked(state.grid, f)) {
              aimDist = d;
              aimFoe = f;
            }
          }
          if (!aimFoe) continue;
          if (strategy === 'normal') {
            if (totalDist > maxDist) {
              maxDist = totalDist;
              bestLock = { movePos, targetPos: { col: aimFoe.col, row: aimFoe.row }, hit: [aimFoe] };
            }
          } else {
            const awayDist = totalDist - aimDist;
            if (aimDist < minDist || (aimDist === minDist && awayDist > maxDist)) {
              minDist = aimDist;
              maxDist = awayDist;
              bestLock = { movePos, targetPos: { col: aimFoe.col, row: aimFoe.row }, hit: [aimFoe] };
            }
          }
        }
      } else {
        let maxHitCount = 0;
        let minDist = Infinity;
        for (const movePos of candidateMoves) {
          const virtualCaster: BattleUnit = { ...unit, col: movePos.col, row: movePos.row };
          const targets = getCastableTargets(virtualCaster, skill, state.grid, learned.level);
          for (const targetPos of targets) {
            const { hit } = coverAt(movePos, targetPos, skill, learned.level);
            if (!hit.length) continue;
            const hitCount = hit.length;
            let aimDist = 0;
            if (skill.coverType === 'LINE' || skill.coverType === 'CROSS') {
              for (const f of hit) aimDist += manhattan(movePos, f) * 2;
            } else {
              for (const f of hit) aimDist += manhattan(targetPos, f) * 2;
            }
            const csDist = manhattan(targetPos, movePos);
            if (hitCount > maxHitCount || (hitCount === maxHitCount && aimDist + csDist < minDist)) {
              maxHitCount = hitCount;
              minDist = (aimDist + csDist) * strategyMul;
              bestLock = { movePos, targetPos, hit };
            }
          }
        }
      }

      if (bestLock) {
        attackCandidates.push({
          movePos: bestLock.movePos,
          caster: { ...unit, col: bestLock.movePos.col, row: bestLock.movePos.row },
          skill,
          level: learned.level,
          targetPos: bestLock.targetPos,
          hit: bestLock.hit,
        });
      }
    }

    // Stage 2 (V1 `GetSkillCastResultScore` + `AIResult.GetTotalScore`):
    // Only compare the single locked `(movePos, targetPos)` chosen for each usable skill.
    for (const a of attackCandidates) {
      let score = 0;
      const doubleScale = unit.role.zuoyouhubo ? 2 : 1;
      for (const foe of a.hit) {
        const est = estimateSkillDamage(
          a.caster,
          foe,
          a.skill,
          a.level,
          mod,
          { units: state.units, targetCenterPos: a.targetPos },
          hooks
        );
        const killScale = foe.role.hp <= est ? 1.25 : 1;
        score += est * doubleScale * killScale;
        if (
          est === 0 &&
          (a.skill.poisonPower > 0 || a.skill.damageType === 2) &&
          foe.role.hp > 1 &&
          foe.role.poison < poisonCap
        ) {
          score += Math.max(1, a.skill.poisonPower);
        }
      }
      if (score > 0 && score > bestScore) {
        bestScore = score;
        bestDecision = decide(a.movePos, a.skill.id, a.targetPos);
      }
    }

    if (bestScore > 0) {
      return bestDecision;
    }

    let foePathDist = computeFoePathDistanceMap(state, unitId, foes, false);
    if (!candidateMoves.some((m) => foePathDist.has(gridKey(m.col, m.row)))) {
      foePathDist = computeFoePathDistanceMap(state, unitId, foes, true);
    }
    const getPathDist = (p: GridCoord) => foePathDist.get(gridKey(p.col, p.row)) ?? Infinity;
    const getManhattanDist = (p: GridCoord) =>
      Math.min(...foes.map((f) => manhattan(p, { col: f.col, row: f.row })));
    const isCloserMove = (a: GridCoord, b: GridCoord) => {
      const pa = getPathDist(a);
      const pb = getPathDist(b);
      if (pa !== pb) return pa < pb;
      return getManhattanDist(a) < getManhattanDist(b);
    };

    if (
      unit.role.usePoison >= 20 &&
      unit.role.tili >= 10 &&
      !isActionBlocked(state, unit, ['use_poison'], hooks)
    ) {
      const poisonCap = getModRules().attrCaps.poison;
      const hasSupportHook = Boolean(hooks?.hasHook('battle.calcSupportEffect'));
      const eligibleFoes = foes.filter(
        (f) =>
          f.role.hp > 1 &&
          f.role.poison < poisonCap &&
          (hasSupportHook || Math.floor((unit.role.usePoison - f.role.antiPoison) / 4) > 0)
      );
      if (eligibleFoes.length > 0) {
        const poisonRange = getActionRange(unit.role.usePoison, 'use_poison', unit, hooks);
        let bestMovePos: GridCoord | null = null;
        let bestTargetFoe: BattleUnit | null = null;
        for (const movePos of candidateMoves) {
          const inRangeFoes = eligibleFoes.filter(
            (f) => manhattan(movePos, { col: f.col, row: f.row }) <= poisonRange
          );
          if (inRangeFoes.length === 0) continue;
          const targetFoe = inRangeFoes.reduce((best, cand) => {
            if (cand.role.poison !== best.role.poison) {
              return cand.role.poison < best.role.poison ? cand : best;
            }
            const dCand = manhattan(movePos, { col: cand.col, row: cand.row });
            const dBest = manhattan(movePos, { col: best.col, row: best.row });
            return dCand < dBest ? cand : best;
          });
          if (!bestMovePos || isCloserMove(movePos, bestMovePos)) {
            bestMovePos = movePos;
            bestTargetFoe = targetFoe;
          }
        }
        if (bestMovePos && bestTargetFoe) {
          return {
            moveTo:
              bestMovePos.col === unit.col && bestMovePos.row === unit.row ? undefined : bestMovePos,
            targetPos: { col: bestTargetFoe.col, row: bestTargetFoe.row },
            actionKind: 'use_poison',
            rest: false,
          };
        }
      }
    }

    let bestPos: GridCoord = candidateMoves[0];
    for (let i = 1; i < candidateMoves.length; i++) {
      if (isCloserMove(candidateMoves[i], bestPos)) {
        bestPos = candidateMoves[i];
      }
    }
    const bestMove =
      bestPos.col !== unit.col || bestPos.row !== unit.row ? bestPos : undefined;
    return { moveTo: bestMove, actionKind: 'rest', rest: true };
  };

  if (hooks?.hasHook('battle.decideAI')) {
    const out = hooks.invokeHookSync(
      'battle.decideAI',
      { state, unit },
      () => computeDefault()
    ) as AIDecision | null;
    if (out && typeof out === 'object') {
      const kind = out.actionKind && AI_ACTION_KINDS.has(out.actionKind) ? out.actionKind : out.rest ? 'rest' : 'skill';
      return {
        moveTo: out.moveTo,
        skillId: out.skillId,
        targetPos: out.targetPos,
        actionKind: kind,
        itemId: out.itemId != null ? String(out.itemId) : undefined,
        customId: out.customId != null ? String(out.customId) : undefined,
        rest: Boolean(out.rest),
      };
    }
  }
  return computeDefault();
}
export const computeBestAIAction = overridable('battle.computeBestAIAction', computeBestAIActionImpl);


function applyBattleVictoryRewardsImpl(
  battleDef: BattleDef,
  party: RoleInstance[],
  inventory: InventoryEntry[],
  mod: ModPackage,
  unitExpBonus?: Record<string, number>,
  hooks?: CoreHookInvoker | null,
  battle?: BattleState | null
): {
  party: RoleInstance[];
  inventory: InventoryEntry[];
  silverGain: number;
  logs: string[];
} {
  const defaultRewards = () => {
    const logs: string[] = [];
    let nextInventory = [...inventory];
    // Only members who fought get EXP (jyx2 CalExpGot); a fallen one keeps just what it earned
    // itself. Without a battle state (scripted / test calls) the whole party counts, as before.
    const partyIds = new Set(party.map((m) => m.characterId));
    const playerUnits = battle ? battle.units.filter((u) => u.team === 'player' && partyIds.has(u.role.characterId)) : null;
    const fought = playerUnits ? new Set(playerUnits.map((u) => u.role.characterId)) : null;
    const alive = playerUnits ? new Set(playerUnits.filter((u) => u.alive).map((u) => u.role.characterId)) : null;
    const aliveCount = Math.max(1, alive ? alive.size : party.length);
    const baseShare = getModRules().battleExpSplit
      ? Math.floor(battleDef.rewardExp / aliveCount)
      : battleDef.rewardExp;
    const nextParty = party.map((member) => {
      if (fought && !fought.has(member.characterId)) return member;
      const share = !alive || alive.has(member.characterId) ? baseShare : 0;
      const totalExp = share + (unitExpBonus?.[member.characterId] ?? 0);
      if (totalExp <= 0) return member;
      const res = applyExpAndLevelUp(member, totalExp, mod, nextInventory, hooks);
      logs.push(t('{name} 获得经验 +{totalExp}', { name: tMod(member.name), totalExp }));
      logs.push(...res.logs);
      const crafted = applyCraftedItemsToInventory(nextInventory, res.craftedItems, member.name, mod);
      nextInventory = crafted.inventory;
      logs.push(...crafted.logs);
      return res.role;
    });

    for (const drop of battleDef.rewardItems) {
      nextInventory = addInventoryItem(nextInventory, drop.itemId, drop.count);
      const item = mod.items.find((i) => i.id === drop.itemId);
      logs.push(t('获得战利品：【{itemId}】 × {count}', { itemId: item?.name ? tMod(item.name) : drop.itemId, count: drop.count }));
    }
    if (battleDef.rewardSilver > 0) {
      logs.push(t('获得银两：{rewardSilver} 两', { rewardSilver: battleDef.rewardSilver }));
    }

    return {
      party: nextParty,
      inventory: nextInventory,
      silverGain: battleDef.rewardSilver,
      logs,
    };
  };

  if (hooks?.hasHook('battle.onVictoryRewards')) {
    const out = hooks.invokeHookSync(
      'battle.onVictoryRewards',
      {
        battleDef,
        party,
        inventory,
        unitExpBonus: unitExpBonus ?? {},
        battle: battle ?? null,
      },
      () => defaultRewards()
    ) as {
      party?: unknown;
      inventory?: unknown;
      silverGain?: number;
      logs?: unknown;
    } | null;
    if (out && typeof out === 'object') {
      const nextParty = toLuaArray<RoleInstance>(out.party);
      const nextInv = toLuaArray<InventoryEntry>(out.inventory);
      const nextLogs = toLuaArray<string>(out.logs).map(String);
      return {
        party: nextParty.length > 0 ? nextParty : party,
        inventory: out.inventory !== undefined ? nextInv : inventory,
        silverGain:
          typeof out.silverGain === 'number' && Number.isFinite(out.silverGain)
            ? Math.trunc(out.silverGain)
            : battleDef.rewardSilver,
        logs: nextLogs,
      };
    }
  }
  return defaultRewards();
}
export const applyBattleVictoryRewards = overridable('battle.applyBattleVictoryRewards', applyBattleVictoryRewardsImpl);

