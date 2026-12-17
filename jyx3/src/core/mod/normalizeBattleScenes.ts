import type { ModPackage, SceneDef } from '../schema/modSchema';
import { t } from '../i18n';

export interface NormalizeBattleScenesResult {
  changed: boolean;
  createdCount: number;
  linkedCount: number;
}

function arenaCompositeKey(gltfUrl: string, metaUrl?: string): string {
  return `${gltfUrl.trim()}|${(metaUrl ?? '').trim()}`;
}

function extractGltfStem(url: string): string {
  const clean = url.split(/[?#]/)[0];
  const file = clean.split('/').pop() ?? '';
  return file.replace(/\.(glb|gltf|fbx|obj)$/i, '') || 'arena';
}

function looksLikeBattleArenaUrl(url?: string): boolean {
  if (!url) return false;
  const stem = extractGltfStem(url);
  return /(?:^|[_-])battle(?:[_-]?\d+)?$|^jyx2battle[_-]?\d+$/i.test(stem);
}

/**
 * Automatically promotes legacy per-battle `battleSceneGltfUrl` / `battleSceneMetaUrl`
 * references into first-class 3D Battle Scenes (`SceneDef` with `isBattleScene: true`)
 * inside `mod.scenes`, and automatically links every corresponding `battle.sceneId`
 * directly to its 3D Battle Scene.
 *
 * - Mutates `mod` in place (call on a cloned draft/package).
 * - Deduplicates arenas by `(gltfUrl, metaUrl)` so battles sharing the exact same
 *   3D arena share one editable 3D battle scene, while battles using different
 *   Meta battlebox configs (e.g. roguelike) keep distinct 3D battle scenes.
 * - Completely idempotent: calling a second time yields `{ changed: false, createdCount: 0, linkedCount: 0 }`.
 */
export function normalizeBattleScenesInMod(mod: ModPackage): NormalizeBattleScenesResult {
  let changed = false;
  let createdCount = 0;
  let linkedCount = 0;

  // 1. Tag any stray untagged battle-arena SceneDefs already in mod.scenes
  for (const sc of mod.scenes) {
    if (
      !sc.isBattleScene &&
      !sc.isWorldMap &&
      sc.id !== mod.startSceneId &&
      sc.npcs.length === 0 &&
      sc.portals.length === 0 &&
      looksLikeBattleArenaUrl(sc.sceneGltfUrl)
    ) {
      sc.isBattleScene = true;
      changed = true;
    }
  }

  const usedIds = new Set(mod.scenes.map((s) => s.id));
  const byComposite = new Map<string, string>();
  const byGltfOnly = new Map<string, string>();

  for (const sc of mod.scenes) {
    if (sc.isBattleScene && sc.sceneGltfUrl?.trim()) {
      const gltf = sc.sceneGltfUrl.trim();
      const meta = sc.sceneMetaUrl?.trim() || '';
      byComposite.set(arenaCompositeKey(gltf, meta), sc.id);
      if (!byGltfOnly.has(gltf)) {
        byGltfOnly.set(gltf, sc.id);
      }
    }
  }

  // Pre-collect unique battle names per arena key for clear, readable scene labels
  const arenaBattleNames = new Map<string, string[]>();
  for (const b of mod.battles) {
    const gltf = b.battleSceneGltfUrl?.trim();
    if (!gltf) continue;
    const key = arenaCompositeKey(gltf, b.battleSceneMetaUrl);
    const list = arenaBattleNames.get(key) ?? [];
    const cleanName = b.name?.trim();
    if (cleanName && !list.includes(cleanName)) {
      list.push(cleanName);
    }
    arenaBattleNames.set(key, list);
  }

  // 2. Promote every battle's dedicated 3D arena URL into a first-class 3D Battle Scene and link battle.sceneId
  for (const b of mod.battles) {
    const gltf = b.battleSceneGltfUrl?.trim();
    const meta = b.battleSceneMetaUrl?.trim() || undefined;

    if (gltf) {
      const compKey = arenaCompositeKey(gltf, meta);
      let targetSceneId =
        byComposite.get(compKey) ?? (!meta ? byGltfOnly.get(gltf) : undefined);

      // Reuse already-linked battle scene if it matches this exact arena
      if (!targetSceneId) {
        const linked = mod.scenes.find((s) => s.id === b.sceneId);
        if (
          linked?.isBattleScene &&
          linked.sceneGltfUrl?.trim() === gltf &&
          (linked.sceneMetaUrl?.trim() || undefined) === meta
        ) {
          targetSceneId = linked.id;
          byComposite.set(compKey, linked.id);
          if (!byGltfOnly.has(gltf)) byGltfOnly.set(gltf, linked.id);
        }
      }

      if (!targetSceneId) {
        const stem = extractGltfStem(gltf);
        const safeStem = stem.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'arena';
        let cand = `battle_${safeStem}`;
        let suffix = 2;
        while (usedIds.has(cand)) {
          cand = `battle_${safeStem}_${suffix++}`;
        }
        usedIds.add(cand);

        const baseScene = mod.scenes.find((s) => s.id === b.sceneId) ?? mod.scenes[0];
        const names = arenaBattleNames.get(compKey) ?? [];
        const labelSuffix =
          names.length === 1
            ? `（${names[0]}）`
            : names.length > 1
              ? t('（{val} 等）', { val: names[0] })
              : '';
        const sceneName = t('战场·{stem}{labelSuffix}', { stem, labelSuffix });

        const nextScene: SceneDef = {
          id: cand,
          name: sceneName,
          subtitle: t('3D 战斗场景 ({stem})', { stem }),
          isWorldMap: false,
          isBattleScene: true,
          sceneGltfUrl: gltf,
          sceneMetaUrl: meta,
          shadowOnlyNodePaths: b.shadowOnlyNodePaths ? [...b.shadowOnlyNodePaths] : undefined,
          theme: baseScene?.theme ?? 'altar',
          groundSize: baseScene?.groundSize ?? 56,
          bgmId: b.bgmId || '5',
          ambientColor: baseScene?.ambientColor ?? '#c9bba8',
          fogColor: baseScene?.fogColor ?? '#1f232b',
          spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
          props: [],
          npcs: [],
          chests: [],
          portals: [],
          triggers: [],
          battleGrid: meta
            ? {
                cols: 12,
                rows: 10,
                cellSize: 1.5,
                originX: -9,
                originZ: -7.5,
                cells: {},
              }
            : baseScene?.battleGrid
              ? (JSON.parse(JSON.stringify(baseScene.battleGrid)) as SceneDef['battleGrid'])
              : {
                  cols: 12,
                  rows: 10,
                  cellSize: 2.2,
                  originX: -12,
                  originZ: -10,
                  cells: {},
                },
        };

        mod.scenes.push(nextScene);
        byComposite.set(compKey, cand);
        if (!byGltfOnly.has(gltf)) byGltfOnly.set(gltf, cand);
        targetSceneId = cand;
        createdCount++;
        changed = true;
      }

      if (b.sceneId !== targetSceneId) {
        b.sceneId = targetSceneId;
        linkedCount++;
        changed = true;
      }
      if (b.battleSceneGltfUrl !== undefined) {
        delete b.battleSceneGltfUrl;
        changed = true;
      }
      if (b.battleSceneMetaUrl !== undefined) {
        delete b.battleSceneMetaUrl;
        changed = true;
      }
      if (b.shadowOnlyNodePaths !== undefined) {
        delete b.shadowOnlyNodePaths;
        changed = true;
      }
    } else if (!mod.scenes.some((s) => s.id === b.sceneId)) {
      // Repair dangling battle.sceneId reference to an existing battle scene or first scene
      const fallback = mod.scenes.find((s) => s.isBattleScene) ?? mod.scenes[0];
      if (fallback && b.sceneId !== fallback.id) {
        b.sceneId = fallback.id;
        linkedCount++;
        changed = true;
      }
    }
  }

  return { changed, createdCount, linkedCount };
}
