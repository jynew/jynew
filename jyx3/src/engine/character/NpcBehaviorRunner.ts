import * as THREE from 'three';
import type { NpcBehavior, SceneNpc } from '../../core/schema/modSchema';
import type { AnimatedCharacterHandle } from '../core/types';

export interface NpcBehaviorMoveCommand {
  npcId: string;
  action: 'start' | 'stop' | 'pause' | 'resume' | 'moveTo';
  position?: { x: number; y: number; z: number };
  rotY?: number;
  speed?: number;
  moveAnimation?: string;
  arriveAnimation?: string;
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
}

export interface NpcBehaviorUpdateContext {
  isPausedGlobally: boolean;
  getEntityObject: (npcId: string) => THREE.Object3D | undefined;
  getHandle: (npcId: string) => AnimatedCharacterHandle | undefined;
  sampleGroundY?: (x: number, refY: number, z: number) => number;
  onBakedTransformChanged?: (npcId: string, obj: THREE.Object3D) => void;
}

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

/**
 * Pure runtime state machine driving Scene NPC waypoint movement, smooth facing turns,
 * ground snapping, and state-transition-only animation switching (#1570).
 */
export class NpcBehaviorRunner {
  private states = new Map<string, NpcBehaviorState>();

  public clear(): void {
    this.states.clear();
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
    this.setAnim(st, opts?.moveAnimation ?? st.behavior.moveAnimation ?? 'walk', opts?.handle);
    return true;
  }

  public isMoving(npcId: string): boolean {
    return this.states.get(npcId)?.status === 'moving';
  }

  public getMovingSpeed(npcId: string): number {
    const st = this.states.get(npcId);
    if (!st || st.status !== 'moving') return 0;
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
    // once
    if (st.wpIndex + 1 < n) {
      st.wpIndex++;
      return true;
    }
    return false;
  }

  public update(dt: number, ctx: NpcBehaviorUpdateContext): void {
    if (ctx.isPausedGlobally || dt <= 0) return;
    const clampedDt = Math.min(0.1, dt);

    for (const st of this.states.values()) {
      if (st.status !== 'moving' && st.status !== 'waiting') continue;
      const obj = ctx.getEntityObject(st.npcId);
      if (!obj) continue;
      const handle = ctx.getHandle(st.npcId);
      const wp = st.oneShotTarget ?? st.waypoints[st.wpIndex];
      if (!wp) {
        st.status = 'done';
        this.setAnim(st, st.behavior.arriveAnimation ?? st.baseIdleAnimation ?? 'idle', handle);
        continue;
      }

      const turnLambda = st.behavior.turnSpeed ?? 8;

      if (st.status === 'waiting') {
        if (wp.rotY !== undefined) {
          obj.rotation.y = dampAngle(obj.rotation.y, wp.rotY, turnLambda, clampedDt);
          obj.updateMatrixWorld(false);
          if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);
        }
        st.waitTimer -= clampedDt;
        if (st.waitTimer <= 0) {
          st.waitTimer = 0;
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

      // Moving state
      const moveAnim = wp.moveAnimation ?? st.behavior.moveAnimation ?? 'walk';
      this.setAnim(st, moveAnim, handle);

      const dx = wp.x - obj.position.x;
      const dz = wp.z - obj.position.z;
      const dist = Math.hypot(dx, dz);
      const speed = Math.max(0.1, st.oneShotSpeed ?? st.behavior.speed ?? 2.2);
      const step = speed * clampedDt;

      if (dist <= Math.max(0.08, step)) {
        obj.position.x = wp.x;
        obj.position.z = wp.z;
        obj.position.y =
          st.behavior.snapToGround !== false && ctx.sampleGroundY
            ? ctx.sampleGroundY(wp.x, wp.y, wp.z)
            : wp.y;
        if (wp.rotY !== undefined) {
          obj.rotation.y = wp.rotY;
        }
        obj.updateMatrixWorld(false);
        if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);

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
      } else {
        const nx = obj.position.x + (dx / dist) * step;
        const nz = obj.position.z + (dz / dist) * step;
        obj.position.x = nx;
        obj.position.z = nz;
        const targetY =
          st.behavior.snapToGround !== false && ctx.sampleGroundY
            ? ctx.sampleGroundY(nx, obj.position.y, nz)
            : obj.position.y + (wp.y - obj.position.y) * Math.min(1, step / dist);
        obj.position.y = targetY;
        const heading = Math.atan2(dx, dz);
        obj.rotation.y = dampAngle(obj.rotation.y, heading, turnLambda, clampedDt);
        obj.updateMatrixWorld(false);
        if (st.hasBakedNodes) ctx.onBakedTransformChanged?.(st.npcId, obj);
      }
    }
  }
}
