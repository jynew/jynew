import React, { useMemo, useState } from 'react';
import { Film, Play, Plus, Trash2, Upload, X } from 'lucide-react';
import { makeCustomClipRef } from '../../assets/customClips';
import type {
  CustomAnimationClipDef,
  SkillCategory,
} from '../../core/schema/modSchema';
import { inspectModelClipNames } from '../../engine/character/CustomClipLibrary';
import { importModAssetFiles } from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { useLocale } from '../common/useI18n';
import { t as tr } from '../../core/i18n';
import { Model3DInteractivePreview } from './AssetPreviewWidgets';

const CATEGORY_OPTIONS: Array<{ value: '' | SkillCategory; label: string }> = [
  { value: '', label: '通用' },
  { value: 'quanzhang', label: '拳掌' },
  { value: 'yujian', label: '剑法' },
  { value: 'shuadao', label: '刀法' },
  { value: 'qimen', label: '奇门' },
  { value: 'anqi', label: '暗器' },
  { value: 'neigong', label: '内功' },
  { value: 'heal', label: '医疗' },
  { value: 'poison', label: '用毒' },
];

export interface CustomClipLibraryModalProps {
  open: boolean;
  onClose: () => void;
  defaultPreviewUrl?: string;
}

export const CustomClipLibraryModal: React.FC<CustomClipLibraryModalProps> = ({
  open,
  onClose,
  defaultPreviewUrl,
}) => {
  useLocale();
  const { mod, activeProject, mutateMod } = useEditorStore();
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [existingAssetUrl, setExistingAssetUrl] = useState('');
  const [previewClipId, setPreviewClipId] = useState<string | null>(null);
  const [previewCharUrl, setPreviewCharUrl] = useState(defaultPreviewUrl ?? '');

  useEscapeKey(() => {
    if (open) onClose();
  });

  const clips = mod.customClips ?? [];
  const charactersWithGlb = useMemo(
    () => mod.characters.filter((c) => Boolean(c.gltfUrl?.trim())),
    [mod.characters]
  );
  const resolvedPreviewUrl =
    previewCharUrl && charactersWithGlb.some((c) => c.gltfUrl === previewCharUrl)
      ? previewCharUrl
      : defaultPreviewUrl || charactersWithGlb[0]?.gltfUrl || '';
  const activePreviewClip = clips.find((c) => c.id === previewClipId) ?? null;

  const existingAnimAssets = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const a of mod.assets ?? []) {
      if (
        (a.category === 'animation' || a.category === 'character' || a.category === 'prop') &&
        /\.(glb|gltf|fbx)$/i.test(a.path) &&
        !seen.has(a.path)
      ) {
        seen.add(a.path);
        out.push(a.path);
      }
    }
    return out;
  }, [mod.assets]);

  if (!open) return null;

  const registerClipsFromGlb = async (glbPath: string, fallbackName: string) => {
    const inspected = await inspectModelClipNames(glbPath);
    const list =
      inspected.length > 0 ? inspected : [{ name: fallbackName, duration: 0 }];
    let added = 0;
    mutateMod((d) => {
      const next: CustomAnimationClipDef[] = [...(d.customClips ?? [])];
      const usedIds = new Set(next.map((c) => c.id));
      for (const item of list) {
        const alreadyExists = next.some(
          (c) => c.glbPath === glbPath && (c.clipName ?? '') === item.name
        );
        if (alreadyExists) continue;
        const baseSlug = `${fallbackName}_${item.name}`
          .toLowerCase()
          .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 40) || 'clip';
        let id = baseSlug;
        let idx = 2;
        while (usedIds.has(id)) {
          id = `${baseSlug}_${idx++}`;
        }
        usedIds.add(id);
        next.push({
          id,
          name: item.name || fallbackName,
          glbPath,
          clipName: item.name,
          ...(item.duration > 0 ? { duration: item.duration } : {}),
        });
        added++;
      }
      d.customClips = next;
    });
    return added;
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    setStatusMsg('');
    try {
      const files = Array.from(fileList);
      const res = await importModAssetFiles(activeProject, mod.meta.id, files, 'animation');
      if (!res.ok) {
        setStatusMsg(res.error ?? tr('导入动画文件失败'));
        return;
      }
      if (res.entries.length > 0) {
        mutateMod((d) => {
          const existing = [...(d.assets ?? [])];
          const seen = new Set(existing.map((a) => a.path));
          for (const entry of res.entries) {
            if (!seen.has(entry.path)) {
              existing.push(entry);
              seen.add(entry.path);
            }
          }
          d.assets = existing;
        });
      }
      let totalAdded = 0;
      for (const entry of res.entries) {
        const stem = entry.path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'anim';
        totalAdded += await registerClipsFromGlb(entry.path, stem);
      }
      setStatusMsg(
        tr('已导入 {files} 个文件，新增 {clips} 个动画片段', {
          files: res.entries.length,
          clips: totalAdded,
        })
      );
    } finally {
      setImporting(false);
    }
  };

  const handleAddExisting = async () => {
    if (!existingAssetUrl) return;
    setImporting(true);
    setStatusMsg('');
    try {
      const stem = existingAssetUrl.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'anim';
      const added = await registerClipsFromGlb(existingAssetUrl, stem);
      setStatusMsg(
        added > 0
          ? tr('已添加 {clips} 个动画片段', { clips: added })
          : tr('该模型中的动画片段已在动画库中')
      );
      setExistingAssetUrl('');
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteClip = (clipId: string) => {
    const ref = makeCustomClipRef(clipId);
    mutateMod((d) => {
      if (d.customClips) {
        const next = d.customClips.filter((c) => c.id !== clipId);
        if (next.length > 0) d.customClips = next;
        else delete d.customClips;
      }
      // Clean dangling references
      for (const sk of d.skills) {
        if (!sk.customMotionClips) continue;
        for (const k of Object.keys(sk.customMotionClips) as Array<keyof typeof sk.customMotionClips>) {
          if (sk.customMotionClips[k] === ref) delete sk.customMotionClips[k];
        }
        if (Object.keys(sk.customMotionClips).length === 0) delete sk.customMotionClips;
      }
      if (d.modelProfiles) {
        for (const prof of Object.values(d.modelProfiles)) {
          if (prof.clipMap) {
            for (const k of Object.keys(prof.clipMap)) {
              if (prof.clipMap[k] === ref) delete prof.clipMap[k];
            }
            if (Object.keys(prof.clipMap).length === 0) delete prof.clipMap;
          }
          if (prof.skillClipMap) {
            for (const [sid, map] of Object.entries(prof.skillClipMap)) {
              for (const k of Object.keys(map) as Array<keyof typeof map>) {
                if (map[k] === ref) delete map[k];
              }
              if (Object.keys(map).length === 0) delete prof.skillClipMap[sid];
            }
            if (Object.keys(prof.skillClipMap).length === 0) delete prof.skillClipMap;
          }
        }
      }
    });
    if (previewClipId === clipId) setPreviewClipId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-stone-100">
              {tr('自定义动画片段库')}
            </h3>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {clips.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-800 bg-stone-950/70 p-3">
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-500/60 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25">
                <Upload className="h-3.5 w-3.5" />
                <span>{importing ? tr('导入中…') : tr('导入动画 GLB / FBX')}</span>
                <input
                  type="file"
                  accept=".glb,.gltf,.fbx"
                  multiple
                  disabled={importing}
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {existingAnimAssets.length > 0 && (
                <div className="flex min-w-[200px] flex-1 items-center gap-1.5">
                  <select
                    value={existingAssetUrl}
                    onChange={(e) => setExistingAssetUrl(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-200"
                  >
                    <option value="">{tr('从工程已有模型提取动画…')}</option>
                    {existingAnimAssets.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!existingAssetUrl || importing}
                    onClick={() => void handleAddExisting()}
                    className="flex shrink-0 items-center gap-1 rounded border border-emerald-600/60 bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-200 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" /> {tr('添加')}
                  </button>
                </div>
              )}
            </div>
            {statusMsg && (
              <div className="rounded-lg border border-sky-800/50 bg-sky-950/40 px-3 py-1.5 text-[11px] text-sky-200">
                {statusMsg}
              </div>
            )}

            {clips.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-700 bg-stone-950/40 p-6 text-center text-[11px] text-stone-400">
                {tr('暂无自定义动画片段。导入包含动画的 GLB/FBX 后，所有角色和武学均可跨模型引用与重定向播放。')}
              </div>
            ) : (
              <div className="space-y-2">
                {clips.map((clip) => {
                  const isPreviewing = previewClipId === clip.id;
                  return (
                    <div
                      key={clip.id}
                      className={`space-y-2 rounded-xl border p-2.5 text-[11px] ${
                        isPreviewing
                          ? 'border-sky-500/70 bg-sky-950/25'
                          : 'border-stone-800 bg-stone-950/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={clip.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            mutateMod((d) => {
                              const item = d.customClips?.find((c) => c.id === clip.id);
                              if (item) item.name = val;
                            });
                          }}
                          className="min-w-[120px] flex-1 rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] font-semibold text-stone-100"
                        />
                        <select
                          value={clip.category ?? ''}
                          onChange={(e) => {
                            const v = e.target.value as '' | SkillCategory;
                            mutateMod((d) => {
                              const item = d.customClips?.find((c) => c.id === clip.id);
                              if (!item) return;
                              if (v) item.category = v;
                              else delete item.category;
                            });
                          }}
                          className="rounded border border-stone-700 bg-stone-900 px-1.5 py-1 text-[10px] text-stone-200"
                        >
                          {CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {tr(opt.label)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setPreviewClipId(isPreviewing ? null : clip.id)}
                          className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-semibold ${
                            isPreviewing
                              ? 'border-sky-400 bg-sky-500/25 text-sky-100'
                              : 'border-sky-700/60 bg-sky-950/40 text-sky-200 hover:bg-sky-900/50'
                          }`}
                        >
                          <Play className="h-3 w-3" /> {isPreviewing ? tr('停止') : tr('试播')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteClip(clip.id)}
                          className="rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-1 text-rose-300 hover:bg-rose-900/50"
                          title={tr('删除')}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-stone-500">
                        <span className="truncate font-mono">
                          {clip.glbPath}
                          {clip.clipName ? ` · ${clip.clipName}` : ''}
                        </span>
                        {typeof clip.duration === 'number' && clip.duration > 0 && (
                          <span className="font-mono text-stone-400">
                            {clip.duration.toFixed(2)}s
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2 lg:col-span-5">
            <label className="block space-y-1 text-[11px] text-stone-400">
              <span>{tr('试播预览角色')}</span>
              <select
                value={resolvedPreviewUrl}
                onChange={(e) => setPreviewCharUrl(e.target.value)}
                className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
              >
                <option value="">{tr('默认木人预览')}</option>
                {charactersWithGlb.map((c) => (
                  <option key={c.id} value={c.gltfUrl!}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>
            <Model3DInteractivePreview
              url={resolvedPreviewUrl || undefined}
              preset="character"
              height={280}
              title={
                activePreviewClip
                  ? tr('试播：{name}', { name: activePreviewClip.name })
                  : tr('动画库预览')
              }
              avatarConfig={
                resolvedPreviewUrl
                  ? mod.modelProfiles?.[resolvedPreviewUrl]?.humanoidAvatar
                  : undefined
              }
              previewCustomClip={activePreviewClip}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
