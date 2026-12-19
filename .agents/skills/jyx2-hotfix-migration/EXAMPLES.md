# JYX2 Hotfix → JYX3 Pure TypeScript Concrete Migration Examples

Real-world before-and-after recipes adapted from JYX2 xLua `hotfix.lua` mods to JYX3 V2.0 strict TypeScript (`strict: true`).

---

## Recipe 1: Movement Ability with Buffs & Armor Bonus

### Before (JYX2 xLua)
```lua
util.hotfix_ex(CS.Jyx2.RoleInstance, "GetMoveAbility", function(self)
  local base = self:GetMoveAbility()
  if self:HasBuff("duanjin") then return 1 end
  if self.Armor == 2246 then base = base + 10 end
  return base
end)
```

### After (JYX3 `scripts/rules/rpgRules.ts`)
```ts
import type { Jyx3Sdk } from 'jyx3';

export function registerRpgRules(sdk: Jyx3Sdk): void {
  sdk.hook(
    'rpg.getMovePoints',
    (ctx, next) => {
      let base = next(ctx);
      if (ctx.unit && sdk.battle.getBuff(ctx.unit.unitId, 'duanjin') > 0) {
        return 1;
      }
      if (ctx.role && String(ctx.role.armorId ?? '') === '2246') {
        base += 10;
      }
      return base;
    },
    { priority: 10, id: 'mod_move_buffs' }
  );
}
```

---

## Recipe 2: Dynamic Level Cap, EXP Table & Stat Caps

### Before (JYX2 xLua)
```lua
util.hotfix_ex(CS.Jyx2.RoleInstance, "CanLevelUp", function(self)
  local cap = 30 + (GetFlagInt("ng_plus") * 10)
  return self.Level < cap and self.Exp >= self:GetLevelUpExp()
end)
util.hotfix_ex(CS.Jyx2.RoleInstance, "GetLevelUpExp", function(self)
  if self.Level >= 30 then return 60000 + (self.Level - 29) * 15000 end
  return self:GetLevelUpExp()
end)
```

### After (JYX3 `scripts/rules/rpgRules.ts`)
```ts
import type { Jyx3Sdk } from 'jyx3';

export function registerLevelRules(sdk: Jyx3Sdk): void {
  sdk.hook('rpg.getMaxLevel', (ctx, next) => {
    const ng = sdk.state.getFlagInt('ng_plus');
    return next(ctx) + ng * 10;
  });

  sdk.hook('rpg.getLevelUpExp', (ctx, next) => {
    if (ctx.level >= 30) {
      return 60000 + (ctx.level - 29) * 15000;
    }
    return next(ctx);
  });

  sdk.hook('rpg.onLevelUp', (ctx, next) => {
    const res = next(ctx);
    const r = res.role;
    if (r.level > 30) {
      const bonus = Math.max(1, Math.floor((r.iq || 50) / 30));
      r.attack += bonus;
      r.defence += bonus;
      r.hp = r.maxHp;
      r.mp = r.maxMp;
    }
    return res;
  });

  sdk.hook('rpg.limitAttrs', (ctx, next) => {
    // Capture pre-clamp values before calling default next(ctx)
    const rawMaxHp = ctx.role.maxHp;
    const rawHp = ctx.role.hp;
    const rawMaxMp = ctx.role.maxMp;
    const rawMp = ctx.role.mp;
    const r = next(ctx);
    r.maxHp = Math.min(9999, Math.max(1, rawMaxHp));
    r.maxMp = Math.min(9999, Math.max(0, rawMaxMp));
    r.hp = Math.min(r.maxHp, Math.max(1, rawHp));
    r.mp = Math.min(r.maxMp, Math.max(0, rawMp));
    return r;
  });
}
```

---

## Recipe 3: Turn-Start Skip (点穴) + Turn-End Regen & 强制再动

### After (JYX3 `scripts/rules/battleRules.ts`)
```ts
import type { Jyx3Sdk } from 'jyx3';

export function registerTurnRules(sdk: Jyx3Sdk): void {
  sdk.hook('battle.onTurnStart', (ctx, next) => {
    const res = next(ctx);
    const uid = ctx.unit.unitId;
    if (sdk.battle.getBuff(uid, 'dianxue') > 0) {
      sdk.battle.addBuff(uid, 'dianxue', -1);
      return {
        ...res,
        skipTurn: true,
        skipText: '穴道受制，无法行动！',
        logs: [`${ctx.unit.role.name} 被点穴封脉，跳过本回合！`],
      };
    }
    return res;
  });

  sdk.hook('battle.onTurnEnd', (ctx, next) => {
    const res = next(ctx);
    const u = ctx.unit;
    if (u && u.alive) {
      if (sdk.battle.getBuff(u.unitId, 'auto_regen') > 0) {
        const heal = Math.max(10, Math.floor(u.role.maxHp * 0.05));
        u.role.hp = Math.min(u.role.maxHp, u.role.hp + heal);
        sdk.battle.addPopup(u.col, u.row, `回气+${heal}`, 'heal');
      }
      if (sdk.battle.getBuff(u.unitId, 'guhongying') > 0) {
        sdk.battle.removeBuff(u.unitId, 'guhongying');
        return { ...res, extraTurnUnitId: u.unitId };
      }
    }
    return res;
  });
}
```

---

## Recipe 4: Custom Crit, Dodge, Reflect (反伤), Lifesteal (吸血) & Victory EXP

Notice: `battle.calcSkillDamage` uses **`caster`** and **`target`** (not `attacker`/`defender`), and `battle.onVictoryRewards` adjusts **`battleDef.rewardExp`** (not `battleDef.exp`).

```ts
import type { Jyx3Sdk } from 'jyx3';

export function registerCombatRules(sdk: Jyx3Sdk): void {
  sdk.hook('battle.calcSkillDamage', (ctx, next) => {
    const res = next(ctx);
    if (ctx.isEstimate) return res;

    const { caster, target } = ctx;
    if (sdk.battle.getBuff(target.unitId, 'shanbi') > 0 && Math.random() < 0.35) {
      return { ...res, damage: 0, dodged: true, popupText: '闪避', popupTone: 'info' };
    }

    let damage = res.damage;
    let popupText = res.popupText;
    let popupTone = res.popupTone;
    const critRate = 0.15 + (caster.role.iq || 50) * 0.002;
    if (Math.random() < critRate) {
      damage = Math.floor(damage * 1.6);
      popupText = `暴击 -${damage}`;
      popupTone = 'hurt';
    }

    const reflectDamage =
      sdk.battle.getBuff(target.unitId, 'fanshang') > 0 ? Math.floor(damage * 0.25) : undefined;
    const lifestealHp =
      sdk.battle.getBuff(caster.unitId, 'xixue') > 0 ? Math.floor(damage * 0.2) : undefined;

    return { ...res, damage, popupText, popupTone, reflectDamage, lifestealHp };
  });

  sdk.hook('battle.onVictoryRewards', (ctx, next) => {
    const zmMult = 1 + sdk.storage.get<number>('ng_plus_unlocked')! * 0.2;
    const adjustedDef =
      Number.isFinite(zmMult) && zmMult > 1
        ? { ...ctx.battleDef, rewardExp: Math.round(ctx.battleDef.rewardExp * zmMult) }
        : ctx.battleDef;
    return next({ ...ctx, battleDef: adjustedDef });
  });
}
```

---

## Recipe 5: Shared Helper + `luaStr()` for Transpiled Events

```ts
// scripts/shared/modRuntime.ts
import type { StoryContext } from 'jyx3';

/** Avoids strict TS2869 when transpiling Lua `..` concatenation and `tostring()`. */
export function luaStr(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

export async function runBossTrial(
  ctx: StoryContext,
  bossRoleId: number,
  battleId: number,
  rewardItemId: number
): Promise<boolean> {
  await ctx.talk(bossRoleId, '阁下可敢接受宗师试炼？');
  const choice = await ctx.showSelectPanel(0, '是否接受试炼？', ['欣然迎战', '容后再议']);
  if (choice !== 0) return false;
  const won = await ctx.tryBattle(battleId);
  if (won) {
    ctx.addItem(rewardItemId, 1);
    await ctx.talk(bossRoleId, '英雄出少年，此物赠予阁下！');
  }
  return won;
}
```

---

## Recipe 6: Bridge Interception, World-Map Autosave & NG+ Storage

```ts
// scripts/rules/bridgeRules.ts
import type { Jyx3Sdk } from 'jyx3';

export function registerBridgeRules(sdk: Jyx3Sdk): void {
  sdk.hook('bridge.addItem', (ctx, next) => {
    const item = sdk.data.items[String(ctx.itemId)];
    if (item && ctx.count > 0) {
      sdk.log(`获得【${item.name}】×${ctx.count}`);
    }
    return next(ctx);
  });

  sdk.on('game.onAfterTeleport', ({ fromWorldMap, toWorldMap }) => {
    if (fromWorldMap && !toWorldMap) {
      sdk.state.autoSave();
    }
  });

  sdk.hook('bridge.showEndScene', (ctx, next) => {
    const cleared = sdk.storage.get<number>('ng_plus_unlocked') ?? 0;
    sdk.storage.set('ng_plus_unlocked', cleared + 1);
    return next(ctx);
  });

  sdk.hook('game.formatSaveSummary', (ctx, next) => {
    const ng = sdk.state.getFlagInt('ng_plus') + 1;
    return `周目${ng} · ${next(ctx)}`;
  });

  sdk.console.register(
    'zm',
    () => `当前周目：${(sdk.storage.get<number>('ng_plus_unlocked') ?? 0) + 1}`,
    { usage: 'zm', description: '查看当前周目进度' }
  );
}
```

---

## Recipe 7: HUD Quick Buttons (`quickButtons`) & Role Panel Extra

```ts
// scripts/ui/customPanels.ts (excerpt)
import type { Jyx3Sdk } from 'jyx3';

export function registerHudHooks(sdk: Jyx3Sdk): void {
  sdk.api.register('open_camp_rest', () => {
    for (const r of sdk.state.getParty()) {
      sdk.state.updateRole(r.characterId, {
        hp: r.maxHp,
        mp: r.maxMp,
        tili: 100,
        hurt: 0,
        poison: 0,
      });
    }
    sdk.state.toast('全队休整完毕！', 'success');
  });

  sdk.hook('ui.getMainHudExtra', ({ sceneId }) => ({
    difficultyBadge: `第${sdk.state.getFlagInt('ng_plus') + 1}周目`,
    statusText: `灵气：${sdk.state.getFlagInt('lingqi')}`,
    quickButtons: [
      ...(sceneId === '1000'
        ? [{ id: 'open_carriage', label: '马车传送', actionApi: 'open_carriage' }]
        : []),
      { id: 'camp_rest', label: '搭帐篷', actionApi: 'open_camp_rest' },
    ],
  }));

  sdk.hook('ui.getRolePanelExtra', () => ({
    extraLines: ['境界：<color=#FFDB00>大宗师</color>'],
    maxSkillCount: 10,
    tabs: [
      {
        id: 'passives',
        title: '天赋被动',
        lines: ['• 剑仙之体：生命上限突破 9999', '• 孤鸿影：回合结束触发再动'],
      },
    ],
  }));
}
```

---

## Recipe 8: Declarative Multi-Tab Custom Panel (`sdk.ui.panel`)

Exact strict `CustomPanelSpec` contract (`id`, `title`, `kind`, `items`, `lines`, `action`, `rarity: 'common' | 'rare' | 'epic' | 'legendary' | 'mythic'`):

```ts
import type { CustomPanelTab, Jyx3Sdk } from 'jyx3';

export function registerCarriageAndShopPanels(sdk: Jyx3Sdk): void {
  sdk.api.register('open_carriage', () => sdk.ui.openPanel('mod_carriage'));
  sdk.api.register('teleport_to', (sceneId: unknown) => {
    const id = String(sceneId ?? '');
    if (id && sdk.data.scenes[id]) {
      sdk.ui.closePanel('mod_carriage');
      sdk.state.teleport(id);
    }
  });

  sdk.ui.panel('mod_carriage', () => {
    const tabs: CustomPanelTab[] = [
      {
        id: 'inns',
        title: '客栈酒店',
        widgets: [
          {
            kind: 'cards',
            columns: 3,
            items: [
              {
                id: 'scene_1',
                title: '河洛客栈',
                subtitle: '场景 #1',
                rarity: 'common',
                action: {
                  id: 'go_1',
                  label: '前往',
                  actionApi: 'teleport_to',
                  actionArgs: ['1'],
                  closeAfter: true,
                },
              },
            ],
          },
          { kind: 'divider', label: '提示' },
          { kind: 'text', lines: ['选择目的地即可直达已解锁场景。'] },
        ],
      },
    ];

    return {
      id: 'mod_carriage',
      title: '千里马车',
      subtitle: '选择要直达的江湖场景',
      size: 'lg',
      headerBadges: [{ label: '灵气', value: String(sdk.state.getFlagInt('lingqi')), color: '#fbbf24' }],
      tabs,
    };
  });
}
```

---

## Recipe 9: Typed Custom Table Lookup (`data/custom-tables.json`)

Store extra V1.x columns or auxiliary tables in `data/custom-tables.json` with unique string `id` per row, then query via `sdk.data.table<T>(tableId)`:

```ts
import type { Jyx3Sdk } from 'jyx3';

export interface SkillExtraRow {
  id: string;
  AddCritNum: number;
  SuckBlood: number;
  DamageReducePer: number;
}

export function getSkillExtra(sdk: Jyx3Sdk, skillId: string): SkillExtraRow | undefined {
  return sdk.data.table<SkillExtraRow>('skillExtras').get(String(skillId));
}
```

For composite-key tables (e.g. `(skillId, weaponId)`), generate unique string row `id`s like `"${skillId}_${weaponId}"` during extraction and look up with `.get(...)` or `.all().find(...)`.
