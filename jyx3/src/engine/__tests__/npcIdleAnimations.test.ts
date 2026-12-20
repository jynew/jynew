import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SCENES_ROOT = path.resolve(process.cwd(), 'public', 'assets', 'jyx2-3d', 'scenes');
const SCENES_DIR = path.join(SCENES_ROOT, 'jyx2');

interface GlbParsed {
  json: {
    buffers?: Array<{ byteLength: number; uri?: string }>;
    bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
    accessors?: Array<{ bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }>;
    nodes?: Array<{ name?: string; children?: number[]; skin?: number; mesh?: number }>;
    skins?: Array<{ joints: number[] }>;
    animations?: Array<{
      name?: string;
      samplers: Array<{ input: number; output: number }>;
      channels: Array<{ sampler: number; target: { node?: number; path: string } }>;
    }>;
  };
  binLen: number;
}

function parseGlb(filePath: string): GlbParsed {
  const buf = fs.readFileSync(filePath);
  expect(buf.readUInt32LE(0)).toBe(0x46546c67);
  expect(buf.readUInt32LE(4)).toBe(2);
  expect(buf.readUInt32LE(8)).toBe(buf.length);
  const jsonLen = buf.readUInt32LE(12);
  expect(jsonLen % 4).toBe(0);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const binOff = 20 + jsonLen;
  const binLen = binOff + 8 <= buf.length ? buf.readUInt32LE(binOff) : 0;
  expect(binLen % 4).toBe(0);
  return { json, binLen };
}

describe('Scene GLB NPC idle animations', () => {
  it('ensures every embedded NPC body skin across all exported scenes (jyx2, sample, xiastart_roguelike) has valid animation channels', () => {
    const modDirs = ['jyx2', 'sample', 'xiastart_roguelike']
      .map((m) => ({ m, dir: path.join(SCENES_ROOT, m) }))
      .filter(({ dir }) => fs.existsSync(dir));
    expect(modDirs.length).toBeGreaterThanOrEqual(2);

    const missingBodyNpcs: string[] = [];

    for (const { m, dir } of modDirs) {
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.glb'));
      if (m === 'jyx2') expect(files.length).toBeGreaterThan(50);

      for (const f of files) {
        const { json, binLen } = parseGlb(path.join(dir, f));
        const nodes = json.nodes ?? [];
        const skins = json.skins ?? [];
        const anims = json.animations ?? [];
        const bvs = json.bufferViews ?? [];
        const accs = json.accessors ?? [];

        if (json.buffers?.length && !json.buffers[0].uri) {
          expect(json.buffers[0].byteLength).toBeLessThanOrEqual(binLen);
        }
        for (const bv of bvs) {
          const off = bv.byteOffset ?? 0;
          const targetBufLen = json.buffers?.[bv.buffer]?.byteLength ?? binLen;
          expect(off + bv.byteLength).toBeLessThanOrEqual(targetBufLen);
        }

        const animatedNodes = new Set<number>();
        for (const a of anims) {
          for (const ch of a.channels) {
            expect(ch.sampler).toBeGreaterThanOrEqual(0);
            expect(ch.sampler).toBeLessThan(a.samplers.length);
            const smp = a.samplers[ch.sampler];
            expect(smp.input).toBeLessThan(accs.length);
            expect(smp.output).toBeLessThan(accs.length);
            if (typeof ch.target.node === 'number') {
              expect(ch.target.node).toBeLessThan(nodes.length);
              animatedNodes.add(ch.target.node);
            }
          }
        }

        const parent = new Map<number, number>();
        nodes.forEach((n, idx) => (n.children ?? []).forEach((c) => parent.set(c, idx)));

        skins.forEach((sk, si) => {
          const owner = nodes.findIndex((n) => n.skin === si);
          const rootIdx = owner >= 0 ? (parent.get(owner) ?? owner) : -1;
          const rootName = rootIdx >= 0 ? (nodes[rootIdx]?.name ?? '') : '';
          if (rootName === 'Doll_1') return;
          if (sk.joints.length <= 4 && sk.joints.every((j) => /^Bone\d+$/.test(nodes[j]?.name ?? ''))) {
            return;
          }
          const hasAnim = sk.joints.some((j) => animatedNodes.has(j));
          if (!hasAnim) {
            missingBodyNpcs.push(`${m}/${f}::${rootName}`);
          }
        });
      }
    }

    expect(missingBodyNpcs).toEqual([]);
  }, 15_000);

  it('keeps idle tracks on Yanji (50_yanjiju) and Xiaoer (40_yuelaikezhan, 60_longmenkezhan)', () => {
    for (const [sceneFile, npcName] of [
      ['50_yanjiju.glb', 'yanji'],
      ['40_yuelaikezhan.glb', '小二'],
      ['60_longmenkezhan.glb', '小二'],
    ] as const) {
      const { json } = parseGlb(path.join(SCENES_DIR, sceneFile));
      const nodes = json.nodes ?? [];
      const npcIdx = nodes.findIndex((n) => n.name === npcName);
      expect(npcIdx).toBeGreaterThanOrEqual(0);

      const subtree = new Set<number>();
      const stack = [npcIdx];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        subtree.add(cur);
        for (const c of nodes[cur]?.children ?? []) stack.push(c);
      }

      const targetedChannels = (json.animations ?? []).flatMap((a) =>
        a.channels.filter((ch) => typeof ch.target.node === 'number' && subtree.has(ch.target.node))
      );
      expect(targetedChannels.length).toBeGreaterThanOrEqual(10);
    }
  });
});
