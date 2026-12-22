import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createStoryContext } from '../../sdk/story';
import { createCharacterMotion } from '../character/CharacterMotion';
import { connectJyx2Motions, Jyx2MotionBank, jyx2ModelName } from '../character/Jyx2MotionBank';
import { bindStoryPose } from '../character/StoryMotion';

function packedFixture() {
  const take = (id: number, start: number) => ({ id, name: 'pose' + id, duration: 1, count: 2, start });
  const header = Buffer.from(JSON.stringify({
    version: 1,
    defaults: { idle: 1, walk: 2, move: 2, worldIdle: [1, 1], die: [2] },
    controllers: { sit: 1 },
    battleTransforms: { spider: [20, 20, 20, 0, -1, 0, 0] },
    curves: [[0, 4, 3]],
    rigs: { actor: [{ n: 'body:hip', c: 0, w: [0.1, 0.5], s: 0.5, fix: [[2, 3, 1, 0]] }] },
    local: {}, clips: { 1: take(1, 0), 2: take(2, 2) },
    skills: {
      sample: { '1': { name: '甲', idle: 1, attack: 2, move: -1 } },
      other: { '1': { name: '乙', idle: 2, attack: 1, move: 1 } },
    },
  }));
  const poses = new Int16Array([
    1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 1, 1, 2, 2, 0, 0, 0, 0,
  ]);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(header.byteLength);
  return gzipSync(Buffer.concat([
    length, header, Buffer.alloc(header.length % 2), Buffer.from(poses.buffer),
  ]));
}

function fixture() {
  return new Jyx2MotionBank(packedFixture());
}

describe('JYX2 motion playback', () => {
  it('ships decodable movement, combat and story tracks without a local Unity export', () => {
    const bank = new Jyx2MotionBank(readFileSync('public/assets/jyx2-3d/motion.bin'));
    const sword = bank.display('jyx2-sample-ducheng', '1')!;
    const story = bank.index.timelines['[Timeline]ka460_金蛇山洞_拔金蛇剑'][0];
    for (const id of [bank.index.defaults.walk, sword.idle, sword.attack, bank.index.defaults.hurt]) {
      expect(bank.clip('Zhujue', id)?.tracks.length).toBeGreaterThan(0);
    }
    expect(bank.clip(story.model, story.id)?.tracks.length).toBeGreaterThan(0);
    expect(bank.index.battleTransforms?.Chengkun).toHaveLength(7);
  });

  it('restores authored battle size and facing only on the visual model', () => {
    const bank = fixture();
    const unit = new THREE.Group(), spider = new THREE.Group();
    unit.position.set(5, 0, 7);
    unit.add(spider);
    bank.applyBattleTransform('spider', spider);
    bank.applyBattleTransform('spider', spider);
    expect(spider.scale.toArray()).toEqual([20, 20, 20]);
    expect(spider.getWorldDirection(new THREE.Vector3()).z).toBeCloseTo(-1);
    expect(unit.position.toArray()).toEqual([5, 0, 7]);
    expect(unit.scale.toArray()).toEqual([1, 1, 1]);
    bank.applyBattleTransform('custom', unit);
    expect(unit.scale.toArray()).toEqual([1, 1, 1]);
  });

  it('decodes a streamed bank to the same poses as the offline reader', async () => {
    const response = new Response(new Uint8Array(packedFixture()));
    const streamed = await Jyx2MotionBank.fromResponse(response);
    expect(streamed.clip('actor', 2)?.tracks[0].values).toEqual(fixture().clip('actor', 2)?.tracks[0].values);
    await expect(Jyx2MotionBank.fromResponse(new Response(null, { status: 404 }))).rejects.toThrow('404');
  });

  it('decodes the correct curve segment, avatar scale and sparse exceptions', () => {
    const bank = fixture();
    const clip = bank.clip('actor', 2)!;
    expect(clip).toBe(bank.clip('actor', 2));
    expect(clip.tracks[0].name).toBe('bodyhip.position');
    expect(clip.tracks[0].values).toEqual(new Float32Array([6, 2, 0, 0.8, 2, 0]));
    expect(jyx2ModelName('/game/assets/jyx2-3d/models/actor.glb?v=1')).toBe('actor');
    expect(jyx2ModelName('custom/actor.glb')).toBeUndefined();
    expect(bank.clip('custom', 2)).toBeUndefined();
  });

  it('changes both attacks and idles on the same weapon, keeping original movement overrides', () => {
    const bank = fixture();
    const model = new THREE.Group();
    const hip = new THREE.Bone();
    hip.name = 'bodyhip';
    model.add(hip);
    const motion = createCharacterMotion(model, [bank.clip('actor', 1)!]);
    const source = connectJyx2Motions('actor', bank, motion.mixer!, motion.actions);
    expect(source.equip('sample', '1')).toBe(true);
    expect(motion.actions.battle_idle!.getClip().name).toBe('jyx2:pose1');
    expect(motion.actions.run!.getClip().name).toBe('jyx2:pose2');
    source.equip('other', '1');
    expect(motion.actions.battle_idle!.getClip().name).toBe('jyx2:pose2');
    expect(motion.actions.run!.getClip().name).toBe('jyx2:pose1');
    expect(motion.actions.attack!.getClip().name).toBe('jyx2:pose1');
    expect(bank.display('local-copy', '1', '乙')?.attack).toBe(1);
    expect(bank.display('custom', '1')).toBeUndefined();
    // A skill's own motion pick wins over the bank lookup; -1 keeps the bank's clip.
    expect(source.equip('custom', '9', '无此武功', { attack: 2, idle: -1 })).toBe(true);
    expect(motion.actions.attack!.getClip().name).toBe('jyx2:pose2');
    source.equip('sample', '1', undefined, { attack: 2, idle: -1 });
    expect(motion.actions.battle_idle!.getClip().name).toBe('jyx2:pose1');
    expect(motion.actions.attack!.getClip().name).toBe('jyx2:pose2');
    source.equip('sample', '1');
    const done = vi.fn();
    motion.play('attack', true, done);
    motion.update(1.01);
    expect(done).not.toHaveBeenCalled();
    motion.update(0.25);
    expect(done).toHaveBeenCalledOnce();
  });

  it('overrides only the bound character in a scene with duplicate bone names, then restores the pose', () => {
    const a = new THREE.Group(), b = new THREE.Group();
    const hip = new THREE.Bone();
    hip.name = 'bodyhip_5';
    hip.userData.name = 'body:hip';
    a.add(hip);
    b.add(hip.clone());
    const pose = bindStoryPose(a, fixture().clip('actor', 2)!);
    pose.apply(0.5);
    expect(hip.position.x).toBeCloseTo(3.4);
    expect(b.children[0].position.x).toBe(0);
    pose.restore();
    expect(hip.position.length()).toBe(0);
  });

  it('keeps timeline wait speed, target, mode and simple visibility flags through the script bridge', async () => {
    const waitSeconds = vi.fn(), playTimeline = vi.fn();
    const ctx = createStoryContext({ waitSeconds, playTimeline } as unknown as Parameters<typeof createStoryContext>[0]);
    ctx.setTimelineSpeed(3);
    await ctx.playTimeline('test', 1, true, 'NPC/actor');
    await ctx.wait(10);
    expect(playTimeline).toHaveBeenCalledWith('test', 1, true, 'NPC/actor', 3);
    expect(waitSeconds).toHaveBeenCalledWith(10 / 3);
    ctx.playTimelineSimple('simple', true, 'NPC/other', true);
    expect(playTimeline).toHaveBeenLastCalledWith('simple', 0, false, 'NPC/other', 1,
      { hidePlayer: true, hideUI: true });
  });

  it('resolves rig and battleTransform names case-insensitively (Row 110)', () => {
    const bank = fixture();
    expect(bank.clip('Actor', 2)?.tracks.length).toBeGreaterThan(0);
    const spider = new THREE.Group();
    bank.applyBattleTransform('SPIDER', spider);
    expect(spider.scale.toArray()).toEqual([20, 20, 20]);
  });
});
