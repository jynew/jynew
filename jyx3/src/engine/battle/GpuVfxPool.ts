import * as THREE from 'three';

export type GroundDecalKind = 'scorch' | 'frost' | 'lotus' | 'poison';

let sharedPuffTex: THREE.Texture | null = null;
function getSoftPuffTexture(): THREE.Texture {
  if (sharedPuffTex) return sharedPuffTex;
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    sharedPuffTex = tex;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(48, 48, 4, 48, 48, 45);
  g.addColorStop(0.0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.58)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  sharedPuffTex = new THREE.CanvasTexture(c);
  sharedPuffTex.colorSpace = THREE.SRGBColorSpace;
  return sharedPuffTex;
}

function createSparkShardGeometry(): THREE.BufferGeometry {
  // Elongated diamond shard pointed along +Y for velocity stretching
  const verts = new Float32Array([
    0, 0.22, 0,
    -0.032, 0, 0,
    0, -0.09, 0.025,
    0.032, 0, 0,
    0, -0.09, -0.025,
  ]);
  const indices = [
    0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1,
    1, 4, 2, 3, 2, 4,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSpiritSwordGeometry(): THREE.BufferGeometry {
  // Bespoke 3D low-poly Wuxia flying spirit blade (~22 tris) aligned along +Y
  const verts = new Float32Array([
    // Blade tip (0)
    0, 0.92, 0,
    // Blade upper diamond (1..4)
    -0.055, 0.2, 0,
    0, 0.2, 0.018,
    0.055, 0.2, 0,
    0, 0.2, -0.018,
    // Blade base (5..8)
    -0.072, -0.42, 0,
    0, -0.42, 0.022,
    0.072, -0.42, 0,
    0, -0.42, -0.022,
    // Crossguard wing left/right (9..12)
    -0.19, -0.45, 0.02,
    0.19, -0.45, 0.02,
    0.19, -0.5, -0.02,
    -0.19, -0.5, -0.02,
    // Hilt tail (13)
    0, -0.78, 0,
  ]);
  const indices = [
    // Tip
    0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1,
    // Blade shaft
    1, 5, 2, 2, 5, 6,
    2, 6, 3, 3, 6, 7,
    3, 7, 4, 4, 7, 8,
    4, 8, 1, 1, 8, 5,
    // Crossguard ribbon
    9, 12, 10, 10, 12, 11,
    // Hilt
    5, 13, 6, 6, 13, 7, 7, 13, 8, 8, 13, 5,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCrossedPuffGeometry(): THREE.BufferGeometry {
  const verts = new Float32Array([
    // Plane XY
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
    // Plane ZY
    0, -0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createGroundDecalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xfacc15) },
      uAge: { value: 0 },
      uKind: { value: 0 }, // 0=scorch/crack, 1=frost_crystal, 2=taiji_lotus, 3=poison_ring
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAge;
      uniform float uKind;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);

        float fadeIn = smoothstep(0.0, 0.12, uAge);
        float fadeOut = 1.0 - smoothstep(0.55, 1.0, uAge);
        float envelope = fadeIn * fadeOut;

        float pattern = 0.0;
        float inkHalo = smoothstep(0.92, 0.22, r) * 0.62;
        vec3 colGold = mix(uColor, vec3(1.0, 0.85, 0.36), 0.35) * 1.95;

        if (uKind < 0.5) {
          // Scorch sumi-ink crater + golden shock cracks
          float rays = pow(abs(sin(ang * 7.0 + sin(r * 10.0) * 0.45)), 8.0);
          float crack = rays * smoothstep(0.95, 0.12, r);
          float ring = exp(-pow((r - (0.32 + uAge * 0.52)) / 0.08, 2.0));
          float core = smoothstep(0.55, 0.0, r) * 0.52;
          pattern = crack * 0.95 + ring * 0.92 + core;
        } else if (uKind < 1.5) {
          // 6-fold Arcane Frost crystal mandala
          float rot = ang + uAge * 1.2;
          float hex = pow(abs(cos(rot * 3.0)), 6.0) * smoothstep(0.96, 0.18, r);
          float ring1 = exp(-pow((r - 0.72) / 0.045, 2.0));
          float ring2 = exp(-pow((r - 0.42) / 0.035, 2.0));
          pattern = hex * 0.88 + ring1 + ring2 * 0.85;
        } else if (uKind < 2.5) {
          // Rotating 8-petal Golden Taiji Lotus rune
          float rot = ang + uAge * 2.4;
          float petals = smoothstep(0.18, 0.55, cos(rot * 8.0)) * smoothstep(0.88, 0.3, r) * smoothstep(0.16, 0.45, r);
          float outerRing = exp(-pow((r - 0.82) / 0.04, 2.0));
          float innerRing = exp(-pow((r - 0.34) / 0.035, 2.0));
          pattern = petals * 0.9 + outerRing + innerRing;
        } else {
          // Spiraling Toxic Miasma ring
          float swirl = sin(ang * 4.0 + r * 9.0 - uAge * 6.0) * 0.5 + 0.5;
          float ring = smoothstep(0.98, 0.45, r) * smoothstep(0.1, 0.55, r);
          pattern = swirl * ring * 0.95;
        }

        float hotMask = smoothstep(0.28, 0.92, pattern);
        vec3 col = mix(vec3(0.03, 0.035, 0.06), colGold * (0.85 + pattern * 0.75), hotMask);
        float a = clamp(max(pattern, inkHalo * (1.0 - smoothstep(0.8, 1.0, uAge))) * envelope, 0.0, 1.0);
        if (a < 0.015) discard;
        gl_FragColor = vec4(col, a * 0.94);
      }
    `,
  });
}

/**
 * Zero-GC pre-allocated GPU Instanced VFX Pool for Wuxia battle skills:
 * - HDR diamond spark / ember / shard burst pool
 * - Volumetric crossed-quad puff pool (poison, dust, frost mist)
 * - Bespoke 3D instanced flying spirit sword pool (sword_rain)
 * - Procedural GLSL ground rune / scorch / lotus decal ring buffer
 * - Single pooled dynamic impact PointLight
 */
export class GpuVfxPool {
  private readonly hostGroup: THREE.Group;

  private readonly sparkCap: number;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sPos: Float32Array;
  private readonly sVel: Float32Array;
  private readonly sAge: Float32Array;
  private readonly sLife: Float32Array;
  private readonly sScale: Float32Array;
  private readonly sGrav: Float32Array;
  private readonly sDrag: Float32Array;
  private readonly sCol: Float32Array;
  private sparkCursor = 0;

  private readonly puffCap: number;
  private readonly puffMesh: THREE.InstancedMesh;
  private readonly pPos: Float32Array;
  private readonly pVel: Float32Array;
  private readonly pAge: Float32Array;
  private readonly pLife: Float32Array;
  private readonly pScale: Float32Array;
  private readonly pCol: Float32Array;
  private puffCursor = 0;

  private readonly swordCap = 48;
  private readonly swordMesh: THREE.InstancedMesh;
  private readonly wStart: Float32Array;
  private readonly wEnd: Float32Array;
  private readonly wAge: Float32Array;
  private readonly wDelay: Float32Array;
  private readonly wDur: Float32Array;
  private readonly wScale: Float32Array;
  private readonly wCol: Float32Array;
  private swordCursor = 0;

  private readonly decalCap = 12;
  private readonly decals: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; age: number; duration: number }> = [];
  private decalCursor = 0;

  private readonly impactLight: THREE.PointLight;
  private lightBaseIntensity = 0;
  private lightAge = 0;
  private lightDur = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpCol = new THREE.Color();

  constructor(hostGroup: THREE.Group, isMobile = false) {
    this.hostGroup = hostGroup;
    this.sparkCap = isMobile ? 224 : 384;
    this.puffCap = isMobile ? 80 : 128;

    // 1. Spark shards
    const sparkGeo = createSparkShardGeometry();
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.sparkCap);
    this.sparkMesh.name = 'GpuVfxSparks';
    this.sparkMesh.frustumCulled = false;
    this.sPos = new Float32Array(this.sparkCap * 3);
    this.sVel = new Float32Array(this.sparkCap * 3);
    this.sAge = new Float32Array(this.sparkCap);
    this.sLife = new Float32Array(this.sparkCap);
    this.sScale = new Float32Array(this.sparkCap);
    this.sGrav = new Float32Array(this.sparkCap);
    this.sDrag = new Float32Array(this.sparkCap);
    this.sCol = new Float32Array(this.sparkCap * 3);

    // 2. Volumetric puffs
    const puffGeo = createCrossedPuffGeometry();
    const puffMat = new THREE.MeshBasicMaterial({
      map: getSoftPuffTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, this.puffCap);
    this.puffMesh.name = 'GpuVfxPuffs';
    this.puffMesh.frustumCulled = false;
    this.pPos = new Float32Array(this.puffCap * 3);
    this.pVel = new Float32Array(this.puffCap * 3);
    this.pAge = new Float32Array(this.puffCap);
    this.pLife = new Float32Array(this.puffCap);
    this.pScale = new Float32Array(this.puffCap);
    this.pCol = new Float32Array(this.puffCap * 3);

    // 3. Flying spirit swords
    const swordGeo = createSpiritSwordGeometry();
    const swordMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.swordMesh = new THREE.InstancedMesh(swordGeo, swordMat, this.swordCap);
    this.swordMesh.name = 'GpuVfxSpiritSwords';
    this.swordMesh.frustumCulled = false;
    this.wStart = new Float32Array(this.swordCap * 3);
    this.wEnd = new Float32Array(this.swordCap * 3);
    this.wAge = new Float32Array(this.swordCap);
    this.wDelay = new Float32Array(this.swordCap);
    this.wDur = new Float32Array(this.swordCap);
    this.wScale = new Float32Array(this.swordCap);
    this.wCol = new Float32Array(this.swordCap * 3);

    // Initialize zero-scale matrices & white instance colors up front
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    this.tmpCol.setRGB(1, 1, 1);
    for (let i = 0; i < this.sparkCap; i++) {
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
      this.sparkMesh.setColorAt(i, this.tmpCol);
    }
    for (let i = 0; i < this.puffCap; i++) {
      this.puffMesh.setMatrixAt(i, this.dummy.matrix);
      this.puffMesh.setColorAt(i, this.tmpCol);
    }
    for (let i = 0; i < this.swordCap; i++) {
      this.swordMesh.setMatrixAt(i, this.dummy.matrix);
      this.swordMesh.setColorAt(i, this.tmpCol);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    this.swordMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
    if (this.swordMesh.instanceColor) this.swordMesh.instanceColor.needsUpdate = true;

    this.hostGroup.add(this.sparkMesh, this.puffMesh, this.swordMesh);

    // 4. Pre-allocated procedural ground decals
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < this.decalCap; i++) {
      const mat = createGroundDecalMaterial();
      const mesh = new THREE.Mesh(decalGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 6;
      mesh.name = `GpuVfxDecal_${i}`;
      this.hostGroup.add(mesh);
      this.decals.push({ mesh, mat, age: 0, duration: 0 });
    }

    // 5. Single pooled dynamic impact light
    this.impactLight = new THREE.PointLight(0xffffff, 0, 8, 1.5);
    this.impactLight.name = 'GpuVfxImpactLight';
    this.hostGroup.add(this.impactLight);
  }

  public spawnBurst(opts: {
    pos: THREE.Vector3;
    color: number;
    count: number;
    speed?: number;
    spread?: number;
    upward?: number;
    gravity?: number;
    drag?: number;
    life?: number;
    scale?: number;
    hdrBoost?: number;
    kind?: 'spark' | 'puff';
  }): void {
    const kind = opts.kind ?? 'spark';
    const speed = opts.speed ?? 3.6;
    const spread = opts.spread ?? 0.35;
    const upward = opts.upward ?? 1.8;
    const gravity = opts.gravity ?? 5.5;
    const drag = opts.drag ?? 1.4;
    const baseLife = opts.life ?? 0.52;
    const baseScale = opts.scale ?? 1.0;
    const hdrBoost = opts.hdrBoost ?? (kind === 'spark' ? 1.85 : 1.15);

    this.tmpCol.setHex(opts.color).multiplyScalar(hdrBoost);

    if (kind === 'puff') {
      for (let k = 0; k < opts.count; k++) {
        const i = this.puffCursor;
        this.puffCursor = (this.puffCursor + 1) % this.puffCap;
        const ix = i * 3;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * spread;
        this.pPos[ix] = opts.pos.x + Math.cos(a) * r;
        this.pPos[ix + 1] = opts.pos.y + 0.45 + Math.random() * 0.45;
        this.pPos[ix + 2] = opts.pos.z + Math.sin(a) * r;
        this.pVel[ix] = Math.cos(a) * speed * (0.4 + Math.random() * 0.6);
        this.pVel[ix + 1] = upward * (0.7 + Math.random() * 0.6);
        this.pVel[ix + 2] = Math.sin(a) * speed * (0.4 + Math.random() * 0.6);
        this.pAge[i] = 0;
        this.pLife[i] = baseLife * (0.8 + Math.random() * 0.4);
        this.pScale[i] = baseScale * (0.75 + Math.random() * 0.5);
        this.pCol[ix] = this.tmpCol.r;
        this.pCol[ix + 1] = this.tmpCol.g;
        this.pCol[ix + 2] = this.tmpCol.b;
        this.puffMesh.setColorAt(i, this.tmpCol);
      }
      if (this.puffMesh.instanceColor) this.puffMesh.instanceColor.needsUpdate = true;
      return;
    }

    for (let k = 0; k < opts.count; k++) {
      const i = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % this.sparkCap;
      const ix = i * 3;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      const v = speed * (0.55 + Math.random() * 0.75);
      this.sPos[ix] = opts.pos.x + Math.cos(a) * r;
      this.sPos[ix + 1] = opts.pos.y + 0.85 + (Math.random() - 0.5) * 0.35;
      this.sPos[ix + 2] = opts.pos.z + Math.sin(a) * r;
      this.sVel[ix] = Math.cos(a) * v;
      this.sVel[ix + 1] = upward * (0.5 + Math.random() * 0.9);
      this.sVel[ix + 2] = Math.sin(a) * v;
      this.sAge[i] = 0;
      this.sLife[i] = baseLife * (0.72 + Math.random() * 0.55);
      this.sScale[i] = baseScale * (0.7 + Math.random() * 0.65);
      this.sGrav[i] = gravity;
      this.sDrag[i] = drag;
      this.sCol[ix] = this.tmpCol.r;
      this.sCol[ix + 1] = this.tmpCol.g;
      this.sCol[ix + 2] = this.tmpCol.b;
      this.sparkMesh.setColorAt(i, this.tmpCol);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  public spawnSpiritSword(opts: {
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    color: number;
    delay?: number;
    duration?: number;
    scale?: number;
  }): void {
    const i = this.swordCursor;
    this.swordCursor = (this.swordCursor + 1) % this.swordCap;
    const ix = i * 3;
    this.wStart[ix] = opts.startPos.x;
    this.wStart[ix + 1] = opts.startPos.y;
    this.wStart[ix + 2] = opts.startPos.z;
    this.wEnd[ix] = opts.endPos.x;
    this.wEnd[ix + 1] = opts.endPos.y;
    this.wEnd[ix + 2] = opts.endPos.z;
    this.wAge[i] = 0;
    this.wDelay[i] = opts.delay ?? 0;
    this.wDur[i] = Math.max(0.18, opts.duration ?? 0.42);
    this.wScale[i] = opts.scale ?? 1.0;

    this.tmpCol.setHex(opts.color).multiplyScalar(1.9);
    this.wCol[ix] = this.tmpCol.r;
    this.wCol[ix + 1] = this.tmpCol.g;
    this.wCol[ix + 2] = this.tmpCol.b;
    this.swordMesh.setColorAt(i, this.tmpCol);
    if (this.swordMesh.instanceColor) this.swordMesh.instanceColor.needsUpdate = true;
  }

  public spawnGroundDecal(opts: {
    pos: THREE.Vector3;
    color: number;
    kind: GroundDecalKind;
    radius?: number;
    duration?: number;
  }): void {
    const d = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decalCap;
    const rad = opts.radius ?? 2.2;
    d.mesh.position.set(opts.pos.x, opts.pos.y + 0.08, opts.pos.z);
    d.mesh.scale.set(rad, rad, 1);
    d.mesh.rotation.z = Math.random() * Math.PI * 2;
    d.mat.uniforms.uColor.value.setHex(opts.color);
    d.mat.uniforms.uAge.value = 0;
    d.mat.uniforms.uKind.value =
      opts.kind === 'scorch' ? 0 : opts.kind === 'frost' ? 1 : opts.kind === 'lotus' ? 2 : 3;
    d.age = 0;
    d.duration = Math.max(0.4, opts.duration ?? 1.65);
    d.mesh.visible = true;
  }

  public flashImpactLight(
    pos: THREE.Vector3,
    colorHex: number,
    intensity = 4.5,
    range = 7.5,
    duration = 0.28
  ): void {
    this.impactLight.position.set(pos.x, pos.y + 1.25, pos.z);
    this.impactLight.color.setHex(colorHex);
    this.impactLight.distance = range;
    this.lightBaseIntensity = intensity;
    this.lightAge = 0;
    this.lightDur = Math.max(0.08, duration);
    this.impactLight.intensity = intensity;
  }

  public update(dt: number, elapsed = 0): void {
    // 1. Update sparks
    let sparkDirty = false;
    for (let i = 0; i < this.sparkCap; i++) {
      const life = this.sLife[i];
      if (life <= 0) continue;
      sparkDirty = true;
      this.sAge[i] += dt;
      const t = this.sAge[i] / life;
      if (t >= 1) {
        this.sLife[i] = 0;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const ix = i * 3;
      const dragFactor = Math.exp(-this.sDrag[i] * dt);
      this.sVel[ix] *= dragFactor;
      this.sVel[ix + 1] = this.sVel[ix + 1] * dragFactor - this.sGrav[i] * dt;
      this.sVel[ix + 2] *= dragFactor;
      this.sPos[ix] += this.sVel[ix] * dt;
      this.sPos[ix + 1] += this.sVel[ix + 1] * dt;
      this.sPos[ix + 2] += this.sVel[ix + 2] * dt;

      this.tmpDir.set(this.sVel[ix], this.sVel[ix + 1], this.sVel[ix + 2]);
      const spd = this.tmpDir.length();
      if (spd > 0.01) {
        this.tmpDir.divideScalar(spd);
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpDir);
      } else {
        this.tmpQuat.identity();
      }
      const fade = 1 - t * t;
      const s = this.sScale[i] * fade;
      this.dummy.position.set(this.sPos[ix], this.sPos[ix + 1], this.sPos[ix + 2]);
      this.dummy.quaternion.copy(this.tmpQuat);
      this.dummy.scale.set(s, s * (1 + Math.min(2.2, spd * 0.25)), s);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (sparkDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;

    // 2. Update puffs
    let puffDirty = false;
    for (let i = 0; i < this.puffCap; i++) {
      const life = this.pLife[i];
      if (life <= 0) continue;
      puffDirty = true;
      this.pAge[i] += dt;
      const t = this.pAge[i] / life;
      if (t >= 1) {
        this.pLife[i] = 0;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.puffMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const ix = i * 3;
      this.pPos[ix] += this.pVel[ix] * dt + Math.sin(elapsed * 3.0 + i) * 0.25 * dt;
      this.pPos[ix + 1] += this.pVel[ix + 1] * dt;
      this.pPos[ix + 2] += this.pVel[ix + 2] * dt + Math.cos(elapsed * 2.6 + i) * 0.25 * dt;
      const env = Math.sin(t * Math.PI);
      const s = this.pScale[i] * (0.65 + t * 0.9) * Math.max(0.02, env);
      this.dummy.position.set(this.pPos[ix], this.pPos[ix + 1], this.pPos[ix + 2]);
      this.dummy.rotation.set(0, elapsed * 0.8 + i, 0);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.puffMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (puffDirty) this.puffMesh.instanceMatrix.needsUpdate = true;

    // 3. Update flying spirit swords
    let swordDirty = false;
    for (let i = 0; i < this.swordCap; i++) {
      const dur = this.wDur[i];
      if (dur <= 0) continue;
      swordDirty = true;
      this.wAge[i] += dt;
      const activeAge = this.wAge[i] - this.wDelay[i];
      if (activeAge < 0) {
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.swordMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const linger = 0.26;
      const total = dur + linger;
      if (activeAge >= total) {
        this.wDur[i] = 0;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.swordMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const ix = i * 3;
      const flightT = Math.min(1, activeAge / dur);
      const easeT = flightT * flightT * (2 - flightT);
      const px = THREE.MathUtils.lerp(this.wStart[ix], this.wEnd[ix], easeT);
      const py = THREE.MathUtils.lerp(this.wStart[ix + 1], this.wEnd[ix + 1], easeT);
      const pz = THREE.MathUtils.lerp(this.wStart[ix + 2], this.wEnd[ix + 2], easeT);

      this.tmpDir.set(
        this.wEnd[ix] - this.wStart[ix],
        this.wEnd[ix + 1] - this.wStart[ix + 1],
        this.wEnd[ix + 2] - this.wStart[ix + 2]
      );
      if (this.tmpDir.lengthSq() > 1e-4) {
        this.tmpDir.normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpDir);
      } else {
        this.tmpQuat.set(1, 0, 0, 0);
      }

      const fade = activeAge <= dur ? Math.min(1, flightT * 5) : 1 - (activeAge - dur) / linger;
      const s = this.wScale[i] * Math.max(0.001, fade);
      this.dummy.position.set(px, py, pz);
      this.dummy.quaternion.copy(this.tmpQuat);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.swordMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (swordDirty) this.swordMesh.instanceMatrix.needsUpdate = true;

    // 4. Update procedural ground decals
    for (const d of this.decals) {
      if (!d.mesh.visible) continue;
      d.age += dt;
      const t = d.age / d.duration;
      if (t >= 1) {
        d.mesh.visible = false;
      } else {
        d.mat.uniforms.uAge.value = t;
      }
    }

    // 5. Update pooled impact PointLight
    if (this.lightDur > 0) {
      this.lightAge += dt;
      const t = this.lightAge / this.lightDur;
      if (t >= 1) {
        this.lightDur = 0;
        this.impactLight.intensity = 0;
      } else {
        this.impactLight.intensity = this.lightBaseIntensity * (1 - t) * (1 - t);
      }
    }
  }

  public getActiveCounts(): { sparks: number; puffs: number; swords: number; decals: number } {
    let sparks = 0;
    let puffs = 0;
    let swords = 0;
    let decals = 0;
    for (let i = 0; i < this.sparkCap; i++) if (this.sLife[i] > 0) sparks++;
    for (let i = 0; i < this.puffCap; i++) if (this.pLife[i] > 0) puffs++;
    for (let i = 0; i < this.swordCap; i++) if (this.wDur[i] > 0) swords++;
    for (const d of this.decals) if (d.mesh.visible) decals++;
    return { sparks, puffs, swords, decals };
  }

  public clear(): void {
    this.sLife.fill(0);
    this.pLife.fill(0);
    this.wDur.fill(0);
    this.lightDur = 0;
    this.impactLight.intensity = 0;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.sparkCap; i++) this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
    for (let i = 0; i < this.puffCap; i++) this.puffMesh.setMatrixAt(i, this.dummy.matrix);
    for (let i = 0; i < this.swordCap; i++) this.swordMesh.setMatrixAt(i, this.dummy.matrix);
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    this.swordMesh.instanceMatrix.needsUpdate = true;
    for (const d of this.decals) d.mesh.visible = false;
  }

  public dispose(): void {
    this.clear();
    this.hostGroup.remove(this.sparkMesh, this.puffMesh, this.swordMesh, this.impactLight);
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.puffMesh.geometry.dispose();
    (this.puffMesh.material as THREE.Material).dispose();
    this.swordMesh.geometry.dispose();
    (this.swordMesh.material as THREE.Material).dispose();
    const sharedDecalGeo = this.decals[0]?.mesh.geometry;
    for (const d of this.decals) {
      this.hostGroup.remove(d.mesh);
      d.mat.dispose();
    }
    sharedDecalGeo?.dispose();
  }
}
