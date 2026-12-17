import * as THREE from 'three';
import { jadeMeshes } from './jadeMeshes';

export interface Lamp {
  position: THREE.Vector3;
  /** A table or railing needs the paper lantern too. Existing lamps only need light. */
  stand?: boolean;
}

export interface SceneFixtures {
  lamps: Lamp[];
  indoor?: THREE.Box3;
}

/** Gather before static batching, while each piece still has its own local bounds. */
export function locateFixtures(root: THREE.Object3D, innEntry?: THREE.Vector3): SceneFixtures {
  const locations: Lamp[] = [];
  const result: SceneFixtures = { lamps: locations };
  const size = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverseVisible(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.isJyx2Outline || Array.isArray(mesh.material)) return;
    const name = mesh.material.name;
    const fixture = /^(?:Light|Lignt)_([12345])(?:_night)?$/i.exec(name);
    const desk = name === 'Desk_03' && /^Desk_03/i.test(mesh.name);
    const rail = innEntry && name === 'Langan_04';
    const floor = innEntry && /^(?:YWML2_Ground_02_3|11_ground 1|Ground_04)$/i.test(name);
    if (!fixture && !desk && !rail && !floor) return;
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
    bounds.getSize(size);
    if (floor) {
      if (size.x > 8 && size.z > 8) result.indoor = bounds;
      return;
    }
    if (size.y < .2 || size.y > 3.5) return;
    const position = bounds.getCenter(new THREE.Vector3());
    if (fixture) {
      const ratio = [0, .53, .54, .81, .77, .61][Number(fixture[1])];
      position.y = bounds.min.y + size.y * ratio;
    } else if (rail && innEntry) {
      if (position.distanceToSquared(innEntry) > 20) return;
      // Pick the top of the nearest post, even for rotated fence segments.
      const pos = geometry.getAttribute('position');
      let closest = 8;
      for (let i = 0; i < pos.count; ++i) {
        vertex.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const distance = vertex.distanceToSquared(innEntry);
        if (vertex.y > bounds.max.y - .025 && distance < closest) {
          position.copy(vertex);
          closest = distance;
        }
      }
      if (closest === 8) return;
      position.lerp(bounds.getCenter(vertex), .05);
      position.y = bounds.max.y;
    } else {
      if (size.x < 1.6 || size.z < 1.6 || size.y < .8 || size.y > 1.35) return;
      position.y = bounds.max.y;
    }
    if (!fixture) position.y += .22;
    if (!locations.some(l => l.position.distanceToSquared(position) < .64)) {
      locations.push({ position, stand: !fixture });
    }
  });
  return result;
}

// One opaque draw for all the lamps and one additive draw for the warm air.
// Position the halo just in front of the wick, keeping the normal depth test
// so a wall (or a passing actor) can still hide it.
export function buildLanterns(lamps: Lamp[]) {
  const root = new THREE.Group();
  root.name = 'Paper lanterns';
  const positions: number[] = [], colour: number[] = [], faces: number[] = [], centres: number[] = [];
  for (const { position, stand } of lamps) {
    centres.push(position.x, position.y, position.z);
    if (!stand) continue;
    for (const part of jadeMeshes.lamp) {
      const offset = positions.length / 3;
      for (const j of part.faces) faces.push(j + offset);
      const gain = (part.name === 'paper' ? 3.25 : .82) / 255;
      for (let i = 0; i < part.vertices.length; i += 3) {
        positions.push(position.x + part.vertices[i] * .0013, position.y - .22 + part.vertices[i + 1] * .0013,
          position.z + part.vertices[i + 2] * .0013);
        colour.push(part.rgb[0] * gain, part.rgb[1] * gain, part.rgb[2] * gain);
      }
    }
  }
  if (positions.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    geometry.setIndex(faces);
    const paper = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true }));
    paper.raycast = () => {};
    root.add(paper);
  }
  const points = new THREE.BufferGeometry();
  points.setAttribute('position', new THREE.Float32BufferAttribute(centres, 3));
  const uniforms = { uTime: { value: 0 }, uScale: { value: 1 } };
  const glow = new THREE.Points(points, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uScale;
      varying float vFlame;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        p.xyz -= normalize(p.xyz) * .28;
        vFlame = .96 + sin(uTime * 3.6 + position.x * 3.) * .04;
        gl_PointSize = clamp(1.8 * uScale / max(.3,-p.z), 1., 210.);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vFlame;
      void main() {
        vec2 p = 2. * gl_PointCoord - 1.;
        float d = dot(p,p);
        float aura = exp(-d * 4.5) * .18 + exp(-d * 33.) * .7;
        gl_FragColor = vec4(1., .39, .089, aura * vFlame);
      }
    `,
  }));
  glow.raycast = () => {};
  root.add(glow);
  return { root, uniforms };
}
