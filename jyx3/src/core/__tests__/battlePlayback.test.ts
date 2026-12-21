import { afterEach, describe, expect, it, vi } from 'vitest';
import { readBuiltinProject } from '../../../scripts/builtinModProjects';
import { createTactics } from '../../../scripts/auto-chess/tactics';
import { useGameStore } from '../../store/gameStore';
import { TEST_MOD } from './fixtures/testModFixture';
import { createBattleState } from '../battle/battleEngine';
import { applyPlaybackFrame, movePlaybackActor, parseBattlePlayback, playbackTimeline, scalePlaybackTiming, validBattlePlayback } from '../battle/battlePlayback';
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

const store = () => useGameStore.getState();

describe('battle playback in the game store', () => {
  afterEach(() => store().exitToStore());
  async function play(elapsedMs = 0) {
    const { playback, victim } = fixture();
    const mod = structuredClone(TEST_MOD);
    for (const scene of mod.scenes) scene.triggers = [];
    mod.scripts = {
      index: `import { defineMod } from 'jyx3';
        export default defineMod(sdk => { sdk.api.register('watch', () => sdk.ui.runEvent('events/replay')); });`,
      'events/replay': `export async function run(ctx) {
        const outcome = await ctx.tryBattleWithConfigEx({
          enemies: [{characterId: ${JSON.stringify(victim.role.characterId)}}],
          playback: ${JSON.stringify({ ...playback, speed: 4, elapsedMs })},
        });
        ctx.setFlag('seen', outcome);
      }`,
    };
    store().setActiveMod(mod);
    store().startNewGame();
    await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
    useGameStore.setState({ battleSpeed: 1 });
    const silver = store().runtime!.silver;
    const played = store().invokeCustomLuaApi('watch', []);
    return { played, silver };
  }

  it('restores the original speed and releases the story on interruption', async () => {
    const { played } = await play();
    await vi.waitFor(() => expect(store().battle?.recorded).toBe(true));
    expect(store().battleSpeed).toBe(4);
    store().toggleAutoBattle();
    store().setBattleSpeed(2);
    expect(store().autoBattle).toBe(true);
    expect(store().battleSpeed).toBe(4);
    store().exitToStore();
    expect(store().battleSpeed).toBe(1);
    expect(store().battle).toBeNull();
    await played;
    expect(store().pendingVfx).toBeNull();
  });

  it('skips expired hits while returning the server outcome without paying campaign rewards', async () => {
    const { played, silver } = await play(60000);
    await played;
    expect(store().runtime!.flags.seen).toBe('victory');
    expect(store().runtime!.silver).toBe(silver);
    expect(store().pendingVfx).toBeNull();
    expect(store().battleResultSummary).toBeNull();
    expect(store().battle).toBeNull();
    expect(store().battleSpeed).toBe(1);
  });
});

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
    malformed((v) => { Object.assign(v.initial.units[0], { alive: null }); });
    malformed((v) => { v.initial.units[0].role.maxHp = 0; });
    malformed((v) => { v.initial.units[0].role.maxMp = -1; });
    malformed((v) => { v.initial.units[0].role.skills = [{ skillId: '', level: 0, exp: 0 }]; });
    malformed((v) => { Object.assign(v.frames[0], { popups: [{ col: 2, row: 2, text: '5', tone: 'bad' }] }); });
    malformed((v) => { v.initial.turnOrder = []; });
    malformed((v) => { v.frames[0].actor = 'missing'; });
    malformed((v) => { v.frames[0].updates[0].hp = Number.NaN; });
    malformed((v) => { v.frames[0].updates[0].id = 'missing'; });
    malformed((v) => { v.frames[0].path![0].col = -1; });
    malformed((v) => { v.frames = Array(513).fill(v.frames[0]); });
  });
  it('accepts real tactical replays and drops foreign fields and mutable references', () => {
    const mod = readBuiltinProject('autochess');
    const engine = createTactics(mod);
    const stats = { team: [{ characterId: 'guo_jing', stars: 2, weaponId: '109', manualId: '79', manualLevel: 1 }] };
    const report = engine.fight(stats, stats, 1037).playback;
    expect(report.frames.some(frame => frame.cast)).toBe(true);
    Object.assign(report.initial.units[0], { tags: { extra: 1 }, sessionId: 'untrusted' });
    const parsed = parseBattlePlayback(report, new Set(mod.characters.map(c => c.id)));
    expect(parsed).not.toBeNull();
    const unit = parsed!.initial.units[0];
    expect(unit).not.toHaveProperty('sessionId');
    expect(unit).not.toHaveProperty('tags');
    report.initial.units[0].role.hp = 0;
    report.initial.turnOrder.length = 0;
    report.frames[0].updates.length = 0;
    expect(unit.role.hp).toBeGreaterThan(0);
    expect(parsed!.initial.turnOrder.length).toBeGreaterThan(0);
    expect(parsed!.frames[0].updates).not.toBe(report.frames[0].updates);
  });

  it('does not let a hit or popup outlive a compressed or late cast', () => {
    const normal = { durationMs: 900, behitDelayMs: 700, skillNameDelayMs: 190, speedFactor: 0.5 };
    const scaled = scalePlaybackTiming(normal, 0.25, 60);
    expect(scaled).toEqual({ durationMs: 165, behitDelayMs: 115, skillNameDelayMs: 0, speedFactor: 0.125 });
    expect(scalePlaybackTiming(normal, 0.25, 250).behitDelayMs).toEqual(0);
  });

  it('uses the same absolute deadlines after tab suspension and leaves time for the last action', () => {
    const clock = playbackTimeline([{ move: 100, duration: 400 }, { move: 0, duration: 600 }]);
    expect(clock).toEqual([{ scale: 1, start: 750, cast: 850, end: 1250 }, { scale: 1, start: 1250, cast: 1250, end: 2500 }]);
    const long = playbackTimeline(Array(128).fill({ move: 500, duration: 900 }), 46000);
    expect(long.at(-1)?.end).toBe(46000);
    expect(long.every((c, i) => c.start < c.cast && c.cast < c.end && (i === 0 || c.start === long[i - 1].end))).toBe(true);
    expect(long.findIndex((c) => c.end > 44000)).toBeGreaterThan(120);
  });
});
