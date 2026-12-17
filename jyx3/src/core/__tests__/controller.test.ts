import { describe, expect, it } from 'vitest';
import {
  adjacentIndex,
  defaultControls,
  idlePad,
  readControls,
  samplePad,
  stick,
  stickDirection,
  type ControllerFrame,
} from '../navigation/controller';

function pad(buttons: number[] = [], axes: number[] = []): ControllerFrame {
  return {
    buttons: Array.from({ length: 17 }, (_, i) => ({
      pressed: buttons.includes(i),
      value: Number(buttons.includes(i)),
    })),
    axes,
  };
}

describe('shared game input', () => {
  it('restores only valid device preferences and bounds the two physical adjustments', () => {
    expect(readControls(null)).toEqual(defaultControls);
    expect(
      readControls({ scheme: 'unknown' as 'auto', leftHanded: 1 as unknown as boolean, deadZone: NaN })
    ).toEqual(defaultControls);
    expect(readControls({ scheme: 'gamepad', deadZone: 2, stickSize: -1, swapAB: true })).toMatchObject({
      scheme: 'gamepad',
      deadZone: 0.5,
      stickSize: 75,
      swapAB: true,
    });
    expect(readControls({ deadZone: -0.01, stickSize: 160 })).toMatchObject({
      deadZone: 0.1,
      stickSize: 135,
    });
  });

  it('uses radial dead zones and caps diagonal movement without throwing away partial tilt', () => {
    expect(stick(0.1, 0.1)).toEqual({ x: 0, y: 0 });
    expect(stick(0.61, 0).x).toBeCloseTo(0.5);
    const diagonal = stick(1, -1);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1);
    expect(diagonal.x).toBeCloseTo(-diagonal.y);
    expect(stick(NaN, 1)).toEqual({ x: 0, y: 0 });
    const drift = samplePad(pad([], [-0.02, 0.06, 0.08, 0.01]), idlePad, 1, defaultControls);
    expect(drift.active).toBe(false);
    expect(drift.actions).toEqual([]);
    expect(samplePad({ axes: [], buttons: [] }, idlePad, 1, defaultControls).active).toBe(false);
  });

  it('repeats only navigation and keeps a stable direction near diagonals', () => {
    expect(stickDirection({ x: 0.46, y: 0.48 }, 'right')).toBe('right');
    expect(stickDirection({ x: 0.25, y: 0.79 }, 'right')).toBe('down');
    expect(stickDirection({ x: 0.36, y: 0 })).toBeUndefined();
    expect(stickDirection({ x: 0.36, y: 0 }, 'right')).toBe('right');
    const start = samplePad(pad([15]), idlePad, 10, defaultControls);
    expect(start.actions).toEqual(['right']);
    expect(start.active).toBe(true);
    const held = samplePad(pad([], [1, 0]), start.state, 368, defaultControls);
    expect(held.actions).toEqual([]);
    const repeat = samplePad(pad([15]), held.state, 380, defaultControls);
    expect(repeat.actions).toEqual(['right']);
    expect(repeat.active).toBe(false);
    const accept = samplePad(pad([15, 0]), repeat.state, 510, defaultControls);
    expect(accept.active).toBe(true);
    expect(accept.actions).toEqual(['accept']);
    expect(samplePad(pad([0]), accept.state, 1490, defaultControls).actions).toEqual([]);
    const release = samplePad(pad(), accept.state, 1567, defaultControls);
    expect(release.active).toBe(false);
    expect(samplePad(pad([0]), release.state, 1570, defaultControls).actions).toEqual(['accept']);
  });

  it('detects right stick and triggers independently, keeps sprint separate and swaps only A / B', () => {
    const prefs = { ...defaultControls, swapAB: true };
    expect(samplePad(pad([0]), idlePad, 2, prefs).actions).toEqual(['back']);
    expect(samplePad(pad([1]), idlePad, 2, prefs).actions).toEqual(['accept']);
    for (const [button, cmd] of [
      [2, 'alt'],
      [3, 'info'],
      [4, 'prev'],
      [5, 'next'],
      [8, 'view'],
      [9, 'start'],
      [11, 'center'],
    ] as const) {
      expect(samplePad(pad([button]), idlePad, 1, prefs).actions).toEqual([cmd]);
    }
    const analog = samplePad(pad([7, 10], [0, 0.1, -1, 0]), idlePad, 2, prefs);
    expect(analog.active).toBe(true);
    expect(analog.actions).toEqual([]);
    expect(analog.state).toMatchObject({
      look: { x: -1, y: 0 },
      zoom: -1,
      sprint: true,
      move: { x: 0, y: 0 },
    });
    const multi = samplePad(pad([12, 15]), idlePad, 3, prefs).state.move;
    expect(Math.hypot(multi.x, multi.y)).toBeCloseTo(1);
  });

  it('chooses the next item in the requested visual row, including below the fold', () => {
    const box = (x: number, y: number) => ({ x, y, width: 80, height: 40 });
    const cells = [box(4, 0), box(105, 0), box(0, 52), box(110, 52), box(0, 156)];
    expect(adjacentIndex(cells[0], cells, 'right')).toBe(1);
    expect(adjacentIndex(cells[0], cells, 'down')).toBe(2);
    expect(adjacentIndex(cells[2], cells, 'down')).toBe(4);
    expect(adjacentIndex(cells[2], cells, 'left')).toBe(-1);
  });
});
