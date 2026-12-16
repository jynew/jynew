import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { JYX_LUA_API_GLOBALS, LUA_KEYWORDS } from '../../core/events/luaHighlight';

export const JYX_LUA_LANG_ID = 'jyx-lua';
export const JYX_VSCODE_THEME_ID = 'jyx-vscode-dark';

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

  // VS Code IntelliSense Completion Provider (JYX APIs + snippets + Lua keywords)
  monaco.languages.registerCompletionItemProvider(JYX_LUA_LANG_ID, {
    triggerCharacters: ['.', ':'],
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

      // Member completions after `scene_api.`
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
        if (name in JYX_API_DOCS) continue;
        suggestions.push({
          label: name,
          kind:
            name === 'CS' || name === 'Jyx2'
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

  // VS Code Hover Documentation Provider
  monaco.languages.registerHoverProvider(JYX_LUA_LANG_ID, {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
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

  // VS Code Signature Help Provider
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
