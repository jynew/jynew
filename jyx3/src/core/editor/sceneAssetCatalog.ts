import { t } from '../i18n';
export type ScenePrefabCategory = 'arch' | 'furniture' | 'nature' | 'decor' | 'character';

export interface ScenePrefabTemplate {
  id: string;
  name: string;
  rawName: string;
  category: ScenePrefabCategory;
  gltfUrl: string;
  sourceScene?: string;
  count: number;
}

export interface SceneObjectSummary {
  nodePath: string;
  name: string;
  category: ScenePrefabCategory;
  visible: boolean;
}

export const SCENE_PREFAB_CATEGORY_LABELS: Record<ScenePrefabCategory, string> = {
  arch: '建筑墙门',
  furniture: '桌椅柜榻',
  nature: '树石花草',
  decor: '器物灯饰',
  character: '角色模型',
};

const STRUCTURAL_FOLDER_NAMES = new Set([
  'level',
  'bake',
  'static',
  'dynamic',
  'others',
  'other',
  'environment',
  'env',
  'props',
  'prop',
  'buildings',
  'building',
  'house',
  'houses',
  'wall',
  'wall1',
  'wall2',
  'wall3',
  'walls',
  'ground',
  'floor',
  'floors',
  'roof',
  'roofs',
  'door',
  'doors',
  'window',
  'windows',
  'zhuzi',
  'pillar',
  'pillars',
  'tree',
  'trees',
  'bamboo',
  'flower',
  'flowers',
  'grass',
  'rock',
  'rocks',
  'stone',
  'stones',
  'bridge',
  'bridges',
  'fence',
  'water',
  'fx',
  'npc',
  'gaswalls',
  'light',
  'lights',
  'decor',
  'decoration',
  'furniture',
  'items',
  'objects',
  'table',
  'chair',
  'bed',
  'collider',
  'colliders',
  'navmesh',
  'scene',
  'root',
  'rootnode',
]);

export function isStructuralFolderName(rawName: string): boolean {
  const lower = rawName.trim().toLowerCase();
  if (!lower) return true;
  if (STRUCTURAL_FOLDER_NAMES.has(lower)) return true;
  return /^(wall|floor|ground|roof|tree|flower|bamboo|door|window|zhuzi|house|building|other|static|bake|level|dynamic|prop|decor|grass|rock|stone|bridge)\d*$/i.test(
    lower
  );
}

export function extractAssetBaseName(rawNodeName: string): string {
  return rawNodeName
    .replace(/#\d+$/, '')
    .replace(/[\s_]*\(\d+\)(?:_\d+)?\s*$/, '')
    .trim();
}

export function classifyJyx2AssetName(rawName: string, folderHint = ''): ScenePrefabCategory {
  const txt = `${folderHint} ${rawName}`.toLowerCase();
  if (
    /(chair|table|desk|bed|sark|rug|carpet|shelf|cabinet|bench|stool|drwa|drawer|sofa|cushion)/.test(
      txt
    )
  ) {
    return 'furniture';
  }
  if (
    /(tree|bamboo|flower|grass|rock|stone|moss|bush|plant|leaf|fern|water|pond|mountain|ancient_stones)/.test(
      txt
    )
  ) {
    return 'nature';
  }
  if (
    /(wall|door|window|zhuzi|pillar|roof|floor|ground|bridge|gate|house|building|stairs|step|fence|railing|arch|dqiao|cube)/.test(
      txt
    )
  ) {
    return 'arch';
  }
  return 'decor';
}

const KEYWORD_LABELS: Array<[RegExp, string]> = [
  [/^wall/i, '院墙墙体'],
  [/^cube/i, '砌石墙块'],
  [/^door/i, '木门建筑'],
  [/^window/i, '雕花窗棂'],
  [/^zhuzi/i, '立柱'],
  [/bridge|dqiao/i, '木石桥'],
  [/^roof/i, '屋顶瓦檐'],
  [/^house|^building/i, '阁楼房舍'],
  [/chair/i, '木椅/圆凳'],
  [/table|desk/i, '木桌/书案'],
  [/bed/i, '木榻床铺'],
  [/sark_1\b/i, '书架柜'],
  [/sark_4\b|sark_5\b|sark_7\b|sark/i, '木柜/箱笼'],
  [/rug/i, '地毯'],
  [/drwa/i, '画卷摆件'],
  [/bamboo/i, '翠竹'],
  [/tree/i, '古树'],
  [/flowers?_groups/i, '复合花丛'],
  [/flower/i, '花卉'],
  [/grass/i, '草丛'],
  [/stone|rock/i, '山石'],
  [/light|lantern|zhutai|candle/i, '灯笼/烛台'],
  [/weapon/i, '兵器架'],
  [/flag/i, '旗帜'],
  [/muzhuang/i, '练功木桩'],
  [/sandbag/i, '沙袋/杂物'],
  [/wood/i, '木料柴薪'],
  [/tank|jar|pot/i, '水缸坛罐'],
  [/grave|mubei|tomb/i, '碑石'],
];

export function formatJyx2AssetLabel(rawNodeName: string, folderHint = ''): string {
  const base = extractAssetBaseName(rawNodeName) || rawNodeName;
  const f = folderHint.toLowerCase();
  if (base.toLowerCase().startsWith('cube') && f.startsWith('ground')) {
    return t('石板地面 ({base})', { base });
  }
  if (base.toLowerCase().startsWith('cube') && f.startsWith('wall')) {
    return t('砖石墙段 ({base})', { base });
  }
  for (const [re, cn] of KEYWORD_LABELS) {
    if (re.test(base)) {
      return `${cn} (${base})`;
    }
  }
  if (f && !isStructuralFolderName(f)) {
    return `${folderHint} / ${base}`;
  }
  return base;
}
