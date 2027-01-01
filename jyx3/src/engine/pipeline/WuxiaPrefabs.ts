import * as THREE from 'three';
import type { ModelStyle, PropKind } from '../../core/schema/modSchema';
import { createOutlineMaterial, patchStylizedWuxiaLambert, protectActorView } from './NativeMaterialSystem';
import { buildGardenProp, pondBorder } from './GardenProps';
import { buildFurnishing, buildStructure } from './TraditionalProps';
import { ModelBuilder } from './ModelBuilder';
import { createNativeWaterMaterial } from './NativeWaterSystem';

export interface CharacterRig {
  group: THREE.Group;
  torso: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  ringMesh: THREE.Mesh;
}

const STYLE_PALETTE: Record<
  Exclude<ModelStyle, 'none'>,
  { robe: number; trim: number; skin: number; hair: number }
> = {
  hero: { robe: 0x214964, trim: 0xd5a45b, skin: 0xf2c699, hair: 0x172336 },
  swordswoman: { robe: 0xe6eee7, trim: 0xb43749, skin: 0xfad7c0, hair: 0x111827 },
  elder: { robe: 0x78716c, trim: 0xf59e0b, skin: 0xe6be9a, hair: 0xe5e7eb },
  monk: { robe: 0xd97706, trim: 0x78350f, skin: 0xe8b98a, hair: 0xe8b98a },
  bandit: { robe: 0x7f1d1d, trim: 0x44403c, skin: 0xd9a06c, hair: 0x1c1917 },
  villain: { robe: 0x332743, trim: 0xa9333c, skin: 0xe2c6b0, hair: 0x0f172a },
  scholar: { robe: 0x065f46, trim: 0xa7f3d0, skin: 0xf5cba7, hair: 0x1f2937 },
  merchant: { robe: 0x92400e, trim: 0xfbbf24, skin: 0xe8bc91, hair: 0x27272a },
};

function pbrMat(
  color: number,
  opts: { emissive?: number; emissiveIntensity?: number } = {}
): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    color,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1.0,
  });
  patchStylizedWuxiaLambert(m, { wrap: 0.28, brightness: 0.94 });
  return m;
}

type FigureParts = Record<'body' | 'sleeve' | 'weaponArm' | 'boot', THREE.BufferGeometry>;
const figures = new Map<ModelStyle, FigureParts>();

function tailorFigure(style: ModelStyle): FigureParts {
  const cached = figures.get(style);
  if (cached) return cached;
  const { robe, trim, hair, skin } =
    style === 'none' ? STYLE_PALETTE.hero : (STYLE_PALETTE[style] ?? STYLE_PALETTE.hero);
  const silk = new THREE.Color(robe).lerp(new THREE.Color(0xe4d9bc), 0.24).getHex();
  const ink = new THREE.Color(robe).multiplyScalar(0.39).getHex();
  const gold = 0xdcb066, leather = 0x392b2c, lining = 0xffe8bf;
  const coat = new ModelBuilder();
  // Local origin at the waist lets the shoulders turn without sliding the feet.
  coat.tube(robe, -0.107, 0.192, 0.314, 0.49, 0.73);
  coat.tube(ink, -0.363, 0.314, 0.321, 0.045, 0.73);
  coat.tube(trim, -0.34, 0.312, 0.318, 0.016, 0.73);
  coat.tube(robe, 0.256, 0.246, 0.192, 0.43, 0.69);
  coat.oval(robe, 0, 0.439, 0, 0.254, 0.091, 0.163);
  coat.tube(skin, 0.529, 0.085, 0.106, 0.12);
  coat.box(lining, -0.084, 0.391, 0.127, 0.06, 0.29, 0.069, 0.6);
  coat.box(silk, 0.027, 0.31, 0.145, 0.081, 0.462, 0.055, -0.66);
  coat.box(trim, 0.056, 0.295, 0.17, 0.016, 0.407, 0.018, -0.66);
  coat.tube(leather, 0.057, 0.205, 0.212, 0.113, 0.81);
  coat.tube(trim, 0.085, 0.208, 0.209, 0.023, 0.82);
  coat.box(gold, 0, 0.049, 0.175, 0.091, 0.064, 0.02);
  coat.box(trim, -0.132, -0.136, 0.172, 0.033, 0.32, 0.022, -0.17);
  coat.oval(0x63a898, -0.16, -0.274, 0.19, 0.036, 0.046, 0.028);
  coat.oval(skin, 0, 0.714, 0.007, 0.177, 0.205, 0.17);
  for (const side of [-1, 1]) {
    coat.oval(skin, 0.169 * side, 0.69, 0, 0.026, 0.047, 0.034);
    coat.box(0x302329, 0.067 * side, 0.723, 0.166, 0.054, 0.013, 0.008, side * 0.16);
    coat.oval(0x292329, 0.065 * side, 0.697, 0.161, 0.014, 0.019, 0.009);
  }
  if (style === 'monk') {
    for (let i = 0; i < 11; ++i) {
      const t = i * Math.PI / 10;
      coat.oval(0x562e1e, Math.cos(t) * 0.14, 0.46 - Math.sin(t) * 0.217, 0.148 + 0.041 * Math.sin(t), 0.028, 0.028, 0.027);
    }
  } else {
    coat.oval(hair, 0, 0.736, -0.064, 0.19, 0.212, 0.144);
    coat.oval(hair, 0, 0.837, 0.015, 0.198, 0.123, 0.19);
    for (const side of [-1, 1]) coat.oval(hair, 0.148 * side, 0.741, 0.079, 0.037, 0.112, 0.041);
    if (style === 'bandit') {
      coat.tube(0x8b2326, 0.804, 0.209, 0.201, 0.064, 1.01);
      coat.box(0x581d20, 0, 0.722, 0.146, 0.288, 0.01, 0.018);
    } else if (style === 'scholar' || style === 'merchant') {
      coat.tube(ink, 0.945, 0.127, 0.209, 0.16);
      coat.tube(trim, 0.879, 0.207, 0.213, 0.027);
      coat.box(gold, 0, 0.91, 0.193, 0.046, 0.057, 0.016);
      if (style === 'merchant') coat.oval(leather, 0.212, 0.01, 0.05, 0.087, 0.116, 0.082);
    } else {
      coat.oval(hair, 0, 0.97, -0.067, 0.102, 0.109, 0.103);
      coat.part(new THREE.CylinderGeometry(0.102, 0.11, 0.033, 10), trim, 0, 0.944, -0.069);
      coat.box(gold, 0, 0.969, -0.06, 0.349, 0.014, 0.02, -0.16);
    }
    if (style === 'elder') coat.part(new THREE.ConeGeometry(0.109, 0.34, 8).rotateX(2.9), hair, 0, 0.439, 0.165);
    if (style === 'swordswoman') {
      coat.oval(hair, 0, 0.649, -0.184, 0.092, 0.301, 0.078);
      coat.box(trim, 0, 0.771, -0.25, 0.197, 0.048, 0.047, 0.25);
    }
  }
  const arm = new ModelBuilder();
  const sleeve = (armed: boolean) => {
    arm.oval(robe, 0, -0.023, 0, 0.104, 0.108, 0.114);
    arm.tube(robe, -0.252, 0.089, 0.124, 0.457);
    arm.tube(ink, -0.482, 0.125, 0.13, 0.077);
    arm.tube(trim, -0.454, 0.127, 0.128, 0.021);
    arm.oval(skin, 0, -0.542, 0.019, 0.062, 0.085, 0.065);
    if (armed) {
      arm.rod(leather, new THREE.Vector3(0, -0.54, -0.165), new THREE.Vector3(0, -0.54, 0.134), 0.026);
      arm.box(gold, 0, -0.54, 0.123, 0.046, 0.228, 0.046, 0.13);
      arm.part(new THREE.CylinderGeometry(0.013, 0.051, 0.89, 4).rotateX(Math.PI / 2).scale(0.4, 1, 1),
        0xcce0e4, 0, -0.54, 0.579);
    }
    return arm.finish();
  };
  const boots = new ModelBuilder();
  boots.tube(ink, -0.125, 0.093, 0.083, 0.253);
  boots.tube(leather, -0.382, 0.084, 0.069, 0.32);
  boots.tube(silk, -0.311, 0.085, 0.086, 0.045);
  boots.oval(0x23212b, 0, -0.555, 0.044, 0.088, 0.071, 0.148);
  const left = sleeve(false);
  const parts = {
    body: coat.finish(), sleeve: left, boot: boots.finish(),
    weaponArm: ['hero', 'swordswoman', 'villain'].includes(style) ? sleeve(true) : left,
  };
  for (const geo of Object.values(parts)) geo.userData._sharedCachedAsset = true;
  figures.set(style, parts);
  return parts;
}

export function createCharacterRig(style: ModelStyle, ringColor = 0xf59e0b): CharacterRig {
  const g = new THREE.Group();
  if (style === 'none') {
    g.userData.isEmptyModel = true;
    const torso = new THREE.Object3D();
    const leftArm = new THREE.Object3D();
    const rightArm = new THREE.Object3D();
    const leftLeg = new THREE.Object3D();
    const rightLeg = new THREE.Object3D();
    torso.add(leftArm, rightArm);
    g.add(torso, leftLeg, rightLeg);
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.58, 24),
      new THREE.MeshBasicMaterial({ color: ringColor, visible: false })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.04;
    ringMesh.visible = false;
    g.add(ringMesh);
    return { group: g, torso, leftArm, rightArm, leftLeg, rightLeg, ringMesh };
  }
  const shape = tailorFigure(style);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  patchStylizedWuxiaLambert(mat, {
    mode: 'cartoon', surface: 'character', steps: 3, rimStrength: 0.14, brightness: 0.91,
  });
  const joint = (parent: THREE.Object3D, part: THREE.BufferGeometry, x: number, y: number) => {
    const mesh = new THREE.Mesh(part, mat);
    mesh.position.set(x, y, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    // Share the geometry and transform. The hover highlight owns each outline separately.
    const outline = new THREE.Mesh(part, createOutlineMaterial('#251c1a', 0.0018));
    outline.material.userData.isCharacterOutline = true;
    outline.userData = { isJyx2Outline: true, outlineForUuid: mesh.uuid };
    mesh.userData._jyx2OutlineMesh = outline;
    mesh.add(outline);
    parent.add(mesh);
    return mesh;
  };
  const torso = joint(g, shape.body, 0, 0.878);
  const leftArm = joint(torso, shape.sleeve, -0.293, 0.412);
  const rightArm = joint(torso, shape.weaponArm, 0.293, 0.412);
  const leftLeg = joint(g, shape.boot, -0.124, 0.626);
  const rightLeg = joint(g, shape.boot, 0.124, 0.626);
  leftArm.rotation.z = -0.12;
  rightArm.rotation.z = 0.12;
  rightArm.rotation.x = -0.12;
  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.58, 24),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.04;
  g.add(ringMesh);

  return { group: g, torso, leftArm, rightArm, leftLeg, rightLeg, ringMesh };
}

/** Only for procedural characters without a skeletal model. */
export function poseFigure(
  rig: CharacterRig, time: number, dt: number, gait: number, combat = false, strike = 0, hit = 0
): void {
  const cycle = Math.sin(time * gait);
  const breath = Math.sin(time * (combat ? 3.4 : 2.1));
  const step = gait ? cycle * (gait > 12 ? 0.57 : 0.42) : 0;
  const follow = 1 - Math.exp(-dt * (gait ? 30 : 15));
  const guard = combat && !gait ? 1 : 0;
  const move = (o: THREE.Object3D, x: number) => {
    o.rotation.x += (x - o.rotation.x) * follow;
  };
  move(rig.leftLeg, step + guard * 0.17);
  move(rig.rightLeg, -step - guard * 0.17);
  move(rig.leftArm, -step * 0.76 - 0.12 - 0.48 * guard + breath * 0.029);
  move(rig.rightArm, step * 0.62 - 0.19 - 0.38 * guard - breath * 0.032);
  rig.rightArm.rotation.y = -0.26 * guard - strike * 1.04;
  rig.rightArm.rotation.z = 0.12 + strike * 0.47 + hit * 0.35;
  rig.leftArm.rotation.z = -0.13 - guard * 0.23 - strike * 0.29;
  rig.torso.rotation.y = -step * 0.245 + 0.27 * guard - strike * 0.87;
  rig.torso.rotation.x = (gait ? 0.12 : 0.018 * breath) + 0.22 * strike - hit * 0.37;
  rig.torso.position.y = 0.878 + 0.009 * breath + 0.024 * Math.abs(step) - 0.043 * guard - 0.056 * hit;
}

function animateProp(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, vertex: string, fire?: THREE.PointLight) {
  const mat = mesh.material;
  const time = { value: 0 };
  const compile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => fire ? 'jyx3:embers' : 'jyx3:banner';
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.uTime = time;
    shader.vertexShader = 'uniform float uTime;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertex);
  };
  mesh.onBeforeRender = () => {
    const t = time.value = performance.now() * 0.001;
    if (fire) fire.intensity = 2.2 + 0.19 * Math.sin(t * 7.6) + 0.11 * Math.sin(t * 12.4);
  };
}

export function createPropMesh(
  kind: PropKind,
  colorTint?: string,
  viewTarget?: THREE.Vector3,
  cutoutWeight?: { value: number },
  actorScale?: { value: number }
): THREE.Group {
  const g = new THREE.Group();
  const tintColor = colorTint ? new THREE.Color(colorTint).getHex() : undefined;

  switch (kind) {
    case 'pavilion':
    case 'house':
    case 'gate':
    case 'pagoda':
    case 'bridge':
      g.add(buildStructure(kind, tintColor));
      break;
    case 'lantern': {
      g.add(buildStructure(kind, tintColor));
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.48, 0.42),
        pbrMat(0xffe1aa, { emissive: 0xff9d39, emissiveIntensity: 1.57 })
      );
      glow.position.y = 1.98;
      g.add(glow);
      const pt = new THREE.PointLight(0xffb457, 1.8, 10, 1.6);
      pt.position.y = 2.05;
      g.add(pt);
      break;
    }
    case 'campfire': {
      const fire = new ModelBuilder(), pile = new ModelBuilder();
      for (let i = 0; i < 7; ++i) {
        const a = 2.4 * i;
        const x = Math.sin(a), z = Math.cos(a);
        pile.rod(tintColor ?? 0x593322, new THREE.Vector3(x * 0.68, 0.09, z * 0.68),
          new THREE.Vector3(0, 0.31, 0), 0.091, 0.108);
        const h = 0.59 + 0.44 * Math.sin(i);
        fire.part(new THREE.ConeGeometry(0.17, h, 5, 4), i % 2 ? 0xff8a28 : 0xffcb56,
          x * 0.2, 0.291 + h * 0.5, z * 0.2);
      }
      g.add(new THREE.Mesh(pile.finish(), new THREE.MeshLambertMaterial({ vertexColors: true })));
      const flame = new THREE.Mesh(fire.finish(), new THREE.MeshBasicMaterial({ vertexColors: true }));
      const pt = new THREE.PointLight(0xff8c32, 2.2, 11, 1.5);
      pt.position.y = 0.8;
      animateProp(flame, `
        float phase = uTime * 8.5 + 9. * position.z + position.x * 7.;
        float weight = max(0., position.y - 0.32);
        transformed.y += 0.23 * weight * sin(phase);
        transformed.x += 0.18 * weight * cos(phase + 3. * position.y);
      `, pt);
      g.add(pt, flame);
      break;
    }
    case 'pine':
    case 'bamboo':
    case 'blossom_tree':
    case 'rock':
      g.add(buildGardenProp(kind, tintColor));
      break;
    case 'water': {
      g.add(pondBorder(tintColor));
      const pool = new THREE.Mesh(
        new THREE.CircleGeometry(2.55, 28),
        createNativeWaterMaterial({
          deepColor: '#13546b',
          shallowColor: '#369ca8',
          opacity: 0.88,
        })
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.06;
      pool.onBeforeRender = () => { pool.material.uniforms.uTime.value = performance.now() * 0.001; };
      g.add(pool);
      break;
    }
    case 'altar': {
      g.add(buildFurnishing('altar', tintColor));
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62),
        pbrMat(0x8e6fbe, { emissive: 0x6135ab, emissiveIntensity: 0.74 })
      );
      core.position.y = 1.65;
      core.onBeforeRender = () => {
        const time = performance.now() * 0.001;
        core.position.y = 1.65 + Math.sin(2 * time) * 0.081;
        core.rotation.y = time * 0.42;
      };
      g.add(core);
      break;
    }
    case 'banner': {
      const woodMat = pbrMat(0x7c3e1d);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.8, 8), woodMat);
      pole.position.y = 1.9;
      pole.castShadow = true;
      g.add(pole);
      const clothMat = pbrMat(tintColor ?? 0xb91c1c);
      clothMat.side = THREE.DoubleSide;
      const base = clothMat.onBeforeCompile;
      clothMat.onBeforeCompile = (shader, renderer) => {
        base.call(clothMat, shader, renderer);
        shader.vertexShader = 'varying vec2 vFlag;\n' +
          shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vFlag = uv;');
        shader.fragmentShader = 'varying vec2 vFlag;\n' + shader.fragmentShader.replace(
          '#include <color_fragment>', /* glsl */ `
            #include <color_fragment>
            vec2 d = abs(vFlag - .5) * vec2(.9, 1.55);
            float edge = min(.45 - d.x, .775 - d.y);
            float dist = min(abs(edge - .057), abs(d.x + d.y - .29));
            float line = 1. - smoothstep(.009, .009 + max(.002, fwidth(dist)), dist);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.,.65,.22), max(line, 1. - smoothstep(.12, .14, length(d))));
          `);
      };
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.55, 10, 3).rotateY(-Math.PI / 2), clothMat);
      animateProp(cloth, `
        float weight = position.z + 0.45;
        transformed.x += 0.16 * weight * sin(uTime * 3.6 - weight * 5. + position.y);
        transformed.y += 0.033 * weight * cos(uTime * 2.2 + weight * 4.);
      `);
      cloth.position.set(0, 2.75, 0.5);
      cloth.castShadow = true;
      g.add(cloth);
      break;
    }
  }
  if (viewTarget && ['house', 'gate', 'pavilion', 'pagoda', 'pine', 'blossom_tree', 'bamboo', 'rock'].includes(kind)) {
    const mesh = g.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    protectActorView(mesh.material, viewTarget, cutoutWeight, actorScale);
  }
  return g;
}

export function createChestMesh(opened = false): { group: THREE.Group; lid: THREE.Object3D } {
  const g = new THREE.Group();
  const lid = buildFurnishing('chestLid');
  lid.position.set(0, 0.56, -0.32);
  lid.rotation.x = opened ? -Math.PI * 0.45 : 0;
  g.add(buildFurnishing('chest'), lid);
  return { group: g, lid };
}

export function createBedMesh(): THREE.Group {
  return new THREE.Group().add(buildFurnishing('bed'));
}

export function createSteleMesh(): THREE.Group {
  return new THREE.Group().add(buildFurnishing('stele'));
}

export function createPortalMesh(): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.09, 10, 28),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.1;
  g.add(ring);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.9, 24),
    new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
    })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.06;
  g.add(disc);
  return g;
}

export function createTriggerMarkerMesh(radius: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(0.5, radius - 0.14), radius, 28),
    new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.08;
  return mesh;
}

export function createSpawnPointMarkerMesh(): THREE.Group {
  const g = new THREE.Group();
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.75, 0.07, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x10b981 })
  );
  baseRing.rotation.x = -Math.PI / 2;
  baseRing.position.y = 0.08;
  g.add(baseRing);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.22, 1.5, 10),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.72,
    })
  );
  beacon.position.y = 0.8;
  g.add(beacon);

  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.6, 8),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  );
  arrow.rotation.x = Math.PI / 2;
  arrow.position.set(0, 0.38, 0.85);
  g.add(arrow);
  return g;
}

/**
 * Editor-only 3D marker for an NPC behavior script waypoint (#1586).
 * Points along local +Z so `rotation.y = rotY` matches runtime `Math.atan2(dx, dz)`.
 */
export function createWaypointMarkerMesh(hasFacing: boolean, selected = false): THREE.Group {
  const g = new THREE.Group();
  const mainColor = selected ? 0xfef08a : 0x38bdf8;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.05, 8, 24),
    new THREE.MeshBasicMaterial({ color: mainColor })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  g.add(ring);

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.36, 20),
    new THREE.MeshBasicMaterial({
      color: mainColor,
      transparent: true,
      opacity: selected ? 0.42 : 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.06;
  g.add(disc);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.88, 8),
    new THREE.MeshBasicMaterial({ color: mainColor })
  );
  pole.position.y = 0.48;
  g.add(pole);

  const gem = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.18, 0),
    new THREE.MeshBasicMaterial({ color: selected ? 0xfde047 : 0x7dd3fc })
  );
  gem.position.y = 0.98;
  g.add(gem);

  // Facing indicator (+Z): bright amber when `rotY` is explicitly set, muted when auto-facing travel direction.
  const arrowGroup = new THREE.Group();
  arrowGroup.name = 'WaypointFacingArrow';
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 0.46, 8),
    new THREE.MeshBasicMaterial({
      color: hasFacing ? 0xfbbf24 : 0x94a3b8,
      transparent: !hasFacing,
      opacity: hasFacing ? 0.95 : 0.45,
    })
  );
  shaft.rotation.x = Math.PI / 2;
  shaft.position.set(0, 0.3, 0.32);
  arrowGroup.add(shaft);

  const head = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.34, 8),
    new THREE.MeshBasicMaterial({
      color: hasFacing ? 0xfbbf24 : 0x94a3b8,
      transparent: !hasFacing,
      opacity: hasFacing ? 1 : 0.45,
    })
  );
  head.rotation.x = Math.PI / 2;
  head.position.set(0, 0.3, 0.68);
  arrowGroup.add(head);

  g.add(arrowGroup);
  return g;
}
