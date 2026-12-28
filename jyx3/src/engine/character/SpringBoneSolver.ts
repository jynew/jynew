/**
 * Verlet Spring Bone physics solver for character hair, ribbons, sleeves, cloaks & skirts (#1547).
 *
 * Design notes:
 * - Zero per-frame heap allocations in the hot `update()` loop.
 * - Handles GLB sanitized bone names (`PropertyBinding.sanitizeNodeName`) and skips weapon mounts.
 * - Layers cleanly over BOTH animated and un-animated bones (detects whether AnimationMixer wrote
 *   a new pose quaternion this frame vs holding rest pose — zero rotational drift!).
 * - Supports sphere & capsule body colliders, max deflection cone clamping, wind gusts, and
 *   automatic teleport reset (> 2.5m jump in one frame).
 */

import * as THREE from 'three';
import type {
  SpringBoneConfig,
  SpringColliderConfig,
} from '../../core/schema/modSchema';

export interface SpringBoneCandidate {
  rootBone: string;
  chainLength: number;
  category: 'hair' | 'cloth' | 'tail';
  suggestedConfig: SpringBoneConfig;
}

export interface SpringBoneSolverHandle {
  /** Number of simulated spring joints across all resolved chains. */
  readonly jointCount: number;
  /** Number of resolved chains. */
  readonly chainCount: number;
  /** Step physics after AnimationMixer & character movement have updated. */
  update: (dt: number, windStrength?: number) => void;
  /** Snap all simulated tips back to their current rest pose (call on teleports). */
  reset: () => void;
  /** Release references. */
  dispose: () => void;
}

interface ResolvedCollider {
  bone: THREE.Object3D;
  shape: 'sphere' | 'capsule';
  offset: THREE.Vector3;
  tailOffset: THREE.Vector3;
  radius: number;
  worldHead: THREE.Vector3;
  worldTail: THREE.Vector3;
  worldRadius: number;
}

interface SpringJoint {
  bone: THREE.Object3D;
  parent: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  poseLocalQuat: THREE.Quaternion;
  lastAppliedQuat: THREE.Quaternion;
  boneAxisLocal: THREE.Vector3;
  boneLengthLocal: number;
  chainDepth: number;
  currentTip: THREE.Vector3;
  velocity: THREE.Vector3;
  stiffness: number;
  drag: number;
  gravity: number;
  gravityDir: THREE.Vector3;
  hitRadius: number;
  maxAngleRad: number;
  windFactor: number;
  inertia: number;
  windPhase: number;
  initialized: boolean;
}

// Reusable scratch math objects (zero GC pressure per frame)
const _headPos = new THREE.Vector3();
const _restWorldQuat = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _parentWorldQuatInv = new THREE.Quaternion();
const _worldScale = new THREE.Vector3();
const _restDir = new THREE.Vector3();
const _restTip = new THREE.Vector3();
const _nextTip = new THREE.Vector3();
const _extAccel = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _targetWorldQuat = new THREE.Quaternion();
const _rotAxis = new THREE.Vector3();
const _clampQuat = new THREE.Quaternion();
const _windVec = new THREE.Vector3();
const _rootWorldPos = new THREE.Vector3();
const _rootDelta = new THREE.Vector3();
const _instRootVel = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _rawAccel = new THREE.Vector3();
const _segAB = new THREE.Vector3();
const _segAP = new THREE.Vector3();
const _closestPt = new THREE.Vector3();
const _pushDir = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();

const TELEPORT_THRESHOLD_SQ = 2.5 * 2.5;
const MAX_STEP_DT = 1 / 60;
const MAX_SUBSTEPS = 3;
const MAX_FRAME_DT = 0.05;
const MAX_ROOT_ACCEL = 16.0;

const SPRING_KEYWORD_RE =
  /hair|bang|pony|pigtail|braid|ribbon|tassel|cloak|cape|skirt|robe|sleeve|cloth|scarf|sash|belt|tail|ear|feather|plume|wing|pend|ponytail|mantle|fringe|发|辫|飘带|衣摆|衣服|下摆|长袍|裙|披风|袖|流苏|尾/i;

const HAIR_KEYWORD_RE = /hair|bang|pony|pigtail|braid|fringe|发|辫/i;
const TAIL_KEYWORD_RE = /tail|ear|feather|plume|wing|尾/i;

function isSkippedHelperNode(obj: THREE.Object3D): boolean {
  return Boolean(
    obj.userData?.jyx3WeaponMount ||
      obj.userData?.isJyx2Outline ||
      obj.userData?.isJyx2GhostDepth ||
      obj.userData?.isJyx2Lightbeam ||
      obj.userData?.isShadowsOnly
  );
}

function buildBoneLookup(root: THREE.Object3D): {
  exact: Map<string, THREE.Object3D>;
  sanitized: Map<string, THREE.Object3D>;
  lower: Map<string, THREE.Object3D>;
} {
  const exact = new Map<string, THREE.Object3D>();
  const sanitized = new Map<string, THREE.Object3D>();
  const lower = new Map<string, THREE.Object3D>();

  const walk = (node: THREE.Object3D) => {
    if (isSkippedHelperNode(node)) return;
    const rawNames = [node.name, typeof node.userData?.name === 'string' ? node.userData.name : ''];
    for (const nm of rawNames) {
      if (!nm) continue;
      if (!exact.has(nm) || (node as THREE.Bone).isBone) exact.set(nm, node);
      const san = THREE.PropertyBinding.sanitizeNodeName(nm);
      if (san && (!sanitized.has(san) || (node as THREE.Bone).isBone)) sanitized.set(san, node);
      const lo = nm.toLowerCase();
      if (!lower.has(lo) || (node as THREE.Bone).isBone) lower.set(lo, node);
    }
    for (let i = 0; i < node.children.length; i++) {
      walk(node.children[i]);
    }
  };
  walk(root);
  return { exact, sanitized, lower };
}

function resolveBoneByName(
  lookup: ReturnType<typeof buildBoneLookup>,
  name: string
): THREE.Object3D | undefined {
  if (!name) return undefined;
  return (
    lookup.exact.get(name) ??
    lookup.sanitized.get(THREE.PropertyBinding.sanitizeNodeName(name)) ??
    lookup.lower.get(name.toLowerCase())
  );
}

function getBoneChildren(node: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (let i = 0; i < node.children.length; i++) {
    const ch = node.children[i];
    if (isSkippedHelperNode(ch)) continue;
    if ((ch as THREE.Bone).isBone || ch.children.length > 0) {
      if ((ch as THREE.Mesh).isMesh) continue;
      out.push(ch);
    }
  }
  return out;
}

function quatAlmostEqual(a: THREE.Quaternion, b: THREE.Quaternion): boolean {
  const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  return dot > 0.999998;
}

/**
 * Collects all bone names inside a loaded character hierarchy (for Studio dropdowns).
 */
export function collectModelBoneNames(root: THREE.Object3D): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const walk = (node: THREE.Object3D) => {
    if (isSkippedHelperNode(node)) return;
    if ((node as THREE.Bone).isBone && node.name && !seen.has(node.name)) {
      seen.add(node.name);
      names.push(node.name);
    }
    for (let i = 0; i < node.children.length; i++) {
      walk(node.children[i]);
    }
  };
  walk(root);
  return names;
}

/**
 * Heuristically scans a rigged character model for candidate hair / cloth / tail spring chains.
 * Returns only the topmost root bone of each matching chain with sensible default parameters.
 */
export function detectCandidateSpringBoneRoots(root: THREE.Object3D): SpringBoneCandidate[] {
  const candidates: SpringBoneCandidate[] = [];
  const seenRoots = new Set<string>();

  const countMaxDepth = (node: THREE.Object3D, depth = 1): number => {
    const kids = getBoneChildren(node);
    if (kids.length === 0) return depth;
    let best = depth;
    for (const k of kids) {
      const d = countMaxDepth(k, depth + 1);
      if (d > best) best = d;
    }
    return best;
  };

  const walk = (node: THREE.Object3D, insideMatchedChain: boolean) => {
    if (isSkippedHelperNode(node)) return;
    const isBone = Boolean((node as THREE.Bone).isBone);
    const label = String(node.userData?.name || node.name || '');
    const matched = isBone && Boolean(label) && SPRING_KEYWORD_RE.test(label);

    if (matched && !insideMatchedChain && !seenRoots.has(node.name)) {
      const chainLength = countMaxDepth(node, 1);
      if (chainLength >= 1) {
        seenRoots.add(node.name);
        const category: SpringBoneCandidate['category'] = HAIR_KEYWORD_RE.test(label)
          ? 'hair'
          : TAIL_KEYWORD_RE.test(label)
            ? 'tail'
            : 'cloth';
        const suggestedConfig: SpringBoneConfig =
          category === 'hair'
            ? {
                rootBone: node.name,
                stiffness: 0.85,
                drag: 0.45,
                gravity: 0.35,
                hitRadius: 0.03,
                maxAngleDeg: 55,
                windFactor: 0.45,
              }
            : category === 'tail'
              ? {
                  rootBone: node.name,
                  stiffness: 0.9,
                  drag: 0.4,
                  gravity: 0.25,
                  hitRadius: 0.03,
                  maxAngleDeg: 65,
                  windFactor: 0.35,
                }
              : {
                  rootBone: node.name,
                  stiffness: 0.65,
                  drag: 0.5,
                  gravity: 0.55,
                  hitRadius: 0.04,
                  maxAngleDeg: 50,
                  windFactor: 0.55,
                };
        candidates.push({
          rootBone: node.name,
          chainLength,
          category,
          suggestedConfig,
        });
      }
      // Do not emit descendant bones of the same chain as separate roots
      return;
    }

    for (let i = 0; i < node.children.length; i++) {
      walk(node.children[i], insideMatchedChain || matched);
    }
  };

  walk(root, false);
  return candidates;
}

/**
 * Heuristically generates standard head & upper-torso sphere colliders for a rigged character
 * so hair and cloth chains do not clip through the head or chest.
 */
export function detectCandidateBodyColliders(root: THREE.Object3D): SpringColliderConfig[] {
  const bones = collectModelBoneNames(root);
  const out: SpringColliderConfig[] = [];
  const headBone = bones.find((n) => /(^|[^a-z])head($|[^a-z0-9])/i.test(n) && !/end|nub/i.test(n));
  if (headBone) {
    out.push({
      boneName: headBone,
      shape: 'sphere',
      offset: [0, 0.06, 0],
      radius: 0.12,
    });
  }
  const chestBone =
    bones.find((n) => /spine2|upperchest|chest/i.test(n)) ??
    bones.find((n) => /spine1|spine/i.test(n));
  if (chestBone) {
    out.push({
      boneName: chestBone,
      shape: 'capsule',
      offset: [0, -0.06, 0],
      tailOffset: [0, 0.14, 0],
      radius: 0.14,
    });
  }
  return out;
}

/**
 * Builds a live Verlet Spring Bone solver bound to a character's `modelRoot`.
 * Returns `null` if no valid chains resolve (zero runtime cost for non-spring characters).
 */
export function createSpringBoneSolver(
  modelRoot: THREE.Object3D,
  configs?: readonly SpringBoneConfig[] | null,
  colliderConfigs?: readonly SpringColliderConfig[] | null
): SpringBoneSolverHandle | null {
  if (!configs || configs.length === 0) return null;

  modelRoot.updateMatrixWorld(true);
  const lookup = buildBoneLookup(modelRoot);

  // Resolve body colliders
  const colliders: ResolvedCollider[] = [];
  if (colliderConfigs?.length) {
    for (const c of colliderConfigs) {
      const bone = resolveBoneByName(lookup, c.boneName);
      if (!bone) continue;
      colliders.push({
        bone,
        shape: c.shape ?? 'sphere',
        offset: new THREE.Vector3(c.offset?.[0] ?? 0, c.offset?.[1] ?? 0, c.offset?.[2] ?? 0),
        tailOffset: new THREE.Vector3(
          c.tailOffset?.[0] ?? c.offset?.[0] ?? 0,
          c.tailOffset?.[1] ?? (c.offset?.[1] ?? 0) + 0.16,
          c.tailOffset?.[2] ?? c.offset?.[2] ?? 0
        ),
        radius: Math.max(0.01, c.radius ?? 0.12),
        worldHead: new THREE.Vector3(),
        worldTail: new THREE.Vector3(),
        worldRadius: Math.max(0.01, c.radius ?? 0.12),
      });
    }
  }

  // Build joints in parent-before-child order so parent rotations propagate cleanly in 1 pass
  const joints: SpringJoint[] = [];
  const visitedBones = new Set<THREE.Object3D>();
  let resolvedChains = 0;

  const pushJoint = (
    bone: THREE.Object3D,
    axisLocal: THREE.Vector3,
    lenLocal: number,
    cfg: SpringBoneConfig,
    phaseSeed: number,
    depth: number
  ) => {
    if (!bone.parent || visitedBones.has(bone)) return;
    visitedBones.add(bone);
    const gDir = new THREE.Vector3(
      cfg.gravityDir?.[0] ?? 0,
      cfg.gravityDir?.[1] ?? -1,
      cfg.gravityDir?.[2] ?? 0
    );
    if (gDir.lengthSq() < 1e-6) gDir.set(0, -1, 0);
    else gDir.normalize();

    joints.push({
      bone,
      parent: bone.parent,
      restLocalQuat: bone.quaternion.clone(),
      poseLocalQuat: bone.quaternion.clone(),
      lastAppliedQuat: bone.quaternion.clone(),
      boneAxisLocal: axisLocal.clone().normalize(),
      boneLengthLocal: Math.max(0.03, lenLocal),
      chainDepth: depth,
      currentTip: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      stiffness: Math.max(0, Math.min(4, cfg.stiffness ?? 0.85)),
      drag: Math.max(0.01, Math.min(1, cfg.drag ?? 0.45)),
      gravity: Math.max(0, Math.min(4, cfg.gravity ?? 0.35)),
      gravityDir: gDir,
      hitRadius: Math.max(0, Math.min(0.5, cfg.hitRadius ?? 0.03)),
      maxAngleRad: THREE.MathUtils.degToRad(Math.max(5, Math.min(165, cfg.maxAngleDeg ?? 60))),
      windFactor: Math.max(0, Math.min(3, cfg.windFactor ?? 0.4)),
      inertia: Math.max(0, Math.min(1, cfg.inertia ?? 0.55)),
      windPhase: phaseSeed,
      initialized: false,
    });
  };

  for (let cIdx = 0; cIdx < configs.length; cIdx++) {
    const cfg = configs[cIdx];
    const rootBone = resolveBoneByName(lookup, cfg.rootBone);
    if (!rootBone || !rootBone.parent) continue;
    const beforeCount = joints.length;

    const traverseChain = (node: THREE.Object3D, prevLen: number, depth: number) => {
      const kids = getBoneChildren(node);
      if (kids.length === 0) {
        if (cfg.excludeEndBone) return;
        // Virtual leaf tip pointing along node's own offset from parent (or -Y fallback)
        const axis =
          node.position.lengthSq() > 1e-5
            ? node.position.clone().normalize()
            : new THREE.Vector3(0, -1, 0);
        const vLen = Math.max(0.06, prevLen * 0.7);
        pushJoint(node, axis, vLen, cfg, cIdx * 1.73 + depth * 0.91, depth);
        return;
      }

      // Compute primary axis toward first bone child with non-zero offset (or average children)
      const primaryChild = kids.find((k) => k.position.lengthSq() > 1e-6) ?? kids[0];
      const len =
        primaryChild.position.length() > 1e-4 ? primaryChild.position.length() : Math.max(0.08, prevLen);
      const axis =
        primaryChild.position.lengthSq() > 1e-6
          ? primaryChild.position.clone().normalize()
          : new THREE.Vector3(0, -1, 0);

      pushJoint(node, axis, len, cfg, cIdx * 1.73 + depth * 0.91, depth);

      for (const k of kids) {
        traverseChain(k, len, depth + 1);
      }
    };

    traverseChain(rootBone, 0.14, 0);
    if (joints.length > beforeCount) resolvedChains++;
  }

  if (joints.length === 0) return null;

  const prevRootWorldPos = new THREE.Vector3();
  const smoothedRootVel = new THREE.Vector3();
  const prevSmoothedRootVel = new THREE.Vector3();
  const rootAccel = new THREE.Vector3();
  let rootInitialized = false;
  let elapsed = 0;

  const resetTips = () => {
    modelRoot.updateMatrixWorld(true);
    modelRoot.getWorldPosition(prevRootWorldPos);
    smoothedRootVel.set(0, 0, 0);
    prevSmoothedRootVel.set(0, 0, 0);
    rootAccel.set(0, 0, 0);
    rootInitialized = true;

    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      j.bone.matrixWorld.decompose(_headPos, _restWorldQuat, _worldScale);
      const uniformScale = Math.max(0.01, (_worldScale.x + _worldScale.y + _worldScale.z) / 3);
      const worldLen = j.boneLengthLocal * uniformScale;
      _restDir.copy(j.boneAxisLocal).applyQuaternion(_restWorldQuat).normalize();
      j.currentTip.copy(_headPos).addScaledVector(_restDir, worldLen);
      j.velocity.set(0, 0, 0);
      j.lastAppliedQuat.copy(j.bone.quaternion);
      j.initialized = true;
    }
  };

  resetTips();

  const updateColliders = () => {
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      col.bone.updateWorldMatrix(true, false);
      col.bone.matrixWorld.decompose(_tmpPos, _tmpQuat, _tmpScale);
      const uniformScale = Math.max(0.01, (_tmpScale.x + _tmpScale.y + _tmpScale.z) / 3);
      col.worldRadius = col.radius * uniformScale;
      col.worldHead.copy(col.offset).applyMatrix4(col.bone.matrixWorld);
      if (col.shape === 'capsule') {
        col.worldTail.copy(col.tailOffset).applyMatrix4(col.bone.matrixWorld);
      }
    }
  };

  const resolveCollisions = (tip: THREE.Vector3, hitRadius: number): boolean => {
    let pushed = false;
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      const minDist = col.worldRadius + hitRadius;
      if (col.shape === 'capsule') {
        _segAB.subVectors(col.worldTail, col.worldHead);
        const abLenSq = _segAB.lengthSq();
        let t = 0;
        if (abLenSq > 1e-8) {
          _segAP.subVectors(tip, col.worldHead);
          t = Math.max(0, Math.min(1, _segAP.dot(_segAB) / abLenSq));
        }
        _closestPt.copy(col.worldHead).addScaledVector(_segAB, t);
      } else {
        _closestPt.copy(col.worldHead);
      }
      _pushDir.subVectors(tip, _closestPt);
      const distSq = _pushDir.lengthSq();
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-6) {
          _pushDir.multiplyScalar(1 / dist);
        } else {
          _pushDir.set(0, 0, 1);
        }
        tip.copy(_closestPt).addScaledVector(_pushDir, minDist);
        pushed = true;
      }
    }
    return pushed;
  };

  const stepSub = (
    stepDt: number,
    moveSpeed: number,
    windStrength: number
  ) => {
    const stepDtSq = stepDt * stepDt;
    elapsed += stepDt;

    const airFactor = moveSpeed > 0.05 ? Math.tanh(moveSpeed / 8.0) : 0;
    if (moveSpeed > 0.05) {
      _moveDir.copy(smoothedRootVel).multiplyScalar(1 / moveSpeed);
    }

    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];

      // Refresh bone pose quaternion (already set to poseLocalQuat before substeps)
      j.bone.quaternion.copy(j.poseLocalQuat);
      j.parent.updateWorldMatrix(true, false);
      j.bone.updateMatrixWorld(false);

      j.parent.matrixWorld.decompose(_tmpPos, _parentWorldQuat, _tmpScale);
      j.bone.matrixWorld.decompose(_headPos, _restWorldQuat, _worldScale);
      const uniformScale = Math.max(0.01, (_worldScale.x + _worldScale.y + _worldScale.z) / 3);
      const worldLen = j.boneLengthLocal * uniformScale;

      _restDir.copy(j.boneAxisLocal).applyQuaternion(_restWorldQuat).normalize();
      _restTip.copy(_headPos).addScaledVector(_restDir, worldLen);

      if (!j.initialized) {
        j.currentTip.copy(_restTip);
        j.velocity.set(0, 0, 0);
        j.initialized = true;
      }

      // 1. Accumulate external accelerations in character-relative frame
      //    (currentTip was already transported by full _rootDelta before substeps to stay co-moving with _headPos)
      _extAccel.set(0, 0, 0);

      // 2a. Gravity
      if (j.gravity > 0.0001) {
        _extAccel.addScaledVector(j.gravityDir, j.gravity * 9.81 * uniformScale);
      }

      // 2b. Start / stop / turn inertial kick (proportional to root acceleration, zero at constant speed)
      if (j.inertia > 0.0001 && rootAccel.lengthSq() > 1e-6) {
        const lenScale = Math.min(1.25, worldLen / 0.14);
        _extAccel.addScaledVector(rootAccel, -j.inertia * lenScale);
      }

      // 2c. Soft-saturated aerodynamic running breeze (natural flowing arc at walk/sprint/world-map speed)
      if (airFactor > 0.0001) {
        const depthAtten = 1 / (1 + j.chainDepth * 0.28);
        const flutter = 1.0 + 0.14 * Math.sin(elapsed * 8.5 + j.windPhase);
        const airMag =
          0.24 * airFactor * (1 + 0.25 * j.windFactor) * depthAtten * flutter * 256 * worldLen;
        _extAccel.addScaledVector(_moveDir, -airMag);
      }

      // 2d. Ambient scene wind gusts
      if (j.windFactor > 0.0001 && windStrength > 0.001) {
        const gust = 0.65 + 0.35 * Math.sin(elapsed * 2.7 + j.windPhase);
        const crossGust = Math.cos(elapsed * 1.9 + j.windPhase * 1.3) * 0.35;
        const wAccel = j.windFactor * windStrength * 28 * worldLen;
        _windVec.set(gust, 0.08 * Math.sin(elapsed * 3.4 + j.windPhase), crossGust);
        _extAccel.addScaledVector(_windVec, wAccel);
      }

      // 3. Unconditionally stable implicit-damped harmonic spring integration:
      //    v_next = (v + dt * (a_ext - omega^2 * (tip - restTip))) / (1 + 2*zeta*effOmega*dt + omega^2*dt^2)
      //    Steady-state deflection depends purely on stiffness & airflow, independent of drag & framerate!
      const omega = j.stiffness * 22;
      const omegaSq = omega * omega;
      const effOmega = Math.max(8, omega);
      const zeta = 0.28 + j.drag * 1.1;
      const denom = 1 + 2 * zeta * effOmega * stepDt + omegaSq * stepDtSq;

      const dx = j.currentTip.x - _restTip.x;
      const dy = j.currentTip.y - _restTip.y;
      const dz = j.currentTip.z - _restTip.z;

      j.velocity.x = (j.velocity.x + stepDt * (_extAccel.x - omegaSq * dx)) / denom;
      j.velocity.y = (j.velocity.y + stepDt * (_extAccel.y - omegaSq * dy)) / denom;
      j.velocity.z = (j.velocity.z + stepDt * (_extAccel.z - omegaSq * dz)) / denom;

      // Safety relative speed cap prevents sudden animation spikes from whipping the chain
      const maxTipSpeed = Math.max(1.5, worldLen * 28);
      const vLenSq = j.velocity.lengthSq();
      if (vLenSq > maxTipSpeed * maxTipSpeed) {
        j.velocity.multiplyScalar(maxTipSpeed / Math.sqrt(vLenSq));
      }

      _nextTip.copy(j.currentTip).addScaledVector(j.velocity, stepDt);

      // 4. Bone length constraint
      _dir.subVectors(_nextTip, _headPos);
      if (_dir.lengthSq() < 1e-10) {
        _dir.copy(_restDir);
      } else {
        _dir.normalize();
      }
      _nextTip.copy(_headPos).addScaledVector(_dir, worldLen);

      // 5. Body collider pushout + re-project onto bone length
      let hitConstraint = false;
      if (colliders.length > 0 && resolveCollisions(_nextTip, j.hitRadius * uniformScale)) {
        hitConstraint = true;
        _dir.subVectors(_nextTip, _headPos);
        if (_dir.lengthSq() < 1e-10) _dir.copy(_restDir);
        else _dir.normalize();
        _nextTip.copy(_headPos).addScaledVector(_dir, worldLen);
      }

      // 6. Max deflection cone clamp around rest direction
      const cosAng = Math.max(-1, Math.min(1, _restDir.dot(_dir)));
      const ang = Math.acos(cosAng);
      if (ang > j.maxAngleRad) {
        hitConstraint = true;
        _rotAxis.crossVectors(_restDir, _dir);
        if (_rotAxis.lengthSq() > 1e-10) {
          _rotAxis.normalize();
          _clampQuat.setFromAxisAngle(_rotAxis, j.maxAngleRad);
          _dir.copy(_restDir).applyQuaternion(_clampQuat).normalize();
          _nextTip.copy(_headPos).addScaledVector(_dir, worldLen);
        }
      }

      // 7. Project velocity tangentially onto bone sphere & damp contact bounce (zero boundary jitter)
      const radialSpeed = j.velocity.dot(_dir);
      j.velocity.addScaledVector(_dir, -radialSpeed);
      if (hitConstraint) {
        j.velocity.multiplyScalar(0.35);
      }

      j.currentTip.copy(_nextTip);

      // 8. Apply delta world rotation back to bone local quaternion
      _deltaQuat.setFromUnitVectors(_restDir, _dir);
      _targetWorldQuat.multiplyQuaternions(_deltaQuat, _restWorldQuat);
      _parentWorldQuatInv.copy(_parentWorldQuat).invert();
      j.bone.quaternion.multiplyQuaternions(_parentWorldQuatInv, _targetWorldQuat).normalize();
      j.lastAppliedQuat.copy(j.bone.quaternion);
      j.bone.updateMatrixWorld(false);
    }
  };

  return {
    get jointCount() {
      return joints.length;
    },
    get chainCount() {
      return resolvedChains;
    },
    reset: resetTips,
    update(rawDt: number, windStrength = 0.6) {
      if (rawDt <= 0 || !Number.isFinite(rawDt)) return;

      // Capture current animated vs static local pose BEFORE any substeps
      for (let i = 0; i < joints.length; i++) {
        const j = joints[i];
        if (!quatAlmostEqual(j.bone.quaternion, j.lastAppliedQuat)) {
          // AnimationMixer wrote a fresh keyframed pose this frame
          j.poseLocalQuat.copy(j.bone.quaternion);
        } else {
          // Un-animated secondary bone: anchor to bind rest pose (zero drift)
          j.poseLocalQuat.copy(j.restLocalQuat);
        }
      }

      modelRoot.updateMatrixWorld(true);
      modelRoot.getWorldPosition(_rootWorldPos);
      if (!rootInitialized || _rootWorldPos.distanceToSquared(prevRootWorldPos) > TELEPORT_THRESHOLD_SQ) {
        // Restore base poses before resetting tips on teleport
        for (let i = 0; i < joints.length; i++) {
          joints[i].bone.quaternion.copy(joints[i].poseLocalQuat);
        }
        resetTips();
        return;
      }

      const clampedDt = Math.min(rawDt, MAX_FRAME_DT);
      _rootDelta.subVectors(_rootWorldPos, prevRootWorldPos);
      prevRootWorldPos.copy(_rootWorldPos);

      // Smooth root velocity & soft-clamp root linear acceleration for crisp start/stop inertia
      _instRootVel.copy(_rootDelta).multiplyScalar(1 / clampedDt);
      const velAlpha = 1 - Math.exp(-clampedDt * 26);
      smoothedRootVel.lerp(_instRootVel, velAlpha);
      _rawAccel.subVectors(smoothedRootVel, prevSmoothedRootVel).multiplyScalar(1 / clampedDt);
      const rawAccelMag = _rawAccel.length();
      if (rawAccelMag > 1e-5) {
        const cappedMag = MAX_ROOT_ACCEL * Math.tanh(rawAccelMag / MAX_ROOT_ACCEL);
        rootAccel.copy(_rawAccel).multiplyScalar(cappedMag / rawAccelMag);
      } else {
        rootAccel.set(0, 0, 0);
      }
      prevSmoothedRootVel.copy(smoothedRootVel);
      const moveSpeed = smoothedRootVel.length();

      // Transport all tips by full frame root displacement ONCE before substeps so every substep
      // operates in the exact same co-moving reference frame as the updated skeleton (varFPS-invariant).
      if (_rootDelta.lengthSq() > 0) {
        for (let i = 0; i < joints.length; i++) {
          if (joints[i].initialized) {
            joints[i].currentTip.add(_rootDelta);
          }
        }
      }

      if (colliders.length > 0) {
        updateColliders();
      }

      const substeps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(clampedDt / MAX_STEP_DT)));
      const subDt = clampedDt / substeps;
      for (let s = 0; s < substeps; s++) {
        stepSub(subDt, moveSpeed, windStrength);
      }
    },
    dispose() {
      // Restore rest local quaternions cleanly
      for (let i = 0; i < joints.length; i++) {
        joints[i].bone.quaternion.copy(joints[i].restLocalQuat);
      }
      joints.length = 0;
      colliders.length = 0;
    },
  };
}
