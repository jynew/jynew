import * as THREE from 'three';

interface Impulse {
  elapsed: number;
  peak: number;
  end: number;
  dx: number;
  dz: number;
}

function envelope({ elapsed, peak, end }: Impulse, anticipate: boolean) {
  if (elapsed >= end) return 0;
  if (elapsed >= peak) return 1 - THREE.MathUtils.smoothstep(elapsed, peak, end);
  if (!anticipate) return THREE.MathUtils.smoothstep(elapsed, 0, peak);
  // Pull back briefly before accelerating into the hit. Long charging moves
  // stay planted until the final part of the wind-up.
  const start = Math.max(0, peak - 0.32);
  const crouch = start + (peak - start) * 0.45;
  return -0.27 * THREE.MathUtils.smoothstep(elapsed, start, crouch)
       + 1.27 * THREE.MathUtils.smoothstep(elapsed, crouch, peak);
}

/** Spend the whole travel distance, including the fraction remaining at a
 * corner. Losing one frame on each cell makes slow devices finish too late. */
export function advanceBattlePath(position: THREE.Vector3, queue: THREE.Vector3[], remaining: number) {
  let heading: number | undefined;
  while (queue.length && remaining > 0) {
    const next = queue[0];
    const dx = next.x - position.x;
    const dz = next.z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 1e-6) heading = Math.atan2(dx, dz);
    if (distance > remaining + 1e-6) {
      position.lerp(next, remaining / distance);
      break;
    }
    position.copy(next);
    remaining -= distance;
    queue.shift();
  }
  return heading;
}

/** All offsets live under the grid transform. Neither combat, picking, labels,
 * nor the camera ever read a temporary position as the unit's next cell. */
export class BattleMotion {
  readonly visual = new THREE.Group();
  private advance?: Impulse;
  private recoil?: Impulse;
  private turnOffset = 0;
  strike = 0;
  hit = 0;

  constructor(private root: THREE.Group) {
    this.visual.name = 'BattlePose';
    for (const child of [...root.children]) this.visual.add(child);
    root.add(this.visual);
  }

  face(heading: number) {
    const delta = this.turnOffset + this.root.rotation.y - heading;
    this.turnOffset = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.root.rotation.y = heading;
  }

  attack(delay: number, cellSize: number, ranged: boolean, fast: boolean) {
    const heading = this.root.rotation.y;
    const distance = Math.min(0.34, cellSize * (ranged ? 0.083 : 0.24));
    this.advance = {
      elapsed: 0, peak: delay, end: delay + (fast ? 0.16 : 0.29),
      dx: Math.sin(heading) * distance, dz: Math.cos(heading) * distance,
    };
  }

  stagger(heading: number, cellSize: number, fast: boolean) {
    const distance = Math.min(0.18, cellSize * 0.13);
    this.recoil = {
      elapsed: 0, peak: fast ? 0.041 : 0.072, end: fast ? 0.16 : 0.28,
      dx: Math.sin(heading) * distance, dz: Math.cos(heading) * distance,
    };
    this.advance = undefined;
  }

  reset() {
    this.advance = this.recoil = undefined;
    this.turnOffset = 0;
    this.update(0);
  }

  update(dt: number) {
    const { advance, recoil, visual } = this;
    const yaw = this.root.rotation.y;
    let x = 0, z = 0;
    this.strike = this.hit = 0;
    if (advance) {
      advance.elapsed += dt;
      this.strike = envelope(advance, true);
      x += this.strike * advance.dx;
      z += this.strike * advance.dz;
      if (advance.elapsed >= advance.end) this.advance = undefined;
    }
    if (recoil) {
      recoil.elapsed += dt;
      this.hit = envelope(recoil, false);
      x += this.hit * recoil.dx;
      z += this.hit * recoil.dz;
      if (recoil.elapsed >= recoil.end) this.recoil = undefined;
    }
    if (this.turnOffset) {
      const speed = advance ? Math.max(26, 4 / advance.peak) : 24;
      this.turnOffset *= Math.exp(-speed * dt);
      if (Math.abs(this.turnOffset) < 0.0005) this.turnOffset = 0;
    }
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    visual.position.set(x * cos - z * sin, 0, z * cos + x * sin);
    visual.rotation.y = this.turnOffset;
  }
}
