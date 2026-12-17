import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fitCostume } from '../character/Costume';
import { inkProfiles } from '../character/inkProfiles';
import { jadeMeshes } from '../pipeline/jadeMeshes';

describe('Sculta fittings', () => {
  it('preserves closed solids and the opening of the jade ring at millimetre precision', () => {
    for (const part of Object.values(jadeMeshes).flat()) {
      const edges = new Map<string, number>();
      const { vertices, faces } = part;
      const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      expect(faces.length % 3).toBe(0);
      for (let i = 0; i < faces.length; i += 3) {
        for (let j = 0; j < 3; ++j) {
          const a = faces[i + j], b = faces[i + (j + 1) % 3];
          points[j].fromArray(vertices, a * 3);
          const key = Math.min(a, b) + '-' + Math.max(a, b);
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
        expect(new THREE.Triangle(...points).getArea(), part.name).toBeGreaterThan(0);
      }
      expect([...edges.values()].every(n => n === 2), part.name).toBe(true);
      const euler = vertices.length / 3 - edges.size + faces.length / 3;
      expect(euler, part.name).toBe(part.name === 'bi' ? 0 : 2);
    }
  });

  it('keeps the original body and decodes packed web skin weights for the same skinned draw', () => {
    const body = new THREE.PlaneGeometry(.3, .4);
    const profile = inkProfiles['TaoLiuYi:2701'];
    const size = body.getAttribute('position').count;
    const indices = new THREE.Uint16BufferAttribute(new Uint16Array(size * 4), 4);
    const weights = new THREE.Uint8BufferAttribute(new Uint8Array(size * 4), 4, true);
    const colours = new THREE.Uint8BufferAttribute(new Uint8Array(size * 3).fill(220), 3, true);
    for (let i = 0; i < size; ++i) {
      indices.setXYZW(i, 3, 7, 0, 0);
      weights.setXYZW(i, .6, .4, 0, 0);
    }
    body.setAttribute('skinIndex', indices);
    body.setAttribute('skinWeight', weights);
    body.setAttribute('color', colours);
    const hero = inkProfiles['ZhuJue1 1:2961'];
    const protagonist = fitCostume(body, 'ZhuJue1 1', hero);
    const points = protagonist.getAttribute('position');
    const unit = Math.abs(hero[4]) / 36.667;
    // The original avatar is Z-up. Only the belt and its hanging cord may add vertices.
    expect(points.count).toBeGreaterThan(size);
    for (let i = size; i < points.count; i++) {
      const belowEyesMm = (hero[2] - points.getZ(i)) / unit;
      expect(belowEyesMm).toBeGreaterThan(500);
      expect(belowEyesMm).toBeLessThan(800);
    }

    const plain = body.clone();
    const fitted = fitCostume(plain, 'TaoLiuYi', profile);
    expect(fitted).not.toBe(plain);
    expect(fitCostume(plain, 'TaoLiuYi', profile)).toBe(fitted);
    expect(fitCostume(body, 'Custom', profile)).toBe(body);
    expect(body.getAttribute('position').count).toBe(size);
    expect(fitted.getIndex()!.count).toBeGreaterThan(body.getIndex()!.count);
    const attrs = fitted.attributes;
    for (const a of Object.values(attrs)) expect(a.count).toBe(attrs.position.count);
    for (let i = size; i < attrs.position.count; ++i) {
      expect(attrs.skinIndex.getY(i)).toBe(7);
      expect(attrs.skinWeight.getY(i)).toBeCloseTo(.4);
      expect(attrs.uv.getX(i)).toBeLessThan(-15);
    }
    expect(attrs.color.getX(0)).toBeCloseTo(220 / 255);
    expect(attrs.uv.getX(0)).toBe(body.getAttribute('uv').getX(0));
  });
});
