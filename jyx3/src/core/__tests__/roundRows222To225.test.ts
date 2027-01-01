import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioEngine } from '../../assets/audioEngine';
import { resolveMovePlayerTarget } from '../../engine/WuxiaEngine';
import { useGameStore } from '../../store/gameStore';
import { playModVideo, registerVideoOverlay, stopAllModVideos, useMediaStore } from '../../store/mediaStore';
import { createRoleInstance } from '../rpg/roleLogic';
import { TEST_MOD } from './fixtures/testModFixture';

afterEach(() => {
  stopAllModVideos();
  audioEngine.setMuted(false, { persist: false });
  audioEngine.setBgmVolume(0.45, { persist: false });
  audioEngine.setSfxVolume(0.6, { persist: false });
  useGameStore.getState().exitToStore();
  vi.unstubAllGlobals();
});

describe('QQ Docs feedback round rows 222–225 (+ row 71)', () => {
  it('Row 222: battle.getPartySelectConfig does not force protagonist when battleDef.teamMates is empty', async () => {
    const sysPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/scripts/rules/system.ts');
    if (fs.existsSync(sysPath)) {
      const sysSrc = fs.readFileSync(sysPath, 'utf-8');
      expect(sysSrc).not.toContain('[...ctx.requiredIds, ...last]');
      expect(sysSrc).toContain('[...battleTeamMates, ...last]');
    }

    const mod = structuredClone(TEST_MOD);
    const extra = mod.characters.find((c) => c.id !== mod.protagonistId)!;
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        let last = ['${extra.id}'];
        export default defineMod((sdk) => {
          sdk.hook('battle.getPartySelectConfig', (ctx, next) => {
            const tm = (ctx.battleDef?.teamMates ?? []).map(String).filter((id) => ctx.party.some((r) => r.characterId === id));
            const keepLast = last.filter((id) => ctx.party.some((r) => r.characterId === id));
            return { ...next(ctx), leaderOptional: true, preselect: [...new Set([...tm, ...keepLast])].slice(0, ctx.maxPartySize) };
          });
        });
      `,
    };
    const bEmpty = mod.battles[0];
    bEmpty.teamMates = [];
    bEmpty.autoTeamMates = [];
    delete bEmpty.battleSceneGltfUrl;
    bEmpty.maxPartySize = 4;

    const store = useGameStore.getState();
    store.setActiveMod(mod);
    store.startNewGame();
    await vi.waitFor(() => expect(useGameStore.getState().modExtensionRuntime).not.toBeNull());
    const rt = useGameStore.getState().runtime!;
    useGameStore.setState({ runtime: { ...rt, party: [...rt.party, createRoleInstance(extra)] } });

    vi.stubGlobal('window', globalThis);
    void useGameStore.getState().runDebugCommand(`battle ${bEmpty.id}`);
    await vi.waitFor(() => expect(useGameStore.getState().pendingBattleSelect).not.toBeNull());
    const sel = useGameStore.getState().pendingBattleSelect!;
    expect(sel.requiredIds).toEqual([]);
    expect(sel.config?.preselect).toEqual([extra.id]);
    useGameStore.getState().resolveBattlePartySelect(null);
  });

  it('Row 223: playModVideo uses max(bgmVolume, sfxVolume) and VideoOverlay guards async pending & AbortError', () => {
    const unregister = registerVideoOverlay();
    try {
      audioEngine.setMuted(false, { persist: false });
      audioEngine.setBgmVolume(0, { persist: false });
      audioEngine.setSfxVolume(0.6, { persist: false });
      void playModVideo('assets/video/李莫愁.mp4', { skippable: true });
      expect(useMediaStore.getState().activeVideo?.volume).toBeCloseTo(0.6, 5);
      expect(useMediaStore.getState().activeVideo?.muted).toBe(false);
      stopAllModVideos();

      audioEngine.setBgmVolume(0, { persist: false });
      audioEngine.setSfxVolume(0, { persist: false });
      void playModVideo('assets/video/王语嫣.mp4', { skippable: true });
      expect(useMediaStore.getState().activeVideo?.volume).toBe(0);
      stopAllModVideos();

      audioEngine.setBgmVolume(0.5, { persist: false });
      audioEngine.setSfxVolume(0.8, { persist: false });
      audioEngine.setMuted(true, { persist: false });
      void playModVideo('assets/video/程英.mp4', { skippable: true });
      expect(useMediaStore.getState().activeVideo?.muted).toBe(true);
    } finally {
      unregister();
    }

    const overlaySrc = fs.readFileSync(path.resolve(__dirname, '../../ui/game/VideoOverlay.tsx'), 'utf-8');
    expect(overlaySrc).toContain('useResolvedAsset(video.path)');
    expect(overlaySrc).toContain('const src = pending ? \'\' : resolvedSrc;');
    expect(overlaySrc).toContain("err.name === 'AbortError'");
    expect(overlaySrc).toContain("err.name === 'NotAllowedError'");
    expect(overlaySrc).toContain('armGestureUnmute');
  });

  it('Row 224 / Row 71: jy_ry-v2 21_heilongtan.glb embeds stone road with valid meshopt bounds and local texture', () => {
    const glbPath = path.resolve(process.cwd(), 'local-mods/jy_ry-v2/assets/scenes/21_heilongtan.glb');
    if (!fs.existsSync(glbPath)) return;
    const buf = fs.readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const bin = buf.subarray(20 + jsonLen + 8);

    // Row 352 restored 4 missing shore-connecting stones (stone 66/232/235/236): 233 -> 237.
    const stoneNode = gltf.nodes.find((n: any) => n.name === 'stone' && Array.isArray(n.children) && n.children.length === 237);
    expect(stoneNode).toBeTruthy();
    expect(stoneNode.extras?.hiddenByDefault).toBe(true);
    expect(stoneNode.children?.length).toBe(237);

    // No ../../shared/ URIs allowed in standalone MOD GLB.
    for (const b of gltf.buffers ?? []) {
      expect(String(b.uri ?? '')).not.toContain('shared/');
    }
    for (const im of gltf.images ?? []) {
      expect(String(im.uri ?? '')).not.toContain('shared/');
    }
    const stoneTexPath = path.resolve(path.dirname(glbPath), 'tex/c63f15fa19cd.webp');
    expect(fs.existsSync(stoneTexPath)).toBe(true);

    // Every meshopt bufferView pointing into buffer 0 must be within the embedded BIN chunk.
    for (const bv of gltf.bufferViews ?? []) {
      const ext = bv.extensions?.EXT_meshopt_compression;
      if (ext && ext.buffer === 0) {
        expect((ext.byteOffset ?? 0) + ext.byteLength).toBeLessThanOrEqual(bin.length);
      }
    }
  });

  it('Row 225: resolveMovePlayerTarget scopes Level/Triggers lookup ahead of NavigateObjs', () => {
    const metaBase = {
      dynamicMarkers: [{ name: '1', path: 'Level/NavigateObjs/1', x: 91.29, y: 1.81, z: 0.23, rotY: 0 }],
    };

    // Primary path: via meta.spawns
    const viaSpawns = resolveMovePlayerTarget(
      '1',
      'Level/Triggers',
      {
        ...metaBase,
        spawns: [{ name: '1', x: 48.206, y: 0.64, z: 3.77, rotY: 0 }],
      },
      null
    );
    expect(viaSpawns).toEqual({ x: 48.206, y: 0.64, z: 3.77, rotY: 0 });

    // Fallback path: via meta.events when spawns lacks entry
    const viaEvents = resolveMovePlayerTarget(
      '1',
      'Level/Triggers',
      {
        ...metaBase,
        spawns: [],
        events: [{ name: '1', eventIndex: 1, nodePath: 'Level/Triggers/1', x: 48.206, y: 0.64, z: 3.77, rotY: 0 }],
      },
      null
    );
    expect(viaEvents).toEqual({ x: 48.206, y: 0.64, z: 3.77, rotY: 0 });

    // Fallback path: via sceneDef.npcs eventIndex
    const viaSceneDef = resolveMovePlayerTarget(
      '1',
      'Level/Triggers',
      { ...metaBase, spawns: [], events: [] },
      { npcs: [{ eventIndex: 1, position: { x: 48.206, y: 0.64, z: 3.77 }, rotY: 0 }] }
    );
    expect(viaSceneDef).toEqual({ x: 48.206, y: 0.64, z: 3.77, rotY: 0 });
  });
});
