import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import {
  computeBestAIAction,
  createBattleState,
} from '../presets/classicWuxia/battleEngine';
import type { CharacterDef, SkillDef } from '../schema/modSchema';

function makeChar(overrides: Partial<CharacterDef> & { id: string; name: string }): CharacterDef {
  return {
    title: '',
    portraitId: '',
    modelStyle: 'hero',
    sex: 0,
    level: 1,
    exp: 0,
    maxHp: 500,
    maxMp: 500,
    mpType: 'harmony',
    attack: 100,
    defence: 50,
    qinggong: 100,
    iq: 50,
    heal: 0,
    usePoison: 0,
    dePoison: 0,
    antiPoison: 0,
    quanzhang: 50,
    yujian: 50,
    shuadao: 50,
    qimen: 50,
    anqi: 50,
    wuxuechangshi: 0,
    pinde: 50,
    shengwang: 0,
    attackPoison: 0,
    zuoyouhubo: false,
    hpInc: 0,
    skills: [],
    items: [],
    bio: '',
    ...overrides,
  };
}

describe('Feedback Rows 352 & 354 regressions', () => {
  it('Row 354: V1 two-stage AI attacks nearby high-HP/def tank instead of chasing distant low-HP target', () => {
    const mod = createBlankMod();
    const wanjian: SkillDef = {
      id: '1073',
      name: '万剑归宗',
      category: 'yujian',
      coverType: 'RECT',
      castRange: 7,
      coverSize: 4,
      mpCost: 10,
      tiliCost: 10,
      basePower: 1900,
      levelBonus: 0,
      poisonPower: 0,
      healPower: 0,
      detoxPower: 0,
      vfxStyle: 'sword_rain',
      description: '',
      damageType: 0,
    };
    mod.skills = [wanjian];

    const zhongling = makeChar({
      id: '513',
      name: '钟灵',
      maxHp: 30,
      defence: 30,
      qinggong: 700,
    });
    const croc = makeChar({
      id: '516',
      name: '硬皮鳄',
      maxHp: 5099,
      defence: 888,
      qinggong: 50,
    });
    const eagle = makeChar({
      id: '365',
      name: '神雕',
      maxHp: 6666,
      maxMp: 9999,
      attack: 999,
      defence: 400,
      qinggong: 666,
      skills: [{ skillId: '1073', level: 10 }],
    });
    mod.characters = [zhongling, croc, eagle];

    const state = createBattleState(
      {
        id: 'test_391',
        name: '脚本391',
        sceneId: mod.scenes[0].id,
        bgmId: '',
        enemies: [{ characterId: '365' }],
        rewardExp: 0,
        rewardSilver: 0,
        rewardItems: [],
        maxPartySize: 6,
        canRetreat: false,
      },
      [
        {
          characterId: '513',
          name: '钟灵',
          title: '',
          portraitId: '',
          modelStyle: 'swordswoman',
          sex: 1,
          level: 1,
          exp: 0,
          hp: 30,
          maxHp: 30,
          mp: 100,
          maxMp: 100,
          mpType: 'harmony',
          tili: 100,
          hurt: 0,
          poison: 0,
          attack: 50,
          defence: 30,
          qinggong: 700,
          iq: 50,
          heal: 0,
          usePoison: 0,
          dePoison: 0,
          antiPoison: 0,
          quanzhang: 0,
          yujian: 0,
          shuadao: 0,
          qimen: 0,
          anqi: 0,
          wuxuechangshi: 0,
          pinde: 50,
          shengwang: 0,
          attackPoison: 0,
          zuoyouhubo: false,
          hpInc: 0,
          skills: [],
          expForItem: 0,
          expForMakeItem: 0,
        },
        {
          characterId: '516',
          name: '硬皮鳄',
          title: '',
          portraitId: '',
          modelStyle: 'bandit',
          sex: 0,
          level: 1,
          exp: 0,
          hp: 5099,
          maxHp: 5099,
          mp: 100,
          maxMp: 100,
          mpType: 'harmony',
          tili: 100,
          hurt: 0,
          poison: 0,
          attack: 200,
          defence: 888,
          qinggong: 50,
          iq: 50,
          heal: 0,
          usePoison: 0,
          dePoison: 0,
          antiPoison: 0,
          quanzhang: 0,
          yujian: 0,
          shuadao: 0,
          qimen: 0,
          anqi: 0,
          wuxuechangshi: 0,
          pinde: 50,
          shengwang: 0,
          attackPoison: 0,
          zuoyouhubo: false,
          hpInc: 0,
          skills: [],
          expForItem: 0,
          expForMakeItem: 0,
        },
      ],
      mod,
      {
        battleCells: Array.from({ length: 24 }, (_, gz) =>
          Array.from({ length: 32 }, (_, gx) => ({ gx, gz, x: gx * 1.5, y: 0, z: gz * 1.5 }))
        ).flat(),
      }
    );

    const zlUnit = state.units.find((u) => u.role.characterId === '513')!;
    const crocUnit = state.units.find((u) => u.role.characterId === '516')!;
    const eagleUnit = state.units.find((u) => u.role.characterId === '365')!;

    zlUnit.col = 29;
    zlUnit.row = 18; // far away low-HP target
    crocUnit.col = 24;
    crocUnit.row = 9; // nearby high-HP high-def tank
    eagleUnit.col = 19;
    eagleUnit.row = 4;

    const decision = computeBestAIAction(state, eagleUnit.unitId, mod);
    expect(decision.actionKind).toBe('skill');
    expect(decision.skillId).toBe('1073');
    expect(decision.targetPos).toBeDefined();
    // V1 geometry-first AI locks onto the nearby tank (硬皮鳄) instead of chasing 钟灵.
    const aimToCroc =
      Math.max(
        Math.abs(decision.targetPos!.col - crocUnit.col),
        Math.abs(decision.targetPos!.row - crocUnit.row)
      );
    const aimToZl =
      Math.max(
        Math.abs(decision.targetPos!.col - zlUnit.col),
        Math.abs(decision.targetPos!.row - zlUnit.row)
      );
    expect(aimToCroc).toBeLessThanOrEqual(4);
    expect(aimToZl).toBeGreaterThan(4);
  });

  it('Row 354: supports battle.getSkillAIStrategy hook for NORMAL vs SHORTDIST point skills', () => {
    const mod = createBlankMod();
    const dart: SkillDef = {
      id: 'dart',
      name: '飞镖',
      category: 'anqi',
      coverType: 'POINT',
      castRange: 5,
      coverSize: 0,
      mpCost: 0,
      tiliCost: 10,
      basePower: 100,
      levelBonus: 0,
      poisonPower: 0,
      healPower: 0,
      detoxPower: 0,
      vfxStyle: 'slash',
      description: '',
      damageType: 0,
    };
    mod.skills = [dart];
    const hero = makeChar({ id: 'h', name: '侠客', maxHp: 500, qinggong: 60 });
    const foe = makeChar({ id: 'e', name: '敌人', maxHp: 500, qinggong: 90, skills: [{ skillId: 'dart', level: 1 }] });
    mod.characters = [hero, foe];

    const state = createBattleState(
      {
        id: 't_strat',
        name: 'strategy',
        sceneId: mod.scenes[0].id,
        bgmId: '',
        enemies: [{ characterId: 'e' }],
        rewardExp: 0,
        rewardSilver: 0,
        rewardItems: [],
        maxPartySize: 4,
        canRetreat: false,
      },
      [
        {
          characterId: 'h',
          name: '侠客',
          title: '',
          portraitId: '',
          modelStyle: 'hero',
          sex: 0,
          level: 1,
          exp: 0,
          hp: 500,
          maxHp: 500,
          mp: 100,
          maxMp: 100,
          mpType: 'harmony',
          tili: 100,
          hurt: 0,
          poison: 0,
          attack: 50,
          defence: 50,
          qinggong: 60,
          iq: 50,
          heal: 0,
          usePoison: 0,
          dePoison: 0,
          antiPoison: 0,
          quanzhang: 0,
          yujian: 0,
          shuadao: 0,
          qimen: 0,
          anqi: 0,
          wuxuechangshi: 0,
          pinde: 50,
          shengwang: 0,
          attackPoison: 0,
          zuoyouhubo: false,
          hpInc: 0,
          skills: [],
          expForItem: 0,
          expForMakeItem: 0,
        },
      ],
      mod,
      {
        battleCells: Array.from({ length: 12 }, (_, gz) =>
          Array.from({ length: 12 }, (_, gx) => ({ gx, gz, x: gx * 1.5, y: 0, z: gz * 1.5 }))
        ).flat(),
      }
    );
    const hUnit = state.units.find((u) => u.role.characterId === 'h')!;
    const eUnit = state.units.find((u) => u.role.characterId === 'e')!;
    hUnit.col = 5;
    hUnit.row = 5;
    eUnit.col = 8;
    eUnit.row = 5;

    const shortDecision = computeBestAIAction(state, eUnit.unitId, mod);
    const shortMove = shortDecision.moveTo ?? { col: eUnit.col, row: eUnit.row };
    const shortDist = Math.abs(shortMove.col - hUnit.col) + Math.abs(shortMove.row - hUnit.row);

    const normalHook: NonNullable<Parameters<typeof computeBestAIAction>[3]> = {
      hasHook: (name: string) => name === 'battle.getSkillAIStrategy',
      invokeHookSync: ((name: string, _ctx: unknown, fallback: () => unknown) =>
        name === 'battle.getSkillAIStrategy' ? 'normal' : fallback()) as NonNullable<
        Parameters<typeof computeBestAIAction>[3]
      >['invokeHookSync'],
      emitHookSync: () => {},
    };
    const normalDecision = computeBestAIAction(state, eUnit.unitId, mod, normalHook);
    const normalMove = normalDecision.moveTo ?? { col: eUnit.col, row: eUnit.row };
    const normalDist = Math.abs(normalMove.col - hUnit.col) + Math.abs(normalMove.row - hUnit.row);

    expect(shortDist).toBeLessThan(normalDist);
  });

  it('Row 352: jy_ry-v2 Heilongtan GLB includes all 237 stones including the 4 shore connectors', () => {
    const glbPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/assets/scenes/21_heilongtan.glb');
    if (!fs.existsSync(glbPath)) return;
    const buf = fs.readFileSync(glbPath);
    expect(buf.readUInt32LE(0)).toBe(0x46546c67);
    expect(buf.readUInt32LE(8)).toBe(buf.length);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
    const stone = gltf.nodes.find(
      (n: { name?: string; children?: number[] }) =>
        n.name === 'stone' && Array.isArray(n.children) && n.children.length >= 200
    );
    expect(stone).toBeDefined();
    expect(stone.children).toHaveLength(237);
    const names = new Set(stone.children.map((i: number) => gltf.nodes[i]?.name));
    for (const reqName of ['stone (66)', 'stone (232)', 'stone (235)', 'stone (236)']) {
      expect(names.has(reqName)).toBe(true);
    }
  });
});
