// @mod-owned
import type { BattlePlayback, StoryContext } from 'jyx3';

export async function run(ctx: StoryContext): Promise<void> {
  const duel = await ctx.callApi<{ round: number; playback: BattlePlayback; replayId: string } | null>('JhReplay');
  if (!duel?.playback) return;
  const enemies = duel.playback.initial.units.filter((u) => u.team === 'enemy')
    .map((u) => ({ characterId: u.role.characterId }));
  const outcome = await ctx.tryBattleWithConfigEx({
    name: '江湖棋局 · 第 ' + duel.round + ' 轮',
    mapScene: 'scene_start', canRetreat: false, music: 5, exp: 0, enemies,
    playback: duel.playback,
  });
  if (outcome === duel.playback.outcome) ctx.setFlag('jh_replay_done', duel.replayId);
}
