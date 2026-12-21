// Server-only driver. Import the same pure tactical rules as the renderer, never execute
// player-provided scripts, units or stat blocks on the authority.
import {
  advanceTurn, applyStartOfTurnPoisonHurt, computeBestAIAction, createBattleState,
  executeDepoisonAction, executeHealAction, executeMove, executeRest, executeSkill,
  executeUsePoison, getActiveUnit, type ActionResult, type BattleState, type GridCoord,
} from '../../src/core/battle/battleEngine';
import { createRoleInstance, getEffectiveStats } from '../../src/core/rpg/roleLogic';
import { createMarket, randomFor } from './market';
import { STAR_GAINS, MAX_STARS, type Fighter, type TeamMember } from '../../builtin-mods/jianghu-auto-chess/scripts/shared/market';
import { setModRulesSource } from '../../src/core/rules/modRules';
import type { BattlePlayback } from '../../src/sdk/story';
import type { BattleDef, ModPackage } from '../../src/core/schema/modSchema';

type Progress = { team: Fighter[] };

export function createTactics(mod: ModPackage) {
  const market = createMarket(mod);
  const characters = new Map(mod.characters.map(c => [c.id, c]));
  const items = new Map(mod.items.map(i => [i.id, i]));
  const bookSkills = new Set(mod.items.filter(i => i.type === 'manual').map(i => i.teachesSkillId));
  for (const id of market.ids) {
    const def = characters.get(id)!;
    if (def.level !== 1 || def.exp !== 0 || def.weaponId || def.armorId ||
      !def.skills.length || def.skills.some(s => s.level !== 1 || ('exp' in s && s.exp !== 0) ||
        bookSkills.has(s.skillId) || !mod.skills.some(d => d.id === s.skillId))) {
      throw new Error('Invalid starting character ' + id);
    }
  }

  setModRulesSource(() => mod.rules);

  // Always derive from immutable level-one definitions, never an injured unit
  // from a previous battle. Star growth is independent of the RPG level curve.
  function party(p: Progress) {
    return p.team.map(({ characterId, stars, weaponId, manualId, manualLevel }) => {
      const role = createRoleInstance(characters.get(characterId)!);
      if (!Number.isInteger(stars) || stars < 1 || stars > MAX_STARS) throw new Error('Invalid star count');
      for (const gain of STAR_GAINS.slice(0, stars - 1)) {
        role.maxHp += gain.hp;
        role.maxMp += gain.mp;
        role.attack += gain.attack;
        role.defence += gain.defence;
        role.qinggong += gain.qinggong;
        for (const stat of ['quanzhang', 'yujian', 'shuadao', 'qimen', 'anqi'] as const) role[stat] += gain.proficiency;
      }
      role.hp = role.maxHp;
      role.mp = role.maxMp;
      for (const skill of role.skills) skill.level += stars - 1;
      role.weaponId = weaponId;
      if (manualId) {
        const book = items.get(manualId)!;
        role.skills.push({ skillId: book.teachesSkillId!, level: manualLevel ?? 1, exp: 0 });
        role.attack += book.attack;
        role.defence += book.defence;
        role.qinggong += book.qinggong;
      }
      return role;
    });
  }

  function describe(p: Progress): TeamMember[] {
    return party(p).map((role, i) => {
      const { attack, defence, qinggong, maxHp, maxMp } = getEffectiveStats(role, items);
      return { ...p.team[i], attack, defence, qinggong, maxHp, maxMp };
    });
  }

  function fight(left: Progress, right: Progress, seed: number) {
    const rng = randomFor(seed);
    const def: BattleDef = {
      id: 'pvp', name: '江湖棋局', sceneId: mod.startSceneId,
      maxPartySize: 4, canRetreat: false, bgmId: '5',
      // Supply both rosters before initiative is sorted. Equipment and stars
      // affect the first actor as well as all subsequent rounds.
      enemies: party(right).map(role => ({ characterId: role.characterId, role: { ...role } })),
      rewardItems: [], rewardExp: 0, rewardSilver: 0,
    };
    let state = createBattleState(def, party(left), mod);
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
  return { market, party, describe, fight };
}
