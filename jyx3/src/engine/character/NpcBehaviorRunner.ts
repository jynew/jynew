import * as THREE from 'three';
import type { NpcBehavior, SceneNpc } from '../../core/schema/modSchema';
import type { AnimatedCharacterHandle } from '../core/types';
import {
  NAV_AREA_NORMAL,
  type NavMeshPathfinder,
  type NavQueryOptions,
} from './NavMeshPathfinder';

export interface NpcBehaviorMoveCommand {
  npcId: string;
  action: 'start' | 'stop' | 'pause' | 'resume' | 'moveTo';
  position?: { x: number; y: number; z: number };
  rotY?: number;
  speed?: number;
  moveAnimation?: string;
  arriveAnimation?: string;
}

export interface NpcDynamicActor {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

interface InternalWaypoint {
  x: number;
  y: number;
  z: number;
  rotY?: number;
  waitSec: number;
  moveAnimation?: string;
  arriveAnimation?: string;
}

interface NpcBehaviorState {
  npcId: string;
  baseIdleAnimation?: string;
  origin: { x: number; y: number; z: number; rotY: number };
  behavior: NpcBehavior;
  waypoints: InternalWaypoint[];
  status: 'idle' | 'moving' | 'waiting' | 'paused' | 'done';
  wpIndex: number;
  direction: 1 | -1;
  waitTimer: number;
  activeAnim: string | null;
  hasBakedNodes: boolean;
  oneShotTarget?: InternalWaypoint;
  oneShotSpeed?: number;
  subPath: THREE.Vector3[];
  subIndex: number;
  subTargetKey: string;
  yielding: boolean;
  blockedSec: number;
  stuckSec: number;
  lastGoalDist: number;
  repathAttempts: number;
  unreachable: boolean;
}

export interface NpcBehaviorUpdateContext {
  isPausedGlobally: boolean;
  getEntityObject: (npcId: string) => THREE.Object3D | undefined;
  getHandle: (npcId: string) => AnimatedCharacterHandle | undefined;
  sampleGroundY?: (x: number, refY: number, z: number) => number;
  onBakedTransformChanged?: (npcId: string, obj: THREE.Object3D) => void;
  /** Optional scene NavMesh for obstacle-aware NPC pathfinding (#1585). */
  navMesh?: NavMeshPathfinder | null;
  /** False while the scene NavMesh is still loading asynchronously; pauses movement safely. */
  isSceneNavReady?: boolean;
  /** Other visible dynamic actors (player + collidable NPCs) for avoidance & yielding (#1585). */
  getDynamicActors?: (selfNpcId: string) => NpcDynamicActor[];
}

const NPC_BODY_RADIUS = 0.32;
const NPC_NAV_OPTS: NavQueryOptions = { ignoreCharacterObstacles: true };
const AVOID_ANGLES = [0, 0.61, -0.61, 1.13, -1.13, 1.57, -1.57];

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const alpha = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + shortestAngleDelta(current, target) * alpha;
}

function waypointKey(wp: InternalWaypoint): string {
  return `${wp.x.toFixed(2)},${wp.y.toFixed(2)},${wp.z.toFixed(2)}`;
}

/**
 * Pure runtime state machine driving Scene NPC waypoint movement, NavMesh pathfinding,
 * dynamic actor avoidance/yielding, smooth facing turns, ground snapping, and
 * state-transition-only animation switching (#1570, #1585).
 */
export class NpcBehaviorRunner {
  private states = new Map<string, NpcBehaviorState>();

  public clear(): void {
    this.states.clear();
  }

  private resetPathTracking(st: NpcBehaviorState): void {
    st.subPath = [];
    st.subIndex = 0;
    st.subTargetKey = '';
    st.yielding = false;
    st.blockedSec = 0;
    st.stuckSec = 0;
    st.lastGoalDist = Infinity;
    st.repathAttempts = 0;
    st.unreachable = false;
  }

  public loadSceneNpcs(npcs: SceneNpc[]): void {
    this.states.clear();
    for (const npc of npcs) {
      const b = npc.behavior;
      if (!b || b.enabled === false || b.waypoints.length === 0) continue;
      const waypoints: InternalWaypoint[] = b.waypoints.map((wp) => ({
        x: wp.position.x,
        y: wp.position.y,
        z: wp.position.z,
        rotY: wp.rotY,
        waitSec: Math.max(0, wp.waitSec ?? 0),
        moveAnimation: wp.moveAnimation,
        arriveAnimation: wp.arriveAnimation,
      }));
      // Single-waypoint loop/pingpong patrols smoothly between spawn origin and waypoint 0.
      if (waypoints.length === 1 && (b.loop === 'loop' || b.loop === 'pingpong')) {
        waypoints.push({
          x: npc.position.x,
          y: npc.position.y,
          z: npc.position.z,
          rotY: npc.rotY,
          waitSec: waypoints[0].waitSec,
        });
      }
      this.states.set(npc.id, {
        npcId: npc.id,
        baseIdleAnimation: npc.idleAnimation,
        origin: {
          x: npc.position.x,
          y: npc.position.y,
          z: npc.position.z,
          rotY: npc.rotY,
        },
        behavior: b,
        waypoints,
        status: b.trigger === 'event' ? 'idle' : 'moving',
        wpIndex: 0,
        direction: 1,
        waitTimer: 0,
        activeAnim: null,
        hasBakedNodes: Boolean(npc.targetNodePaths?.length && !npc.gltfUrl),
        subPath: [],
        subIndex: 0,
        subTargetKey: '',
        yielding: false,
        blockedSec: 0,
        stuckSec: 0,
        lastGoalDist: Infinity,
        repathAttempts: 0,
        unreachable: false,
      });
    }
  }

  public start(npcId: string, handle?: AnimatedCharacterHandle): boolean {
    const st = this.states.get(npcId);
    if (!st || st.waypoints.length === 0) return false;
    st.oneShotTarget = undefined;
    st.wpIndex = 0;
    st.direction = 1;
    st.waitTimer = 0;
    st.status = 'moving';
    this.resetPathTracking(st);
    const anim = st.waypoints[0].moveAnimation ?? st.behavior.moveAnimation ?? 'walk';
    this.setAnim(st, anim, handle);
    return true;
  }

  public stop(
    npcId: string,
    opts?: { resetToOrigin?: boolean; obj?: THREE.Object3D; handle?: AnimatedCharacterHandle }
  ): boolean {
    const st = this.states.get(npcId);
    if (!st) return false;
    st.oneShotTarget = undefined;
    st.status = 'idle';
    this.resetPathTracking(st);
    if (opts?.resetToOrigin && opts.obj) {
      opts.obj.position.set(st.origin.x, st.origin.y, st.origin.z);
      opts.obj.rotation.y = st.origin.rotY;
      opts.obj.updateMatrixWorld(false);
    }
    this.setAnim(st, st.baseIdleAnimation ?? 'idle', opts?.handle);
    return true;
  }

  public pause(npcId: string): boolean {
    const st = this.states.get(npcId);
    if (!st || (st.status !== 'moving' && st.status !== 'waiting')) return false;
    st.status = 'paused';
    st.yielding = false;
    return true;
  }

  public resume(npcId: string): boolean {
    const st = this.states.get(npcId);
    if (!st || st.status !== 'paused') return false;
    st.status = st.waitTimer > 0 ? 'waiting' : 'moving';
    return true;
  }

  public moveTo(
    npcId: string,
    target: { x: number; y: number; z: number },
    opts?: {
      rotY?: number;
      speed?: number;
      moveAnimation?: string;
      arriveAnimation?: string;
      obj?: THREE.Object3D;
      handle?: AnimatedCharacterHandle;
      baseIdleAnimation?: string;
    }
  ): boolean {
    let st = this.states.get(npcId);
    if (!st) {
      const origin = opts?.obj
        ? {
            x: opts.obj.position.x,
            y: opts.obj.position.y,
            z: opts.obj.position.z,
            rotY: opts.obj.rotation.y,
          }
        : { x: target.x, y: target.y, z: target.z, rotY: opts?.rotY ?? 0 };
      st = {
        npcId,
        baseIdleAnimation: opts?.baseIdleAnimation,
        origin,
        behavior: {
          enabled: true,
          trigger: 'event',
          loop: 'once',
          speed: opts?.speed ?? 2.2,
          turnSpeed: 8,
          moveAnimation: opts?.moveAnimation ?? 'walk',
          arriveAnimation: opts?.arriveAnimation,
          snapToGround: true,
          waypoints: [],
        },
        waypoints: [],
        status: 'moving',
        wpIndex: 0,
        direction: 1,
        waitTimer: 0,
        activeAnim: null,
        hasBakedNodes: false,
        subPath: [],
        subIndex: 0,
        subTargetKey: '',
        yielding: false,
        blockedSec: 0,
        stuckSec: 0,
        lastGoalDist: Infinity,
        repathAttempts: 0,
        unreachable: false,
      };
      this.states.set(npcId, st);
    }
    st.oneShotTarget = {
      x: target.x,
      y: target.y,
      z: target.z,
      rotY: opts?.rotY,
      waitSec: 0,
      moveAnimation: opts?.moveAnimation,
      arriveAnimation: opts?.arriveAnimation,
    };
    st.oneShotSpeed = opts?.speed;
    st.status = 'moving';
    this.resetPathTracking(st);
    this.setAnim(st, opts?.moveAnimation ?? st.behavior.moveAnimation ?? 'walk', opts?.handle);
    return true;
  }

  public isMoving(npcId: string): boolean {
    const st = this.states.get(npcId);
    return Boolean(st && st.status === 'moving' && !st.yielding);
  }

  public getMovingSpeed(npcId: string): number {
    const st = this.states.get(npcId);
    if (!st || st.status !== 'moving' || st.yielding) return 0;
    return st.oneShotSpeed ?? st.behavior.speed ?? 2.2;
  }

  public getActiveAnimation(npcId: string): string | null {
    return this.states.get(npcId)?.activeAnim ?? null;
  }

  public syncHandleAnimation(npcId: string, handle: AnimatedCharacterHandle): void {
    const st = this.states.get(npcId);
    if (!st || !st.activeAnim) return;
    handle.setIdleAnimation?.(st.activeAnim);
  }

  private setAnim(
    st: NpcBehaviorState,
    animName: string | undefined,
    handle?: AnimatedCharacterHandle
  ): void {
    const next = animName?.trim() || 'idle';
    if (st.activeAnim === next) return;
    st.activeAnim = next;
    handle?.setIdleAnimation?.(next);
  }

  private advanceWaypoint(st: NpcBehaviorState): boolean {
    const n = st.waypoints.length;
    if (n === 0) return false;
    if (st.behavior.loop === 'loop') {
      st.wpIndex = (st.wpIndex + 1) % n;
      return true;
    }
    if (st.behavior.loop === 'pingpong') {
      if (n <= 1) return false;
      let next = st.wpIndex + st.direction;
      if (next >= n) {
        st.direction = -1;
        next = n - 2;
      } else if (next < 0) {
        st.direction = 1;
        next = 1;
      }
      st.wpIndex = next;
      return true;
    }
    if (st.wpIndex + 1 < n) {
      st.wpIndex++;
      return true;
    }
    return false;
  }

  private completeWaypoint(
    st: NpcBehaviorState,
    wp: InternalWaypoint,
    obj: THREE.Object3D,
    handle: AnimatedCharacterHandle | undefined,
    ctx: NpcBehaviorUpdateContext,
    reachedExact: boolean
  ): void {
    if (reachedExact && wp.rotY !== undefined) {
      obj.rotation.y = wp.rotY;
      obj.updateMatrixWorld(false);
      if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);
    }
    this.resetPathTracking(st);

    if (st.oneShotTarget) {
      const arriveAnim =
        st.oneShotTarget.arriveAnimation ??
        st.behavior.arriveAnimation ??
        st.baseIdleAnimation ??
        'idle';
      st.oneShotTarget = undefined;
      st.oneShotSpeed = undefined;
      st.status = 'done';
      this.setAnim(st, arriveAnim, handle);
    } else if (wp.waitSec > 0) {
      st.waitTimer = wp.waitSec;
      st.status = 'waiting';
      this.setAnim(
        st,
        wp.arriveAnimation ?? st.behavior.arriveAnimation ?? st.baseIdleAnimation ?? 'idle',
        handle
      );
    } else if (this.advanceWaypoint(st)) {
      const nextWp = st.waypoints[st.wpIndex];
      this.setAnim(st, nextWp?.moveAnimation ?? st.behavior.moveAnimation ?? 'walk', handle);
    } else {
      st.status = 'done';
      this.setAnim(
        st,
        wp.arriveAnimation ?? st.behavior.arriveAnimation ?? st.baseIdleAnimation ?? 'idle',
        handle
      );
    }
  }

  private planSubPath(
    st: NpcBehaviorState,
    obj: THREE.Object3D,
    wp: InternalWaypoint,
    navMesh: NavMeshPathfinder
  ): void {
    const key = waypointKey(wp);
    st.subTargetKey = key;
    st.subIndex = 0;
    st.lastGoalDist = Infinity;
    st.stuckSec = 0;
    st.unreachable = false;

    const goalSnap = navMesh.samplePosition(
      { x: wp.x, y: wp.y, z: wp.z },
      2.5,
      NAV_AREA_NORMAL,
      undefined,
      NPC_NAV_OPTS
    );
    const goalVec = goalSnap
      ? new THREE.Vector3(goalSnap.x, goalSnap.y, goalSnap.z)
      : new THREE.Vector3(wp.x, wp.y, wp.z);
    const path = navMesh.findPath(obj.position, goalVec, 2500, NAV_AREA_NORMAL, NPC_NAV_OPTS);
    if (path.length === 0) {
      const d = Math.hypot(goalVec.x - obj.position.x, goalVec.z - obj.position.z);
      if (d <= 0.35 && goalSnap) {
        st.subPath = [goalVec];
      } else {
        st.subPath = [];
        st.unreachable = true;
      }
      return;
    }
    st.subPath = path;
  }

  public update(dt: number, ctx: NpcBehaviorUpdateContext): void {
    if (ctx.isPausedGlobally || dt <= 0) return;
    if (ctx.isSceneNavReady === false) return;
    const clampedDt = Math.min(0.1, dt);
    const navMesh = ctx.navMesh && !ctx.navMesh.isEmpty ? ctx.navMesh : null;

    for (const st of this.states.values()) {
      if (st.status !== 'moving' && st.status !== 'waiting') continue;
      const obj = ctx.getEntityObject(st.npcId);
      if (!obj) continue;
      const handle = ctx.getHandle(st.npcId);
      const wp = st.oneShotTarget ?? st.waypoints[st.wpIndex];
      if (!wp) {
        st.status = 'done';
        st.yielding = false;
        this.setAnim(st, st.behavior.arriveAnimation ?? st.baseIdleAnimation ?? 'idle', handle);
        continue;
      }

      const turnLambda = st.behavior.turnSpeed ?? 8;

      if (st.status === 'waiting') {
        st.yielding = false;
        if (wp.rotY !== undefined) {
          obj.rotation.y = dampAngle(obj.rotation.y, wp.rotY, turnLambda, clampedDt);
          obj.updateMatrixWorld(false);
          if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);
        }
        st.waitTimer -= clampedDt;
        if (st.waitTimer <= 0) {
          st.waitTimer = 0;
          this.resetPathTracking(st);
          if (this.advanceWaypoint(st)) {
            st.status = 'moving';
            const nextWp = st.waypoints[st.wpIndex];
            this.setAnim(st, nextWp?.moveAnimation ?? st.behavior.moveAnimation ?? 'walk', handle);
          } else {
            st.status = 'done';
            this.setAnim(
              st,
              wp.arriveAnimation ?? st.behavior.arriveAnimation ?? st.baseIdleAnimation ?? 'idle',
              handle
            );
          }
        }
        continue;
      }

      const moveAnim = wp.moveAnimation ?? st.behavior.moveAnimation ?? 'walk';
      const speed = Math.max(0.1, st.oneShotSpeed ?? st.behavior.speed ?? 2.2);
      const step = speed * clampedDt;

      // Determine active steering target (NavMesh subpath when available, else direct waypoint).
      let targetX = wp.x;
      let targetY = wp.y;
      let targetZ = wp.z;
      let isFinalSub = true;

      if (navMesh) {
        const key = waypointKey(wp);
        if (st.subTargetKey !== key) {
          this.planSubPath(st, obj, wp, navMesh);
        }
        if (st.unreachable || st.subPath.length === 0) {
          // Never tunnel straight through walls toward an unreachable waypoint.
          st.yielding = true;
          if (st.oneShotTarget || st.behavior.loop === 'once' || st.waypoints.length <= 1) {
            this.completeWaypoint(st, wp, obj, handle, ctx, false);
          } else {
            this.resetPathTracking(st);
            st.waitTimer = Math.max(0.5, wp.waitSec);
            st.status = 'waiting';
            this.setAnim(
              st,
              wp.arriveAnimation ?? st.behavior.arriveAnimation ?? st.baseIdleAnimation ?? 'idle',
              handle
            );
          }
          continue;
        }
        const sub = st.subPath[st.subIndex];
        targetX = sub.x;
        targetY = sub.y;
        targetZ = sub.z;
        isFinalSub = st.subIndex >= st.subPath.length - 1;
      }

      const dx = targetX - obj.position.x;
      const dz = targetZ - obj.position.z;
      const dist = Math.hypot(dx, dz);
      const reachThresh = isFinalSub ? Math.max(0.08, step) : Math.max(0.28, step);

      if (dist <= reachThresh) {
        if (!isFinalSub && navMesh) {
          st.subIndex++;
          st.lastGoalDist = Infinity;
          st.stuckSec = 0;
          continue;
        }
        const snapGoalDist = Math.hypot(wp.x - targetX, wp.z - targetZ);
        const reachedExact = snapGoalDist <= 0.45;
        if (reachedExact || !navMesh) {
          const finalX = navMesh ? targetX : wp.x;
          const finalZ = navMesh ? targetZ : wp.z;
          const actors = ctx.getDynamicActors?.(st.npcId) ?? [];
          const blockedAtGoal = actors.some((a) => {
            if (Math.abs(a.y - obj.position.y) > 1.8) return false;
            const minSep = NPC_BODY_RADIUS + a.radius;
            const dNow = Math.hypot(obj.position.x - a.x, obj.position.z - a.z);
            const dGoal = Math.hypot(finalX - a.x, finalZ - a.z);
            return dGoal < minSep && dGoal <= dNow;
          });
          if (blockedAtGoal) {
            st.yielding = true;
            st.blockedSec += clampedDt;
            this.setAnim(st, st.baseIdleAnimation ?? 'idle', handle);
            if (st.oneShotTarget && st.blockedSec > 1.5) {
              this.completeWaypoint(st, wp, obj, handle, ctx, false);
            }
            continue;
          }
          if (!navMesh) {
            obj.position.x = wp.x;
            obj.position.z = wp.z;
            obj.position.y =
              st.behavior.snapToGround !== false && ctx.sampleGroundY
                ? ctx.sampleGroundY(wp.x, wp.y, wp.z)
                : wp.y;
          } else {
            obj.position.x = finalX;
            obj.position.z = finalZ;
            obj.position.y =
              st.behavior.snapToGround !== false && ctx.sampleGroundY
                ? ctx.sampleGroundY(finalX, targetY, finalZ)
                : targetY;
          }
          obj.updateMatrixWorld(false);
          if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);
          this.completeWaypoint(st, wp, obj, handle, ctx, reachedExact);
        } else {
          // Stopped at closest reachable point to an unreachable waypoint — do not teleport/tunnel.
          this.completeWaypoint(st, wp, obj, handle, ctx, false);
        }
        continue;
      }

      // Dynamic actor avoidance + NavMesh constrained step
      const actors = ctx.getDynamicActors?.(st.npcId) ?? [];
      const activeActors =
        actors.length > 0
          ? actors.filter((a) => Math.abs(a.y - obj.position.y) <= 1.8)
          : [];
      const isClearOfActors = (nx: number, nz: number): boolean => {
        for (const a of activeActors) {
          const minSep = NPC_BODY_RADIUS + a.radius;
          const dNext = Math.hypot(nx - a.x, nz - a.z);
          if (dNext < minSep) {
            const dCur = Math.hypot(obj.position.x - a.x, obj.position.z - a.z);
            // Allow moving away if already overlapping; forbid moving deeper into another actor.
            if (dNext <= dCur + 0.005) return false;
          }
        }
        return true;
      };

      const ux = dx / dist;
      const uz = dz / dist;
      const curX = obj.position.x;
      const curY = obj.position.y;
      const curZ = obj.position.z;

      let chosen: { x: number; y: number; z: number } | null = null;
      const tryAngles = activeActors.length > 0 ? AVOID_ANGLES : [0];
      for (const ang of tryAngles) {
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const rx = ux * c - uz * s;
        const rz = ux * s + uz * c;
        const candX = curX + rx * step;
        const candZ = curZ + rz * step;

        let movedRes: { moved: boolean; x: number; y: number; z: number };
        if (navMesh) {
          movedRes = navMesh.moveAlongNavMesh(
            { x: curX, y: curY, z: curZ },
            candX,
            candZ,
            NAV_AREA_NORMAL,
            NPC_NAV_OPTS
          );
        } else {
          const nextY =
            st.behavior.snapToGround !== false && ctx.sampleGroundY
              ? ctx.sampleGroundY(candX, curY, candZ)
              : curY + (targetY - curY) * Math.min(1, step / dist);
          movedRes = { moved: true, x: candX, y: nextY, z: candZ };
        }
        if (!movedRes.moved) continue;
        if (Math.hypot(movedRes.x - curX, movedRes.z - curZ) <= 0.005) continue;
        if (!isClearOfActors(movedRes.x, movedRes.z)) continue;
        chosen = { x: movedRes.x, y: movedRes.y, z: movedRes.z };
        break;
      }

      if (!chosen) {
        // Blocked by player/other NPC or tight obstacle: yield politely in place (never tunnel)
        st.yielding = true;
        st.blockedSec += clampedDt;
        this.setAnim(st, st.baseIdleAnimation ?? 'idle', handle);
        if (navMesh && st.blockedSec > 0.8 && st.repathAttempts < 2) {
          st.repathAttempts += 1;
          st.blockedSec = 0;
          this.planSubPath(st, obj, wp, navMesh);
        }
        continue;
      }

      const movedDist = Math.hypot(chosen.x - curX, chosen.z - curZ);
      st.yielding = false;
      st.blockedSec = 0;
      this.setAnim(st, moveAnim, handle);

      obj.position.x = chosen.x;
      obj.position.z = chosen.z;
      obj.position.y =
        st.behavior.snapToGround !== false && ctx.sampleGroundY
          ? ctx.sampleGroundY(chosen.x, chosen.y, chosen.z)
          : chosen.y;

      const heading = Math.atan2(chosen.x - curX, chosen.z - curZ);
      obj.rotation.y = dampAngle(obj.rotation.y, heading, turnLambda, clampedDt);
      obj.updateMatrixWorld(false);
      if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);

      // Static stall recovery when sliding against an obstacle without closing distance
      const newDist = Math.hypot(targetX - obj.position.x, targetZ - obj.position.z);
      if (movedDist > 1e-4 && newDist < st.lastGoalDist - 0.03) {
        st.lastGoalDist = newDist;
        st.stuckSec = 0;
      } else {
        st.stuckSec += clampedDt;
        if (navMesh && st.stuckSec > 0.6) {
          if (st.repathAttempts < 2) {
            st.repathAttempts += 1;
            this.planSubPath(st, obj, wp, navMesh);
          } else {
            // Stop cleanly at closest reachable position rather than sliding forever
            this.completeWaypoint(st, wp, obj, handle, ctx, false);
          }
        }
      }
    }
  }
}
