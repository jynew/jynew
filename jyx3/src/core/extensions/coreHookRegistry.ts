import type { CoreHookName } from '../../sdk/hooks';

/**
 * Single canonical list of all official JYX3 Core Hooks, compile-time checked against `CoreHookMap`.
 */
const HOOK_KEY_MAP: Record<CoreHookName, true> = {
  // RPG
  'rpg.getLevelUpExp': true,
  'rpg.getManualStepExp': true,
  'rpg.getMaxLevel': true,
  'rpg.getMaxTili': true,
  'rpg.canLevelUp': true,
  'rpg.onLevelUp': true,
  'rpg.limitAttrs': true,
  'rpg.getEffectiveStats': true,
  'rpg.canUseItem': true,
  'rpg.onUseItem': true,
  'rpg.onUnequipItem': true,
  'rpg.onLearnMagic': true,
  'rpg.onUseItemNoTarget': true,
  'rpg.canLeaveParty': true,
  'rpg.onCraftItem': true,
  'rpg.onRollProtagonist': true,
  'rpg.getMovePoints': true,
  'rpg.getActionRange': true,
  'rpg.onRestParty': true,
  // Battle
  'battle.onInit': true,
  'battle.sortTurnOrder': true,
  'battle.onTurnStart': true,
  'battle.onTurnEnd': true,
  'battle.onBuffTick': true,
  'battle.getBuffStats': true,
  'battle.getUsableSkills': true,
  'battle.getExtraAttack': true,
  'battle.getSkillCoverCells': true,
  'battle.beforeSkillCast': true,
  'battle.calcSkillDamage': true,
  'battle.calcSkillSupport': true,
  'battle.calcItemDamage': true,
  'battle.calcConsumableEffect': true,
  'battle.getPartySelectConfig': true,
  'battle.onPartySelected': true,
  'battle.afterSkillHit': true,
  'battle.onCastMp': true,
  'battle.calcSupportEffect': true,
  'battle.aiCustomAction': true,
  'battle.canDoubleAttack': true,
  'battle.onRest': true,
  'battle.onUnitDeath': true,
  'battle.onVictoryRewards': true,
  'battle.onBattleEnd': true,
  'battle.checkStatus': true,
  'battle.getSkillAIStrategy': true,
  'battle.decideAI': true,
  // Bridge
  'bridge.talk': true,
  'bridge.addItem': true,
  'bridge.addAttr': true,
  'bridge.addEthics': true,
  'bridge.addRepute': true,
  'bridge.join': true,
  'bridge.leave': true,
  'bridge.dead': true,
  'bridge.showEndScene': true,
  'bridge.tryBattle': true,
  'bridge.openScene': true,
  'bridge.modifyEvent': true,
  // Game Lifecycle & Console
  'game.onNewGame': true,
  'game.beforeNewGame': true,
  'game.onSettingChange': true,
  'game.onSave': true,
  'game.onLoad': true,
  'game.onImportV1': true,
  'game.formatSaveSummary': true,
  'game.canSave': true,
  'game.canLoad': true,
  'game.onBeforeTeleport': true,
  'game.onAfterTeleport': true,
  'console.canOpen': true,
  'console.onCommand': true,
  // UI
  'ui.getRolePanelExtra': true,
  'ui.getItemDescription': true,
  'ui.getItemNameColor': true,
  'ui.getBattleHudExtra': true,
  'ui.getBattleInspectExtra': true,
  'ui.getMainHudExtra': true,
  'ui.getShopConfig': true,
  'ui.getBagTabs': true,
  'ui.filterBagItem': true,
  'ui.getVersionBanner': true,
  'ui.getLoadingScreen': true,
  'ui.getTitleButtons': true,
  'ui.getRollPanelExtra': true,
  'ui.getSettingsExtra': true,
  'ui.renderCustomPanel': true,
};

export const CORE_HOOK_NAMES: readonly CoreHookName[] = Object.keys(
  HOOK_KEY_MAP
) as CoreHookName[];

export const CORE_HOOK_SET: ReadonlySet<string> = new Set(CORE_HOOK_NAMES);

export function isKnownCoreHook(name: string): name is CoreHookName {
  return CORE_HOOK_SET.has(name);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = Array.from({ length: n + 1 }, (_, j) => j);
  const curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

export function suggestClosestHookName(unknownName: string): CoreHookName | null {
  let best: CoreHookName | null = null;
  let bestDist = Infinity;
  const lower = unknownName.toLowerCase();
  for (const name of CORE_HOOK_NAMES) {
    const d = levenshtein(lower, name.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = name;
    }
  }
  return best && bestDist <= Math.max(4, Math.floor(unknownName.length * 0.45)) ? best : null;
}
