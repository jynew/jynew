import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { optimizeStaticSceneBatches } from '../../engine/pipeline/NativeSceneComposer';
import { createRoleInstance, limitRoleAttrs } from '../presets/classicWuxia/roleLogic';
import { createBlankMod } from '../../data/blankMod';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

describe('Round rows 189–204 regressions', () => {
  it('re-reads runtime after battle.onBattleEnd so MOD flag/modData updates persist (Row 189)', () => {
    const store = read('src/store/gameStore.ts');
    expect(store).toContain('const latestRt = get().runtime ?? rt;');
    expect(store).toContain('...latestRt, party, inventory, silver: Math.max(0, latestRt.silver + silverGain)');
    const engine = read('src/engine/WuxiaEngine.ts');
    expect(engine).toContain("this.env.setOverrides(this.atmosphereFor(this.currentSceneDef, false));");
  });

  it('supports generic particleTexture / particleScale weather options (Row 192)', () => {
    const sdk = read('src/sdk/index.ts');
    expect(sdk).toContain('particleTexture?: string | string[];');
    expect(sdk).toContain('secondaryParticleTexture?: string | string[];');
    const particles = read('src/engine/pipeline/AtmosphereParticles.ts');
    expect(particles).toContain('setTexture(');
    expect(particles).toContain('uMapTiles');
    const rig = read('src/engine/pipeline/EnvironmentRig.ts');
    expect(rig).toContain('this.particles.setTexture(');
    expect(rig).toContain('this.secondaryParticles.setTexture(');
  });

  it('forwards hitUnitIds into BattleVfxRequest.targetUnitIds and filters AOE ally hit anims (Row 194)', () => {
    const store = read('src/store/gameStore.ts');
    expect(store).toContain('targetUnitIds: res.hitUnitIds');
    expect(store).toContain('targetUnitIds: skillRes.hitUnitIds');
    expect(store).toContain('targetUnitIds: r2.hitUnitIds');
    expect(store).toContain('targetUnitIds: result.hitUnitIds');
    expect(store).toContain('targetUnitIds: psnRes.hitUnitIds');
    const view = read('src/ui/game/GamePlayView.tsx');
    expect(view).toContain('targetUnitIds: pendingVfx.targetUnitIds');
    const renderer = read('src/engine/battle/BattleStageRenderer.ts');
    expect(renderer).toContain('const hitSet = req.targetUnitIds ? new Set(req.targetUnitIds) : null;');
    expect(renderer).toContain('u.team !== attacker.team');
  });

  it('scales poison immunity antiPoison checks by attrCaps.antiPoison and guards AI 0-heal buffs (Rows 195, 199)', () => {
    const engine = read('src/core/presets/classicWuxia/battleEngine.ts');
    expect(engine).toContain('Math.floor(antiCap * 0.9)');
    expect(engine).toContain('target.role.antiPoison < caps.antiPoison');
    expect(engine).toContain("hooks?.hasHook('battle.calcSkillSupport')");
    expect(engine).toContain('if (estHp <= 0) continue;');
  });

  it('respects equipment maxHp/maxMp caps when clamping hp/mp in limitRoleAttrs (Row 196)', () => {
    const mod = createBlankMod();
    const baseRole = {
      ...createRoleInstance(mod.characters[0]),
      maxHp: 800,
      hp: 1200,
      maxMp: 500,
      mp: 750,
    };
    const clampedBase = limitRoleAttrs(baseRole, true, null);
    expect(clampedBase.hp).toBe(800);
    expect(clampedBase.mp).toBe(500);

    const clampedWithEquip = limitRoleAttrs(baseRole, true, null, { maxHp: 1200, maxMp: 800 });
    expect(clampedWithEquip.hp).toBe(1200);
    expect(clampedWithEquip.mp).toBe(750);
  });

  it('flushes EngineCore resize synchronously before post.render() instead of scheduling an async RAF (Row 197)', () => {
    const core = read('src/engine/core/EngineCore.ts');
    expect(core).toContain('public flushPendingResize(): boolean');
    expect(core).not.toContain('resizeRafId');
    const engine = read('src/engine/WuxiaEngine.ts');
    expect(engine).toContain('const resizedBeforeTick = this.core.flushPendingResize();');
    expect(engine).toContain('this.core.recordFrameTime(rawFrameMs);');
    const view = read('src/ui/game/GamePlayView.tsx');
    expect(view).toContain('isTimelineActive,');
  });

  it('never hides parent meshes that own child meshes during static batching (Row 200)', () => {
    const root = new THREE.Group();
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const childGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const childMat = new THREE.MeshBasicMaterial({ color: 0x888888 });

    let trackedChild: THREE.Mesh | null = null;
    for (let i = 0; i < 4; i++) {
      const parentWall = new THREE.Mesh(sharedGeo, sharedMat);
      parentWall.name = `Wall_24_${i}`;
      parentWall.position.set(-23.8, 0, i * 2);
      if (i === 0) {
        const childWindow = new THREE.Mesh(childGeo, childMat);
        childWindow.name = 'Window_02';
        childWindow.position.set(-2, 1, 0);
        parentWall.add(childWindow);
        trackedChild = childWindow;
      }
      root.add(parentWall);
    }
    const batchParent = new THREE.Group();
    root.updateMatrixWorld(true);
    optimizeStaticSceneBatches(root, new Set(), batchParent, 24);

    // Verify trackedChild and all its ancestors remain visible.
    let cur: THREE.Object3D | null = trackedChild;
    expect(cur).not.toBeNull();
    while (cur && cur !== root) {
      expect(cur.visible).toBe(true);
      cur = cur.parent;
    }
  });

  it('uses closest-center secretNavs selection and initializes areaMask before setNavMesh (Row 203)', () => {
    const engine = read('src/engine/WuxiaEngine.ts');
    expect(engine).toContain('let bestDist = Infinity;');
    expect(engine).toContain('if (d <= sn.radius && d < bestDist)');
    const preInitIdx = engine.indexOf('let initMask = NAV_AREA_NORMAL;');
    const setNavIdx = engine.indexOf('this.player.setNavMesh(nav);', preInitIdx);
    expect(preInitIdx).toBeGreaterThan(-1);
    expect(setNavIdx).toBeGreaterThan(preInitIdx);
  });
});
