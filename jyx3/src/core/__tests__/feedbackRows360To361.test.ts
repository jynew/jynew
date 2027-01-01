import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildGridFromBattleMeta } from '../battle/battleEngine';
import { resolveDynamicBattleArena } from '../mod/dynamicBattleArena';
import { ModPackageSchema, type ModPackage } from '../schema/modSchema';

function makeCellsGrid(
  cols: number,
  rows: number,
  ox = 0,
  oz = 0,
  step = 1.5
): Array<{ gx: number; gz: number; x: number; y: number; z: number }> {
  const out: Array<{ gx: number; gz: number; x: number; y: number; z: number }> = [];
  for (let gx = 0; gx < cols; gx++) {
    for (let gz = 0; gz < rows; gz++) {
      out.push({ gx, gz, x: ox + gx * step, y: 0, z: oz + gz * step });
    }
  }
  return out;
}

describe('Tencent Docs feedback rows 360–361 regressions', () => {
  it('Row 360: jy_ry-v2 Lingqi shop decrements and persists stock for ItemId <= 10000 and blocks duplicate vouchers', async () => {
    const sysPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/scripts/rules/system.ts');
    if (!fs.existsSync(sysPath)) return;

    // Inject virtual 'jyx3' module for local-mods scripts during Vitest execution
    vi.resetModules();
    const mockSdk: any = {
      data: {
        items: {
          '9000': { id: '9000', name: '轮回果' },
          '9005': { id: '9005', name: '孟婆汤' },
          '9001': { id: '9001', name: '给创世神的贡品' },
          '10004': { id: '10004', name: '周目凭证' },
        },
        scenes: {},
        tables: {
          v1cfg_lqshop: {},
          Item: {},
        },
        table: () => ({ exists: false, find: () => undefined, rows: () => [], get: () => undefined }),
      },
      state: {
        getModData: () => undefined,
        setModData: () => {},
        addItem: () => {},
        getFlagInt: () => 0,
        setFlagInt: () => {},
        getParty: () => [],
        setRules: () => {},
      },
      game: { getSetting: () => 0, setSetting: () => {} },
      storage: { get: () => undefined, set: () => {}, remove: () => {} },
      ui: { showToast: () => {}, openShop: async () => {}, registerHotkey: () => {}, onKey: () => {} },
      audio: { playWave: () => {}, setBgmVolume: () => {}, setSfxVolume: () => {} },
      battle: { setVfxEnabled: () => {}, setSpeed: () => {} },
      hook: () => {},
      on: () => {},
      api: { register: () => {} },
      warn: () => {},
      log: () => {},
      shared: {},
    };
    vi.doMock('jyx3', () => ({ jyx3: mockSdk }));

    // Dynamic import via non-literal specifiers avoids pulling external local-mods/ into main tsc
    const loadLocalMod = (rel: string): Promise<any> => import(/* @vite-ignore */ rel);
    const { registerSystemRules } = await loadLocalMod(
      '../../../local-mods/jy_ry-v2/scripts/rules/system.ts'
    );
    const { $G, LuaTable } = await loadLocalMod(
      '../../../local-mods/jy_ry-v2/scripts/shared/v1/lua.ts'
    );
    const { bindSdk } = await loadLocalMod('../../../local-mods/jy_ry-v2/scripts/lib/v1.ts');

    const hooks = new Map<string, (ctx: any, next: (c: any) => any) => any>();
    const events = new Map<string, (ctx: any) => any>();
    const apis = new Map<string, (...args: any[]) => any>();
    const modData: Record<string, unknown> = {};
    const bag: Record<string, number> = {};
    const sItems = new Set<number>();
    const savedBuys: number[] = [];

    const lqCatalog = [
      { ShopId: 25, ItemId: 9000, Price: 200, Count: 3, Name: '轮回果' },
      { ShopId: 25, ItemId: 9005, Price: 20000, Count: 1, Name: '孟婆汤' },
      { ShopId: 25, ItemId: 9001, Price: 500, Count: 99999, Name: '给创世神的贡品' },
      { ShopId: 25, ItemId: 10004, Price: 100, Count: 1, Name: '周目凭证' },
    ];

    const lqTable = Object.fromEntries(lqCatalog.map((r, i) => [String(i), r]));
    const itemsMap: Record<string, any> = mockSdk.data.items;
    mockSdk.data.tables = { v1cfg_lqshop: lqTable, Item: itemsMap };
    mockSdk.state = {
      getModData: (key: string) => modData[key],
      setModData: (key: string, val: unknown) => {
        modData[key] = val;
      },
      addItem: (id: number | string, count: number) => {
        const k = String(id);
        bag[k] = (bag[k] ?? 0) + count;
      },
      getFlagInt: () => 0,
      setFlagInt: () => {},
      getParty: () => [],
      setRules: () => {},
      toast: () => {},
    };
    mockSdk.hook = (name: string, fn: any) => hooks.set(name, fn);
    mockSdk.on = (name: string, fn: any) => events.set(name, fn);
    mockSdk.api = { register: (name: string, fn: any) => apis.set(name, fn) };

    const prevLqCount = $G.GLOBAL_LQ_COUNT;
    const prevGetLq = $G.GetLqShopItems;
    const prevHasSItem = $G.HasSItem;
    const prevAddSItem = $G.AddSItem;
    const prevSaveSBuy = $G.SaveSBuy;
    const prevGlobalShop = $G.GLOBAL_S_SHOP_ID;
    const prevJyx2 = $G.Jyx2;

    try {
      const cfgItemTable = new LuaTable();
      for (const r of lqCatalog) {
        const row = new LuaTable();
        row.set('Id', r.ItemId);
        row.set('Name', r.Name);
        cfgItemTable.set(r.ItemId, row);
      }
      const cfgMgr = new LuaTable();
      cfgMgr.set('Item', cfgItemTable);
      const jyx2Ns = new LuaTable();
      jyx2Ns.set('ConfigMgr', cfgMgr);
      $G.Jyx2 = jyx2Ns;
      $G.GLOBAL_LQ_COUNT = 50000;
      $G.GLOBAL_S_SHOP_ID = 25;
      $G.GetLqShopItems = (shopId: number) => {
        const list = new LuaTable();
        let i = 1;
        for (const r of lqCatalog) {
          if (r.ShopId !== Number(shopId)) continue;
          const row = new LuaTable();
          row.set('Id', r.ItemId);
          row.set('Price', r.Price);
          row.set('Count', r.Count);
          list.set(i++, row);
        }
        return list;
      };
      $G.HasSItem = (id: number) => sItems.has(Number(id));
      $G.AddSItem = (id: number) => sItems.add(Number(id));
      $G.SaveSBuy = () => savedBuys.push(Number($G.GLOBAL_LQ_COUNT));

      bindSdk(mockSdk);
      registerSystemRules(mockSdk);

      const getShopConfig = hooks.get('ui.getShopConfig')!;
      const lqBuy = apis.get('ry.lqBuy')!;
      const onImportV1 = events.get('game.onImportV1')!;

      const stockOf = (itemId: string) => {
        const cfg = getShopConfig({ shopId: 'lq_25' }, () => null);
        return cfg.items.find((x: any) => x.itemId === itemId)?.stock;
      };

      // 轮回果 (9000): initial stock 3 -> buy 1 -> 2 -> try buy 5 (clamped to 2) -> 0 -> blocked
      expect(stockOf('9000')).toBe(3);
      expect(lqBuy('lq_25', '9000', 1, 999999)).toBe(true);
      expect(stockOf('9000')).toBe(2);
      expect(bag['9000']).toBe(1);
      expect($G.GLOBAL_LQ_COUNT).toBe(49800);

      expect(lqBuy('lq_25', '9000', 5, 1)).toBe(true);
      expect(stockOf('9000')).toBe(0);
      expect(bag['9000']).toBe(3);
      expect($G.GLOBAL_LQ_COUNT).toBe(49400);

      expect(lqBuy('lq_25', '9000', 1, 200)).toBe(false);
      expect(bag['9000']).toBe(3);
      expect($G.GLOBAL_LQ_COUNT).toBe(49400);

      // 孟婆汤 (9005): initial stock 1 -> buy 1 -> 0 -> blocked
      expect(stockOf('9005')).toBe(1);
      expect(lqBuy('lq_25', '9005', 1, 20000)).toBe(true);
      expect(stockOf('9005')).toBe(0);
      expect(lqBuy('lq_25', '9005', 1, 20000)).toBe(false);
      expect(bag['9005']).toBe(1);
      expect($G.GLOBAL_LQ_COUNT).toBe(29400);

      // 给创世神的贡品 (9001): initial stock 99999 -> buy 2 -> 99997
      expect(stockOf('9001')).toBe(99999);
      expect(lqBuy('lq_25', '9001', 2, 1000)).toBe(true);
      expect(stockOf('9001')).toBe(99997);
      expect(bag['9001']).toBe(2);
      expect($G.GLOBAL_LQ_COUNT).toBe(28400);

      // 周目凭证 (> 10000): disappears after purchase and rejects duplicate call
      expect(stockOf('10004')).toBe(1);
      expect(lqBuy('lq_25', '10004', 3, 100)).toBe(true);
      expect(sItems.has(10004)).toBe(true);
      expect(stockOf('10004')).toBeUndefined();
      expect(lqBuy('lq_25', '10004', 1, 100)).toBe(false);
      expect(bag['10004']).toBe(1);
      expect(savedBuys.length).toBe(5);

      // V1 save import carries over <= 10000 purchase counts into modData['ry.lqShopBought']
      const importedSave: any = { flags: {}, modData: {} };
      onImportV1({
        saves: [{ save: importedSave, v1: { modArchiveVersion: 0, index: 0, data: { ShopItems: { '9000': 2, '10004': 1 } } } }],
        files: {},
      });
      expect(importedSave.modData['ry.lqShopBought']).toEqual({ 'lq_25:9000': 2 });
    } finally {
      $G.GLOBAL_LQ_COUNT = prevLqCount;
      $G.GetLqShopItems = prevGetLq;
      $G.HasSItem = prevHasSItem;
      $G.AddSItem = prevAddSItem;
      $G.SaveSBuy = prevSaveSBuy;
      $G.GLOBAL_S_SHOP_ID = prevGlobalShop;
      $G.Jyx2 = prevJyx2;
    }
  });

  it('Row 361: buildGridFromBattleMeta handles 4-digit suffix groups, out-of-box default, swapped default, and battle9999 fallback', () => {
    // 1) Long numeric ID (349994) matches both Battlebox_5 AND battle9994 explicit slots, ignoring far default
    const box0 = makeCellsGrid(10, 10, 0, 0, 1.5);
    const box5 = makeCellsGrid(10, 10, 200, 200, 1.5);
    const grid349994 = buildGridFromBattleMeta(
      {
        battleCells: box0,
        battleBoxes: [
          { name: 'Battlebox_0', cells: box0 },
          { name: 'Battlebox_5', cells: box5 },
        ],
        battleSpawns: [
          { group: 'default', name: '0', x: 0, y: 0, z: 0 },
          { group: 'default', name: '1', x: 1.5, y: 0, z: 0 },
          { group: 'battle9994', name: '0_0', x: 204.5, y: 0, z: 204.5 },
          { group: 'battle9994', name: '0_1', x: 204.5, y: 0, z: 206.0 },
          { group: 'battle9994', name: '1_0', x: 210.5, y: 0, z: 210.5 },
          { group: 'battle9994', name: '1_1', x: 210.5, y: 0, z: 209.0 },
        ],
      },
      '349994'
    )!;
    expect(grid349994.originX).toBeCloseTo(199.25);
    expect(grid349994.playerSpawnOrder?.slice(0, 2)).toEqual([
      { col: 3, row: 3 },
      { col: 3, row: 4 },
    ]);
    expect(grid349994.enemySpawnOrder?.slice(0, 2)).toEqual([
      { col: 7, row: 7 },
      { col: 7, row: 6 },
    ]);
    // Out-of-box default at (0,0) must NOT clump overflow into (0,0)
    expect(grid349994.cells['0,0']).toBe('walkable');

    // 2) Out-of-box default (like 32 方台 120m away) falls back to in-box battle9999 instead of corner clumping
    const grid32 = buildGridFromBattleMeta(
      {
        battleCells: box5,
        battleSpawns: [
          { group: 'default', name: '0', x: 0, y: 0, z: 0 },
          { group: 'default', name: '1', x: 2, y: 0, z: 20 },
          { group: 'battle9999', name: '0_0', x: 203.0, y: 0, z: 203.0 },
          { group: 'battle9999', name: '1_0', x: 210.5, y: 0, z: 210.5 },
        ],
      },
      '32'
    )!;
    expect(grid32.playerSpawnOrder?.[0]).toEqual({ col: 2, row: 2 });
    expect(grid32.enemySpawnOrder?.[0]).toEqual({ col: 7, row: 7 });

    // 3) Full explicit formation (6+ P, 12+ E) with swapped default anchors skips Pass 2 completely
    const swappedSpawns: Array<{ group: string; name: string; x: number; y: number; z: number }> = [
      { group: 'default', name: '0', x: 12, y: 0, z: 12 }, // swapped into enemy side!
      { group: 'default', name: '1', x: 1.5, y: 0, z: 1.5 }, // swapped into player side!
    ];
    for (let i = 0; i < 6; i++) {
      swappedSpawns.push({ group: 'battle9999', name: `0_${i}`, x: 1.5, y: 0, z: i * 1.5 });
    }
    for (let i = 0; i < 12; i++) {
      swappedSpawns.push({
        group: 'battle9999',
        name: `1_${i}`,
        x: 12 + (i % 2) * 1.5,
        y: 0,
        z: Math.floor(i / 2) * 1.5,
      });
    }
    const grid51 = buildGridFromBattleMeta({ battleCells: makeCellsGrid(10, 10), battleSpawns: swappedSpawns }, '51')!;
    expect(grid51.playerSpawnOrder).toHaveLength(6);
    expect(grid51.enemySpawnOrder).toHaveLength(12);
    // Player spawns must ALL stay on col <= 2; Enemy spawns must ALL stay on col >= 7
    for (const c of grid51.playerSpawnOrder!) expect(c.col).toBeLessThanOrEqual(2);
    for (const c of grid51.enemySpawnOrder!) expect(c.col).toBeGreaterThanOrEqual(7);
  });

  it('Row 361: resolveDynamicBattleArena prefers explicit battleId for multi-arena maps', () => {
    const mod: ModPackage = ModPackageSchema.parse({
      meta: { id: 'test-dyn-bid', name: '测试', version: '1.0.0', author: 'a' },
      startSceneId: '0',
      protagonistId: '0',
      characters: [{ id: '0', name: '主角' }, { id: '1', name: '敌' }],
      skills: [
        {
          id: '1',
          name: '普通拳',
          category: 'quanzhang',
          coverType: 'POINT',
          castRange: 1,
          coverSize: 1,
          mpCost: 0,
          basePower: 100,
        },
      ],
      items: [],
      scenes: [{ id: '0', name: '村' }],
      battles: [
        {
          id: '349994',
          name: '竹林',
          sceneId: '0',
          enemies: [{ characterId: '1' }],
          battleSceneGltfUrl: 'assets/scenes/Jyx2Battle_34.glb',
          battleSceneMetaUrl: 'assets/scenes/Jyx2Battle_34.meta.json',
        },
        {
          id: '349999',
          name: '边关',
          sceneId: '0',
          enemies: [{ characterId: '1' }],
          battleSceneGltfUrl: 'assets/scenes/Jyx2Battle_34.glb',
          battleSceneMetaUrl: 'assets/scenes/Jyx2Battle_34.meta.json',
        },
      ],
    });
    expect(resolveDynamicBattleArena(mod, 'assets/scenes/Jyx2Battle_34.glb', '0', '349999').name).toBe('边关');
    expect(resolveDynamicBattleArena(mod, 'assets/scenes/Jyx2Battle_34.glb', '0', '349994').name).toBe('竹林');
    expect(resolveDynamicBattleArena(mod, undefined, '0', '349999').battleSceneGltfUrl).toBe(
      'assets/scenes/Jyx2Battle_34.glb'
    );
  });

  it('Row 361: audits all 77 xiaoxiami-chuang-jianghu battles for zero corner clumping or team swap', () => {
    const modDir = path.resolve(process.cwd(), 'local-mods/xiaoxiami-chuang-jianghu');
    const battlesPath = path.join(modDir, 'data/battles.json');
    if (!fs.existsSync(battlesPath)) return;

    const battles = JSON.parse(fs.readFileSync(battlesPath, 'utf8')) as Array<{
      id: string;
      name: string;
      battleSceneMetaUrl: string;
    }>;
    expect(battles.length).toBeGreaterThanOrEqual(77);

    const worldOf = (
      grid: NonNullable<ReturnType<typeof buildGridFromBattleMeta>>,
      coords: Array<{ col: number; row: number }>
    ) => {
      let sx = 0;
      let sz = 0;
      let n = 0;
      for (const c of coords) {
        const w = grid.worldCells?.[`${c.col},${c.row}`];
        if (!w) continue;
        sx += w.x;
        sz += w.z;
        n++;
      }
      return { x: sx / n, z: sz / n };
    };

    for (const b of battles) {
      const meta = JSON.parse(fs.readFileSync(path.join(modDir, b.battleSceneMetaUrl), 'utf8'));
      const idsToCheck = b.battleSceneMetaUrl.includes('Jyx2Battle_34') || b.battleSceneMetaUrl.includes('Jyx2Battle_35')
        ? [b.id]
        : [b.id, '9999'];

      for (const id of idsToCheck) {
        const grid = buildGridFromBattleMeta(meta, id);
        expect(grid, `${b.id} ${b.name} (id=${id})`).not.toBeNull();
        expect(grid!.playerSpawnOrder!.length, `${b.id} ${b.name} player count`).toBeGreaterThanOrEqual(6);
        expect(grid!.enemySpawnOrder!.length, `${b.id} ${b.name} enemy count`).toBeGreaterThanOrEqual(10);

        const p0 = grid!.playerSpawnOrder![0];
        const e0 = grid!.enemySpawnOrder![0];
        expect(`${p0.col},${p0.row}`, `${b.id} ${b.name} p0!=e0`).not.toBe(`${e0.col},${e0.row}`);

        const pc = worldOf(grid!, grid!.playerSpawnOrder!);
        const ec = worldOf(grid!, grid!.enemySpawnOrder!);
        // Check against battle9999 / exact suffix group orientation when present
        const grpName = id.length > 4 ? `battle${id.slice(-4)}` : 'battle9999';
        const grp = (meta.battleSpawns ?? []).filter((s: any) => s.group === grpName);
        const gp = grp.filter((s: any) => /^0_\d+$/.test(s.name));
        const ge = grp.filter((s: any) => /^1_\d+$/.test(s.name));
        if (gp.length >= 6 && ge.length >= 12) {
          const gpc = { x: gp.reduce((s: number, a: any) => s + a.x, 0) / gp.length, z: gp.reduce((s: number, a: any) => s + a.z, 0) / gp.length };
          const gec = { x: ge.reduce((s: number, a: any) => s + a.x, 0) / ge.length, z: ge.reduce((s: number, a: any) => s + a.z, 0) / ge.length };
          const rawSep = Math.hypot(gpc.x - gec.x, gpc.z - gec.z);
          if (rawSep >= 2.0) {
            expect(Math.hypot(pc.x - ec.x, pc.z - ec.z), `${b.id} ${b.name} team separation`).toBeGreaterThanOrEqual(2.0);
            expect(Math.hypot(pc.x - gpc.x, pc.z - gpc.z), `${b.id} ${b.name} P not swapped`).toBeLessThan(
              Math.hypot(pc.x - gec.x, pc.z - gec.z)
            );
            expect(Math.hypot(ec.x - gec.x, ec.z - gec.z), `${b.id} ${b.name} E not swapped`).toBeLessThan(
              Math.hypot(ec.x - gpc.x, ec.z - gpc.z)
            );
          }
        } else {
          expect(Math.hypot(pc.x - ec.x, pc.z - ec.z), `${b.id} ${b.name} team separation`).toBeGreaterThanOrEqual(2.0);
        }
      }
    }
  });
});
