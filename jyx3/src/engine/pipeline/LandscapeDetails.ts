import * as THREE from 'three';
import { type MaterialAnimationContext, patchStylizedWuxiaLambert, protectActorView } from './NativeMaterialSystem';
import { terrainGrid } from './TerrainGrid';

type Shape = 'sprig' | 'tuft' | 'litter' | 'petal' | 'shoot';
type Placement = { position: THREE.Vector3; color: THREE.Color; scale: number };
const green = /^(Tree_(01|08_2|09_3|10_2|13_2|14_1|17)|Bamboo_Leaf_01)$/i;
const autumn = /^Tree_(09_4|20_2)$/i;
const blossom = /^Tree_(16_1|18)$/i;

// The y axis of an instance carries the drop height. Fold and tumble each
// petal around its centre, then fade its scale at the start and end of the arc.
function petalMaterial(anims: MaterialAnimationContext): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true });
  const wind = { uTime: { value: 0 }, uWindStrength: { value: 1 } };
  anims.windMaterials.push(wind);
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, wind);
    shader.vertexShader = 'uniform float uTime, uWindStrength;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', /* glsl */ `
      float seed = sin(dot(instanceMatrix[3].xz, vec2(3.3, 8.2)));
      float t = fract(uTime * (0.118 + 0.024 * seed) + seed * 9.);
      float phase = t * 6.283 + seed * 15.;
      vec3 v = transformed * smoothstep(0., 0.14, min(t, 1. - t));
      float f = phase * 3. + sin(phase * 2.);
      v.yz = mat2(cos(f), -sin(f), sin(f), cos(f)) * v.yz;
      v.y /= max(instanceMatrix[1].y, 0.01);
      vec4 w = instanceMatrix * vec4(v, 1.);
      w.y += (1. - t) * instanceMatrix[1].y;
      w.xz += vec2(1.2 * t + 0.49 * sin(phase), 0.33 * cos(phase * 2.)) * uWindStrength;
      vec4 mvPosition = modelViewMatrix * w;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
  return mat;
}

/** Model a folded spray of leaves, a tuft of curved blades or a few fallen
 * petals. Vertex pigments give each fold its own light and dark face. */
function foliageGeometry(shape: Shape): THREE.BufferGeometry {
  const pos: number[] = [], colors: number[] = [], index: number[] = [];
  const tuft = shape === 'tuft', litter = shape === 'litter';
  const falling = shape === 'petal';
  const blade = tuft || shape === 'shoot';
  const n = falling ? 1 : tuft ? 8 : litter ? 3 : 6;
  for (let i = 0; i < n; ++i) {
    const a = 2.4 * i + Math.sin(18 * i) * 0.32;
    const c = Math.cos(a), s = Math.sin(a);
    const t = ((i * 5) % n) / n;
    const start = pos.length / 3;
    const vertex = (r: number, y: number, offset: number, shade: number) => {
      pos.push(r * c - offset * s, y, r * s + offset * c);
      colors.push(shade * (blade ? .56 + y * 1.19 : 1), shade, shade * (blade ? 1.21 - y : 1));
    };
    if (shape === 'shoot') {
      // One tapered triangle per short blade, darker along its ground contact.
      const r = .065 + .19 * t;
      vertex(r, -.11, -.078, .16);
      vertex(r, -.11, .078, .32);
      vertex(.36 + .57 * t, .82 - t * .48, .22, 1.84 + .26 * t);
      index.push(start, start + 1, start + 2);
    } else if (tuft) {
      const reach = .24 + .44 * t;
      const height = .66 - .38 * t;
      const w = .028 + .018 * t;
      vertex(reach * .14, -.045, -w, .29);
      vertex(reach * .14, -.045, w, .42);
      vertex(reach * .54, height * .66, -w * .65, 1.05);
      vertex(reach * .54, height * .66, w * .65, .63);
      vertex(reach, height, .077, 1.88);
      index.push(start, start + 1, start + 2, start + 1, start + 3, start + 2, start + 2, start + 3, start + 4);
    } else {
      const h = falling ? 0.012 : litter ? 0.009 : 0.085 * (0.8 - t);
      const r = falling ? -0.06 : litter ? t * 0.49 : t * 0.062;
      const length = falling || litter ? 0.116 : 0.086 + 0.077 * t;
      const width = length * (falling ? 0.4 : 0.28);
      vertex(r, h * 0.4, 0, 0.43);
      vertex(r + length * 0.32, h + width * 0.2, -width * 0.84, 0.65);
      vertex(r + length * 0.38, h, width, 0.94);
      vertex(r + length * 0.72, h * 0.78, -width * 0.96, 0.89);
      vertex(r + length * 0.83, h * 0.55, width * 0.68, 1.11);
      vertex(r + length, h * 0.51 - width * 0.19, width * 0.13, 1.14);
      for (let j = 0; j < 4; j++) {
        index.push(start + j, start + j + (j % 2 ? 2 : 1), start + j + (j % 2 ? 1 : 2));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

interface Meadow {
  control: THREE.Texture;
  gate?: THREE.Vector4;
}

/** Pass the terrain UVs through the world-space origins of the grass instances.
 * The splat map stays on the GPU, and the ends of paths stay clear. */
function meadowMaterial(
  terrain: THREE.Mesh,
  grid: NonNullable<ReturnType<typeof terrainGrid>>,
  meadow: Meadow,
  anims: MaterialAnimationContext,
) {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
  patchStylizedWuxiaLambert(mat, {
    wrap: .35, normalLift: .8, windSway: true,
    onUniforms({ uTime, uWindStrength }) {
      if (uTime && uWindStrength) anims.windMaterials.push({ uTime, uWindStrength });
    },
  });
  const uv = terrain.geometry.getAttribute('uv');
  const last = grid.side - 1;
  const uvAt = (i: number) => new THREE.Vector2(uv.getX(i), uv.getY(i));
  const origin = uvAt(0);
  const step = (i: number, span: number) => uvAt(i).sub(origin).divideScalar(span);
  const x = step(last, grid.dx * last), z = step(grid.side * last, grid.dz * last);
  origin.addScaledVector(x, -grid.x0).addScaledVector(z, -grid.z0);
  const worldToUv = new THREE.Matrix3().set(x.x, z.x, origin.x, x.y, z.y, origin.y, 0, 0, 1);
  const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + ':meadow';
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.uMeadow = { value: meadow.control };
    shader.uniforms.uMeadowUv = { value: worldToUv };
    shader.vertexShader = 'uniform sampler2D uMeadow; uniform mat3 uMeadowUv;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vec2 foot = (modelMatrix * instanceMatrix)[3].xz;
      vec2 meadowUv = (uMeadowUv * vec3(foot, 1.)).xy;
      float amount = textureLod(uMeadow, meadowUv, 0.).r;
      transformed *= smoothstep(.47, .94, amount);
      `);
  };
  return mat;
}

/** Grow details only on known, authored plants. Dynamic, hidden and editable
 * objects never get a detached copy. No extra scene assets or collision mesh. */
export function addLandscapeDetails(
  source: THREE.Object3D,
  parent: THREE.Group,
  protectedNodes: Set<THREE.Object3D>,
  terrain: THREE.Mesh | null,
  anims: MaterialAnimationContext,
): void {
  source.updateWorldMatrix(true, true);
  const grid = terrain && terrainGrid(terrain);
  const meadow: Meadow | undefined = terrain && !Array.isArray(terrain.material)
    && terrain.geometry.hasAttribute('uv') ? terrain.material.userData.meadow : undefined;
  const plots = new Map<string, THREE.Vector3>();
  const cells = new Map<string, { shape: Shape; items: Placement[] }>();
  let seed = 7247, count = 0;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const place = (shape: Shape, position: THREE.Vector3, color: THREE.Color, scale: number) => {
    const key = `${shape}:${Math.floor(position.x / 18)},${Math.floor(position.z / 18)}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = { shape, items: [] });
    cell.items.push({ position, color, scale });
    count++;
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const box = new THREE.Box3(), pivot = new THREE.Vector3();
  source.traverseVisible(obj => {
    if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh ||
        obj instanceof THREE.SkinnedMesh || protectedNodes.has(obj) || count >= 7600 ||
        Array.isArray(obj.material) || obj.userData.isJyx2Outline || obj.userData.isShadowsOnly) return;
    const name = obj.material.name;
    if (meadow && /^(?:Grass_|Flowers?_)/i.test(name)) {
      pivot.setFromMatrixPosition(obj.matrixWorld);
      const key = Math.floor(pivot.x / 3) + ':' + Math.floor(pivot.z / 3);
      if (!plots.has(key)) plots.set(key, pivot.clone());
    }
    const grass = /^Grass_(01|t_04)$/i.test(name);
    const gold = autumn.test(name), pink = blossom.test(name);
    if (!grass && !gold && !pink && !green.test(name)) return;
    const g = obj.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute('position');
    if (!pos) return;
    if (!g.boundingBox) g.computeBoundingBox();
    if (!g.boundingBox) return;
    box.copy(g.boundingBox).applyMatrix4(obj.matrixWorld);
    pivot.setFromMatrixPosition(obj.matrixWorld);
    const height = box.max.y - box.min.y;
    if (height < 0.4 || height > 21) return;
    if (grid && (grass || gold || pink)) {
      // Scatter at the same elevation, never on a different storey or cliff.
      const radius = grass ? Math.min(1.25, height * 0.44) : height * 0.53;
      for (let i = 0; i < (grass ? 3 : 16); i++) {
        const angle = random() * 6.283, r = radius * Math.sqrt(random());
        const x = pivot.x + Math.cos(angle) * r, z = pivot.z + Math.sin(angle) * r;
        const y = grid.sample(x, z);
        if (y === null || Math.abs(y - pivot.y) > 1.1) continue;
        const p = new THREE.Vector3(x, y + (grass ? 0.005 : 0.045), z);
        const shade = grass ? new THREE.Color(0x4a9556).lerp(new THREE.Color(0xabca68), random())
          : new THREE.Color(gold ? 0xfbbb32 : 0xffabac);
        if (!grass && i % 2 === 0) {
          // Only release petals under real golden or flowering trees.
          place('petal', p, new THREE.Color(gold ? 0xffcb50 : 0xffb9bf), Math.min(height * 0.8, 6));
        }
        place(grass ? 'tuft' : 'litter', p, shade, (0.52 + random() * 0.71) * (grass ? Math.min(1.2, height * 0.51) : 1));
      }
    }
    if (grass) return;
    // Sample only the indices belonging to this submesh. The same position
    // buffer is often shared by bark, branches and the canopy.
    const idx = g.index;
    const faces = Math.floor((idx ? idx.count : pos.count) / 3);
    const bamboo = name === 'Bamboo_Leaf_01';
    const sprays = Math.min(faces, bamboo ? 6 : Math.min(165, Math.round(height * height * 2.65)));
    const dark = new THREE.Color(gold ? 0xa0672a : pink ? 0xb94960 : 0x106054);
    const mid = new THREE.Color(gold ? 0xe8aa31 : pink ? 0xe98591 : 0x4c9d48);
    const light = new THREE.Color(gold ? 0xffd468 : pink ? 0xffc8bd : 0xc2d65d);
    for (let i = 0; i < sprays; ++i) {
      const f = Math.floor((i + random()) * faces / sprays) * 3;
      a.fromBufferAttribute(pos, idx ? idx.getX(f) : f);
      b.fromBufferAttribute(pos, idx ? idx.getX(f + 1) : f + 1);
      c.fromBufferAttribute(pos, idx ? idx.getX(f + 2) : f + 2);
      const p = a.clone().lerp(b, random() * 0.6 + 0.2).lerp(c, 0.19 + random() * 0.33).applyMatrix4(obj.matrixWorld);
      const h = (p.y - box.min.y) / height;
      if (h < 0.32) continue;
      // Slight outward/upward offset prevents coplanar Z-fighting with tree canopy cards on mobile depth buffers.
      p.y += 0.055;
      const lit = THREE.MathUtils.clamp((h - 0.42) * 1.32 + (random() - 0.47) * 0.54, 0, 1);
      const tint = dark.clone().lerp(mid, Math.min(1, lit * 1.55)).lerp(light, Math.max(0, lit - 0.64) * 2.75);
      place('sprig', p, tint, (bamboo ? 0.58 : Math.min(1.27, height * 0.165)) * (0.65 + random() * 0.64));
    }
  });

  // Scatter small groups around existing ground cover. Keep the extra
  // foliage below ankle height and out of the path painted at the exit.
  let shoots: THREE.MeshLambertMaterial | undefined;
  if (terrain && grid && meadow && plots.size) {
    const gate = meadow.gate;
    const light = new THREE.Color(0xb8d978), dark = new THREE.Color(0x51883e);
    const maxShoots = 3400;
    let budget = maxShoots;
    for (const center of plots.values()) {
      if (!budget) break;
      for (let i = 0; budget > 0 && i < 8; ++i) {
        const theta = random() * Math.PI * 2, d = Math.sqrt(random()) * 3.4;
        const cx = center.x + Math.cos(theta) * d, cz = center.z + Math.sin(theta) * d;
        const tint = dark.clone().lerp(light, random());
        for (let j = 0; budget > 0 && j < 3; ++j) {
          const x = cx + random() * .71, z = cz + random() * .71;
          const y = grid.sample(x, z);
          if (y === null || Math.abs(y - center.y) > .77) continue;
          if (gate && Math.abs((x - gate.x) * gate.z + (z - gate.y) * gate.w) < 11.7 &&
              Math.abs((x - gate.x) * gate.w - (z - gate.y) * gate.z) < 1.95) continue;
          place('shoot', new THREE.Vector3(x, y, z), tint, .111 + random() * .161);
          budget--;
        }
      }
    }
    if (budget < maxShoots) shoots = meadowMaterial(terrain, grid, meadow, anims);
  }
  if (!cells.size) return;
  const shapes = new Map<Shape, THREE.BufferGeometry>();
  const makeDetailMaterial = (isGroundFoliage: boolean) => {
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
    patchStylizedWuxiaLambert(m, {
      wrap: 0.36, normalLift: 0.66, windSway: true,
      onUniforms({ uTime, uWindStrength }) {
        if (uTime && uWindStrength) anims.windMaterials.push({ uTime, uWindStrength });
      },
    });
    protectActorView(m, anims.viewTarget, anims.cutoutWeight, anims.actorScale);
    if (isGroundFoliage) m.userData.jyx3GroundFoliage = true;
    return m;
  };
  const canopyMaterial = makeDetailMaterial(false);
  const groundMaterial = makeDetailMaterial(true);
  if (shoots) shoots.userData.jyx3GroundFoliage = true;
  let flutter: THREE.MeshBasicMaterial | undefined;
  const matrix = new THREE.Matrix4();
  for (const { shape, items } of cells.values()) {
    if (!shapes.has(shape)) shapes.set(shape, foliageGeometry(shape));
    const falling = shape === 'petal';
    const isGround = shape === 'tuft' || shape === 'litter';
    const mat = falling ? flutter ??= petalMaterial(anims) :
      shape === 'shoot' && shoots ? shoots :
      isGround ? groundMaterial : canopyMaterial;
    const mesh = new THREE.InstancedMesh(shapes.get(shape), mat, items.length);
    mesh.name = 'Landscape_' + shape;
    mesh.userData.isLandscapeDetail = true;
    mesh.raycast = () => {};
    mesh.receiveShadow = shape === 'tuft' || shape === 'litter' || shape === 'shoot';
    // A deterministic shuffle keeps the same distribution at every detail level.
    for (let i = 0; i < items.length; i++) {
      const j = i + Math.floor(random() * (items.length - i));
      [items[i], items[j]] = [items[j], items[i]];
      const { position, color, scale } = items[i];
      matrix.makeRotationY(random() * 6.283)
        .scale(falling ? a.set(1, scale, 1) : a.setScalar(scale)).setPosition(position);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    }
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += falling ? 7 : 2.0;
    parent.add(mesh);
  }
}
