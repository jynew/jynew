import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { elevateBuriedExitLights, pruneAncestorRedundantPaths } from '../../engine/pipeline/NativeSceneComposer';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

describe('Batch 2 regressions (Rows 174, 180, 184, 187, 191)', () => {
  it('supports columns widget in CustomPanel schema and UI (Row 174)', () => {
    const types = read('src/core/extensions/coreHookTypes.ts');
    expect(types).toContain("kind: 'columns'");
    const modal = read('src/ui/game/CustomModPanelModal.tsx');
    expect(modal).toContain('cp-columns');
    expect(modal).toContain("w.kind === 'columns'");
    const css = read('src/ui/game/customPanel.css');
    expect(css).toContain('.cp-columns');
    expect(css).toContain('.ink-cp--xl');
  });

  it('supports RolePanelExtraAction footer placement and keeps BagModal silver selectable for events (Rows 180, 184)', () => {
    const types = read('src/core/extensions/coreHookTypes.ts');
    expect(types).toContain("placement?: 'body' | 'footer'");
    const inv = read('src/ui/game/Inventory.tsx');
    expect(inv).toContain("act.placement === 'footer'");
    expect(inv).toContain("act.placement !== 'footer'");
    expect(inv).toContain('moneyItemId');
    expect(inv).toContain('runtime.silver');
    const invCss = read('src/ui/game/inventory.css');
    expect(invCss).not.toContain('.team-data .ink-actions button:first-child');
    expect(invCss).toContain('.team-data .ink-actions .ink-danger');
  });

  it('prunes ancestor-covered dynamic marker paths in O(n log n) (Row 187)', () => {
    const pruned = pruneAncestorRedundantPaths([
      'Camp/Tent/Bone_01',
      'Camp/Tent/Bone_02',
      'Camp/Tent',
      'Camp/Flag/Sub/Child',
      'Camp/Flag',
      'Camp/Flag2',
      'Camp/Tent',
      '',
    ]);
    expect(pruned).toEqual(['Camp/Flag', 'Camp/Tent', 'Camp/Flag2']);
  });

  it('elevates buried ExitLight meshes above navMesh floor (Row 191)', () => {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(2, 1, 2);
    const mat = new THREE.ShaderMaterial({ uniforms: { uTopFaceOnly: { value: 1 } } });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = 'ExitLight';
    mesh.position.set(0, 0, 0);
    root.add(mesh);

    // Flattened top Y = 0 + 0.5 * 0.16 = 0.08m; navMesh floor at y = 0.12m → should lift to minTopY = 0.16m (+0.08m)
    const elevated = elevateBuriedExitLights(root, {
      sceneName: '34_kongtongpai',
      navMesh: {
        vertices: [-10, 0.12, -10, 10, 0.12, -10, 0, 0.12, 10],
        indices: [0, 1, 2],
      },
    } as never);
    expect(elevated).toBe(1);
    expect(mesh.position.y).toBeCloseTo(0.08, 4);

    // Second pass should be a no-op once already above floor + 0.04m
    const secondPass = elevateBuriedExitLights(root, {
      sceneName: '34_kongtongpai',
      navMesh: {
        vertices: [-10, 0.12, -10, 10, 0.12, -10, 0, 0.12, 10],
        indices: [0, 1, 2],
      },
    } as never);
    expect(secondPass).toBe(0);
  });
});
