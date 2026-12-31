import type { Jyx2ModMeta, ModPackage } from '../schema/modSchema';
import { t as tr } from '../i18n';

export type ProjectSettingsSectionId =
  | 'overview'
  | 'branding'
  | 'gameplay'
  | 'assets'
  | 'diagnostics';

export interface ProjectSettingsSectionMeta {
  id: ProjectSettingsSectionId;
  label: string;
  shortLabel: string;
  description: string;
  keywords: string[];
}

export interface ProjectSettingsSearchEntry {
  id: string;
  section: ProjectSettingsSectionId;
  label: string;
  field?: string;
  keywords: string[];
}

export const PROJECT_SETTINGS_SECTIONS: readonly ProjectSettingsSectionMeta[] = [
  {
    id: 'overview',
    label: '工程概览与元信息',
    shortLabel: '工程概览',
    description: 'MOD 标识、版本号、作者、简介标签与内容总览',
    keywords: ['meta', 'id', 'name', 'version', 'author', 'description', 'tags', '概述', '简介', '标签', '版本', '作者'],
  },
  {
    id: 'branding',
    label: '封面 Banner 与标题屏',
    shortLabel: '封面与标题屏',
    description: '灵活预览标题背景图、Logo 叠加、商城展示卡与主题配乐',
    keywords: ['banner', 'cover', 'logo', 'title', 'titleBgUrl', 'titleLogoUrl', 'titleMusicId', 'bgm', '封面', '背景', '标题', '音乐', '配乐'],
  },
  {
    id: 'gameplay',
    label: '开局与玩法规则',
    shortLabel: '开局与玩法',
    description: '规则预设、入口脚本、初始场景、主角队伍、道具与战斗倍率',
    keywords: [
      'preset',
      'entryScript',
      'startSceneId',
      'worldMapSceneId',
      'protagonistId',
      'defaultRoleName',
      'startingPartyIds',
      'startingSilver',
      'moneyItemId',
      'startingItems',
      'useJyx2Roller',
      'autoBattleOnly',
      'battleTimeScale',
      'explorePlayerSpeed',
      'worldMapPlayerSpeed',
      'playerSpeed',
      'settings',
      'getSettingsExtra',
      '开局',
      '玩法',
      '主角',
      '队友',
      '银两',
      '道具',
      '摇点',
      '自动战斗',
      '倍速',
      '移动速度',
      '移速',
      '脚本',
      '设置项',
      '存档数',
    ],
  },
  {
    id: 'assets',
    label: '资源图集与音画映射',
    shortLabel: '资源与映射',
    description: '头像图集库、乐曲前缀、外链资源前缀与剧情人物改名映射',
    keywords: [
      'assetHeadPrefix',
      'assetMusicPrefix',
      'assetBaseUrl',
      'storyIdNameFixes',
      'assets',
      '头像',
      '图集',
      '音乐库',
      '音频',
      '外链',
      '剧情',
      '改名',
      '映射',
    ],
  },
  {
    id: 'diagnostics',
    label: '校验诊断与工程导出',
    shortLabel: '校验与导出',
    description: 'Schema 校验详情、本地工作区绑定与 JSON 打包导出',
    keywords: ['schema', 'validate', 'error', 'warning', 'export', 'json', 'workspace', '校验', '错误', '警告', '导出', '工作区', '路径'],
  },
] as const;

export const PROJECT_SETTINGS_INDEX: readonly ProjectSettingsSearchEntry[] = [
  { id: 'meta.name', section: 'overview', label: 'MOD 名称', field: 'meta.name', keywords: ['名称', '标题', 'name'] },
  { id: 'meta.id', section: 'overview', label: 'MOD 唯一标识 (ID)', field: 'meta.id', keywords: ['id', 'slug', '标识'] },
  { id: 'meta.version', section: 'overview', label: '版本号 (SemVer)', field: 'meta.version', keywords: ['version', '版本', 'semver'] },
  { id: 'meta.author', section: 'overview', label: '作者', field: 'meta.author', keywords: ['author', '作者', '创作者'] },
  { id: 'meta.description', section: 'overview', label: 'MOD 简介', field: 'meta.description', keywords: ['description', '简介', '描述'] },
  { id: 'meta.tags', section: 'overview', label: '分类标签', field: 'meta.tags', keywords: ['tags', '标签', '分类'] },
  { id: 'jyx2Meta.titleBgUrl', section: 'branding', label: '标题背景图 / Banner', field: 'jyx2Meta.titleBgUrl', keywords: ['banner', 'bg', 'cover', '背景', '封面'] },
  { id: 'jyx2Meta.titleLogoUrl', section: 'branding', label: '标题 Logo 图', field: 'jyx2Meta.titleLogoUrl', keywords: ['logo', '标志', '标题字'] },
  { id: 'jyx2Meta.titleMusicId', section: 'branding', label: '标题背景音乐 (BGM)', field: 'jyx2Meta.titleMusicId', keywords: ['bgm', 'music', '音乐', '配乐'] },
  { id: 'meta.loadingImages', section: 'branding', label: '场景与战斗随机加载图池', field: 'meta.sceneLoadingImages / meta.battleLoadingImages', keywords: ['loading', '加载', '过场', '随机', 'loadingImages', 'sceneLoadingImages', 'battleLoadingImages'] },
  { id: 'preset', section: 'gameplay', label: '玩法规则预设', field: 'preset', keywords: ['preset', 'classic-wuxia', 'blank', '预设', '规则'] },
  { id: 'entryScript', section: 'gameplay', label: '入口脚本 (entryScript)', field: 'entryScript', keywords: ['entry', 'script', 'index', '入口脚本', 'ts'] },
  { id: 'startSceneId', section: 'gameplay', label: '开局出生场景', field: 'startSceneId', keywords: ['start', 'scene', '出生', '初始场景'] },
  { id: 'worldMapSceneId', section: 'gameplay', label: '大地图场景', field: 'jyx2Meta.worldMapSceneId', keywords: ['world', 'map', '大地图'] },
  { id: 'protagonistId', section: 'gameplay', label: '主角角色与默认姓名', field: 'protagonistId', keywords: ['protagonist', 'defaultRoleName', '主角', '默认名'] },
  { id: 'startingSilver', section: 'gameplay', label: '初始银两与货币道具', field: 'startingSilver', keywords: ['silver', 'money', 'moneyItemId', '银两', '金钱'] },
  { id: 'startingPartyIds', section: 'gameplay', label: '初始队友阵容', field: 'startingPartyIds', keywords: ['party', '队友', '阵容'] },
  { id: 'startingItems', section: 'gameplay', label: '初始背包道具', field: 'startingItems', keywords: ['items', '初始道具', '背包'] },
  { id: 'useJyx2Roller', section: 'gameplay', label: '开局随机属性摇点', field: 'jyx2Meta.useJyx2Roller', keywords: ['roller', '摇点', '随机属性'] },
  { id: 'autoBattleOnly', section: 'gameplay', label: '全自动战斗与战斗倍速', field: 'jyx2Meta.autoBattleOnly', keywords: ['auto', 'battleTimeScale', '自动战斗', '倍速'] },
  { id: 'rules.playerSpeed', section: 'gameplay', label: '玩家移动速度（探索与大地图）', field: 'rules.explorePlayerSpeed / rules.worldMapPlayerSpeed', keywords: ['speed', 'move', 'explorePlayerSpeed', 'worldMapPlayerSpeed', '移动速度', '移速', '探索', '大地图'] },
  { id: 'mod.settings', section: 'gameplay', label: 'MOD 游戏设置项', field: 'settings[]', keywords: ['settings', 'toggle', 'select', '设置项', '存档', '开关', '选项'] },
  { id: 'assetHeadPrefix', section: 'assets', label: '角色头像图集目录', field: 'jyx2Meta.assetHeadPrefix', keywords: ['head', 'portrait', '头像', '图集'] },
  { id: 'assetMusicPrefix', section: 'assets', label: '背景音乐库目录', field: 'jyx2Meta.assetMusicPrefix', keywords: ['music', 'ost', '音频', '乐曲库'] },
  { id: 'assetBaseUrl', section: 'assets', label: '外部资源根路径 (CDN)', field: 'jyx2Meta.assetBaseUrl', keywords: ['cdn', 'url', 'assetBaseUrl', '外链'] },
  { id: 'storyIdNameFixes', section: 'assets', label: '剧情人物 ID 改名映射', field: 'jyx2Meta.storyIdNameFixes', keywords: ['story', 'namefix', '剧情', '映射', '改名'] },
  { id: 'diagnostics.validation', section: 'diagnostics', label: 'Schema 与引用校验报告', field: 'validation', keywords: ['schema', '校验', '诊断', '错误', '警告'] },
  { id: 'diagnostics.workspace', section: 'diagnostics', label: '本地工程绑定与打包导出', field: 'activeProject', keywords: ['export', 'json', 'workspace', '导出', '工作区'] },
] as const;

export interface ProjectSettingsSearchResult {
  query: string;
  matchingSections: ProjectSettingsSectionId[];
  matchingEntries: ProjectSettingsSearchEntry[];
}

export function searchProjectSettings(rawQuery: string): ProjectSettingsSearchResult {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return {
      query: '',
      matchingSections: PROJECT_SETTINGS_SECTIONS.map((s) => s.id),
      matchingEntries: [],
    };
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const matchesText = (haystack: string) => tokens.every((t) => haystack.includes(t));

  const matchingEntries = PROJECT_SETTINGS_INDEX.filter((entry) => {
    const text = `${entry.label} ${entry.field ?? ''} ${entry.keywords.join(' ')}`.toLowerCase();
    return matchesText(text);
  });

  const sectionSet = new Set<ProjectSettingsSectionId>(matchingEntries.map((e) => e.section));
  for (const sec of PROJECT_SETTINGS_SECTIONS) {
    const text = `${sec.label} ${sec.shortLabel} ${sec.description} ${sec.keywords.join(' ')}`.toLowerCase();
    if (matchesText(text)) {
      sectionSet.add(sec.id);
    }
  }

  const matchingSections = PROJECT_SETTINGS_SECTIONS.map((s) => s.id).filter((id) =>
    sectionSet.has(id)
  );

  return {
    query: q,
    matchingSections,
    matchingEntries,
  };
}

/**
 * Increment a SemVer string cleanly (defaults to 1.0.0 when input is non-numeric).
 */
export function bumpSemver(version: string, part: 'patch' | 'minor' | 'major'): string {
  const m = version.trim().match(/^(\d+)\.(\d+)\.(\d+)(.*)?$/);
  if (!m) {
    if (part === 'major') return '2.0.0';
    if (part === 'minor') return '1.1.0';
    return '1.0.1';
  }
  const major = Number(m[1]) || 0;
  const minor = Number(m[2]) || 0;
  const patch = Number(m[3]) || 0;
  if (part === 'major') return `${major + 1}.0.0`;
  if (part === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export interface AspectRatioInfo {
  ratioText: string;
  orientation: 'landscape' | 'portrait' | 'square';
  orientationLabel: string;
  aspect: number;
}

export function formatAspectRatioInfo(width: number, height: number): AspectRatioInfo {
  if (width <= 0 || height <= 0) {
    return {
      ratioText: tr('未知'),
      orientation: 'landscape',
      orientationLabel: tr('未知比例'),
      aspect: 1,
    };
  }
  const aspect = width / height;
  const known: Array<[number, string]> = [
    [16 / 9, '16:9'],
    [16 / 10, '16:10'],
    [21 / 9, '21:9'],
    [4 / 3, '4:3'],
    [3 / 2, '3:2'],
    [1, '1:1'],
    [9 / 16, '9:16'],
    [3 / 4, '3:4'],
    [2 / 3, '2:3'],
  ];
  let ratioText = '';
  for (const [target, label] of known) {
    if (Math.abs(aspect - target) / target < 0.03) {
      ratioText = label;
      break;
    }
  }
  if (!ratioText) {
    const d = gcd(width, height);
    const rw = Math.round(width / d);
    const rh = Math.round(height / d);
    ratioText = rw <= 32 && rh <= 32 ? `${rw}:${rh}` : `${aspect.toFixed(2)}:1`;
  }

  const orientation: AspectRatioInfo['orientation'] =
    Math.abs(aspect - 1) < 0.06 ? 'square' : aspect > 1 ? 'landscape' : 'portrait';
  const orientationLabel =
    orientation === 'square'
      ? tr('方形构图')
      : orientation === 'landscape'
        ? aspect >= 2.0
          ? tr('超宽横幅')
          : tr('横向宽屏')
        : tr('竖版构图');

  return { ratioText, orientation, orientationLabel, aspect };
}

/**
 * Parse comma/Chinese-comma separated tags and merge deduplicated into existing tags.
 */
export function mergeModTags(existing: readonly string[], rawInput: string): string[] {
  const parts = rawInput
    .split(/[,，;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return [...existing];
  const seen = new Set(existing.map((t) => t.toLowerCase()));
  const next = [...existing];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      next.push(part);
    }
  }
  return next;
}

export function ensureJyx2MetaDefaults(mod: ModPackage): Jyx2ModMeta {
  if (!mod.jyx2Meta) {
    mod.jyx2Meta = {
      assetHeadPrefix: 'head',
      moneyItemId: '174',
      worldMapSceneId: mod.scenes[0]?.id ?? '1000',
      titleMusicId: '16',
      defaultRoleName: tr('小虾米'),
      useJyx2Roller: true,
    };
  }
  return mod.jyx2Meta;
}

export type ValidationTabHint =
  | 'scene'
  | 'data'
  | 'characters'
  | 'skills'
  | 'items'
  | 'battles'
  | 'shops'
  | 'events'
  | 'meta';

export function inferEditorTabFromValidationPath(path: string): ValidationTabHint {
  const head = path.split('.')[0]?.toLowerCase() ?? '';
  if (head === 'scenes') return 'scene';
  if (head === 'customtables') return 'data';
  if (head === 'characters') return 'characters';
  if (head === 'skills') return 'skills';
  if (head === 'items') return 'items';
  if (head === 'battles') return 'battles';
  if (head === 'shops') return 'shops';
  if (head === 'events' || head === 'scripts' || head === 'entryscript') return 'events';
  return 'meta';
}
