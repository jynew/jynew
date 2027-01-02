import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBattleState,
  executeRest,
  executeSkill,
  getActiveUnit,
} from '../presets/classicWuxia/battleEngine';
import { packProtectedModEnvelope } from '../mod/modProtection';
import { serializeModToProjectFiles } from '../mod/modProjectFormat';
import { createRoleInstance } from '../rpg/roleLogic';
import {
  buildCatalogEntryFromWorkshopItem,
  JYX3_STEAM_APP_ID,
  type SteamWorkshopItemPayload,
} from '../store/steamWorkshop';
import {
  getRuntimeAssetContextVersion,
  registerAssetCacheInvalidator,
} from '../../assets/assetResolver';
import {
  getActiveMediaPackModId,
  storeMediaPackEntriesInWebDb,
} from '../../platform/mediaPacks';
import { TEST_MOD } from './fixtures/testModFixture';

const mockState = vi.hoisted(() => ({
  tauri: false,
  recentPaths: [] as string[],
  savedBlobs: new Map<string, { data: ArrayBuffer; mimeType: string }>(),
  portablePayloads: new Map<
    string,
    { baseJson: string; modId: string; assetCount: number; totalBytes: number }
  >(),
}));

vi.mock('../../platform/storage', async (importActual) => {
  const actual = await importActual<typeof import('../../platform/storage')>();
  return {
    ...actual,
    isTauriRuntime: () => mockState.tauri,
    addRecentLocalProjectPath: (p: string) => {
      mockState.recentPaths.push(p);
      return mockState.recentPaths;
    },
    listRecentLocalProjectPaths: () => [...mockState.recentPaths],
    saveModAssetBlob: async (modId: string, relPath: string, data: ArrayBuffer, mimeType: string) => {
      mockState.savedBlobs.set(`${modId}::${relPath}`, { data, mimeType });
      return true;
    },
    getModAssetBlob: async (modId: string, relPath: string) => {
      const hit = mockState.savedBlobs.get(`${modId}::${relPath}`);
      return hit ? { buffer: hit.data, mimeType: hit.mimeType } : null;
    },
    listModAssetKeys: async (modId: string) =>
      Array.from(mockState.savedBlobs.keys())
        .filter((k) => k.startsWith(`${modId}::`))
        .map((k) => k.slice(modId.length + 2)),
  };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    if (cmd === 'load_portable_mod_from_path') {
      const hit = mockState.portablePayloads.get(String(args.filePath));
      if (!hit) throw new Error(`Missing mock archive payload: ${String(args.filePath)}`);
      return hit;
    }
    if (cmd === 'get_default_projects_dir') return 'D:\\ws';
    if (cmd === 'has_staged_mod_assets') return true;
    if (cmd === 'list_mod_project_assets') return [];
    throw new Error(`Unexpected Tauri command: ${cmd}`);
  },
}));

import {
  importExternalModelFiles,
  notifyModAssetsReplaced,
  openLocalProjectFromPath,
  readModPackageFromLocalEntry,
  resolveLocalProjectAssetUrl,
  resolveLocalProjectAssetUrlSync,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';

describe('Feedback Row 365 — Unique battle popup IDs & unmount guard (no stuck lifesteal label)', () => {
  it('generates strictly unique popup IDs across AoE lifesteal/reflect/MP deltas and executeRest', () => {
    const mod = structuredClone(TEST_MOD);
    const aoeSkill = mod.skills.find((s) => s.coverType === 'CROSS' || s.coverType === 'RHOMBUS')!;
    expect(aoeSkill).toBeTruthy();
    aoeSkill.coverType = 'RHOMBUS';
    aoeSkill.coverSize = 3;
    aoeSkill.castRange = 6;
    aoeSkill.mpCost = 0;
    aoeSkill.tiliCost = 0;
    aoeSkill.healPower = 0;

    const battle = mod.battles[0];
    const heroDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
    const hero = createRoleInstance(heroDef);
    hero.hp = Math.max(10, Math.floor(hero.maxHp * 0.4));
    hero.mp = Math.floor(hero.maxMp * 0.8);
    hero.skills = [{ skillId: aoeSkill.id, level: 1, exp: 0 }];

    const state = createBattleState(battle, [hero], mod);
    state.grid = { ...state.grid, cols: 12, rows: 12, cells: {} };
    const caster = state.units.find((u) => u.team === 'player')!;
    caster.col = 5;
    caster.row = 5;
    caster.role.qinggong = 9999;

    const e1 = state.units.find((u) => u.team === 'enemy')!;
    e1.col = 5;
    e1.row = 6;
    e1.alive = true;
    e1.role.hp = 500;
    const e2 = {
      ...structuredClone(e1),
      unitId: `${e1.unitId}_dup`,
      col: 6,
      row: 5,
      alive: true,
      role: { ...structuredClone(e1.role), hp: 500 },
    };
    state.units = [caster, e1, e2];
    state.turnOrder = [caster.unitId, e1.unitId, e2.unitId];
    state.activeUnitIndex = 0;
    caster.hasActed = false;
    caster.hasMoved = false;

    const hookStub = {
      hasHook: (name: string) => name === 'battle.calcSkillDamage',
      invokeHookSync: () => ({
        damage: 50,
        lifestealHp: 20,
        reflectDamage: 5,
        casterMpDelta: 10,
      }),
      emitHookSync: () => undefined,
      getRegisteredModIds: () => ['test'],
    };

    const res = executeSkill(
      state,
      caster.unitId,
      aoeSkill.id,
      { col: 5, row: 5 },
      mod,
      () => 0,
      false,
      hookStub as never
    );
    expect(res.ok).toBe(true);
    const popups = res.state.lastPopups;
    const lsPopups = popups.filter((p) => p.text.includes('吸血'));
    expect(lsPopups.length, JSON.stringify({ popups, logs: res.state.logs, skill: aoeSkill.id })).toBeGreaterThanOrEqual(2);
    expect(new Set(popups.map((p) => p.id)).size).toBe(popups.length);

    // executeRest with both HP and MP recovery also produces unique IDs
    const restState = structuredClone(state);
    const active = getActiveUnit(restState)!;
    active.role.tili = 80;
    active.role.hp = Math.floor(active.role.maxHp * 0.5);
    active.role.mp = Math.floor(active.role.maxMp * 0.5);
    const restRes = executeRest(restState, active.unitId, mod, () => 0.5);
    expect(restRes.ok).toBe(true);
    expect(new Set(restRes.state.lastPopups.map((p) => p.id)).size).toBe(
      restRes.state.lastPopups.length
    );
  });

  it('guards GamePlayView popup rendering inside {battle && (...)} with monotonic keys', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'ui', 'game', 'GamePlayView.tsx'),
      'utf8'
    );
    expect(src).toContain('popupSeqRef');
    expect(src).toContain('{battle && (');
    expect(src).toContain('labelFeed.set([])');
  });
});

describe('Feedback Row 366 — Steam Workshop ZIP metadata, tags, launch & recent-list isolation', () => {
  beforeEach(() => {
    mockState.tauri = false;
    mockState.recentPaths = [];
    mockState.portablePayloads.clear();
  });

  it('surfaces jyx3ModTags, author, version, and protected flag on catalog entries', () => {
    const payload: SteamWorkshopItemPayload = {
      publishedFileId: '99001122',
      appId: JYX3_STEAM_APP_ID,
      title: '测试加密包',
      description: 'desc',
      author: '',
      tags: ['V2.0'],
      subscribed: true,
      installed: true,
      downloading: false,
      downloadPending: false,
      needsUpdate: false,
      compatibility: 'jyx3-single-file',
      projectPath: 'D:\\ws\\99001122\\secret.zip',
      projectFormat: 'single-file',
      jyx3ModId: 'secret_zip_mod',
      jyx3ModName: '秘境测试',
      jyx3ModVersion: '1.8.0',
      jyx3ModAuthor: '作者A',
      jyx3ModTags: ['武侠', '高自由度', 'V2.0'],
      jyx3ModProtected: true,
      sourceOrigin: 'subscribed',
    };
    const entry = buildCatalogEntryFromWorkshopItem(payload);
    expect(entry.author).toBe('作者A');
    expect(entry.version).toBe('1.8.0');
    expect(entry.protected).toBe(true);
    expect(entry.tags).toContain('武侠');
    expect(entry.tags).toContain('高自由度');
    expect(entry.tags).not.toContain('V2.0');
  });

  it('opens plain, protected, and multi-file ZIP MODs cleanly without polluting recent projects', async () => {
    mockState.tauri = true;

    const plainMod = structuredClone(TEST_MOD);
    plainMod.meta.id = 'zip_plain_test';
    mockState.portablePayloads.set('D:\\ws\\1\\demo.zip', {
      baseJson: JSON.stringify(plainMod),
      modId: plainMod.meta.id,
      assetCount: 1,
      totalBytes: 12,
    });
    const plainRes = await openLocalProjectFromPath('D:\\ws\\1\\demo.zip', {
      forPlay: true,
      recordRecent: false,
    });
    expect(plainRes.ok ? '' : plainRes.error).toBe('');
    expect(plainRes.binding?.format).toBe('single-file');

    const protectedEnv = packProtectedModEnvelope(plainMod);
    mockState.portablePayloads.set('D:\\ws\\2\\secret.zip', {
      baseJson: JSON.stringify(protectedEnv),
      modId: plainMod.meta.id,
      assetCount: 0,
      totalBytes: 0,
    });
    const secRes = await openLocalProjectFromPath('D:\\ws\\2\\secret.zip', {
      forPlay: true,
      recordRecent: false,
    });
    expect(secRes.ok ? '' : secRes.error).toBe('');
    expect(secRes.binding?.format).toBe('single-file');

    mockState.portablePayloads.set('D:\\ws\\3\\multi.zip', {
      baseJson: JSON.stringify({
        __jyx3ProjectFiles: true,
        files: serializeModToProjectFiles(plainMod),
        assetPaths: ['assets/portraits/a.png'],
      }),
      modId: plainMod.meta.id,
      assetCount: 1,
      totalBytes: 16,
    });
    const multiRes = await openLocalProjectFromPath('D:\\ws\\3\\multi.zip', {
      forPlay: true,
      recordRecent: false,
    });
    expect(multiRes.ok ? '' : multiRes.error).toBe('');
    expect(multiRes.binding?.format).toBe('single-file');

    // Workshop entry read via readModPackageFromLocalEntry must not enter recentLocalProjectPaths
    const wsEntry = buildCatalogEntryFromWorkshopItem({
      publishedFileId: '123456',
      appId: JYX3_STEAM_APP_ID,
      title: 'WS Demo',
      description: '',
      author: 'A',
      tags: ['V2.0'],
      subscribed: true,
      installed: true,
      downloading: false,
      downloadPending: false,
      needsUpdate: false,
      compatibility: 'jyx3-single-file',
      projectPath: 'D:\\ws\\1\\demo.zip',
      projectFormat: 'single-file',
      sourceOrigin: 'subscribed',
    });
    const readWs = await readModPackageFromLocalEntry(wsEntry, { forPlay: true });
    expect(readWs.mod.meta.id).toBe('zip_plain_test');
    expect(mockState.recentPaths).toEqual([]);
  });
});

describe('Feedback Row 367 — Web import auto-refresh, targeted blob eviction & SW bypass', () => {
  beforeEach(() => {
    mockState.tauri = false;
    mockState.savedBlobs.clear();
  });

  it('bumps context version on importExternalModelFiles without evicting unrelated blob URLs', async () => {
    const modId = 'web_refresh_mod';
    const binding = { backend: 'browser-idb' as const, modId, format: 'storage' as const };
    setActiveModAssetContext(binding, modId);

    mockState.savedBlobs.set(`${modId}::assets/portraits/keep.png`, {
      data: new Uint8Array([1, 2, 3]).buffer,
      mimeType: 'image/png',
    });
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    let seq = 0;
    const revoked: string[] = [];
    URL.createObjectURL = vi.fn(() => `blob:test/${++seq}`);
    URL.revokeObjectURL = vi.fn((u: string) => {
      revoked.push(u);
    });
    try {
      const keepBlob = await resolveLocalProjectAssetUrl(binding, modId, 'assets/portraits/keep.png');
      expect(keepBlob).toBe('blob:test/1');

      const vBefore = getRuntimeAssetContextVersion();
      const glbFile = new File([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], 'hero.glb', {
        type: 'model/gltf-binary',
      });
      const res = await importExternalModelFiles(binding, modId, [glbFile], 'character');
      expect(res.ok).toBe(true);
      expect(getRuntimeAssetContextVersion()).toBeGreaterThan(vBefore);
      expect(revoked).not.toContain(keepBlob);
      expect(resolveLocalProjectAssetUrlSync(binding, modId, 'assets/portraits/keep.png')).toBe(
        keepBlob
      );
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('invalidates registered caches and syncs activeMediaPackModId on MOD/pack imports', async () => {
    const hits: Array<string | undefined> = [];
    const unregister = registerAssetCacheInvalidator((url) => hits.push(url));
    try {
      const v0 = getRuntimeAssetContextVersion();
      notifyModAssetsReplaced('mod_x');
      expect(getRuntimeAssetContextVersion()).toBeGreaterThan(v0);
      expect(hits.length).toBeGreaterThanOrEqual(1);

      const hitsBeforePack = hits.length;
      const v1 = getRuntimeAssetContextVersion();
      const packRes = await storeMediaPackEntriesInWebDb('pack_mod_9', 'voices', [
        { relPath: 'hello.png', bytes: new Uint8Array([137, 80, 78, 71]) },
      ]);
      expect(packRes.ok).toBe(true);
      expect(getActiveMediaPackModId()).toBe('pack_mod_9');
      expect(getRuntimeAssetContextVersion()).toBeGreaterThan(v1);
      expect(hits.length).toBeGreaterThan(hitsBeforePack);
    } finally {
      unregister();
    }
  });

  it('bypasses SW runtime cache for /__jyx3_fs__/ and ?rev= requests', () => {
    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public', 'jyx3-sw.js'), 'utf8');
    expect(sw).toContain("url.pathname.includes('/__jyx3_fs__/')");
    expect(sw).toContain("url.searchParams.has('rev')");
  });
});
