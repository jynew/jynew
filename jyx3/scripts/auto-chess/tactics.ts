// Server-only driver. Import the same pure tactical rules as the renderer, never execute
// player-provided scripts, units or stat blocks on the authority.
import {
  advanceTurn, applyStartOfTurnPoisonHurt, computeBestAIAction, createBattleState,
  executeDepoisonAction, executeHealAction, executeMove, executeRest, executeSkill,
  executeUsePoison, getActiveUnit, type ActionResult, type BattleState, type GridCoord,
} from '../../src/core/battle/battleEngine';
import { createRoleInstance } from '../../src/core/rpg/roleLogic';
import { setModRulesSource } from '../../src/core/rules/modRules';
import type { BattlePlayback } from '../../src/sdk/story';
import type { BattleDef, ModPackage } from '../../src/core/schema/modSchema';

type Progress = {
  trained: Record<string, number>;
  boons: { hp: number; attack: number; defence: number };
};

function randomFor(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let z = Math.imul(x ^ (x >>> 15), x | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTactics(mod: ModPackage) {
  setModRulesSource(() => mod.rules);
  const ids = [...new Set([mod.protagonistId, ...mod.startingPartyIds])];
  const templates = ids.map((id) => {
    const def = mod.characters.find((c) => c.id === id);
    if (!def) throw new Error('Invalid starting character ' + id);
    return def;
  });
  function party(p: Progress) {
    return templates.map((character) => {
      const role = createRoleInstance(character);
      const n = p.trained[character.id] ?? 0;
      role.level += n;
      role.attack += n * 4 + p.boons.attack * 5;
      role.defence += n * 2 + p.boons.defence * 6;
      role.maxHp += (n + p.boons.hp) * 18;
      role.hp = role.maxHp;
      return role;
    });
  }

  function fight(left: Progress, right: Progress, seed: number) {
    const rng = randomFor(seed);
    const def: BattleDef = {
      id: 'pvp', name: '江湖棋局', sceneId: mod.startSceneId,
      maxPartySize: ids.length, canRetreat: false, bgmId: '5',
      enemies: ids.map((characterId) => ({ characterId })),
      rewardItems: [], rewardExp: 0, rewardSilver: 0,
    };
    let state = createBattleState(def, party(left), mod);
    // Use identical RoleInstance creation for both teams, including skills and equipment.
    const away = party(right);
    let i = 0;
    for (const u of state.units) {
      if (u.team === 'enemy') u.role = away[i++];
    }
    const initial = structuredClone({ grid: state.grid, units: state.units, turnOrder: state.turnOrder });
    const frames: BattlePlayback['frames'] = [];
    let prior = structuredClone(state.units);
    function record(s: BattleState, actor: string, action?: ActionResult, path?: GridCoord[]) {
      const updates = s.units.flatMap((u, j) => {
        const p = prior[j];
        const { hp, mp, tili } = u.role;
        if (p.col === u.col && p.row === u.row && p.facingRotY === u.facingRotY &&
            p.alive === u.alive && p.role.hp === hp && p.role.mp === mp && p.role.tili === tili) return [];
        return [{ id: u.unitId, col: u.col, row: u.row, facing: u.facingRotY, hp, mp, tili, alive: u.alive }];
      });
      // Replace wall-clock popup ids so the same input always produces the same replay.
      const popups = s.lastPopups.map((p, j) => ({ ...p, id: 'frame-' + frames.length + '-' + j }));
      const cast = action?.castVfx;
      frames.push({ round: s.round, actor, updates, popups, ...(path?.length ? { path } : {}),
        ...(cast ? { cast: { skillId: cast.skillId, style: cast.style, from: cast.from, cells: cast.cells } } : {}) });
      prior = s.units;
    }
    // Bound even an all-heal / no-path stalemate. No client ACK is required to finish a duel.
    for (let step = 0; step < 96 && state.status === 'ongoing'; ++step) {
      const unit = getActiveUnit(state);
      if (!unit) break;
      const actor = unit.unitId;
      const start = applyStartOfTurnPoisonHurt(state);
      state = start.state;
      if (start.triggered) record(state, actor);
      if (state.status !== 'ongoing') break;
      if (!start.skipTurn && getActiveUnit(state)?.alive) {
        const decision = computeBestAIAction(state, actor, mod);
        const move = decision.moveTo && executeMove(state, actor, decision.moveTo, mod);
        if (move?.ok) state = move.state;
        let action: ActionResult | undefined;
        const pos = decision.targetPos;
        if (pos && decision.skillId) action = executeSkill(state, actor, decision.skillId, pos, mod, rng);
        else if (pos && decision.actionKind === 'heal') action = executeHealAction(state, actor, pos, mod, rng);
        else if (pos && decision.actionKind === 'depoison') action = executeDepoisonAction(state, actor, pos, rng);
        else if (pos && decision.actionKind === 'use_poison') action = executeUsePoison(state, actor, pos);
        if (!action?.ok) action = executeRest(state, actor, mod, rng);
        state = action.state;
        record(state, actor, action, move?.path);
        if (action.extraCast && state.status === 'ongoing') {
          const extra = executeSkill(state, actor, action.extraCast.skillId, action.extraCast.targetPos, mod, rng, true);
          if (extra.ok) {
            state = extra.state;
            record(state, actor, extra);
          }
        }
      }
      state = advanceTurn(state, mod);
    }
    const remaining = (team: 'player' | 'enemy') => state.units
      .filter((u) => u.alive && u.team === team).reduce((sum, u) => sum + u.role.hp / u.role.maxHp, 0);
    const diff = remaining('player') - remaining('enemy');
    const leftWon = state.status === 'victory' ||
      (state.status === 'ongoing' && (diff > 0 || (diff === 0 && rng() < 0.5)));
    const survivors = state.units.filter((u) => u.alive && u.team === (leftWon ? 'player' : 'enemy')).length;
    const playback: BattlePlayback = { initial, frames, outcome: leftWon ? 'victory' : 'defeat' };
    return { leftWon, survivors, playback, capped: state.status === 'ongoing' };
  }
  return { ids, party, fight };
}
