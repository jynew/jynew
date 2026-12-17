import fs from 'node:fs';
import path from 'node:path';
import { Object3D, PropertyBinding } from 'three';
import { Jyx2MotionBank } from '../src/engine/character/Jyx2MotionBank';

const project = path.resolve('.cache/battle-poses');
const output = path.resolve('public/assets/jyx2-3d');
const bank = new Jyx2MotionBank(fs.readFileSync(path.join(output, 'motion.bin')));
const input = JSON.parse(fs.readFileSync(path.join(project, 'input.json'), 'utf8'));
const sanitize = PropertyBinding.sanitizeNodeName;
let rotations = 0, positions = 0, takes = 0, worstRotation = 0, worstOffset = 0;
let sumRotation = 0, sumOffset = 0;
const failures = new Set<string>();

function compare(model: string, file: string, nodes?: Set<string>) {
  const desc = JSON.parse(fs.readFileSync(file + '.json', 'utf8'));
  if (nodes) {
    const root = new Object3D();
    bank.applyBattleTransform(model, root);
    const pose = [...root.scale.toArray(), ...root.quaternion.toArray()];
    if (!desc.modelTransform || pose.some((v, i) => Math.abs(v - desc.modelTransform[i]) > 1e-5)) {
      failures.add(model + ': battle prefab scale or rotation');
    }
  }
  const raw = fs.readFileSync(file + '.bin');
  const floats = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  let offset = 0;
  for (const take of desc.takes) {
    const clip = bank.clip(model, take.id);
    const start = offset;
    offset += desc.bones.length * take.count * 7;
    if (!clip && !desc.human) continue; // Other species' clips.
    if (!clip || Math.abs(clip.duration - take.duration) > 1e-5) {
      failures.add(model + ': missing ' + take.name);
      continue;
    }
    takes++;
    const channels = new Map(clip.tracks.map(track => [track.name, track.values]));
    for (let i = 0; i < desc.bones.length; i++) {
      const bone = desc.bones[i];
      const name = sanitize(bone.name);
      const position = channels.get(name + '.position');
      const rotation = channels.get(name + '.quaternion');
      if ((position || rotation) && nodes && !nodes.has(name)) failures.add(model + ': missing ' + name);
      for (let frame = 0; frame < take.count; frame++) {
        const from = start + (frame * desc.bones.length + i) * 7;
        const p = position && position.length > 3 ? frame * 3 : 0;
        const r = rotation && rotation.length > 4 ? frame * 4 : 0;
        let delta = 0, dot = 0, src = 0, dst = 0;
        for (let j = 0; j < 3; j++) {
          const a = position ? position[p+j] : bone.rest[j];
          delta += ((a - floats[from+j]) * bone.scale) ** 2;
        }
        for (let j = 0; j < 4; j++) {
          const a = rotation ? rotation[r+j] : bone.rest[j+3];
          const b = floats[from+3+j];
          dot += a*b;
          src += a*a;
          dst += b*b;
        }
        const angle = 2 * Math.acos(Math.min(1, Math.abs(dot) / Math.sqrt(src * dst))) * 180 / Math.PI;
        const mm = Math.sqrt(delta) * 1000;
        if (!(angle < .36 && mm < 3.6)) {
          failures.add(model + '/' + name + '/' + take.name + ' ' + angle.toFixed(3) + '° ' + mm.toFixed(3) + 'mm');
        }
        if (position) {
          positions++;
          worstOffset = Math.max(worstOffset, mm);
          sumOffset += mm * mm;
        }
        if (rotation) {
          rotations++;
          worstRotation = Math.max(worstRotation, angle);
          sumRotation += angle * angle;
        }
      }
    }
  }
}

for (const { model } of input.avatars) {
  const glb = fs.readFileSync(path.join(output, 'models', model + '.glb'));
  const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const nodes = new Set<string>(gltf.nodes.map((n: { name: string }) => sanitize(n.name)));
  compare(model, path.join(project, 'Raw', model), nodes);
}

compare('Eagle', path.join(project, 'Raw/Eagle'));
compare('Xiaoyaozi', path.join(project, 'Raw/Xiaoyaozi'));
for (const actors of Object.values(bank.index.timelines)) {
  for (const actor of actors) {
    if (!actor.effect) compare(actor.model, path.join(project, 'Raw', 'timeline-' + actor.id));
  }
}

for (const [id, skills] of Object.entries(bank.index.skills)) {
  for (const [skillId, display] of Object.entries(skills)) {
    const matches = input.avatars.filter(({model}: { model: string }) =>
      bank.clip(model, display.idle) && bank.clip(model, display.attack));
    if (!matches.length) failures.add(id + ': ' + skillId + ' ' + display.name);
  }
}
console.log({ takes, rotations, positions, worstRotation, worstOffset,
  rmsDegrees: Math.sqrt(sumRotation / rotations), rmsMillimeters: Math.sqrt(sumOffset / positions) });
if (failures.size) {
  console.error(failures.size, 'failures', [...failures].slice(0, 10));
  process.exitCode = 1;
}
