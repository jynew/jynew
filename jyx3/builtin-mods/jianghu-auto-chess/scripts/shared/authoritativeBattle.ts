// @mod-owned
import type { BattlePlayback } from 'jyx3';
import type { Income, MarketView } from './market';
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
  gold?: number;
  missed: number;
  outRound?: number;
  exit?: 'idle' | 'forfeit' | 'defeat';
}
export interface Battle extends MarketView {
  round: number;
  roundId: string;
  resolvedAt: number;
  winnerId: string | null;
  reason?: string;
  players: Standing[];
  submittedCount: number;
  requiredCount: number;
  locked: 'player' | 'auto' | null;
  acknowledged: boolean;
  missedLimit: number;
  result: null | Income & {
    outcome: 'victory' | 'defeat' | 'bye';
    opponentId: string | null;
    damage: number;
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

export async function fetchPlayback(mp: Session, s: Snapshot) {
  const round = s.battle?.result?.replayRound ?? s.battle?.round;
  const replayId = s.battle?.result?.replayId;
  const data = await mp.request<{ roomId: string; round: number; replayId: string; playback: BattlePlayback }>(
    'battle/replay', { round, replayId });
  if (data.roomId !== s.room.id || data.round !== round || data.replayId !== replayId ||
    data.playback?.outcome !== s.battle?.result?.outcome || !data.playback?.frames?.length) throw new Error('wrong-replay');
  return data.playback;
}
