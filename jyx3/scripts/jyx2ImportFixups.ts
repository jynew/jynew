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
