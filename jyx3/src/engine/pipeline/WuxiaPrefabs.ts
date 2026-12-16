import * as THREE from 'three';
import type { ModelStyle, PropKind } from '../../core/schema/modSchema';
import { patchStylizedWuxiaLambert } from './NativeMaterialSystem';
import { createNativeWaterMaterial } from './NativeWaterSystem';

export interface CharacterRig {
  group: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  ringMesh: THREE.Mesh;
}

const STYLE_PALETTE: Record<
  ModelStyle,
  { robe: number; trim: number; skin: number; hair: number }
> = {
  hero: { robe: 0x1e40af, trim: 0xd97706, skin: 0xf1c27d, hair: 0x18181b },
  swordswoman: { robe: 0xf8fafc, trim: 0xf43f5e, skin: 0xfad7c0, hair: 0x111827 },
  elder: { robe: 0x78716c, trim: 0xf59e0b, skin: 0xe6be9a, hair: 0xe5e7eb },
  monk: { robe: 0xd97706, trim: 0x78350f, skin: 0xe8b98a, hair: 0xe8b98a },
  bandit: { robe: 0x7f1d1d, trim: 0x44403c, skin: 0xd9a06c, hair: 0x1c1917 },
  villain: { robe: 0x3b0764, trim: 0xe11d48, skin: 0xe2c6b0, hair: 0x0f172a },
  scholar: { robe: 0x065f46, trim: 0xa7f3d0, skin: 0xf5cba7, hair: 0x1f2937 },
  merchant: { robe: 0x92400e, trim: 0xfbbf24, skin: 0xe8bc91, hair: 0x27272a },
};

function pbrMat(
  color: number,
  opts: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number } = {}
): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    color,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1.0,
  });
  patchStylizedWuxiaLambert(m, { wrap: 0.28, brightness: 0.94 });
  return m;
}

export function createCharacterRig(style: ModelStyle, ringColor = 0xf59e0b): CharacterRig {
  const pal = STYLE_PALETTE[style] ?? STYLE_PALETTE.hero;
  const g = new THREE.Group();

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.31, 0.88, 12), pbrMat(pal.robe));
  torso.position.y = 0.96;
  torso.castShadow = true;
  g.add(torso);

  const sash = new THREE.Mesh(
    new THREE.CylinderGeometry(0.275, 0.285, 0.14, 12),
    pbrMat(pal.trim, { roughness: 0.5 })
  );
  sash.position.y = 0.72;
  g.add(sash);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), pbrMat(pal.skin));
  head.position.y = 1.62;
  head.castShadow = true;
  g.add(head);

  if (style !== 'monk') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), pbrMat(pal.hair));
    bun.position.set(0, 1.84, -0.05);
    g.add(bun);
  }

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.33, 1.32, 0);
  const laMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.64, 8), pbrMat(pal.robe));
  laMesh.position.y = -0.28;
  laMesh.castShadow = true;
  leftArm.add(laMesh);
  g.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.33, 1.32, 0);
  const raMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, 0.64, 8), pbrMat(pal.robe));
  raMesh.position.y = -0.28;
  raMesh.castShadow = true;
  rightArm.add(raMesh);

  if (style === 'hero' || style === 'swordswoman' || style === 'villain') {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.92, 0.11),
      pbrMat(0xe2e8f0, { metalness: 0.75, roughness: 0.25 })
    );
    blade.position.set(0, -0.78, 0.26);
    blade.rotation.x = Math.PI * 0.34;
    rightArm.add(blade);
  }
  g.add(rightArm);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.52, 0);
  const llMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.52, 8), pbrMat(0x1f2937));
  llMesh.position.y = -0.26;
  llMesh.castShadow = true;
  leftLeg.add(llMesh);
  g.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.52, 0);
  const rlMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.52, 8), pbrMat(0x1f2937));
  rlMesh.position.y = -0.26;
  rlMesh.castShadow = true;
  rightLeg.add(rlMesh);
  g.add(rightLeg);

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

  return { group: g, leftArm, rightArm, leftLeg, rightLeg, ringMesh };
}

export function createPropMesh(kind: PropKind, colorTint?: string): THREE.Group {
  const g = new THREE.Group();
  const tintColor = colorTint ? new THREE.Color(colorTint).getHex() : undefined;

  const woodMat = pbrMat(tintColor ?? 0x7c3e1d);
  const darkRoofMat = pbrMat(0x1f2937, { roughness: 0.62 });
  const redColMat = pbrMat(0x991b1b);
  const stoneMat = pbrMat(tintColor ?? 0x78716c, { roughness: 0.9 });
  const leafMat = pbrMat(tintColor ?? 0x166534, { roughness: 0.85 });

  switch (kind) {
    case 'pavilion': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.8, 0.45, 8), stoneMat);
      base.position.y = 0.22;
      base.receiveShadow = true;
      g.add(base);
      const step = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.25, 0.2, 8), stoneMat);
      step.position.y = 0.52;
      g.add(step);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.9, 10), redColMat);
        col.position.set(Math.cos(a) * 2.55, 2.0, Math.sin(a) * 2.55);
        col.castShadow = true;
        g.add(col);
      }
      const lowerEave = new THREE.Mesh(new THREE.ConeGeometry(4.3, 1.35, 6), darkRoofMat);
      lowerEave.position.y = 3.9;
      lowerEave.castShadow = true;
      g.add(lowerEave);
      const upperEave = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.25, 6), darkRoofMat);
      upperEave.position.y = 4.95;
      upperEave.castShadow = true;
      g.add(upperEave);
      const finial = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28),
        pbrMat(0xf59e0b, { metalness: 0.8, roughness: 0.25 })
      );
      finial.position.y = 5.75;
      g.add(finial);
      break;
    }
    case 'house': {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 5.4), stoneMat);
      plinth.position.y = 0.17;
      plinth.receiveShadow = true;
      g.add(plinth);
      const body = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.1, 4.8), pbrMat(tintColor ?? 0xe7dfd3));
      body.position.y = 1.9;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(6.72, 0.24, 4.92), woodMat);
      trim.position.y = 3.35;
      g.add(trim);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.9, 1.95, 4), darkRoofMat);
      roof.position.y = 4.4;
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.18, 1, 0.92);
      roof.castShadow = true;
      g.add(roof);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.2, 0.14), woodMat);
      door.position.set(0, 1.4, 2.42);
      g.add(door);
      break;
    }
    case 'gate': {
      for (const sx of [-2.4, 2.4]) {
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), stoneMat);
        plinth.position.set(sx, 0.27, 0);
        g.add(plinth);
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 4.4, 10), redColMat);
        pillar.position.set(sx, 2.5, 0);
        pillar.castShadow = true;
        g.add(pillar);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.42, 0.48), woodMat);
      beam.position.set(0, 4.05, 0);
      beam.castShadow = true;
      g.add(beam);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.45, 1.3), darkRoofMat);
      roof.position.set(0, 4.65, 0);
      roof.castShadow = true;
      g.add(roof);
      break;
    }
    case 'pagoda': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.5, 0.5, 8), stoneMat);
      base.position.y = 0.25;
      g.add(base);
      for (let tier = 0; tier < 3; tier++) {
        const r = 2.4 - tier * 0.48;
        const y = 1.45 + tier * 2.25;
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(r * 0.72, r * 0.78, 1.9, 8),
          tier % 2 === 0 ? pbrMat(0xd6d3d1) : redColMat
        );
        core.position.y = y;
        core.castShadow = true;
        g.add(core);
        const eave = new THREE.Mesh(new THREE.ConeGeometry(r * 1.42, 0.85, 8), darkRoofMat);
        eave.position.y = y + 1.1;
        eave.castShadow = true;
        g.add(eave);
      }
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(0.2, 1.3, 8),
        pbrMat(0xf59e0b, { metalness: 0.75 })
      );
      spire.position.y = 7.7;
      g.add(spire);
      break;
    }
    case 'bridge': {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.32, 6.2), woodMat);
      deck.position.y = 0.48;
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);
      for (const sx of [-1.25, 1.25]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.58, 6.1), redColMat);
        rail.position.set(sx, 0.92, 0);
        g.add(rail);
      }
      break;
    }
    case 'lantern': {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.75, 8), stoneMat);
      pillar.position.y = 0.88;
      pillar.castShadow = true;
      g.add(pillar);
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.48, 0.42),
        pbrMat(0xffe190, { emissive: 0xffa833, emissiveIntensity: 2.2 })
      );
      glow.position.y = 1.98;
      g.add(glow);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.42, 4), darkRoofMat);
      cap.position.y = 2.42;
      cap.rotation.y = Math.PI / 4;
      g.add(cap);
      const pt = new THREE.PointLight(0xffb457, 1.8, 10, 1.6);
      pt.position.y = 2.05;
      g.add(pt);
      break;
    }
    case 'campfire': {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI;
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.2, 8), woodMat);
        log.position.y = 0.14;
        log.rotation.z = Math.PI / 2;
        log.rotation.y = a;
        g.add(log);
      }
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, 0.92, 8),
        new THREE.MeshBasicMaterial({ color: 0xffb347 })
      );
      flame.position.y = 0.55;
      g.add(flame);
      const pt = new THREE.PointLight(0xff8c32, 2.2, 11, 1.5);
      pt.position.y = 0.8;
      g.add(pt);
      break;
    }
    case 'pine': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 2.8, 9), woodMat);
      trunk.position.y = 1.4;
      trunk.castShadow = true;
      g.add(trunk);
      for (let i = 0; i < 3; i++) {
        const crown = new THREE.Mesh(new THREE.ConeGeometry(1.75 - i * 0.35, 1.8, 9), leafMat);
        crown.position.y = 2.7 + i * 1.15;
        crown.castShadow = true;
        g.add(crown);
      }
      break;
    }
    case 'bamboo': {
      const bMat = pbrMat(tintColor ?? 0x228b22, { roughness: 0.6 });
      const offsets = [
        [-0.36, -0.22],
        [0.32, -0.32],
        [0.02, 0.36],
        [-0.22, 0.12],
      ];
      for (const [bx, bz] of offsets) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.8, 8), bMat);
        stalk.position.set(bx, 2.4, bz);
        stalk.rotation.z = bx * 0.08;
        stalk.castShadow = true;
        g.add(stalk);
      }
      break;
    }
    case 'blossom_tree': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.38, 2.4, 9), woodMat);
      trunk.position.y = 1.2;
      trunk.castShadow = true;
      g.add(trunk);
      const blossomMat = pbrMat(tintColor ?? 0xf9a8d4, { roughness: 0.82 });
      for (const [cx, cy, cz, r] of [
        [0, 3.3, 0, 1.55],
        [-0.95, 2.9, 0.55, 1.05],
        [0.95, 3.05, -0.5, 1.1],
      ]) {
        const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), blossomMat);
        puff.position.set(cx, cy, cz);
        puff.castShadow = true;
        g.add(puff);
      }
      break;
    }
    case 'rock': {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.25, 0), stoneMat);
      rock.position.y = 0.8;
      rock.scale.set(1.25, 0.9, 1.05);
      rock.castShadow = true;
      rock.receiveShadow = true;
      g.add(rock);
      break;
    }
    case 'water': {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.2, 8, 28), stoneMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.08;
      g.add(rim);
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
      g.add(pool);
      break;
    }
    case 'altar': {
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.8, 0.55, 8), stoneMat);
      b1.position.y = 0.27;
      g.add(b1);
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62),
        pbrMat(0xc084fc, { emissive: 0xa855f7, emissiveIntensity: 1.8 })
      );
      core.position.y = 1.65;
      g.add(core);
      break;
    }
    case 'banner': {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.8, 8), woodMat);
      pole.position.y = 1.9;
      pole.castShadow = true;
      g.add(pole);
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 1.55, 0.9),
        pbrMat(tintColor ?? 0xb91c1c, { roughness: 0.72 })
      );
      cloth.position.set(0, 2.75, 0.5);
      cloth.castShadow = true;
      g.add(cloth);
      break;
    }
  }
  return g;
}

export function createChestMesh(opened = false): { group: THREE.Group; lid: THREE.Object3D } {
  const g = new THREE.Group();
  const wood = pbrMat(0x854d0e);
  const gold = pbrMat(0xf59e0b, { metalness: 0.75, roughness: 0.28 });

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.65), wood);
  box.position.y = 0.28;
  box.castShadow = true;
  g.add(box);

  const lid = new THREE.Group();
  lid.position.set(0, 0.56, -0.32);
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.22, 0.68), gold);
  lidMesh.position.set(0, 0.11, 0.32);
  lidMesh.castShadow = true;
  lid.add(lidMesh);
  lid.rotation.x = opened ? -Math.PI * 0.45 : 0;
  g.add(lid);

  return { group: g, lid };
}

export function createBedMesh(): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.38, 2.2), pbrMat(0x78350f));
  frame.position.y = 0.22;
  frame.castShadow = true;
  g.add(frame);
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 2.0), pbrMat(0xe5e7eb));
  mattress.position.y = 0.48;
  g.add(mattress);
  return g;
}

export function createSteleMesh(): THREE.Group {
  const g = new THREE.Group();
  const slab = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.9, 0.28), pbrMat(0x57534e));
  slab.position.y = 1.05;
  slab.castShadow = true;
  g.add(slab);
  return g;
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
