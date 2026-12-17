import * as THREE from 'three';
import type { TakeTerrainPatch } from './WorldTerrain';

// Five entrances lie between two ridges. Offsets are measured from the
// original trigger, in metres to camera-right and towards the locked camera.
// Keep the mouth anchored to the rear slope even when the near ridge hides it.
const rearSlopes = new Map([
  ['唐诗山洞', { right: -.52, towards: .30, lowerBy: .37 }],
  ['闯王山洞', { right: -.30, towards: -2.02, lowerBy: .40 }],
  ['神秘山洞', { right: .36, towards: .05, lowerBy: .45 }],
  ['金蛇山洞', { right: -.36, towards: -.29, lowerBy: .30 }],
  ['冰蚕山洞', { right: -.43, towards: -.12, lowerBy: .44 }],
]);

/** Open the sightline across the saddle before building the terrain normals
 * and picking bounds. Taper only the raised part of the foreground ridge.
 * The path at its foot, the far mountain and the navigation mesh stay fixed. */
export function prepareRearCave(
  geometry: THREE.BufferGeometry, name: string, entrance: THREE.Vector3, right: THREE.Vector3,
) {
  const site = rearSlopes.get(name);
  if (!site) return;
  const facing = new THREE.Vector3(-right.z, 0, right.x);
  const origin = entrance.clone().addScaledVector(right, site.right);
  const pos = geometry.getAttribute('position');
  const foot = entrance.y - .5;
  // At 闯王山洞 the shoulder of the snow ridge wraps around the trail.
  const start = Math.min(.53, site.towards + 1.75);
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - origin.x;
    if (Math.abs(x) > 8) continue; // farthest corner of the 4 × 6.9 m half-strip
    const z = pos.getZ(i) - origin.z;
    const along = x * facing.x + z * facing.z;
    if (along <= start || along >= 6.9) continue;
    const across = Math.abs(x * right.x + z * right.z);
    const height = pos.getY(i) - foot;
    if (across >= 4 || height <= .1) continue;
    const weight = smooth(along, start, start + .85) * (1 - smooth(along, 3.65, 6.9))
      * (1 - smooth(across, 1, 4));
    pos.setY(i, foot + height * (1 - site.lowerBy * weight));
  }
  return origin.addScaledVector(facing, site.towards);
}

/** Reuse the actual tile, road, lighting and shadow shader at the seam.
 * Ambient light falls off as the stone turns into the recess. */
export function caveMaterial(ground: THREE.MeshLambertMaterial) {
  const material = new THREE.MeshLambertMaterial({ map: ground.map, side: THREE.DoubleSide });
  material.name = 'Cave rock';
  material.customProgramCacheKey = () => ground.customProgramCacheKey() + ':cavity';
  material.onBeforeCompile = (shader, renderer) => {
    ground.onBeforeCompile(shader, renderer);
    const varying = 'varying float vExposure; varying vec3 vRockNormal;\n';
    shader.vertexShader = 'attribute float exposure;\n' + varying + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvExposure = exposure; vRockNormal = normal;'
    );
    // On vertical faces the original top-down grass/snow UVs stretch into
    // stripes. Project the map's stone tile along the three local axes here.
    const stone = shader.uniforms.uLayer6 ? 'uLayer6' : shader.uniforms.uLayer3 ? 'uLayer3' : null;
    if (stone) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', /* glsl */ `
        #include <alphamap_fragment>
        vec3 rockUv = vJyxPaintPos * .85;
        vec3 axes = vRockNormal * vRockNormal;
        axes /= max(.001, axes.x + axes.y + axes.z);
        vec3 rock = texture2D(${stone}, rockUv.zy).rgb * axes.x
                  + texture2D(${stone}, rockUv.xz).rgb * axes.y
                  + texture2D(${stone}, rockUv.xy).rgb * axes.z;
        float lining = 1. - smoothstep(.55, 1., vExposure);
        diffuseColor.rgb = mix(diffuseColor.rgb, rock, .78 * lining);
        jyxGrassCover *= 1. - lining;
      `);
    }
    shader.fragmentShader = varying + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight = mix(vec3(.003, .004, .005), outgoingLight, vExposure);\n#include <opaque_fragment>'
    );
  };
  return material;
}

/** Excavate a shallow, tapering passage from the mountain's own triangles.
 * All measurements below are in units of the half-width of the entrance. */
export function excavateCave(
  ground: THREE.BufferGeometry, takePatch: TakeTerrainPatch,
  center: THREE.Vector3, camera: THREE.Vector3, radius: number,
) {
  const faces = takePatch(new THREE.Sphere(center, 2.4 * radius));
  const pos = ground.getAttribute('position'), uv = ground.getAttribute('uv'), normal = ground.getAttribute('normal');
  const source = new Map<number, number>(), midpoints = new Map<number, number>();
  const points: THREE.Vector3[] = [], normals: THREE.Vector3[] = [], uvs: THREE.Vector2[] = [];
  const indices: number[] = [];
  function vertex(i: number) {
    const found = source.get(i);
    if (found !== undefined) return found;
    const id = points.length;
    source.set(i, id);
    points.push(new THREE.Vector3().fromBufferAttribute(pos, i));
    normals.push(new THREE.Vector3().fromBufferAttribute(normal, i));
    uvs.push(new THREE.Vector2(uv.getX(i), uv.getY(i)));
    return id;
  }
  function midpoint(a: number, b: number) {
    const key = Math.min(a, b) * 0x100000 + Math.max(a, b);
    const found = midpoints.get(key);
    if (found !== undefined) return found;
    const id = points.length;
    midpoints.set(key, id);
    points.push(points[a].clone().lerp(points[b], .5));
    normals.push(normals[a].clone().lerp(normals[b], .5).normalize());
    uvs.push(uvs[a].clone().lerp(uvs[b], .5));
    return id;
  }

  // Both neighbours bisect the same edges. Stop short of the boundary so
  // the untouched terrain retains its original vertices and normals.
  const edge = new THREE.Line3(), near = new THREE.Vector3();
  function length(a: number, b: number) {
    const d = points[a].distanceToSquared(points[b]) / (radius * radius);
    if (d < .19 * .19) return 0;
    edge.set(points[a], points[b]).closestPointToPoint(center, true, near);
    const r2 = near.distanceToSquared(center) / (radius * radius);
    return r2 < 2.25 || (r2 < 4 && d > .4 * .4) ? d : 0;
  }
  function split(a: number, b: number, c: number) {
    const ab = length(a, b), bc = length(b, c), ca = length(c, a);
    if (!ab && !bc && !ca) {
      indices.push(a, b, c);
      return;
    }
    if (bc > ab && bc >= ca) [a, b, c] = [b, c, a];
    else if (ca > ab && ca > bc) [a, b, c] = [c, a, b];
    const m = midpoint(a, b);
    split(a, m, c);
    split(m, b, c);
  }
  for (let i = 0; i < faces.length; i += 3) {
    split(vertex(faces[i]), vertex(faces[i + 1]), vertex(faces[i + 2]));
  }

  const right = new THREE.Vector3(camera.z, 0, -camera.x).normalize();
  const up = new THREE.Vector3().crossVectors(camera, right).normalize();
  // An oblique axis leaves the floor and one side wall visible from above.
  const outward = camera.clone().normalize().addScaledVector(up, -.26).addScaledVector(right, .15).normalize();
  const light = new Float32Array(points.length), blend = new Float32Array(points.length);
  const delta = new THREE.Vector3(), smooth = THREE.MathUtils.smoothstep;
  points.forEach((point, i) => {
    delta.subVectors(point, center).divideScalar(radius);
    const x = delta.dot(right), y = delta.dot(up);
    const rock = .042 * Math.sin(x * 7 + y * 3) + .03 * Math.sin(y * 11 - x * 4);
    const vault = Math.hypot(x + y * .1, Math.max(0, y) * .86);
    const d = Math.max(vault + rock, -y * 1.35 + .04 * x, delta.length() - .7);
    const depth = 1 - smooth(d, .33, 1.03);
    const lip = smooth(d, .88, 1.03) * (1 - smooth(d, 1.03, 1.22));
    // Keep a solid, nearly level floor even where the hill meets the sea.
    const floor = Math.min(point.y, center.y - (.64 + .02 * depth) * radius);
    point.addScaledVector(outward, radius * (.14 * lip - depth * (1.72 + delta.dot(outward))));
    point.y = Math.max(point.y, floor);
    light[i] = .012 + .988 * Math.pow(1 - depth, 3.3) - .23 * lip;
    blend[i] = smooth(d, 1.08, 1.28);
  });
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs.flatMap(u => [u.x, u.y]), 2));
  geo.setAttribute('exposure', new THREE.BufferAttribute(light, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const n = geo.getAttribute('normal');
  normals.forEach((original, i) => {
    delta.fromBufferAttribute(n, i).lerp(original, blend[i]).normalize();
    n.setXYZ(i, delta.x, delta.y, delta.z);
  });
  return geo.translate(-center.x, -center.y, -center.z);
}
