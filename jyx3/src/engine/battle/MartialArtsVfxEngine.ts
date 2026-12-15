import * as THREE from 'three';
import { disposeObjectSubtree } from '../core/AssetCache';
import type { AnimatedCharacterHandle, VisualStyle } from '../core/types';
import { GpuVfxPool } from './GpuVfxPool';

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  duration: number;
  update: (t: number, dt: number) => void;
}

export interface SpawnVfxOptions {
  visualStyle?: VisualStyle;
  attackerHandle?: AnimatedCharacterHandle;
  isCritical?: boolean;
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

function createDissolveTrailMaterial(coreHex: number, rimHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uCoreColor: { value: new THREE.Color(coreHex).multiplyScalar(2.35) },
      uRimColor: { value: new THREE.Color(rimHex).lerp(new THREE.Color('#ffd166'), 0.45).multiplyScalar(1.9) },
      uTime: { value: 0 },
      uProgress: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      uniform float uProgress;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Calligraphic sumi-ink brush sweep framed by blazing HDR gold/azure blade edge
        float ageFade = pow(clamp(vUv.x, 0.0, 1.0), 1.35);
        float brushFibers = noise(vec2(vUv.x * 10.0 - uTime * 8.5, vUv.y * 15.0));
        float splatter = noise(vec2(vUv.x * 22.0 - uTime * 12.0, vUv.y * 28.0));
        float tipFocus = smoothstep(0.02, 0.24, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float inkMask = smoothstep(uProgress * 0.84 - 0.14, uProgress * 0.84 + 0.14, ageFade * (0.55 + brushFibers * 0.55) + vUv.x * 0.35);

        float bladeRim = smoothstep(0.70, 0.96, vUv.y) * pow(clamp(vUv.x, 0.0, 1.0), 1.4);
        float veinSpark = smoothstep(0.76, 0.95, splatter) * smoothstep(0.35, 0.9, vUv.x);
        float hotEdge = clamp(bladeRim * 1.35 + veinSpark * 0.85, 0.0, 1.0);

        vec3 sumiInk = vec3(0.028, 0.036, 0.068);
        vec3 col = mix(sumiInk, mix(uRimColor, uCoreColor, bladeRim), hotEdge);
        float alpha = ageFade * tipFocus * inkMask * (1.0 - smoothstep(0.72, 1.0, uProgress));
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, clamp(alpha * 0.96, 0.0, 1.0));
      }
    `,
  });
}

function createVolumetricQiSphereMaterial(coreHex: number, rimHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.FrontSide,
    uniforms: {
      uCoreColor: { value: new THREE.Color(coreHex).multiplyScalar(2.15) },
      uRimColor: { value: new THREE.Color(rimHex).lerp(new THREE.Color('#ffd166'), 0.42).multiplyScalar(1.9) },
      uTime: { value: 0 },
      uProgress: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      uniform float uProgress;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(abs(dot(normalize(vNormalW), V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.0);
        float swirl = sin(vUv.y * 16.0 - uTime * 11.0 + vUv.x * 6.28318);
        float bands = 0.5 + 0.5 * swirl;
        float envelope = sin(clamp(uProgress, 0.0, 1.0) * 3.14159);
        float energyMask = clamp(fresnel * 1.15 + pow(bands, 3.0) * 0.72, 0.0, 1.0);
        vec3 inkBody = vec3(0.025, 0.035, 0.072);
        vec3 goldGlow = mix(uCoreColor, uRimColor, fresnel);
        vec3 col = mix(inkBody, goldGlow, energyMask);
        float a = clamp((fresnel * 0.85 + bands * 0.42 + 0.14) * envelope, 0.0, 0.94);
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

function createSwordQiCrescentGeometry(radius: number): THREE.BufferGeometry {
  const segs = 20;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = -Math.PI * 0.45 + t * Math.PI * 0.9;
    const innerR = radius * (0.48 + 0.18 * Math.sin(t * Math.PI));
    const outerR = radius;
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);

    const v0 = i * 6;
    const v1 = v0 + 3;
    positions[v0] = cx * innerR;
    positions[v0 + 1] = 0;
    positions[v0 + 2] = cz * innerR;
    positions[v1] = cx * outerR;
    positions[v1 + 1] = 0.08 * Math.sin(t * Math.PI);
    positions[v1 + 2] = cz * outerR;

    const u0 = i * 4;
    uvs[u0] = t;
    uvs[u0 + 1] = 0;
    uvs[u0 + 2] = t;
    uvs[u0 + 3] = 1;

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export class MartialArtsVfxEngine {
  private readonly hostGroup: THREE.Group;
  private readonly active: ActiveVfx[] = [];
  private readonly pool: GpuVfxPool;
  private vfxClock = 0;

  constructor(hostGroup: THREE.Group, isMobile = false) {
    this.hostGroup = hostGroup;
    this.pool = new GpuVfxPool(hostGroup, isMobile);
  }

  public getPool(): GpuVfxPool {
    return this.pool;
  }

  public spawn(
    style: string,
    targets: THREE.Vector3[],
    fromWorld?: THREE.Vector3,
    cellSize = 1.0,
    opts?: SpawnVfxOptions
  ): void {
    const isNextGen = (opts?.visualStyle ?? 'nextgen_aa') === 'nextgen_aa';
    const s = Math.max(0.75, Math.min(1.65, cellSize)) * (opts?.isCritical ? 1.18 : 1.0);
    const center =
      targets.length > 0
        ? targets
            .reduce((acc, p) => acc.add(p), new THREE.Vector3())
            .divideScalar(targets.length)
        : new THREE.Vector3();
    const origin = fromWorld ? fromWorld.clone() : center.clone();

    if (isNextGen && opts?.attackerHandle?.weaponTipAnchor && opts?.attackerHandle?.weaponBaseAnchor) {
      const isFlame = style === 'flame' || style === 'shuadao';
      const coreCol = isFlame ? 0xff9a3c : style === 'sword_rain' ? 0x93c5fd : 0x67e8f9;
      const rimCol = isFlame ? 0xfacc15 : 0xfef08a;
      this.spawnWeaponTrailRibbon(
        opts.attackerHandle.weaponBaseAnchor,
        opts.attackerHandle.weaponTipAnchor,
        coreCol,
        rimCol
      );
    }

    if (style === 'beam' || style === 'frost') {
      this.spawnBeamOrRune(origin, targets, style === 'frost', s, isNextGen);
    } else if (style === 'anqi' || style === 'hidden_weapon') {
      this.spawnAnqiDarts(origin, targets, s, isNextGen);
    } else if (style === 'sword_rain') {
      this.spawnSwordRain(targets, s, isNextGen);
    } else if (style === 'palm' || style === 'neigong') {
      this.spawnShockwaveBurst(origin, center, targets, style === 'neigong', s, isNextGen);
    } else if (style === 'golden_heal' || style === 'heal') {
      this.spawnGoldenHeal(targets, s, isNextGen);
    } else if (style === 'poison_mist' || style === 'poison') {
      this.spawnPoisonMist(targets, s, isNextGen);
    } else if (style === 'flame' || style === 'shuadao') {
      this.spawnSlashArc(origin, center, 0xff6b2b, true, s, isNextGen);
      for (const wp of targets) {
        this.spawnImpactFlash(wp, 0xff9248, s);
        if (isNextGen) {
          this.pool.spawnBurst({
            pos: wp,
            color: 0xff8c38,
            count: 20,
            speed: 4.4 * s,
            upward: 2.5,
            life: 0.56,
            scale: 1.15 * s,
          });
          this.pool.spawnGroundDecal({
            pos: wp,
            color: 0xff6b2b,
            kind: 'scorch',
            radius: 2.1 * s,
            duration: 1.5,
          });
        } else {
          this.spawnImpactSparks(wp, 0xff8c38, 14, false, s);
        }
      }
      if (isNextGen) {
        this.pool.flashImpactLight(center, 0xff7b29, 5.2, 8.5 * s, 0.34);
      }
    } else {
      // 'slash' / 'yujian' default jade-azure sword arc
      this.spawnSlashArc(origin, center, 0x38e8ff, false, s, isNextGen);
      for (const wp of targets) {
        this.spawnImpactFlash(wp, 0xa5f3fc, s);
        if (isNextGen) {
          this.pool.spawnBurst({
            pos: wp,
            color: 0x67e8f9,
            count: 18,
            speed: 4.1 * s,
            upward: 2.1,
            life: 0.48,
            scale: 1.05 * s,
          });
        } else {
          this.spawnImpactSparks(wp, 0x67e8f9, 12, false, s);
        }
      }
      if (isNextGen) {
        this.pool.flashImpactLight(center, 0x38e8ff, 4.4, 7.5 * s, 0.3);
      }
    }
  }

  private addEffect(mesh: THREE.Object3D, duration: number, update: (t: number, dt: number) => void): void {
    this.hostGroup.add(mesh);
    this.active.push({ mesh, age: 0, duration, update });
  }

  /**
   * Real-time bone-tracked 3D weapon trail ribbon sampling world-space hilt & blade tip anchors.
   */
  private spawnWeaponTrailRibbon(
    baseAnchor: THREE.Object3D,
    tipAnchor: THREE.Object3D,
    coreHex: number,
    rimHex: number
  ): void {
    const sampleCount = 16;
    const positions = new Float32Array(sampleCount * 2 * 3);
    const uvs = new Float32Array(sampleCount * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < sampleCount; i++) {
      const u = i / (sampleCount - 1);
      const uOff = i * 4;
      uvs[uOff] = u;
      uvs[uOff + 1] = 0;
      uvs[uOff + 2] = u;
      uvs[uOff + 3] = 1;
      if (i < sampleCount - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = createDissolveTrailMaterial(coreHex, rimHex);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'WeaponTrailRibbon';
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;

    const pBase = new THREE.Vector3();
    const pTip = new THREE.Vector3();
    baseAnchor.updateWorldMatrix(true, false);
    tipAnchor.updateWorldMatrix(true, false);
    baseAnchor.getWorldPosition(pBase);
    tipAnchor.getWorldPosition(pTip);

    // Seed all ring samples at initial blade position
    for (let i = 0; i < sampleCount; i++) {
      const v0 = i * 6;
      const v1 = v0 + 3;
      positions[v0] = pBase.x;
      positions[v0 + 1] = pBase.y;
      positions[v0 + 2] = pBase.z;
      positions[v1] = pTip.x;
      positions[v1 + 1] = pTip.y;
      positions[v1 + 2] = pTip.z;
    }

    this.addEffect(mesh, 0.44, (t) => {
      mat.uniforms.uTime.value = this.vfxClock;
      mat.uniforms.uProgress.value = t;
      if (t < 0.72) {
        baseAnchor.updateWorldMatrix(true, false);
        tipAnchor.updateWorldMatrix(true, false);
        baseAnchor.getWorldPosition(pBase);
        tipAnchor.getWorldPosition(pTip);

        // Shift trail history backward and write newest sample at index sampleCount - 1
        positions.copyWithin(0, 6, sampleCount * 6);
        const last = (sampleCount - 1) * 6;
        positions[last] = pBase.x;
        positions[last + 1] = pBase.y;
        positions[last + 2] = pBase.z;
        positions[last + 3] = pTip.x;
        positions[last + 4] = pTip.y;
        positions[last + 5] = pTip.z;
        posAttr.needsUpdate = true;
      }
    });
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
    s: number,
    isNextGen: boolean
  ): void {
    const grp = new THREE.Group();
    grp.position.set(target.x, target.y + 1.05, target.z);
    const dirAngle = Math.atan2(target.x - from.x, target.z - from.z);
    grp.rotation.y = dirAngle;

    if (isNextGen) {
      const mat1 = createDissolveTrailMaterial(colorHex, isFlame ? 0xfef08a : 0xe0f2fe);
      const mesh1 = new THREE.Mesh(createSwordQiCrescentGeometry(1.55 * s), mat1);
      mesh1.rotation.set(0.34, -0.5, -0.45);
      grp.add(mesh1);

      const mat2 = createDissolveTrailMaterial(isFlame ? 0xfde047 : 0xe0f2fe, colorHex);
      const mesh2 = new THREE.Mesh(createSwordQiCrescentGeometry(1.25 * s), mat2);
      mesh2.rotation.set(-0.28, 0.5, 0.52);
      grp.add(mesh2);

      this.addEffect(grp, 0.46, (t) => {
        mesh1.rotation.y = -0.8 + t * 2.6;
        mesh2.rotation.y = 0.85 - t * 2.5;
        grp.scale.setScalar(0.85 + t * 0.45);
        mat1.uniforms.uTime.value = this.vfxClock;
        mat1.uniforms.uProgress.value = t;
        mat2.uniforms.uTime.value = this.vfxClock + 0.5;
        mat2.uniforms.uProgress.value = t;
      });
      return;
    }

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

  private spawnSwordRain(targets: THREE.Vector3[], s: number, isNextGen: boolean): void {
    if (isNextGen) {
      for (const wp of targets) {
        const swordCount = targets.length > 3 ? 4 : 7;
        for (let i = 0; i < swordCount; i++) {
          const ang = (i / swordCount) * Math.PI * 2 + Math.random() * 0.4;
          const rStart = (0.7 + Math.random() * 0.7) * s;
          const rEnd = (0.18 + Math.random() * 0.48) * s;
          const startPos = new THREE.Vector3(
            wp.x + Math.cos(ang) * rStart,
            wp.y + 5.6 + Math.random() * 1.4,
            wp.z + Math.sin(ang) * rStart
          );
          const endPos = new THREE.Vector3(
            wp.x + Math.cos(ang) * rEnd,
            wp.y + 0.42,
            wp.z + Math.sin(ang) * rEnd
          );
          this.pool.spawnSpiritSword({
            startPos,
            endPos,
            color: i % 2 === 0 ? 0x67e8f9 : 0xbae6fd,
            delay: i * 0.055,
            duration: 0.34,
            scale: 1.05 * s,
          });
        }
        this.pool.spawnGroundDecal({
          pos: wp,
          color: 0x38bdf8,
          kind: 'frost',
          radius: 2.3 * s,
          duration: 1.4,
        });
        this.pool.spawnBurst({
          pos: wp,
          color: 0xbae6fd,
          count: 14,
          speed: 3.8 * s,
          upward: 2.4,
          life: 0.52,
          scale: s,
        });
      }
      if (targets.length > 0) {
        this.pool.flashImpactLight(targets[0], 0x38bdf8, 5.0, 9.0 * s, 0.4);
      }
      return;
    }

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

  private spawnAnqiDarts(
    origin: THREE.Vector3,
    targets: THREE.Vector3[],
    s: number,
    isNextGen: boolean
  ): void {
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
      if (isNextGen) {
        this.pool.spawnBurst({
          pos: wp,
          color: 0xfef08a,
          count: 14,
          speed: 4.6 * s,
          upward: 1.9,
          life: 0.42,
          scale: s,
        });
      } else {
        this.spawnImpactSparks(wp, 0xfef08a, 8, false, s);
      }
    }
    if (isNextGen && targets.length > 0) {
      this.pool.flashImpactLight(targets[0], 0xfef08a, 3.8, 6.5 * s, 0.24);
    }
  }

  private spawnBeamOrRune(
    origin: THREE.Vector3,
    targets: THREE.Vector3[],
    isFrost: boolean,
    s: number,
    isNextGen: boolean
  ): void {
    const col = isFrost ? 0x67e8f9 : 0xc084fc;
    for (const wp of targets) {
      if (isNextGen) {
        const qiMat = createVolumetricQiSphereMaterial(col, 0xffffff);
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45 * s, 0.72 * s, 3.6 * s, 16, 1, true),
          qiMat
        );
        pillar.position.set(wp.x, wp.y + 1.8 * s, wp.z);
        this.addEffect(pillar, 0.58, (t) => {
          pillar.rotation.y = t * 5.0;
          pillar.scale.set(1 - t * 0.35, 0.65 + t * 0.65, 1 - t * 0.35);
          qiMat.uniforms.uTime.value = this.vfxClock;
          qiMat.uniforms.uProgress.value = t;
        });
        this.pool.spawnGroundDecal({
          pos: wp,
          color: col,
          kind: isFrost ? 'frost' : 'scorch',
          radius: 2.35 * s,
          duration: 1.55,
        });
        this.pool.spawnBurst({
          pos: wp,
          color: col,
          count: 18,
          speed: 2.6 * s,
          upward: 3.4,
          gravity: -1.8,
          life: 0.62,
          scale: s,
        });
      } else {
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
    }
    this.spawnImpactFlash(origin, col, s * 0.8);
    if (isNextGen && targets.length > 0) {
      this.pool.flashImpactLight(targets[0], col, 4.8, 8.2 * s, 0.36);
    }
  }

  private spawnShockwaveBurst(
    origin: THREE.Vector3,
    center: THREE.Vector3,
    targets: THREE.Vector3[],
    isNeigong: boolean,
    s: number,
    isNextGen: boolean
  ): void {
    const col = isNeigong ? 0xfacc15 : 0xff9f1c;
    if (isNextGen) {
      // Volumetric-feel FBM qi sphere expanding around strike center
      const sphereMat = createVolumetricQiSphereMaterial(col, 0xfff3b0);
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.9 * s, 18, 12), sphereMat);
      sphere.position.set(center.x, center.y + 1.0, center.z);
      this.addEffect(sphere, 0.54, (t) => {
        sphere.scale.setScalar(0.55 + t * (isNeigong ? 1.85 : 1.45));
        sphere.rotation.y = t * 2.8;
        sphereMat.uniforms.uTime.value = this.vfxClock;
        sphereMat.uniforms.uProgress.value = t;
      });
      this.pool.spawnGroundDecal({
        pos: center,
        color: col,
        kind: 'scorch',
        radius: (isNeigong ? 3.2 : 2.6) * s,
        duration: 1.6,
      });
      this.pool.flashImpactLight(center, col, isNeigong ? 5.8 : 4.8, 9.5 * s, 0.36);
    } else {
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
    }

    if (origin.distanceToSquared(center) > 0.25) {
      this.spawnImpactFlash(origin, col, s * 0.7);
    }
    for (const wp of targets) {
      this.spawnImpactFlash(wp, col, s);
      if (isNextGen) {
        this.pool.spawnBurst({
          pos: wp,
          color: col,
          count: 18,
          speed: 4.8 * s,
          upward: 2.3,
          life: 0.54,
          scale: 1.1 * s,
        });
      } else {
        this.spawnImpactSparks(wp, col, 12, false, s);
      }
    }
  }

  private spawnGoldenHeal(targets: THREE.Vector3[], s: number, isNextGen: boolean): void {
    for (const wp of targets) {
      if (isNextGen) {
        this.pool.spawnGroundDecal({
          pos: wp,
          color: 0xfde047,
          kind: 'lotus',
          radius: 2.35 * s,
          duration: 1.6,
        });
        const pillarMat = createVolumetricQiSphereMaterial(0x6ee7b7, 0xfde047);
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.65 * s, 0.85 * s, 2.8 * s, 16, 1, true),
          pillarMat
        );
        pillar.position.set(wp.x, wp.y + 1.4 * s, wp.z);
        this.addEffect(pillar, 0.76, (t) => {
          pillar.rotation.y = t * 2.2;
          pillar.scale.set(0.85 + Math.sin(t * Math.PI) * 0.25, 0.75 + t * 0.45, 0.85 + Math.sin(t * Math.PI) * 0.25);
          pillarMat.uniforms.uTime.value = this.vfxClock;
          pillarMat.uniforms.uProgress.value = t;
        });
        this.pool.spawnBurst({
          pos: wp,
          color: 0xfde047,
          count: 16,
          speed: 1.2 * s,
          upward: 2.6,
          gravity: -1.4,
          life: 0.72,
          scale: s,
        });
        this.pool.flashImpactLight(wp, 0xfde047, 3.8, 7.0 * s, 0.42);
        continue;
      }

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

  private spawnPoisonMist(targets: THREE.Vector3[], s: number, isNextGen: boolean): void {
    for (const wp of targets) {
      if (isNextGen) {
        this.pool.spawnGroundDecal({
          pos: wp,
          color: 0xa855f7,
          kind: 'poison',
          radius: 2.2 * s,
          duration: 1.5,
        });
        this.pool.spawnBurst({
          pos: wp,
          color: 0xc084fc,
          count: 10,
          speed: 1.4 * s,
          spread: 0.55,
          upward: 1.35,
          life: 0.76,
          scale: 1.45 * s,
          kind: 'puff',
        });
        this.pool.spawnBurst({
          pos: wp,
          color: 0x4ade80,
          count: 10,
          speed: 1.5 * s,
          upward: 2.2,
          gravity: -1.2,
          life: 0.68,
          scale: s,
        });
        this.pool.flashImpactLight(wp, 0xa855f7, 3.6, 6.5 * s, 0.36);
        continue;
      }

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
    this.vfxClock += dt;
    this.pool.update(dt, this.vfxClock);
    for (let i = this.active.length - 1; i >= 0; i--) {
      const vfx = this.active[i];
      vfx.age += dt;
      const t = Math.min(1, vfx.age / vfx.duration);
      vfx.update(t, dt);
      if (vfx.age >= vfx.duration) {
        this.hostGroup.remove(vfx.mesh);
        disposeObjectSubtree(vfx.mesh);
        this.active.splice(i, 1);
      }
    }
  }

  public clear(): void {
    this.pool.clear();
    for (const vfx of this.active) {
      this.hostGroup.remove(vfx.mesh);
      disposeObjectSubtree(vfx.mesh);
    }
    this.active.length = 0;
  }
}
