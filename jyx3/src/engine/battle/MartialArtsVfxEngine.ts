import * as THREE from 'three';
import { disposeObjectSubtree } from '../core/AssetCache';

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  duration: number;
  update: (t: number) => void;
}

export class MartialArtsVfxEngine {
  private readonly hostGroup: THREE.Group;
  private readonly active: ActiveVfx[] = [];

  constructor(hostGroup: THREE.Group) {
    this.hostGroup = hostGroup;
  }

  public spawn(
    style: string,
    targets: THREE.Vector3[],
    fromWorld?: THREE.Vector3
  ): void {
    const center =
      targets.length > 0
        ? targets
            .reduce((acc, p) => acc.add(p), new THREE.Vector3())
            .divideScalar(targets.length)
        : new THREE.Vector3();
    const origin = fromWorld ? fromWorld.clone() : center.clone();

    if (style === 'beam' || style === 'frost') {
      this.spawnBeamOrRune(origin, targets, style === 'frost');
    } else if (style === 'anqi' || style === 'hidden_weapon') {
      this.spawnAnqiDarts(origin, targets);
    } else if (style === 'sword_rain') {
      this.spawnSwordRain(targets);
    } else if (style === 'palm' || style === 'neigong') {
      this.spawnShockwaveBurst(center, targets, style === 'neigong');
    } else if (style === 'golden_heal' || style === 'heal') {
      this.spawnGoldenHeal(targets);
    } else if (style === 'poison_mist' || style === 'poison') {
      this.spawnPoisonMist(targets);
    } else if (style === 'flame' || style === 'shuadao') {
      this.spawnSlashArc(origin, center, 0xff6b2b, true);
      for (const wp of targets) this.spawnImpactSparks(wp, 0xff8c38, 12);
    } else {
      // 'slash' / 'yujian' default crisp jade-gold sword arc
      this.spawnSlashArc(origin, center, 0x38e8ff, false);
      for (const wp of targets) this.spawnImpactSparks(wp, 0x99f6ff, 10);
    }
  }

  private addEffect(mesh: THREE.Object3D, duration: number, update: (t: number) => void): void {
    this.hostGroup.add(mesh);
    this.active.push({ mesh, age: 0, duration, update });
  }

  private spawnSlashArc(
    from: THREE.Vector3,
    target: THREE.Vector3,
    colorHex: number,
    isFlame: boolean
  ): void {
    const grp = new THREE.Group();
    grp.position.set(target.x, target.y + 1.15, target.z);
    const dirAngle = Math.atan2(target.x - from.x, target.z - from.z);
    grp.rotation.y = dirAngle;

    const arcGeo = new THREE.RingGeometry(0.95, 1.85, 24, 1, -Math.PI * 0.45, Math.PI * 0.9);
    const arcMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(1.8),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arc = new THREE.Mesh(arcGeo, arcMat);
    arc.rotation.x = Math.PI * 0.35;
    grp.add(arc);

    const light = new THREE.PointLight(colorHex, isFlame ? 4.5 : 3.2, 8, 1.5);
    grp.add(light);

    this.addEffect(grp, 0.52, (t) => {
      arc.rotation.z = -1.2 + t * 2.8;
      grp.scale.setScalar(0.85 + t * 0.65);
      arcMat.opacity = (1 - t) * 0.95;
      light.intensity = (1 - t) * (isFlame ? 4.5 : 3.2);
    });
  }

  private spawnSwordRain(targets: THREE.Vector3[]): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const blades: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; delay: number }> = [];
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0x7dd3fc).multiplyScalar(1.7),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.55, 6), mat);
        blade.rotation.x = Math.PI;
        blade.position.set(
          wp.x + (Math.random() - 0.5) * 0.85,
          wp.y + 6.5,
          wp.z + (Math.random() - 0.5) * 0.85
        );
        grp.add(blade);
        blades.push({ mesh: blade, mat, delay: i * 0.12 });
      }
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x38bdf8).multiplyScalar(1.6),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.95, 24), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wp.x, wp.y + 0.14, wp.z);
      grp.add(ring);

      this.addEffect(grp, 0.68, (t) => {
        for (const b of blades) {
          const lt = Math.max(0, Math.min(1, (t - b.delay) / 0.55));
          b.mesh.position.y = wp.y + 6.5 - lt * 5.6;
          b.mat.opacity = Math.sin(lt * Math.PI);
        }
        ring.scale.setScalar(0.5 + t * 1.45);
        ringMat.opacity = (1 - t) * 0.82;
      });
    }
  }

  private spawnAnqiDarts(origin: THREE.Vector3, targets: THREE.Vector3[]): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const dartMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xe2e8f0).multiplyScalar(1.9),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
      });
      const dart = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.72, 6), dartMat);
      dart.rotation.x = Math.PI / 2;
      const start = new THREE.Vector3(origin.x, origin.y + 1.25, origin.z);
      const end = new THREE.Vector3(wp.x, wp.y + 1.05, wp.z);
      dart.position.copy(start);
      dart.lookAt(end);
      dart.rotateX(Math.PI / 2);
      grp.add(dart);

      this.addEffect(grp, 0.42, (t) => {
        dart.position.lerpVectors(start, end, t);
        dart.position.y += Math.sin(t * Math.PI) * 0.65;
        dartMat.opacity = t < 0.85 ? 1 : (1 - t) / 0.15;
      });
      this.spawnImpactSparks(wp, 0xfef08a, 8);
    }
  }

  private spawnBeamOrRune(
    origin: THREE.Vector3,
    targets: THREE.Vector3[],
    isFrost: boolean
  ): void {
    const col = isFrost ? 0x67e8f9 : 0xc084fc;
    for (const wp of targets) {
      const grp = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(col).multiplyScalar(1.8),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 3.6, 10), mat);
      spire.position.set(wp.x, wp.y + 1.8, wp.z);
      grp.add(spire);

      const rune = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.95, 8), mat.clone());
      rune.rotation.x = -Math.PI / 2;
      rune.position.set(wp.x, wp.y + 0.14, wp.z);
      grp.add(rune);

      this.addEffect(grp, 0.58, (t) => {
        spire.scale.set(1 - t * 0.45, 0.4 + t * 0.9, 1 - t * 0.45);
        rune.rotation.z = t * 4.2;
        rune.scale.setScalar(0.8 + t * 0.7);
        mat.opacity = (1 - t) * 0.92;
        (rune.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      });
    }
    this.spawnImpactSparks(origin, col, 6);
  }

  private spawnShockwaveBurst(
    center: THREE.Vector3,
    targets: THREE.Vector3[],
    isNeigong: boolean
  ): void {
    const col = isNeigong ? 0xfacc15 : 0xff9f1c;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(col).multiplyScalar(1.85),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const torus = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.14, 10, 32), mat);
    torus.rotation.x = Math.PI / 2;
    torus.position.set(center.x, center.y + 0.65, center.z);
    this.addEffect(torus, 0.6, (t) => {
      torus.scale.setScalar(0.6 + t * (isNeigong ? 2.8 : 2.2));
      mat.opacity = (1 - t) * 0.95;
    });
    for (const wp of targets) this.spawnImpactSparks(wp, col, 12);
  }

  private spawnGoldenHeal(targets: THREE.Vector3[]): void {
    for (const wp of targets) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x6ee7b7).multiplyScalar(1.65),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.85, 3.8, 18, 1, true), mat);
      beam.position.set(wp.x, wp.y + 1.9, wp.z);
      this.addEffect(beam, 0.82, (t) => {
        beam.rotation.y = t * 4.0;
        beam.scale.setScalar(0.85 + Math.sin(t * Math.PI) * 0.35);
        mat.opacity = Math.sin(t * Math.PI) * 0.82;
      });
      this.spawnImpactSparks(wp, 0xfde047, 10, true);
    }
  }

  private spawnPoisonMist(targets: THREE.Vector3[]): void {
    for (const wp of targets) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xc084fc).multiplyScalar(1.35),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const cloud = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9, 1), mat);
      cloud.position.set(wp.x, wp.y + 0.85, wp.z);
      this.addEffect(cloud, 0.85, (t) => {
        cloud.scale.setScalar(0.65 + t * 1.45);
        cloud.position.y = wp.y + 0.85 + t * 0.6;
        cloud.rotation.y = t * 2.4;
        mat.opacity = (1 - t) * 0.75;
      });
    }
  }

  private spawnImpactSparks(
    wp: THREE.Vector3,
    colorHex: number,
    count: number,
    riseUp = false
  ): void {
    const positions = new Float32Array(count * 3);
    const velocities: number[] = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = wp.x;
      positions[i * 3 + 1] = wp.y + (riseUp ? 0.25 : 0.95);
      positions[i * 3 + 2] = wp.z;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = riseUp ? 0.8 + Math.random() * 1.0 : 2.2 + Math.random() * 2.4;
      velocities.push(
        Math.cos(a) * spd,
        riseUp ? 2.4 + Math.random() * 2.0 : 1.0 + Math.random() * 2.2,
        Math.sin(a) * spd
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(1.8),
      size: 0.26,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    this.addEffect(pts, 0.55, (t) => {
      const attr = geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        arr[i * 3] = wp.x + velocities[i * 3] * t * 0.6;
        arr[i * 3 + 1] =
          wp.y + (riseUp ? 0.25 : 0.95) + velocities[i * 3 + 1] * t * 0.65 - (riseUp ? 0 : t * t * 1.4);
        arr[i * 3 + 2] = wp.z + velocities[i * 3 + 2] * t * 0.6;
      }
      attr.needsUpdate = true;
      mat.opacity = 1 - t;
    });
  }

  public update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const vfx = this.active[i];
      vfx.age += dt;
      const t = Math.min(1, vfx.age / vfx.duration);
      vfx.update(t);
      if (vfx.age >= vfx.duration) {
        this.hostGroup.remove(vfx.mesh);
        disposeObjectSubtree(vfx.mesh);
        this.active.splice(i, 1);
      }
    }
  }

  public clear(): void {
    for (const vfx of this.active) {
      this.hostGroup.remove(vfx.mesh);
      disposeObjectSubtree(vfx.mesh);
    }
    this.active.length = 0;
  }
}
