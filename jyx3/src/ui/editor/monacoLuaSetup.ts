import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { JYX_LUA_API_GLOBALS, LUA_KEYWORDS } from '../../core/events/luaHighlight';
import { CORE_HOOK_MAP, CORE_HOOK_SPECS } from '../../core/extensions/coreHookRegistry';
import {
  getDynamicModLuaApi,
  getDynamicModLuaApis,
  hasDynamicModLuaApi,
  setDynamicModLuaApis,
} from './monacoDynamicApiRegistry';

export const JYX_LUA_LANG_ID = 'jyx-lua';
export const JYX_VSCODE_THEME_ID = 'jyx-vscode-dark';
export { getDynamicModLuaApis, setDynamicModLuaApis };

interface JyxApiDoc {
  signature: string;
  params: string[];
  detail: string;
  doc: string;
  snippet: string;
  isNamespace?: boolean;
}

const JYX_API_DOCS: Record<string, JyxApiDoc> = {
  Talk: {
    signature: 'Talk(roleId, text, talkName, type)',
    params: ['roleId: number', 'text: string', 'talkName: string', 'type: number'],
    detail: '人物对话弹窗',
    doc: '弹出带立绘的剧情对话。\n\n- `roleId`: 角色 ID（`0` 为主角）\n- `text`: 对话内容（支持 `<color=orange>...</color>` 富文本）\n- `talkName`: 对话框名称键（如 `"talkname0"`）\n- `type`: 对话框样式/朝向（`0` 左 / `1` 右）',
    snippet: 'Talk(${1:0}, "${2:少侠远道而来，且听老朽一言。}", "${3:talkname0}", ${4:1})',
  },
  ShowSelectPanel: {
    signature: 'ShowSelectPanel(roleId, prompt, options) -> number',
    params: ['roleId: number', 'prompt: string', 'options: string[]'],
    detail: '多选分支弹窗（返回 1-based 序号）',
    doc: '向玩家展示多选项对话框，返回选中项的 1-based 索引（`1`, `2`, `3`...）。',
    snippet: 'ShowSelectPanel(${1:0}, "${2:少侠欲往何处？}", { "${3:选项一}", "${4:选项二}" })',
  },
  ShowYesOrNoSelectPanel: {
    signature: 'ShowYesOrNoSelectPanel(msg) -> boolean',
    params: ['msg: string'],
    detail: '是否抉择弹窗',
    doc: '弹出「是 / 否」抉择框，玩家选择「是」返回 `true`，否则返回 `false`。',
    snippet: 'ShowYesOrNoSelectPanel("${1:是否接受委托？}")',
  },
  ShowMessage: {
    signature: 'ShowMessage(msg)',
    params: ['msg: string'],
    detail: '系统提示弹窗',
    doc: '弹出阻塞式系统提示消息框。',
    snippet: 'ShowMessage("${1:系统提示}")',
  },
  ShowToast: {
    signature: 'ShowToast(msg)',
    params: ['msg: string'],
    detail: '顶部轻量提示',
    doc: '在屏幕上方显示非阻塞轻量提示条。',
    snippet: 'ShowToast("${1:获得线索}")',
  },
  AskBattle: {
    signature: 'AskBattle() -> boolean',
    params: [],
    detail: '询问是否切磋战斗',
    doc: '询问玩家是否进入战斗，确认返回 `true`。',
    snippet: 'AskBattle()',
  },
  AskJoin: {
    signature: 'AskJoin() -> boolean',
    params: [],
    detail: '询问是否邀请入队',
    doc: '询问玩家是否邀请当前角色加入队伍。',
    snippet: 'AskJoin()',
  },
  AskRest: {
    signature: 'AskRest() -> boolean',
    params: [],
    detail: '询问是否休息回满',
    doc: '询问玩家是否原地休息以恢复全体血内。',
    snippet: 'AskRest()',
  },
  TryBattle: {
    signature: 'TryBattle(battleId) -> boolean',
    params: ['battleId: number'],
    detail: '触发指定战棋战斗',
    doc: '启动 `data/battles.json` 中对应 `id` 的 3D 战棋战斗，胜利返回 `true`，败北/撤退返回 `false`。',
    snippet: 'TryBattle(${1:1})',
  },
  TryBattleWithConfig: {
    signature: 'TryBattleWithConfig(cfg) -> boolean',
    params: ['cfg: table'],
    detail: '动态配置战棋战斗',
    doc: '按自定义配置表 `{ mapScene, enemies, music, exp }` 动态触发一场战棋战斗。',
    snippet: 'TryBattleWithConfig({ mapScene = "${1:Jyx2Battle_0}", enemies = { { characterId = "${2:1}" } }, exp = ${3:400} })',
  },
  AddItem: {
    signature: 'AddItem(itemId, count)',
    params: ['itemId: number', 'count: number'],
    detail: '增减背包道具并提示',
    doc: '获得（正数）或扣除（负数）指定 ID 道具，并弹出提示。',
    snippet: 'AddItem(${1:1}, ${2:1})',
  },
  AddItemWithoutHint: {
    signature: 'AddItemWithoutHint(itemId, count)',
    params: ['itemId: number', 'count: number'],
    detail: '静默增减背包道具',
    doc: '静默获得或扣除指定 ID 道具，不弹出提示。',
    snippet: 'AddItemWithoutHint(${1:1}, ${2:1})',
  },
  HaveItem: {
    signature: 'HaveItem(itemId) -> boolean',
    params: ['itemId: number'],
    detail: '检查背包是否拥有道具',
    doc: '若主角背包中持有至少 1 个指定道具则返回 `true`。',
    snippet: 'HaveItem(${1:1})',
  },
  UseItem: {
    signature: 'UseItem(itemId) -> boolean',
    params: ['itemId: number'],
    detail: '判断当前使用物品是否匹配',
    doc: '在「对 NPC/机关使用物品」事件中判断玩家提交的道具 ID 是否匹配。',
    snippet: 'UseItem(${1:0})',
  },
  Join: {
    signature: 'Join(roleId)',
    params: ['roleId: number'],
    detail: '角色入队',
    doc: '将指定 ID 的角色加入当前队伍。',
    snippet: 'Join(${1:1})',
  },
  Leave: {
    signature: 'Leave(roleId)',
    params: ['roleId: number'],
    detail: '角色离队',
    doc: '将指定 ID 的角色移出当前队伍。',
    snippet: 'Leave(${1:1})',
  },
  InTeam: {
    signature: 'InTeam(roleId) -> boolean',
    params: ['roleId: number'],
    detail: '检查角色是否在队伍中',
    doc: '若指定角色当前在队伍中则返回 `true`。',
    snippet: 'InTeam(${1:1})',
  },
  Rest: {
    signature: 'Rest()',
    params: [],
    detail: '全队恢复血内体力',
    doc: '恢复队伍中全部角色的生命、内力与状态。',
    snippet: 'Rest()',
  },
  SetFlag: {
    signature: 'SetFlag(key, value)',
    params: ['key: string', 'value: string'],
    detail: '设置全局剧情标记（字符串）',
    doc: '将全局存档 Flag 设为字符串值。',
    snippet: 'SetFlag("${1:quest_flag}", "${2:1}")',
  },
  GetFlag: {
    signature: 'GetFlag(key) -> string',
    params: ['key: string'],
    detail: '读取全局剧情标记（字符串）',
    doc: '读取全局存档 Flag 字符串值，不存在时返回空字符串。',
    snippet: 'GetFlag("${1:quest_flag}")',
  },
  SetFlagInt: {
    signature: 'SetFlagInt(key, value)',
    params: ['key: string', 'value: number'],
    detail: '设置全局剧情整数标记',
    doc: '将全局存档整数 Flag 设为指定数值。',
    snippet: 'SetFlagInt("${1:quest_step}", ${2:1})',
  },
  GetFlagInt: {
    signature: 'GetFlagInt(key) -> number',
    params: ['key: string'],
    detail: '读取全局剧情整数标记',
    doc: '读取全局存档整数 Flag，未设置时返回 `0`。',
    snippet: 'GetFlagInt("${1:quest_step}")',
  },
  DarkScence: {
    signature: 'DarkScence()',
    params: [],
    detail: '过场画面渐黑',
    doc: '将屏幕渐暗至黑屏，常配合 `jyx2_Wait` 与 `LightScence()` 演出时间流逝或场景切换。',
    snippet: 'DarkScence()',
  },
  LightScence: {
    signature: 'LightScence()',
    params: [],
    detail: '过场画面恢复明亮',
    doc: '将黑屏渐亮恢复正常画面。',
    snippet: 'LightScence()',
  },
  OpenScene: {
    signature: 'OpenScene(sceneId)',
    params: ['sceneId: number | string'],
    detail: '切换至指定场景',
    doc: '将主角传送至目标 3D 场景。',
    snippet: 'OpenScene(${1:0})',
  },
  PlayMusic: {
    signature: 'PlayMusic(musicId)',
    params: ['musicId: number | string'],
    detail: '播放背景音乐',
    doc: '切换当前场景播放的 BGM 曲目。',
    snippet: 'PlayMusic(${1:1})',
  },
  PlayWave: {
    signature: 'PlayWave(waveId)',
    params: ['waveId: number | string'],
    detail: '播放音效',
    doc: '播放一次指定编号的音效文件。',
    snippet: 'PlayWave(${1:1})',
  },
  ModifyEvent: {
    signature: 'ModifyEvent(sceneId, eventIdx, canWalk, visible, interactiveId, useItemId, enterId, ...)',
    params: [
      'sceneId: number (-2=当前)',
      'eventIdx: number (-2=当前)',
      'canWalk: number',
      'visible: number',
      'interactiveId: number',
      'useItemId: number',
      'enterId: number',
    ],
    detail: '动态修改场景事件绑定参数',
    doc: 'JYX2 原版兼容接口：`-2` 表示保持原值不变，`-1` 表示清空事件绑定。常用于任务推进后替换 NPC 对话脚本。',
    snippet: 'ModifyEvent(${1:-2}, ${2:-2}, -2, -2, ${3:-1}, ${4:-1}, ${5:-1}, -2, -2, -2, -2, -2, -2)',
  },
  jyx2_ReplaceSceneObject: {
    signature: 'jyx2_ReplaceSceneObject(sceneId, nodePath, visibleFlag)',
    params: ['sceneId: string (""=当前)', 'nodePath: string', 'visibleFlag: "0" | "1"'],
    detail: '控制 3D 场景节点显隐/替换',
    doc: '实时控制场景中指定路径节点显示（`"1"`）或隐藏（`"0"`），例如开门、出现墓碑或移走障碍。',
    snippet: 'jyx2_ReplaceSceneObject("${1:}", "${2:Level/Dynamic/Gate}", "${3:0}")',
  },
  jyx2_Wait: {
    signature: 'jyx2_Wait(seconds)',
    params: ['seconds: number'],
    detail: '暂停演出等待指定秒数',
    doc: '阻塞脚本协程等待指定秒数（支持小数如 `0.5`）。',
    snippet: 'jyx2_Wait(${1:0.5})',
  },
  jyx2_PlayTimelineSimple: {
    signature: 'jyx2_PlayTimelineSimple(name, hidePlayer, roleId?)',
    params: ['name: string', 'hidePlayer: boolean', 'roleId?: number'],
    detail: '播放过场演出 Timeline',
    doc: '触发场景内的过场动画演出。',
    snippet: 'jyx2_PlayTimelineSimple("${1:[Timeline]1_埋葬}", ${2:true})',
  },
  jyx2_MovePlayer: {
    signature: 'jyx2_MovePlayer(targetNode, parentNode?)',
    params: ['targetNode: string', 'parentNode?: string'],
    detail: '脚本控制主角自动寻路移动',
    doc: '令主角自动移动至场景中指定标记节点位置。',
    snippet: 'jyx2_MovePlayer("${1:TargetNode}", "${2:}")',
  },
  jyx2_CameraFollow: {
    signature: 'jyx2_CameraFollow(objPath)',
    params: ['objPath: string'],
    detail: '镜头跟随指定场景对象',
    doc: '将 3D 镜头焦点平滑切换至指定场景节点。',
    snippet: 'jyx2_CameraFollow("${1:Level/NPC/Elder}")',
  },
  jyx2_CameraFollowPlayer: {
    signature: 'jyx2_CameraFollowPlayer()',
    params: [],
    detail: '恢复镜头跟随主角',
    doc: '结束过场镜头锁定，恢复默认主角跟随视角。',
    snippet: 'jyx2_CameraFollowPlayer()',
  },
  scene_api: {
    signature: 'scene_api',
    params: [],
    detail: 'JYX3 扩展场景脚本命名空间',
    doc: '提供 `scene_api.SetActive(path, visible)`、`scene_api.BindEvent(...)`、`scene_api.CallOnce(key, fn)` 等现代场景扩展方法。',
    snippet: 'scene_api.SetActive("${1:Level/Dynamic/Obj}", ${2:true})',
    isNamespace: true,
  },
  jyx3: {
    signature: 'jyx3',
    params: [],
    detail: 'JYX3 MOD 核心扩展与自定义 Lua API SDK',
    doc: '沙盒化核心扩展命名空间：\n- `jyx3.hook(name, fn, opts)`：覆写/拦截 RPG、战棋、剧情桥接、生命周期、UI 逻辑\n- `jyx3.on(event, fn, opts)`：监听游戏与战斗事件\n- `jyx3.api.register(name, fn, meta)`：向剧情脚本注册新的全局 Lua API（支持异步协程）\n- `jyx3.state.*` / `jyx3.battle.*` / `jyx3.data.*` / `jyx3.storage.*` / `jyx3.console.*`',
    snippet: 'jyx3.',
    isNamespace: true,
  },
};

interface MemberDoc {
  label: string;
  snippet: string;
  detail: string;
  doc?: string;
  kind?: 'method' | 'property' | 'module';
}

const JYX3_SDK_MEMBERS: Record<string, MemberDoc[]> = {
  jyx3: [
    {
      label: 'hook',
      snippet: 'hook("${1:rpg.getMovePoints}", function(ctx, next)\n\tlocal base = next(ctx)\n\treturn base\nend)',
      detail: '覆写或拦截核心逻辑 Hook (hookName, handler, opts?)',
      doc: '注册高优先级可链式组合的核心钩子；调用 `next(ctx)` 执行默认或下一层逻辑。',
    },
    {
      label: 'on',
      snippet: 'on("${1:battle.onUnitDeath}", function(ctx)\n\t$0\nend)',
      detail: '订阅核心事件 (eventName, handler, opts?)',
    },
    {
      label: 'unhook',
      snippet: 'unhook("${1:hookName}", "${2:id}")',
      detail: '按 ID 注销已注册的 Hook',
    },
    {
      label: 'off',
      snippet: 'off("${1:eventName}", "${2:id}")',
      detail: '按 ID 注销事件监听器',
    },
    {
      label: 'api',
      snippet: 'api.',
      detail: '自定义全局 Lua API 注册表 (jyx3.api.register)',
      kind: 'module',
    },
    {
      label: 'battle',
      snippet: 'battle.',
      detail: '战棋运行时 SDK（Buff / 标签 / 强制再动 / 召唤 / 飘字）',
      kind: 'module',
    },
    {
      label: 'state',
      snippet: 'state.',
      detail: '存档运行时状态 SDK（队伍 / 背包 / 银两 / Flag / modData）',
      kind: 'module',
    },
    {
      label: 'data',
      snippet: 'data.',
      detail: '只读 MOD 配置表（characters / skills / items / scenes / battles）',
      kind: 'module',
    },
    {
      label: 'storage',
      snippet: 'storage.',
      detail: '跨存档持久化存储（适用于多周目 / 全局成就解锁）',
      kind: 'module',
    },
    {
      label: 'ui',
      snippet: 'ui.',
      detail: '声明式自定义 UI 面板控制 (openPanel / closePanel / refreshPanel)',
      kind: 'module',
    },
    {
      label: 'console',
      snippet: 'console.',
      detail: '注册自定义调试控制台指令',
      kind: 'module',
    },
    {
      label: 'shared',
      snippet: 'shared',
      detail: '跨核心脚本与剧情脚本共享的内存表',
      kind: 'property',
    },
    {
      label: 'log',
      snippet: 'log("${1:info}")',
      detail: '写入 MOD 扩展日志（在脚本编辑器沙盒输出面板可见）',
    },
    {
      label: 'warn',
      snippet: 'warn("${1:warning}")',
      detail: '写入 MOD 扩展警告日志',
    },
  ],
  'jyx3.api': [
    {
      label: 'register',
      snippet:
        'register("${1:MyCustomApi}", function(${2:arg1})\n\t$0\nend, {\n\tsignature = "${1:MyCustomApi}(${2:arg1})",\n\tdetail = "${3:自定义接口说明}",\n})',
      detail: '注册新的全局 Lua API（剧情脚本可直接调用，支持 Talk/TryBattle 等异步协程）',
    },
    {
      label: 'unregister',
      snippet: 'unregister("${1:MyCustomApi}")',
      detail: '注销自定义 Lua API',
    },
    {
      label: 'has',
      snippet: 'has("${1:MyCustomApi}")',
      detail: '检查自定义 API 是否已注册 -> boolean',
    },
    {
      label: 'list',
      snippet: 'list()',
      detail: '返回所有已注册自定义 API 名称列表 -> string[]',
    },
  ],
  'jyx3.console': [
    {
      label: 'register',
      snippet:
        'register("${1:mycmd}", function(args, raw)\n\treturn { handled = true, message = "执行成功" }\nend, { usage = "${1:mycmd} [arg]", description = "${2:自定义指令}" })',
      detail: '注册自定义控制台指令 (cmdName, handler, meta?)',
    },
    {
      label: 'unregister',
      snippet: 'unregister("${1:mycmd}")',
      detail: '注销控制台指令',
    },
  ],
  'jyx3.state': [
    { label: 'getSceneId', snippet: 'getSceneId()', detail: '获取当前场景 ID -> string' },
    { label: 'getSilver', snippet: 'getSilver()', detail: '获取当前银两 -> number' },
    { label: 'setSilver', snippet: 'setSilver(${1:1000})', detail: '设置银两数量' },
    { label: 'getParty', snippet: 'getParty()', detail: '获取当前队伍角色列表 -> RoleInstance[]' },
    { label: 'getRole', snippet: 'getRole("${1:0}")', detail: '按 characterId 获取角色实例' },
    { label: 'updateRole', snippet: 'updateRole("${1:0}", { ${2:attack = 100} })', detail: '局部更新角色属性并同步存档' },
    { label: 'getInventory', snippet: 'getInventory()', detail: '获取背包物品列表' },
    { label: 'getItemCount', snippet: 'getItemCount("${1:1}")', detail: '获取指定物品持有数量 -> number' },
    { label: 'addItem', snippet: 'addItem("${1:1}", ${2:1}, ${3:true})', detail: '增减背包物品' },
    { label: 'getFlag', snippet: 'getFlag("${1:key}")', detail: '读取字符串 Flag' },
    { label: 'setFlag', snippet: 'setFlag("${1:key}", "${2:val}")', detail: '写入字符串 Flag' },
    { label: 'getFlagInt', snippet: 'getFlagInt("${1:key}")', detail: '读取整数 Flag' },
    { label: 'setFlagInt', snippet: 'setFlagInt("${1:key}", ${2:1})', detail: '写入整数 Flag' },
    { label: 'getModData', snippet: 'getModData("${1:key}")', detail: '读取随存档持久化的自定义结构数据' },
    { label: 'setModData', snippet: 'setModData("${1:key}", ${2:value})', detail: '写入随存档持久化的自定义结构数据' },
    { label: 'appendLog', snippet: 'appendLog("${1:江湖历练记录}")', detail: '追加一条江湖日志' },
    { label: 'getLogs', snippet: 'getLogs()', detail: '读取江湖日志列表' },
    { label: 'toast', snippet: 'toast("${1:提示信息}", "${2:info}")', detail: '顶部弹出轻量提示 (info | success | warn)' },
    { label: 'autoSave', snippet: 'autoSave()', detail: '触发自动存档' },
    { label: 'teleport', snippet: 'teleport("${1:0}")', detail: '传送至指定场景 ID' },
  ],
  'jyx3.battle': [
    { label: 'isActive', snippet: 'isActive()', detail: '当前是否处于战斗中 -> boolean' },
    { label: 'getUnits', snippet: 'getUnits()', detail: '获取战场全部单位列表 -> BattleUnit[]' },
    { label: 'getUnit', snippet: 'getUnit("${1:unitId}")', detail: '按 unitId 获取单位' },
    { label: 'getUnitByRole', snippet: 'getUnitByRole("${1:0}")', detail: '按 characterId 获取单位' },
    { label: 'getBuff', snippet: 'getBuff(${1:unit.unitId}, "${2:duanjin}")', detail: '获取单位 Buff 层数 -> number' },
    { label: 'getBuffs', snippet: 'getBuffs(${1:unit.unitId})', detail: '获取单位全部 Buff 表 -> Record<string, number>' },
    { label: 'setBuff', snippet: 'setBuff(${1:unit.unitId}, "${2:duanjin}", ${3:2})', detail: '设置单位 Buff 层数（<=0 移除）' },
    { label: 'addBuff', snippet: 'addBuff(${1:unit.unitId}, "${2:stack}", ${3:1})', detail: '增减单位 Buff 层数' },
    { label: 'removeBuff', snippet: 'removeBuff(${1:unit.unitId}, "${2:duanjin}")', detail: '移除指定 Buff' },
    { label: 'clearBuffs', snippet: 'clearBuffs(${1:unit.unitId}, "${2:prefix_}")', detail: '清空全部或指定前缀 Buff' },
    { label: 'getTag', snippet: 'getTag(${1:unit.unitId}, "${2:key}")', detail: '读取单位自定义战斗标签' },
    { label: 'setTag', snippet: 'setTag(${1:unit.unitId}, "${2:key}", ${3:true})', detail: '设置单位自定义战斗标签' },
    { label: 'queueExtraTurn', snippet: 'queueExtraTurn(${1:unit.unitId})', detail: '排队一次强制再动（行动后自动恢复原行动序）' },
    {
      label: 'spawnUnit',
      snippet: 'spawnUnit({ characterId = "${1:1}", team = "${2:player}", hpRatio = ${3:1.0} })',
      detail: '在战场动态召唤新单位（如分身/援军）',
    },
    { label: 'addPopup', snippet: 'addPopup(${1:unit.col}, ${2:unit.row}, "${3:暴击!}", "${4:damage}")', detail: '在指定格位生成战斗飘字' },
    { label: 'addLog', snippet: 'addLog("${1:战报文本}")', detail: '追加战斗日志' },
  ],
  'jyx3.data': [
    { label: 'meta', snippet: 'meta', detail: '当前 MOD 元数据 (id / name / version / author)', kind: 'property' },
    { label: 'characters', snippet: 'characters["${1:0}"]', detail: '按 ID 懒加载角色静态配置', kind: 'property' },
    { label: 'skills', snippet: 'skills["${1:1}"]', detail: '按 ID 懒加载武功静态配置', kind: 'property' },
    { label: 'items', snippet: 'items["${1:1}"]', detail: '按 ID 懒加载物品静态配置', kind: 'property' },
    { label: 'scenes', snippet: 'scenes["${1:0}"]', detail: '按 ID 懒加载场景静态配置', kind: 'property' },
    { label: 'battles', snippet: 'battles["${1:0}"]', detail: '按 ID 懒加载战斗静态配置', kind: 'property' },
    { label: 'listIds', snippet: 'listIds("${1:items}")', detail: '列出配置表所有 ID (characters|skills|items|scenes|battles)' },
  ],
  'jyx3.storage': [
    { label: 'get', snippet: 'get("${1:ng_plus_round}")', detail: '读取跨存档持久化数据' },
    { label: 'set', snippet: 'set("${1:ng_plus_round}", ${2:2})', detail: '写入跨存档持久化数据（按 MOD ID 隔离）' },
    { label: 'remove', snippet: 'remove("${1:key}")', detail: '删除持久化键' },
    { label: 'keys', snippet: 'keys()', detail: '列出当前 MOD 所有持久化键' },
    { label: 'clear', snippet: 'clear()', detail: '清空当前 MOD 持久化存储' },
  ],
  'jyx3.ui': [
    {
      label: 'openPanel',
      snippet: 'openPanel("${1:my_panel}", { tab = "${2:main}" })',
      detail: '打开 MOD 声明式自定义 UI 面板（触发 ui.renderCustomPanel）',
    },
    {
      label: 'closePanel',
      snippet: 'closePanel(${1:})',
      detail: '关闭当前（或指定 ID 的）自定义 UI 面板',
    },
    {
      label: 'refreshPanel',
      snippet: 'refreshPanel()',
      detail: '强制重新渲染当前打开的自定义 UI 面板',
    },
    {
      label: 'getOpenPanelId',
      snippet: 'getOpenPanelId()',
      detail: '获取当前打开的自定义 UI 面板 ID（未打开返回 nil）',
    },
  ],
};

let initialized = false;

export function ensureMonacoLuaConfigured(): typeof monaco {
  if (initialized) return monaco;
  initialized = true;

  // Bind local offline Vite WebWorker (zero external CDN requests)
  const globalScope = self as unknown as {
    MonacoEnvironment?: { getWorker: (_workerId: string, _label: string) => Worker };
  };
  if (!globalScope.MonacoEnvironment) {
    globalScope.MonacoEnvironment = {
      getWorker() {
        return new EditorWorker();
      },
    };
  }

  // Register custom JYX Lua 5.4 language
  monaco.languages.register({
    id: JYX_LUA_LANG_ID,
    extensions: ['.lua'],
    aliases: ['Lua (JYX3)', 'lua'],
  });

  monaco.languages.setLanguageConfiguration(JYX_LUA_LANG_ID, {
    comments: {
      lineComment: '--',
      blockComment: ['--[[', ']]'],
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: "'", close: "'", notIn: ['string'] },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
    indentationRules: {
      increaseIndentPattern:
        /^\s*(?:(?:local\s+)?function\b|if\b.*\bthen\b|elseif\b.*\bthen\b|else\b|for\b.*\bdo\b|while\b.*\bdo\b|repeat\b)(?!.*\bend\b)/,
      decreaseIndentPattern: /^\s*(?:end|else|elseif|until)\b/,
    },
    folding: {
      markers: {
        start: /^\s*--\s*#?region\b/,
        end: /^\s*--\s*#?endregion\b/,
      },
    },
  });

  const luaKeywordsList = Array.from(LUA_KEYWORDS).filter(
    (k) => k !== 'true' && k !== 'false' && k !== 'nil'
  );
  const jyxApiList = Array.from(JYX_LUA_API_GLOBALS);

  monaco.languages.setMonarchTokensProvider(JYX_LUA_LANG_ID, {
    defaultToken: '',
    tokenPostfix: '.lua',
    keywords: luaKeywordsList,
    constants: ['true', 'false', 'nil'],
    jyxApis: jyxApiList,
    brackets: [
      { token: 'delimiter.bracket', open: '{', close: '}' },
      { token: 'delimiter.array', open: '[', close: ']' },
      { token: 'delimiter.parenthesis', open: '(', close: ')' },
    ],
    operators: [
      '+', '-', '*', '/', '%', '^', '#', '==', '~=', '<=', '>=', '<', '>', '=',
      ';', ':', ',', '.', '..', '...', '//', '&', '|', '~', '<<', '>>',
    ],
    symbols: /[=><!~?:&|+\-*/^%#]+/,
    escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,

    tokenizer: {
      root: [
        // Lua 5.4 goto labels ::label::
        [/::[A-Za-z_][A-Za-z0-9_]*::/, 'jyx-label'],

        // JYX2 prefixed API calls
        [/\bjyx2_[A-Za-z0-9_]+\b/, 'jyx-api'],

        // Identifiers, keywords, constants & JYX API globals
        [
          /[a-zA-Z_]\w*/,
          {
            cases: {
              '@keywords': 'keyword',
              '@constants': 'constant.language',
              '@jyxApis': 'jyx-api',
              '@default': 'identifier',
            },
          },
        ],

        // Whitespace & comments
        { include: '@whitespace' },

        // Long bracket strings [[...]]
        [/\[(=*)\[/, { token: 'string.quote', next: '@longstring.$1' }],

        // Brackets & operators
        [/[{}()[\]]/, '@brackets'],
        [
          /@symbols/,
          {
            cases: {
              '@operators': 'operator',
              '@default': '',
            },
          },
        ],

        // Numbers
        [/0[xX][0-9a-fA-F]+(\.[0-9a-fA-F]+)?([pP][-+]?\d+)?/, 'number.hex'],
        [/\d*\.\d+([eE][-+]?\d+)?/, 'number.float'],
        [/\d+([eE][-+]?\d+)?/, 'number'],

        // Delimiters
        [/[;,.]/, 'delimiter'],

        // Strings
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/'([^'\\]|\\.)*$/, 'string.invalid'],
        [/"/, 'string', '@string_double'],
        [/'/, 'string', '@string_single'],
      ],

      whitespace: [
        [/[ \t\r\n]+/, ''],
        [/--\[(=*)\[/, { token: 'comment', next: '@longcomment.$1' }],
        [/--.*$/, 'comment'],
      ],

      longcomment: [
        [
          /\](=*)\]/,
          {
            cases: {
              '$1==$S2': { token: 'comment', next: '@pop' },
              '@default': 'comment',
            },
          },
        ],
        [/./, 'comment'],
      ],

      longstring: [
        [
          /\](=*)\]/,
          {
            cases: {
              '$1==$S2': { token: 'string.quote', next: '@pop' },
              '@default': 'string',
            },
          },
        ],
        [/./, 'string'],
      ],

      string_double: [
        [/[^\\"]+/, 'string'],
        [/@escapes/, 'string.escape'],
        [/\\./, 'string.escape.invalid'],
        [/"/, 'string', '@pop'],
      ],

      string_single: [
        [/[^\\']+/, 'string'],
        [/@escapes/, 'string.escape'],
        [/\\./, 'string.escape.invalid'],
        [/'/, 'string', '@pop'],
      ],
    },
  });

  // Authentic VS Code Dark+ theme tailored for Lua + JYX APIs
  monaco.editor.defineTheme(JYX_VSCODE_THEME_ID, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: 'C586C0', fontStyle: 'bold' },
      { token: 'constant.language', foreground: '569CD6', fontStyle: 'bold' },
      { token: 'jyx-api', foreground: 'DCDCAA', fontStyle: 'bold' },
      { token: 'jyx-label', foreground: 'F472B6', fontStyle: 'bold' },
      { token: 'string', foreground: 'CE9178' },
      { token: 'string.quote', foreground: 'CE9178' },
      { token: 'string.escape', foreground: 'D7BA7D' },
      { token: 'number', foreground: 'B5CEA8' },
      { token: 'number.float', foreground: 'B5CEA8' },
      { token: 'number.hex', foreground: 'B5CEA8' },
      { token: 'comment', foreground: '6A9955', fontStyle: 'italic' },
      { token: 'identifier', foreground: '9CDCFE' },
      { token: 'operator', foreground: 'D4D4D4' },
      { token: 'delimiter', foreground: 'D4D4D4' },
    ],
    colors: {
      'editor.background': '#1E1E1E',
      'editor.foreground': '#D4D4D4',
      'editorLineNumber.foreground': '#858585',
      'editorLineNumber.activeForeground': '#E5C07B',
      'editor.lineHighlightBackground': '#2A2D2E',
      'editor.selectionBackground': '#264F78',
      'editor.inactiveSelectionBackground': '#3A3D41',
      'editorCursor.foreground': '#AEAFAD',
      'editorIndentGuide.background1': '#404040',
      'editorIndentGuide.activeBackground1': '#707070',
      'minimap.background': '#1B1B1C',
      'editorWidget.background': '#252526',
      'editorWidget.border': '#454545',
      'editorSuggestWidget.background': '#252526',
      'editorSuggestWidget.border': '#454545',
      'editorSuggestWidget.selectedBackground': '#04395E',
      'editorHoverWidget.background': '#252526',
      'editorHoverWidget.border': '#454545',
    },
  });

  // VS Code IntelliSense Completion Provider (JYX APIs + jyx3 SDK + Hook names + MOD Custom APIs + Lua keywords)
  monaco.languages.registerCompletionItemProvider(JYX_LUA_LANG_ID, {
    triggerCharacters: ['.', ':', '"', "'"],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const linePrefix = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      // 1. Hook name string completion inside `jyx3.hook("..."` / `jyx3.on("..."` / `jyx3.unhook("..."` / `jyx3.off("..."`
      const hookStrMatch = /\bjyx3\.(?:hook|on|unhook|off)\s*\(\s*(["'])([A-Za-z0-9_.]*)$/.exec(
        linePrefix
      );
      if (hookStrMatch) {
        const typedHook = hookStrMatch[2];
        const hookRange: monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: position.column - typedHook.length,
          endColumn: position.column,
        };
        return {
          suggestions: CORE_HOOK_SPECS.map((spec) => ({
            label: spec.name,
            kind: monaco.languages.CompletionItemKind.Event,
            insertText: spec.name,
            detail: `[${spec.category}] ${spec.description}`,
            documentation: {
              value: [
                `\`\`\`lua\n${spec.signature}\n\`\`\``,
                `**ctx**: ${spec.ctxDescription}`,
                `**返回**: ${spec.returnDescription}`,
                spec.jyx2Equivalent ? `**原版对应**: \`${spec.jyx2Equivalent}\`` : '',
                `\`\`\`lua\n${spec.example}\n\`\`\``,
              ]
                .filter(Boolean)
                .join('\n\n'),
            },
            sortText: `0_${spec.name}`,
            range: hookRange,
          })),
        };
      }

      // 2. Member completions after `jyx3.` or `jyx3.<subNs>.`
      const jyx3NsMatch = /\b(jyx3(?:\.(?:api|console|state|battle|data|storage|ui))?)\.\w*$/.exec(
        linePrefix
      );
      if (jyx3NsMatch) {
        const nsKey = jyx3NsMatch[1];
        const members = JYX3_SDK_MEMBERS[nsKey];
        if (members) {
          return {
            suggestions: members.map((m) => ({
              label: m.label,
              kind:
                m.kind === 'module'
                  ? monaco.languages.CompletionItemKind.Module
                  : m.kind === 'property'
                    ? monaco.languages.CompletionItemKind.Property
                    : monaco.languages.CompletionItemKind.Method,
              insertText: m.snippet,
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: m.detail,
              documentation: m.doc ? { value: m.doc } : undefined,
              range,
            })),
          };
        }
      }

      // 3. Member completions after `scene_api.`
      if (/\bscene_api\.\w*$/.test(linePrefix)) {
        const sceneApiMethods: Array<{ label: string; snippet: string; detail: string }> = [
          {
            label: 'SetActive',
            snippet: 'SetActive("${1:Level/Dynamic/Obj}", ${2:true})',
            detail: '控制场景物体显隐 (nodePath, visible)',
          },
          {
            label: 'BindEvent',
            snippet: 'BindEvent("${1:npcId}", "${2:lua:script_id}")',
            detail: '动态绑定场景实体交互脚本',
          },
          {
            label: 'CallOnce',
            snippet: 'CallOnce("${1:once_key}", function()\n\t$0\nend)',
            detail: '仅触发一次的事件封装',
          },
        ];
        return {
          suggestions: sceneApiMethods.map((m) => ({
            label: m.label,
            kind: monaco.languages.CompletionItemKind.Method,
            insertText: m.snippet,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: m.detail,
            range,
          })),
        };
      }

      const suggestions: monaco.languages.CompletionItem[] = [];

      // 4. Dynamic MOD Custom Lua APIs registered via `jyx3.api.register(...)`
      for (const api of getDynamicModLuaApis()) {
        const paramsList = api.params ?? [];
        const fallbackSnippet =
          api.snippet ||
          `${api.name}(${paramsList.map((p, i) => `\${${i + 1}:${p.split(':')[0].trim()}}`).join(', ')})`;
        suggestions.push({
          label: api.name,
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: fallbackSnippet,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: `[MOD 自定义 API] ${api.detail || (api.scriptKey ? `定义于 scripts/${api.scriptKey}.lua` : '')}`,
          documentation: {
            value: [
              `\`\`\`lua\n${api.signature || `${api.name}(${paramsList.join(', ')})`}\n\`\`\``,
              api.doc || '由当前 MOD 核心扩展脚本通过 `jyx3.api.register(...)` 动态注册。',
              api.scriptKey ? `来源：\`scripts/${api.scriptKey}.lua\`` : '',
            ]
              .filter(Boolean)
              .join('\n\n'),
          },
          sortText: `00_${api.name}`,
          range,
        });
      }

      for (const [name, info] of Object.entries(JYX_API_DOCS)) {
        suggestions.push({
          label: name,
          kind: info.isNamespace
            ? monaco.languages.CompletionItemKind.Module
            : monaco.languages.CompletionItemKind.Function,
          insertText: info.snippet,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: info.detail,
          documentation: { value: `\`\`\`lua\n${info.signature}\n\`\`\`\n${info.doc}` },
          sortText: `0_${name}`,
          range,
        });
      }

      for (const name of JYX_LUA_API_GLOBALS) {
        if (name in JYX_API_DOCS || hasDynamicModLuaApi(name)) continue;
        suggestions.push({
          label: name,
          kind:
            name === 'CS' || name === 'Jyx2' || name === 'jyx3'
              ? monaco.languages.CompletionItemKind.Module
              : monaco.languages.CompletionItemKind.Function,
          insertText: name,
          detail: 'JYX Lua API',
          sortText: `1_${name}`,
          range,
        });
      }

      for (const kw of LUA_KEYWORDS) {
        suggestions.push({
          label: kw,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: kw,
          detail: 'Lua 5.4 关键字',
          sortText: `2_${kw}`,
          range,
        });
      }

      return { suggestions };
    },
  });

  // VS Code Hover Documentation Provider (Built-in JYX APIs + MOD Custom APIs + Hook Strings)
  monaco.languages.registerHoverProvider(JYX_LUA_LANG_ID, {
    provideHover(model, position) {
      // Check if hovering over a known core hook string literal like "battle.calcSkillDamage"
      const lineText = model.getLineContent(position.lineNumber);
      const col0 = position.column - 1;
      const hookStrRe = /["']([a-z]+\.[A-Za-z0-9_]+)["']/g;
      let hm: RegExpExecArray | null;
      while ((hm = hookStrRe.exec(lineText)) !== null) {
        const start = hm.index;
        const end = start + hm[0].length;
        if (col0 >= start && col0 <= end) {
          const spec = CORE_HOOK_MAP.get(hm[1]);
          if (spec) {
            return {
              range: new monaco.Range(
                position.lineNumber,
                start + 1,
                position.lineNumber,
                end + 1
              ),
              contents: [
                { value: `**Core Hook \`${spec.name}\`** (${spec.category} · ${spec.kind})` },
                { value: `\`\`\`lua\n${spec.signature}\n\`\`\`` },
                { value: `${spec.description}\n\n- **ctx**: ${spec.ctxDescription}\n- **返回**: ${spec.returnDescription}` },
                ...(spec.jyx2Equivalent
                  ? [{ value: `原版 JYX2 Hotfix 对应：\`${spec.jyx2Equivalent}\`` }]
                  : []),
              ],
            };
          }
        }
      }

      const word = model.getWordAtPosition(position);
      if (!word) return null;

      // Custom MOD API hover
      const customApi = getDynamicModLuaApi(word.word);
      if (customApi) {
        return {
          range: new monaco.Range(
            position.lineNumber,
            word.startColumn,
            position.lineNumber,
            word.endColumn
          ),
          contents: [
            { value: `**${customApi.name}** *(MOD 自定义 Lua API)*` },
            {
              value: `\`\`\`lua\n${customApi.signature || `${customApi.name}(${(customApi.params ?? []).join(', ')})`}\n\`\`\``,
            },
            {
              value:
                [
                  customApi.detail,
                  customApi.doc,
                  customApi.scriptKey ? `定义位置：\`scripts/${customApi.scriptKey}.lua\`` : '',
                ]
                  .filter(Boolean)
                  .join('\n\n') || '通过 `jyx3.api.register(...)` 注册的自定义全局接口。',
            },
          ],
        };
      }

      const info = JYX_API_DOCS[word.word];
      if (!info) return null;
      return {
        range: new monaco.Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn
        ),
        contents: [
          { value: `**${word.word}** — ${info.detail}` },
          { value: `\`\`\`lua\n${info.signature}\n\`\`\`` },
          { value: info.doc },
        ],
      };
    },
  });

  // VS Code Signature Help Provider (Built-in + MOD Custom APIs)
  monaco.languages.registerSignatureHelpProvider(JYX_LUA_LANG_ID, {
    signatureHelpTriggerCharacters: ['(', ','],
    provideSignatureHelp(model, position) {
      const textBefore = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });
      const callMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)$/.exec(textBefore);
      if (!callMatch) return null;
      const fnName = callMatch[1];

      const customApi = getDynamicModLuaApi(fnName);
      if (customApi) {
        const params = customApi.params ?? [];
        const commaCount = (callMatch[2].match(/,/g) ?? []).length;
        const activeParam = params.length > 0 ? Math.min(commaCount, params.length - 1) : 0;
        return {
          value: {
            activeSignature: 0,
            activeParameter: activeParam,
            signatures: [
              {
                label: customApi.signature || `${customApi.name}(${params.join(', ')})`,
                documentation: { value: customApi.doc || customApi.detail || 'MOD 自定义 Lua API' },
                parameters: params.map((p) => ({ label: p })),
              },
            ],
          },
          dispose() {},
        };
      }

      const info = JYX_API_DOCS[fnName];
      if (!info || info.params.length === 0) return null;
      const commaCount = (callMatch[2].match(/,/g) ?? []).length;
      const activeParam = Math.min(commaCount, info.params.length - 1);
      return {
        value: {
          activeSignature: 0,
          activeParameter: activeParam,
          signatures: [
            {
              label: info.signature,
              documentation: { value: info.doc },
              parameters: info.params.map((p) => ({ label: p })),
            },
          ],
        },
        dispose() {},
      };
    },
  });

  return monaco;
}
