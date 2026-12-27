import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  isHiddenNpcEventOverrideActive,
  setSceneObjectVisible,
} from '../rpg/sceneObjects';
import { WuxiaEngine } from '../../engine/WuxiaEngine';
import { deserializeProjectFilesToMod } from '../mod/modProjectFormat';
import { readProjectFromDisk } from '../../../scripts/localWorkspaceServer';
import { TsModRuntime } from '../runtime/tsModRuntime';
import type { ModPackage } from '../schema/modSchema';

const isValidEventId = (id?: string): boolean => {
  if (!id) return false;
  const trimmed = id.trim();
  return Boolean(trimmed && trimmed !== '-1' && trimmed !== 'lua:-1' && trimmed !== '0');
};

describe('Row 267: hidden targetNode NPC event overrides & interact proxy picking', () => {
  it('keeps an event slot active when ReplaceSceneObject hid the visual node and ModifyEvent assigned a new script', () => {
    const mod = {
      scenes: [
        {
          id: '33',
          npcs: [
            {
              id: 'npc_33_2_4',
              eventIndex: 2,
              hiddenByDefault: false,
              targetNodePaths: ['Level/NPC/miejueshitai'],
            },
          ],
        },
      ],
    } as unknown as Pick<ModPackage, 'scenes'>;

    // 110701 hides miejueshitai via jyx2_ReplaceSceneObject("33", "NPC/miejueshitai", "")
    const afterHide = setSceneObjectVisible(
      mod,
      { hiddenEntities: [], sceneObjectStates: {} },
      '33',
      'NPC/miejueshitai',
      false
    );
    expect(afterHide.hiddenEntities).toContain('npc_33_2_4');
    expect(afterHide.sceneObjectStates['33:NPC/miejueshitai']).toBe(false);

    // Even though hiddenEntities contains npc_33_2_4, sceneStateVal === false marks it as a
    // ReplaceSceneObject visual hide rather than an explicit entity-level hide, so ModifyEvent stays usable.
    expect(
      isHiddenNpcEventOverrideActive({
        npcId: 'npc_33_2_4',
        sceneStateVal: false,
        hiddenEntities: new Set(afterHide.hiddenEntities),
        override: { interactiveEventId: 'lua:330202', useItemEventId: '-1', enterEventId: '-1' },
        isValidEventId,
      })
    ).toBe(true);
  });

  it('keeps pure entity-level hiding (setEntityVisible) and cleared ModifyEvent overrides non-interactable', () => {
    // Pure entity-level hide: sceneStateVal is undefined while hiddenEntities contains npcId
    expect(
      isHiddenNpcEventOverrideActive({
        npcId: 'npc_custom',
        sceneStateVal: undefined,
        hiddenEntities: new Set(['npc_custom']),
        override: { interactiveEventId: 'lua:100' },
        isValidEventId,
      })
    ).toBe(false);

    // ReplaceSceneObject hide + cleared ModifyEvent (-1): must NOT stay interactable
    expect(
      isHiddenNpcEventOverrideActive({
        npcId: 'npc_33_2_4',
        sceneStateVal: false,
        hiddenEntities: new Set(['npc_33_2_4']),
        override: { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: '-1' },
        isValidEventId,
      })
    ).toBe(false);

    // ReplaceSceneObject hide + no ModifyEvent override: must NOT stay interactable
    expect(
      isHiddenNpcEventOverrideActive({
        npcId: 'npc_33_2_4',
        sceneStateVal: false,
        hiddenEntities: new Set(['npc_33_2_4']),
        override: undefined,
        isValidEventId,
      })
    ).toBe(false);

    // Explicit override.visible === false: must NOT stay interactable
    expect(
      isHiddenNpcEventOverrideActive({
        npcId: 'npc_33_2_4',
        sceneStateVal: false,
        hiddenEntities: new Set(['npc_33_2_4']),
        override: { interactiveEventId: 'lua:330202', visible: false },
        isValidEventId,
      })
    ).toBe(false);
  });

  it('handles multi-path replacement targets (hiding old node and showing new node)', () => {
    const mod = {
      scenes: [
        {
          id: '33',
          npcs: [
            {
              id: 'npc_33_2_4',
              eventIndex: 2,
              hiddenByDefault: false,
              targetNodePaths: ['Level/NPC/miejueshitai', 'Level/NPC/周芷若-主'],
            },
          ],
        },
      ],
    } as unknown as Pick<ModPackage, 'scenes'>;

    const s1 = setSceneObjectVisible(
      mod,
      { hiddenEntities: [], sceneObjectStates: {} },
      '33',
      'NPC/miejueshitai',
      false
    );
    const s2 = setSceneObjectVisible(mod, s1, '33', 'NPC/周芷若-主', true);
    expect(s2.hiddenEntities).not.toContain('npc_33_2_4');
    expect(s2.sceneObjectStates['33:NPC/miejueshitai']).toBe(false);
    expect(s2.sceneObjectStates['33:NPC/周芷若-主']).toBe(true);
  });

  it('marks the root THREE.Group of createInteractProxyRing with isInteractProxy = true for click picking', () => {
    const fakeSelf = {
      mode: 'explore',
      interactProxyRings: [] as THREE.Mesh[],
    };
    const createProxy = (
      WuxiaEngine.prototype as unknown as {
        createInteractProxyRing: (colorHex: number, radius: number) => THREE.Group;
      }
    ).createInteractProxyRing;
    const group = createProxy.call(fakeSelf, 0x38bdf8, 0.72);
    expect(group.userData.isInteractProxy).toBe(true);
    expect(group.children.length).toBeGreaterThanOrEqual(2);
    for (const child of group.children) {
      expect(child.userData.isInteractProxy).toBe(true);
    }
  });
});

const xxmDir = path.resolve(process.cwd(), 'local-mods/xiaoxiami-chuang-jianghu');
const jyRyDir = path.resolve(process.cwd(), 'local-mods/jy_ry-v2');

describe('Row 268 & Row 267 local MOD verification (skipped when external local-mods are absent)', () => {
  it.skipIf(!fs.existsSync(xxmDir))(
    'formats Xiaoxiami manuals with max-level damage/drain/heal, per-level MP, range, and exclusive role bonuses',
    async () => {
      const diskProj = readProjectFromDisk(xxmDir);
      const res = deserializeProjectFilesToMod(diskProj.files);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      const mod = res.mod as ModPackage;

      const flags: Record<string, string> = { GameSettingmoRenshuzhi: '2' };
      const rt = await TsModRuntime.create(
        mod,
        {
          getMod: () => mod,
          getFlag: (k: string) => flags[k],
          getFlags: () => flags,
          setFlag: (k: string, v: string) => {
            flags[k] = String(v);
          },
          getParty: () => [],
          getInventory: () => [],
          getCurrentSceneId: () => '',
          getActiveBattle: () => null,
        } as never,
        { grantedPermissions: mod.meta?.permissions ?? [], engineDryRun: true }
      );

      const getDesc = (name: string) => {
        const item = mod.items.find((i) => i.name === name);
        expect(item, `missing item ${name}`).toBeDefined();
        return rt.invokeHookSync(
          'ui.getItemDescription',
          { item: item!, defaultText: item!.description ?? '' },
          (ctx) => ctx.defaultText ?? ''
        );
      };

      // 困难/普通（15级）空明拳 — 匹配 V1 截图
      const kongming15 = getDesc('空明拳');
      expect(kongming15).toContain('类型：拳 · 点攻（1~5 格）');
      expect(kongming15).toContain('最高伤害（15级）：<color=#B83328>7000</color>');
      expect(kongming15).toContain('每级内力消耗：<color=#1565C0>30</color>');
      expect(kongming15).toContain('周伯通（专属技能+50%）');

      // 面攻 + 专属技能 + 专精伤害 + 范围加成（独孤九剑）
      const dugu15 = getDesc('独孤九剑');
      expect(dugu15).toContain('面攻（距离 3~7 格 · 范围 7×7）');
      expect(dugu15).toContain('最高伤害（15级）：<color=#B83328>8000</color>');
      expect(dugu15).toContain('令狐冲（专属技能+50%、专精伤害+20%、范围+1）');

      // 吸内武学（北冥神功）
      const beiming15 = getDesc('北冥神功');
      expect(beiming15).toContain('最高吸内（15级）：<color=#1565C0>1000</color>（增己 1000）');

      // 疗伤武学（护花功）
      const huhua15 = getDesc('护花功');
      expect(huhua15).toContain('类型：医 · 点攻（1~4 格）');
      expect(huhua15).toContain('最高疗伤（15级）：<color=#2A7A5B>1500</color>');

      // 配套兵器（玄铁剑法 <-> 玄铁剑）
      expect(getDesc('玄铁剑法')).toContain('配套兵器：<color=#2A7A5B>玄铁剑（攻击+300）</color>');
      expect(getDesc('玄铁剑')).toContain('杨过（专属装备+50%）');
      expect(getDesc('玄铁剑')).toContain('配套武功：<color=#2A7A5B>玄铁剑法（攻击+300）</color>');

      // 简单难度（10级）自动切换上限
      flags['GameSettingmoRenshuzhi'] = '1';
      const kongming10 = getDesc('空明拳');
      expect(kongming10).toContain('类型：拳 · 点攻（1~3 格）');
      expect(kongming10).toContain('最高伤害（10级）：<color=#B83328>1500</color>');
      expect(kongming10).toContain('周伯通（专属技能）');
    }
  );

  it.skipIf(!fs.existsSync(jyRyDir))(
    'binds replacement character targetNodePaths on jy_ry-v2 scenes 33, 57, and 73',
    () => {
      const s33 = JSON.parse(fs.readFileSync(path.join(jyRyDir, 'scenes/33.scene.json'), 'utf8'));
      const npc33 = s33.npcs.find((n: { eventIndex?: number }) => n.eventIndex === 2);
      expect(npc33?.targetNodePaths).toEqual(['Level/NPC/miejueshitai', 'Level/NPC/周芷若-主']);

      const s73 = JSON.parse(fs.readFileSync(path.join(jyRyDir, 'scenes/73.scene.json'), 'utf8'));
      const npc73 = s73.npcs.find((n: { eventIndex?: number }) => n.eventIndex === 0);
      expect(npc73?.targetNodePaths).toEqual(['Level/NPC/金花婆婆', 'Level/NPC/黛绮丝']);

      const s57 = JSON.parse(fs.readFileSync(path.join(jyRyDir, 'scenes/57.scene.json'), 'utf8'));
      const npc57 = s57.npcs.find((n: { eventIndex?: number }) => n.eventIndex === 21);
      expect(npc57?.targetNodePaths).toEqual(['Level/NPC/宁中则', 'Level/NPC/任盈盈']);
    }
  );
});
