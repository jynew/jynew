import * as THREE from 'three';

export interface HumanoidBones {
  hips?: THREE.Object3D;
  spine?: THREE.Object3D;
  spine1?: THREE.Object3D;
  spine2?: THREE.Object3D;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  leftHand?: THREE.Object3D;
  rightHand?: THREE.Object3D;
  leftFoot?: THREE.Object3D;
  rightFoot?: THREE.Object3D;
}

function normalizeBoneName(name: string): string {
  return name
    .toLowerCase()
    .replace(/mixamorig\d*[:_.-]?/g, '')
    .replace(/quickrigcharacter[:_.-]?/g, '')
    .replace(/bip01[:_.\s-]*/g, '')
    .replace(/[:_.\-\s]+/g, '');
}

/**
 * Resolves standard humanoid skeleton bones across mixamorig:* (51-joint) and QuickRigCharacter_* (22-joint) rigs.
 */
export function findHumanoidBones(root: THREE.Object3D): HumanoidBones {
  const bones: HumanoidBones = {};

  root.traverse((obj) => {
    if (!obj.name) return;
    const isBone = Boolean((obj as THREE.Bone).isBone);
    if (!isBone && !/mixamorig|quickrig|hips|spine|neck|head|hand|foot/i.test(obj.name)) {
      return;
    }
    const n = normalizeBoneName(obj.name);
    if (n === 'hips' || n === 'pelvis' || n === 'rootjoint') {
      if (!bones.hips || isBone) bones.hips = obj;
    } else if (n === 'spine') {
      if (!bones.spine || isBone) bones.spine = obj;
    } else if (n === 'spine1' || n === 'chest') {
      if (!bones.spine1 || isBone) bones.spine1 = obj;
    } else if (n === 'spine2' || n === 'upperchest') {
      if (!bones.spine2 || isBone) bones.spine2 = obj;
    } else if (n === 'neck') {
      if (!bones.neck || isBone) bones.neck = obj;
    } else if (n === 'head') {
      if (!bones.head || isBone) bones.head = obj;
    } else if (n === 'lefthand' || n === 'lhand' || n === 'handl') {
      if (!bones.leftHand || isBone) bones.leftHand = obj;
    } else if (n === 'righthand' || n === 'rhand' || n === 'handr') {
      if (!bones.rightHand || isBone) bones.rightHand = obj;
    } else if (n === 'leftfoot' || n === 'lfoot' || n === 'footl') {
      if (!bones.leftFoot || isBone) bones.leftFoot = obj;
    } else if (n === 'rightfoot' || n === 'rfoot' || n === 'footr') {
      if (!bones.rightFoot || isBone) bones.rightFoot = obj;
    }
  });

  return bones;
}

interface SharedSwordAssets {
  bladeGeo: THREE.BufferGeometry;
  ridgeGeo: THREE.BufferGeometry;
  guardGeo: THREE.BufferGeometry;
  gripGeo: THREE.BufferGeometry;
  pommelGeo: THREE.BufferGeometry;
  scabbardGeo: THREE.BufferGeometry;
  steelMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
  gripMat: THREE.MeshStandardMaterial;
  jadeMat: THREE.MeshStandardMaterial;
  scabbardMat: THREE.MeshStandardMaterial;
}

let sharedSwordAssets: SharedSwordAssets | null = null;

function createTaperedBladeGeometry(): THREE.BufferGeometry {
  // Double-edged diamond cross-section Jian blade from y=0.06 to y=0.96
  const w0 = 0.032;
  const w1 = 0.022;
  const t0 = 0.0085;
  const t1 = 0.0045;
  const yBase = 0.05;
  const yMid = 0.72;
  const yTip = 0.96;

  const verts = new Float32Array([
    // Ring 0 (base)
    -w0, yBase, 0,
    0, yBase, t0,
    w0, yBase, 0,
    0, yBase, -t0,
    // Ring 1 (upper)
    -w1, yMid, 0,
    0, yMid, t1,
    w1, yMid, 0,
    0, yMid, -t1,
    // Apex tip (index 8)
    0, yTip, 0,
  ]);
  const indices = [
    // Lower shaft faces
    0, 4, 1, 1, 4, 5,
    1, 5, 2, 2, 5, 6,
    2, 6, 3, 3, 6, 7,
    3, 7, 0, 0, 7, 4,
    // Tip pyramid
    4, 8, 5,
    5, 8, 6,
    6, 8, 7,
    7, 8, 4,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function getSharedSwordAssets(): SharedSwordAssets {
  if (sharedSwordAssets) return sharedSwordAssets;
  sharedSwordAssets = {
    bladeGeo: createTaperedBladeGeometry(),
    ridgeGeo: new THREE.BoxGeometry(0.012, 0.72, 0.011),
    guardGeo: new THREE.BoxGeometry(0.14, 0.028, 0.036),
    gripGeo: new THREE.CylinderGeometry(0.014, 0.016, 0.19, 8),
    pommelGeo: new THREE.OctahedronGeometry(0.022, 0),
    scabbardGeo: new THREE.BoxGeometry(0.044, 0.88, 0.024),
    steelMat: new THREE.MeshStandardMaterial({
      color: '#e2ecf7',
      metalness: 0.9,
      roughness: 0.18,
      emissive: '#1e4068',
      emissiveIntensity: 0.18,
    }),
    goldMat: new THREE.MeshStandardMaterial({
      color: '#dfad4e',
      metalness: 0.86,
      roughness: 0.26,
    }),
    gripMat: new THREE.MeshStandardMaterial({
      color: '#2c1e17',
      metalness: 0.08,
      roughness: 0.84,
    }),
    jadeMat: new THREE.MeshStandardMaterial({
      color: '#34d399',
      metalness: 0.2,
      roughness: 0.22,
      emissive: '#10b981',
      emissiveIntensity: 0.4,
    }),
    scabbardMat: new THREE.MeshStandardMaterial({
      color: '#1e1b24',
      metalness: 0.32,
      roughness: 0.42,
    }),
  };
  return sharedSwordAssets;
}

export interface WuxiaHeroSwordHandle {
  swordGroup: THREE.Group;
  scabbardMesh: THREE.Mesh;
  baseAnchor: THREE.Object3D;
  tipAnchor: THREE.Object3D;
  attachToSkeleton: (bones: HumanoidBones, fallbackRoot: THREE.Object3D) => void;
  setDrawn: (drawn: boolean) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

/**
 * Creates a crafted 3D Wuxia Jian sword with hand-drawn and back-sheathed sockets,
 * plus exact blade base/tip Object3D anchors for weapon trail ribbons.
 */
export function createWuxiaHeroSword(): WuxiaHeroSwordHandle {
  const assets = getSharedSwordAssets();
  const swordGroup = new THREE.Group();
  swordGroup.name = 'WuxiaHeroSword';

  const blade = new THREE.Mesh(assets.bladeGeo, assets.steelMat);
  blade.castShadow = true;
  swordGroup.add(blade);

  const ridge = new THREE.Mesh(assets.ridgeGeo, assets.goldMat);
  ridge.position.y = 0.41;
  swordGroup.add(ridge);

  const guard = new THREE.Mesh(assets.guardGeo, assets.goldMat);
  guard.position.y = 0.04;
  swordGroup.add(guard);

  const grip = new THREE.Mesh(assets.gripGeo, assets.gripMat);
  grip.position.y = -0.07;
  swordGroup.add(grip);

  const pommel = new THREE.Mesh(assets.pommelGeo, assets.jadeMat);
  pommel.position.y = -0.175;
  swordGroup.add(pommel);

  const scabbardMesh = new THREE.Mesh(assets.scabbardGeo, assets.scabbardMat);
  scabbardMesh.position.y = 0.49;
  scabbardMesh.castShadow = true;
  swordGroup.add(scabbardMesh);

  const baseAnchor = new THREE.Object3D();
  baseAnchor.name = 'SwordBaseAnchor';
  baseAnchor.position.set(0, 0.08, 0);
  swordGroup.add(baseAnchor);

  const tipAnchor = new THREE.Object3D();
  tipAnchor.name = 'SwordTipAnchor';
  tipAnchor.position.set(0, 0.96, 0);
  swordGroup.add(tipAnchor);

  const handSocket = new THREE.Group();
  handSocket.name = 'SwordHandSocket';
  const backSocket = new THREE.Group();
  backSocket.name = 'SwordBackSocket';

  let isDrawn = false;
  let attached = false;

  const setDrawn = (drawn: boolean) => {
    isDrawn = drawn;
    scabbardMesh.visible = !drawn;
    if (!attached) return;
    if (drawn) {
      handSocket.add(swordGroup);
      swordGroup.position.set(0, 0.02, 0.02);
      swordGroup.rotation.set(Math.PI * 0.48, 0, 0.06);
    } else {
      backSocket.add(swordGroup);
      swordGroup.position.set(0.08, 0.06, -0.16);
      swordGroup.rotation.set(0.08, 0.08, -2.52);
    }
  };

  const computeInvBoneScale = (bone: THREE.Object3D): number => {
    bone.updateWorldMatrix(true, false);
    const ws = new THREE.Vector3();
    bone.getWorldScale(ws);
    const avg = (Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3;
    return avg > 0.002 ? 1.0 / avg : 1.0;
  };

  return {
    swordGroup,
    scabbardMesh,
    baseAnchor,
    tipAnchor,
    attachToSkeleton(bones: HumanoidBones, fallbackRoot: THREE.Object3D) {
      fallbackRoot.updateWorldMatrix(true, true);
      const handParent = bones.rightHand ?? fallbackRoot;
      const backParent = bones.spine2 ?? bones.spine1 ?? bones.spine ?? fallbackRoot;

      handSocket.scale.setScalar(computeInvBoneScale(handParent));
      handParent.add(handSocket);

      backSocket.scale.setScalar(computeInvBoneScale(backParent));
      backParent.add(backSocket);

      attached = true;
      setDrawn(isDrawn);
    },
    setDrawn,
    setVisible(visible: boolean) {
      swordGroup.visible = visible;
    },
    dispose() {
      swordGroup.removeFromParent();
      handSocket.removeFromParent();
      backSocket.removeFromParent();
    },
  };
}

let sharedSilkMat: THREE.MeshStandardMaterial | null = null;
function getSilkRibbonMaterial(): THREE.MeshStandardMaterial {
  if (sharedSilkMat) return sharedSilkMat;
  sharedSilkMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.14,
    side: THREE.DoubleSide,
  });
  return sharedSilkMat;
}

/**
 * Lightweight 6-node Verlet physics chain driving a flowing crimson-gold silk waist sash.
 * Integrates in character-local space for zero world-precision drift and zero GC allocations.
 */
export class VerletSilkRibbon {
  public readonly mesh: THREE.Mesh;
  private readonly nodeCount = 6;
  private readonly segLen = 0.115;
  private readonly pos: Float32Array;
  private readonly prev: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly vertPositions: Float32Array;

  constructor() {
    this.pos = new Float32Array(this.nodeCount * 3);
    this.prev = new Float32Array(this.nodeCount * 3);

    for (let i = 0; i < this.nodeCount; i++) {
      const ix = i * 3;
      this.pos[ix] = 0;
      this.pos[ix + 1] = 0.94 - i * this.segLen;
      this.pos[ix + 2] = -0.14 - i * 0.025;
      this.prev[ix] = this.pos[ix];
      this.prev[ix + 1] = this.pos[ix + 1];
      this.prev[ix + 2] = this.pos[ix + 2];
    }

    // 2 vertices per node (left/right ribbon width tapering toward tip)
    this.vertPositions = new Float32Array(this.nodeCount * 2 * 3);
    const colors = new Float32Array(this.nodeCount * 2 * 3);
    const indices: number[] = [];

    const cRoot = new THREE.Color('#991b1b');
    const cTip = new THREE.Color('#e08e24');
    const cMix = new THREE.Color();

    for (let i = 0; i < this.nodeCount; i++) {
      const t = i / (this.nodeCount - 1);
      cMix.copy(cRoot).lerp(cTip, t * t);
      for (let side = 0; side < 2; side++) {
        const vi = (i * 2 + side) * 3;
        colors[vi] = cMix.r;
        colors[vi + 1] = cMix.g;
        colors[vi + 2] = cMix.b;
      }
      if (i < this.nodeCount - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.vertPositions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geo.setIndex(indices);

    this.mesh = new THREE.Mesh(this.geo, getSilkRibbonMaterial());
    this.mesh.name = 'VerletSilkSash';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.rebuildRibbonVertices();
  }

  public update(
    dt: number,
    elapsed: number,
    localAnchor: THREE.Vector3,
    localVelocity: THREE.Vector3,
    turnRate: number,
    windStrength = 1.0
  ): void {
    const safeDt = Math.min(0.033, Math.max(0.001, dt));
    const dt2 = safeDt * safeDt;
    const damping = 0.91;

    // Anchor node 0 to waist socket
    this.pos[0] = localAnchor.x;
    this.pos[1] = localAnchor.y;
    this.pos[2] = localAnchor.z;
    this.prev[0] = localAnchor.x;
    this.prev[1] = localAnchor.y;
    this.prev[2] = localAnchor.z;

    const dragX = THREE.MathUtils.clamp(-localVelocity.x * 3.8 + turnRate * 0.45, -14, 14);
    const dragZ = THREE.MathUtils.clamp(-localVelocity.z * 4.2 - 1.1, -16, 12);
    const flutterX = Math.sin(elapsed * 4.8) * 1.6 * windStrength;
    const flutterZ = Math.cos(elapsed * 3.7) * 1.1 * windStrength;

    for (let i = 1; i < this.nodeCount; i++) {
      const ix = i * 3;
      const vx = THREE.MathUtils.clamp((this.pos[ix] - this.prev[ix]) * damping, -0.22, 0.22);
      const vy = THREE.MathUtils.clamp((this.pos[ix + 1] - this.prev[ix + 1]) * damping, -0.22, 0.22);
      const vz = THREE.MathUtils.clamp((this.pos[ix + 2] - this.prev[ix + 2]) * damping, -0.22, 0.22);

      this.prev[ix] = this.pos[ix];
      this.prev[ix + 1] = this.pos[ix + 1];
      this.prev[ix + 2] = this.pos[ix + 2];

      const waveScale = 0.4 + (i / this.nodeCount) * 0.9;
      const ax = (dragX + flutterX * waveScale) * dt2;
      const ay = -9.2 * dt2;
      const az = (dragZ + flutterZ * waveScale) * dt2;

      this.pos[ix] += vx + ax;
      this.pos[ix + 1] += vy + ay;
      this.pos[ix + 2] += vz + az;
    }

    // Distance constraints (3 Jacobi-style Gauss-Seidel passes keep chain taut)
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < this.nodeCount - 1; i++) {
        const a = i * 3;
        const b = (i + 1) * 3;
        const dx = this.pos[b] - this.pos[a];
        const dy = this.pos[b + 1] - this.pos[a + 1];
        const dz = this.pos[b + 2] - this.pos[a + 2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-5) continue;
        const diff = (dist - this.segLen) / dist;
        if (i === 0) {
          this.pos[b] -= dx * diff;
          this.pos[b + 1] -= dy * diff;
          this.pos[b + 2] -= dz * diff;
        } else {
          this.pos[a] += dx * diff * 0.45;
          this.pos[a + 1] += dy * diff * 0.45;
          this.pos[a + 2] += dz * diff * 0.45;
          this.pos[b] -= dx * diff * 0.55;
          this.pos[b + 1] -= dy * diff * 0.55;
          this.pos[b + 2] -= dz * diff * 0.55;
        }
        // Keep sash behind body core so it doesn't clip forward through torso
        if (this.pos[b + 2] > localAnchor.z - 0.04) {
          this.pos[b + 2] = localAnchor.z - 0.04;
        }
      }
    }

    this.rebuildRibbonVertices();
  }

  private rebuildRibbonVertices(): void {
    for (let i = 0; i < this.nodeCount; i++) {
      const ix = i * 3;
      const t = i / (this.nodeCount - 1);
      const halfW = 0.052 * (1 - t * 0.55);

      const x = this.pos[ix];
      const y = this.pos[ix + 1];
      const z = this.pos[ix + 2];

      const vL = i * 6;
      const vR = vL + 3;
      this.vertPositions[vL] = x - halfW;
      this.vertPositions[vL + 1] = y;
      this.vertPositions[vL + 2] = z;
      this.vertPositions[vR] = x + halfW;
      this.vertPositions[vR + 1] = y;
      this.vertPositions[vR + 2] = z;
    }
    this.posAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  public getNodePositions(): Float32Array {
    return this.pos;
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
  }
}

let sharedStepTex: THREE.Texture | null = null;
function getSoftFootstepTexture(): THREE.Texture {
  if (sharedStepTex) return sharedStepTex;
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 220]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    sharedStepTex = tex;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  sharedStepTex = new THREE.CanvasTexture(c);
  sharedStepTex.colorSpace = THREE.SRGBColorSpace;
  return sharedStepTex;
}

/**
 * Zero-GC pooled instanced footstep dust / snow / mist puffs for open-world exploration.
 */
export class ExploreFootstepPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly capacity = 48;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly baseScale: Float32Array;
  private readonly colR: Float32Array;
  private readonly colG: Float32Array;
  private readonly colB: Float32Array;
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpCol = new THREE.Color();

  constructor() {
    const geo = new THREE.PlaneGeometry(0.42, 0.42);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: getSoftFootstepTexture(),
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    this.mesh.name = 'ExploreFootstepPool';
    this.mesh.frustumCulled = false;

    this.pos = new Float32Array(this.capacity * 3);
    this.vel = new Float32Array(this.capacity * 3);
    this.age = new Float32Array(this.capacity);
    this.life = new Float32Array(this.capacity);
    this.baseScale = new Float32Array(this.capacity);
    this.colR = new Float32Array(this.capacity);
    this.colG = new Float32Array(this.capacity);
    this.colB = new Float32Array(this.capacity);
    this.life.fill(0);

    for (let i = 0; i < this.capacity; i++) {
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.tmpCol.setRGB(1, 1, 1));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public spawn(worldPos: THREE.Vector3, colorHex: number): void {
    this.tmpCol.setHex(colorHex);
    for (let k = 0; k < 2; k++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const ix = idx * 3;
      this.pos[ix] = worldPos.x + (Math.random() - 0.5) * 0.14;
      this.pos[ix + 1] = worldPos.y + 0.04;
      this.pos[ix + 2] = worldPos.z + (Math.random() - 0.5) * 0.14;
      this.vel[ix] = (Math.random() - 0.5) * 0.35;
      this.vel[ix + 1] = 0.25 + Math.random() * 0.28;
      this.vel[ix + 2] = (Math.random() - 0.5) * 0.35;
      this.age[idx] = 0;
      this.life[idx] = 0.42 + Math.random() * 0.16;
      this.baseScale[idx] = 0.6 + Math.random() * 0.45;
      this.colR[idx] = this.tmpCol.r;
      this.colG[idx] = this.tmpCol.g;
      this.colB[idx] = this.tmpCol.b;
    }
  }

  public update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) continue;
      dirty = true;
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) {
        this.life[i] = 0;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const ix = i * 3;
      this.pos[ix] += this.vel[ix] * dt;
      this.pos[ix + 1] += this.vel[ix + 1] * dt;
      this.pos[ix + 2] += this.vel[ix + 2] * dt;
      const s = this.baseScale[i] * (0.45 + t * 0.95) * (1 - t * t);
      this.dummy.position.set(this.pos[ix], this.pos[ix + 1], this.pos[ix + 2]);
      this.dummy.rotation.y = i * 0.8 + t * 1.2;
      this.dummy.scale.setScalar(Math.max(0.001, s));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.tmpCol.setRGB(this.colR[i], this.colG[i], this.colB[i]);
      this.mesh.setColorAt(i, this.tmpCol);
    }
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
