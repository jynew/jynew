import { describe, expect, it } from 'vitest';
import { TEST_MOD } from './fixtures/testModFixture';
import {
  advanceTurn,
  applyBattleVictoryRewards,
  applyStartOfTurnPoisonHurt,
  buildGridFromBattleMeta,
  computeBestAIAction,
  computeFacingRotY,
  createBattleState,
  deferTurnWait,
  executeMove,
  executeRest,
  executeSkill,
  executeUsePoison,
  getActionTargetableCells,
  getActiveUnit,
  getAffectedCells,
  getCastableTargets,
  getMovePoints,
  getReachableCells,
  gridToWorld,
  isCellBlocked,
  isLastUnactedRole,
  revertMove,
} from '../battle/battleEngine';
import { createRoleInstance } from '../rpg/roleLogic';

describe('battleEngine tactical grid & combat', () => {
  it('computes all 5 SkillCoverTypes accurately', () => {
    const grid = TEST_MOD.scenes[1].battleGrid;
    const byCover = (coverType: string) =>
      TEST_MOD.skills.find((s) => s.coverType === coverType)!;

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
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const party = [createRoleInstance(protDef)];
    const battleDef = TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    let state = createBattleState(battleDef, party, TEST_MOD);

    const playerUnit = state.units.find((u) => u.team === 'player')!;
    const enemyUnit = state.units.find((u) => u.team === 'enemy')!;
    const reachable = getReachableCells(state, playerUnit.unitId, TEST_MOD);
    expect(reachable.length).toBeGreaterThan(0);

    // Move player closer to enemy
    const moveTarget = reachable[0];
    const moveRes = executeMove(state, playerUnit.unitId, moveTarget, TEST_MOD);
    expect(moveRes.ok).toBe(true);
    state = moveRes.state;

    // Place enemy within cardinal adjacent LINE range and strike
    state.units = state.units.map((u) =>
      u.unitId === enemyUnit.unitId ? { ...u, col: moveTarget.col + 1, row: moveTarget.row } : u
    );
    const skillRes = executeSkill(
      state,
      playerUnit.unitId,
      'qingyun_sword',
      { col: moveTarget.col + 1, row: moveTarget.row },
      TEST_MOD,
      () => 0.5
    );
    expect(skillRes.ok).toBe(true);
    const damagedEnemy = skillRes.state.units.find((u) => u.unitId === enemyUnit.unitId)!;
    expect(damagedEnemy.role.hp).toBeLessThan(enemyUnit.role.hp);

    const nextState = advanceTurn(skillRes.state, TEST_MOD);
    expect(nextState.activeUnitIndex).toBe(0);
    expect(nextState.turnOrder[nextState.turnOrder.length - 1]).toBe(playerUnit.unitId);
    const aiUnit = getActiveUnit(nextState)!;
    expect(aiUnit.unitId).toBe(enemyUnit.unitId);
    const aiDecision = computeBestAIAction(nextState, aiUnit.unitId, TEST_MOD);
    expect(aiDecision.rest || Boolean(aiDecision.skillId)).toBe(true);
  });

  it('supports move revert and rotating turn wait defer matching original jyx2', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const allyDef = TEST_MOD.characters.find((c) => c.id !== protDef.id) ?? protDef;
    const party = [createRoleInstance(protDef), createRoleInstance(allyDef)];
    const battleDef = TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    const initial = createBattleState(battleDef, party, TEST_MOD);

    const first = getActiveUnit(initial)!;
    const startCol = first.col;
    const startRow = first.row;
    const reachable = getReachableCells(initial, first.unitId, TEST_MOD);
    expect(reachable.length).toBeGreaterThan(0);

    const moved = executeMove(initial, first.unitId, reachable[0], TEST_MOD);
    expect(moved.ok).toBe(true);
    expect(moved.path?.length).toBeGreaterThan(1);

    const reverted = revertMove(moved.state, first.unitId);
    expect(reverted.ok).toBe(true);
    const afterRevert = getActiveUnit(reverted.state)!;
    expect(afterRevert.col).toBe(startCol);
    expect(afterRevert.row).toBe(startRow);
    expect(afterRevert.hasMoved).toBe(false);

    expect(isLastUnactedRole(reverted.state, first.unitId)).toBe(false);
    const waited = deferTurnWait(reverted.state, first.unitId, TEST_MOD);
    expect(waited.deferred).toBe(true);
    expect(waited.state.activeUnitIndex).toBe(0);
    expect(waited.state.turnOrder[waited.state.turnOrder.length - 1]).toBe(first.unitId);
    expect(getActiveUnit(waited.state)?.unitId).not.toBe(first.unitId);

    // Last unacted unit cannot defer further
    let progressed = waited.state;
    while (!isLastUnactedRole(progressed, getActiveUnit(progressed)!.unitId)) {
      const cur = getActiveUnit(progressed)!;
      const rested = executeRest(progressed, cur.unitId, TEST_MOD);
      expect(rested.ok).toBe(true);
      progressed = advanceTurn(rested.state, TEST_MOD);
    }
    const lastUnit = getActiveUnit(progressed)!;
    expect(deferTurnWait(progressed, lastUnit.unitId, TEST_MOD).deferred).toBe(false);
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

    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const enemyDef = TEST_MOD.characters[1] ?? protDef;
    const state = createBattleState(
      {
        id: 'test_real_box',
        name: '实景测试战',
        sceneId: TEST_MOD.scenes[1].id,
        bgmId: '5',
        canRetreat: true,
        maxPartySize: 6,
        enemies: [{ characterId: enemyDef.id }],
        rewardExp: 50,
        rewardSilver: 0,
        rewardItems: [],
      },
      [createRoleInstance(protDef)],
      TEST_MOD,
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
    expect(getMovePoints(pUnit, TEST_MOD)).toBe(0);

    // Action targetable cells return full Manhattan diamond of valid tiles (ability / 15 + 1)
    pUnit.role.usePoison = 45; // range = floor(45/15)+1 = 4
    pUnit.role.heal = 15; // range = floor(15/15)+1 = 2
    const poisonDiamond = getActionTargetableCells(state, pUnit.unitId, 'use_poison');
    expect(poisonDiamond.some((c) => c.col === 0 && c.row === 1)).toBe(true);
    expect(poisonDiamond.every((c) => Math.abs(c.col - pUnit.col) + Math.abs(c.row - pUnit.row) <= 4)).toBe(true);
    const healDiamond = getActionTargetableCells(state, pUnit.unitId, 'heal');
    expect(healDiamond.some((c) => c.col === 0 && c.row === 5)).toBe(true);
    expect(healDiamond.some((c) => c.col === 0 && c.row === 1)).toBe(false);
    expect(healDiamond.every((c) => Math.abs(c.col - pUnit.col) + Math.abs(c.row - pUnit.row) <= 2)).toBe(true);
  });

  it('matches jyx2 LINE 4-direction targeting, JYX2 CROSS/POINT/RECT shapes, and skips blocked AOE cells', () => {
    const grid = TEST_MOD.scenes[1].battleGrid;
    const lineSkill = TEST_MOD.skills.find((s) => s.coverType === 'LINE')!;
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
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
    // 1:1 RangeLogic.GetSkillCastBlocks: LINE exposes only the 4 cardinal neighbors
    expect(targets.length).toBeLessThanOrEqual(4);
    expect(targets.some((c) => c.col === 5 && c.row === 5)).toBe(true);
    expect(targets.some((c) => c.col === 6 && c.row === 5)).toBe(false);
    expect(targets.some((c) => c.col === 4 && c.row === 4)).toBe(true);
    expect(targets.every((c) => Math.abs(c.col - 4) + Math.abs(c.row - 5) === 1)).toBe(true);

    // JYX2 level-scaled CROSS/POINT/RECT semantics
    const jyx2CrossSkill = {
      ...lineSkill,
      coverType: 'CROSS' as const,
      levels: [{ power: 40, castRange: 2, coverSize: 1, addMp: 0, killMp: 0 }],
    };
    expect(getCastableTargets(unit, jyx2CrossSkill, grid, 1)).toEqual([{ col: 4, row: 5 }]);
    const jyx2CrossAffected = getAffectedCells({ col: 4, row: 5 }, { col: 4, row: 5 }, jyx2CrossSkill, grid, 1);
    expect(jyx2CrossAffected.length).toBe(8);
    expect(jyx2CrossAffected.some((c) => c.col === 4 && c.row === 5)).toBe(false);

    const jyx2PointSkill = {
      ...lineSkill,
      coverType: 'POINT' as const,
      levels: [{ power: 100, castRange: 3, coverSize: 3, addMp: 0, killMp: 0 }],
    };
    expect(getAffectedCells({ col: 4, row: 5 }, { col: 5, row: 5 }, jyx2PointSkill, grid, 1)).toEqual([
      { col: 5, row: 5 },
    ]);

    const jyx2RectLv1 = {
      ...lineSkill,
      coverType: 'RECT' as const,
      levels: [
        { power: 20, castRange: 1, coverSize: 1, addMp: 0, killMp: 0 },
        { power: 400, castRange: 4, coverSize: 3, addMp: 0, killMp: 0 },
      ],
    };
    expect(getAffectedCells({ col: 4, row: 5 }, { col: 5, row: 5 }, jyx2RectLv1, grid, 1)).toEqual([
      { col: 5, row: 5 },
    ]);
    expect(getAffectedCells({ col: 4, row: 5 }, { col: 5, row: 5 }, jyx2RectLv1, grid, 2).length).toBe(25);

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
    const rectSkill = TEST_MOD.skills.find((s) => s.coverType === 'RECT')!;
    const rectCells = getAffectedCells({ col: 0, row: 1 }, { col: 1, row: 1 }, rectSkill, realGrid, 1);
    expect(rectCells.some((c) => c.col === 2 && c.row === 0)).toBe(false);
    expect(rectCells.some((c) => c.col === 1 && c.row === 1)).toBe(true);
  });

  it('triggers sequential zuoyouhubo extraCast, separates start-of-turn hurt/poison ticks, handles xinei drain, and faces nearest enemy after move', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    role.zuoyouhubo = true;
    role.mp = 200;
    role.maxMp = 200;
    role.tili = 100;
    const battleDef = TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    let state = createBattleState(battleDef, [role], TEST_MOD);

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
    const mv = executeMove(state, pUnit.unitId, adjCell, TEST_MOD);
    expect(mv.ok).toBe(true);
    const movedPlayer = mv.state.units.find((u) => u.unitId === pUnit.unitId)!;
    const expectedRot = computeFacingRotY(state.grid, adjCell, { col: eUnit.col, row: eUnit.row });
    expect(Math.abs(movedPlayer.facingRotY - expectedRot)).toBeLessThan(0.01);

    // 1st cast triggers deterministic zuoyouhubo extraCast (pays Tili once); 2nd call with isExtraCast=true does not re-spend Tili or chain a 3rd
    const cast1 = executeSkill(
      mv.state,
      pUnit.unitId,
      'basic_fist',
      { col: eUnit.col, row: eUnit.row },
      TEST_MOD,
      () => 0.9,
      false
    );
    expect(cast1.ok).toBe(true);
    const tiliAfter1 = cast1.state.units.find((u) => u.unitId === pUnit.unitId)!.role.tili;
    expect(cast1.extraCast).toEqual({
      skillId: 'basic_fist',
      targetPos: { col: eUnit.col, row: eUnit.row },
    });

    const cast2 = executeSkill(
      cast1.state,
      pUnit.unitId,
      cast1.extraCast!.skillId,
      cast1.extraCast!.targetPos,
      TEST_MOD,
      () => 0.1,
      true
    );
    expect(cast2.ok).toBe(true);
    expect(cast2.extraCast).toBeUndefined();
    expect(cast2.state.units.find((u) => u.unitId === pUnit.unitId)!.role.tili).toBe(tiliAfter1);

    // Separate hurt & poison popups on start-of-turn tick without decaying poison
    const poisonedPlayer = cast2.state.units.find((u) => u.unitId === pUnit.unitId)!;
    poisonedPlayer.role.hurt = 40;
    poisonedPlayer.role.poison = 30;
    poisonedPlayer.role.hp = 150;
    const ph = applyStartOfTurnPoisonHurt(cast2.state);
    expect(ph.triggered).toBe(true);
    expect(ph.state.lastPopups.some((p) => p.tone === 'hurt')).toBe(true);
    expect(ph.state.lastPopups.some((p) => p.tone === 'poison')).toBe(true);
    const tickedPlayer = ph.state.units.find((u) => u.unitId === pUnit.unitId)!;
    expect(tickedPlayer.role.hp).toBe(145);
    expect(tickedPlayer.role.poison).toBe(30);

    // Drain MP (DamageType === 1) drains enemy MP and increases caster MP/maxMp without dealing HP damage
    const drainMod = {
      ...TEST_MOD,
      skills: [
        ...TEST_MOD.skills,
        {
          id: 'test_xinei',
          name: '吸星测试',
          category: 'neigong' as const,
          coverType: 'POINT' as const,
          castRange: 2,
          coverSize: 1,
          mpCost: 0,
          tiliCost: 3,
          basePower: 0,
          levelBonus: 0,
          poisonPower: 0,
          healPower: 0,
          detoxPower: 0,
          vfxStyle: 'beam' as const,
          description: '',
          damageType: 1,
          levels: [{ power: 0, castRange: 2, coverSize: 1, addMp: 20, killMp: 30 }],
        },
      ],
    };
    const drainPlayer = {
      ...pUnit,
      hasActed: false,
      role: {
        ...pUnit.role,
        mp: 50,
        maxMp: 200,
        tili: 100,
        skills: [{ skillId: 'test_xinei', level: 1, exp: 0 }],
      },
    };
    const drainEnemy = {
      ...eUnit,
      col: pUnit.col + 1,
      row: pUnit.row,
      role: { ...eUnit.role, hp: 500, maxHp: 500, mp: 100, maxMp: 100 },
    };
    const drainState = {
      ...state,
      units: [drainPlayer, drainEnemy],
      turnOrder: [drainPlayer.unitId, drainEnemy.unitId],
      activeUnitIndex: 0,
    };
    const drainRes = executeSkill(
      drainState,
      drainPlayer.unitId,
      'test_xinei',
      { col: drainEnemy.col, row: drainEnemy.row },
      drainMod,
      () => 0.99
    );
    expect(drainRes.ok).toBe(true);
    const dEnemyAfter = drainRes.state.units.find((u) => u.unitId === drainEnemy.unitId)!;
    const dPlayerAfter = drainRes.state.units.find((u) => u.unitId === drainPlayer.unitId)!;
    expect(dEnemyAfter.role.hp).toBe(500);
    expect(dEnemyAfter.role.mp).toBeLessThan(100);
    expect(dPlayerAfter.role.maxMp).toBeGreaterThan(200);
    expect(dPlayerAfter.role.mp).toBeGreaterThan(50);

    // Victory rewards apply unitExpBonus and craftedItems
    const res = applyBattleVictoryRewards(
      { ...battleDef, rewardExp: 50 },
      [role],
      [],
      TEST_MOD,
      { [role.characterId]: 75 }
    );
    expect(res.logs.some((l) => l.includes('获得经验 +125'))).toBe(true);
  });

  it('assigns monotonic sessionId, matches GetMoveAbility & OnRest, guards low-tili AI, and handles empty enemies', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    role.qinggong = 30;
    role.tili = 40;
    const battleDef = TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!;

    const s1 = createBattleState(battleDef, [role], TEST_MOD);
    const s2 = createBattleState(battleDef, [role], TEST_MOD);
    expect(s1.sessionId).toBeDefined();
    expect(s2.sessionId).toBeGreaterThan(s1.sessionId!);

    const active = getActiveUnit(s1)!;
    expect(getMovePoints(active, TEST_MOD)).toBe(2); // floor(30/15) - floor(0/40) = 2
    const hpBefore = active.role.hp;
    const mpBefore = active.role.mp;
    active.role.hp = Math.max(1, hpBefore - 20);
    active.role.mp = Math.max(0, mpBefore - 20);
    const rested1 = executeRest(s1, active.unitId, TEST_MOD, () => 0);
    expect(rested1.ok).toBe(true);
    const afterRest = getActiveUnit(rested1.state)!;
    expect(afterRest.role.tili).toBe(43); // +3 when rng()=0
    expect(afterRest.role.hp).toBe(Math.max(1, hpBefore - 20) + 3);
    // Double rest & post-action wait are rejected once hasActed === true
    expect(executeRest(rested1.state, active.unitId, TEST_MOD).ok).toBe(false);
    expect(deferTurnWait(rested1.state, active.unitId, TEST_MOD).deferred).toBe(false);

    // AI with tili < 10 falls back to rest instead of heal/depoison/use_poison (which require tili >= 10 / 50)
    const healerState = createBattleState(battleDef, [role], TEST_MOD);
    const healer = getActiveUnit(healerState)!;
    healer.role.heal = 60;
    healer.role.dePoison = 60;
    healer.role.usePoison = 60;
    healer.role.mp = 50;
    healer.role.tili = 4;
    healer.role.hp = 10;
    healer.role.skills = [];
    const lowTiliDecision = computeBestAIAction(healerState, healer.unitId, TEST_MOD);
    expect(lowTiliDecision.actionKind).toBe('rest');
    expect(lowTiliDecision.rest).toBe(true);

    // Battle with 0 enemies resolves immediately as victory instead of hanging in 'ongoing'
    const emptyBattle = createBattleState({ ...battleDef, enemies: [] }, [role], TEST_MOD);
    expect(emptyBattle.status).toBe('victory');
  });

  it('selects battleId-matched battleSpawns group (e.g. battle9999) and expands default 0/1 team anchors', () => {
    const cells: Array<{ gx: number; gz: number; x: number; y: number; z: number }> = [];
    for (let gx = 0; gx < 8; gx++) {
      for (let gz = 0; gz < 8; gz++) {
        cells.push({ gx, gz, x: gx * 1.5, y: 0, z: gz * 1.5 });
      }
    }

    const groupedGrid = buildGridFromBattleMeta(
      {
        battleCells: cells,
        battleSpawns: [
          { group: 'battle0', name: '0_0', x: 0, y: 0, z: 0 },
          { group: 'battle0', name: '1_0', x: 1.5, y: 0, z: 1.5 },
          { group: 'battle9999', name: '0_0', x: 1.5, y: 0, z: 9.0 },
          { group: 'battle9999', name: '1_0', x: 9.0, y: 0, z: 9.0 },
        ],
      },
      '9999'
    )!;
    expect(groupedGrid.playerSpawnOrder).toEqual([{ col: 1, row: 6 }]);
    expect(groupedGrid.enemySpawnOrder).toEqual([{ col: 6, row: 6 }]);

    const defaultAnchorGrid = buildGridFromBattleMeta(
      {
        battleCells: cells,
        battleSpawns: [
          { group: 'default', name: '0', x: 0, y: 0, z: 0 },
          { group: 'default', name: '1', x: 10.5, y: 0, z: 10.5 },
        ],
      },
      '9'
    )!;
    expect(defaultAnchorGrid.playerSpawnOrder?.length).toBeGreaterThanOrEqual(6);
    expect(defaultAnchorGrid.enemySpawnOrder?.length).toBeGreaterThanOrEqual(6);
    expect(defaultAnchorGrid.playerSpawnOrder?.[0]).toEqual({ col: 0, row: 0 });
    expect(defaultAnchorGrid.enemySpawnOrder?.[0]).toEqual({ col: 7, row: 7 });
    const pKeys = new Set(defaultAnchorGrid.playerSpawnOrder?.map((c) => `${c.col},${c.row}`));
    for (const ec of defaultAnchorGrid.enemySpawnOrder ?? []) {
      expect(pKeys.has(`${ec.col},${ec.row}`)).toBe(false);
    }
  });

  it('selects matching Battlebox from battleBoxes when scene contains multiple BattleboxManagers', () => {
    const meta = {
      battleCells: [{ gx: 0, gz: 0, x: -5, y: 0, z: 0 }],
      battleBoxes: [
        {
          name: 'Battlebox_0',
          cells: [
            { gx: 0, gz: 0, x: -22, y: 0, z: 9 },
            { gx: 1, gz: 0, x: -26, y: 0, z: 9 },
          ],
        },
        {
          name: 'Battlebox_1',
          cells: [
            { gx: 0, gz: 0, x: -6, y: 0, z: 1 },
            { gx: 1, gz: 0, x: -6, y: 0, z: -3 },
          ],
        },
      ],
      battleSpawns: [
        { group: 'battle10', name: '0_0', x: -21.9, y: 0, z: 9.1 },
        { group: 'battle10', name: '1_0', x: -26.6, y: 0, z: 9.1 },
        { group: 'battle20', name: '0_0', x: -5.75, y: 0, z: 1.29 },
        { group: 'battle20', name: '1_0', x: -5.71, y: 0, z: -2.98 },
      ],
    };

    const grid10 = buildGridFromBattleMeta(meta, '10')!;
    expect(gridToWorld(grid10, grid10.playerSpawnOrder![0]).x).toBeCloseTo(-22, 1);
    expect(gridToWorld(grid10, grid10.enemySpawnOrder![0]).x).toBeCloseTo(-26, 1);

    const grid20 = buildGridFromBattleMeta(meta, '20')!;
    expect(gridToWorld(grid20, grid20.playerSpawnOrder![0]).x).toBeCloseTo(-6, 1);
    expect(gridToWorld(grid20, grid20.playerSpawnOrder![0]).z).toBeCloseTo(1, 1);
    expect(gridToWorld(grid20, grid20.enemySpawnOrder![0]).z).toBeCloseTo(-3, 1);
  });
});

describe('battle enemy slot overrides', () => {
  it('replaces an enemy role per fight (mirror teams, snapshots) and seeds unit tags', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const base = TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    const enemyId = base.enemies[0].characterId;
    const skillId = TEST_MOD.skills[0].id;
    const battleDef = {
      ...base,
      enemies: [
        {
          characterId: enemyId,
          name: '镜像·甲',
          role: { maxHp: 777, attack: 333, mpType: 'yin', skills: [{ skillId, level: 99 }], bogus: 1 },
          tags: { mirror: true },
        },
      ],
    };
    const state = createBattleState(battleDef, [createRoleInstance(protDef)], TEST_MOD);
    const enemy = state.units.find((u) => u.team === 'enemy')!;
    expect(enemy.role.name).toBe('镜像·甲');
    expect([enemy.role.maxHp, enemy.role.hp, enemy.role.attack, enemy.role.mpType]).toEqual([777, 777, 333, 'yin']);
    // Skill levels follow the MOD rules (classic cap 10 here).
    expect(enemy.role.skills).toEqual([{ skillId, level: 10, exp: 0 }]);
    expect(enemy.tags).toEqual({ mirror: true });
    expect('bogus' in enemy.role).toBe(false);
  });
});

describe('AI poison loop & obstacle detour regression', () => {
  const makeObstacleArena = () => ({
    cols: 12,
    rows: 12,
    cellSize: 2,
    originX: 0,
    originZ: 0,
    cells: {
      '7,6': 'blocked' as const,
    },
  });

  const makeBasicBattle = () => {
    const base = TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!;
    const meleeSkill = TEST_MOD.skills.find((s) => s.coverType === 'POINT' && s.castRange === 1) ?? TEST_MOD.skills[0];
    return { base, meleeSkill };
  };

  it('stops using poison on enemies at 1 HP, max poison, or immune (zero inflict)', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const { base, meleeSkill } = makeBasicBattle();
    const hero = createRoleInstance(protDef);
    hero.usePoison = 30;
    hero.qinggong = 30;
    hero.tili = 100;
    hero.skills = [{ skillId: meleeSkill.id, level: 1, exp: 0 }];

    const baseState = createBattleState({ ...base, battleGrid: makeObstacleArena() }, [hero], TEST_MOD);
    const player = baseState.units.find((u) => u.team === 'player')!;
    const enemy = baseState.units.find((u) => u.team === 'enemy')!;

    for (const patch of [
      { hp: 1, poison: 0, antiPoison: 0 },
      { hp: 50, poison: 100, antiPoison: 0 },
      { hp: 50, poison: 0, antiPoison: 30 },
    ]) {
      const state = {
        ...baseState,
        units: baseState.units.map((u) => {
          if (u.unitId === player.unitId) return { ...u, col: 7, row: 8 };
          if (u.unitId === enemy.unitId) return { ...u, col: 7, row: 5, role: { ...u.role, ...patch } };
          return u;
        }),
      };
      const dec = computeBestAIAction(state, player.unitId, TEST_MOD);
      expect(dec.actionKind).not.toBe('use_poison');
      expect(dec.moveTo).toBeDefined();
    }
  });

  it('routes around a single blocking tile and finishes auto-battle instead of looping', () => {
    const protDef = TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!;
    const { base, meleeSkill } = makeBasicBattle();
    const hero = createRoleInstance(protDef);
    hero.usePoison = 30;
    hero.qinggong = 30;
    hero.tili = 100;
    hero.maxHp = 400;
    hero.hp = 400;
    hero.skills = [{ skillId: meleeSkill.id, level: 1, exp: 0 }];

    const battleDef = {
      ...base,
      battleGrid: makeObstacleArena(),
      enemies: [{ characterId: base.enemies[0].characterId, role: { maxHp: 38, hp: 38, attack: 14, defence: 22, antiPoison: 0 } }],
    };
    let state = createBattleState(battleDef, [hero], TEST_MOD);
    const pInit = state.units.find((u) => u.team === 'player')!;
    const eInit = state.units.find((u) => u.team === 'enemy')!;
    state = {
      ...state,
      units: state.units.map((u) =>
        u.unitId === pInit.unitId
          ? { ...u, col: 7, row: 8 }
          : u.unitId === eInit.unitId
            ? { ...u, col: 7, row: 5 }
            : u
      ),
    };

    // First turn may poison, but must also step closer around the obstacle rather than staying at (7,8).
    const firstDec = computeBestAIAction(state, pInit.unitId, TEST_MOD);
    if (firstDec.actionKind === 'use_poison') {
      expect(firstDec.moveTo).toBeDefined();
      expect(firstDec.moveTo).not.toEqual({ col: 7, row: 8 });
    }

    for (let step = 0; step < 60 && state.status === 'ongoing'; step++) {
      state = applyStartOfTurnPoisonHurt(state).state;
      const active = getActiveUnit(state);
      if (!active) break;
      const dec = computeBestAIAction(state, active.unitId, TEST_MOD);
      if (dec.moveTo) {
        const m = executeMove(state, active.unitId, dec.moveTo, TEST_MOD);
        if (m.ok) state = m.state;
      }
      if (dec.actionKind === 'skill' && dec.skillId && dec.targetPos) {
        const r = executeSkill(state, active.unitId, dec.skillId, dec.targetPos, TEST_MOD, () => 0.5);
        if (r.ok) state = r.state;
      } else if (dec.actionKind === 'use_poison' && dec.targetPos) {
        const r = executeUsePoison(state, active.unitId, dec.targetPos);
        if (r.ok) state = r.state;
      } else {
        const r = executeRest(state, active.unitId, TEST_MOD, () => 0.5);
        if (r.ok) state = r.state;
      }
      state = advanceTurn(state, TEST_MOD);
    }
    expect(state.status).toBe('victory');
  });
});
