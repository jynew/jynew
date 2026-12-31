import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  type ModPackage,
} from '../schema/modSchema';
import { t } from '../i18n';

export interface AssetReferenceHit {
  section: string;
  entityId: string;
  label: string;
  field: string;
}

export function getAllAssetCollections(mod: ModPackage): string[] {
  const seen = new Set<string>([DEFAULT_BUILTIN_COLLECTION, DEFAULT_LOCAL_COLLECTION]);
  const out = [DEFAULT_BUILTIN_COLLECTION, DEFAULT_LOCAL_COLLECTION];
  const push = (raw?: string) => {
    const c = raw?.trim();
    if (c && !seen.has(c)) {
      seen.add(c);
      out.push(c);
    }
  };
  for (const c of mod.assetCollections ?? []) push(c);
  for (const a of mod.assets ?? []) push(a.collection);
  for (const c of Object.values(mod.builtinAssetCollections ?? {})) push(c);
  return out;
}

export function getLocalAssetCollection(collection?: string): string {
  return collection?.trim() || DEFAULT_LOCAL_COLLECTION;
}

export function getBuiltinAssetCollection(mod: ModPackage, assetKey: string): string {
  return mod.builtinAssetCollections?.[assetKey]?.trim() || DEFAULT_BUILTIN_COLLECTION;
}

export function isReservedCollection(name: string): boolean {
  return name === DEFAULT_BUILTIN_COLLECTION || name === DEFAULT_LOCAL_COLLECTION;
}

export function findAssetReferences(
  mod: ModPackage,
  matcher: { path?: string; builtinId?: string; vfxPrefabId?: string }
): AssetReferenceHit[] {
  const hits: AssetReferenceHit[] = [];
  const p = matcher.path?.trim();
  const bid = matcher.builtinId?.trim();
  const vfxId = matcher.vfxPrefabId?.trim();

  const matchesStr = (val?: string): boolean => {
    if (!val) return false;
    if (p && val === p) return true;
    if (bid && val === bid) return true;
    return false;
  };

  for (const sc of mod.scenes) {
    if (matchesStr(sc.sceneGltfUrl)) {
      hits.push({ section: t('场景'), entityId: sc.id, label: sc.name, field: t('场景底图 3D') });
    }
    if (matchesStr(sc.loadingImageUrl)) {
      hits.push({ section: t('场景'), entityId: sc.id, label: sc.name, field: t('专属加载图') });
    }
    if (matchesStr(sc.bgmId)) {
      hits.push({ section: t('场景'), entityId: sc.id, label: sc.name, field: t('场景 BGM') });
    }
    for (const pr of sc.props) {
      if (matchesStr(pr.gltfUrl)) {
        hits.push({ section: t('场景'), entityId: sc.id, label: `${sc.name} / ${pr.name}`, field: t('3D 摆件') });
      }
    }
    for (const npc of sc.npcs) {
      if (matchesStr(npc.gltfUrl)) {
        hits.push({
          section: t('场景'),
          entityId: sc.id,
          label: `${sc.name} / ${npc.displayName || npc.id}`,
          field: t('NPC 覆盖模型'),
        });
      }
    }
    for (const ch of sc.chests) {
      if (matchesStr(ch.gltfUrl)) {
        hits.push({ section: t('场景'), entityId: sc.id, label: `${sc.name} / ${ch.name}`, field: t('宝箱 3D') });
      }
    }
    for (const fl of sc.foliage?.layers ?? []) {
      if (matchesStr(fl.gltfUrl)) {
        hits.push({
          section: t('场景'),
          entityId: sc.id,
          label: `${sc.name} / ${fl.speciesId}`,
          field: t('散布植被 3D 模型'),
        });
      }
    }
    if (sc.terrainEdits?.layerTextures) {
      for (const [lid, url] of Object.entries(sc.terrainEdits.layerTextures)) {
        if (matchesStr(url)) {
          hits.push({
            section: t('场景'),
            entityId: sc.id,
            label: `${sc.name} / ${lid}`,
            field: t('地形材质贴图'),
          });
        }
      }
    }
    for (const cl of sc.terrainEdits?.customLayers ?? []) {
      if (matchesStr(cl.textureUrl)) {
        hits.push({
          section: t('场景'),
          entityId: sc.id,
          label: `${sc.name} / ${cl.label || cl.id}`,
          field: t('自定义地形贴图'),
        });
      }
    }
  }

  for (const ch of mod.characters) {
    if (matchesStr(ch.gltfUrl)) {
      hits.push({ section: t('角色'), entityId: ch.id, label: ch.name, field: t('角色 3D 模型') });
    }
    if (matchesStr(ch.portraitId)) {
      hits.push({ section: t('角色'), entityId: ch.id, label: ch.name, field: t('角色立绘') });
    }
  }

  for (const sk of mod.skills) {
    if (vfxId && sk.castVfx?.prefabId === vfxId) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('施法特效 (castVfx)') });
    }
    if (vfxId && sk.blockVfx?.prefabId === vfxId) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('命中特效 (blockVfx)') });
    }
    if (vfxId && sk.blockVfxAdd?.prefabId === vfxId) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('叠加特效 (blockVfxAdd)') });
    }
    if (matchesStr(sk.vfxConfig?.textureUrl)) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('特效贴图') });
    }
    if (matchesStr(sk.vfxConfig?.modelUrl)) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('特效 3D 模型') });
    }
    if (matchesStr(sk.audio) || matchesStr(sk.audio2)) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('招式音效') });
    }
    if (matchesStr(sk.iconUrl)) {
      hits.push({ section: t('武功'), entityId: sk.id, label: sk.name, field: t('武学图标') });
    }
  }

  for (const it of mod.items) {
    if (matchesStr(it.iconId)) {
      hits.push({ section: t('道具'), entityId: it.id, label: it.name, field: t('道具图标') });
    }
  }

  for (const bt of mod.battles) {
    if (matchesStr(bt.battleSceneGltfUrl)) {
      hits.push({ section: t('战斗'), entityId: bt.id, label: bt.name, field: t('战场底图 3D') });
    }
    if (matchesStr(bt.loadingImageUrl)) {
      hits.push({ section: t('战斗'), entityId: bt.id, label: bt.name, field: t('专属加载图') });
    }
    if (matchesStr(bt.bgmId)) {
      hits.push({ section: t('战斗'), entityId: bt.id, label: bt.name, field: t('战斗 BGM') });
    }
  }

  if (matchesStr(mod.jyx2Meta?.titleBgUrl)) {
    hits.push({ section: t('标题界面'), entityId: mod.meta.id, label: mod.meta.name, field: t('封面背景') });
  }
  if (matchesStr(mod.jyx2Meta?.titleLogoUrl)) {
    hits.push({ section: t('标题界面'), entityId: mod.meta.id, label: mod.meta.name, field: t('标题 Logo') });
  }
  if (matchesStr(mod.jyx2Meta?.titleMusicId)) {
    hits.push({ section: t('标题界面'), entityId: mod.meta.id, label: mod.meta.name, field: t('标题音乐') });
  }
  for (const img of mod.meta.loadingImages ?? []) {
    if (matchesStr(img)) {
      hits.push({ section: t('加载界面'), entityId: mod.meta.id, label: mod.meta.name, field: t('通用加载图池') });
    }
  }
  for (const img of mod.meta.sceneLoadingImages ?? []) {
    if (matchesStr(img)) {
      hits.push({ section: t('加载界面'), entityId: mod.meta.id, label: mod.meta.name, field: t('场景加载图池') });
    }
  }
  for (const img of mod.meta.battleLoadingImages ?? []) {
    if (matchesStr(img)) {
      hits.push({ section: t('加载界面'), entityId: mod.meta.id, label: mod.meta.name, field: t('战斗加载图池') });
    }
  }

  for (const mat of Object.values(mod.materials ?? {})) {
    if (matchesStr(mat.map)) {
      hits.push({ section: t('共享材质'), entityId: mat.id, label: mat.name, field: t('主贴图') });
    }
    if (matchesStr(mat.emissiveMap)) {
      hits.push({ section: t('共享材质'), entityId: mat.id, label: mat.name, field: t('自发光贴图') });
    }
  }

  for (const [modelUrl, prof] of Object.entries(mod.modelProfiles ?? {})) {
    for (const [slot, tex] of Object.entries(prof.materialTextures ?? {})) {
      if (matchesStr(tex)) {
        hits.push({ section: t('模型材质'), entityId: modelUrl, label: modelUrl, field: slot });
      }
    }
    for (const [slot, ov] of Object.entries(prof.materialOverrides ?? {})) {
      if (matchesStr(ov.map)) {
        hits.push({ section: t('模型材质'), entityId: modelUrl, label: modelUrl, field: `${slot} (map)` });
      }
      if (matchesStr(ov.emissiveMap)) {
        hits.push({ section: t('模型材质'), entityId: modelUrl, label: modelUrl, field: `${slot} (emissiveMap)` });
      }
    }
  }

  for (const sc of mod.scenes) {
    for (const pr of sc.props) {
      for (const [slot, ov] of Object.entries(pr.materialOverrides ?? {})) {
        if (matchesStr(ov.map)) {
          hits.push({ section: t('场景'), entityId: sc.id, label: `${sc.name} / ${pr.name}`, field: `${slot} (map)` });
        }
        if (matchesStr(ov.emissiveMap)) {
          hits.push({ section: t('场景'), entityId: sc.id, label: `${sc.name} / ${pr.name}`, field: `${slot} (emissiveMap)` });
        }
      }
    }
  }

  return hits;
}
