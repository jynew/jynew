import { describe, expect, it } from 'vitest';
import { SAMPLE_MOD } from '../../data/sampleMod';
import {
  advanceTurn,
  computeBestAIAction,
  createBattleState,
  deferTurnWait,
  executeMove,
  executeSkill,
  getActiveUnit,
  getAffectedCells,
  getReachableCells,
  revertMove,
} from '../battle/battleEngine';
import { createRoleInstance } from '../rpg/roleLogic';

describe('battleEngine tactical grid & combat', () => {
  it('computes all 5 SkillCoverTypes accurately', () => {
    const grid = SAMPLE_MOD.scenes[1].battleGrid;
    const byCover = (coverType: string) =>
      SAMPLE_MOD.skills.find((s) => s.coverType === coverType)!;

    const pt = getAffectedCells({ col: 2, row: 4 }, { col: 3, row: 4 }, byCover('POINT'), grid);
    expect(pt).toEqual([{ col: 3, row: 4 }]);

    const line = getAffectedCells({ col: 2, row: 4 }, { col: 4, row: 4 }, byCover('LINE'), grid);
    expect(line).toEqual([
      { col: 3, row: 4 },
      { col: 4, row: 4 },
      { col: 5, row: 4 },
    ]);

    const cross = getAffectedCells({ col: 2, row: 4 }, { col: 5, row: 4 }, byCover('CROSS'), grid);
    expect(cross.length).toBe(5);

    const rect = getAffectedCells({ col: 2, row: 4 }, { col: 5, row: 4 }, byCover('RECT'), grid);
    expect(rect.length).toBe(9);

    const rhombus = getAffectedCells({ col: 2, row: 4 }, { col: 5, row: 4 }, byCover('RHOMBUS'), grid);
    expect(rhombus.length).toBe(13);
  });

  it('executes move, skill attack, AI decision, and turn advancement', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const party = [createRoleInstance(protDef)];
    const battleDef = SAMPLE_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    let state = createBattleState(battleDef, party, SAMPLE_MOD);

    const playerUnit = state.units.find((u) => u.team === 'player')!;
    const enemyUnit = state.units.find((u) => u.team === 'enemy')!;
    const reachable = getReachableCells(state, playerUnit.unitId, SAMPLE_MOD);
    expect(reachable.length).toBeGreaterThan(0);

    // Move player closer to enemy
    const moveTarget = reachable[0];
    const moveRes = executeMove(state, playerUnit.unitId, moveTarget, SAMPLE_MOD);
    expect(moveRes.ok).toBe(true);
    state = moveRes.state;

    // Place enemy within LINE range and strike
    state.units = state.units.map((u) =>
      u.unitId === enemyUnit.unitId ? { ...u, col: moveTarget.col + 2, row: moveTarget.row } : u
    );
    const skillRes = executeSkill(
      state,
      playerUnit.unitId,
      'qingyun_sword',
      { col: moveTarget.col + 2, row: moveTarget.row },
      SAMPLE_MOD,
      () => 0.5
    );
    expect(skillRes.ok).toBe(true);
    const damagedEnemy = skillRes.state.units.find((u) => u.unitId === enemyUnit.unitId)!;
    expect(damagedEnemy.role.hp).toBeLessThan(enemyUnit.role.hp);

    const nextState = advanceTurn(skillRes.state, SAMPLE_MOD);
    const aiUnit = nextState.units.find((u) => u.team === 'enemy')!;
    const aiDecision = computeBestAIAction(nextState, aiUnit.unitId, SAMPLE_MOD);
    expect(aiDecision.rest || Boolean(aiDecision.skillId)).toBe(true);
  });

  it('supports move revert and turn wait defer matching original jyx2', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const allyDef = SAMPLE_MOD.characters.find((c) => c.id !== protDef.id) ?? protDef;
    const party = [createRoleInstance(protDef), createRoleInstance(allyDef)];
    const battleDef = SAMPLE_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    const initial = createBattleState(battleDef, party, SAMPLE_MOD);

    const first = getActiveUnit(initial)!;
    const startCol = first.col;
    const startRow = first.row;
    const reachable = getReachableCells(initial, first.unitId, SAMPLE_MOD);
    expect(reachable.length).toBeGreaterThan(0);

    const moved = executeMove(initial, first.unitId, reachable[0], SAMPLE_MOD);
    expect(moved.ok).toBe(true);
    expect(moved.path?.length).toBeGreaterThan(1);

    const reverted = revertMove(moved.state, first.unitId);
    expect(reverted.ok).toBe(true);
    const afterRevert = getActiveUnit(reverted.state)!;
    expect(afterRevert.col).toBe(startCol);
    expect(afterRevert.row).toBe(startRow);
    expect(afterRevert.hasMoved).toBe(false);

    const waited = deferTurnWait(reverted.state, first.unitId, SAMPLE_MOD);
    expect(waited.deferred).toBe(true);
    expect(waited.state.turnOrder[waited.state.turnOrder.length - 1]).toBe(first.unitId);
    expect(getActiveUnit(waited.state)?.unitId).not.toBe(first.unitId);
  });
});
