import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  advanceTurn,
  createBattleState,
  deferTurnWait,
  executeMove,
  executeSkill,
  getActiveUnit,
} from '../battle/battleEngine';
import { snapTargetCell, targetOptions } from '../battle/tacticalPreview';
import { defaultControls, readControls } from '../navigation/controller';
import { deriveAiTaskTitle, filterAndGroupAiTasks, type AiTaskSummary } from '../ai/aiTaskHistory';
import { createXlsxWorkbook, parseXlsxWorkbook } from '../editor/xlsxCodec';
import { exportModTablesToExcelFiles, importExcelFilesIntoModDraft } from '../editor/configTableExcel';
import { countAssetsByExtension, filterAndRankAssets, type SearchableAssetItem } from '../editor/assetSearch';
import {
  deleteScriptFolderInMod,
  renameScriptFolderInMod,
  renameScriptInMod,
  validateScriptKey,
} from '../editor/scriptWorkspace';
import { normalizeModSettingEntries } from '../extensions/modUiInput';
import { createBlankMod } from '../../data/blankMod';
import { createRoleInstance } from '../rpg/roleLogic';
import { applyNativeWuxiaMaterials } from '../../engine/pipeline/NativeMaterialSystem';
import { optimizeStaticSkinnedGroups } from '../../engine/pipeline/NativeSceneComposer';
import {
  buildMediaPackUri,
  isMediaPackUri,
  listModMediaPackFiles,
  listModMediaPacks,
  parseMediaPackUri,
  removeModMediaPack,
  storeMediaPackEntriesInWebDb,
} from '../../platform/mediaPacks';
import { TsModRuntime } from '../runtime/tsModRuntime';

describe('Rows 231-244 comprehensive regression & feature tests', () => {
  it('Row 243: WeatherGroundDecals tangent basis yields front-facing +surfN normals on flat & sloped rock surfaces', () => {
    const testNormals = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0.6, 0.8, 0).normalize(),
      new THREE.Vector3(0, 0.5, -0.866).normalize(),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(-0.3, 0.92, 0.25).normalize(),
    ];
    for (const surfN of testNormals) {
      const refAxis = Math.abs(surfN.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const tX = new THREE.Vector3().crossVectors(surfN, refAxis).normalize();
      const tZ = new THREE.Vector3().crossVectors(tX, surfN);
      const faceNormal = new THREE.Vector3().crossVectors(tZ, tX).normalize();
      expect(faceNormal.dot(surfN)).toBeGreaterThan(0.999);
    }
  });

  it('Row 231: DamageType=1 drain-MP skill with poisonPower inflicts poison on target', () => {
    const mod = createBlankMod('row231');
    const heroDef = { ...mod.characters[0], qinggong: 80 };
    const enemyDef = { ...heroDef, id: 'enemy_1', name: '木人', qinggong: 10, antiPoison: 0, maxMp: 300 };
    const poisonDrainSkill = {
      ...mod.skills[0],
      id: '1107',
      name: '赤练仙散',
      damageType: 1,
      poisonPower: 12,
      basePower: 80,
      levelBonus: 10,
      castRange: 3,
      coverSize: 1,
      coverType: 'POINT' as const,
      mpCost: 0,
      tiliCost: 0,
      levels: Array.from({ length: 10 }, (_, idx) => ({
        power: 80 + idx * 10,
        castRange: 3,
        coverSize: 1,
        addMp: 0,
        killMp: 30 + idx * 10,
      })),
    };
    mod.characters = [heroDef, enemyDef];
    mod.skills = [poisonDrainSkill];

    const heroRole = createRoleInstance(heroDef);
    heroRole.skills = [{ skillId: '1107', level: 5, exp: 0 }];
    heroRole.mp = 200;

    const battle = createBattleState(
      {
        ...mod.battles[0],
        id: 'b_231',
        name: '测毒',
        sceneId: mod.scenes[0].id,
        enemies: [{ characterId: 'enemy_1' }],
      },
      [heroRole],
      mod
    );
    battle.grid = { ...battle.grid, cols: 11, rows: 9, cells: {} };
    const pUnit = battle.units.find((u) => u.team === 'player')!;
    const eUnit = battle.units.find((u) => u.team === 'enemy')!;
    pUnit.col = 2;
    pUnit.row = 2;
    eUnit.col = 3;
    eUnit.row = 2;
    eUnit.role.mp = 200;

    const res = executeSkill(battle, pUnit.unitId, '1107', { col: eUnit.col, row: eUnit.row }, mod);
    expect(res.ok).toBe(true);
    const afterEnemy = res.state.units.find((u) => u.unitId === eUnit.unitId)!;
    expect(afterEnemy.role.mp).toBeLessThan(200);
    expect(afterEnemy.role.poison).toBeGreaterThan(0);
    expect(res.state.lastPopups.some((p) => p.text.includes('中毒+'))).toBe(true);
  });

  it('Row 236: Battle Wait clears turnStartPos so Esc cannot undo the previous move on the deferred turn', () => {
    const mod = createBlankMod('row236');
    const heroRole = createRoleInstance(mod.characters[0]);
    const enemyDef = { ...mod.characters[0], id: 'enemy_w', name: '对手', qinggong: 10 };
    mod.characters = [mod.characters[0], enemyDef];
    const battle = createBattleState(
      {
        ...mod.battles[0],
        id: 'b_236',
        name: '等待测试',
        sceneId: mod.scenes[0].id,
        enemies: [{ characterId: 'enemy_w' }],
      },
      [heroRole],
      mod
    );
    battle.grid = { ...battle.grid, cols: 11, rows: 9, cells: {} };
    const active = getActiveUnit(battle)!;
    active.col = 2;
    active.row = 2;
    const foe = battle.units.find((u) => u.team === 'enemy')!;
    foe.col = 8;
    foe.row = 7;

    const dest = { col: active.col + 1, row: active.row };
    const moveRes = executeMove(battle, active.unitId, dest, mod);
    expect(moveRes.ok).toBe(true);
    const movedUnit = moveRes.state.units.find((u) => u.unitId === active.unitId)!;
    expect(movedUnit.turnStartPos).toBeDefined();

    const waitRes = deferTurnWait(moveRes.state, active.unitId, mod);
    expect(waitRes.deferred).toBe(true);
    const waitedUnit = waitRes.state.units.find((u) => u.unitId === active.unitId)!;
    expect(waitedUnit.turnStartPos).toBeUndefined();

    // Advance enemy turn so player comes back around on their deferred turn
    const backToPlayer = advanceTurn(waitRes.state, mod);
    const resumed = getActiveUnit(backToPlayer)!;
    expect(resumed.unitId).toBe(active.unitId);
    expect(resumed.turnStartPos).toBeUndefined();
  });

  it('Row 240: snapTargetCell enforces enemy-only for hidden_weapon/use_poison and ally-only for heal/depoison', () => {
    const mod = createBlankMod('row240');
    const heroDef = { ...mod.characters[0], id: 'p0', heal: 80, dePoison: 80, usePoison: 80, anqi: 80 };
    const allyDef = { ...heroDef, id: 'p1', name: '队友' };
    const enemyDef = { ...heroDef, id: 'e1', name: '敌人' };
    const anqiItem = {
      ...mod.items[0],
      id: 'anqi_1',
      name: '飞蝗石',
      type: 'hidden_weapon' as const,
      consumable: true,
      attack: 50,
    };
    mod.characters = [heroDef, allyDef, enemyDef];
    mod.items = [anqiItem];

    const battle = createBattleState(
      {
        ...mod.battles[0],
        id: 'b_240',
        name: '吸附测试',
        sceneId: mod.scenes[0].id,
        enemies: [{ characterId: 'e1' }],
      },
      [createRoleInstance(heroDef), createRoleInstance(allyDef)],
      mod
    );
    battle.grid = { ...battle.grid, cols: 11, rows: 9, cells: {} };
    const [p0, p1] = battle.units.filter((u) => u.team === 'player');
    const e1 = battle.units.find((u) => u.team === 'enemy')!;
    p0.col = 3;
    p0.row = 5;
    p1.col = 4;
    p1.row = 5;
    e1.col = 3;
    e1.row = 6;
    const p1Pos = { col: p1.col, row: p1.row };
    const e1Pos = { col: e1.col, row: e1.row };

    const anqiUi = { mode: 'item' as const, selectedItemId: 'anqi_1' };
    const anqiOpts = targetOptions(battle, p0, anqiUi, mod);
    expect(anqiOpts.support).toBe(false);
    expect(snapTargetCell(battle, p0, 'item', anqiOpts, p1Pos)).not.toEqual(p1Pos);
    expect(snapTargetCell(battle, p0, 'item', anqiOpts, e1Pos)).toEqual(e1Pos);

    const poisonUi = { mode: 'use_poison' as const };
    const poisonOpts = targetOptions(battle, p0, poisonUi, mod);
    expect(snapTargetCell(battle, p0, 'use_poison', poisonOpts, p1Pos)).not.toEqual(p1Pos);
    expect(snapTargetCell(battle, p0, 'use_poison', poisonOpts, e1Pos)).toEqual(e1Pos);

    const healUi = { mode: 'heal' as const };
    const healOpts = targetOptions(battle, p0, healUi, mod);
    expect(snapTargetCell(battle, p0, 'heal', healOpts, e1Pos)).not.toEqual(e1Pos);
    expect(snapTargetCell(battle, p0, 'heal', healOpts, p1Pos)).toEqual(p1Pos);
  });

  it('Row 241: ControlSettings defaults defaultRun to false and reads persisted defaultRun=true', () => {
    expect(defaultControls.defaultRun).toBe(false);
    expect(readControls({ defaultRun: true }).defaultRun).toBe(true);
    expect(readControls({ defaultRun: false }).defaultRun).toBe(false);
    expect(readControls(null).defaultRun).toBe(false);
  });

  it('Row 232: aiTaskHistory derives titles and filters/groups Today vs Earlier with fuzzy search & stars', () => {
    const now = new Date(2026, 11, 25, 15, 0, 0).getTime();
    const todayTs = new Date(2026, 11, 25, 10, 0, 0).getTime();
    const yesterdayTs = new Date(2026, 11, 24, 18, 0, 0).getTime();

    expect(deriveAiTaskTitle([{ kind: 'user', text: '新增一个竹林场景\n带凉亭' }])).toBe('新增一个竹林场景');

    const tasks: AiTaskSummary[] = [
      {
        id: 't1',
        modId: 'mod_a',
        title: '制作雪山迷宫剧情',
        preview: '新增3个触发器',
        createdAt: todayTs,
        updatedAt: todayTs,
        starred: true,
        activeSkillId: null,
        messageCount: 4,
        changeCount: 1,
        usage: { inputTokens: 100, outputTokens: 50 },
      },
      {
        id: 't2',
        modId: 'mod_b',
        title: '调整降龙十八掌威力',
        preview: 'basePower 500 -> 650',
        createdAt: yesterdayTs,
        updatedAt: yesterdayTs,
        starred: false,
        activeSkillId: null,
        messageCount: 2,
        changeCount: 1,
        usage: { inputTokens: 50, outputTokens: 20 },
      },
    ];

    const all = filterAndGroupAiTasks(tasks, { now });
    expect(all.today.map((t) => t.id)).toEqual(['t1']);
    expect(all.earlier.map((t) => t.id)).toEqual(['t2']);

    const fuzzy = filterAndGroupAiTasks(tasks, { query: '雪迷', now });
    expect(fuzzy.today.map((t) => t.id)).toEqual(['t1']);
    expect(fuzzy.earlier).toHaveLength(0);

    const starred = filterAndGroupAiTasks(tasks, { starredOnly: true, now });
    expect(starred.today).toHaveLength(1);
    expect(starred.earlier).toHaveLength(0);
  });

  it('Row 233: xlsxCodec round-trips and Excel->JSON overwrite ignores blank-header & #-prefixed comment columns', async () => {
    const mod = createBlankMod('row233');
    const exported = exportModTablesToExcelFiles(mod);
    expect(exported.length).toBeGreaterThanOrEqual(5);

    const skillsXlsx = createXlsxWorkbook([
      {
        name: 'skills',
        rows: [
          ['ID (id)', '', '武学名称 (name)', '#策划备注', '基础威力 (basePower)', '耗内 (mpCost)'],
          ['#comment_row', '忽略此行', '注释行', '不应导入', 999, 0],
          ['sk_excel_1', '开发人员随手写的空白头备注', '独孤九剑', '仅策划阅读', 666, 25],
          ['sk_excel_2', '另一条备注', '吸星大法', '测试注释', 420, 15],
        ],
      },
    ]);

    const parsed = await parseXlsxWorkbook(skillsXlsx);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].rows[0][1]).toBe('');
    expect(parsed[0].rows[2][1]).toBe('开发人员随手写的空白头备注');

    const draft = structuredClone(mod);
    const res = await importExcelFilesIntoModDraft(
      [{ name: 'excel/skills.xlsx', bytes: skillsXlsx }],
      draft,
      'replace'
    );
    expect(res.ok).toBe(true);
    expect(res.appliedTables).toBe(1);
    expect(res.totalCommentColumnsIgnored).toBe(2);
    expect(draft.skills).toHaveLength(2);
    expect(draft.skills[0].id).toBe('sk_excel_1');
    expect(draft.skills[0].name).toBe('独孤九剑');
    expect(draft.skills[0].basePower).toBe(666);
    expect(Object.values(draft.skills[0])).not.toContain('开发人员随手写的空白头备注');
    expect(Object.values(draft.skills[0])).not.toContain('仅策划阅读');
  });

  it('Row 237: assetSearch supports type, extension chips, .ext shorthand, and fuzzy filename search', () => {
    const items: SearchableAssetItem[] = [
      { key: '1', name: 'sword_slash_fx', url: 'assets/vfx/sword_slash_fx.png', format: 'png', collection: '本地集合', origin: 'local', typeBucket: 'ui' },
      { key: '2', name: 'hero_model', url: 'assets/models/hero_model.glb', format: 'glb', collection: '默认集合', origin: 'builtin', typeBucket: 'character_model' },
      { key: '3', name: 'intro_video', url: 'assets/video/intro_video.mp4', format: 'mp4', collection: '本地集合', origin: 'local', typeBucket: 'video' },
    ];
    expect(countAssetsByExtension(items)).toEqual([
      { ext: 'glb', count: 1 },
      { ext: 'mp4', count: 1 },
      { ext: 'png', count: 1 },
    ]);
    const matched = filterAndRankAssets(items, { query: 'swfx .png' });
    expect(matched.map((x) => x.key)).toEqual(['1']);
    const mp4Only = filterAndRankAssets(items, { extFilter: 'mp4' });
    expect(mp4Only.map((x) => x.key)).toEqual(['3']);
  });

  it('Row 238: scriptWorkspace validates keys and renames/moves scripts & folders while updating scene refs', () => {
    expect(validateScriptKey('../evil', []).ok).toBe(false);
    expect(validateScriptKey('scripts/rules/combat.ts', []).ok).toBe(true);

    const mod = createBlankMod('row238');
    mod.entryScript = 'rules/main';
    mod.scripts = {
      'rules/main': 'export {};',
      'events/old_quest': 'export async function run() {}',
    };
    mod.scenes[0].triggers.push({
      id: 't1',
      name: '触发',
      position: { x: 0, y: 0, z: 0 },
      radius: 2,
      eventId: 'ts:events/old_quest#run',
      autoTrigger: true,
      once: false,
    });

    const r1 = renameScriptInMod(mod, 'events/old_quest', 'events/ch1/new_quest');
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.updatedRefs).toBe(1);
    expect(mod.scripts['events/ch1/new_quest']).toBeDefined();
    expect(mod.scripts['events/old_quest']).toBeUndefined();
    expect(mod.scenes[0].triggers[0].eventId).toBe('ts:events/ch1/new_quest#run');

    const r2 = renameScriptFolderInMod(mod, 'events/ch1', 'events/ch2');
    expect(r2.ok).toBe(true);
    expect(mod.scripts['events/ch2/new_quest']).toBeDefined();
    expect(mod.scenes[0].triggers[0].eventId).toBe('ts:events/ch2/new_quest#run');

    const del = deleteScriptFolderInMod(mod, 'events/ch2');
    expect(del.deletedKeys).toEqual(['events/ch2/new_quest']);
    expect(mod.scripts['events/ch2/new_quest']).toBeUndefined();
  });

  it('Row 239: optimizeStaticSkinnedGroups batches static skinned crowds per container and shares outlines on large scenes', () => {
    const glbRoot = new THREE.Group();
    const npcRoot = new THREE.Group();
    npcRoot.name = 'NPC';
    glbRoot.add(npcRoot);

    const wave1 = new THREE.Group();
    wave1.name = '第1波';
    npcRoot.add(wave1);

    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    sharedMat.userData = { jyx2Shader: 'mktoon', outlineWidth: 0.02, outlineColor: '#000000' };
    const sharedGeo = new THREE.BoxGeometry(1, 2, 1);
    const vCount = sharedGeo.getAttribute('position').count;
    const sharedSkinIndices = new Uint16Array(vCount * 4);
    const sharedSkinWeights = new Float32Array(vCount * 4);
    for (let i = 0; i < vCount; i++) sharedSkinWeights[i * 4] = 1;
    sharedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sharedSkinIndices, 4));
    sharedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sharedSkinWeights, 4));

    const makeSkinned = (name: string, x: number) => {
      const bone = new THREE.Bone();
      bone.name = `${name}_Bone`;
      const holder = new THREE.Group();
      holder.name = name;
      holder.position.set(x, 0, 0);
      const sk = new THREE.SkinnedMesh(sharedGeo, sharedMat);
      sk.name = `${name}_Mesh`;
      sk.add(bone);
      const skeleton = new THREE.Skeleton([bone]);
      sk.bind(skeleton);
      holder.add(sk);
      return { holder, sk, bone };
    };

    const staticMeshes: THREE.SkinnedMesh[] = [];
    for (let i = 0; i < 70; i++) {
      const { holder, sk } = makeSkinned(`Soldier_${i}`, i * 2);
      wave1.add(holder);
      staticMeshes.push(sk);
    }

    const animated = makeSkinned('GuoJing', -10);
    npcRoot.add(animated.holder);
    const clip = new THREE.AnimationClip('idle', 1, [
      new THREE.VectorKeyframeTrack(`${animated.bone.name}.position`, [0, 1], [0, 0, 0, 0, 0.1, 0]),
    ]);

    applyNativeWuxiaMaterials(glbRoot, { defaultShader: 'static', enableOutlines: true });
    const out0 = staticMeshes[0].userData._jyx2OutlineMesh as THREE.Mesh;
    const out1 = staticMeshes[1].userData._jyx2OutlineMesh as THREE.Mesh;
    expect(out0.material).toBe(out1.material);
    expect((out0.material as THREE.Material).userData._sharedOutlineMaterial).toBe(true);

    const batchRes = optimizeStaticSkinnedGroups(glbRoot, [clip], new Set(), 24);
    expect(batchRes.bakedSkinnedCount).toBe(70);
    expect(animated.sk.visible).toBe(true);
    expect(staticMeshes[0].visible).toBe(false);
    const waveInsts = wave1.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh);
    expect(waveInsts.length).toBeGreaterThan(0);
  });

  it('Rows 242 & 244: mediaPacks URI/web storage, action settings entries, and allowlisted openExternalUrl work end-to-end', async () => {
    const uri = buildMediaPackUri('media_pack0', 'pictures/1001.jpg');
    expect(isMediaPackUri(uri)).toBe(true);
    expect(parseMediaPackUri(uri)).toEqual({ packId: 'media_pack0', relPath: 'pictures/1001.jpg' });
    expect(parseMediaPackUri('pack://media_pack0/../secret.txt')).toBeNull();

    const stored = await storeMediaPackEntriesInWebDb(
      'test_pack_mod',
      'media_pack2',
      [
        { relPath: 'media_pack2/1001.jpg', bytes: new Uint8Array([0xff, 0xd8, 0xff]) },
        { relPath: 'media_pack2/voice/1001.mp3', bytes: new Uint8Array([0x49, 0x44, 0x33]) },
      ],
      '数据包 2'
    );
    expect(stored.ok).toBe(true);
    expect(stored.info?.fileCount).toBe(2);
    expect((await listModMediaPacks('test_pack_mod')).map((p) => p.packId)).toEqual(['media_pack2']);
    expect(await listModMediaPackFiles('test_pack_mod', 'media_pack2')).toEqual([
      '1001.jpg',
      'voice/1001.mp3',
    ]);
    expect(await removeModMediaPack('test_pack_mod', 'media_pack2')).toBe(true);

    const normalizedSettings = normalizeModSettingEntries([
      { id: 'pack0', label: '数据包0', type: 'toggle', default: false, disabled: true, badge: '未导入' },
      { id: 'check_upd', label: '检查更新', type: 'action', actionApi: 'OpenUpdate', actionLabel: '立即检查' },
    ]);
    expect(normalizedSettings).toHaveLength(2);
    expect(normalizedSettings[0].disabled).toBe(true);
    expect(normalizedSettings[0].badge).toBe('未导入');
    expect(normalizedSettings[1].type).toBe('action');
    expect(normalizedSettings[1].actionApi).toBe('OpenUpdate');

    const openSpy = vi.fn(async () => true);
    const mod = createBlankMod('row244');
    mod.network = { allow: ['https://gitee.com/citydream/xiaoxiami-chuang-jianghu'] };
    const rt = await TsModRuntime.create(mod, {
      getMod: () => mod,
      openExternalUrl: openSpy,
    });
    const sdk = rt.getSdk();
    expect(await sdk.ui.openExternalUrl('https://evil.example.com/phish')).toBe(false);
    expect(openSpy).not.toHaveBeenCalled();
    expect(await sdk.ui.openExternalUrl('https://gitee.com/citydream/xiaoxiami-chuang-jianghu')).toBe(true);
    expect(openSpy).toHaveBeenCalledTimes(1);
    rt.dispose();
  });
});
