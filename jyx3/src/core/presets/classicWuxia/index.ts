/**
 * JYX3 Classic Wuxia Gameplay Preset (`classic-wuxia`).
 *
 * Isolates the default JYX2-compatible RPG formulas, tactical turn-based battle engine,
 * and weapon mount specifications from the gameplay-agnostic JYX3 3D/audio/script engine.
 * MODs inherit this preset by default (`preset: 'classic-wuxia'`) and override individual
 * mechanics cleanly via typed `jyx3.hook(...)` / `jyx3.on(...)` scripts.
 */

export * from './roleLogic';
export * from './battleEngine';
export * from './jyx2WeaponTypes';

export const CLASSIC_WUXIA_PRESET_ID = 'classic-wuxia' as const;

export interface GameplayPresetDescriptor {
  id: 'classic-wuxia' | 'blank';
  name: string;
  description: string;
}

export const GAMEPLAY_PRESETS: Record<GameplayPresetDescriptor['id'], GameplayPresetDescriptor> = {
  'classic-wuxia': {
    id: 'classic-wuxia',
    name: '经典武侠规则基座 (Classic Wuxia)',
    description: '完整的 JYX2 经典 30 级 RPG 数值、战棋网格移动/5 种 AoE 技能、毒伤/医疗/暗器/AI 与剧情事件桥接规则。',
  },
  blank: {
    id: 'blank',
    name: '空白自由基座 (Blank)',
    description: '仅保留引擎核心接口，允许 MOD 通过 TypeScript Hook 完全自定义成长、战斗与界面规则。',
  },
};
