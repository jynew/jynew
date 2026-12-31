import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, Film, Play } from 'lucide-react';
import { makeCustomClipRef, parseCustomClipRef } from '../../assets/customClips';
import type {
  CustomAnimationClipDef,
  CustomSkillMotionClips,
  SkillDef,
} from '../../core/schema/modSchema';
import {
  applySkillMotionBindingsToCategory,
  clipNameMatchesList,
  inspectModelClipNames,
} from '../../engine/character/CustomClipLibrary';
import { useEditorStore } from '../../store/editorStore';
import { t as tr } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { Model3DInteractivePreview } from './AssetPreviewWidgets';
import { CustomClipLibraryModal } from './CustomClipLibraryModal';

const SKILL_CLIP_SLOTS: ReadonlyArray<{ key: keyof CustomSkillMotionClips; label: string }> = [
  { key: 'attack', label: '攻击' },
  { key: 'idle', label: '待机' },
  { key: 'move', label: '移动' },
  { key: 'hurt', label: '受击' },
  { key: 'stun', label: '眩晕' },
];

export const SkillMotionBindingSection: React.FC<{ skill: SkillDef }> = ({ skill }) => {
  useLocale();
  const { mod, mutateMod } = useEditorStore();
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [selectedRefUrl, setSelectedRefUrl] = useState('');
  const [clipsByUrl, setClipsByUrl] = useState<Record<string, string[]>>({});
  const [previewClipName, setPreviewClipName] = useState('');
  const [previewCustomClip, setPreviewCustomClip] = useState<CustomAnimationClipDef | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchStatus, setBatchStatus] = useState('');

  const customClips = mod.customClips ?? [];

  const { learners, allModelChars } = useMemo(() => {
    const learn: Array<{ id: string; name: string; gltfUrl: string }> = [];
    const all: Array<{ id: string; name: string; gltfUrl: string }> = [];
    for (const ch of mod.characters) {
      const url = ch.gltfUrl?.trim();
      if (!url) continue;
      const entry = { id: ch.id, name: ch.name, gltfUrl: url };
      all.push(entry);
      if (ch.skills.some((s) => s.skillId === skill.id)) learn.push(entry);
    }
    return { learners: learn, allModelChars: all };
  }, [mod.characters, skill.id]);

  const activeRefUrl =
    selectedRefUrl && allModelChars.some((c) => c.gltfUrl === selectedRefUrl)
      ? selectedRefUrl
      : learners[0]?.gltfUrl ?? allModelChars[0]?.gltfUrl ?? '';

  const urlsToInspect = useMemo(() => {
    const set = new Set<string>();
    for (const l of learners) set.add(l.gltfUrl);
    if (activeRefUrl) set.add(activeRefUrl);
    return Array.from(set);
  }, [learners, activeRefUrl]);

  useEffect(() => {
    let cancelled = false;
    for (const url of urlsToInspect) {
      if (clipsByUrl[url] !== undefined) continue;
      void inspectModelClipNames(url).then((list) => {
        if (cancelled) return;
        setClipsByUrl((prev) =>
          prev[url] !== undefined ? prev : { ...prev, [url]: list.map((c) => c.name) }
        );
      });
    }
    return () => {
      cancelled = true;
    };
  }, [urlsToInspect, clipsByUrl]);

  const unionGlbClips = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const url of urlsToInspect) {
      for (const cn of clipsByUrl[url] ?? []) {
        if (!seen.has(cn)) {
          seen.add(cn);
          out.push(cn);
        }
      }
    }
    return out;
  }, [urlsToInspect, clipsByUrl]);

  const sameCategoryCount = useMemo(
    () => mod.skills.filter((s) => s.category === skill.category && s.id !== skill.id).length,
    [mod.skills, skill.category, skill.id]
  );

  const hasAnyBinding = Boolean(
    (skill.customMotionClips && Object.values(skill.customMotionClips).some(Boolean)) ||
      (skill.motion && Object.values(skill.motion).some((v) => v !== undefined))
  );

  const getSlotMissingTargets = (slotKey: keyof CustomSkillMotionClips, val: string): string[] => {
    if (!val.trim()) return [];
    const clipId = parseCustomClipRef(val);
    if (clipId) {
      return customClips.some((c) => c.id === clipId) ? [] : [tr('动画库片段缺失')];
    }
    const targets = learners.length > 0 ? learners : activeRefUrl ? allModelChars.filter((c) => c.gltfUrl === activeRefUrl).slice(0, 1) : [];
    const missing: string[] = [];
    for (const ch of targets) {
      // Respect per-model skillClipMap override
      if (mod.modelProfiles?.[ch.gltfUrl]?.skillClipMap?.[skill.id]?.[slotKey]) continue;
      const list = clipsByUrl[ch.gltfUrl];
      if (!list || list.length === 0) continue;
      if (!clipNameMatchesList(list, val)) {
        missing.push(ch.name);
      }
    }
    return missing;
  };

  const handlePreviewSlot = (val: string) => {
    if (!val) return;
    setShowPreview(true);
    const clipId = parseCustomClipRef(val);
    if (clipId) {
      const def = customClips.find((c) => c.id === clipId) ?? null;
      setPreviewClipName('');
      setPreviewCustomClip(def);
    } else {
      setPreviewCustomClip(null);
      setPreviewClipName('');
      requestAnimationFrame(() => setPreviewClipName(val));
    }
  };

  return (
    <div className="space-y-2 border-t border-stone-800/80 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-sky-200">{tr('招式动作绑定')}</span>
          {allModelChars.length > 0 && (
            <select
              value={activeRefUrl}
              onChange={(e) => setSelectedRefUrl(e.target.value)}
              className="max-w-[180px] rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-200"
              title={tr('选择参考角色模型以获取 GLB 动画列表和试播')}
            >
              {learners.length > 0 && (
                <optgroup label={tr('使用该武学的角色')}>
                  {learners.map((c) => (
                    <option key={`l-${c.id}`} value={c.gltfUrl}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={tr('其他角色模型')}>
                {allModelChars
                  .filter((c) => !learners.some((l) => l.id === c.id))
                  .map((c) => (
                    <option key={`a-${c.id}`} value={c.gltfUrl}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            className="flex items-center gap-1 rounded border border-sky-600/60 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/20"
          >
            <Film className="h-3 w-3" /> {tr('动画库')} ({customClips.length})
          </button>
          {sameCategoryCount > 0 && hasAnyBinding && (
            <button
              type="button"
              onClick={() => {
                setBatchOpen((v) => !v);
                setBatchStatus('');
              }}
              className="flex items-center gap-1 rounded border border-amber-600/60 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/20"
            >
              <Copy className="h-3 w-3" /> {tr('批量套用到同系别 ({count})', { count: sameCategoryCount })}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[10px] text-stone-300 hover:text-white"
          >
            {showPreview ? tr('收起动作预览') : tr('预览角色动作')}
          </button>
        </div>
      </div>

      {batchOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-700/50 bg-amber-950/25 px-2.5 py-1.5 text-[10px]">
          <span className="text-amber-200">
            {tr('将当前武学的动作绑定套用到其他 {count} 门同系别武学：', { count: sameCategoryCount })}
          </span>
          <button
            type="button"
            onClick={() => {
              let count = 0;
              mutateMod((d) => {
                const src = d.skills.find((x) => x.id === skill.id);
                if (src) count = applySkillMotionBindingsToCategory(d.skills, src, 'fill-empty', true).updatedCount;
              });
              setBatchStatus(tr('已更新 {count} 门同系别武学（仅填充空槽位）', { count }));
              setBatchOpen(false);
            }}
            className="rounded border border-emerald-600/60 bg-emerald-500/15 px-2 py-0.5 text-emerald-200 hover:bg-emerald-500/25"
          >
            {tr('仅填充空槽位')}
          </button>
          <button
            type="button"
            onClick={() => {
              let count = 0;
              mutateMod((d) => {
                const src = d.skills.find((x) => x.id === skill.id);
                if (src) count = applySkillMotionBindingsToCategory(d.skills, src, 'overwrite', true).updatedCount;
              });
              setBatchStatus(tr('已覆盖更新 {count} 门同系别武学', { count }));
              setBatchOpen(false);
            }}
            className="rounded border border-amber-500/60 bg-amber-500/20 px-2 py-0.5 text-amber-100 hover:bg-amber-500/30"
          >
            {tr('覆盖同系别武学')}
          </button>
        </div>
      )}
      {batchStatus && <div className="text-[10px] text-emerald-300">{batchStatus}</div>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {SKILL_CLIP_SLOTS.map((slot) => {
          const val = skill.customMotionClips?.[slot.key] ?? '';
          const missing = getSlotMissingTargets(slot.key, val);
          const hasOptions = unionGlbClips.length > 0 || customClips.length > 0;
          const setVal = (nextVal: string) => {
            mutateMod((d) => {
              const s = d.skills.find((x) => x.id === skill.id);
              if (!s) return;
              const next = { ...(s.customMotionClips ?? {}) };
              if (nextVal) next[slot.key] = nextVal;
              else delete next[slot.key];
              s.customMotionClips = Object.keys(next).length > 0 ? next : undefined;
            });
          };
          return (
            <div key={slot.key} className="space-y-1 text-[10px] text-stone-400">
              <div className="flex items-center justify-between">
                <span>{tr(slot.label)}</span>
                <button
                  type="button"
                  disabled={!val}
                  onClick={() => handlePreviewSlot(val)}
                  className="flex items-center gap-0.5 rounded border border-sky-700/50 bg-sky-950/40 px-1 py-0.5 text-[9px] text-sky-200 hover:bg-sky-900/50 disabled:opacity-30"
                  title={tr('试播')}
                >
                  <Play className="h-2.5 w-2.5" />
                </button>
              </div>
              {hasOptions ? (
                <select
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  className={`w-full rounded border bg-stone-950 px-1 py-1 text-[10px] text-stone-100 ${
                    missing.length > 0 ? 'border-rose-500/80' : 'border-stone-700'
                  }`}
                >
                  <option value="">{tr('默认')}</option>
                  {customClips.length > 0 && (
                    <optgroup label={tr('MOD 自定义动画库')}>
                      {customClips.map((c) => (
                        <option key={c.id} value={makeCustomClipRef(c.id)}>
                          [库] {c.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {unionGlbClips.length > 0 && (
                    <optgroup label={tr('角色模型 GLB 片段')}>
                      {unionGlbClips.map((cn) => (
                        <option key={cn} value={cn}>
                          {cn}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {val &&
                    !unionGlbClips.includes(val) &&
                    !customClips.some((c) => makeCustomClipRef(c.id) === val) && (
                      <option value={val}>{val}</option>
                    )}
                </select>
              ) : (
                <input
                  value={val}
                  placeholder={tr('GLB 片段名')}
                  onChange={(e) => setVal(e.target.value.trim())}
                  className={`w-full rounded border bg-stone-950 px-1.5 py-1 text-[10px] text-stone-100 ${
                    missing.length > 0 ? 'border-rose-500/80' : 'border-stone-700'
                  }`}
                />
              )}
              {missing.length > 0 && (
                <div
                  className="flex items-start gap-0.5 text-[9px] text-amber-300"
                  title={missing.join(', ')}
                >
                  <AlertTriangle className="mt-0.5 h-2.5 w-2.5 shrink-0 text-rose-400" />
                  <span className="truncate">
                    {tr('缺失：{names}', { names: missing.join('、') })}
                  </span>
                </div>
              )}
              <input
                type="number"
                value={skill.motion?.[slot.key] ?? ''}
                placeholder={tr('动作库ID')}
                onChange={(e) => {
                  const raw = e.target.value;
                  mutateMod((d) => {
                    const s = d.skills.find((x) => x.id === skill.id);
                    if (!s) return;
                    const next = { ...(s.motion ?? {}) };
                    if (raw === '') delete next[slot.key];
                    else next[slot.key] = Number(raw);
                    s.motion = Object.keys(next).length > 0 ? next : undefined;
                  });
                }}
                className="w-full rounded border border-stone-800 bg-stone-950/70 px-1.5 py-0.5 font-mono text-[10px] text-stone-300"
              />
            </div>
          );
        })}
      </div>

      {showPreview && (
        <Model3DInteractivePreview
          url={activeRefUrl || undefined}
          preset="character"
          height={210}
          title={
            previewCustomClip
              ? tr('试播：{name}', { name: previewCustomClip.name })
              : tr('招式动作预览')
          }
          avatarConfig={
            activeRefUrl ? mod.modelProfiles?.[activeRefUrl]?.humanoidAvatar : undefined
          }
          selectedClipOverride={previewClipName}
          previewCustomClip={previewCustomClip}
        />
      )}

      <CustomClipLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        defaultPreviewUrl={activeRefUrl || undefined}
      />
    </div>
  );
};
