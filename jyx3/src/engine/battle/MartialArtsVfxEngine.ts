import * as THREE from 'three';
import { disposeObjectSubtree } from '../core/AssetCache';

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  duration: number;
  update: (t: number) => void;
}

let sharedGlowTex: THREE.CanvasTexture | null = null;
function getGlowTexture(): THREE.CanvasTexture {
  if (sharedGlowTex) return sharedGlowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.88)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.32)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedGlowTex = new THREE.CanvasTexture(c);
  sharedGlowTex.colorSpace = THREE.SRGBColorSpace;
  return sharedGlowTex;
}

let sharedSlashTex: THREE.CanvasTexture | null = null;
function getSlashArcTexture(): THREE.CanvasTexture {
  if (sharedSlashTex) return sharedSlashTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128;
  const cy = 128;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy, 88 - i * 4, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 - i * 0.055})`;
    ctx.lineWidth = 22 - i * 2.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 88, -Math.PI * 0.36, Math.PI * 0.36);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.stroke();
  sharedSlashTex = new THREE.CanvasTexture(c);
  sharedSlashTex.colorSpace = THREE.SRGBColorSpace;
  return sharedSlashTex;
}

let sharedShockRingTex: THREE.CanvasTexture | null = null;
function getShockRingTexture(): THREE.CanvasTexture {
  if (sharedShockRingTex) return sharedShockRingTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 24, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  g.addColorStop(0.76, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.88, 'rgba(255,255,255,0.45)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedShockRingTex = new THREE.CanvasTexture(c);
  sharedShockRingTex.colorSpace = THREE.SRGBColorSpace;
  return sharedShockRingTex;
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
    fromWorld?: THREE.Vector3,
    cellSize = 1.0
  ): void {
    const s = Math.max(0.75, Math.min(1.65, cellSize));
    const center =
      targets.length > 0
        ? targets
            .reduce((acc, p) => acc.add(p), new THREE.Vector3())
            .divideScalar(targets.length)
        : new THREE.Vector3();
    const origin = fromWorld ? fromWorld.clone() : center.clone();

    if (style === 'beam' || style === 'frost') {
      this.spawnBeamOrRune(origin, targets, style === 'frost', s);
    } else if (style === 'anqi' || style === 'hidden_weapon') {
      this.spawnAnqiDarts(origin, targets, s);
    } else if (style === 'sword_rain') {
      this.spawnSwordRain(targets, s);
    } else if (style === 'palm' || style === 'neigong') {
      this.spawnShockwaveBurst(origin, center, targets, style === 'neigong', s);
    } else if (style === 'golden_heal' || style === 'heal') {
      this.spawnGoldenHeal(targets, s);
    } else if (style === 'poison_mist' || style === 'poison') {
      this.spawnPoisonMist(targets, s);
    } else if (style === 'flame' || style === 'shuadao') {
      this.spawnSlashArc(origin, center, 0xff6b2b, true, s);
      for (const wp of targets) {
        this.spawnImpactFlash(wp, 0xff9248, s);
        this.spawnImpactSparks(wp, 0xff8c38, 14, false, s);
      }
    } else {
      // 'slash' / 'yujian' default jade-azure sword arc
      this.spawnSlashArc(origin, center, 0x38e8ff, false, s);
      for (const wp of targets) {
        this.spawnImpactFlash(wp, 0xa5f3fc, s);
        this.spawnImpactSparks(wp, 0x67e8f9, 12, false, s);
      }
    }
  }

  private addEffect(mesh: THREE.Object3D, duration: number, update: (t: number) => void): void {
    this.hostGroup.add(mesh);
    this.active.push({ mesh, age: 0, duration, update });
  }

  private spawnImpactFlash(wp: THREE.Vector3, colorHex: number, s: number): void {
    const mat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: new THREE.Color(colorHex).multiplyScalar(1.6),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(wp.x, wp.y + 1.0, wp.z);
    sprite.scale.setScalar(0.8 * s);
    this.addEffect(sprite, 0.36, (t) => {
      const k = Math.sin(t * Math.PI);
      sprite.scale.setScalar((0.75 + t * 1.45) * s);
      mat.opacity = k * 0.92;
    });
  }

  private spawnSlashArc(
    from: THREE.Vector3,
    target: THREE.Vector3,
    colorHex: number,
    isFlame: boolean,
    s: number
  ): void {
    const grp = new THREE.Group();
    grp.position.set(target.x, target.y + 1.05, target.z);
    const dirAngle = Math.atan2(target.x - from.x, target.z - from.z);
    grp.rotation.y = dirAngle;

    const arcGeo = new THREE.PlaneGeometry(2.3 * s, 2.3 * s);
    const arcMat = new THREE.MeshBasicMaterial({
      map: getSlashArcTexture(),
      color: new THREE.Color(colorHex).multiplyScalar(1.75),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arc1 = new THREE.Mesh(arcGeo, arcMat);
    arc1.rotation.set(Math.PI * 0.38, 0, -0.7);
    grp.add(arc1);

    const arcMat2 = arcMat.clone();
    arcMat2.color = new THREE.Color(isFlame ? 0xfde047 : 0xe0f2fe).multiplyScalar(1.5);
    const arc2 = new THREE.Mesh(arcGeo, arcMat2);
    arc2.rotation.set(-Math.PI * 0.32, 0.4, 0.85);
    arc2.scale.setScalar(0.86);
    grp.add(arc2);

    const light = new THREE.PointLight(colorHex, isFlame ? 3.8 : 2.8, 6.5 * s, 1.5);
    grp.add(light);

    this.addEffect(grp, 0.46, (t) => {
      arc1.rotation.z = -1.1 + t * 2.5;
      arc2.rotation.z = 1.15 - t * 2.4;
      grp.scale.setScalar(0.75 + t * 0.55);
      arcMat.opacity = (1 - t) * 0.96;
      arcMat2.opacity = (1 - t) * 0.84;
      light.intensity = (1 - t) * (isFlame ? 3.8 : 2.8);
    });
  }

  private spawnSwordRain(targets: THREE.Vector3[], s: number): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const blades: Array<{
        sprite: THREE.Sprite;
        mat: THREE.SpriteMaterial;
        ox: number;
        oz: number;
        delay: number;
      }> = [];
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.SpriteMaterial({
          map: getGlowTexture(),
          color: new THREE.Color(0x7dd3fc).multiplyScalar(1.75),
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(0.28 * s, 1.85 * s, 1);
        const ox = (Math.random() - 0.5) * 0.65 * s;
        const oz = (Math.random() - 0.5) * 0.65 * s;
        sprite.position.set(wp.x + ox, wp.y + 5.2, wp.z + oz);
        grp.add(sprite);
        blades.push({ sprite, mat, ox, oz, delay: i * 0.1 });
      }
      const ringMat = new THREE.MeshBasicMaterial({
        map: getShockRingTexture(),
        color: new THREE.Color(0x38bdf8).multiplyScalar(1.65),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.7 * s, 1.7 * s), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wp.x, wp.y + 0.12, wp.z);
      grp.add(ring);

      this.addEffect(grp, 0.62, (t) => {
        for (const b of blades) {
          const lt = Math.max(0, Math.min(1, (t - b.delay) / 0.52));
          b.sprite.position.set(wp.x + b.ox, wp.y + 5.2 - lt * 4.5, wp.z + b.oz);
          b.mat.opacity = Math.sin(lt * Math.PI);
        }
        ring.scale.setScalar(0.55 + t * 1.15);
        ringMat.opacity = (1 - t) * 0.85;
      });
      this.spawnImpactSparks(wp, 0xbae6fd, 8, false, s);
    }
  }

  private spawnAnqiDarts(origin: THREE.Vector3, targets: THREE.Vector3[], s: number): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const mat = new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(0xfef08a).multiplyScalar(1.8),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const dart = new THREE.Sprite(mat);
      dart.scale.set(0.32 * s, 0.32 * s, 1);
      const trailMat = mat.clone();
      trailMat.color = new THREE.Color(0x67e8f9).multiplyScalar(1.5);
      const trail = new THREE.Sprite(trailMat);
      trail.scale.set(0.24 * s, 0.24 * s, 1);

      const start = new THREE.Vector3(origin.x, origin.y + 1.15, origin.z);
      const end = new THREE.Vector3(wp.x, wp.y + 1.0, wp.z);
      dart.position.copy(start);
      trail.position.copy(start);
      grp.add(dart, trail);

      this.addEffect(grp, 0.38, (t) => {
        dart.position.lerpVectors(start, end, t);
        dart.position.y += Math.sin(t * Math.PI) * 0.45 * s;
        const tt = Math.max(0, t - 0.08);
        trail.position.lerpVectors(start, end, tt);
        trail.position.y += Math.sin(tt * Math.PI) * 0.45 * s;
        mat.opacity = t < 0.86 ? 1 : (1 - t) / 0.14;
        trailMat.opacity = mat.opacity * 0.7;
      });
      this.spawnImpactFlash(wp, 0xfef08a, s * 0.85);
      this.spawnImpactSparks(wp, 0xfef08a, 8, false, s);
    }
  }

  private spawnBeamOrRune(
    origin: THREE.Vector3,
    targets: THREE.Vector3[],
    isFrost: boolean,
    s: number
  ): void {
    const col = isFrost ? 0x67e8f9 : 0xc084fc;
    for (const wp of targets) {
      const grp = new THREE.Group();
      const pillarMat = new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(col).multiplyScalar(1.7),
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pillar = new THREE.Sprite(pillarMat);
      pillar.scale.set(0.95 * s, 3.2 * s, 1);
      pillar.position.set(wp.x, wp.y + 1.5, wp.z);
      grp.add(pillar);

      const ringMat = new THREE.MeshBasicMaterial({
        map: getShockRingTexture(),
        color: new THREE.Color(col).multiplyScalar(1.7),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const rune = new THREE.Mesh(new THREE.PlaneGeometry(1.65 * s, 1.65 * s), ringMat);
      rune.rotation.x = -Math.PI / 2;
      rune.position.set(wp.x, wp.y + 0.12, wp.z);
      grp.add(rune);

      this.addEffect(grp, 0.54, (t) => {
        const w = (1.1 - t * 0.45) * s;
        pillar.scale.set(w, (1.4 + t * 2.2) * s, 1);
        rune.rotation.z = t * 4.2;
        rune.scale.setScalar(0.7 + t * 0.65);
        pillarMat.opacity = (1 - t) * 0.92;
        ringMat.opacity = (1 - t) * 0.86;
      });
      this.spawnImpactSparks(wp, col, 10, true, s);
    }
    this.spawnImpactFlash(origin, col, s * 0.8);
  }

  private spawnShockwaveBurst(
    origin: THREE.Vector3,
    center: THREE.Vector3,
    targets: THREE.Vector3[],
    isNeigong: boolean,
    s: number
  ): void {
    const col = isNeigong ? 0xfacc15 : 0xff9f1c;
    const mat = new THREE.MeshBasicMaterial({
      map: getShockRingTexture(),
      color: new THREE.Color(col).multiplyScalar(1.85),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const wave = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * s, 1.6 * s), mat);
    wave.rotation.x = -Math.PI / 2;
    wave.position.set(center.x, center.y + 0.45, center.z);
    this.addEffect(wave, 0.54, (t) => {
      wave.scale.setScalar(0.55 + t * (isNeigong ? 2.1 : 1.65));
      mat.opacity = (1 - t) * 0.95;
    });

    if (origin.distanceToSquared(center) > 0.25) {
      this.spawnImpactFlash(origin, col, s * 0.7);
    }
    for (const wp of targets) {
      this.spawnImpactFlash(wp, col, s);
      this.spawnImpactSparks(wp, col, 12, false, s);
    }
  }

  private spawnGoldenHeal(targets: THREE.Vector3[], s: number): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const beamMat = new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(0x6ee7b7).multiplyScalar(1.55),
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beam = new THREE.Sprite(beamMat);
      beam.scale.set(1.15 * s, 3.0 * s, 1);
      beam.position.set(wp.x, wp.y + 1.4, wp.z);
      grp.add(beam);

      const ringMat = new THREE.MeshBasicMaterial({
        map: getShockRingTexture(),
        color: new THREE.Color(0xfde047).multiplyScalar(1.5),
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.35 * s, 1.35 * s), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wp.x, wp.y + 0.14, wp.z);
      grp.add(ring);

      this.addEffect(grp, 0.78, (t) => {
        const pulse = Math.sin(t * Math.PI);
        beam.scale.set((1.0 + pulse * 0.35) * s, (2.2 + t * 1.1) * s, 1);
        ring.scale.setScalar(0.75 + t * 0.7);
        beamMat.opacity = pulse * 0.85;
        ringMat.opacity = pulse * 0.85;
      });
      this.spawnImpactSparks(wp, 0xfde047, 10, true, s);
    }
  }

  private spawnPoisonMist(targets: THREE.Vector3[], s: number): void {
    for (const wp of targets) {
      const grp = new THREE.Group();
      const puffs: Array<{ sprite: THREE.Sprite; mat: THREE.SpriteMaterial; ox: number; oz: number }> = [];
      for (let i = 0; i < 4; i++) {
        const mat = new THREE.SpriteMaterial({
          map: getGlowTexture(),
          color: new THREE.Color(i % 2 === 0 ? 0xc084fc : 0x4ade80).multiplyScalar(1.25),
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        const a = (i / 4) * Math.PI * 2;
        const ox = Math.cos(a) * 0.28 * s;
        const oz = Math.sin(a) * 0.28 * s;
        sprite.position.set(wp.x + ox, wp.y + 0.75, wp.z + oz);
        sprite.scale.setScalar(0.9 * s);
        grp.add(sprite);
        puffs.push({ sprite, mat, ox, oz });
      }
      this.addEffect(grp, 0.78, (t) => {
        for (let i = 0; i < puffs.length; i++) {
          const p = puffs[i];
          p.sprite.scale.setScalar((0.75 + t * 0.95) * s);
          p.sprite.position.y = wp.y + 0.7 + t * 0.75 + i * 0.08;
          p.mat.opacity = Math.sin(t * Math.PI) * 0.68;
        }
      });
      this.spawnImpactSparks(wp, 0xa855f7, 8, true, s);
    }
  }

  private spawnImpactSparks(
    wp: THREE.Vector3,
    colorHex: number,
    count: number,
    riseUp = false,
    s = 1.0
  ): void {
    const positions = new Float32Array(count * 3);
    const velocities: number[] = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = wp.x;
      positions[i * 3 + 1] = wp.y + (riseUp ? 0.25 : 0.95);
      positions[i * 3 + 2] = wp.z;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (riseUp ? 0.55 + Math.random() * 0.65 : 1.55 + Math.random() * 1.65) * s;
      velocities.push(
        Math.cos(a) * spd,
        riseUp ? 2.0 + Math.random() * 1.6 : 0.9 + Math.random() * 1.9,
        Math.sin(a) * spd
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: getGlowTexture(),
      color: new THREE.Color(colorHex).multiplyScalar(1.75),
      size: 0.26 * s,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    this.addEffect(pts, 0.52, (t) => {
      const attr = geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        arr[i * 3] = wp.x + velocities[i * 3] * t * 0.58;
        arr[i * 3 + 1] =
          wp.y + (riseUp ? 0.25 : 0.95) + velocities[i * 3 + 1] * t * 0.62 - (riseUp ? 0 : t * t * 1.35);
        arr[i * 3 + 2] = wp.z + velocities[i * 3 + 2] * t * 0.58;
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
