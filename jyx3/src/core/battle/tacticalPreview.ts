import {
  calMaxLevelByMp,
  estimateItemDamage,
  estimateSkillDamage,
  findPath,
  getActionTargetableCells,
  getAffectedCells,
  getCastableTargets,
  getReachableCells,
  getSkillMinTiliToUse,
  getSkillNeedMp,
  getSkillParamsForLevel,
  getUsableBattleSkills,
  gridKey,
  isCellBlocked,
  type BattleState,
  type BattleUnit,
  type GridCoord,
} from './battleEngine';
import type { ModPackage, SkillDef } from '../schema/modSchema';
import { evaluateOutOfBattleSupport } from '../presets/classicWuxia/roleLogic';
import { directions, type Direction, type Point } from '../navigation/controller';

type Hooks = Parameters<typeof getReachableCells>[3];
export interface Selection {
  mode: 'move' | 'item' | 'skill' | 'heal' | 'depoison' | 'use_poison' | 'menu' | 'animating';
  selectedSkillId?: string;
  selectedItemId?: string;
}
export const cellKey = (c: GridCoord) => gridKey(c.col, c.row);
export const sameCell = (a?: GridCoord | null, b?: GridCoord | null) =>
  a === b || (!!a && !!b && a.col === b.col && a.row === b.row);
const cell = (u: GridCoord): GridCoord => ({ col: u.col, row: u.row });

function isSupport(skill: SkillDef) {
  return (
    skill.damageType === 4 ||
    (skill.damageType !== 1 &&
      skill.damageType !== 0 &&
      (skill.category === 'heal' || skill.healPower > 0 || skill.detoxPower > 0))
  );
}
function effective(caster: BattleUnit, skill: SkillDef, level: number) {
  return skill.damageType === undefined ? level : calMaxLevelByMp(caster.role.mp, level, skill.mpCost);
}

/** Previews call rule queries only. Never simulate a turn or invoke before/after action hooks. */
export function targetOptions(
  state: BattleState,
  unit: BattleUnit,
  ui: Selection,
  mod: ModPackage,
  hooks?: Hooks
) {
  const origin = cell(unit);
  const skill = ui.mode === 'skill' ? mod.skills.find((s) => s.id === ui.selectedSkillId) : undefined;
  const level = unit.role.skills.find((s) => s.skillId === skill?.id)?.level ?? 1;
  const effectLevel = skill ? effective(unit, skill, level) : level;
  const itemDef = ui.mode === 'item' && ui.selectedItemId ? mod.items.find((i) => i.id === ui.selectedItemId) : undefined;
  const support = skill
    ? isSupport(skill)
    : ui.mode === 'heal' || ui.mode === 'depoison'
      ? true
      : ui.mode === 'item'
        ? Boolean(itemDef && itemDef.type !== 'hidden_weapon')
        : false;
  let centers: GridCoord[] = [];
  if (ui.mode === 'move' && !unit.hasMoved)
    centers = [origin, ...getReachableCells(state, unit.unitId, mod, hooks)];
  else if (skill) centers = getCastableTargets(unit, skill, state.grid, level);
  else if (
    ui.mode === 'heal' ||
    ui.mode === 'depoison' ||
    ui.mode === 'use_poison' ||
    ui.mode === 'item'
  ) {
    centers = getActionTargetableCells(state, unit.unitId, ui.mode, ui.selectedItemId, mod, hooks);
  }
  const keys = new Set(centers.map(cellKey));
  const rawTargets = state.units.filter((u) => u.alive && (u.team === unit.team) === support);
  const supportEvals =
    ui.mode === 'heal' || ui.mode === 'depoison'
      ? new Map(
          rawTargets.map((u) => [
            u.unitId,
            evaluateOutOfBattleSupport(ui.mode as 'heal' | 'depoison', unit.role, u.role, mod, hooks, true, {
              isEstimate: true,
              state,
              casterUnit: unit,
              targetUnit: u,
            }),
          ])
        )
      : null;
  const targets = supportEvals
    ? rawTargets.filter((u) => supportEvals.get(u.unitId)?.usable)
    : rawTargets;
  const preferredTargets = targets.filter((t) => keys.has(cellKey(t)));
  // Calling a MOD for every possible cursor position would produce needless side effects.
  const nearest = (coords: GridCoord[]) =>
    coords
      .slice()
      .sort(
        (a, b) =>
          Math.abs(a.col - unit.col) +
          Math.abs(a.row - unit.row) -
          Math.abs(b.col - unit.col) -
          Math.abs(b.row - unit.row)
      )[0];
  let preferred =
    ui.mode === 'move'
      ? origin
      : supportEvals
        ? preferredTargets
            .slice()
            .sort(
              (a, b) =>
                (supportEvals.get(b.unitId)?.urgency ?? 0) -
                  (supportEvals.get(a.unitId)?.urgency ?? 0) ||
                Math.abs(a.col - unit.col) +
                  Math.abs(a.row - unit.row) -
                  (Math.abs(b.col - unit.col) + Math.abs(b.row - unit.row))
            )
            .map(cell)[0]
        : nearest(preferredTargets.map(cell));
  if (skill && !hooks?.hasHook('battle.getSkillCoverCells')) {
    const targetSet = new Set(targets.map(cellKey));
    let best = -1;
    for (const center of centers) {
      const cells = getAffectedCells(origin, center, skill, state.grid, effectLevel);
      const count = cells.reduce((n, c) => n + Number(targetSet.has(cellKey(c))), 0);
      const score =
        count * 10000 +
        Number(targetSet.has(cellKey(center))) * 100 -
        Math.abs(unit.row - center.row) -
        Math.abs(unit.col - center.col);
      if (score > best) {
        best = score;
        preferred = center;
      }
    }
  }
  return {
    origin,
    centers,
    keys,
    skill,
    level,
    effectLevel,
    support,
    preferredTargets: preferredTargets.map(cell),
    preferred: preferred ?? nearest(centers) ?? null,
  };
}

/**
 * True when a skill hits only the single targeted tile (POINT, or RECT/RHOMBUS with effective coverSize 0).
 * AOE / LINE / CROSS skills stay free-aimed so players can place templates on empty ground next to enemies.
 */
export function isSingleTargetSkill(skill: SkillDef, effectLevel = 1): boolean {
  if (skill.coverType === 'POINT') return true;
  if (skill.coverType === 'RECT' || skill.coverType === 'RHOMBUS') {
    return getSkillParamsForLevel(skill, effectLevel).coverSize <= 0;
  }
  return false;
}

/**
 * Snap a pointed cell onto the action's natural target so the cursor "sticks" to units: an enemy
 * for attacks and poison, an ally for heal / depoison / support skills, any unit for items. A
 * castable cell already holding such a unit is kept; otherwise the closest castable cell with one
 * within one tile wins (pointing at a model's head usually lands on the tile behind it). Falls back
 * to the cell itself when castable, else `null`. Movement and multi-tile AOE skills are never snapped.
 */
export function snapTargetCell(
  state: BattleState,
  unit: BattleUnit,
  mode: Selection['mode'],
  options: { centers: GridCoord[]; keys: Set<string>; support: boolean; skill?: SkillDef; effectLevel?: number },
  coord: GridCoord | null
): GridCoord | null {
  if (!coord) return null;
  const castable = options.keys.has(cellKey(coord));
  if (mode === 'move' || mode === 'menu' || mode === 'animating') return castable ? coord : null;
  if (mode === 'skill' && options.skill && !isSingleTargetSkill(options.skill, options.effectLevel ?? 1)) {
    return castable ? coord : null;
  }
  const wantAlly =
    mode === 'heal' || mode === 'depoison'
      ? true
      : mode === 'use_poison'
        ? false
        : options.support;
  const unitAtCoord = state.units.find((u) => u.alive && u.col === coord.col && u.row === coord.row);
  const fits = (c: GridCoord) => {
    const target = state.units.find((u) => u.alive && u.col === c.col && u.row === c.row);
    return !!target && (target.team === unit.team) === wantAlly;
  };
  if (castable && fits(coord)) return coord;
  let best: GridCoord | null = null;
  let bestDist = Infinity;
  for (const c of options.centers) {
    const dc = c.col - coord.col;
    const dr = c.row - coord.row;
    if (Math.max(Math.abs(dc), Math.abs(dr)) > 1 || !fits(c)) continue;
    const dist = dc * dc + dr * dr;
    if (dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  if (best) return best;
  // Never snap onto a cell occupied by a wrong-team unit (e.g. ally under poison/hidden weapon, or enemy under heal/depoison).
  if (unitAtCoord && (unitAtCoord.team === unit.team) !== wantAlly) {
    return null;
  }
  return castable ? coord : null;
}

export interface Forecast {
  unit: BattleUnit;
  hpLoss?: number;
  mpLoss?: number;
}

export function previewAt(
  state: BattleState,
  unit: BattleUnit,
  ui: Selection,
  options: ReturnType<typeof targetOptions>,
  aim: GridCoord | null,
  mod: ModPackage,
  hooks?: Hooks
) {
  const { skill, level, effectLevel, support, origin, keys } = options;
  const valid = aim && keys.has(cellKey(aim)) ? aim : null;
  const path: GridCoord[] =
    valid && ui.mode === 'move' ? findPath(state, unit.unitId, origin, valid) : [];
  const affected: GridCoord[] =
    !valid || ui.mode === 'move'
      ? []
      : skill
        ? getAffectedCells(origin, valid, skill, state.grid, effectLevel, hooks)
        : [valid];
  const impacted = new Set(affected.map(cellKey));
  const hits: Forecast[] = [];
  const itemDef =
    ui.mode === 'item' && ui.selectedItemId
      ? mod.items.find((it) => it.id === ui.selectedItemId)
      : undefined;
  for (const target of state.units) {
    if (!target.alive || (target.team === unit.team) !== support || !impacted.has(cellKey(target)))
      continue;
    const hit: Forecast = { unit: target };
    if (skill && !support && valid) {
      const value = estimateSkillDamage(
        unit,
        target,
        skill,
        skill.damageType === 1 ? effectLevel : level,
        mod,
        { units: state.units, targetCenterPos: valid, state },
        hooks
      );
      if (Number.isFinite(value)) {
        if (skill.damageType === 1) hit.mpLoss = Math.min(target.role.mp, Math.max(0, value));
        else hit.hpLoss = Math.max(0, value);
      }
    } else if (ui.mode === 'item' && itemDef?.type === 'hidden_weapon' && !support && valid) {
      const est = estimateItemDamage(state, unit, target, itemDef, mod, hooks);
      hit.hpLoss = est.hpLoss;
      if (est.mpLoss !== undefined && est.mpLoss > 0) hit.mpLoss = est.mpLoss;
    }
    hits.push(hit);
  }
  const canCommit = !!valid && (ui.mode === 'move' ? path.length > 1 : !!skill || hits.length > 0);
  return { affected, path, hits, valid, canCommit };
}

/** Union of available weapon arts after a possible move. This is not an AI intention or a probability. */
export function enemyReach(state: BattleState, mod: ModPackage, hooks?: Hooks) {
  const union = new Map<string, GridCoord>();
  const add = (c: GridCoord) => {
    if (!isCellBlocked(state.grid, c)) union.set(cellKey(c), c);
  };
  for (const enemy of state.units) {
    if (!enemy.alive || enemy.team !== 'enemy') continue;
    const starts = [cell(enemy), ...getReachableCells(state, enemy.unitId, mod, hooks)];
    for (const learned of getUsableBattleSkills(enemy, mod, hooks)) {
      const skill = mod.skills.find((s) => s.id === learned.skillId);
      if (
        !skill ||
        isSupport(skill) ||
        enemy.role.mp < getSkillNeedMp(skill, learned.level) ||
        enemy.role.tili < getSkillMinTiliToUse(skill)
      )
        continue;
      const seen = new Set<string>();
      const level = effective(enemy, skill, learned.level);
      for (const from of starts) {
        const centers = getCastableTargets({ ...enemy, ...from }, skill, state.grid, learned.level);
        for (const to of centers) {
          if (skill.coverType !== 'LINE' && !hooks?.hasHook('battle.getSkillCoverCells')) {
            const key = cellKey(to);
            if (seen.has(key)) continue;
            seen.add(key);
          }
          getAffectedCells(from, to, skill, state.grid, level, hooks).forEach(add);
        }
      }
    }
  }
  return Array.from(union.values());
}

/** Resolve movement against the projected grid. Baked scenes may reverse or rotate board axes. */
export function stepCursor(
  candidates: GridCoord[],
  from: GridCoord,
  direction: Direction,
  project: (c: GridCoord) => Point | null
): GridCoord {
  const at = project(from);
  if (!at) return from;

  // Map the 4 screen directions 1-to-1 onto the 4 orthogonal grid axes using the local
  // projected board basis so isometric/45-degree battle cameras step cleanly 1 tile per press
  // instead of skipping 2-tile diagonals or locking on odd-parity cells.
  const axisVec = (dc: number, dr: number): Point | null => {
    const pos = project({ col: from.col + dc, row: from.row + dr });
    if (pos) {
      const dx = pos.x - at.x;
      const dy = pos.y - at.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) return { x: dx / len, y: dy / len };
    }
    const neg = project({ col: from.col - dc, row: from.row - dr });
    if (neg) {
      const dx = at.x - neg.x;
      const dy = at.y - neg.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) return { x: dx / len, y: dy / len };
    }
    return null;
  };
  const uCol = axisVec(1, 0);
  const uRow = axisVec(0, 1);
  if (uCol && uRow) {
    const colIsX = Math.abs(uCol.x) + Math.abs(uRow.y) >= Math.abs(uRow.x) + Math.abs(uCol.y);
    let stepCol = 0;
    let stepRow = 0;
    if (colIsX) {
      const rightColSign = uCol.x >= 0 ? 1 : -1;
      const downRowSign = uRow.y >= 0 ? 1 : -1;
      if (direction === 'right') stepCol = rightColSign;
      else if (direction === 'left') stepCol = -rightColSign;
      else if (direction === 'down') stepRow = downRowSign;
      else stepRow = -downRowSign;
    } else {
      const rightRowSign = uRow.x >= 0 ? 1 : -1;
      const downColSign = uCol.y >= 0 ? 1 : -1;
      if (direction === 'right') stepRow = rightRowSign;
      else if (direction === 'left') stepRow = -rightRowSign;
      else if (direction === 'down') stepCol = downColSign;
      else stepCol = -downColSign;
    }
    const direct = candidates.find(
      (c) => c.col === from.col + stepCol && c.row === from.row + stepRow
    );
    if (direct) return direct;
  }

  const { x, y } = directions[direction];
  let next = from,
    best = Infinity;
  for (const c of candidates) {
    if (sameCell(c, from)) continue;
    const pos = project(c);
    if (!pos) continue;
    const dx = pos.x - at.x,
      dy = pos.y - at.y;
    const forward = dx * x + dy * y;
    const side = Math.abs(dx * y - dy * x);
    if (forward <= 0.001 || side > forward * 2.8) continue;
    const distance = Math.abs(c.col - from.col) + Math.abs(c.row - from.row);
    const score = distance + (1.15 * side) / forward;
    if (score < best) {
      next = c;
      best = score;
    }
  }
  return next;
}
