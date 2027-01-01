import fs from 'node:fs';
import path from 'node:path';
import {
  classifyJyx2AssetName,
  extractAssetBaseName,
  formatJyx2AssetLabel,
  isStructuralFolderName,
  type ScenePrefabTemplate,
} from '../src/core/editor/sceneAssetCatalog';

interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
}

interface GltfJson {
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: GltfNode[];
}

function readGlbJson(filePath: string): GltfJson {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) {
    throw new Error(`Not a valid GLB: ${filePath}`);
  }
  const chunkLen = buf.readUInt32LE(12);
  return JSON.parse(buf.slice(20, 20 + chunkLen).toString('utf8')) as GltfJson;
}

const CHARACTER_CN_NAMES: Record<string, string> = {
  Azi: '阿紫',
  Beichou: '北丑',
  Chengkun: '成昆',
  Chenglingsu: '程灵素',
  Chengying: '程英',
  Danqingsheng: '丹青生',
  Dingchunqiu: '丁春秋',
  Diyun: '狄云',
  Dongfangbubai: '东方不败',
  Duanyu: '段誉',
  Fangzhang: '方证大师',
  Fanyao: '范遥',
  Fengqingyang: '风清扬',
  Guojing: '郭靖',
  Hongqigong: '洪七公',
  Huangrong: '黄蓉',
  Huangyaoshi: '黄药师',
  Hufei: '胡斐',
  Jiumozhi: '鸠摩智',
  Linpingzhi: '林平之',
  Linghuchong: '令狐冲',
  Miaorenfeng: '苗人凤',
  Mochou: '李莫愁',
  Murongfu: '慕容复',
  Nanxian: '南贤',
  Ouyangfeng: '欧阳锋',
  Ouyangke: '欧阳克',
  Qiaofeng: '乔峰',
  Renwoxing: '任我行',
  Shipotian: '石破天',
  Tianboguang: '田伯光',
  Wangyuyan: '王语嫣',
  Weixiaobao: '韦小宝',
  Wuming: '无名老僧',
  Xiaolongnv: '小龙女',
  Xuzhu: '虚竹',
  Yangguo: '杨过',
  Yuelingshan: '岳灵珊',
  Yuebuqun: '岳不群',
  Zhangsanfeng: '张三丰',
  Zhangwuji: '张无忌',
  Zhaomin: '赵敏',
  Zhoubotong: '周伯通',
  Zhouzhiruo: '周芷若',
};

function main(): void {
  const rootDir = process.cwd();
  const sampleScenesDir = path.join(rootDir, 'public', 'assets', 'jyx2-3d', 'scenes', 'sample');
  const modelsDir = path.join(rootDir, 'public', 'assets', 'jyx2-3d', 'models');
  const outPath = path.join(rootDir, 'public', 'assets', 'jyx2-3d', 'prefab-catalog.json');

  const aggregated = new Map<string, ScenePrefabTemplate>();

  if (fs.existsSync(sampleScenesDir)) {
    const glbs = fs
      .readdirSync(sampleScenesDir)
      // The Yilin HD file is a runtime texture variant of the same scene.
      .filter((f) => f !== '05_yilinlou.hd.glb' && f.endsWith('.glb') && !f.includes('Battle') && !f.includes('daditu'))
      .sort();

    for (const file of glbs) {
      const fullPath = path.join(sampleScenesDir, file);
      const gltf = readGlbJson(fullPath);
      const nodes = gltf.nodes ?? [];
      const rootIds = gltf.scenes?.[0]?.nodes ?? [];
      const sceneLabel = file.replace(/^\d+_/, '').replace(/\.glb$/i, '');

      const hasMesh = (idx: number): boolean => {
        const n = nodes[idx];
        if (!n) return false;
        if (n.mesh !== undefined) return true;
        return (n.children ?? []).some(hasMesh);
      };

      const walkChildren = (childIndices: number[], uniquePrefix: string, parentFolder: string) => {
        const counts = new Map<string, number>();
        for (const idx of childIndices) {
          const n = nodes[idx];
          if (!n) continue;
          const rawName = n.name || `Node_${idx}`;
          const nextCount = (counts.get(rawName) ?? 0) + 1;
          counts.set(rawName, nextCount);
          const uniqueSeg = nextCount === 1 ? rawName : `${rawName}#${nextCount}`;
          const uniquePath = uniquePrefix ? `${uniquePrefix}/${uniqueSeg}` : uniqueSeg;
          const lower = rawName.toLowerCase();

          if (
            lower === 'terrain' ||
            lower.includes('terrainmesh') ||
            lower === 'npc' ||
            lower === 'fx' ||
            lower === 'gaswalls' ||
            lower.includes('lightbeam')
          ) {
            continue;
          }

          const hasOwnMesh = n.mesh !== undefined;
          if (!hasOwnMesh && isStructuralFolderName(rawName)) {
            walkChildren(n.children ?? [], uniquePath, rawName);
            continue;
          }

          if (!hasMesh(idx)) continue;

          const base = extractAssetBaseName(rawName) || rawName;
          if (
            /^(cube|plane|sphere|cylinder|box\d*|对象\d*)$/i.test(base) &&
            !parentFolder.toLowerCase().startsWith('wall') &&
            !parentFolder.toLowerCase().startsWith('ground')
          ) {
            continue;
          }

          const dedupeKey = `${classifyJyx2AssetName(base, parentFolder)}::${base.toLowerCase()}`;
          const existing = aggregated.get(dedupeKey);
          if (existing) {
            existing.count++;
            continue;
          }

          aggregated.set(dedupeKey, {
            id: `jyx2_${aggregated.size + 1}`,
            name: formatJyx2AssetLabel(rawName, parentFolder),
            rawName: base,
            category: classifyJyx2AssetName(base, parentFolder),
            gltfUrl: `/assets/jyx2-3d/scenes/sample/${file}#node=${encodeURIComponent(uniquePath)}`,
            sourceScene: sceneLabel,
            count: 1,
          });
        }
      };

      walkChildren(rootIds, '', '');
    }
  }

  const scenePrefabs = Array.from(aggregated.values()).sort((a, b) => b.count - a.count);

  const characterPrefabs: ScenePrefabTemplate[] = [];
  if (fs.existsSync(modelsDir)) {
    const files = fs
      .readdirSync(modelsDir)
      .filter((f) => f.toLowerCase().endsWith('.glb'))
      .sort();
    for (const file of files) {
      const stem = file.replace(/\.glb$/i, '');
      const cn = CHARACTER_CN_NAMES[stem];
      characterPrefabs.push({
        id: `char_${stem.toLowerCase()}`,
        name: cn ? `${cn} (${stem})` : stem,
        rawName: stem,
        category: 'character',
        gltfUrl: `/assets/jyx2-3d/models/${file}`,
        sourceScene: '角色模型库',
        count: 1,
      });
    }
  }

  const allPrefabs = [...scenePrefabs, ...characterPrefabs];

  const listFilesSorted = (dirPath: string, exts: string[], relPrefix: string): string[] => {
    if (!fs.existsSync(dirPath)) return [];
    const out: string[] = [];
    const walk = (cur: string, sub: string) => {
      for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
        const nextSub = sub ? `${sub}/${ent.name}` : ent.name;
        const full = path.join(cur, ent.name);
        if (ent.isDirectory()) {
          walk(full, nextSub);
        } else if (ent.isFile() && exts.some((ext) => ent.name.toLowerCase().endsWith(ext))) {
          out.push(relPrefix ? `${relPrefix}/${nextSub}` : nextSub);
        }
      }
    };
    walk(dirPath, '');
    return out.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  };

  const jyx2Root = path.join(rootDir, 'public', 'assets', 'jyx2');
  const heads = listFilesSorted(path.join(jyx2Root, 'head'), ['.png', '.jpg', '.webp'], '').map(
    (f) => f.replace(/\.[^.]+$/, '')
  );
  const sampleHeads = listFilesSorted(
    path.join(jyx2Root, 'sample-head'),
    ['.png', '.jpg', '.webp'],
    ''
  ).map((f) => f.replace(/\.[^.]+$/, ''));
  const items = listFilesSorted(path.join(jyx2Root, 'items'), ['.png', '.jpg', '.webp'], '').map(
    (f) => f.replace(/\.[^.]+$/, '')
  );
  const musics = listFilesSorted(path.join(jyx2Root, 'musics'), ['.mp3', '.wav', '.ogg'], '').map(
    (f) => f.replace(/\.[^.]+$/, '')
  );
  const sfx = listFilesSorted(path.join(jyx2Root, 'sfx'), ['.wav', '.mp3', '.ogg'], '');
  const uiImages = listFilesSorted(
    path.join(jyx2Root, 'ui'),
    ['.png', '.jpg', '.webp'],
    '/assets/jyx2/ui'
  );
  const vfxTextures = listFilesSorted(
    path.join(rootDir, 'public', 'assets', 'jyx2-vfx'),
    ['.png', '.jpg', '.webp'],
    '/assets/jyx2-vfx'
  );
  const scenesRoot = path.join(rootDir, 'public', 'assets', 'jyx2-3d', 'scenes');
  const allSceneGlbs = listFilesSorted(scenesRoot, ['.glb'], '/assets/jyx2-3d/scenes')
    .filter(url => !url.endsWith('/sample/05_yilinlou.hd.glb'))
    .map((gltfUrl) => {
      const metaCandidate = gltfUrl.replace(/\.glb$/i, '.meta.json');
      const absMeta = path.join(rootDir, 'public', metaCandidate.replace(/^\/+/, ''));
      const fileName = gltfUrl.split('/').pop() ?? gltfUrl;
      return {
        name: fileName.replace(/\.glb$/i, ''),
        gltfUrl,
        metaUrl: fs.existsSync(absMeta) ? metaCandidate : undefined,
        isBattle: /battle/i.test(fileName),
      };
    });

  const payload = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    totalCount: allPrefabs.length,
    prefabs: allPrefabs,
    builtinAssets: {
      heads,
      sampleHeads,
      items,
      musics,
      sfx,
      uiImages,
      vfxTextures,
      scenes: allSceneGlbs,
    },
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log(
    `[JYX3 Prefabs] Generated ${outPath}: ${scenePrefabs.length} scene assets + ${characterPrefabs.length} character GLBs + ${heads.length} heads + ${items.length} items + ${musics.length} musics + ${sfx.length} sfx + ${allSceneGlbs.length} scenes.`
  );
}

main();
