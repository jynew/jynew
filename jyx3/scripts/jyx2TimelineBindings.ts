import fs from 'node:fs';
import path from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';

type UnityDoc = { type: string; text: string };
const ref = (doc: string, field: string) =>
  new RegExp('^  ' + field + ': \\{fileID: ([-\\d]+)', 'm').exec(doc)?.[1] ?? '0';
const guid = (doc: string, field: string) =>
  new RegExp('^  ' + field + ': \\{fileID: [-\\d]+, guid: (\\w+)', 'm').exec(doc)?.[1] ?? '';
function name(doc: string) {
  const raw = /^  m_Name: (.+)$/m.exec(doc)?.[1] ??
    /propertyPath: m_Name\r?\n +value: (.+)/.exec(doc)?.[1] ?? '';
  return raw.startsWith('"') ? JSON.parse(raw) : raw;
}
function parse(src: string) {
  const dict = new Map<string, UnityDoc>();
  for (const doc of src.split(/^--- !u!/m)) {
    const head = /^(\d+) &(-?\d+)/.exec(doc);
    if (head) dict.set(head[2], { type: head[1], text: doc });
  }
  return dict;
}
function localMatrix(doc: string) {
  if (doc.startsWith('1001 ')) {
    // A prefab instance may override dozens of individual bones as well as
    // its own transform. Only the root contributes to the placement matrix.
    const changes = doc.split(/^\s*- target: /m).slice(1);
    const root = (changes.find(s => s.includes('propertyPath: m_RootOrder')) ??
      changes.find(s => s.includes('propertyPath: m_LocalEulerAnglesHint')))?.split(',')[0];
    if (root) doc = changes.filter(s => s.startsWith(root + ',')).join('\n');
  }
  function components(property: string, defaults: number[]) {
    const raw = new RegExp('^  ' + property + ': \\{([^}]+)', 'm').exec(doc)?.[1];
    return defaults.map((n, i) => {
      const axis = 'xyzw'[i];
      const v = raw ? new RegExp(axis + ': ([^,]+)').exec(raw)?.[1]
        : new RegExp('propertyPath: ' + property + '\\.' + axis + '\\r?\\n +value: (.+)').exec(doc)?.[1];
      return v === undefined ? n : Number(v);
    });
  }
  const [x, y, z] = components('m_LocalPosition', [0,0,0]);
  const [a, b, c, d] = components('m_LocalRotation', [0,0,0,1]);
  return new Matrix4().compose(new Vector3(-x, y, z), new Quaternion(a,-b,-c,d),
    new Vector3().fromArray(components('m_LocalScale', [1,1,1])));
}

function sceneData(src: string) {
  const docs = parse(src);
  const transforms = new Map<string, string>();
  for (const [id, doc] of docs) {
    if (doc.type === '4') transforms.set(ref(doc.text, 'm_GameObject'), id);
  }
  const read = (id: string) => docs.get(id)?.text ?? '';
  function matrix(id: string, depth = 0): Matrix4 {
    const doc = docs.get(id);
    if (!doc || id === '0' || depth > 30) return new Matrix4();
    const prefab = ref(doc.text, 'm_PrefabInstance');
    if (prefab !== '0') return matrix(prefab, depth + 1);
    if (doc.type === '1001') {
      const parent = /m_TransformParent: \{fileID: ([-\d]+)/.exec(doc.text)?.[1];
      return matrix(parent ?? '0', depth + 1).multiply(localMatrix(doc.text));
    }
    if (doc.type === '4') return matrix(ref(doc.text, 'm_Father'), depth + 1).multiply(localMatrix(doc.text));
    if (doc.type === '1') return matrix(transforms.get(id) ?? '0', depth + 1);
    return matrix(ref(doc.text, 'm_GameObject'), depth + 1);
  }
  function parentMatrix(id: string) {
    const target = read(id);
    const prefab = read(ref(target, 'm_PrefabInstance'));
    const parent = /m_TransformParent: \{fileID: ([-\d]+)/.exec(prefab)?.[1];
    const go = ref(target, 'm_GameObject');
    return matrix(parent ?? ref(read(transforms.get(go) ?? '0'), 'm_Father'));
  }
  return { docs, read, matrix, parentMatrix };
}

export function timelineBindings(source: string, paths: Map<string, string>, timelines: { key: string; guid: string }[]) {
  const bindings = [];
  for (const mod of ['JYX2', 'SAMPLE']) {
    const dir = path.join(source, 'Mods', mod, 'Maps/GameMaps');
    for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.unity'))) {
      const src = fs.readFileSync(path.join(dir, file), 'utf8');
      if (!src.includes('[Timeline]')) continue;
      const scene = sceneData(src);
      for (const [id, doc] of scene.docs) {
        if (doc.type === '1001' && doc.text.includes('[Timeline]')) {
          const prefab = paths.get(guid(doc.text, 'm_SourcePrefab'));
          if (!prefab) continue;
          const raw = fs.readFileSync(prefab, 'utf8');
          const tl = timelines.find(t => t.guid === guid(raw, 'm_PlayableAsset'));
          if (!tl) continue;
          const sub = sceneData(raw);
          const transform = scene.matrix(id).multiply(sub.matrix(ref(raw, 'm_PreviewRole')));
          bindings.push({ name: name(doc.text), scene: file, key: tl.key, actor: 'dynamic', world: transform.toArray() });
        }
        if (doc.type !== '320') continue;
        const tl = timelines.find(t => t.guid === guid(doc.text, 'm_PlayableAsset'));
        if (!tl) continue;
        const title = name(scene.read(ref(doc.text, 'm_GameObject')));
        for (const match of doc.text.matchAll(/- key: \{fileID: ([-\d]+), guid: [^}]+\}\s+value: \{fileID: ([-\d]+)/g)) {
          const target = scene.read(match[2]);
          if (!target.startsWith('95 ')) continue;
          const prefab = scene.read(ref(target, 'm_PrefabInstance'));
          const asset = paths.get(guid(prefab, 'm_SourcePrefab'));
          const actor = asset ? path.basename(asset, path.extname(asset)) :
            name(scene.read(ref(target, 'm_GameObject'))) || name(prefab);
          const parent = scene.parentMatrix(match[2]);
          bindings.push({ name: title, scene: file, key: tl.key, actor, track: match[1], parent: parent.toArray(),
            world: scene.matrix(match[2]).toArray(), target: match[2] });
        }
      }
    }
  }
  return bindings;
}
