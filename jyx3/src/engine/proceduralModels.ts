import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelStyle, PropKind } from '../core/schema/modSchema';
import { getToonGradientMap } from './wuxiaTextures';

const gltfLoader = new GLTFLoader();

export async function loadGltfModel(url: string): Promise<THREE.Group> {
  const gltf = await gltfLoader.loadAsync(url);
  gltf.scene.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return gltf.scene;
}

function toonMat(
  color: THREE.ColorRepresentation,
  emissive?: THREE.ColorRepresentation,
  emissiveIntensity = 0
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradientMap(),
    emissive: emissive ?? 0x000000,
    emissiveIntensity,
  });
}

function addOutline(mesh: THREE.Mesh, thickness = 1.045): void {
  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0x151210,
    side: THREE.BackSide,
  });
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.scale.setScalar(thickness);
  mesh.add(outline);
}

function shadow(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

export interface CharacterRig {
  group: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  weaponPivot: THREE.Object3D;
  ringMesh: THREE.Mesh;
}

const STYLE_COLORS: Record<
  ModelStyle,
  { robe: number; trim: number; skin: number; hair: number; hat?: 'bamboo' | 'crown' | 'hood' | 'bun' }
> = {
  hero: { robe: 0x2b5c8f, trim: 0xd9a043, skin: 0xf2ccb0, hair: 0x1a1a22 },
  swordswoman: { robe: 0x7c346e, trim: 0xf6d88c, skin: 0xf7dac6, hair: 0x18151f, hat: 'bun' },
  elder: { robe: 0x456358, trim: 0xe6d8b9, skin: 0xedd1ba, hair: 0xe2e2e2, hat: 'crown' },
  monk: { robe: 0x9b4d22, trim: 0xd9a043, skin: 0xe0a984, hair: 0x261f1b },
  bandit: { robe: 0x572626, trim: 0xa46c44, skin: 0xd9a37e, hair: 0x231d1b, hat: 'bamboo' },
  villain: { robe: 0x35144d, trim: 0xa855f7, skin: 0xdcccd4, hair: 0xeaeaea, hat: 'hood' },
  scholar: { robe: 0x385b78, trim: 0xe1cd9f, skin: 0xedd0b8, hair: 0x1d1d26, hat: 'crown' },
  merchant: { robe: 0x8b6a35, trim: 0xf3d363, skin: 0xedc7a6, hair: 0x2b241d, hat: 'crown' },
};

export function createCharacterRig(style: ModelStyle | string = 'hero', teamColor?: number): CharacterRig {
  const cfg = STYLE_COLORS[(style as ModelStyle) in STYLE_COLORS ? (style as ModelStyle) : 'hero'];
  const group = new THREE.Group();

  const robeMat = toonMat(cfg.robe);
  const trimMat = toonMat(cfg.trim);
  const skinMat = toonMat(cfg.skin);
  const hairMat = toonMat(cfg.hair);

  // Ground selection/team ring
  const ringGeo = new THREE.RingGeometry(0.46, 0.62, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: teamColor ?? 0xd9a043,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: teamColor ? 0.72 : 0.35,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.03;
  group.add(ringMesh);

  // Legs + boots
  const legGeo = new THREE.CylinderGeometry(0.11, 0.095, 0.68, 10);
  const bootMat = toonMat(0x211e1c);
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.15, 0.7, 0);
  const leftLegMesh = new THREE.Mesh(legGeo, bootMat);
  leftLegMesh.position.y = -0.34;
  leftLeg.add(leftLegMesh);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.15, 0.7, 0);
  const rightLegMesh = new THREE.Mesh(legGeo, bootMat);
  rightLegMesh.position.y = -0.34;
  rightLeg.add(rightLegMesh);
  group.add(rightLeg);

  // Flowing wuxia robe skirt + torso + cape sash
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.42, 0.62, 12), robeMat);
  skirt.position.y = 0.72;
  addOutline(skirt, 1.04);
  group.add(skirt);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.28, 0.62, 12), robeMat);
  torso.position.y = 1.24;
  addOutline(torso, 1.04);
  group.add(torso);

  const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.13, 12), trimMat);
  sash.position.y = 0.99;
  group.add(sash);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 14), trimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.54;
  group.add(collar);

  // Head + Hair + Ponytail
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), skinMat);
  head.position.y = 1.79;
  addOutline(head, 1.05);
  group.add(head);

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.256, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hairCap.position.y = 1.82;
  group.add(hairCap);

  if (cfg.hat === 'bamboo') {
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.24, 18), toonMat(0xa58250));
    hat.position.y = 2.05;
    addOutline(hat, 1.03);
    group.add(hat);
  } else if (cfg.hat === 'crown') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 8), trimMat);
    crown.position.y = 2.1;
    group.add(crown);
  } else if (cfg.hat === 'bun') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), hairMat);
    bun.position.set(0, 2.08, -0.05);
    group.add(bun);
  } else if (cfg.hat === 'hood') {
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.42, 12), robeMat);
    hood.position.y = 1.99;
    group.add(hood);
  } else {
    // Classic high wuxia ponytail
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.48, 8), hairMat);
    tail.position.set(0, 1.88, -0.26);
    tail.rotation.x = -0.85;
    group.add(tail);
  }

  // Arms
  const armGeo = new THREE.CylinderGeometry(0.08, 0.085, 0.56, 10);
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.34, 1.46, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, robeMat);
  leftArmMesh.position.y = -0.24;
  leftArm.add(leftArmMesh);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.34, 1.46, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, robeMat);
  rightArmMesh.position.y = -0.24;
  rightArm.add(rightArmMesh);

  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0, -0.48, 0.08);
  if (style === 'hero' || style === 'swordswoman' || style === 'scholar') {
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.22, 6), trimMat);
    hilt.rotation.x = Math.PI / 2;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.045), trimMat);
    guard.position.z = 0.08;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.018, 0.96), toonMat(0xe2eef8));
    blade.position.z = 0.56;
    weaponPivot.add(hilt, guard, blade);
  } else if (style === 'bandit') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.022, 0.88), toonMat(0xb6c0c9));
    blade.position.z = 0.46;
    weaponPivot.add(blade);
  }
  rightArm.add(weaponPivot);
  group.add(rightArm);

  shadow(group);
  return {
    group,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponPivot,
    ringMesh,
  };
}

function createChineseEaveRoof(radius: number, height: number, color: THREE.ColorRepresentation): THREE.Group {
  const g = new THREE.Group();
  const roof = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 6), toonMat(color));
  addOutline(roof, 1.025);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.08, radius * 0.96, 0.18, 6), toonMat(0x1f2a33));
  rim.position.y = -height * 0.48;
  g.add(roof, rim);
  return g;
}

export function createPropMesh(kind: PropKind, colorTint?: string): THREE.Group {
  const g = new THREE.Group();
  const tintColor = colorTint ? new THREE.Color(colorTint) : null;

  switch (kind) {
    case 'pavilion': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.0, 0.42, 8), toonMat(0x9a9488));
      base.position.y = 0.21;
      g.add(base);
      const pillarMat = toonMat(0x882c24);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2 + Math.PI / 4;
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 2.7, 8), pillarMat);
        p.position.set(Math.cos(ang) * 1.85, 1.55, Math.sin(ang) * 1.85);
        g.add(p);
      }
      const roof = createChineseEaveRoof(3.4, 1.35, tintColor ?? 0x263b4d);
      roof.position.y = 3.45;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), toonMat(0xd9a043));
      finial.position.y = 4.25;
      g.add(roof, finial);
      break;
    }
    case 'house': {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.4, 4.5), toonMat(0x88837b));
      plinth.position.y = 0.2;
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.9, 2.6, 3.8), toonMat(0xdfd1ba));
      body.position.y = 1.68;
      addOutline(body, 1.02);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.85, 0.14), toonMat(0x633922));
      door.position.set(0, 1.25, 1.92);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.2, 4.0), toonMat(0x522e1b));
      beam.position.y = 2.95;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.1, 1.7, 4), toonMat(tintColor ?? 0x2b3d4f));
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 3.85;
      addOutline(roof, 1.02);
      g.add(plinth, body, door, beam, roof);
      break;
    }
    case 'gate': {
      const pillarMat = toonMat(0x882e24);
      const leftP = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 3.9, 10), pillarMat);
      leftP.position.set(-2.3, 1.95, 0);
      const rightP = leftP.clone();
      rightP.position.x = 2.3;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.45, 0.62), toonMat(0x4b2a19));
      beam.position.set(0, 3.6, 0);
      const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.62, 0.18), toonMat(0x1f2937));
      plaque.position.set(0, 3.25, 0.25);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.45, 1.7), toonMat(tintColor ?? 0x2a3b4c));
      roof.position.set(0, 4.1, 0);
      addOutline(roof, 1.02);
      g.add(leftP, rightP, beam, plaque, roof);
      break;
    }
    case 'pagoda': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.58, 8), toonMat(0x878279));
      base.position.y = 0.29;
      g.add(base);
      for (let t = 0; t < 3; t++) {
        const w = 2.7 - t * 0.55;
        const y = 1.35 + t * 2.15;
        const wall = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.72, w * 0.76, 1.45, 8), toonMat(0xd6c7ae));
        wall.position.y = y;
        const roof = createChineseEaveRoof(w * 1.3, 0.95, tintColor ?? 0x263f4e);
        roof.position.y = y + 1.1;
        g.add(wall, roof);
      }
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.15, 8), toonMat(0xd9a043));
      spire.position.y = 7.65;
      g.add(spire);
      break;
    }
    case 'bridge': {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.3, 6.4), toonMat(0x8a5b38));
      deck.position.y = 0.58;
      const railL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.7, 6.4), toonMat(0x633f24));
      railL.position.set(-1.3, 1.0, 0);
      const railR = railL.clone();
      railR.position.x = 1.3;
      g.add(deck, railL, railR);
      break;
    }
    case 'lantern': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 1.8, 8), toonMat(0x7d7b74));
      post.position.y = 0.9;
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.56, 0.46),
        toonMat(tintColor ?? 0xffc15e, tintColor ?? 0xff9800, 1.1)
      );
      glow.position.y = 2.08;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.42, 4), toonMat(0x4b4a46));
      cap.rotation.y = Math.PI / 4;
      cap.position.y = 2.52;
      g.add(post, glow, cap);
      break;
    }
    case 'banner': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 4.3, 8), toonMat(0x5d3d24));
      pole.position.y = 2.15;
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.3, 1.05), toonMat(tintColor ?? 0xa82e2e));
      cloth.position.set(0, 2.95, 0.56);
      g.add(pole, cloth);
      break;
    }
    case 'altar': {
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 4.1, 0.5, 8), toonMat(0x40374c));
      tier1.position.y = 0.25;
      const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.8, 0.5, 8), toonMat(0x524563));
      tier2.position.y = 0.75;
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.8),
        toonMat(tintColor ?? 0xc084fc, tintColor ?? 0x7c3aed, 0.85)
      );
      core.position.y = 2.1;
      g.add(tier1, tier2, core);
      break;
    }
    case 'pine': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.3, 8), toonMat(0x5c3f29));
      trunk.position.y = 1.15;
      g.add(trunk);
      const leafMat = toonMat(tintColor ?? 0x265a3e);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.6 - i * 0.32, 1.55, 10), leafMat);
        cone.position.y = 2.45 + i * 0.98;
        addOutline(cone, 1.03);
        g.add(cone);
      }
      break;
    }
    case 'bamboo': {
      const bMat = toonMat(tintColor ?? 0x4b9454);
      const offsets: Array<[number, number, number]> = [
        [0, 0, 4.6],
        [0.45, 0.35, 4.0],
        [-0.4, 0.3, 4.2],
        [0.2, -0.45, 3.7],
      ];
      for (const [ox, oz, h] of offsets) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, h, 8), bMat);
        stalk.position.set(ox, h / 2, oz);
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.05, 6), toonMat(0x63b26a));
        tuft.position.set(ox, h + 0.1, oz);
        g.add(stalk, tuft);
      }
      break;
    }
    case 'rock': {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), toonMat(tintColor ?? 0x6f767d));
      rock.scale.set(1.25, 0.9, 1.05);
      rock.position.y = 0.75;
      addOutline(rock, 1.03);
      g.add(rock);
      break;
    }
    case 'water': {
      const pool = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 0.12, 3.6),
        new THREE.MeshStandardMaterial({
          color: tintColor ?? 0x2d7694,
          roughness: 0.15,
          metalness: 0.35,
          transparent: true,
          opacity: 0.84,
        })
      );
      pool.position.y = 0.06;
      g.add(pool);
      break;
    }
    case 'campfire': {
      const logMat = toonMat(0x52351f);
      for (let i = 0; i < 3; i++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.15, 6), logMat);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = (i * Math.PI) / 3;
        log.position.y = 0.12;
        g.add(log);
      }
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.34, 0.9, 7),
        toonMat(0xff9238, 0xff5722, 1.3)
      );
      flame.position.y = 0.52;
      g.add(flame);
      break;
    }
    case 'blossom_tree': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.35, 2.3, 8), toonMat(0x5d3d28));
      trunk.position.y = 1.15;
      const crownMat = toonMat(tintColor ?? 0xf093ad);
      const c1 = new THREE.Mesh(new THREE.SphereGeometry(1.35, 12, 10), crownMat);
      c1.position.set(0, 2.85, 0);
      addOutline(c1, 1.03);
      const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.98, 10, 8), crownMat);
      c2.position.set(0.75, 2.55, 0.3);
      const c3 = new THREE.Mesh(new THREE.SphereGeometry(0.92, 10, 8), crownMat);
      c3.position.set(-0.7, 2.65, -0.3);
      g.add(trunk, c1, c2, c3);
      break;
    }
  }

  shadow(g);
  return g;
}

export function createBedMesh(): THREE.Group {
  const g = new THREE.Group();
  const wood = toonMat(0x693f23);
  const quilt = toonMat(0x8e2d2d);
  const pillow = toonMat(0xeae0c8);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.42, 2.2), wood);
  frame.position.y = 0.22;
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.16, 2.04), quilt);
  mattress.position.y = 0.48;
  const headP = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.14, 0.34), pillow);
  headP.position.set(0, 0.6, -0.75);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.85, 0.12), wood);
  board.position.set(0, 0.55, -1.06);
  g.add(frame, mattress, headP, board);
  shadow(g);
  return g;
}

export function createSteleMesh(): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 0.7), toonMat(0x7c7972));
  base.position.y = 0.14;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.5, 0.28), toonMat(0x9a958b));
  slab.position.y = 0.98;
  addOutline(slab, 1.04);
  g.add(base, slab);
  shadow(g);
  return g;
}

export function createBoatMesh(): THREE.Group {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 3.2), toonMat(0x784928));
  hull.position.y = 0.2;
  const cabin = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.2, 6, 1, false, 0, Math.PI), toonMat(0xb89668));
  cabin.rotation.z = Math.PI / 2;
  cabin.rotation.y = Math.PI / 2;
  cabin.position.y = 0.52;
  g.add(hull, cabin);
  shadow(g);
  return g;
}

export function createChestMesh(opened: boolean): { group: THREE.Group; lid: THREE.Object3D } {
  const group = new THREE.Group();
  const woodMat = toonMat(0x724525);
  const goldMat = toonMat(0xd9a043);

  const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.78), woodMat);
  box.position.y = 0.28;
  addOutline(box, 1.04);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.1, 0.82), goldMat);
  band.position.y = 0.45;
  group.add(box, band);

  const lid = new THREE.Group();
  lid.position.set(0, 0.55, -0.39);
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.24, 0.78), woodMat);
  lidMesh.position.set(0, 0.12, 0.39);
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.08), goldMat);
  clasp.position.set(0, 0.04, 0.79);
  lid.add(lidMesh, clasp);
  if (opened) {
    lid.rotation.x = -Math.PI * 0.45;
  }
  group.add(lid);

  shadow(group);
  return { group, lid };
}

export function createPortalMesh(): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.25, 28),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    })
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.05;

  const pillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 1.05, 2.2, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    })
  );
  pillar.position.y = 1.1;
  g.add(base, pillar);
  return g;
}

export function createTriggerMarkerMesh(radius: number): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(0.3, radius - 0.12), radius, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.4),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: true })
  );
  beacon.position.y = 1.0;
  g.add(ring, beacon);
  return g;
}
