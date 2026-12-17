import { describe, expect, it } from 'vitest';
import {
  applyAiModPatch,
  buildAiPromptPackage,
  extractJsonPayload,
} from '../mod/aiModPatch';
import { createBlankMod } from '../../data/blankMod';
import { TEST_MOD } from './fixtures/testModFixture';

describe('Structured AI MOD Patch Engine', () => {
  it('extracts JSON from raw strings, markdown fences, and prose wrappers', () => {
    const raw = extractJsonPayload('{"summary":"ok","operations":[]}');
    expect(raw.ok).toBe(true);

    const fenced = extractJsonPayload(
      'Here is the patch:\n```json\n{\n  "summary": "chest",\n  "operations": []\n}\n```\nEnjoy!'
    );
    expect(fenced.ok).toBe(true);
    if (fenced.ok) {
      expect((fenced.data as { summary: string }).summary).toBe('chest');
    }

    const prose = extractJsonPayload('Result => {"a":1,"b":{"c":2}} <= end');
    expect(prose.ok).toBe(true);
    if (prose.ok) {
      expect((prose.data as { b: { c: number } }).b.c).toBe(2);
    }
  });

  it('applies full AiModPatch operations cleanly without mutating the base MOD', () => {
    const base = createBlankMod();
    const baseSnapshot = JSON.stringify(base);

    const patch = {
      summary: '扩充初始场景并新增绝学与商铺',
      operations: [
        {
          op: 'updateMeta',
          meta: { name: 'AI 魔改武侠传', version: '1.1.0' },
        },
        {
          op: 'patchScene',
          sceneId: 'scene_start',
          patch: { theme: 'bamboo', name: '翠竹山谷' },
        },
        {
          op: 'upsertSkill',
          skill: {
            id: 'ai_sword_wave',
            name: '太虚剑意',
            category: 'yujian',
            coverType: 'CROSS',
            castRange: 3,
            coverSize: 2,
            mpCost: 15,
            tiliCost: 4,
            basePower: 160,
            levelBonus: 30,
            poisonPower: 0,
            healPower: 0,
            detoxPower: 0,
            vfxStyle: 'sword_rain',
            description: 'AI 创制剑诀',
          },
        },
        {
          op: 'upsertItem',
          item: {
            id: 'manual_taixu',
            name: '太虚剑谱',
            iconId: 'scroll',
            type: 'manual',
            price: 300,
            description: '可习得太虚剑意',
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
            teachesSkillId: 'ai_sword_wave',
            expNeeded: 100,
            consumable: false,
          },
        },
        {
          op: 'upsertCharacter',
          character: {
            ...base.characters[0],
            id: 'npc_sword_master',
            name: '清风道长',
            title: '剑宗前辈',
            modelStyle: 'elder',
            skills: [{ skillId: 'ai_sword_wave', level: 2 }],
          },
        },
        {
          op: 'upsertShop',
          shop: {
            id: 'shop_valley',
            name: '山谷杂货铺',
            keeperName: '货郎',
            items: [{ itemId: 'jinchuang_pill', price: 25, stock: -1 }],
          },
        },
        {
          op: 'upsertBattle',
          battle: {
            id: 'battle_valley_boss',
            name: '竹林切磋',
            sceneId: 'scene_start',
            bgmId: '5',
            canRetreat: true,
            maxPartySize: 4,
            enemies: [{ characterId: 'npc_sword_master' }],
            rewardExp: 200,
            rewardSilver: 120,
            rewardItems: [{ itemId: 'manual_taixu', count: 1 }],
          },
        },
        {
          op: 'upsertEvent',
          event: {
            id: 'ev_sword_gift',
            name: '赠剑传艺',
            description: '清风道长赠与剑谱',
            nodes: [
              {
                id: 'n1',
                type: 'start',
                position: { x: 80, y: 120 },
                data: {},
                next: 'n2',
                outputs: {},
              },
              {
                id: 'n2',
                type: 'addItem',
                position: { x: 300, y: 120 },
                data: { itemId: 'manual_taixu', count: 1 },
                outputs: {},
              },
            ],
          },
        },
        {
          op: 'upsertProp',
          sceneId: 'scene_start',
          prop: {
            id: 'prop_pavilion_ai',
            name: '听竹亭',
            kind: 'pavilion',
            position: { x: -4, y: 0, z: -4 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
        },
        {
          op: 'upsertNpc',
          sceneId: 'scene_start',
          npc: {
            id: 'npc_master_1',
            characterId: 'npc_sword_master',
            displayName: '清风道长',
            position: { x: -2, y: 0, z: 1 },
            rotY: 0,
            eventId: 'ev_sword_gift',
            interactRadius: 2.8,
            hiddenByDefault: false,
          },
        },
        {
          op: 'upsertChest',
          sceneId: 'scene_start',
          chest: {
            id: 'chest_bamboo_1',
            name: '青竹宝匣',
            position: { x: 4, y: 0, z: -2 },
            rotY: 0,
            silver: 250,
            items: [{ itemId: 'manual_taixu', count: 1 }],
          },
        },
        {
          op: 'upsertPortal',
          sceneId: 'scene_start',
          portal: {
            id: 'portal_loop',
            label: '谷口回廊',
            position: { x: 0, y: 0, z: 14 },
            radius: 2.5,
            targetSceneId: 'scene_start',
          },
        },
        {
          op: 'upsertTrigger',
          sceneId: 'scene_start',
          trigger: {
            id: 'trig_welcome',
            name: '竹林提示',
            position: { x: 0, y: 0, z: 4 },
            radius: 3,
            eventId: 'ev_sword_gift',
            once: true,
            autoTrigger: true,
          },
        },
        {
          op: 'setBattleGridCells',
          sceneId: 'scene_start',
          cells: { '3,3': 'blocked', '1,4': 'player_spawn' },
        },
        {
          op: 'setScript',
          key: 'events/888',
          code: "import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.talk(0, '太虚剑意', 'talkname0', 1); }",
        },
      ],
    };

    const res = applyAiModPatch(base, patch);
    expect(JSON.stringify(base)).toBe(baseSnapshot); // immutable base
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.operationsApplied).toBe(15);
      expect(res.validation.valid).toBe(true);
      expect(res.mod.meta.name).toBe('AI 魔改武侠传');
      const sc = res.mod.scenes[0];
      expect(sc.name).toBe('翠竹山谷');
      expect(sc.theme).toBe('bamboo');
      expect(sc.chests.some((c) => c.id === 'chest_bamboo_1')).toBe(true);
      expect(sc.npcs.some((n) => n.id === 'npc_master_1')).toBe(true);
      expect(sc.props.some((p) => p.id === 'prop_pavilion_ai')).toBe(true);
      expect(sc.battleGrid.cells['3,3']).toBe('blocked');
      expect(res.mod.scripts?.['events/888']).toContain('太虚剑意');
    }
  });

  it('auto-wraps single SceneDef or EventGraph and flags broken foreign keys during dry-run', () => {
    const base = createBlankMod();
    const singleEventRes = applyAiModPatch(base, {
      id: 'ev_solo',
      name: '单独事件',
      description: '',
      nodes: [
        {
          id: 's',
          type: 'start',
          position: { x: 50, y: 50 },
          data: {},
          next: 'bad_add',
          outputs: {},
        },
        {
          id: 'bad_add',
          type: 'addItem',
          position: { x: 250, y: 50 },
          data: { itemId: 'nonexistent_item', count: 1 },
          outputs: {},
        },
      ],
    });
    expect(singleEventRes.ok).toBe(true);
    if (singleEventRes.ok) {
      expect(singleEventRes.validation.valid).toBe(false);
      expect(
        singleEventRes.validation.errors.some((e) => e.message.includes('nonexistent_item'))
      ).toBe(true);
    }
  });

  it('builds prompt package containing live scene JSON and entity context', () => {
    const pkg = buildAiPromptPackage(TEST_MOD, {
      userRequest: '在青云村放置一口宝箱',
      focusSceneId: 'qingyun_village',
      focusScope: 'scene',
    });
    expect(pkg.systemPrompt).toContain('AiModPatch');
    expect(pkg.userPrompt).toContain('qingyun_village');
    expect(pkg.userPrompt).toContain('在青云村放置一口宝箱');
    expect(pkg.fullPrompt).toContain('pavilion');
  });
});
