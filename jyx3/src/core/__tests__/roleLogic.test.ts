import { describe, expect, it } from 'vitest';
import { SAMPLE_MOD } from '../../data/sampleMod';
import {
  applyExpAndLevelUp,
  buildItemMap,
  createRoleInstance,
  getEffectiveStats,
  rollProtagonistStats,
  useItemOnRole,
} from '../rpg/roleLogic';
import { GameSaveDataSchema } from '../schema/saveSchema';

describe('roleLogic & SaveSchema', () => {
  it('rolls protagonist stats deterministically and grants Zuoyouhubo at low IQ', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const role = rollProtagonistStats(protDef, '令狐冲', () => 0.05);
    expect(role.name).toBe('令狐冲');
    expect(role.iq).toBeLessThanOrEqual(45);
    expect(role.zuoyouhubo).toBe(true);
  });

  it('equips weapon/armor and reflects effective stats', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    const itemsById = buildItemMap(SAMPLE_MOD);
    const eff = getEffectiveStats(role, itemsById);
    expect(eff.attack).toBeGreaterThan(role.attack);
    expect(eff.defence).toBeGreaterThan(role.defence);
  });

  it('cultivates manual via exp gain and unlocks new martial arts skill', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    let role = createRoleInstance(protDef);
    const manual = SAMPLE_MOD.items.find((i) => i.id === 'cangjian_manual')!;
    role.yujian = 40;
    const equipRes = useItemOnRole(role, manual, SAMPLE_MOD);
    expect(equipRes.ok).toBe(true);
    role = equipRes.role;
    expect(role.xiulianItemId).toBe('cangjian_manual');

    const lvRes = applyExpAndLevelUp(role, 260, SAMPLE_MOD);
    expect(lvRes.levelsGained).toBeGreaterThanOrEqual(1);
    expect(lvRes.role.skills.some((s) => s.skillId === 'cangjian_cross')).toBe(true);
    expect(lvRes.role.xiulianItemId).toBe('cangjian_manual');
  });

  it('validates GameSaveData round-trip against GameSaveDataSchema', () => {
    const protDef = SAMPLE_MOD.characters.find((c) => c.id === SAMPLE_MOD.protagonistId)!;
    const role = createRoleInstance(protDef);
    const save = {
      version: '1.0.0' as const,
      slotId: 'slot_1',
      label: 'Test Save',
      modId: SAMPLE_MOD.meta.id,
      modName: SAMPLE_MOD.meta.name,
      savedAt: new Date().toISOString(),
      playtimeSec: 42,
      sceneId: SAMPLE_MOD.startSceneId,
      sceneName: '青云村',
      playerPos: { x: 0, y: 0, z: 8, rotY: 0 },
      silver: 300,
      party: [role],
      inventory: [{ itemId: 'jinchuang_pill', count: 3 }],
      flags: { intro_done: true },
      openedChests: [],
      triggeredOnce: [],
      hiddenEntities: [],
      questLog: [],
    };
    const parsed = GameSaveDataSchema.safeParse(save);
    expect(parsed.success).toBe(true);
  });
});
