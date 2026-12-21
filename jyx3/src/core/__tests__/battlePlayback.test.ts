import { describe, expect, it } from 'vitest';
import { TEST_MOD } from './fixtures/testModFixture';
import { createBattleState } from '../battle/battleEngine';
import { applyPlaybackFrame, movePlaybackActor, playbackTimeline, validBattlePlayback } from '../battle/battlePlayback';
import { createRoleInstance } from '../rpg/roleLogic';
import type { BattlePlayback } from '../../sdk/story';

const keys = new Set(TEST_MOD.characters.map((c) => c.id));
function fixture() {
  const party = [createRoleInstance(TEST_MOD.characters.find((c) => c.id === TEST_MOD.protagonistId)!)];
  const state = createBattleState(TEST_MOD.battles.find((b) => b.id === 'battle_village_spar')!, party, TEST_MOD);
  const unit = state.units.find((u) => u.team === 'player')!;
  const victim = state.units.find((u) => u.team === 'enemy')!;
  const playback: BattlePlayback = {
    initial: { grid: state.grid, units: state.units, turnOrder: state.turnOrder },
    frames: [{
      actor: unit.unitId, round: 2, path: [{ col: 1, row: 1 }, { col: 1, row: 2 }],
      popups: [], updates: [{ id: victim.unitId, alive: false, facing: 0, hp: 0, mp: 0, tili: 0, col: victim.col, row: victim.row }],
    }],
    outcome: 'victory',
  };
  return { playback, state, unit, victim };
}

describe('recorded tactical actions', () => {
  it('accepts bounded units and moves a copy before applying the authoritative HP and facing', () => {
    const { state, playback, victim, unit } = fixture();
    expect(validBattlePlayback(playback, keys)).toBe(true);
    const frame = playback.frames[0];
    const moved = movePlaybackActor(state, frame);
    expect(moved.turnOrder[0]).toBe(unit.unitId);
    expect(moved.units.find((u) => u.unitId === unit.unitId)).toMatchObject({ col: 1, row: 2 });
    expect(moved.units.find((u) => u.unitId === victim.unitId)!.alive).toBe(true);
    Object.assign(frame.updates[0], { team: 'player', role: { level: 999 }, canRetreat: true });
    const after = applyPlaybackFrame(moved, frame);
    const hit = after.units.find((u) => u.unitId === victim.unitId)!;
    expect(hit).toMatchObject({ team: 'enemy', alive: false, role: { hp: 0, level: victim.role.level } });
    expect(victim.alive).toBe(true);
    expect(victim.role.hp).toBeGreaterThan(0);
    expect(after.round).toBe(2);
  });
  it('rejects unknown actors, invalid targets, duplicate seats, impossible cells, and oversized streams', () => {
    const { playback } = fixture();
    const malformed = (change: (data: BattlePlayback) => void) => {
      const data = structuredClone(playback);
      change(data);
      expect(validBattlePlayback(data, keys)).toBe(false);
    };
    malformed((v) => { v.initial.units[0].role.characterId = 'missing'; });
    malformed((v) => { v.initial.units[0].unitId = v.initial.units[1].unitId; });
    malformed((v) => { v.initial.units.forEach((u) => { u.team = 'player'; }); });
    malformed((v) => { v.initial.grid.cols = 100000; });
    malformed((v) => { v.initial.turnOrder = []; });
    malformed((v) => { v.frames[0].actor = 'missing'; });
    malformed((v) => { v.frames[0].updates[0].hp = Number.NaN; });
    malformed((v) => { v.frames[0].updates[0].id = 'missing'; });
    malformed((v) => { v.frames[0].path![0].col = -1; });
    malformed((v) => { v.frames = Array(513).fill(v.frames[0]); });
  });
  it('uses the same absolute deadlines after tab suspension and leaves time for the last action', () => {
    const clock = playbackTimeline([{ move: 100, duration: 400 }, { move: 0, duration: 600 }]);
    expect(clock).toEqual([{ start: 750, cast: 850, end: 1250 }, { start: 1250, cast: 1250, end: 2500 }]);
    const long = playbackTimeline(Array(128).fill({ move: 500, duration: 900 }), 46000);
    expect(long.at(-1)?.end).toBe(46000);
    expect(long.every((c, i) => c.start < c.cast && c.cast < c.end && (i === 0 || c.start === long[i - 1].end))).toBe(true);
    expect(long.findIndex((c) => c.end > 44000)).toBeGreaterThan(120);
  });
});
