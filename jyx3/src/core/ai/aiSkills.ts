/**
 * Built-in beginner-friendly Skills for the XiaStart STUDIO AI assistant.
 *
 * Each skill supplies concise domain guidance that is injected into the dynamic system prompt
 * only while that skill is active, keeping default requests compact.
 */

export type AiSkillCategory = 'data' | 'story' | 'scene' | 'vfx' | 'ui';

export interface AiEditorSkill {
  id: string;
  category: AiSkillCategory;
  /** zh-CN label key, translated by the UI layer. */
  title: string;
  /** zh-CN description key, translated by the UI layer. */
  description: string;
  /** zh-CN placeholder key for the chat input when selected. */
  placeholder: string;
  /** zh-CN starter prompt keys. */
  starterPrompts: string[];
  /** Concise instructions injected into the model prompt when active. */
  systemGuidance: string;
  recommendedTools: string[];
}

export const AI_EDITOR_SKILLS: AiEditorSkill[] = [
  {
    id: 'role_tuning',
    category: 'data',
    title: '改角色与数值',
    description: '调整属性、成长、武学、装备与初始队伍',
    placeholder: '例如：把主角初始攻击改为 60，并让他开局自带一门剑法',
    starterPrompts: [
      '把主角的初始生命、内力和攻击各提升 20%',
      '给当前角色添加一门已有武学并配备一把武器',
      '帮我检查队伍角色的数值曲线是否合理',
    ],
    systemGuidance: [
      'Active Skill: Character & Stat Tuning.',
      '- Call get_mod_overview / search_mod / get_entity(kind="character") first to read real IDs.',
      '- Prefer patchCharacter (partial merge) instead of upsertCharacter when editing existing roles so untouched fields are never dropped.',
      '- When assigning skills, weapons, armors, or startingPartyIds, verify every referenced ID exists in the MOD.',
      '- Keep numeric values within valid schema ranges and explain the exact before/after changes.',
    ].join('\n'),
    recommendedTools: ['search_mod', 'get_entity', 'patchCharacter', 'updateStartConfig'],
  },
  {
    id: 'table_edit',
    category: 'data',
    title: '改配置表与自定义表',
    description: '批量调整武学/道具/战斗/商店与自定义表',
    placeholder: '例如：新增一张「门派声望」自定义表，或批量调整丹药价格',
    starterPrompts: [
      '新增一张「任务奖励」自定义配置表并填入 3 行示例数据',
      '把所有回复生命类道具的价格降低 20%',
      '新建一个客栈杂货商店，售卖现有丹药与暗器',
    ],
    systemGuidance: [
      'Active Skill: Config & Custom Table Editing.',
      '- Inspect existing tables via get_mod_overview and get_entity(kind="customTable"|"skill"|"item"|"battle"|"shop").',
      '- Use patchSkill / patchItem / patchBattle / patchShop for targeted edits; use upsertCustomTable / upsertCustomTableRow / deleteCustomTableRow for custom tables.',
      '- Keep enum fields and ref foreign-key column values valid; run validate_mod if uncertain.',
    ].join('\n'),
    recommendedTools: ['get_mod_overview', 'get_entity', 'get_schema', 'apply_mod_patch'],
  },
  {
    id: 'dialogue_event',
    category: 'story',
    title: '改对话与剧情事件',
    description: '查找并改写 EventGraph 与 TS 剧情脚本',
    placeholder: '例如：给当前场景加一个会送银两和触发切磋的 NPC 对话',
    starterPrompts: [
      '搜索现有开场对话，把语气改得更有江湖味',
      '在当前场景新增一个 NPC，对话后给玩家选择领取丹药或切磋',
      '帮我检查当前事件的分支连线有没有断路或未绑定触发器',
    ],
    systemGuidance: [
      'Active Skill: Dialogue & Story Events.',
      '- Dialogue can live in EventGraph (mod.events) OR TypeScript scripts (mod.scripts["events/*"]). Always search_mod first to find the actual source.',
      '- For EventGraph edits, prefer patchEventNode for small text/choice changes, or upsertEvent when rebuilding a graph. Ensure there is a "start" node and every next/choice link points to an existing node in the same event.',
      '- For TypeScript script edits, call read_docs(source="sdk_types", query="StoryContext") first and keep exports intact. Ensure the NPC or trigger eventId matches ("lua:<key>" or event graph id).',
    ].join('\n'),
    recommendedTools: ['search_mod', 'get_entity', 'read_docs', 'apply_mod_patch'],
  },
  {
    id: 'scene_builder',
    category: 'scene',
    title: '智能生成与修改 3D 场景',
    description: '规划布局、摆件、NPC、地形起伏与传送点',
    placeholder: '例如：创建一个竹林小院场景，带凉亭、石路、宝箱和返程传送门',
    starterPrompts: [
      '创建一个带山丘、石板路、凉亭和 NPC 的雪山小院场景',
      '美化当前场景：补充松树、灯笼、石头和可行走区细节',
      '检查当前场景出生点、NPC 和传送门位置有没有重叠或越界',
    ],
    systemGuidance: [
      'Active Skill: 3D Scene Generation & Editing.',
      '- Call list_builtin_assets(category="prefab" or "scene" or "bgm") first to pick real GLB prefabs, scene bases, and music instead of guessing URLs.',
      '- Use right-handed Y-up coordinates in meters within [-groundSize/2, groundSize/2]. Keep spawnPoint clear of props/obstacles.',
      '- Use patchScene (including atmosphere, sceneVfx, walkableArea, bgmId) and applyTerrainStamps (raise/lower/flatten/smooth/paint with grass/dirt/stone/sand/rock/snow) for rich terrain sculpting without hand-writing hundreds of delta keys.',
      '- Ensure portals reference valid targetSceneId values and spawn points are safely inside bounds.',
    ].join('\n'),
    recommendedTools: ['list_builtin_assets', 'get_entity', 'get_schema', 'apply_mod_patch'],
  },
  {
    id: 'vfx_lighting',
    category: 'vfx',
    title: '技能特效与场景光影',
    description: '组合三层 VFX 预制体、调色、光影与天气粒子',
    placeholder: '例如：给一门冰系剑法配上寒霜三层特效，或把场景调成黄昏残阳',
    starterPrompts: [
      '查看内置 VFX 列表，为当前武学组合一套起手+落点+叠加特效',
      '把当前场景的光影调成「月夜竹林」氛围并加上萤火虫粒子',
      '在当前场景香炉/篝火处添加一个循环烟雾发射器 (sceneVfx)',
    ],
    systemGuidance: [
      'Active Skill: Skill VFX & Scene Lighting/Atmosphere.',
      '- For skill VFX: call list_vfx_prefabs first to inspect real built-in/MOD prefab IDs. Combine castVfx + blockVfx + blockVfxAdd layers along with vfxStyle, vfxConfig (primaryColor/secondaryColor/scale/speed/particleCount), ghost shadow trail (isGhostShadowOn/ghostShadowColor), and audio timing.',
      '- Use patchSkill so gameplay stats of the skill stay intact.',
      '- For scene lighting/weather: inspect get_schema(type="SceneAtmosphere") and get_schema(type="SceneVfxEmitter"). Apply atmosphere (sun angle/color, shadows, bloom, fog, exposure, 9 ambient particles) and sceneVfx emitters via patchScene.',
    ].join('\n'),
    recommendedTools: ['list_vfx_prefabs', 'list_builtin_assets', 'get_schema', 'apply_mod_patch'],
  },
  {
    id: 'ui_builder',
    category: 'ui',
    title: '创建与修改游戏 UI',
    description: '改术语/设置项、扩展 HUD 或新建自定义面板',
    placeholder: '例如：做一个「江湖图鉴」自定义面板，并在主界面加一个快捷按钮',
    starterPrompts: [
      '创建一个「今日目标」弹窗面板，并在探索主界面右下角加一个按钮打开它',
      '把游戏里的「银两」显示文案统一改成「铜钱」',
      '在设置界面新增一个「开启战斗简报」开关供脚本读取',
    ],
    systemGuidance: [
      'Active Skill: Game UI Creation & Modification.',
      '- Pick the lightest layer first:',
      '  1) Copy/term renames -> updateUiTerms.',
      '  2) Mod settings options -> updateSettings.',
      '  3) HUD / role panel / battle / bag / shop / title extensions -> ui.* hooks (call read_docs source="sdk_types" query="ui.").',
      '  4) New full popups/panels (codex, alchemy, gacha, quests) -> sdk.ui.panel(panelId, render) + CustomPanelSpec widgets (banner/stats/progress/text/cards/cardDraft/list/actions/columns/divider/grid/layer) + sdk.api.register(...) + entry button in ui.getMainHudExtra.',
      '- When writing TypeScript UI scripts, ALWAYS import and register them in scripts/index.ts so they execute at runtime.',
      '- Keep UI syntax valid TypeScript; apply_mod_patch syntax-checks setScript code with sucrase.',
    ].join('\n'),
    recommendedTools: ['read_docs', 'get_entity', 'apply_mod_patch'],
  },
];

export function getAiEditorSkillById(id?: string | null): AiEditorSkill | undefined {
  if (!id) return undefined;
  return AI_EDITOR_SKILLS.find((s) => s.id === id);
}
