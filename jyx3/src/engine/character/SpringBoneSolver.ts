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
  currentTip: THREE.Vector3;
  prevTip: THREE.Vector3;
  stiffness: number;
  drag: number;
  gravity: number;
  gravityDir: THREE.Vector3;
  hitRadius: number;
  maxAngleRad: number;
  windFactor: number;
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
const _inertia = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _targetWorldQuat = new THREE.Quaternion();
const _rotAxis = new THREE.Vector3();
const _clampQuat = new THREE.Quaternion();
const _windVec = new THREE.Vector3();
const _rootWorldPos = new THREE.Vector3();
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

const SPRING_KEYWORD_RE =
  /hair|bang|pony|pigtail|braid|ribbon|tassel|cloak|cape|skirt|robe|sleeve|cloth|scarf|sash|belt|tail|ear|feather|plume|wing|pend|ponytail|mantle|fringe|发|辫|飘带|衣摆|裙|披风|袖|流苏|尾/i;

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
    phaseSeed: number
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
      currentTip: new THREE.Vector3(),
      prevTip: new THREE.Vector3(),
      stiffness: Math.max(0, Math.min(4, cfg.stiffness ?? 0.85)),
      drag: Math.max(0.01, Math.min(1, cfg.drag ?? 0.45)),
      gravity: Math.max(0, Math.min(4, cfg.gravity ?? 0.35)),
      gravityDir: gDir,
      hitRadius: Math.max(0, Math.min(0.5, cfg.hitRadius ?? 0.03)),
      maxAngleRad: THREE.MathUtils.degToRad(Math.max(5, Math.min(165, cfg.maxAngleDeg ?? 60))),
      windFactor: Math.max(0, Math.min(3, cfg.windFactor ?? 0.4)),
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
        pushJoint(node, axis, vLen, cfg, cIdx * 1.73 + depth * 0.91);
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

      pushJoint(node, axis, len, cfg, cIdx * 1.73 + depth * 0.91);

      for (const k of kids) {
        traverseChain(k, len, depth + 1);
      }
    };

    traverseChain(rootBone, 0.14, 0);
    if (joints.length > beforeCount) resolvedChains++;
  }

  if (joints.length === 0) return null;

  const prevRootWorldPos = new THREE.Vector3();
  let rootInitialized = false;
  let elapsed = 0;

  const resetTips = () => {
    modelRoot.updateMatrixWorld(true);
    modelRoot.getWorldPosition(prevRootWorldPos);
    rootInitialized = true;

    for (let i = 0; i < joints.length; i++) {
      const j = joints[i];
      j.bone.matrixWorld.decompose(_headPos, _restWorldQuat, _worldScale);
      const uniformScale = Math.max(0.01, (_worldScale.x + _worldScale.y + _worldScale.z) / 3);
      const worldLen = j.boneLengthLocal * uniformScale;
      _restDir.copy(j.boneAxisLocal).applyQuaternion(_restWorldQuat).normalize();
      j.currentTip.copy(_headPos).addScaledVector(_restDir, worldLen);
      j.prevTip.copy(j.currentTip);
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

  const stepSub = (stepDt: number, windStrength: number) => {
    const dt60 = stepDt * 60;
    const stepDtSq = stepDt * stepDt;
    elapsed += stepDt;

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
        j.prevTip.copy(_restTip);
        j.initialized = true;
      }

      // 1. Verlet inertia with frame-rate-independent drag
      const dragKeep = Math.pow(Math.max(0.01, 1 - j.drag), dt60);
      _inertia.subVectors(j.currentTip, j.prevTip).multiplyScalar(dragKeep);

      // 2. Hooke spring pull toward current animated rest tip (unconditionally stable cap)
      const omega = j.stiffness * 14;
      const springAlpha = Math.min(0.85, omega * omega * stepDtSq);

      _nextTip.copy(j.currentTip).add(_inertia);
      _nextTip.x += (_restTip.x - j.currentTip.x) * springAlpha;
      _nextTip.y += (_restTip.y - j.currentTip.y) * springAlpha;
      _nextTip.z += (_restTip.z - j.currentTip.z) * springAlpha;

      // 3. Gravity pull
      if (j.gravity > 0.0001) {
        const gDisp = j.gravity * 9.81 * uniformScale * stepDtSq;
        _nextTip.addScaledVector(j.gravityDir, gDisp);
      }

      // 4. Wind gust sway
      if (j.windFactor > 0.0001 && windStrength > 0.001) {
        const gust = 0.65 + 0.35 * Math.sin(elapsed * 2.7 + j.windPhase);
        const crossGust = Math.cos(elapsed * 1.9 + j.windPhase * 1.3) * 0.35;
        const wDisp = j.windFactor * windStrength * 2.8 * uniformScale * stepDtSq;
        _windVec.set(gust, 0.08 * Math.sin(elapsed * 3.4 + j.windPhase), crossGust);
        _nextTip.addScaledVector(_windVec, wDisp);
      }

      // 5. Bone length constraint
      _dir.subVectors(_nextTip, _headPos);
      if (_dir.lengthSq() < 1e-10) {
        _dir.copy(_restDir);
      } else {
        _dir.normalize();
      }
      _nextTip.copy(_headPos).addScaledVector(_dir, worldLen);

      // 6. Body collider pushout + re-project onto bone length
      if (colliders.length > 0 && resolveCollisions(_nextTip, j.hitRadius * uniformScale)) {
        _dir.subVectors(_nextTip, _headPos);
        if (_dir.lengthSq() < 1e-10) _dir.copy(_restDir);
        else _dir.normalize();
        _nextTip.copy(_headPos).addScaledVector(_dir, worldLen);
      }

      // 7. Max deflection cone clamp around rest direction
      const cosAng = Math.max(-1, Math.min(1, _restDir.dot(_dir)));
      const ang = Math.acos(cosAng);
      if (ang > j.maxAngleRad) {
        _rotAxis.crossVectors(_restDir, _dir);
        if (_rotAxis.lengthSq() > 1e-10) {
          _rotAxis.normalize();
          _clampQuat.setFromAxisAngle(_rotAxis, j.maxAngleRad);
          _dir.copy(_restDir).applyQuaternion(_clampQuat).normalize();
          _nextTip.copy(_headPos).addScaledVector(_dir, worldLen);
        }
      }

      // 8. Advance Verlet history
      j.prevTip.copy(j.currentTip);
      j.currentTip.copy(_nextTip);

      // 9. Apply delta world rotation back to bone local quaternion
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
      prevRootWorldPos.copy(_rootWorldPos);

      if (colliders.length > 0) {
        updateColliders();
      }

      const clampedDt = Math.min(rawDt, 0.05);
      const substeps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(clampedDt / MAX_STEP_DT)));
      const subDt = clampedDt / substeps;
      for (let s = 0; s < substeps; s++) {
        stepSub(subDt, windStrength);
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
