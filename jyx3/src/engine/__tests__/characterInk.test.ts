import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { characterInkProfile } from '../character/CharacterInk';
import { shadeCloth } from '../character/CharacterOcclusion';
import { expressions, inkProfiles, type InkProfile } from '../character/inkProfiles';

describe('character material details', () => {
  it('keeps all authored eye layouts on the shared atlas and checks geometry before applying them', () => {
    const variants = new Set<string>();
    for (const [key, [style, x, y, z, spacing, mouth, ...checks]] of Object.entries(inkProfiles)) {
      expect(key).toMatch(/:\d+$/);
      expect([x, y, z, spacing, mouth, ...checks].every(Number.isFinite)).toBe(true);
      expect(spacing).not.toBe(0);
      expect(mouth).toBeGreaterThan(0);
      expect(expressions).toContain(style);
      variants.add(style);
    }
    expect(variants.size).toBe(16);
    // A mod can reuse a stock material name and even have the same number of vertices.
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2961 * 3), 3));
    const mat = new THREE.MeshStandardMaterial({ name: 'ZhuJue1 1' });
    mat.userData.jyx2Shader = 'character';
    expect(characterInkProfile(new THREE.SkinnedMesh(geo, mat), mat)).toBeUndefined();
    expect(characterInkProfile(new THREE.Mesh(geo, mat), mat)).toBeUndefined();
  });

  it('accepts Meshopt precision loss in every stock body but rejects a different layout', () => {
    for (const [key, profile] of Object.entries(inkProfiles)) {
      const count = Number(key.slice(key.lastIndexOf(':') + 1));
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      geo.setAttribute('position', pos);
      const mat = new THREE.MeshStandardMaterial({ name: key.slice(0, key.lastIndexOf(':')) });
      mat.userData.jyx2Shader = 'character';
      const body = new THREE.SkinnedMesh(geo, mat);
      const delta = Math.abs(profile[4]) * 0.002;
      pos.setX(0, profile[6] + delta);
      pos.setY(count >> 1, profile[7] - delta);
      pos.setZ(count - 1, profile[8]);
      expect(characterInkProfile(body, mat), key).toBe(profile);
      pos.setZ(count - 1, profile[8] + delta * 10);
      expect(characterInkProfile(body, mat), key).toBeUndefined();
    }
  });

  it('shades cloth creases once, eases off at the face, and preserves geometry and authored colors', () => {
    const profile: InkProfile = ['calm', 0, 0.25, 0, 0.03, 0.06, 0, 0, 0];
    const geo = new THREE.PlaneGeometry(1, 1, 40, 40);
    const pos = geo.getAttribute('position'), normal = geo.getAttribute('normal');
    // Another layer of fabric casts a short-range shadow.
    for (const attr of [pos, normal]) {
      const data = new Float32Array(attr.count * 6);
      data.set(attr.array);
      data.set(attr.array, attr.count * 3);
      if (attr === pos) {
        for (let i = attr.count * 3 + 2; i < data.length; i += 3) data[i] += 0.06;
      }
      geo.setAttribute(attr === pos ? 'position' : 'normal', new THREE.BufferAttribute(data, 3));
    }
    const original = geo.getAttribute('position').array.slice();
    expect(shadeCloth(geo, profile)).toBe(true);
    const tint = geo.getAttribute('color');
    expect(tint.normalized).toBe(true);
    expect(tint.count).toBe(2 * pos.count);
    expect(tint.getX(30 * 41 + 20)).toBeLessThan(tint.getX(10 * 41 + 20));
    expect(tint.getX(30 * 41 + 20)).toBeLessThan(0.98);
    expect(shadeCloth(geo, profile)).toBe(true);
    expect(geo.getAttribute('color')).toBe(tint);
    expect(geo.getAttribute('position').array).toEqual(original);
    const authored = geo.clone();
    const before = authored.getAttribute('color');
    expect(shadeCloth(authored, profile)).toBe(false);
    expect(authored.getAttribute('color')).toBe(before);
  });
});
