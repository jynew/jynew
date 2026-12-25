import { describe, expect, it, vi } from 'vitest';
import {
  createBattleState,
  executeMove,
  executeSkill,
  getActiveUnit,
  getAffectedCells,
  getReachableCells,
  type GridCoord,
} from '../battle/battleEngine';
import {
  cellKey,
  enemyReach,
  previewAt,
  sameCell,
  isSingleTargetSkill,
  snapTargetCell,
  stepCursor,
  targetOptions,
  type Selection,
} from '../battle/tacticalPreview';
import { createRoleInstance } from '../rpg/roleLogic';
import { TEST_MOD } from './fixtures/testModFixture';

const pos = (col: number, row: number) => ({ col, row });
function encounter() {
  const mod = structuredClone(TEST_MOD);
  const hero = createRoleInstance(mod.characters.find((c) => c.id === mod.protagonistId)!);
  const state = createBattleState(mod.battles.find((b) => b.id === 'battle_village_spar')!, [hero], mod);
  state.grid = { ...state.grid, cols: 11, rows: 9, cells: {} };
  const unit = getActiveUnit(state)!;
  const foe = state.units.find((u) => u.team === 'enemy')!;
  Object.assign(unit, pos(2, 4));
  Object.assign(unit.role, {
    mp: 130,
    tili: 98,
    qinggong: 80,
    heal: 75,
    usePoison: 80,
    dePoison: 70,
    skills: mod.skills.map((s) => ({ skillId: s.id, level: 1, exp: 0 })),
  });
  Object.assign(foe, pos(5, 3));
  const foe2 = { ...structuredClone(foe), unitId: 'second', ...pos(5, 5) };
  const ally = { ...structuredClone(unit), unitId: 'friend', ...pos(6, 4) };
  state.units = [unit, foe, foe2, ally];
  state.turnOrder = state.units.map((u) => u.unitId);
  function query(ui: Selection, point?: GridCoord) {
    const opts = targetOptions(state, unit, ui, mod);
    return { opts, preview: previewAt(state, unit, ui, opts, point ?? opts.preferred, mod) };
  }
  return { mod, state, unit, foe, foe2, ally, query };
}

describe('tactical UI reads the battle engine without spending a turn', () => {
  it('displays the same walkable area and route used to execute a move', () => {
    const { mod, state, unit, ally, query } = encounter();
    state.grid.cells['3,4'] = 'blocked';
    const target = pos(4, 4);
    const { opts, preview } = query({ mode: 'move' }, target);
    expect(opts.centers.slice(1)).toEqual(getReachableCells(state, unit.unitId, mod));
    expect(opts.keys.has(cellKey(ally))).toBe(false);
    expect(query({ mode: 'move' }).preview.canCommit).toBe(false);
    expect(query({ mode: 'move' }, pos(3, 4)).preview.valid).toBeNull();
    expect(preview.canCommit).toBe(true);
    expect(preview.path.length).toBe(5);
    expect(preview.path[0]).toEqual(pos(2, 4));
    expect(preview.path.at(-1)).toEqual(target);
    expect(preview.path.map(cellKey)).not.toContain('3,4');
    const result = executeMove(state, unit.unitId, target, mod);
    expect(result.ok).toBe(true);
    expect(getActiveUnit(result.state)?.hasMoved).toBe(true);
    expect(unit.hasMoved).toBe(false);
  });

  it('aims at empty ground, forecasts two opponents, preserves ally HP, and uses no random draws', () => {
    const { state, unit, mod, foe, foe2, ally, query } = encounter();
    const initial = structuredClone(state);
    const target = pos(5, 4);
    const ui = { mode: 'skill', selectedSkillId: 'qingyun_rhombus' } as const;
    const random = vi.spyOn(Math, 'random');
    try {
      const { preview } = query(ui, target);
      expect(preview.affected).toHaveLength(13);
      expect(preview.hits.map((h) => h.unit.unitId)).toEqual([foe.unitId, foe2.unitId]);
      expect(preview.hits.every((h) => h.hpLoss! > 0)).toBe(true);
      expect(query(ui).preview.hits).toHaveLength(2);
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
    expect(state).toEqual(initial);
    const result = executeSkill(state, unit.unitId, ui.selectedSkillId, target, mod, () => 0.5);
    expect(result.ok).toBe(true);
    for (const enemy of [foe, foe2]) {
      expect(result.state.units.find((u) => u.unitId === enemy.unitId)!.role.hp).toBeLessThan(
        enemy.role.hp
      );
    }
    expect(result.state.units.find((u) => u.unitId === ally.unitId)!.role.hp).toBe(ally.role.hp);
  });

  it('uses the effective level for coverage and energy drain while retaining the learned cast range', () => {
    const { state, mod, unit, foe, query } = encounter();
    const skill = mod.skills.find((s) => s.id === 'qingyun_rhombus')!;
    const learned = unit.role.skills.find((s) => s.skillId === skill.id)!;
    learned.level = 5;
    unit.role.mp = skill.mpCost + 1;
    skill.damageType = 1;
    skill.levels = [1, 2, 3, 4, 5].map((n) => ({
      castRange: n + 1,
      coverSize: n + 1,
      power: 12,
      addMp: 0,
      killMp: n * 5,
    }));
    foe.role.mp = 58;
    const target = pos(5, 4);
    const { opts, preview } = query({ mode: 'skill', selectedSkillId: skill.id }, target);
    expect(opts.effectLevel).toBe(1);
    expect(preview.canCommit).toBe(true);
    expect(preview.affected).toEqual(getAffectedCells(unit, target, skill, state.grid, 1));
    expect(preview.hits[0].mpLoss).toBe(5);
    expect(preview.hits[0].hpLoss).toBeUndefined();
    const actual = executeSkill(state, unit.unitId, skill.id, target, mod, () => 0.5);
    expect(actual.ok).toBe(true);
    expect(actual.state.units[1].role.mp).toBe(53);
  });

  it('distinguishes directional casts, friendly support, invalid clicks and single-target actions', () => {
    const { unit, foe, ally, query } = encounter();
    Object.assign(foe, pos(5, 4));
    Object.assign(ally, pos(3, 4));
    const line = query({ mode: 'skill', selectedSkillId: 'qingyun_sword' });
    expect(line.opts.preferred).toEqual(pos(3, 4));
    expect(line.preview.hits.map((h) => h.unit)).toEqual([foe]);
    expect(query({ mode: 'skill', selectedSkillId: 'qingyun_sword' }, pos(4, 4)).preview.canCommit).toBe(
      false
    );
    const heal = query({ mode: 'skill', selectedSkillId: 'spring_heal' }, pos(3, 4));
    expect(heal.opts.support).toBe(true);
    expect(heal.preview.hits.every((h) => h.unit.team === unit.team && h.hpLoss === undefined)).toBe(
      true
    );
    expect(query({ mode: 'heal' }, ally).preview.canCommit).toBe(true);
    expect(query({ mode: 'depoison' }, foe).preview.canCommit).toBe(false);
    expect(query({ mode: 'use_poison' }, unit).preview.canCommit).toBe(false);
    expect(query({ mode: 'use_poison' }, foe).preview.canCommit).toBe(true);
    expect(query({ mode: 'skill', selectedSkillId: 'missing' }).preview.canCommit).toBe(false);
  });

  it('unions enemy reach after possible movement, excluding blocked tiles, allies and unavailable attacks', () => {
    const { state, mod, foe, foe2 } = encounter();
    foe2.alive = false;
    foe.role.skills = [{ skillId: 'basic_fist', level: 1, exp: 0 }];
    Object.assign(foe.role, { tili: 100, qinggong: 32, hurt: 0 });
    state.grid.cells['5,2'] = 'blocked';
    const cells = enemyReach(state, mod).map(cellKey);
    expect(cells).toContain('8,3');
    expect(cells).not.toContain('10,3');
    expect(cells).not.toContain('5,2');
    expect(new Set(cells).size).toBe(cells.length);
    foe.role.skills = [{ skillId: 'spring_heal', level: 1, exp: 0 }];
    expect(enemyReach(state, mod)).toEqual([]);
    foe.role.skills = [{ skillId: 'qingyun_sword', level: 1, exp: 0 }];
    foe.role.mp = 0;
    expect(enemyReach(state, mod)).toEqual([]);
  });

  it('interprets the same direction relative to mirrored and rotated board projections', () => {
    const origin = pos(4, 4);
    const cells = [origin, pos(5, 4), pos(3, 4), pos(4, 3), pos(4, 5)];
    expect(stepCursor(cells, origin, 'right', (p) => ({ x: -p.col * 40, y: p.row * 23 }))).toEqual(
      pos(3, 4)
    );
    expect(stepCursor(cells, origin, 'right', (p) => ({ x: p.row * 40, y: -p.col * 23 }))).toEqual(
      pos(4, 5)
    );
    expect(
      sameCell(
        stepCursor(cells, origin, 'up', () => null),
        origin
      )
    ).toBe(true);
  });

  it('#1542: steps cleanly 1 tile per arrow press on 45-degree isometric battle projections without diagonal parity skipping', () => {
    const origin = pos(6, 21);
    const diamond: Array<{ col: number; row: number }> = [];
    for (let dc = -3; dc <= 3; dc++) {
      for (let dr = -3; dr <= 3; dr++) {
        if (Math.abs(dc) + Math.abs(dr) <= 3) diamond.push(pos(origin.col + dc, origin.row + dr));
      }
    }
    // Exact 45-degree isometric projection from JYX2 Battle 0 (+col down-left, +row down-right)
    const iso = (p: { col: number; row: number }) => ({
      x: 640 - (p.col - 6) * 40 + (p.row - 21) * 35,
      y: 392 + (p.col - 6) * 24 + (p.row - 21) * 27,
    });
    const up = stepCursor(diamond, origin, 'up', iso);
    const down = stepCursor(diamond, origin, 'down', iso);
    const right = stepCursor(diamond, origin, 'right', iso);
    const left = stepCursor(diamond, origin, 'left', iso);
    // Every direction steps exactly 1 Manhattan tile, never skipping 2-tile diagonals
    for (const c of [up, down, right, left]) {
      expect(Math.abs(c.col - origin.col) + Math.abs(c.row - origin.row)).toBe(1);
    }
    // All 4 directions are distinct and exact inverses of each other
    expect(new Set([up, down, right, left].map(cellKey)).size).toBe(4);
    expect(stepCursor(diamond, up, 'down', iso)).toEqual(origin);
    expect(stepCursor(diamond, down, 'up', iso)).toEqual(origin);
    expect(stepCursor(diamond, right, 'left', iso)).toEqual(origin);
    expect(stepCursor(diamond, left, 'right', iso)).toEqual(origin);
  });
});

describe('snapTargetCell (cursor sticks to the natural target)', () => {
  const mk = (team: 'player' | 'enemy', col: number, row: number) =>
    ({ unitId: `${team}${col}${row}`, team, alive: true, col, row }) as never;
  const me = mk('player', 0, 0) as { team: 'player'; col: number; row: number };
  const ally = mk('player', 5, 5);
  const foe = mk('enemy', 3, 3);
  const state = { units: [me, ally, foe] } as never;
  const centers = [pos(2, 2), pos(3, 3), pos(4, 4), pos(5, 5), pos(2, 3)];
  const opts = (support: boolean) => ({ centers, keys: new Set(centers.map(cellKey)), support });
  it('snaps an attack onto the enemy next to the pointed cell', () => {
    expect(snapTargetCell(state, me as never, 'skill', opts(false), pos(2, 2))).toEqual(pos(3, 3));
    expect(snapTargetCell(state, me as never, 'skill', opts(false), pos(4, 3))).toEqual(pos(3, 3));
  });
  it('snaps heal / support skills onto allies, hidden-weapon items & poison onto enemies only (Row 240)', () => {
    expect(snapTargetCell(state, me as never, 'heal', opts(true), pos(4, 4))).toEqual(pos(5, 5));
    expect(snapTargetCell(state, me as never, 'depoison', opts(true), pos(4, 4))).toEqual(pos(5, 5));
    expect(snapTargetCell(state, me as never, 'skill', opts(true), pos(4, 4))).toEqual(pos(5, 5));
    expect(snapTargetCell(state, me as never, 'use_poison', opts(false), pos(4, 4))).toEqual(pos(3, 3));
    expect(snapTargetCell(state, me as never, 'item', opts(false), pos(2, 3))).toEqual(pos(3, 3));
    // Wrong-team unit cell must NEVER be snapped onto
    expect(snapTargetCell(state, me as never, 'item', opts(false), pos(5, 5))).toBeNull();
    expect(snapTargetCell(state, me as never, 'use_poison', opts(false), pos(5, 5))).toBeNull();
    expect(snapTargetCell(state, me as never, 'heal', opts(true), pos(3, 3))).toBeNull();
    expect(snapTargetCell(state, me as never, 'depoison', opts(true), pos(3, 3))).toBeNull();
  });
  it('keeps a castable cell with no target nearby, and never snaps movement', () => {
    expect(snapTargetCell(state, me as never, 'skill', opts(false), pos(9, 9))).toBeNull();
    expect(snapTargetCell(state, me as never, 'heal', opts(false), pos(2, 2))).toEqual(pos(2, 2));
    expect(snapTargetCell(state, me as never, 'move', opts(false), pos(2, 2))).toEqual(pos(2, 2));
  });

  it('snaps single-target skills only and leaves AOE / LINE / CROSS free-aimed (Row 204)', () => {
    const mkSkill = (
      coverType: 'POINT' | 'RECT' | 'RHOMBUS' | 'LINE' | 'CROSS',
      coverSize: number,
      levels?: Array<{ power: number; castRange: number; coverSize: number; addMp: number; killMp: number }>
    ) => ({ id: 'sk', coverType, coverSize, level: 1, levels }) as never;
    expect(isSingleTargetSkill(mkSkill('POINT', 1), 1)).toBe(true);
    expect(isSingleTargetSkill(mkSkill('RECT', 1), 1)).toBe(true);
    expect(
      isSingleTargetSkill(
        mkSkill('RHOMBUS', 1, [{ power: 100, castRange: 3, coverSize: 1, addMp: 0, killMp: 0 }]),
        1
      )
    ).toBe(true);
    expect(isSingleTargetSkill(mkSkill('RHOMBUS', 1), 1)).toBe(false);
    expect(isSingleTargetSkill(mkSkill('RECT', 3), 10)).toBe(false);
    expect(isSingleTargetSkill(mkSkill('RHOMBUS', 3), 10)).toBe(false);
    expect(isSingleTargetSkill(mkSkill('LINE', 5), 1)).toBe(false);
    expect(isSingleTargetSkill(mkSkill('CROSS', 3), 1)).toBe(false);

    // Single-target skill still snaps from (2,2) to enemy at (3,3)
    expect(
      snapTargetCell(state, me as never, 'skill', { ...opts(false), skill: mkSkill('POINT', 1), effectLevel: 1 }, pos(2, 2))
    ).toEqual(pos(3, 3));
    // AOE skill stays on empty castable floor tile (2,2)
    expect(
      snapTargetCell(state, me as never, 'skill', { ...opts(false), skill: mkSkill('RECT', 3), effectLevel: 10 }, pos(2, 2))
    ).toEqual(pos(2, 2));
    // LINE skill stays on empty castable tile (2,2)
    expect(
      snapTargetCell(state, me as never, 'skill', { ...opts(false), skill: mkSkill('LINE', 5), effectLevel: 1 }, pos(2, 2))
    ).toEqual(pos(2, 2));
  });
});
