import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findSceneIdScriptRefs,
  nextReadableSceneId,
  renameSceneIdInMod,
  validateSceneId,
} from '../editor/sceneRename';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import { validateMod } from '../mod/validateMod';
import { getUsableBattleSkills, type BattleUnit } from '../battle/battleEngine';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';
import {
  commitSignedAngleDraft,
  parseSignedAngleDraft,
} from '../../ui/editor/SignedNumberInput';

describe('GitHub #1583 — Signed angle draft parsing & commit', () => {
  it('preserves intermediate negative typing states, normalizes full-width minus, and clamps on commit', () => {
    expect(parseSignedAngleDraft('', -180, 180)).toEqual({ draft: '', value: undefined });
    expect(parseSignedAngleDraft('-', -180, 180)).toEqual({ draft: '-', value: undefined });
    expect(parseSignedAngleDraft('-0', -180, 180)).toEqual({ draft: '-0', value: undefined });
    expect(parseSignedAngleDraft('-0.', -180, 180)).toEqual({ draft: '-0.', value: undefined });
    expect(parseSignedAngleDraft('12.', -180, 180)).toEqual({ draft: '12.', value: undefined });
    expect(parseSignedAngleDraft('-25', -180, 180)).toEqual({ draft: '-25', value: -25 });
    expect(parseSignedAngleDraft('－30', -180, 180)).toEqual({ draft: '-30', value: -30 });
    expect(parseSignedAngleDraft('-200', -180, 180)).toEqual({ draft: '-200', value: -180 });
    expect(parseSignedAngleDraft('abc', -180, 180)).toBeNull();

    expect(commitSignedAngleDraft('-', -180, 180, 0, false)).toEqual({ draft: '0', value: 0 });
    expect(commitSignedAngleDraft('-', -180, 180, 0, true)).toEqual({ draft: '', value: undefined });
    expect(commitSignedAngleDraft('-0', -180, 180, 0, false)).toEqual({ draft: '0', value: 0 });
    expect(commitSignedAngleDraft('-45.25', -180, 180, 0, false, 2)).toEqual({
      draft: '-45.25',
      value: -45.25,
    });
  });
});

describe('GitHub #1584 — Custom & cascading 3D scene ID rename', () => {
  it('validates scene IDs, allows leading digits, rejects unsafe chars/duplicates, and generates readable IDs', () => {
    expect(validateSceneId('0', ['1'])).toEqual({ ok: true, id: '0' });
    expect(validateSceneId('pine_forest_084', ['scene_1'])).toEqual({
      ok: true,
      id: 'pine_forest_084',
    });
    expect(validateSceneId('   ', [])).toMatchObject({ ok: false });
    expect(validateSceneId('bad:id', [])).toMatchObject({ ok: false });
    expect(validateSceneId('bad|id', [])).toMatchObject({ ok: false });
    expect(validateSceneId('bad/id', [])).toMatchObject({ ok: false });
    expect(validateSceneId('scene_1', ['scene_1', 'scene_2'])).toMatchObject({ ok: false });
    expect(validateSceneId('scene_1', ['scene_1', 'scene_2'], 'scene_1')).toEqual({
      ok: true,
      id: 'scene_1',
    });
    expect(nextReadableSceneId(['scene_1', 'scene_2', 'other'], 'scene')).toBe('scene_3');
  });

  it('cascades renameSceneIdInMod across all 7 reference sites, scans script literals, and round-trips multi-file format', () => {
    const mod = createBlankMod();
    const oldId = mod.startSceneId;
    const newId = 'pine_forest_084';

    mod.jyx2Meta = {
      assetHeadPrefix: 'head',
      moneyItemId: 'silver',
      worldMapSceneId: oldId,
      titleMusicId: '16',
      defaultRoleName: '小虾米',
      useJyx2Roller: false,
      ...(mod.jyx2Meta ?? {}),
    };
    mod.jyx2Meta.worldMapSceneId = oldId;
    mod.scenes[0].portals.push({
      id: 'p1',
      label: '回城',
      position: { x: 0, y: 0, z: 0 },
      radius: 1.5,
      targetSceneId: oldId,
      targetSpawn: { x: 0, y: 0, z: 0, rotY: 0 },
    });
    mod.battles.push({
      id: 'b1',
      name: '测试战斗',
      sceneId: oldId,
      bgmId: '5',
      canRetreat: true,
      maxPartySize: 6,
      enemies: [{ characterId: mod.characters[0].id }],
      rewardSilver: 0,
      rewardItems: [],
      rewardExp: 0,
    });
    mod.events.push({
      id: 'ev_tp',
      name: '传送事件',
      description: '',
      nodes: [
        {
          id: 'n1',
          type: 'teleport',
          position: { x: 0, y: 0 },
          outputs: {},
          data: { sceneId: oldId, x: 1, y: 0, z: 2 },
        },
      ],
    });
    mod.customTables = [
      {
        id: 'zones',
        name: '区域表',
        fields: [
          {
            key: 'mapRef',
            label: '所属场景',
            type: 'ref',
            refTarget: 'scenes',
            defaultValue: oldId,
          },
        ],
        rows: [{ id: 'r1', mapRef: oldId }],
      },
    ];
    mod.scripts = {
      'scripts/rules/test.ts': `sdk.state.teleport('${oldId}');`,
      'scripts/rules/other.ts': `sdk.state.teleport('unrelated');`,
    };

    const expectedBattles = mod.battles.filter((b) => b.sceneId === oldId).length;
    const res = renameSceneIdInMod(mod, oldId, newId);
    expect(res.ok).toBe(true);
    expect(res.updatedRefs).toBe(6 + expectedBattles); // startScene + worldMap + portal + battles + teleport + defaultValue + row
    expect(res.breakdown).toEqual({
      startScene: true,
      worldMap: true,
      portals: 1,
      battles: expectedBattles,
      teleports: 1,
      customTableRefs: 2,
    });
    expect(res.scriptWarnings).toEqual(['scripts/rules/test.ts']);
    expect(findSceneIdScriptRefs(mod.scripts, oldId)).toEqual(['scripts/rules/test.ts']);

    expect(mod.scenes[0].id).toBe(newId);
    expect(mod.startSceneId).toBe(newId);
    expect(mod.jyx2Meta?.worldMapSceneId).toBe(newId);
    expect(mod.scenes[0].portals[0].targetSceneId).toBe(newId);
    expect(mod.battles.find((b) => b.id === 'b1')?.sceneId).toBe(newId);
    expect(mod.events.find((e) => e.id === 'ev_tp')?.nodes[0].data.sceneId).toBe(newId);
    expect(mod.customTables[0].fields[0].defaultValue).toBe(newId);
    expect(mod.customTables[0].rows[0].mapRef).toBe(newId);

    // Multi-file serialization round-trip preserves renamed scene ID cleanly
    const files = serializeModToProjectFiles(mod);
    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok ? '' : restored.error).toBe('');
    if (restored.ok) {
      expect(restored.mod.scenes[0].id).toBe(newId);
      expect(restored.mod.startSceneId).toBe(newId);
    }

    // validateMod rejects duplicate scene IDs
    const dupMod = createBlankMod();
    dupMod.scenes.push({ ...dupMod.scenes[0] });
    const report = validateMod(dupMod);
    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.path.endsWith('.id') && e.message.includes('重复'))).toBe(true);
  });

  it('supports atomic renameSceneId undo/redo while preserving active scene selection in editorStore', () => {
    const mod = createBlankMod();
    useEditorStore.getState().loadModIntoEditor(mod);
    const customId = useEditorStore.getState().createNewScene({ id: 'bamboo_grove', name: '竹林' });
    expect(customId).toBe('bamboo_grove');
    expect(useEditorStore.getState().selectedSceneId).toBe('bamboo_grove');

    const res = useEditorStore.getState().renameSceneId('bamboo_grove', 'pine_grove');
    expect(res.ok).toBe(true);
    expect(useEditorStore.getState().selectedSceneId).toBe('pine_grove');
    expect(useEditorStore.getState().mod.scenes.some((s) => s.id === 'pine_grove')).toBe(true);

    // Undo restores bamboo_grove AND keeps it selected instead of jumping to startSceneId
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().selectedSceneId).toBe('bamboo_grove');
    expect(useEditorStore.getState().mod.scenes.some((s) => s.id === 'bamboo_grove')).toBe(true);

    // Redo re-applies pine_grove and keeps it selected
    expect(useEditorStore.getState().redo()).toBe(true);
    expect(useEditorStore.getState().selectedSceneId).toBe('pine_grove');
  });
});

describe('Feedback Row 363-1 — jy_ry-v2 no longer emits redundant activeHurtText', () => {
  it('omits activeHurtText from ui.getBattleHudExtra in jy_ry-v2', () => {
    const sysPath = path.resolve(process.cwd(), 'local-mods', 'jy_ry-v2', 'scripts', 'rules', 'system.ts');
    if (!fs.existsSync(sysPath)) return;
    const src = fs.readFileSync(sysPath, 'utf8');
    expect(src).not.toContain('activeHurtText');
  });
});

describe('Feedback Row 363-2 — Core engine battle multi-skill bar (not MOD-only)', () => {
  it('returns all 12 learned skills from core getUsableBattleSkills without MOD hooks', () => {
    const mod = createBlankMod();
    const baseSkill = mod.skills[0];
    const generatedSkills = Array.from({ length: 12 }, (_, idx) => ({
      ...baseSkill,
      id: `core_multi_sk_${idx + 1}`,
      name: `测试武功${idx + 1}`,
    }));
    mod.skills = [...mod.skills, ...generatedSkills];
    const char = mod.characters[0];
    const unit: BattleUnit = {
      unitId: 'u_test_multi',
      team: 'player',
      col: 0,
      row: 0,
      facingRotY: 0,
      alive: true,
      hasMoved: false,
      hasActed: false,
      role: {
        characterId: char.id,
        name: char.name,
        title: char.title,
        portraitId: char.portraitId,
        modelStyle: char.modelStyle,
        sex: char.sex,
        level: 10,
        exp: 0,
        hp: 500,
        maxHp: 500,
        mp: 500,
        maxMp: 500,
        mpType: char.mpType,
        tili: 100,
        hurt: 0,
        poison: 0,
        attack: 50,
        defence: 50,
        qinggong: 50,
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
        hpInc: 20,
        skills: generatedSkills.map((sk) => ({ skillId: sk.id, level: 1, exp: 0 })),
        expForItem: 0,
        expForMakeItem: 0,
      },
    };
    const usable = getUsableBattleSkills(unit, mod, null);
    expect(usable).toHaveLength(12);
    expect(usable.map((s) => s.skillId)).toEqual(generatedSkills.map((s) => s.id));
  });

  it('uses a compact single-row iconized skill bar with corner badges and hotkey 0 for slot 10 in core HUD', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src', 'ui', 'game', 'battle.css'), 'utf8');
    const tsx = fs.readFileSync(path.resolve(process.cwd(), 'src', 'ui', 'game', 'BattleHUD.tsx'), 'utf8');

    const blockMatch = css.match(/\.battle-skills\s*\{[^}]*\}/);
    expect(blockMatch).not.toBeNull();
    const block = blockMatch![0];
    expect(block).toContain('display: flex');
    expect(block).toContain('flex-wrap: nowrap');
    expect(css).toContain('--dock: clamp(92px, 12.8cqh, 136px);');
    expect(css).toContain('.battle-skills .skill-slot');
    expect(css).toContain('.battle-skills .skill-lv');
    expect(css).toContain('.battle-skills .skill-mp');
    expect(css).toContain('.battle-skills .skill-name');
    expect(tsx).toContain("i === 9 ? '0' : undefined");
    expect(tsx).toContain('data-key={skillKey}');
    expect(tsx).toContain('className="skill-slot"');
  });
});
