import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CharacterDefSchema,
  ItemDefSchema,
  ModPackageSchema,
  SceneDefSchema,
  type ModPackage,
} from '../schema/modSchema';
import { SceneVfxSystem } from '../../engine/pipeline/SceneVfxSystem';
import { isPointInsideTrigger } from '../../engine/WuxiaEngine';
import { playModVideo, registerVideoOverlay, stopAllModVideos, useMediaStore } from '../../store/mediaStore';
import { stepRollCheatBuffer } from '../../ui/game/TitleScreen';
import { useGameStore } from '../../store/gameStore';
import { applyExpAndLevelUp } from '../rpg/roleLogic';
import { createRoleInstance } from '../rpg/roleLogic';

describe('QQ Docs feedback round rows 213–221', () => {
  it('Row 213: useTactics allows accept on focused tactical button and BattleHUD completes data-default chain', () => {
    const tacticsSrc = fs.readFileSync(path.resolve(__dirname, '../../ui/game/useTactics.ts'), 'utf-8');
    expect(tacticsSrc).toContain("active.closest('[data-game-scope=\"tactical\"]')");
    expect(tacticsSrc).toContain("if (!manual) return true;");

    const hudSrc = fs.readFileSync(path.resolve(__dirname, '../../ui/game/BattleHUD.tsx'), 'utf-8');
    expect(hudSrc).toContain("const hasMoveDefault = canMove && shown('move');");
    expect(hudSrc).toContain("data-default={(!hasMoveDefault && index === -1 && !shown('item')) || undefined}");
  });

  it('Row 214: CustomModPanelModal columns reuse renderActionBtn and customPanel.css has press feedback', () => {
    const modalSrc = fs.readFileSync(path.resolve(__dirname, '../../ui/game/CustomModPanelModal.tsx'), 'utf-8');
    expect(modalSrc).not.toContain("cp-btn--${act.tone ?? 'default'}");
    expect(modalSrc).toContain('items.map((act) => renderActionBtn(act, true))');

    const css = fs.readFileSync(path.resolve(__dirname, '../../ui/game/customPanel.css'), 'utf-8');
    expect(css).toContain('.cp-btn:active:not(:disabled)');
    expect(css).toContain('transition:');
  });

  it('Row 215: eventlog / scriptid / trace debug commands toggle eventTraceEnabled and clearDebugLogs works', async () => {
    const gs = useGameStore.getState();
    useGameStore.setState({ eventTraceEnabled: false, debugLogs: [] });
    await gs.runDebugCommand('eventlog 1');
    expect(useGameStore.getState().eventTraceEnabled).toBe(true);
    await gs.runDebugCommand('trace 0');
    expect(useGameStore.getState().eventTraceEnabled).toBe(false);
    await gs.runDebugCommand('scriptid 1');
    expect(useGameStore.getState().eventTraceEnabled).toBe(true);
    await gs.runDebugCommand('eventlog');
    expect(useGameStore.getState().eventTraceEnabled).toBe(false);

    useGameStore.setState({
      debugLogs: [{ level: 'info', message: 'test', timestamp: Date.now() }],
    });
    useGameStore.getState().clearDebugLogs();
    expect(useGameStore.getState().debugLogs).toEqual([]);
  });

  it('Row 218: playModVideo defaults skipLockMs to 2000 and allows explicit 0 override', () => {
    const unregister = registerVideoOverlay();
    try {
      void playModVideo('assets/video/test.mp4');
      expect(useMediaStore.getState().activeVideo?.skipLockMs).toBe(2000);
      void playModVideo('assets/video/test.mp4', { skipLockMs: 0 });
      expect(useMediaStore.getState().activeVideo?.skipLockMs).toBe(0);
      void playModVideo('assets/video/test.mp4', { skipLockMs: -50 });
      expect(useMediaStore.getState().activeVideo?.skipLockMs).toBe(0);
    } finally {
      stopAllModVideos('ended');
      unregister();
    }
    const overlaySrc = fs.readFileSync(path.resolve(__dirname, '../../ui/game/VideoOverlay.tsx'), 'utf-8');
    expect(overlaySrc).toContain('onPlaying={() => scheduleUnlock(video.skipLockMs)}');
    expect(overlaySrc).toContain('video.skippable && canSkip');
  });

  it('Row 219: SceneVfxEmitterSchema validates and SceneVfxSystem toggles emitter visibility', () => {
    const sc = SceneDefSchema.parse({
      id: '50',
      name: '阎基居',
      sceneVfx: [
        {
          id: 'vfx_50_beisu_smoke',
          kind: 'smoke',
          targetNodePath: 'Level/Dynamic/香炉',
          position: { x: 13.798, y: 1.932, z: -1.789 },
          color: '#49CF4D',
          opacity: 0.55,
          size: 1,
          speed: 0.25,
          lifetime: 6,
          spread: 0.08,
          maxParticles: 30,
          prewarm: true,
        },
      ],
    });
    expect(sc.sceneVfx).toHaveLength(1);
    const sys = new SceneVfxSystem(sc.sceneVfx);
    expect(sys.getEmitterIds()).toEqual(['vfx_50_beisu_smoke']);
    expect(sys.isEmitterVisible('vfx_50_beisu_smoke')).toBe(true);
    sys.update(0.05, null);
    sys.setEmitterVisible('vfx_50_beisu_smoke', false);
    expect(sys.isEmitterVisible('vfx_50_beisu_smoke')).toBe(false);
    sys.dispose();
  });

  it('Row 220: stepRollCheatBuffer matches baberuth, suppresses a/e/r along prefix, and preserves standalone r', () => {
    // Standalone r must NOT be suppressed.
    expect(stepRollCheatBuffer('', 'r').suppress).toBe(false);

    let buf = '';
    const keys = 'baberuth'.split('');
    const results = keys.map((k) => {
      const r = stepRollCheatBuffer(buf, k, false);
      buf = r.buf;
      return r;
    });
    expect(results[1].suppress).toBe(true); // 'a' after 'b'
    expect(results[3].suppress).toBe(true); // 'e' after 'bab'
    expect(results[4].suppress).toBe(true); // 'r' after 'babe'
    expect(results.slice(0, 7).every((r) => !r.triggered)).toBe(true);
    expect(results[7].triggered).toBe(true); // 'h' completes 'baberuth'
    expect(results[7].buf).toBe('');

    // Repeat event ignored.
    expect(stepRollCheatBuffer('babe', 'r', true)).toEqual({
      buf: 'babe',
      triggered: false,
      suppress: false,
    });
  });

  it('Row 216 & 221-7: WuxiaEngine guards alpha-test temp outlines, hierarchy visibility, and object id 0 labels', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../engine/WuxiaEngine.ts'), 'utf-8');
    expect(src).toContain('!mats.some((m) => m && (m.transparent || m.alphaTest > 0.01))');
    expect(src).toContain('isAlphaTestHitTransparent(');
    expect(src).toContain('isActiveNavObstacleNode(');
    expect(src).toContain("matchingNpc.entityKind === 'object' && matchingNpc.characterId === '0'");
    expect(src).toContain('!this.isHierarchyVisible(h.object)');
    expect(src).toContain('!this.isHierarchyVisible(m)');
  });

  it('Row 221-3: Yaowangzhuang trig_49_1_0 halfExtents excludes spawn, passout, and blue flower', () => {
    const jyx2Path = path.resolve(process.cwd(), 'public/mods/jyx2.json');
    if (!fs.existsSync(jyx2Path)) return;
    const jyx2 = JSON.parse(fs.readFileSync(jyx2Path, 'utf-8')) as ModPackage;
    const sc49 = jyx2.scenes.find((s) => s.id === '49')!;
    const trig1 = sc49.triggers.find((t) => t.id === 'trig_49_1_0')!;
    expect(trig1.halfExtents).toEqual({ x: 1, z: 25 });
    expect(isPointInsideTrigger(-32.41, 9.87, trig1, 0)).toBe(false); // spawn
    expect(isPointInsideTrigger(-30.0, 10.0, trig1, 0)).toBe(false); // passout
    expect(isPointInsideTrigger(-27.18, 5.58, trig1, 0)).toBe(false); // blue flower
    expect(isPointInsideTrigger(-26.5, 6.17, trig1, 0)).toBe(false); // walkable beside blue flower
    expect(isPointInsideTrigger(-24.18, 10.98, trig1, 0)).toBe(true); // doorway wall
  });

  it('Row 221-5: applyExpAndLevelUp logs harmony message when manual setsMpType=harmony', () => {
    const charDef = CharacterDefSchema.parse({
      id: '0',
      name: '主角',
      level: 1,
      maxHp: 100,
      maxMp: 100,
      attack: 20,
      defence: 20,
      qinggong: 20,
      mpType: 'yang',
      skills: [],
    });
    const role = createRoleInstance(charDef);
    role.xiulianItemId = '41';
    const item = ItemDefSchema.parse({
      id: '41',
      name: '十八泥偶',
      type: 'manual',
      expNeeded: 10,
      setsMpType: 'harmony',
    });
    const mod = ModPackageSchema.parse({
      meta: { id: 'test-harmony', name: 'test-harmony', version: '1.0.0', author: 'test' },
      protagonistId: '0',
      startSceneId: '0',
      scenes: [{ id: '0', name: 's0', terrainSize: 20, spawnPoint: { x: 0, y: 0, z: 0 } }],
      characters: [charDef],
      skills: [
        {
          id: '1',
          name: '拳法',
          category: 'quanzhang',
          coverType: 'POINT',
          castRange: 1,
          coverSize: 1,
          mpCost: 0,
          basePower: 10,
        },
      ],
      items: [item],
      battles: [],
      shops: [],
      events: [],
      scripts: {},
    });
    const res = applyExpAndLevelUp(role, 200, mod, []);
    expect(res.role.mpType).toBe('harmony');
    expect(res.logs.some((l) => l.includes('内力已调和'))).toBe(true);
  });
});
