import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyJyx2GameplayFixups } from '../../../scripts/jyx2ImportFixups';
import { NavMeshPathfinder } from '../../engine/character/NavMeshPathfinder';
import { applyNativeWuxiaMaterials } from '../../engine/pipeline/NativeMaterialSystem';
import { elevateBuriedExitLights } from '../../engine/pipeline/NativeSceneComposer';

describe('GitHub Issues #1538-#1541 regressions (Heilongtan, Tianningsi, Meizhuang, Yuanyang)', () => {
  it('#1540: renders secret entrance vertical lightbeams (dilaoEnterance) as full columns while keeping ExitLight as top-face exit slabs', () => {
    const group = new THREE.Group();

    const makeMat = () => {
      const m = new THREE.MeshStandardMaterial({
        name: 'LB_WuMingGu',
        color: new THREE.Color(0.958, 0.89, 0.487),
        opacity: 0.7569,
        transparent: true,
      });
      m.userData = { jyx2Shader: 'lightbeam', lbWidth: 7.46, lbTweak: 7.85 };
      return m;
    };

    const entrance = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 9.37, 12), makeMat());
    entrance.name = 'dilaoEnterance';
    entrance.position.set(-3.81, 4.28, -11.7);
    group.add(entrance);

    const exitSlab = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 5), makeMat());
    exitSlab.name = 'ExitLight';
    exitSlab.position.set(-35.46, 0.0, 5.4);
    group.add(exitSlab);

    applyNativeWuxiaMaterials(group, { defaultShader: 'static' });

    const entranceMat = entrance.material as unknown as THREE.ShaderMaterial;
    const exitMat = exitSlab.material as unknown as THREE.ShaderMaterial;
    expect(entranceMat.isShaderMaterial).toBe(true);
    expect(entranceMat.uniforms.uTopFaceOnly.value).toBe(0);
    expect(exitMat.isShaderMaterial).toBe(true);
    expect(exitMat.uniforms.uTopFaceOnly.value).toBe(1);

    // elevateBuriedExitLights must only touch ExitLight slabs, leaving vertical columns alone
    const beforeY = entrance.position.y;
    elevateBuriedExitLights(group, {
      navMesh: {
        vertices: [-10, 0.27, -20, 0, 0.27, -20, 0, 0.27, 0, -40, 0.5, 0, -30, 0.5, 0, -30, 0.5, 10],
        indices: [0, 1, 2, 3, 4, 5],
      },
    } as never);
    expect(entrance.position.y).toBe(beforeY);
  });

  it('#1540: WASD / joystick moveAlongNavMesh smoothly funnels through Meizhuang narrow 0.27m doorways to the cushion room', () => {
    const metaPath = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'jyx2-3d',
      'scenes',
      'jyx2',
      '55_meizhuang.meta.json'
    );
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const pf = new NavMeshPathfinder(meta.navMesh, 8, meta.navObstacles);

    const walkStraight = (start: { x: number; y: number; z: number }, dx: number, dz: number, steps = 90) => {
      let pos = { ...start };
      for (let i = 0; i < steps; i++) {
        const next = pf.moveAlongNavMesh(pos, pos.x + dx, pos.z + dz);
        pos = { x: next.x, y: next.y, z: next.z };
      }
      return pos;
    };

    // Door 1 (Door_04 (2), visual gap 1.25m, NavMesh neck 0.27m at z=0): off-center pure -Z and isometric W+A
    const d1Pure = walkStraight({ x: -7.5, y: 0.27, z: 0.8 }, 0, -0.15);
    expect(d1Pure.z).toBeLessThan(-1.0);

    const d1WA = walkStraight({ x: -7.5, y: 0.27, z: 0.8 }, -0.067 * 0.15, -0.998 * 0.15);
    expect(d1WA.z).toBeLessThan(-1.0);

    // Door 2 (Door_04 (7), visual gap 1.25m, NavMesh neck 0.27m at z=-3.07..-3.60): both left and right off-center
    const d2LeftPure = walkStraight({ x: -6.3, y: 0.27, z: -2.4 }, 0, -0.15);
    expect(d2LeftPure.z).toBeLessThan(-4.5);

    const d2LeftWA = walkStraight({ x: -6.3, y: 0.27, z: -2.4 }, -0.067 * 0.15, -0.998 * 0.15);
    expect(d2LeftWA.z).toBeLessThan(-4.5);

    const d2RightPure = walkStraight({ x: -4.5, y: 0.27, z: -2.4 }, 0, -0.15);
    expect(d2RightPure.z).toBeLessThan(-4.5);
  });

  it('#1539 / #1540 / #1541: applyJyx2GameplayFixups and public/mods/jyx2.json configure clear names, blade-slot wall bindings, and range', () => {
    const mockScenes: Array<{
      id: string;
      npcs: Array<{
        id: string;
        displayName: string;
        interactRadius?: number;
        targetNodePaths?: string[];
      }>;
      triggers: unknown[];
    }> = [
      {
        id: '6',
        npcs: [{ id: 'npc_6_0_0', displayName: '机关(0)' }],
        triggers: [],
      },
      {
        id: '55',
        npcs: [{ id: 'npc_55_19_7', displayName: 'cushion-ori' }],
        triggers: [],
      },
      {
        id: '79',
        npcs: [
          {
            id: 'npc_79_0_0',
            displayName: '机关(0)',
            interactRadius: 1.6,
            targetNodePaths: ['Level/Bake/Static/79_Shandong/layer_0/cluster_12/xxz1(Clone)'],
          },
          {
            id: 'npc_79_1_1',
            displayName: '机关(1)',
            interactRadius: 1.6,
            targetNodePaths: ['Level/Bake/Static/79_Shandong/layer_0/cluster_12/xxz1(Clone)'],
          },
        ],
        triggers: [],
      },
    ];
    const fixes = applyJyx2GameplayFixups(mockScenes as never, {});
    expect(fixes).toBe(4);
    expect(mockScenes[0].npcs[0].displayName).toBe('水盆');
    expect(mockScenes[1].npcs[0].displayName).toBe('蒲团');
    expect(mockScenes[2].npcs[0].displayName).toBe('石壁刀孔（长刀）');
    expect(mockScenes[2].npcs[0].interactRadius).toBe(2.8);
    expect(mockScenes[2].npcs[0].targetNodePaths).toContain(
      'Level/Bake/Static/79_Shandong/layer_0/cluster_12/xxz2(Clone)'
    );
    expect(mockScenes[2].npcs[1].displayName).toBe('石壁刀孔（短刀）');
    expect(mockScenes[2].npcs[1].interactRadius).toBe(2.8);
    expect(mockScenes[2].npcs[1].targetNodePaths).toContain(
      'Level/Bake/Static/79_Shandong/layer_0/cluster_13/xxz1(Clone)'
    );

    const jyx2Path = path.resolve(process.cwd(), 'public', 'mods', 'jyx2.json');
    if (fs.existsSync(jyx2Path)) {
      const mod = JSON.parse(fs.readFileSync(jyx2Path, 'utf8'));
      const s6 = mod.scenes.find((s: { id: string }) => s.id === '6');
      const s55 = mod.scenes.find((s: { id: string }) => s.id === '55');
      const s79 = mod.scenes.find((s: { id: string }) => s.id === '79');
      expect(s6?.npcs.find((n: { id: string }) => n.id === 'npc_6_0_0')?.displayName).toBe('水盆');
      expect(s55?.npcs.find((n: { id: string }) => n.id === 'npc_55_19_7')?.displayName).toBe('蒲团');
      const n790 = s79?.npcs.find((n: { id: string }) => n.id === 'npc_79_0_0');
      const n791 = s79?.npcs.find((n: { id: string }) => n.id === 'npc_79_1_1');
      expect(n790?.displayName).toBe('石壁刀孔（长刀）');
      expect(n790?.interactRadius).toBeGreaterThanOrEqual(2.8);
      expect(n790?.targetNodePaths).toContain(
        'Level/Bake/Static/79_Shandong/layer_0/cluster_12/xxz2(Clone)'
      );
      expect(n791?.displayName).toBe('石壁刀孔（短刀）');
      expect(n791?.interactRadius).toBeGreaterThanOrEqual(2.8);
      expect(n791?.targetNodePaths).toContain(
        'Level/Bake/Static/79_Shandong/layer_0/cluster_13/xxz1(Clone)'
      );
    }
  });
});
