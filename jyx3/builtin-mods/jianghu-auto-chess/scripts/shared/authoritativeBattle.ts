// @mod-owned
import type { BattlePlayback, Jyx3Sdk } from 'jyx3';
import type { MultiplayerSession, SessionSnapshot } from './multiplayerSession';

export interface Standing {
  id: string;
  displayName: string;
  hp: number;
  maxHp: number;
  alive: boolean;
  wins: number;
  losses: number;
  streak: number;
  gold: number;
  missed: number;
  outRound?: number;
  exit?: 'idle' | 'forfeit' | 'defeat';
}
export interface Battle {
  round: number;
  roundId: string;
  resolvedAt: number;
  winnerId: string | null;
  reason?: string;
  players: Standing[];
  submittedCount: number;
  requiredCount: number;
  locked: 'player' | 'auto' | null;
  acknowledged: string | null;
  missedLimit: number;
  trained: Record<string, number>;
  boons: { attack: number; defence: number; hp: number };
  result: null | {
    outcome: 'victory' | 'defeat' | 'bye';
    opponentId: string | null;
    damage: number;
    rewardGold: number;
    replayId?: string;
    replayRound?: number;
    replayAt?: number;
    capped?: boolean;
  };
}
export type Snapshot = SessionSnapshot<Battle>;
export type Session = MultiplayerSession<Battle>;
export const me = (s: Snapshot) => s.battle?.players.find((p) => p.id === s.playerId);
export const opponent = (s: Snapshot) => s.battle?.players.find((p) => p.id === s.battle?.result?.opponentId);
export const remaining = (mp: Session, s: Snapshot) => Math.max(0, Math.ceil((s.deadline - mp.serverTime()) / 1000));

// The server resolves a duel once. Peers poll independently, so starting immediately on
// receipt could put one whole action between their views. Allow a normal polling cycle
// for both to fetch the log, then use the same origin even when a tab wakes up late.
export function playbackTiming(resolvedAt: number, serverTime: number, finished: boolean) {
  const offset = serverTime - resolvedAt - 1800;
  return {
    waitMs: Math.max(0, Math.min(1800, -offset)),
    // A player returning to an already archived final can still watch it from the start.
    elapsedMs: finished && offset > 10000 ? 0 : Math.max(0, offset),
  };
}

// A projection of server-owned upgrades for the party sheet only. Never send these stats upstream.
export function showRoster(sdk: Jyx3Sdk, b: Battle) {
  for (const role of sdk.state.getParty()) {
    const def = sdk.data.characters[role.characterId];
    if (!def) continue;
    const n = b.trained[role.characterId] || 0;
    const maxHp = def.maxHp + (n + b.boons.hp) * 18;
    const attack = def.attack + n * 4 + b.boons.attack * 5;
    const defence = def.defence + n * 2 + b.boons.defence * 6;
    if (role.attack === attack && role.defence === defence && role.maxHp === maxHp && role.hp === maxHp && role.level === def.level + n) continue;
    sdk.state.updateRole(role.characterId, { level: def.level + n, attack, defence, maxHp, hp: maxHp });
  }
}

export async function fetchPlayback(mp: Session, s: Snapshot) {
  const round = s.battle?.result?.replayRound ?? s.battle?.round;
  const replayId = s.battle?.result?.replayId;
  const data = await mp.request<{ roomId: string; round: number; replayId: string; playback: BattlePlayback }>(
    'battle/replay', { round, replayId });
  if (data.roomId !== s.room.id || data.round !== round || data.replayId !== replayId ||
    data.playback?.outcome !== s.battle?.result?.outcome || !data.playback?.frames?.length) throw new Error('wrong-replay');
  return data.playback;
}
