import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBattleState,
  executeItemInBattle,
  executeRest,
  getActiveUnit,
  type BattleUnit,
} from '../battle/battleEngine';
import { ENGINE_FORCE_AI_TAG } from '../extensions/coreHookTypes';
import { createBlankMod } from '../../data/blankMod';
import {
  exportModTablesToExcelFiles,
  importExcelFilesIntoModDraft,
} from '../editor/configTableExcel';
import {
  exportBuiltinTableToMatrix,
  exportCustomTableToMatrix,
  parseBuiltinTableMatrixImport,
  parseCustomTableMatrixImport,
} from '../editor/configTableCsv';
import { createXlsxWorkbook, parseXlsxWorkbook } from '../editor/xlsxCodec';
import { createZipArchive } from '../editor/zipArchive';
import { deserializeProjectFilesToMod } from '../mod/modProjectFormat';
import { createRoleInstance } from '../rpg/roleLogic';
import {
  BattleDefSchema,
  CharacterDefSchema,
  CustomTableDefSchema,
  type BattleDef,
  type CharacterDef,
  type CustomTableDef,
  type ItemDef,
  type ModPackage,
} from '../schema/modSchema';
import type { RoleInstance } from '../schema/saveSchema';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { TsModRuntime } from '../runtime/tsModRuntime';
import { readProjectFromDisk } from '../../../scripts/localWorkspaceServer';

const XXM_DIR = path.resolve(process.cwd(), 'local-mods/xiaoxiami-chuang-jianghu');
const RY_DIR = path.resolve(process.cwd(), 'local-mods/jy_ry-v2');

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

async function bootXiaoxiamiRuntime(opts?: {
  flags?: Record<string, string>;
  onSetSceneWeather?: (weather: unknown) => void;
}) {
  const diskProj = readProjectFromDisk(XXM_DIR);
  const res = deserializeProjectFilesToMod(diskProj.files);
  if (!res.ok) throw new Error(res.error);
  const mod = res.mod as ModPackage;
  const flags: Record<string, string> = {
    GameSettingmoRenshuzhi: '3',
    ...(opts?.flags ?? {}),
  };
  let currentRules: Record<string, unknown> = {
    maxSkillLevel: 15,
    maxTeamSize: 15,
    maxBattlePartySize: 10,
    defaultMaxLevel: 9999,
    maxSkillCount: 7,
    attrCaps: { maxHp: 9999, maxMp: 9999, tili: 300, hurt: 300, poison: 999 },
    attrMins: {},
    battleSpeedSteps: null,
    sexes: [
      { id: 0, name: '男', kind: 'male' },
      { id: 1, name: '女', kind: 'female' },
      { id: 2, name: '太监', kind: 'eunuch' },
    ],
  };
  const heroDef = mod.characters.find((c) => c.id === '0') ?? mod.characters[0];
  const party = [createRoleInstance(heroDef)];
  const storage = new Map<string, unknown>();

  const rt = await TsModRuntime.create(
    mod,
    {
      getMod: () => mod,
      getFlag: (k: string) => flags[k] ?? '',
      getFlags: () => flags,
      setFlag: (k: string, v: string) => {
        flags[k] = String(v);
      },
      getRules: () => currentRules,
      setRules: (patch: Record<string, unknown>) => {
        currentRules = { ...currentRules, ...patch };
      },
      getParty: () => party,
      getInventory: () => [],
      getCurrentSceneId: () => '0',
      getActiveBattle: () => null,
      getStorage: (k: string) => storage.get(k),
      setStorage: (k: string, v: unknown) => {
        storage.set(k, v);
      },
      setSceneWeather: (w: unknown) => {
        opts?.onSetSceneWeather?.(w);
      },
      toast: () => {},
    } as never,
    { grantedPermissions: mod.meta?.permissions ?? [], engineDryRun: true }
  );

  return { mod, rt, flags, party };
}

describe('Rows 276–280 regressions', () => {
  afterEach(() => {
    vi.useRealTimers();
    const gs = useGameStore.getState();
    if (gs.battle) {
      gs.exitToTitle();
    }
  });

  // ---------------------------------------------------------------------------
  // Row 276: Engine battle.calcConsumableEffect + Xiaoxiami BOSS / pseudo-Boss 化魄
  // ---------------------------------------------------------------------------
  describe('Row 276: BOSS and summoned pseudo-Boss 化魄 label and consume-only rules', () => {
    it('engine battle.calcConsumableEffect allows overriding tili restore to 0 without emitting 体力+ popup', () => {
      const mod = createBlankMod();
      const potion: ItemDef = {
        id: 'test_tili_pill',
        name: '生生不息丸',
        iconId: '0',
        type: 'consumable',
        price: 100,
        description: '',
        attack: 0,
        defence: 0,
        qinggong: 0,
        maxHp: 0,
        maxMp: 0,
        hpRestore: 200,
        mpRestore: 100,
        tiliRestore: 100,
        hurtRestore: 20,
        poisonRestore: 20,
        poisonAttack: 0,
        expNeeded: 120,
        consumable: true,
      };
      mod.items.push(potion);

      const hero = createRoleInstance(mod.characters[0]);
      hero.hp = 50;
      hero.mp = 20;
      hero.tili = 40;
      const state = createBattleState(mod.battles[0], [hero], mod);
      const active = getActiveUnit(state)!;

      // Without hook: tili increases
      const defaultOut = executeItemInBattle(
        state,
        active.unitId,
        potion.id,
        { col: active.col, row: active.row },
        [{ itemId: potion.id, count: 2 }],
        mod,
        () => 0
      );
      expect(defaultOut.result.ok).toBe(true);
      const uDefault = defaultOut.result.state.units.find((u) => u.unitId === active.unitId)!;
      expect(uDefault.role.tili).toBeGreaterThan(40);
      expect(defaultOut.result.state.lastPopups.some((p) => p.text.includes('体力+'))).toBe(true);

      // With battle.calcConsumableEffect hook returning tili: 0
      const hookInvoked: Array<{ baseTili: number }> = [];
      const hooks = {
        hasHook: (name: string) => name === 'battle.calcConsumableEffect',
        invokeHookSync: (name: string, ctx: Record<string, unknown>, fallback: () => unknown) => {
          if (name === 'battle.calcConsumableEffect') {
            const base = ctx.base as { tili: number };
            hookInvoked.push({ baseTili: base.tili });
            return { ...base, tili: 0 };
          }
          return fallback();
        },
        dispatchEvent: () => {},
        hasApi: () => false,
        invokeApi: async () => undefined,
        runBattleContext: <T>(_st: unknown, fn: () => T) => fn(),
      } as unknown as Parameters<typeof executeItemInBattle>[7];

      const hookedOut = executeItemInBattle(
        state,
        active.unitId,
        potion.id,
        { col: active.col, row: active.row },
        [{ itemId: potion.id, count: 2 }],
        mod,
        () => 0,
        hooks
      );
      expect(hookedOut.result.ok).toBe(true);
      expect(hookInvoked).toHaveLength(1);
      expect(hookInvoked[0].baseTili).toBeGreaterThan(0);
      const uHooked = hookedOut.result.state.units.find((u) => u.unitId === active.unitId)!;
      expect(uHooked.role.hp).toBeGreaterThan(50);
      expect(uHooked.role.mp).toBeGreaterThan(20);
      expect(uHooked.role.tili).toBe(40);
      expect(hookedOut.result.state.lastPopups.some((p) => p.text.includes('体力'))).toBe(false);
    });

    it.skipIf(!fs.existsSync(XXM_DIR))(
      'Xiaoxiami MOD shows 化魄 for BOSS (593) & pseudo-Boss clones and blocks all tili recovery',
      async () => {
        const { mod, rt } = await bootXiaoxiamiRuntime({
          flags: { GameSettingmoRenshuzhi: '3' }, // Hard mode -> Boss max tili = 350
        });

        const bossDef = mod.characters.find((c) => c.id === '593')!;
        const heroDef = mod.characters.find((c) => c.id === '0')!;
        const bossRole = createRoleInstance(bossDef);
        bossRole.hp = 500;
        bossRole.maxHp = 2000;
        bossRole.mp = 200;
        bossRole.maxMp = 1000;
        bossRole.tili = 180;

        const fakeBossRole: RoleInstance = {
          ...structuredClone(bossRole),
          name: '伏格多内',
          tili: 120,
        };
        const heroRole = createRoleInstance(heroDef);
        heroRole.tili = 40;

        // 1. rpg.getMaxTili returns 350 for Boss & pseudo-Boss in Hard mode
        expect(rt.invokeHookSync('rpg.getMaxTili', { role: bossRole }, () => 300)).toBe(350);
        expect(rt.invokeHookSync('rpg.getMaxTili', { role: fakeBossRole }, () => 300)).toBe(350);

        // 2. BattleHUD extra displays 化魄 via unitVitalsStyles and no duplicate 化魄 line
        const battle = createBattleState(mod.battles[0], [heroRole], mod);
        const bossUnit: BattleUnit = {
          unitId: 'enemy_boss_1',
          team: 'enemy',
          role: bossRole,
          col: 6,
          row: 6,
          facingRotY: 0,
          alive: true,
          hasMoved: false,
          hasActed: false,
          items: [{ itemId: '363', count: 5 }],
        };
        const fakeBossUnit: BattleUnit = {
          unitId: 'enemy_clone_1',
          team: 'enemy',
          role: fakeBossRole,
          col: 7,
          row: 6,
          facingRotY: 0,
          alive: true,
          hasMoved: false,
          hasActed: false,
          tags: { 'xxm.summonClone': true },
          items: [{ itemId: '363', count: 5 }],
        };
        battle.units.push(bossUnit, fakeBossUnit);
        battle.turnOrder = [bossUnit.unitId, fakeBossUnit.unitId, battle.units[0].unitId];

        const hudExtra = rt.invokeHookSync('ui.getBattleHudExtra', { battle }, () => ({})) as {
          unitVitalsStyles?: Record<string, { tili?: { label?: string } }>;
          unitLines?: Record<string, string[]>;
        };
        expect(hudExtra.unitVitalsStyles?.['enemy_boss_1']?.tili?.label).toBe('化魄');
        expect(hudExtra.unitVitalsStyles?.['enemy_clone_1']?.tili?.label).toBe('化魄');
        expect(hudExtra.unitVitalsStyles?.[battle.units[0].unitId]?.tili?.label).toBeUndefined();
        expect(hudExtra.unitLines?.['enemy_boss_1']?.some((l) => l.includes('化魄'))).toBe(false);
        expect(hudExtra.unitLines?.['enemy_clone_1']?.some((l) => l.includes('化魄'))).toBe(false);

        // 3. In-battle rest does NOT restore tili for Boss or pseudo-Boss, and strips 体力 from popup
        const restBoss = executeRest(battle, bossUnit.unitId, mod, () => 0.5, rt);
        expect(restBoss.ok).toBe(true);
        expect(restBoss.state.units.find((u) => u.unitId === bossUnit.unitId)!.role.tili).toBe(180);
        expect(restBoss.state.lastPopups.some((p) => p.text.includes('体力'))).toBe(false);

        const battleFakeTurn = { ...battle, turnOrder: [fakeBossUnit.unitId, bossUnit.unitId] };
        const restFake = executeRest(battleFakeTurn, fakeBossUnit.unitId, mod, () => 0.5, rt);
        expect(restFake.ok).toBe(true);
        expect(restFake.state.units.find((u) => u.unitId === fakeBossUnit.unitId)!.role.tili).toBe(120);
        expect(restFake.state.lastPopups.some((p) => p.text.includes('体力'))).toBe(false);

        // 4. In-battle consumable 生生不息丸 (id 363, tiliRestore 100) heals HP/MP but leaves 化魄 unchanged
        const usePillBoss = executeItemInBattle(
          battle,
          bossUnit.unitId,
          '363',
          { col: bossUnit.col, row: bossUnit.row },
          bossUnit.items!,
          mod,
          () => 0,
          rt
        );
        expect(usePillBoss.result.ok).toBe(true);
        const bossAfterPill = usePillBoss.result.state.units.find((u) => u.unitId === bossUnit.unitId)!;
        expect(bossAfterPill.role.hp).toBeGreaterThan(500);
        expect(bossAfterPill.role.tili).toBe(180);
        expect(usePillBoss.result.state.lastPopups.some((p) => p.text.includes('体力'))).toBe(false);

        const usePillFake = executeItemInBattle(
          battleFakeTurn,
          fakeBossUnit.unitId,
          '363',
          { col: fakeBossUnit.col, row: fakeBossUnit.row },
          fakeBossUnit.items!,
          mod,
          () => 0,
          rt
        );
        expect(usePillFake.result.ok).toBe(true);
        const fakeAfterPill = usePillFake.result.state.units.find((u) => u.unitId === fakeBossUnit.unitId)!;
        expect(fakeAfterPill.role.tili).toBe(120);

        // 5. Out-of-battle rpg.onUseItem and rpg.onRestParty also never restore Boss tili
        const outUse = rt.invokeHookSync(
          'rpg.onUseItem',
          { role: bossRole, item: mod.items.find((i) => i.id === '363')! },
          () => ({ ok: true, message: '', role: { ...bossRole, tili: bossRole.tili + 100 }, consumed: true })
        ) as { role: RoleInstance };
        expect(outUse.role.tili).toBe(180);

        const outRest = rt.invokeHookSync(
          'rpg.onRestParty',
          { party: [bossRole, heroRole], mode: 'restTeam' },
          () => [{ ...bossRole, tili: 350 }, { ...heroRole, tili: 100 }]
        ) as RoleInstance[];
        expect(outRest[0].tili).toBe(180);
        expect(outRest[1].tili).toBeGreaterThan(40);
      }
    );
  });

  // ---------------------------------------------------------------------------
  // Row 277: Xiaoxiami Bag 装备 sub-tabs (拳掌/剑类/刀类/特殊/暗器/防具)
  // ---------------------------------------------------------------------------
  describe('Row 277: Xiaoxiami bag equipment weapon sub-tabs', () => {
    it.skipIf(!fs.existsSync(XXM_DIR))(
      'exposes all 7 equipment sub-tabs and cleanly classifies every weapon without mixing throwing darts',
      async () => {
        const { mod, rt } = await bootXiaoxiamiRuntime();

        const tabs = rt.invokeHookSync('ui.getBagTabs', { tab: 'equip' }, () => ({})) as {
          subTabs?: Array<{ id: string; label: string }>;
        };
        expect(tabs.subTabs).toEqual([
          { id: 'all', label: '全部' },
          { id: 'quanzhang', label: '拳掌' },
          { id: 'yujian', label: '剑类' },
          { id: 'shuadao', label: '刀类' },
          { id: 'qimen', label: '特殊' },
          { id: 'anqi', label: '暗器' },
          { id: 'armor', label: '防具' },
        ]);

        const weapons = mod.items.filter((i) => i.type === 'weapon');
        const armors = mod.items.filter((i) => i.type === 'armor');
        const darts = mod.items.filter((i) => i.type === 'hidden_weapon');
        expect(weapons.length).toBeGreaterThan(80);
        expect(armors.length).toBeGreaterThan(20);
        expect(darts.length).toBeGreaterThan(10);

        const counts: Record<string, number> = { quanzhang: 0, yujian: 0, shuadao: 0, qimen: 0, anqi: 0 };
        for (const w of weapons) {
          // Each weapon matches exactly one of the 5 weapon sub-tabs and never armor
          const matched = ['quanzhang', 'yujian', 'shuadao', 'qimen', 'anqi', 'armor'].filter((sub) =>
            Boolean(rt.invokeHookSync('ui.filterBagItem', { tab: 'equip', subTab: sub, item: w }, () => true))
          );
          expect(matched, `weapon ${w.id} (${w.name})`).toHaveLength(1);
          expect(matched[0]).not.toBe('armor');
          counts[matched[0]] = (counts[matched[0]] ?? 0) + 1;
        }
        expect(counts.quanzhang).toBeGreaterThan(0);
        expect(counts.yujian).toBeGreaterThan(0);
        expect(counts.shuadao).toBeGreaterThan(0);
        expect(counts.qimen).toBeGreaterThan(0);
        expect(counts.anqi).toBeGreaterThan(0);

        // Spot check: 七宝指环 (128 -> quanzhang) and 绣花针 (299 -> anqi)
        const qibao = mod.items.find((i) => i.id === '128')!;
        const xiuhuazhen = mod.items.find((i) => i.id === '299')!;
        expect(rt.invokeHookSync('ui.filterBagItem', { tab: 'equip', subTab: 'quanzhang', item: qibao }, () => true)).toBe(true);
        expect(rt.invokeHookSync('ui.filterBagItem', { tab: 'equip', subTab: 'anqi', item: xiuhuazhen }, () => true)).toBe(true);

        // Armors match only 'armor'
        for (const a of armors) {
          expect(rt.invokeHookSync('ui.filterBagItem', { tab: 'equip', subTab: 'armor', item: a }, () => true)).toBe(true);
          expect(rt.invokeHookSync('ui.filterBagItem', { tab: 'equip', subTab: 'anqi', item: a }, () => true)).toBe(false);
        }

        // Throwing darts (hidden_weapon) never match equip weapon/anqi sub-tabs
        for (const d of darts) {
          expect(rt.invokeHookSync('ui.filterBagItem', { tab: 'equip', subTab: 'anqi', item: d }, () => true)).toBe(false);
        }
      }
    );
  });

  // ---------------------------------------------------------------------------
  // Row 278: Editor JSON -> Excel -> JSON lossless roundtrip
  // ---------------------------------------------------------------------------
  describe('Row 278: Editor JSON <-> Excel lossless roundtrip', () => {
    it.skipIf(!fs.existsSync(RY_DIR))(
      'preserves battles (sceneId/gltf/meta/autoTeamMates), characters (>100 stats), and custom-tables (null vs 0) with 0 diff on jy_ry-v2',
      async () => {
        const battlesRaw = readJson<BattleDef[]>(path.join(RY_DIR, 'data/battles.json')).map((b) =>
          BattleDefSchema.parse(b)
        );
        const charsRaw = readJson<CharacterDef[]>(path.join(RY_DIR, 'data/characters.json')).map((c) =>
          CharacterDefSchema.parse(c)
        );
        const customRaw = readJson<CustomTableDef[]>(path.join(RY_DIR, 'data/custom-tables.json')).map((t) =>
          CustomTableDefSchema.parse(t)
        );

        const mod = createBlankMod();
        mod.battles = structuredClone(battlesRaw);
        mod.characters = structuredClone(charsRaw);
        mod.customTables = structuredClone(customRaw);

        // Simulate real Editor open -> JSON->Excel -> Excel->JSON -> applyModReplacement
        useEditorStore.getState().loadProjectIntoEditor(mod, null);
        const editorModBefore = useEditorStore.getState().mod;

        // 1. Opening in editor must NOT rewrite battle.sceneId or strip gltf/meta URLs
        expect(editorModBefore.battles[0].sceneId).toBe(battlesRaw[0].sceneId);
        expect(editorModBefore.battles[0].battleSceneGltfUrl).toBe(battlesRaw[0].battleSceneGltfUrl);
        expect(editorModBefore.battles[0].battleSceneMetaUrl).toBe(battlesRaw[0].battleSceneMetaUrl);
        expect(editorModBefore.scenes.filter((s) => s.id.startsWith('battle_jyx2battle_'))).toHaveLength(0);

        const exported = exportModTablesToExcelFiles(editorModBefore);
        const draft = structuredClone(editorModBefore);
        const imported = await importExcelFilesIntoModDraft(
          exported.map((f) => ({ name: f.relPath, bytes: f.bytes })),
          draft,
          'replace'
        );
        expect(imported.errors).toEqual([]);

        useEditorStore.getState().applyModReplacement(draft, true);
        const editorModAfter = useEditorStore.getState().mod;

        // 1. battles.json: 0 diff on all rows (sceneId, battleSceneGltfUrl, battleSceneMetaUrl, shadowOnlyNodePaths, autoTeamMates)
        expect(editorModAfter.battles).toEqual(battlesRaw);

        // 2. characters.json: 0 diff on all rows (level=80, >100 weapon/medical/wuxue stats, negative pinde, etc.)
        expect(editorModAfter.characters).toEqual(charsRaw);
        const highStatChar = editorModAfter.characters.find((c) => c.shuadao > 100 || c.yujian > 100);
        expect(highStatChar).toBeDefined();
        const lv80Char = editorModAfter.characters.find((c) => c.level > 60);
        expect(lv80Char).toBeDefined();

        // 3. custom-tables.json: 0 diff on all tables (LeaveStoryId null, PicId null, mapId null vs 0)
        expect(editorModAfter.customTables).toEqual(customRaw);
        const cfgChar = editorModAfter.customTables!.find((t) => t.id === 'v1cfg_character')!;
        expect(cfgChar.rows.some((r) => r.LeaveStoryId === null)).toBe(true);
        const cfgItem = editorModAfter.customTables!.find((t) => t.id === 'v1cfg_item')!;
        expect(cfgItem.rows.some((r) => r.PicId === null)).toBe(true);
        const cfgLeave = editorModAfter.customTables!.find((t) => t.id === 'v1cfg_roleleave')!;
        const row629 = cfgLeave.rows.find((r) => r.id === '629');
        if (row629) {
          expect(row629.mapId).toBeNull();
          expect(row629.triggers).toBeNull();
          expect(row629.script).toBeNull();
        }
        expect(cfgLeave.rows.some((r) => r.mapId === 0)).toBe(true);
      }
    );

    it('supports explicit null edits, negative pinde, >9999 attributes, legacy sex strings, _extraJson removal, and Excel <rPh> stripping', async () => {
      const mod = createBlankMod();
      mod.characters[0] = {
        ...mod.characters[0],
        level: 120,
        iq: 150,
        quanzhang: 12000,
        pinde: -45,
        shengwang: 2500,
      };
      const charMat = exportBuiltinTableToMatrix('characters', mod);
      const charMatrixStr = [charMat.headers, ...charMat.rows.map((r) => r.map(String))];
      const sexIdx = charMat.headers.findIndex((h) => h.includes('(sex)'));
      charMatrixStr[1][sexIdx] = 'female';
      const parsedChar = parseBuiltinTableMatrixImport('characters', charMatrixStr, mod);
      expect(parsedChar.errors).toEqual([]);
      expect(parsedChar.validRows[0].level).toBe(120);
      expect(parsedChar.validRows[0].iq).toBe(150);
      expect(parsedChar.validRows[0].quanzhang).toBe(12000);
      expect(parsedChar.validRows[0].pinde).toBe(-45);
      expect(parsedChar.validRows[0].shengwang).toBe(2500);
      expect(parsedChar.validRows[0].sex).toBe(1);

      const tbl: CustomTableDef = {
        id: 't_nullable',
        name: 'Nullable Test',
        fields: [
          { key: 'num', label: '数值', type: 'number' },
          { key: 'flag', label: '开关', type: 'boolean' },
          { key: 'meta', label: 'JSON', type: 'json' },
          { key: 'tags', label: '标签', type: 'stringList', defaultValue: ['默认'] },
        ],
        rows: [
          { id: 'r1', num: 10, flag: true, meta: { a: 1 }, tags: [], legacyExtra: 'old' },
          { id: 'r2', num: null, flag: null, meta: null, tags: [] },
          { id: 'r3', num: 0, flag: false, meta: {}, tags: ['a'] },
        ],
      };
      const exportedMat = exportCustomTableToMatrix(tbl);
      const strMat = [exportedMat.headers, ...exportedMat.rows.map((r) => r.map(String))];
      const numCol = exportedMat.headers.findIndex((h) => h.includes('(num)'));
      const extraCol = exportedMat.headers.findIndex((h) => h.includes('(_extraJson)'));
      strMat[1][numCol] = 'null';
      strMat[1][extraCol] = '';
      strMat[2][numCol] = '42';
      const parsedTbl = parseCustomTableMatrixImport(tbl, strMat);
      expect(parsedTbl.validRows[0].num).toBeNull();
      expect('legacyExtra' in parsedTbl.validRows[0]).toBe(false);
      expect(parsedTbl.validRows[0].tags).toEqual([]);
      expect(parsedTbl.validRows[1].num).toBe(42);
      expect(parsedTbl.validRows[1].flag).toBeNull();
      expect(parsedTbl.validRows[1].meta).toBeNull();
      expect(parsedTbl.validRows[2].num).toBe(0);
      expect(parsedTbl.validRows[2].flag).toBe(false);
      expect(parsedTbl.validRows[2].meta).toEqual({});

      const fakeXlsx = createZipArchive([
        {
          name: 'xl/workbook.xml',
          data: '<workbook><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        },
        {
          name: 'xl/_rels/workbook.xml.rels',
          data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        },
        {
          name: 'xl/sharedStrings.xml',
          data: '<sst><si><t>小龙女</t><rPh sb="0" eb="3"><t>シャオロンニュ</t></rPh></si></sst>',
        },
        {
          name: 'xl/worksheets/sheet1.xml',
          data: '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
        },
      ]);
      const sheets = await parseXlsxWorkbook(fakeXlsx);
      expect(sheets[0].rows[0][0]).toBe('小龙女');

      const longIdMod = createBlankMod();
      longIdMod.customTables = [
        {
          id: 'very_long_custom_table_identifier_over_31_chars',
          name: 'Long Table',
          fields: [{ key: 'val', label: '值', type: 'number' }],
          rows: [{ id: '1', val: null }, { id: '2', val: 0 }],
        },
      ];
      const wb = createXlsxWorkbook([
        {
          name: longIdMod.customTables[0].id,
          rows: [
            ['ID (id)', '值 (val)'],
            ['1', ''],
            ['2', 0],
          ],
        },
      ]);
      const longDraft = structuredClone(longIdMod);
      const longRes = await importExcelFilesIntoModDraft([{ name: 'all.xlsx', bytes: wb }], longDraft, 'replace');
      expect(longRes.errors).toEqual([]);
      expect(longDraft.customTables).toHaveLength(1);
      expect(longDraft.customTables![0].rows).toEqual([
        { id: '1', val: null },
        { id: '2', val: 0 },
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // Row 279: Battle auto-cancel race conditions (all deterministic scenarios)
  // ---------------------------------------------------------------------------
  describe('Row 279: Battle auto-battle cancel deterministic state machine', () => {
    async function setupBattle(opts?: {
      speed?: number;
      playerPoison?: number;
      forcePlayerAi?: boolean;
      twoPlayers?: boolean;
    }) {
      const mod = createBlankMod();
      const p1 = createRoleInstance(mod.characters[0]);
      p1.name = '小龙女';
      p1.qinggong = 999;
      p1.poison = opts?.playerPoison ?? 0;
      p1.hp = 1000;
      p1.maxHp = 1000;

      const party = [p1];
      if (opts?.twoPlayers) {
        const p2 = createRoleInstance(mod.characters[1] ?? mod.characters[0]);
        p2.characterId = 'hero_2';
        p2.name = '杨过';
        p2.qinggong = 900;
        party.push(p2);
      }

      const enemyDef = mod.characters[1] ?? mod.characters[0];
      mod.battles[0] = {
        ...mod.battles[0],
        enemies: [{ characterId: enemyDef.id }],
      };

      const gs = useGameStore.getState();
      gs.setActiveMod(mod);
      gs.startNewGame(p1);
      useGameStore.setState((s) => ({
        battleSpeed: opts?.speed ?? 5,
        autoBattle: false,
        runtime: s.runtime ? { ...s.runtime, party } : s.runtime,
      }));
      void useGameStore.getState().runDebugCommand(`battle ${mod.battles[0].id}`);
      await vi.advanceTimersByTimeAsync(8500);
      const st = useGameStore.getState().battle!;
      if (opts?.forcePlayerAi) {
        const first = getActiveUnit(st)!;
        first.tags = { ...(first.tags ?? {}), [ENGINE_FORCE_AI_TAG]: true };
        useGameStore.setState({ battle: { ...st, units: [...st.units] } });
      }
      return mod;
    }

    it('Scenario 1 & 2 (Deadlocks A & B): cancelling auto during scheduleAiTurn 220ms/55ms window immediately restores menu', async () => {
      vi.useFakeTimers();
      await setupBattle({ speed: 5 });
      expect(useGameStore.getState().battleUi.mode).toBe('menu');

      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().autoBattle).toBe(true);
      expect(useGameStore.getState().battleUi.mode).toBe('animating');

      vi.advanceTimersByTime(20);
      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().autoBattle).toBe(false);
      expect(useGameStore.getState().battleUi.mode).toBe('menu');

      const turnSeqBefore = useGameStore.getState().battle!.turnSeq;
      vi.advanceTimersByTime(2000);
      expect(useGameStore.getState().battleUi.mode).toBe('menu');
      expect(useGameStore.getState().battle!.turnSeq).toBe(turnSeqBefore);
    });

    it('Scenario 3 (Stale Token Guard): E(ON) -> E(OFF) -> enter move mode is not clobbered by old timer', async () => {
      vi.useFakeTimers();
      await setupBattle({ speed: 1 });
      expect(useGameStore.getState().battleUi.mode).toBe('menu');

      useGameStore.getState().toggleAutoBattle();
      vi.advanceTimersByTime(50);
      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().battleUi.mode).toBe('menu');

      useGameStore.getState().setBattleMode({ mode: 'move' });
      vi.advanceTimersByTime(1000);
      expect(useGameStore.getState().battleUi.mode).toBe('move');
    });

    it('Scenario 4 (Shijiu poison start-of-turn delay at 5x speed): cancelling auto right after poison delay restores menu', async () => {
      vi.useFakeTimers();
      await setupBattle({ speed: 5, playerPoison: 60, twoPlayers: true });

      const b = useGameStore.getState().battle!;
      const p1 = b.units.find((u) => u.role.name === '小龙女')!;
      const p2 = b.units.find((u) => u.role.name === '杨过')!;
      p1.role.poison = 60;
      p1.hasActed = false;
      p2.hasActed = false;
      useGameStore.setState({
        autoBattle: true,
        battle: {
          ...b,
          turnOrder: [p2.unitId, p1.unitId, ...b.turnOrder.filter((id) => id !== p1.unitId && id !== p2.unitId)],
        },
      });
      useGameStore.getState().performBattleEndTurn();
      expect(useGameStore.getState().battleUi.mode).toBe('animating');

      // Poison delay finishes (~75ms at 5x), now inside scheduleAiTurn 55ms window
      vi.advanceTimersByTime(90);
      expect(useGameStore.getState().battleUi.mode).toBe('animating');

      // Cancel auto mid-window (exact screenshot C279 scenario!)
      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().autoBattle).toBe(false);
      expect(useGameStore.getState().battleUi.mode).toBe('menu');

      vi.advanceTimersByTime(1500);
      expect(useGameStore.getState().battleUi.mode).toBe('menu');
    });

    it('Scenario 5 (Symmetric Deadlock C): enabling auto during manual move animation hands off to AI instead of stalling', async () => {
      vi.useFakeTimers();
      await setupBattle({ speed: 1 });
      const b = useGameStore.getState().battle!;
      const active = getActiveUnit(b)!;

      useGameStore.getState().setBattleMode({ mode: 'move' });
      const target = { col: active.col + 1, row: active.row };
      useGameStore.getState().performBattleMove(target);
      expect(useGameStore.getState().battleUi.mode).toBe('animating');

      vi.advanceTimersByTime(50);
      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().autoBattle).toBe(true);

      const seqBefore = useGameStore.getState().battle!.turnSeq;
      vi.advanceTimersByTime(5000);
      const after = useGameStore.getState().battle;
      expect(after && (after.turnSeq !== seqBefore || after.status !== 'ongoing')).toBe(true);
    });

    it('Scenario 6 (AI mid-move cancel): cancelling auto while AI moves a player unit returns menu with undo available', async () => {
      vi.useFakeTimers();
      await setupBattle({ speed: 1 });
      const b = useGameStore.getState().battle!;
      const active = getActiveUnit(b)!;
      const enemy = b.units.find((u) => u.team === 'enemy')!;
      enemy.col = Math.min(b.grid.cols - 1, active.col + 5);
      enemy.row = active.row;
      useGameStore.setState({ battle: { ...b, units: [...b.units] } });

      useGameStore.getState().toggleAutoBattle();
      vi.advanceTimersByTime(250);
      const movingActive = getActiveUnit(useGameStore.getState().battle!)!;
      expect(movingActive.hasMoved).toBe(true);
      expect(movingActive.hasActed).toBe(false);

      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().autoBattle).toBe(false);

      vi.advanceTimersByTime(1500);
      expect(useGameStore.getState().battleUi.mode).toBe('menu');
      const nowActive = getActiveUnit(useGameStore.getState().battle!)!;
      expect(nowActive.hasActed).toBe(false);
      expect(nowActive.hasMoved).toBe(true);
      expect(useGameStore.getState().performBattleUndoMove()).toBe(true);
    });

    it('Scenario 8 (Shijiu ENGINE_FORCE_AI_TAG): cancelling global auto does NOT interrupt fear/charm force-AI unit', async () => {
      vi.useFakeTimers();
      await setupBattle({ speed: 1, twoPlayers: true });
      const b = useGameStore.getState().battle!;
      const p1 = b.units.find((u) => u.role.name === '小龙女')!;
      const p2 = b.units.find((u) => u.role.name === '杨过')!;
      p1.tags = { [ENGINE_FORCE_AI_TAG]: true };
      useGameStore.setState({
        autoBattle: true,
        battle: {
          ...b,
          turnOrder: [p2.unitId, p1.unitId, ...b.turnOrder.filter((id) => id !== p1.unitId && id !== p2.unitId)],
        },
      });
      useGameStore.getState().performBattleEndTurn();
      vi.advanceTimersByTime(50);
      useGameStore.getState().toggleAutoBattle();
      expect(useGameStore.getState().autoBattle).toBe(false);
      expect(useGameStore.getState().battleUi.mode).toBe('animating');

      const seqDuringForce = useGameStore.getState().battle!.turnSeq;
      vi.advanceTimersByTime(4000);
      expect(useGameStore.getState().battle!.turnSeq).not.toBe(seqDuringForce);
    });
  });

  // ---------------------------------------------------------------------------
  // Row 280: Xiaoxiami natural 5-day weather auto-refresh
  // ---------------------------------------------------------------------------
  describe('Row 280: Xiaoxiami natural 5-day weather auto-refresh while idle', () => {
    it.skipIf(!fs.existsSync(XXM_DIR))(
      'does not refresh on days 1-4 and automatically refreshes on day 5 of idle time passage',
      async () => {
        const weatherCalls: unknown[] = [];
        const { rt, flags } = await bootXiaoxiamiRuntime({
          flags: {
            TotalGameTimes: '0',
            ThisStarttime: '0',
            randomStartday: '0',
            Level: '0',
            RestCount: '0',
            时间换算比率: '500',
            lastWeatherDay: '1',
            weatherid: '0',
          },
          onSetSceneWeather: (w) => weatherCalls.push(w),
        });

        const callsBefore = weatherCalls.length;
        // 1 in-game day at rate=500 = 86400 / 500 = 172.8 real seconds
        // After 4 full days (692s): totalDays=4, todayKey=5, todayKey - lastWeatherDay = 4 < 5 -> NO refresh
        flags['TotalGameTimes'] = '692';
        rt.invokeHookSync('ui.getMainHudExtra', {}, () => ({}));
        await new Promise((r) => setTimeout(r, 20));
        expect(flags['lastWeatherDay']).toBe('1');
        expect(weatherCalls.length).toBe(callsBefore);

        // After 5 full days (865s): totalDays=5, todayKey=6, todayKey - lastWeatherDay = 5 >= 5 -> AUTO REFRESH!
        flags['TotalGameTimes'] = '865';
        rt.invokeHookSync('ui.getMainHudExtra', {}, () => ({}));
        await new Promise((r) => setTimeout(r, 20));
        expect(flags['lastWeatherDay']).toBe('6');
        expect(weatherCalls.length).toBeGreaterThan(callsBefore);

        // Days 6-9 (1556s -> totalDays=9, todayKey=10, delta=4 < 5): stays stable
        const callsAtDay5 = weatherCalls.length;
        flags['TotalGameTimes'] = '1556';
        rt.invokeHookSync('ui.getMainHudExtra', {}, () => ({}));
        await new Promise((r) => setTimeout(r, 20));
        expect(flags['lastWeatherDay']).toBe('6');
        expect(weatherCalls.length).toBe(callsAtDay5);

        // Day 10 (1729s -> totalDays=10, todayKey=11, delta=5 >= 5): refreshes again!
        flags['TotalGameTimes'] = '1729';
        rt.invokeHookSync('ui.getMainHudExtra', {}, () => ({}));
        await new Promise((r) => setTimeout(r, 20));
        expect(flags['lastWeatherDay']).toBe('11');
        expect(weatherCalls.length).toBeGreaterThan(callsAtDay5);
      }
    );
  });
});
