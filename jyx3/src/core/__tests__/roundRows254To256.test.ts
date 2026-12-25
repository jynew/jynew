import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractBuffTextColor,
  isEmptyBuffText,
  listBuffBadges,
  setBuffDefSource,
} from '../battle/battleBuffs';
import { BuffIcon, BuffList, buffTitle } from '../../ui/game/BuffBadges';
import { resolveCameraFollowPosition } from '../../engine/WuxiaEngine';
import {
  collectProtectedNodes,
  indexGlbNodePaths,
  optimizeStaticSceneBatches,
  optimizeStaticSkinnedGroups,
} from '../../engine/pipeline/NativeSceneComposer';
import { applyNativeWuxiaMaterials } from '../../engine/pipeline/NativeMaterialSystem';

afterEach(() => setBuffDefSource(() => undefined));

describe('Rows 254-256 regression tests', () => {
  it('Row 254: BuffText drives color and stack visibility (only show stacks when $n placeholder is present)', () => {
    setBuffDefSource(() => [
      {
        id: 'ry.buff.41',
        name: '魅惑',
        kind: 'debuff',
        text: '<color=#64ff00>魅惑</color>',
      },
      {
        id: 'ry.buff.2',
        name: '斗转',
        kind: 'buff',
        text: '<color=#DD2222>斗转$n</color>',
      },
      {
        id: 'ry.buff.44',
        name: '占位',
        kind: 'debuff',
        text: '<color=#64ff00></color>',
      },
      {
        id: 'plain_stack',
        name: '流血',
        kind: 'debuff',
        color: '#a8473a',
      },
    ]);

    expect(extractBuffTextColor('<color=#64ff00>魅惑</color>')).toBe('#64ff00');
    expect(isEmptyBuffText('<color=#64ff00></color>')).toBe(true);
    expect(isEmptyBuffText('<color=#64ff00>魅惑</color>')).toBe(false);

    const unit = {
      buffs: {
        'ry.buff.41': 2,
        'ry.buff.2': 3,
        'ry.buff.44': 2,
        plain_stack: 4,
      },
    };
    const badges = listBuffBadges(unit);
    const charm = badges.find((b) => b.id === 'ry.buff.41')!;
    const douzhuan = badges.find((b) => b.id === 'ry.buff.2')!;
    const plain = badges.find((b) => b.id === 'plain_stack')!;

    expect(charm.color).toBe('#64ff00');
    expect(charm.showStacks).toBe(false);
    expect(charm.text).toBe('<color=#64ff00>魅惑</color>');
    expect(buffTitle(charm)).toBe('魅惑');

    expect(douzhuan.color).toBe('#DD2222');
    expect(douzhuan.showStacks).toBe(true);
    expect(douzhuan.text).toBe('<color=#DD2222>斗转3</color>');
    expect(buffTitle(douzhuan)).toContain('3');

    expect(plain.showStacks).toBe(true);

    // BuffIcon: charm (no $n) must NOT show .buff-stack; douzhuan ($n) MUST show .buff-stack
    const charmIconHtml = renderToStaticMarkup(React.createElement(BuffIcon, { badge: charm }));
    expect(charmIconHtml).toContain('--buff-color:#64ff00');
    expect(charmIconHtml).not.toContain('buff-stack');

    const douzhuanIconHtml = renderToStaticMarkup(React.createElement(BuffIcon, { badge: douzhuan }));
    expect(douzhuanIconHtml).toContain('--buff-color:#DD2222');
    expect(douzhuanIconHtml).toContain('class="buff-stack">3</span>');

    // BuffList: charm displays BuffText color without × 2; douzhuan displays 斗转3 in red; empty text buff skipped
    const listHtml = renderToStaticMarkup(React.createElement(BuffList, { unit }));
    expect(listHtml).toContain('#64ff00');
    expect(listHtml).toContain('魅惑');
    expect(listHtml).not.toContain('× 2');
    expect(listHtml).toContain('斗转3');
    expect(listHtml).toContain('#DD2222');
    expect(listHtml).not.toContain('占位');
    expect(listHtml).toContain('流血');
    expect(listHtml).toContain('× 4');
  });

  it('Row 255: resolveCameraFollowPosition prefers live relocated scene node over stale baked dynamicMarkers', () => {
    const meta = {
      dynamicMarkers: [
        {
          name: '嵩山弟子15',
          path: 'Level/NPC/嵩山弟子15',
          x: -9.52,
          y: 0.5,
          z: 11.53,
        },
      ],
    };

    // After jyx2_FixMapObject("嵩山派弟子离开", 1) moves 嵩山弟子15 outside the hall:
    const movedPos = resolveCameraFollowPosition(
      'Level/NPC/嵩山弟子15',
      (p) => (p === 'Level/NPC/嵩山弟子15' ? { x: -43.39, y: 0.5, z: 28.68 } : null),
      meta
    );
    expect(movedPos).toEqual({ x: -43.39, y: 0.5, z: 28.68 });

    // Falls back to dynamicMarkers only when no live scene node exists
    const fallbackPos = resolveCameraFollowPosition('Level/NPC/嵩山弟子15', () => null, meta);
    expect(fallbackPos).toEqual({ x: -9.52, y: 0.5, z: 11.53 });
  });

  it('Row 256: optimizeStaticSceneBatches never steals BakedStaticSkinned or single-NPC rigs out of toggle containers', () => {
    const root = new THREE.Group();
    const glbRoot = new THREE.Group();
    glbRoot.name = 'Level';
    root.add(glbRoot);

    const npcRoot = new THREE.Group();
    npcRoot.name = 'NPC';
    glbRoot.add(npcRoot);

    const wave1 = new THREE.Group();
    wave1.name = '第1波';
    npcRoot.add(wave1);

    const kublai = new THREE.Group();
    kublai.name = '忽必烈';
    kublai.position.set(84.5, 0, 4.4);
    npcRoot.add(kublai);

    const makeSkinGeo = (w: number) => {
      const g = new THREE.BoxGeometry(w, 2, w);
      const vCount = g.getAttribute('position').count;
      const idx = new Uint16Array(vCount * 4);
      const wgt = new Float32Array(vCount * 4);
      for (let i = 0; i < vCount; i++) wgt[i * 4] = 1;
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4));
      return g;
    };

    const soldierMat = new THREE.MeshStandardMaterial({ name: '黑色', color: 0x333333 });
    soldierMat.userData = { jyx2Shader: 'character', outlineWidth: 0.03, outlineColor: '#000000' };
    const captainMat = new THREE.MeshStandardMaterial({ name: '蓝色', color: 0x2266dd });
    captainMat.userData = { jyx2Shader: 'character', outlineWidth: 0.03, outlineColor: '#000000' };
    const goldMat = new THREE.MeshStandardMaterial({ name: '金色', color: 0xffcc22 });
    goldMat.userData = { jyx2Shader: 'character', outlineWidth: 0.03, outlineColor: '#000000' };

    const soldierGeo = makeSkinGeo(1);
    const makeSkinned = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, x: number) => {
      const bone = new THREE.Bone();
      bone.name = `${name}_Bone`;
      const holder = new THREE.Group();
      holder.name = name;
      holder.position.set(x, 0, 0);
      const sk = new THREE.SkinnedMesh(geo, mat);
      sk.name = `${name}_Mesh`;
      sk.add(bone);
      sk.bind(new THREE.Skeleton([bone]));
      holder.add(sk);
      return holder;
    };

    // Wave 1: 28 identical soldiers + 4 unique captain submeshes sharing captainMat (arr.length === 1 each)
    for (let i = 0; i < 28; i++) {
      wave1.add(makeSkinned(`Soldier_${i}`, soldierGeo, soldierMat, i * 2));
    }
    for (let c = 0; c < 4; c++) {
      wave1.add(makeSkinned(`CaptainPart_${c}`, makeSkinGeo(0.5 + c * 0.1), captainMat, 5));
    }

    // Single NPC (忽必烈): 6 unique skinned parts sharing goldMat + 1 horse static mesh
    for (let k = 0; k < 6; k++) {
      kublai.add(makeSkinned(`KublaiPart_${k}`, makeSkinGeo(0.6 + k * 0.05), goldMat, 0));
    }
    const horse = new THREE.Mesh(new THREE.BoxGeometry(1, 1.5, 2), soldierMat);
    horse.name = '马_435';
    kublai.add(horse);

    applyNativeWuxiaMaterials(glbRoot, { defaultShader: 'static', enableOutlines: true });
    const { nodesByPath } = indexGlbNodePaths(glbRoot);
    const protectedSet = collectProtectedNodes(
      glbRoot,
      nodesByPath,
      ['Level/NPC/第1波', 'Level/NPC/忽必烈'],
      []
    );
    const explicitIndividualNodes = new Set<THREE.Object3D>([kublai]);

    const skRes = optimizeStaticSkinnedGroups(glbRoot, [], explicitIndividualNodes, 24, protectedSet);
    const stRes = optimizeStaticSceneBatches(glbRoot, protectedSet, root, 24);

    // Wave 1 crowd (32 skinned meshes) was batched inside wave1, while single NPC 忽必烈 (6 < 24) stayed native
    expect(skRes.bakedSkinnedCount).toBe(32);
    expect(stRes.mergedCount).toBe(0);
    expect(stRes.instancedCount).toBe(0);
    expect(root.getObjectByName('StaticBatchedScene')).toBeUndefined();

    // Every BakedStaticSkinned_* in wave1 stayed visible inside wave1 and kept its linked outline
    const bakedInWave1 = wave1.children.filter((c) => c.name.startsWith('BakedStaticSkinned_') && !c.name.endsWith('_Outline'));
    expect(bakedInWave1.length).toBe(4);
    for (const b of bakedInWave1) {
      expect(b.visible).toBe(true);
      expect(b.userData._jyx2OutlineMesh).toBeTruthy();
      expect(protectedSet.has(b)).toBe(true);
    }

    // Hiding wave1 and 忽必烈 must hide 100% of visible meshes across the entire composed root
    wave1.visible = false;
    kublai.visible = false;
    const leftoverVisible: string[] = [];
    root.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh) leftoverVisible.push(o.name);
    });
    expect(leftoverVisible).toEqual([]);
  });
});
