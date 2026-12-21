import type { StoryContext } from 'jyx3';

// 开场示例脚本 (在 NPC / 触发器中绑定为 events/welcome#run)
export async function run(ctx: StoryContext): Promise<void> {
  const visited = ctx.getFlagInt('welcome_done');
  if (visited === 0) {
    await ctx.talk(0, '少侠，这里是江湖棋局的落脚处。大厅可创建或加入二至八人的房间，入局后会以现有战棋方式自动交锋。', 'talkname0', 1);
    await ctx.talk(0, '每轮可花银两修炼侠客，战后再选一项奖励。暂时断线也无妨，返回联机大厅，点“重回棋局”便能继续。', 'talkname0', 1);
    ctx.setFlagInt('welcome_done', 1);
  } else {
    await ctx.talk(0, '少侠可曾准备好闯荡武林？标题界面的联机大厅随时可以回来。', 'talkname0', 1);
  }
}
