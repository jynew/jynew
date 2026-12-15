import { describe, expect, it } from 'vitest';
import { SAMPLE_MOD } from '../../data/sampleMod';
import {
  advanceTurn,
  applyBattleVictoryRewards,
  buildGridFromBattleMeta,
  computeBestAIAction,
  computeFacingRotY,
  createBattleState,
  deferTurnWait,
  executeMove,
  executeSkill,
  getActionTargetableCells,
  getActiveUnit,
  getAffectedCells,
  getCastableTargets,
  getMovePoints,
  getReachableCells,
  gridToWorld,
  isCellBlocked,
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

  it('builds real 1:1 BattleboxDataset grid, world-space facing, and spawn ordering from meta', () => {
    // Unity->glTF X-mirrored grid fixture (1.0m & 1.5m spacing test)
    const cells = [
      { gx: 0, gz: 0, x: 10, y: 2.0, z: -5 },
      { gx: 1, gz: 0, x: 9, y: 2.0, z: -5 },
      { gx: 2, gz: 0, x: 8, y: 2.0, z: -5 },
      { gx: 3, gz: 0, x: 7, y: 2.0, z: -5 },
      { gx: 4, gz: 0, x: 6, y: 2.0, z: -5 },
      { gx: 5, gz: 0, x: 5, y: 2.0, z: -5 },
      { gx: 0, gz: 1, x: 10, y: 2.0, z: -4 },
      // Missing (1, 1) obstacle hole
      { gx: 2, gz: 1, x: 8, y: 2.0, z: -4 },
      { gx: 3, gz: 1, x: 7, y: 2.0, z: -4 },
      { gx: 4, gz: 1, x: 6, y: 2.0, z: -4 },
      { gx: 5, gz: 1, x: 5, y: 2.0, z: -4 },
      { gx: 0, gz: 5, x: 10, y: 2.0, z: 0 },
      { gx: 5, gz: 5, x: 5, y: 2.0, z: 0 },
    ];
    const spawns = [
      { name: '0_1', x: 9, y: 2.0, z: -5 },
      { name: '0_0', x: 10, y: 2.0, z: 0 },
      { name: '1_0', x: 5, y: 2.0, z: -4 },
      { name: '1_0', x: 5, y: 2.0, z: -4 }, // duplicate ignored
    ];
    const grid = buildGridFromBattleMeta({ battleCells: cells, battleSpawns: spawns })!;
    expect(grid).not.toBeNull();
    expect(grid.isRealBattlebox).toBe(true);
    expect(grid.cellSize).toBeCloseTo(1.0, 2);
    expect(grid.cols).toBe(6);
    expect(grid.rows).toBe(6);
    expect(isCellBlocked(grid, { col: 1, row: 1 })).toBe(true);
    expect(isCellBlocked(grid, { col: 2, row: 1 })).toBe(false);
    expect(gridToWorld(grid, { col: 0, row: 5 })).toEqual({ x: 10, y: 2.0, z: 0 });
    expect(grid.playerSpawnOrder).toEqual([
      { col: 0, row: 5 },
      { col: 1, row: 0 },
    ]);
    expect(grid.enemySpawnOrder).toEqual([{ col: 5, row: 1 }]);

    // World-space X is mirrored vs col, so facing from col=0 (x=10) toward col=5 (x=5) points toward -X (-Math.PI/2)
    const rot = computeFacingRotY(grid, { col: 0, row: 0 }, { col: 5, row: 0 });
    expect(rot).toBeCloseTo(-Math.PI / 2, 3);

    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const enemyDef = SAMPLE_MOD.characters[1] ?? protDef;
    const state = createBattleState(
      {
        id: 'test_real_box',
        name: '实景测试战',
        sceneId: SAMPLE_MOD.scenes[1].id,
        bgmId: '5',
        canRetreat: true,
        maxPartySize: 6,
        enemies: [{ characterId: enemyDef.id }],
        rewardExp: 50,
        rewardSilver: 0,
        rewardItems: [],
      },
      [createRoleInstance(protDef)],
      SAMPLE_MOD,
      { battleCells: cells, battleSpawns: spawns }
    );
    const pUnit = state.units.find((u) => u.team === 'player')!;
    const eUnit = state.units.find((u) => u.team === 'enemy')!;
    expect(pUnit.col).toBe(0);
    expect(pUnit.row).toBe(5);
    expect(eUnit.col).toBe(5);
    expect(eUnit.row).toBe(1);
    expect(pUnit.unitId).not.toBe(eUnit.unitId);

    // Exhausted tili stops movement per RoleInstance.GetMoveAbility()
    pUnit.role.tili = 4;
    expect(getMovePoints(pUnit, SAMPLE_MOD)).toBe(0);

    // Action targetable cells restrict heal to allies and poison to enemies in range
    eUnit.col = 2;
    eUnit.row = 5;
    expect(getActionTargetableCells(state, pUnit.unitId, 'use_poison')).toEqual([{ col: 2, row: 5 }]);
    expect(getActionTargetableCells(state, pUnit.unitId, 'heal')).toEqual([{ col: 0, row: 5 }]);
  });

  it('allows LINE skills to aim along all cardinal rays within range and skips blocked AOE cells', () => {
    const grid = SAMPLE_MOD.scenes[1].battleGrid;
    const lineSkill = SAMPLE_MOD.skills.find((s) => s.coverType === 'LINE')!;
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const unit = {
      unitId: 'u1',
      team: 'player' as const,
      role: createRoleInstance(protDef),
      col: 4,
      row: 5,
      hasMoved: false,
      hasActed: false,
      alive: true,
      facingRotY: 0,
    };
    const targets = getCastableTargets(unit, lineSkill, grid, 1);
    expect(targets.some((c) => c.col === 5 && c.row === 5)).toBe(true);
    expect(targets.some((c) => c.col === 6 && c.row === 5)).toBe(true);
    expect(targets.some((c) => c.col === 4 && c.row === 4)).toBe(true);
    expect(targets.every((c) => c.col === 4 || c.row === 5)).toBe(true);

    // On a real battlebox grid, blocked cells inside an AOE footprint are omitted
    const realGrid = buildGridFromBattleMeta({
      battleCells: [
        { gx: 0, gz: 0, x: 0, y: 0, z: 0 },
        { gx: 1, gz: 0, x: -1, y: 0, z: 0 },
        { gx: 0, gz: 1, x: 0, y: 0, z: 1 },
        { gx: 1, gz: 1, x: -1, y: 0, z: 1 },
        { gx: 2, gz: 1, x: -2, y: 0, z: 1 },
        // hole at (2, 0)
        { gx: 2, gz: 2, x: -2, y: 0, z: 2 },
        { gx: 3, gz: 3, x: -3, y: 0, z: 3 },
      ],
    })!;
    const rectSkill = SAMPLE_MOD.skills.find((s) => s.coverType === 'RECT')!;
    const rectCells = getAffectedCells({ col: 0, row: 1 }, { col: 1, row: 1 }, rectSkill, realGrid, 1);
    expect(rectCells.some((c) => c.col === 2 && c.row === 0)).toBe(false);
    expect(rectCells.some((c) => c.col === 1 && c.row === 1)).toBe(true);
  });

  it('triggers sequential zuoyouhubo extraCast, separates hurt/poison turn ticks, and faces nearest enemy after move', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    role.zuoyouhubo = true;
    role.mp = 200;
    role.tili = 100;
    const battleDef = SAMPLE_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    let state = createBattleState(battleDef, [role], SAMPLE_MOD);

    const pUnit = state.units.find((u) => u.team === 'player')!;
    const eUnit = state.units.find((u) => u.team === 'enemy')!;
    eUnit.role.hp = 800;
    eUnit.role.maxHp = 800;

    // Move player near enemy and check post-move facing aims at enemy
    const adjCell = { col: Math.max(0, eUnit.col - 1), row: eUnit.row };
    state = {
      ...state,
      units: state.units.map((u) =>
        u.unitId === pUnit.unitId ? { ...u, col: Math.max(0, adjCell.col - 1), row: adjCell.row } : u
      ),
    };
    const mv = executeMove(state, pUnit.unitId, adjCell, SAMPLE_MOD);
    expect(mv.ok).toBe(true);
    const movedPlayer = mv.state.units.find((u) => u.unitId === pUnit.unitId)!;
    const expectedRot = computeFacingRotY(state.grid, adjCell, { col: eUnit.col, row: eUnit.row });
    expect(Math.abs(movedPlayer.facingRotY - expectedRot)).toBeLessThan(0.01);

    // 1st cast returns extraCast (does not execute 2 hits inside one call); 2nd call with isExtraCast=true does not chain a 3rd
    const cast1 = executeSkill(
      mv.state,
      pUnit.unitId,
      'basic_fist',
      { col: eUnit.col, row: eUnit.row },
      SAMPLE_MOD,
      () => 0.1,
      false
    );
    expect(cast1.ok).toBe(true);
    expect(cast1.extraCast).toEqual({
      skillId: 'basic_fist',
      targetPos: { col: eUnit.col, row: eUnit.row },
    });

    const cast2 = executeSkill(
      cast1.state,
      pUnit.unitId,
      cast1.extraCast!.skillId,
      cast1.extraCast!.targetPos,
      SAMPLE_MOD,
      () => 0.1,
      true
    );
    expect(cast2.ok).toBe(true);
    expect(cast2.extraCast).toBeUndefined();

    // Separate hurt & poison popups on turn advance
    const poisonedPlayer = cast2.state.units.find((u) => u.unitId === pUnit.unitId)!;
    poisonedPlayer.role.hurt = 40;
    poisonedPlayer.role.poison = 30;
    poisonedPlayer.role.hp = 150;
    const afterTurn = advanceTurn(cast2.state, SAMPLE_MOD);
    expect(afterTurn.lastPopups.some((p) => p.text.startsWith('内伤') && p.tone === 'damage')).toBe(true);
    expect(afterTurn.lastPopups.some((p) => p.text.startsWith('中毒') && p.tone === 'poison')).toBe(true);

    // Victory rewards apply unitExpBonus and craftedItems
    const res = applyBattleVictoryRewards(
      { ...battleDef, rewardExp: 50 },
      [role],
      [],
      SAMPLE_MOD,
      { [role.characterId]: 75 }
    );
    expect(res.logs.some((l) => l.includes('获得经验 +125'))).toBe(true);
  });
});
