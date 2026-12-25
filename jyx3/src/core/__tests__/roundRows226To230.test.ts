import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildAnthropicRequestBody,
  buildOpenAiRequestBody,
  parseOpenAiResponse,
  resolveAnthropicEndpoints,
  resolveOpenAiEndpoints,
  type AiAttachment,
} from '../ai/aiChatProvider';
import {
  buildAiEditorSystemPrompt,
  executeAiEditorTool,
  type AiEditorAgentHost,
} from '../ai/aiEditorAgent';
import { AI_EDITOR_SKILLS } from '../ai/aiSkills';
import { applyAiModPatch } from '../mod/aiModPatch';
import { TEST_MOD } from './fixtures/testModFixture';
const createSampleMod = () => structuredClone(TEST_MOD);
import {
  applyExpAndLevelUp,
  createRoleInstance,
  evaluateOutOfBattleSupport,
  resolveSupportEffect,
} from '../presets/classicWuxia/roleLogic';
import { convertV1Archive, readV1Files } from '../save/v1Save';
import { buildSceneSurfaceHeightField } from '../../engine/pipeline/TerrainGrid';
import { CoreHookInvoker } from '../extensions/coreHookTypes';

function readGlbJson(filePath: string): Record<string, any> {
  const buf = fs.readFileSync(filePath);
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

describe('Round Rows 226–230 regression & feature tests', () => {
  it('Row 226: battle.calcSupportEffect runs with isEstimate and overrides medical heal amount', () => {
    const mod = createSampleMod();
    const healer = createRoleInstance(mod.characters[0]);
    const target = createRoleInstance(mod.characters[0]);
    healer.heal = 999;
    target.maxHp = 12000;
    target.hp = 500;
    target.hurt = 30;

    let capturedEstimate: boolean | undefined;
    const hooks = {
      hasHook: (name: string) => name === 'battle.calcSupportEffect',
      invokeHookSync: (_name: string, ctx: any) => {
        capturedEstimate = ctx.isEstimate;
        return { hp: 8000, hurt: -20, poison: 0, mp: 0, tili: 4, logs: ['YI_XIAN x4'] };
      },
    } as unknown as CoreHookInvoker;

    const evalRes = evaluateOutOfBattleSupport('heal', healer, target, mod, hooks, true, {
      isEstimate: true,
    });
    expect(capturedEstimate).toBe(true);
    expect(evalRes.usable).toBe(true);
    expect(evalRes.effect.hp).toBe(8000);

    const direct = resolveSupportEffect(
      { mode: 'heal', inBattle: true, caster: healer, target },
      { hp: 800, hurt: -10, poison: 0, mp: 0, tili: 4 },
      hooks
    );
    expect(direct.hp).toBe(8000);
    expect(direct.logs).toContain('YI_XIAN x4');
  });

  it('Row 226: battleEngine uses battle.calcSupportEffect (not rpg.calcSupportEffect) for AI use-poison', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/core/presets/classicWuxia/battleEngine.ts'),
      'utf8'
    );
    expect(src).not.toContain("hasHook('rpg.calcSupportEffect')");
    expect(src).toContain("hasHook('battle.calcSupportEffect')");
  });

  it('Row 226: jy_ry-v2 battle.ts registers battle.calcSupportEffect', () => {
    const p = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/scripts/rules/battle.ts');
    if (!fs.existsSync(p)) return;
    const src = fs.readFileSync(p, 'utf8');
    expect(src).toContain("sdk.hook('battle.calcSupportEffect'");
    expect(src).toContain("dc.get('GetSkillResult')");
  });

  it('Row 227: endpoint normalization handles bare origins, full paths, GLM, and Anthropic', () => {
    expect(resolveOpenAiEndpoints('https://api.minimaxi.com')).toEqual({
      baseUrl: 'https://api.minimaxi.com/v1',
      chatUrl: 'https://api.minimaxi.com/v1/chat/completions',
      modelsUrl: 'https://api.minimaxi.com/v1/models',
    });
    expect(resolveOpenAiEndpoints('https://api.minimaxi.com/v1/chat/completions')).toEqual({
      baseUrl: 'https://api.minimaxi.com/v1',
      chatUrl: 'https://api.minimaxi.com/v1/chat/completions',
      modelsUrl: 'https://api.minimaxi.com/v1/models',
    });
    expect(resolveOpenAiEndpoints('https://open.bigmodel.cn/api/paas/v4')).toEqual({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      chatUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      modelsUrl: 'https://open.bigmodel.cn/api/paas/v4/models',
    });
    expect(resolveAnthropicEndpoints('https://api.minimaxi.com/anthropic')).toEqual({
      baseUrl: 'https://api.minimaxi.com/anthropic/v1',
      chatUrl: 'https://api.minimaxi.com/anthropic/v1/messages',
      modelsUrl: 'https://api.minimaxi.com/anthropic/v1/models?limit=100',
    });
  });

  it('Row 227: parses MiniMax base_resp errors and encodes multimodal attachments', () => {
    expect(() =>
      parseOpenAiResponse({ base_resp: { status_code: 1004, status_msg: 'login fail' } })
    ).toThrow(/login fail/);

    const attachments: AiAttachment[] = [
      {
        id: 'att_ctx',
        kind: 'editor_context',
        contextType: 'scene',
        label: '当前场景',
        summary: 's1',
        content: '{"id":"s1"}',
      },
      {
        id: 'att_img',
        kind: 'image',
        name: 'shot.jpg',
        mimeType: 'image/jpeg',
        dataUrl: 'data:image/jpeg;base64,AAAA',
      },
    ];

    const oaBody = buildOpenAiRequestBody('gpt-5.5', {
      system: 'sys',
      messages: [{ role: 'user', content: 'check this', attachments }],
      tools: [],
    }) as { messages: Array<{ role: string; content: unknown }> };
    const oaUser = oaBody.messages[1].content as Array<Record<string, unknown>>;
    expect(Array.isArray(oaUser)).toBe(true);
    expect(oaUser[0].type).toBe('text');
    expect(String(oaUser[0].text)).toContain('<editor_context');
    expect(oaUser[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });

    const anBody = buildAnthropicRequestBody('claude', {
      system: 'sys',
      messages: [{ role: 'user', content: 'check this', attachments }],
      tools: [],
    }) as { messages: Array<{ role: string; content: Array<Record<string, unknown>> }> };
    expect(anBody.messages[0].content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' },
    });
  });

  it('Row 227: supports 6 built-in skills, partial/table/terrain/script-syntax patch ops, and asset tools', async () => {
    expect(AI_EDITOR_SKILLS.map((s) => s.id)).toEqual([
      'role_tuning',
      'table_edit',
      'dialogue_event',
      'scene_builder',
      'vfx_lighting',
      'ui_builder',
    ]);

    const mod = createSampleMod();
    const prompt = buildAiEditorSystemPrompt({ activeTab: 'scene' }, mod, 'vfx_lighting');
    expect(prompt.dynamic).toContain('Active Skill: 技能特效与场景光影 (vfx_lighting)');

    const badScript = applyAiModPatch(mod, {
      operations: [{ op: 'setScript', key: 'broken', code: 'export const x = {{{' }],
    });
    expect(badScript.ok).toBe(false);

    const charId = mod.characters[0].id;
    const origName = mod.characters[0].name;
    const sceneId = mod.scenes[0].id;
    const patched = applyAiModPatch(mod, {
      summary: 'test new ops',
      operations: [
        { op: 'patchCharacter', characterId: charId, patch: { attack: 123 } },
        {
          op: 'upsertCustomTable',
          table: {
            id: 'rep',
            name: '门派声望',
            fields: [{ key: 'score', label: '声望', type: 'number', required: false }],
            rows: [],
          },
        },
        { op: 'upsertCustomTableRow', tableId: 'rep', row: { id: 'shaolin', score: 50 } },
        {
          op: 'applyTerrainStamps',
          sceneId,
          stamps: [{ mode: 'raise', x: 0, z: 0, radius: 8, strength: 0.8, steps: 2 }],
        },
        { op: 'updateUiTerms', locale: 'zh-CN', uiTerms: { 银两: '铜钱' } },
      ],
    });
    expect(patched.ok).toBe(true);
    if (patched.ok) {
      expect(patched.mod.characters[0].name).toBe(origName);
      expect(patched.mod.characters[0].attack).toBe(123);
      expect(patched.mod.customTables?.[0].rows[0].score).toBe(50);
      expect(Object.keys(patched.mod.scenes[0].terrainEdits?.heightDeltas ?? {}).length).toBeGreaterThan(0);
      expect(patched.mod.uiTerms?.['zh-CN']?.['银两']).toBe('铜钱');
    }

    const host: AiEditorAgentHost = {
      getMod: () => mod,
      getEditorContext: () => ({ activeTab: 'scene' }),
      applyMod: () => {},
      listVfxPrefabs: async () => [{ id: 'frost_hit', name: '寒霜爆发', group: 'Ice', duration: 1.2 }],
      listBuiltinAssets: async () => [{ id: 'pavilion_01', name: '凉亭', category: 'prefab', url: '/x.glb' }],
    };
    const vfxRes = await executeAiEditorTool(host, { id: '1', name: 'list_vfx_prefabs', arguments: { query: 'frost' } });
    expect(vfxRes.isError).toBe(false);
    expect(vfxRes.output).toContain('frost_hit');

    const assetRes = await executeAiEditorTool(host, { id: '2', name: 'list_builtin_assets', arguments: { category: 'prefab' } });
    expect(assetRes.isError).toBe(false);
    expect(assetRes.output).toContain('pavilion_01');
  });

  it('Row 228: maxed manual still harmonizes mpType and missing crafting material emits log', () => {
    const mod = createSampleMod();
    const skillId = mod.skills[0].id;
    const role = createRoleInstance(mod.characters[0]);
    role.mpType = 'yin';
    role.skills = [{ skillId, level: 10, exp: 0 }];
    role.xiulianItemId = 'manual_harmony';
    role.expForItem = 500;
    role.expForMakeItem = 0;

    const modWithManual = structuredClone(mod);
    modWithManual.items.push(
      {
        id: 'manual_harmony',
        name: '北冥神功',
        iconId: '63',
        type: 'manual',
        price: 50,
        description: '',
        attack: 0,
        defence: 0,
        qinggong: 0,
        maxHp: 0,
        maxMp: 0,
        hpRestore: 0,
        mpRestore: 0,
        tiliRestore: 0,
        hurtRestore: 0,
        poisonRestore: 0,
        poisonAttack: 0,
        grantsZuoyouhubo: false,
        setsMpType: 'harmony',
        teachesSkillId: skillId,
        expNeeded: 120,
        consumable: false,
      },
      {
        id: 'manual_craft',
        name: '霹雳秘籍',
        iconId: '89',
        type: 'manual',
        price: 50,
        description: '',
        attack: 0,
        defence: 0,
        qinggong: 0,
        maxHp: 0,
        maxMp: 0,
        hpRestore: 0,
        mpRestore: 0,
        tiliRestore: 0,
        hurtRestore: 0,
        poisonRestore: 0,
        poisonAttack: 0,
        grantsZuoyouhubo: false,
        needMaterialId: 'mat_nitre',
        expForMakeItem: 20,
        makeItems: [{ itemId: mod.items[0].id, count: 10 }],
        expNeeded: 5000,
        consumable: false,
      },
      {
        id: 'mat_nitre',
        name: '硝石',
        iconId: '172',
        type: 'quest',
        price: 10,
        description: '',
        attack: 0,
        defence: 0,
        qinggong: 0,
        maxHp: 0,
        maxMp: 0,
        hpRestore: 0,
        mpRestore: 0,
        tiliRestore: 0,
        hurtRestore: 0,
        poisonRestore: 0,
        poisonAttack: 0,
        grantsZuoyouhubo: false,
        expNeeded: 0,
        consumable: false,
      }
    );

    const hRes = applyExpAndLevelUp(role, 200, modWithManual, []);
    expect(hRes.role.mpType).toBe('harmony');
    expect(hRes.role.xiulianItemId).toBeUndefined();
    expect(hRes.logs.some((l) => l.includes('内力已调和'))).toBe(true);

    const crafter = createRoleInstance(mod.characters[0]);
    crafter.iq = 100;
    crafter.xiulianItemId = 'manual_craft';
    crafter.expForItem = 0;
    crafter.expForMakeItem = 100;
    const cRes = applyExpAndLevelUp(crafter, 100, modWithManual, [{ itemId: 'mat_nitre', count: 3 }]);
    expect(cRes.craftedItems).toHaveLength(0);
    expect(cRes.logs.some((l) => l.includes('硝石') && l.includes('10'))).toBe(true);
  });

  it('Row 228: all 3 Scene 49 GLBs bind 蓝花 to Flowers_01 / 1610a3587a21.webp & Yanji scripts recover directly', () => {
    const glbs = [
      'public/assets/jyx2-3d/scenes/jyx2/49_yaowangzhuang.glb',
      'local-mods/jyx2-remake-workshop/assets/jyx2-3d/scenes/jyx2/49_yaowangzhuang.glb',
      'local-mods/jy_ry-v2/assets/scenes/49_yaowangzhuang.glb',
    ];
    for (const rel of glbs) {
      const full = path.resolve(process.cwd(), rel);
      if (!fs.existsSync(full)) continue;
      const g = readGlbJson(full);
      const node = g.nodes.find((n: any) => n.name === '蓝花');
      const matIdx = g.meshes[node.mesh].primitives[0].material;
      const mat = g.materials[matIdx];
      expect(mat.name).toBe('Flowers_01');
      const imgIdx = g.textures[mat.pbrMetallicRoughness.baseColorTexture.index].source;
      expect(g.images[imgIdx].uri).toContain('1610a3587a21.webp');
      const uvAccIdx = g.meshes[node.mesh].primitives[0].attributes.TEXCOORD_0;
      const uvBv = g.bufferViews[g.accessors[uvAccIdx].bufferView];
      expect(uvBv.extensions.EXT_meshopt_compression.byteLength).toBe(743);
    }

    const workshopDir = path.resolve(process.cwd(), 'local-mods/jyx2-remake-workshop/scripts/events');
    if (fs.existsSync(workshopDir)) {
      expect(fs.readFileSync(path.join(workshopDir, '24.ts'), 'utf8')).toContain('ctx.inTeam(1) ? 28 : 29');
      expect(fs.readFileSync(path.join(workshopDir, '26.ts'), 'utf8')).toContain('await runYanjiKill(ctx)');
      expect(fs.readFileSync(path.join(workshopDir, '29.ts'), 'utf8')).toContain('await runYanjiKill(ctx)');
    }
  });

  it('Row 229: buildSceneSurfaceHeightField bakes rocks/UnderRock/InstancedMesh & excludes foliage/NPC/hidden', () => {
    const root = new THREE.Group();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40, 2, 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial()
    );
    ground.name = 'Terrain';
    root.add(ground);

    const rock = new THREE.Mesh(
      new THREE.BoxGeometry(6, 6, 6),
      new THREE.MeshBasicMaterial()
    );
    rock.name = 'HugeRock_12';
    rock.position.set(0, 3, 0);
    root.add(rock);

    const underRock = new THREE.Mesh(
      new THREE.BoxGeometry(4, 2, 4),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: true, opacity: 1 })
    );
    underRock.name = 'UnderRock_1';
    underRock.position.set(10, 1, 0);
    root.add(underRock);

    const tree = new THREE.Mesh(
      new THREE.BoxGeometry(4, 10, 4),
      new THREE.MeshBasicMaterial()
    );
    tree.name = 'tree_01';
    tree.position.set(-10, 5, 0);
    root.add(tree);

    const npc = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), new THREE.MeshBasicMaterial());
    npc.name = 'HeroNpc';
    npc.userData.entityKind = 'npc';
    npc.position.set(-10, 2, 10);
    root.add(npc);

    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(4, 5, 4), new THREE.MeshBasicMaterial(), 1);
    inst.name = 'StaticInst_Stone';
    inst.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 2.5, 10));
    root.add(inst);

    const field = buildSceneSurfaceHeightField(root, { resolution: 64 });
    expect(field).not.toBeNull();
    const data = field!.texture.image.data as Uint16Array;
    const sampleY = (wx: number, wz: number) => {
      const u = (wx - field!.rect.x) * field!.rect.z;
      const v = (wz - field!.rect.y) * field!.rect.w;
      const ix = Math.max(0, Math.min(63, Math.floor(u * 64)));
      const iz = Math.max(0, Math.min(63, Math.floor(v * 64)));
      return THREE.DataUtils.fromHalfFloat(data[iz * 64 + ix]) + field!.base.x;
    };

    expect(sampleY(0, 0)).toBeGreaterThan(5.5); // HugeRock top = 6
    expect(sampleY(10, 0)).toBeGreaterThan(1.5); // UnderRock top = 2 (transparent+depthWrite kept!)
    expect(sampleY(0, 10)).toBeGreaterThan(4.5); // Instanced stone top = 5
    expect(sampleY(-10, 0)).toBeLessThan(0.5); // tree excluded
    expect(sampleY(-10, 10)).toBeLessThan(0.5); // npc excluded
    field!.dispose();
  });

  it('Row 230: v1Save decodes SceneFlag/SceneObj and xxmV1Import migrates flags/exp/files', () => {
    const mod = createSampleMod();
    mod.scenes[0].id = '0';
    const archiveJson = JSON.stringify({
      RuntimeVersion: { value: 2 },
      ModArchiveVersion: { value: 1 },
      GameRuntimeData: {
        value: {
          TeamId: [mod.characters[0].id],
          AllRoles: {
            [mod.characters[0].id]: {
              Level: 5,
              Exp: 5000,
              Hp: 100,
              MaxHp: 100,
              Mp: 50,
              MaxMp: 50,
              Attack: 50,
              Defence: 20,
              Qinggong: 20,
              IQ: 50,
            },
          },
          Items: {},
          KeyValues: {
            'CustomerFlag_SceneFlag:0@Level': '12',
            'CustomerFlag_SceneObj:0@NPC/Beichou': '1',
          },
          SubMapData: { MapId: 0, CurrentPos: { x: 0, y: 0, z: 0 }, CurrentOri: { x: 0, y: 0, z: 0, w: 1 } },
        },
      },
    });
    const summaryJson = JSON.stringify({ modId: { value: 'jyx2_rogue_lite' }, summary: { value: 'Lv5 run' } });
    const bundle = readV1Files([
      { name: 'archive_0.dat', text: archiveJson, modifiedAt: '2026-12-25T00:00:00Z' },
      { name: 'archive_summary_0.dat', text: summaryJson, modifiedAt: '2026-12-25T00:00:00Z' },
    ]);
    expect(bundle.archives[0].modId).toBe('jyx2_rogue_lite');
    const converted = convertV1Archive(mod, bundle.archives[0], 'slot_1');
    expect(converted).not.toBeNull();
    expect(converted!.flags['Level']).toBe(12);
    expect(converted!.sceneObjectStates?.['0:NPC/Beichou']).toBe(true);

    const manifestPath = path.resolve(process.cwd(), 'local-mods/xiaoxiami-chuang-jianghu/mod.manifest.json');
    if (fs.existsSync(manifestPath)) {
      const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      expect(mf.jyx2Meta.v1SaveIds).toContain('jyx2_rogue_lite');
    }
  });
});
