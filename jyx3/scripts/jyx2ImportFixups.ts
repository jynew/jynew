/**
 * Post-processing for scenes imported from archived JYX2-style MODs (`scripts/import-jyx2.ts`).
 *
 * Each fixup corrects a place where the Unity data only worked because of how the original
 * C# runtime used it, so the generated MOD behaves like the original game. Offline tool only.
 */
import type { SceneDef, ShopDef } from '../src/core/schema/modSchema';

/**
 * Unity `MapChest.ID` is meant to be globally unique, but chests duplicated in the editor kept the
 * same GUID (闯王山洞 Box_9/10/11 share one; Box_2 of 闯王山洞, 大轮寺 and 唐诗山洞 share another).
 * The original only used it for the opened look; JYX3 also stops offering a chest whose `chestId`
 * was opened, so opening one copy locked the others' story events (满天花雨, 雪山飞狐, 唐诗选辑…).
 * Every chest of a shared GUID gets a suffix made from its scene and event index, which is stable
 * across imports. None keeps the bare GUID, so saves that recorded it as opened no longer lock
 * any of the copies (each chest's own opened state is kept by its chest id). Returns the number
 * of chests renamed.
 */
export function dedupeChestIds(scenes: SceneDef[]): number {
  const counts = new Map<string, number>();
  for (const scene of scenes) {
    for (const chest of scene.chests) {
      if (chest.chestId) counts.set(chest.chestId, (counts.get(chest.chestId) ?? 0) + 1);
    }
  }
  const used = new Set(counts.keys());
  let renamed = 0;
  for (const scene of scenes) {
    for (const chest of scene.chests) {
      if (!chest.chestId || (counts.get(chest.chestId) ?? 0) < 2) continue;
      const base = `${chest.chestId}#${scene.id}:${chest.eventIndex ?? chest.id}`;
      let next = base;
      for (let n = 2; used.has(next); n++) next = `${base}:${n}`;
      chest.chestId = next;
      used.add(next);
      renamed++;
    }
  }
  return renamed;
}

/**
 * The original fires a trigger's enter event every time the player walks in while that event id
 * is valid (`GameEvent.OnTriggerEnter`); stories turn it off with `ModifyEvent` and advance it
 * with `ModifyEvent` / `Add3EventNum`. A trigger that belongs to a scene event slot (has an
 * `eventIndex`) therefore must never be "once": firing a placeholder event (`ka0`, `ka354`…) once
 * would block the real event a later story sets on the same slot (冰火岛 谢逊 `ka67`, 光明顶 `ka89`,
 * 侠客岛 太玄经 `ka359`). Returns the number of triggers changed.
 */
export function makeSlotTriggersRepeatable(scenes: SceneDef[]): number {
  let changed = 0;
  for (const scene of scenes) {
    for (const trig of scene.triggers) {
      if (trig.eventIndex !== undefined && trig.once) {
        trig.once = false;
        changed++;
      }
    }
  }
  return changed;
}

/**
 * Wei Xiaobao (韦小宝) roams between the inns listed in the shop table (`Jyx2Console.TransportWei`):
 * the original moves him and sets the shop's `Trigger` event slot of the new inn to his merchant
 * event. JYX3 only toggles his visibility, so his hidden copies at the other inns kept no event
 * and could not be talked to. Give each shop's trigger slot without an event the merchant event:
 * the script that opens `WeiShop()` and does not rewrite events (JYX2 `ka938`). Returns the number
 * of NPCs changed.
 */
export function assignRoamingShopEvents(
  scenes: SceneDef[],
  shops: ShopDef[],
  luaScripts: Record<string, string>
): number {
  const merchantKeys = Object.entries(luaScripts)
    .filter(([, code]) => /\bWeiShop\s*\(/.test(code) && !/\bModifyEvent\s*\(/.test(code))
    .map(([key]) => key);
  if (merchantKeys.length !== 1) return 0;
  const merchantEventId = `lua:${merchantKeys[0]}`;
  let changed = 0;
  for (const shop of shops) {
    const slot = Number(shop.triggerEventId);
    if (shop.triggerEventId === undefined || !Number.isInteger(slot) || slot < 0) continue;
    const scene = scenes.find((s) => s.id === shop.id);
    const npc = scene?.npcs.find((n) => n.eventIndex === slot);
    if (!npc || npc.eventId || npc.useItemEventId || npc.enterEventId) continue;
    npc.eventId = merchantEventId;
    changed++;
  }
  return changed;
}

/**
 * In Unity's BoxCollider raycast order, an earlier slot `B` sitting in front of slot `A`
 * shadowed `A` even when `A` mistakenly kept its post-event `m_InteractiveEventId = X` in the
 * scene asset (e.g. SAMPLE scene 0: bed `npc_0_3_1` had `lua:4`, while corpse `events/1` sets
 * slot 3 to `4` after burial). When `A` and `B` overlap horizontally (< 0.8m) and a reachable
 * script on `B` explicitly assigns `X` to `A.eventIndex`, defer `A.eventId` so `B` runs first.
 */
export function deferShadowingSlotEvents(
  scenes: SceneDef[],
  luaScripts: Record<string, string>,
  tsScripts?: Record<string, string>
): number {
  let deferred = 0;
  const parseId = (v?: string): number => {
    if (!v) return -1;
    const raw = v.startsWith('lua:') ? v.slice(4) : v.startsWith('events/') ? v.slice(7) : v;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : -1;
  };
  const getScriptSource = (evId: number): string | undefined => {
    const key = String(evId);
    return luaScripts[key] ?? tsScripts?.[`events/${key}`] ?? tsScripts?.[key];
  };
  const modRe =
    /(?:\bModifyEvent|\bmodifyEvent)\s*\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*-?\d+\s*,\s*-?\d+\s*,\s*(-?\d+)\b/g;

  for (const scene of scenes) {
    type SlotEntry = {
      eventIndex: number;
      eventId?: string;
      position: { x: number; z: number };
      clear: () => void;
    };
    const slots: SlotEntry[] = [];
    for (const n of scene.npcs) {
      if (n.eventIndex === undefined) continue;
      slots.push({
        eventIndex: n.eventIndex,
        eventId: n.eventId,
        position: n.position,
        clear: () => { n.eventId = undefined; },
      });
    }
    for (const c of scene.chests) {
      if (c.eventIndex === undefined) continue;
      slots.push({
        eventIndex: c.eventIndex,
        eventId: c.eventId,
        position: c.position,
        clear: () => { c.eventId = undefined; },
      });
    }

    // Collect scripts reachable via trigger -> ModifyEvent on slots in this scene.
    const reachableBySlot = new Map<number, Set<number>>();
    const addReach = (slotIdx: number, evId: number) => {
      if (evId < 0) return;
      let s = reachableBySlot.get(slotIdx);
      if (!s) {
        s = new Set();
        reachableBySlot.set(slotIdx, s);
      }
      s.add(evId);
    };
    for (const slot of slots) addReach(slot.eventIndex, parseId(slot.eventId));
    for (const trig of scene.triggers) {
      if (trig.eventIndex === undefined) continue;
      const trigEv = parseId(trig.eventId);
      const code = trigEv >= 0 ? getScriptSource(trigEv) : undefined;
      if (!code) continue;
      for (const m of code.matchAll(modRe)) {
        const sc = Number(m[1]);
        const idx = Number(m[2]);
        const newEv = Number(m[3]);
        if ((sc === -2 || String(sc) === scene.id) && idx >= 0 && newEv >= 0) {
          addReach(idx, newEv);
        }
      }
    }

    for (const slotA of slots) {
      const evA = parseId(slotA.eventId);
      if (evA < 0) continue;
      let shadowed = false;
      for (const slotB of slots) {
        if (slotB === slotA || slotB.eventIndex === slotA.eventIndex) continue;
        const dist = Math.hypot(
          slotA.position.x - slotB.position.x,
          slotA.position.z - slotB.position.z
        );
        if (dist >= 0.8) continue;
        const scriptsB = reachableBySlot.get(slotB.eventIndex);
        if (!scriptsB) continue;
        for (const evB of scriptsB) {
          const code = getScriptSource(evB);
          if (!code) continue;
          for (const m of code.matchAll(modRe)) {
            const sc = Number(m[1]);
            const idx = Number(m[2]);
            const newEv = Number(m[3]);
            if (
              (sc === -2 || String(sc) === scene.id) &&
              idx === slotA.eventIndex &&
              newEv === evA
            ) {
              shadowed = true;
              break;
            }
          }
          if (shadowed) break;
        }
        if (shadowed) break;
      }
      if (shadowed) {
        slotA.clear();
        deferred++;
      }
    }
  }
  return deferred;
}

/**
 * Targeted JYX2-remake data & story-script parity/softlock fixes (Row 221).
 * Applied only when importing `JYX2` so other MODs remain untouched.
 */
export function applyJyx2GameplayFixups(
  scenes: SceneDef[],
  scripts: Record<string, string>
): number {
  let fixes = 0;

  // 221-1 / 228-4: Yanji Home — taking 天王保命丹 (events/24) after 胡斐 enters party must not
  // overwrite slot 1 from 28 (kill Yanji / 七心海棠) to 29 -> 21. Also recover directly in 29/26/21
  // so bypassing trig_50_5_1 does not cause a "talk twice" trap.
  if (typeof scripts['events/24'] === 'string') {
    const next24 = scripts['events/24'].replace(
      /if \(ctx\.judgeEventNum\(1,\s*21\) \|\| ctx\.judgeEventNum\(1,\s*26\)\) \{\s*await ctx\.modifyEvent\(-2,\s*1,\s*-2,\s*-2,\s*29,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2\);\s*\}/,
      `if (ctx.judgeEventNum(1, 21) || ctx.judgeEventNum(1, 26)) {\n    await ctx.modifyEvent(-2, 1, -2, -2, ctx.inTeam(1) ? 28 : 29, -2, -2, -2, -2, -2, -2, -2, -2);\n  }`
    ).replace(
      /await ctx\.modifyEvent\(-2,\s*1,\s*-2,\s*-2,\s*29,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2,\s*-2\);/,
      `if (ctx.judgeEventNum(1, 21) || ctx.judgeEventNum(1, 26)) {\n    await ctx.modifyEvent(-2, 1, -2, -2, ctx.inTeam(1) ? 28 : 29, -2, -2, -2, -2, -2, -2, -2, -2);\n  }`
    );
    if (next24 !== scripts['events/24']) {
      scripts['events/24'] = next24;
      fixes++;
    }
  }
  if (typeof scripts['events/29'] === 'string' && !scripts['events/29'].includes('./28')) {
    scripts['events/29'] = `import type { StoryContext } from 'jyx3';\nimport { run as runYanjiKill } from './28';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n  await ctx.talk(4, "少侠眼力真好，找到了我的宝贝丹药。", "talkname4", 0);\n  await ctx.talk(0, "怎么，还想“暗杠”。你这家伙倒也厉害，从哪弄来这么多宝贝。", "talkname0", 1);\n  if (ctx.inTeam(1)) {\n    await ctx.modifyEvent(-2, 1, -2, -2, 28, -2, -2, -2, -2, -2, -2, -2, -2);\n    await ctx.modifyEvent(-2, 5, 0, 0, -1, -1, -1, -2, -2, -2, -2, -2, -2);\n    await runYanjiKill(ctx);\n    return;\n  }\n  await ctx.modifyEvent(-2, -2, -2, -2, 21, -2, -2, -2, -2, -2, -2, -2, -2);\n}\n`;
    fixes++;
  }
  if (typeof scripts['events/26'] === 'string' && !scripts['events/26'].includes('./28')) {
    scripts['events/26'] = `import type { StoryContext } from 'jyx3';\nimport { run as runYanjiKill } from './28';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n  await ctx.talk(4, "少侠近日可好，“十四天书”找齐了吗？", "talkname4", 0);\n  await ctx.talk(0, "干嘛！这么关心书的下落。如果找齐了，这次又准备了什么迷药伺候？“奇淫合欢散”还是“我爱一条材”？", "talkname0", 1);\n  await ctx.talk(4, "小的怎敢。倒是少侠刚才所提的那两味药，不知是哪个门派所有，是新配制出来的吗？药效如何？", "talkname4", 0);\n  await ctx.talk(0, "是周星星配制出来的，药效肯定是天下一流的。", "talkname0", 1);\n  await ctx.talk(4, "＜他日若能够巧遇周大侠，一定得向他请教。＞", "talkname4", 0);\n  await ctx.talk(0, "＜你遇的到才有鬼！＞", "talkname0", 1);\n  await ctx.modifyEvent(-2, 7, -2, -2, -2, -2, -1, -2, -2, -2, -2, -2, -2);\n  if (ctx.inTeam(1)) {\n    await ctx.modifyEvent(-2, 1, -2, -2, 28, -2, -2, -2, -2, -2, -2, -2, -2);\n    await ctx.modifyEvent(-2, 5, 0, 0, -1, -1, -1, -2, -2, -2, -2, -2, -2);\n    await runYanjiKill(ctx);\n    return;\n  }\n  await ctx.modifyEvent(-2, -2, -2, -2, 21, -2, -2, -2, -2, -2, -2, -2, -2);\n}\n`;
    fixes++;
  }
  if (typeof scripts['events/21'] === 'string' && !scripts['events/21'].includes('ctx.inTeam(1)')) {
    scripts['events/21'] = `import type { StoryContext } from 'jyx3';\nimport { run as runYanjiKill } from './28';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n  if (ctx.inTeam(1)) {\n    await ctx.modifyEvent(-2, 1, 1, -2, 28, -2, -2, -2, -2, -2, -2, -2, -2);\n    await ctx.modifyEvent(-2, 5, 0, 0, -1, -1, -1, -2, -2, -2, -2, -2, -2);\n    await runYanjiKill(ctx);\n    return;\n  }\n  await ctx.talk(4, "少侠请随便看看，有什么喜欢的就拿去吧。", "talkname4", 0);\n}\n`;
    fixes++;
  }

  // 221-4a: Binghuodao scene 72 — unbind static Bed_2 from 金毛 chest entity & fix displayName.
  const s72 = scenes.find((s) => s.id === '72');
  const jinmao = s72?.npcs.find((n) => n.id === 'npc_72_4_1');
  if (jinmao) {
    jinmao.targetNodePaths = ['Level/Dynamic/金毛'];
    jinmao.displayName = '一撮金毛';
    fixes++;
  }

  // 221-4b: Binghuodao events/74 — recover saves where 张无忌 is in party but exit trigger 62 was skipped.
  if (typeof scripts['events/74'] === 'string' && !scripts['events/74'].includes('ctx.inTeam(9)')) {
    scripts['events/74'] = `import type { StoryContext } from 'jyx3';\nimport { run as runXieXunReunion } from './63';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n  if (ctx.inTeam(9)) {\n    await ctx.modifyEvent(-2, 2, -2, -2, 63, -2, -2, -2, -2, -2, -2, -2, -2);\n    await ctx.modifyEvent(-2, 3, -2, -2, -1, -1, -1, -2, -2, -2, -2, -2, -2);\n    await runXieXunReunion(ctx);\n    return;\n  }\n  await ctx.talk(13, "别以为我谢逊眼睛瞎了就好对付，想拿屠龙宝刀就来吧。", "talkname13", 0);\n  await ctx.talk(0, "你我无冤无仇，我们干嘛动手。", "talkname0", 1);\n}\n`;
    fixes++;
  }

  // 221-4c: Hudiegu events/92 — when 张无忌 is already in party, flow directly into events/93 reunion.
  if (typeof scripts['events/92'] === 'string' && !scripts['events/92'].includes('./93')) {
    scripts['events/92'] = `import type { StoryContext } from 'jyx3';\nimport { run as runHuQingniuReunion } from './93';\n\nexport async function run(ctx: StoryContext): Promise<void> {\n  await ctx.talk(16, "你是谁，到我蝴蝶谷中做什么？若是要求医就快滚吧，我不会医治你的。", "talkname16", 0);\n  await ctx.talk(0, "你这么生气干什么，我好好的干嘛需要医疗，神经病！", "talkname0", 1);\n  await ctx.talk(16, "那就快滚吧。", "talkname16", 0);\n  await ctx.talk(0, "…………", "talkname0", 1);\n  await ctx.modifyEvent(-2, -2, -2, -2, 93, -1, -1, -2, -2, -2, -2, -2, -2);\n  await ctx.modifyEvent(73, 1, -2, -2, 103, -1, -1, -2, -2, -2, -2, -2, -2);\n  if (ctx.inTeam(9)) {\n    await runHuQingniuReunion(ctx);\n  }\n}\n`;
    fixes++;
  }

  // 221-7: Heimuya scene 26 — give renwoxing placeholder proper displayName & ensure trig_26_1_0 binding.
  const s26 = scenes.find((s) => s.id === '26');
  const rwxNpc = s26?.npcs.find((n) => n.id === 'npc_26_55_30');
  if (rwxNpc && rwxNpc.displayName === 'renwoxing') {
    rwxNpc.displayName = '任我行';
    fixes++;
  }
  const rwxTrig = s26?.triggers.find((t) => t.id === 'trig_26_1_0');
  if (rwxTrig && (!rwxTrig.targetNodePaths || rwxTrig.targetNodePaths.length === 0)) {
    rwxTrig.targetNodePaths = ['Level/NPC/renwoxing'];
    fixes++;
  }

  // 221-3: Yaowangzhuang scene 49 — Unity BoxCollider scale (2,1,50) -> halfExtents { x: 1, z: 25 }
  // so the doorway barrier does not swallow the blue flower at (-27.18, 5.58).
  const s49 = scenes.find((s) => s.id === '49');
  const ywzTrig1 = s49?.triggers.find((t) => t.id === 'trig_49_1_0');
  if (ywzTrig1 && !ywzTrig1.halfExtents) {
    ywzTrig1.halfExtents = { x: 1, z: 25 };
    fixes++;
  }

  // GitHub #1539 / #1540 / #1541: clear interaction names and wall-slot click/range parity.
  const s6 = scenes.find((s) => s.id === '6');
  const beichouBasin = s6?.npcs.find((n) => n.id === 'npc_6_0_0');
  if (beichouBasin && beichouBasin.displayName !== '水盆') {
    beichouBasin.displayName = '水盆';
    fixes++;
  }

  const s55 = scenes.find((s) => s.id === '55');
  const meizhuangCushion = s55?.npcs.find((n) => n.id === 'npc_55_19_7');
  if (meizhuangCushion && meizhuangCushion.displayName !== '蒲团') {
    meizhuangCushion.displayName = '蒲团';
    fixes++;
  }

  const s79 = scenes.find((s) => s.id === '79');
  const yySlot0 = s79?.npcs.find((n) => n.id === 'npc_79_0_0');
  if (yySlot0) {
    let changed = false;
    if (yySlot0.displayName !== '石壁刀孔（长刀）') {
      yySlot0.displayName = '石壁刀孔（长刀）';
      changed = true;
    }
    if ((yySlot0.interactRadius ?? 0) < 2.8) {
      yySlot0.interactRadius = 2.8;
      changed = true;
    }
    const wall0 = 'Level/Bake/Static/79_Shandong/layer_0/cluster_12/xxz2(Clone)';
    if (!yySlot0.targetNodePaths?.includes(wall0)) {
      yySlot0.targetNodePaths = [...(yySlot0.targetNodePaths ?? []), wall0];
      changed = true;
    }
    if (changed) fixes++;
  }
  const yySlot1 = s79?.npcs.find((n) => n.id === 'npc_79_1_1');
  if (yySlot1) {
    let changed = false;
    if (yySlot1.displayName !== '石壁刀孔（短刀）') {
      yySlot1.displayName = '石壁刀孔（短刀）';
      changed = true;
    }
    if ((yySlot1.interactRadius ?? 0) < 2.8) {
      yySlot1.interactRadius = 2.8;
      changed = true;
    }
    const wall1 = 'Level/Bake/Static/79_Shandong/layer_0/cluster_13/xxz1(Clone)';
    if (!yySlot1.targetNodePaths?.includes(wall1)) {
      yySlot1.targetNodePaths = [...(yySlot1.targetNodePaths ?? []), wall1];
      changed = true;
    }
    if (changed) fixes++;
  }

  return fixes;
}
