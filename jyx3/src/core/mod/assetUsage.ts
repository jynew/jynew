import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  type ModPackage,
} from '../schema/modSchema';

export interface AssetReferenceHit {
  section: '场景' | '角色' | '武功' | '道具' | '战斗' | '标题界面';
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
      hits.push({ section: '场景', entityId: sc.id, label: sc.name, field: '场景底图 3D' });
    }
    if (matchesStr(sc.bgmId)) {
      hits.push({ section: '场景', entityId: sc.id, label: sc.name, field: '场景 BGM' });
    }
    for (const pr of sc.props) {
      if (matchesStr(pr.gltfUrl)) {
        hits.push({ section: '场景', entityId: sc.id, label: `${sc.name} / ${pr.name}`, field: '3D 摆件' });
      }
    }
    for (const npc of sc.npcs) {
      if (matchesStr(npc.gltfUrl)) {
        hits.push({
          section: '场景',
          entityId: sc.id,
          label: `${sc.name} / ${npc.displayName || npc.id}`,
          field: 'NPC 覆盖模型',
        });
      }
    }
    for (const ch of sc.chests) {
      if (matchesStr(ch.gltfUrl)) {
        hits.push({ section: '场景', entityId: sc.id, label: `${sc.name} / ${ch.name}`, field: '宝箱 3D' });
      }
    }
  }

  for (const ch of mod.characters) {
    if (matchesStr(ch.gltfUrl)) {
      hits.push({ section: '角色', entityId: ch.id, label: ch.name, field: '角色 3D 模型' });
    }
    if (matchesStr(ch.portraitId)) {
      hits.push({ section: '角色', entityId: ch.id, label: ch.name, field: '角色立绘' });
    }
  }

  for (const sk of mod.skills) {
    if (vfxId && sk.castVfx?.prefabId === vfxId) {
      hits.push({ section: '武功', entityId: sk.id, label: sk.name, field: '施法特效 (castVfx)' });
    }
    if (vfxId && sk.blockVfx?.prefabId === vfxId) {
      hits.push({ section: '武功', entityId: sk.id, label: sk.name, field: '命中特效 (blockVfx)' });
    }
    if (vfxId && sk.blockVfxAdd?.prefabId === vfxId) {
      hits.push({ section: '武功', entityId: sk.id, label: sk.name, field: '叠加特效 (blockVfxAdd)' });
    }
    if (matchesStr(sk.vfxConfig?.textureUrl)) {
      hits.push({ section: '武功', entityId: sk.id, label: sk.name, field: '特效贴图' });
    }
    if (matchesStr(sk.vfxConfig?.modelUrl)) {
      hits.push({ section: '武功', entityId: sk.id, label: sk.name, field: '特效 3D 模型' });
    }
    if (matchesStr(sk.audio) || matchesStr(sk.audio2)) {
      hits.push({ section: '武功', entityId: sk.id, label: sk.name, field: '招式音效' });
    }
  }

  for (const it of mod.items) {
    if (matchesStr(it.iconId)) {
      hits.push({ section: '道具', entityId: it.id, label: it.name, field: '道具图标' });
    }
  }

  for (const bt of mod.battles) {
    if (matchesStr(bt.battleSceneGltfUrl)) {
      hits.push({ section: '战斗', entityId: bt.id, label: bt.name, field: '战场底图 3D' });
    }
    if (matchesStr(bt.bgmId)) {
      hits.push({ section: '战斗', entityId: bt.id, label: bt.name, field: '战斗 BGM' });
    }
  }

  if (matchesStr(mod.jyx2Meta?.titleBgUrl)) {
    hits.push({ section: '标题界面', entityId: mod.meta.id, label: mod.meta.name, field: '封面背景' });
  }
  if (matchesStr(mod.jyx2Meta?.titleLogoUrl)) {
    hits.push({ section: '标题界面', entityId: mod.meta.id, label: mod.meta.name, field: '标题 Logo' });
  }
  if (matchesStr(mod.jyx2Meta?.titleMusicId)) {
    hits.push({ section: '标题界面', entityId: mod.meta.id, label: mod.meta.name, field: '标题音乐' });
  }

  return hits;
}
