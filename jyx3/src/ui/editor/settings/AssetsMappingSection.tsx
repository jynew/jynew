import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Layers,
  Music,
  Plus,
  Search,
  Tags,
  Trash2,
} from 'lucide-react';
import { audioEngine, resolveModMusicPrefix } from '../../../assets/audioEngine';
import { getFallbackPortraitUrl, getPortraitUrl } from '../../../assets/jyx2Assets';
import { isLocalModAssetPath, useResolvedAsset } from '../../../assets/assetResolver';
import { ensureJyx2MetaDefaults } from '../../../core/editor/projectSettingsSearch';
import { useEditorStore } from '../../../store/editorStore';
import { FieldLabel, SettingsCard } from './SettingsWidgets';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

const HEAD_BANK_PRESETS = [
  { value: 'head', label: '标准金庸头像库 (head)', desc: '覆盖完整原版 200+ 角色头像' },
  { value: 'sample-head', label: '渡城样例头像库 (sample-head)', desc: '官方案例渡城残魂传专属头像集' },
  { value: 'roguelike-head', label: '肉鸽头像库 (roguelike-head)', desc: '肉鸽玩法专属角色头像扩展集' },
] as const;

const MUSIC_BANK_PRESETS = [
  { value: 'musics', label: '经典金庸原声 (musics)', desc: '内置通用 JYX2 全量配乐库' },
  { value: 'sample-musics', label: '渡城残魂原声 (sample-musics)', desc: '官方案例渡城残魂传专属配乐' },
  { value: 'roguelike-musics', label: '肉鸽专属原声 (roguelike-musics)', desc: '无限肉鸽 DEMO 专属高燃配乐' },
] as const;

const ASSET_CATEGORY_LABELS: Record<string, string> = {
  prop: '3D 场景物件',
  character: '3D 角色模型',
  scene: '3D 整场景模型',
  chest: '宝箱模型',
  portrait: '角色头像',
  icon: '道具图标',
  ui: 'UI / 封面图片',
  audio: '自定义音频',
  vfx: '特效贴图',
};

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AssetsMappingSection: React.FC = () => {
  useLocale();
  const { mod, mutateMod, setActiveTab } = useEditorStore();
  const jm = mod.jyx2Meta;
  const headPrefix = jm?.assetHeadPrefix || 'head';
  const musicPrefix = resolveModMusicPrefix(mod);

  const [nameFixOpen, setNameFixOpen] = useState(false);
  const [nameFixQuery, setNameFixQuery] = useState('');
  const [newFixId, setNewFixId] = useState('');
  const [newFixName, setNewFixName] = useState('');

  const samplePreviewIds = useMemo(() => {
    const ids = mod.characters
      .map((c) => ({ id: c.portraitId, name: c.name }))
      .filter((x) => Boolean(x.id))
      .slice(0, 6);
    if (ids.length > 0) return ids;
    return [
      { id: '0', name: t('示例 0') },
      { id: '1', name: t('示例 1') },
      { id: '2', name: t('示例 2') },
    ];
  }, [mod.characters]);

  const storyFixEntries = useMemo(() => {
    const entries = Object.entries(jm?.storyIdNameFixes ?? {});
    entries.sort((a, b) => {
      const na = Number(a[0]);
      const nb = Number(b[0]);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a[0].localeCompare(b[0]);
    });
    const q = nameFixQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      ([id, name]) => id.toLowerCase().includes(q) || name.toLowerCase().includes(q)
    );
  }, [jm?.storyIdNameFixes, nameFixQuery]);

  const totalFixCount = Object.keys(jm?.storyIdNameFixes ?? {}).length;

  const assetBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    let totalBytes = 0;
    for (const a of mod.assets ?? []) {
      counts[a.category] = (counts[a.category] ?? 0) + 1;
      totalBytes += a.sizeBytes ?? 0;
    }
    return {
      totalCount: (mod.assets ?? []).length,
      totalBytes,
      counts,
    };
  }, [mod.assets]);

  const applyMusicPrefix = (nextVal: string) => {
    const cleaned = nextVal.trim();
    const resolved = cleaned || 'musics';
    mutateMod((d) => {
      ensureJyx2MetaDefaults(d).assetMusicPrefix = cleaned || undefined;
    });
    audioEngine.setMusicPrefix(resolved);
  };

  const handleAddNameFix = () => {
    const id = newFixId.trim();
    const name = newFixName.trim();
    if (!id || !name) return;
    mutateMod((d) => {
      const meta = ensureJyx2MetaDefaults(d);
      if (!meta.storyIdNameFixes) meta.storyIdNameFixes = {};
      meta.storyIdNameFixes[id] = name;
    });
    setNewFixId('');
    setNewFixName('');
    setNameFixOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* 1. Portrait & Music Bank Prefixes */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SettingsCard
          title={t('角色头像图集库')}
          subtitle={t('决定数字编号头像（如 portraitId = \'0\'）从哪个图集目录读取')}
          icon={<ImageIcon className="h-4 w-4" />}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {HEAD_BANK_PRESETS.map((p) => {
                const active = headPrefix === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        ensureJyx2MetaDefaults(d).assetHeadPrefix = p.value;
                      })
                    }
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/15'
                        : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-stone-100">{t(p.label)}</div>
                    <div className="mt-0.5 text-[10px] text-stone-400">{t(p.desc)}</div>
                  </button>
                );
              })}
            </div>

            <div>
              <FieldLabel label={t('自定义图集目录前缀')} schemaKey="jyx2Meta.assetHeadPrefix" />
              <input
                value={headPrefix}
                onChange={(e) =>
                  mutateMod((d) => {
                    ensureJyx2MetaDefaults(d).assetHeadPrefix = e.target.value || 'head';
                  })
                }
                placeholder={t('head 或 sample-head')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            {/* Live mini sample preview strip */}
            <div className="rounded-xl border border-stone-800/80 bg-stone-950/60 p-2.5">
              <div className="mb-2 text-[10px] text-stone-400">
                {t('实时图集采样预览（基于当前 MOD 前')} {samplePreviewIds.length} {t('名角色）')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {samplePreviewIds.map((item, i) => (
                  <div
                    key={`${item.id}-${i}`}
                    className="flex items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-900/90 py-1 pr-2 pl-1"
                  >
                    <PortraitSampleImg id={item.id} name={item.name} headPrefix={headPrefix} />
                    <span className="max-w-[68px] truncate text-[10px] text-stone-300">
                      {item.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </SettingsCard>

        <SettingsCard
          title={t('背景音乐库与外链基址')}
          subtitle={t('控制数字乐曲编号加载路径，以及可选的远程 CDN 资源镜像地址')}
          icon={<Music className="h-4 w-4" />}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {MUSIC_BANK_PRESETS.map((p) => {
                const active = musicPrefix === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => applyMusicPrefix(p.value)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/15'
                        : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-stone-100">{t(p.label)}</div>
                    <div className="mt-0.5 text-[10px] text-stone-400">{t(p.desc)}</div>
                  </button>
                );
              })}
            </div>

            <div>
              <FieldLabel
                label={t('背景音乐目录前缀')}
                schemaKey="jyx2Meta.assetMusicPrefix"
                hint={t('切换后即时同步音频引擎')}
              />
              <input
                value={musicPrefix}
                onChange={(e) => applyMusicPrefix(e.target.value)}
                placeholder={t('留空默认 musics，或填写 roguelike-musics')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="pt-1">
              <FieldLabel
                label={t('外部资源根地址（可选 CDN）')}
                schemaKey="jyx2Meta.assetBaseUrl"
                hint={t('留空则优先读取本地与内置资源')}
              />
              <div className="relative">
                <Globe className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
                <input
                  value={jm?.assetBaseUrl ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      ensureJyx2MetaDefaults(d).assetBaseUrl = e.target.value.trim() || undefined;
                    })
                  }
                  placeholder="https://cdn.example.com/jyx3-assets/"
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 py-1.5 pr-3 pl-8 font-mono text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </SettingsCard>
      </div>

      {/* 2. Story ID Name Fixes */}
      <SettingsCard
        title={t('剧情人物 ID 改名映射')}
        subtitle={t('兼容旧版剧情对话/脚本中按角色数字 ID 引用的人名覆写表')}
        icon={<Tags className="h-4 w-4" />}
        badge={
          <span className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 font-mono text-[10px] text-amber-200">
            {totalFixCount} {t('条映射')}
          </span>
        }
        action={
          <button
            type="button"
            onClick={() => setNameFixOpen((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[11px] text-stone-200 transition hover:border-amber-500/60 hover:text-amber-200"
          >
            {nameFixOpen ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> {t('收起列表')}
              </>
            ) : (
              <>
                <ChevronRight className="h-3.5 w-3.5" /> {t('展开管理 (')}{totalFixCount})
              </>
            )}
          </button>
        }
      >
        <div className="space-y-3">
          {/* Quick Add Row (always accessible) */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newFixId}
              onChange={(e) => setNewFixId(e.target.value)}
              placeholder={t('角色 ID（如 100）')}
              className="w-36 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            />
            <input
              value={newFixName}
              onChange={(e) => setNewFixName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddNameFix();
              }}
              placeholder={t('显示名称（如 莫穿林）')}
              className="min-w-[160px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={!newFixId.trim() || !newFixName.trim()}
              onClick={handleAddNameFix}
              className="flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> {t('添加 / 覆盖')}
            </button>
          </div>

          {nameFixOpen && (
            <div className="space-y-2.5 pt-1">
              {totalFixCount > 6 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
                  <input
                    value={nameFixQuery}
                    onChange={(e) => setNameFixQuery(e.target.value)}
                    placeholder={t('按 ID 或人物名称筛选映射...')}
                    className="w-full rounded-lg border border-stone-700 bg-stone-950 py-1.5 pr-3 pl-8 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              )}

              {storyFixEntries.length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-800 py-5 text-center text-xs text-stone-500">
                  {totalFixCount === 0 ? t('暂无剧情人物改名映射') : t('没有匹配的映射条目')}
                </div>
              ) : (
                <div className="grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {storyFixEntries.map(([id, name]) => (
                    <div
                      key={id}
                      className="flex items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-950/75 px-2 py-1"
                    >
                      <code className="w-12 shrink-0 truncate font-mono text-[11px] text-amber-300">
                        #{id}
                      </code>
                      <input
                        value={name}
                        onChange={(e) =>
                          mutateMod((d) => {
                            const meta = ensureJyx2MetaDefaults(d);
                            if (!meta.storyIdNameFixes) meta.storyIdNameFixes = {};
                            meta.storyIdNameFixes[id] = e.target.value;
                          })
                        }
                        className="min-w-0 flex-1 bg-transparent text-xs text-stone-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          mutateMod((d) => {
                            if (d.jyx2Meta?.storyIdNameFixes) {
                              delete d.jyx2Meta.storyIdNameFixes[id];
                              if (Object.keys(d.jyx2Meta.storyIdNameFixes).length === 0) {
                                d.jyx2Meta.storyIdNameFixes = undefined;
                              }
                            }
                          })
                        }
                        aria-label={t('删除映射 {id}', { id })}
                        className="text-stone-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </SettingsCard>

      {/* 3. Imported Assets Summary */}
      <SettingsCard
        title={t('工程本地资产清单概览')}
        subtitle={t('已导入到本 MOD 工程中的自定义 3D 模型、贴图、头像与音频统计')}
        icon={<Layers className="h-4 w-4" />}
        badge={
          <span className="rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 font-mono text-[10px] text-stone-300">
            {assetBreakdown.totalCount} {t('项 ·')} {formatBytes(assetBreakdown.totalBytes)}
          </span>
        }
        action={
          <button
            type="button"
            onClick={() => setActiveTab('assets')}
            className="flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/25"
          >
            {t('打开资产中心')} <ExternalLink className="h-3 w-3" />
          </button>
        }
      >
        {assetBreakdown.totalCount === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-800 bg-stone-950/40 px-4 py-5 text-center text-xs text-stone-500">
            {t('当前 MOD 全部使用内置素材库，尚未导入自定义外部资产。可前往「资产中心」或在封面工作室直接拖入图片。')}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {Object.entries(assetBreakdown.counts).map(([cat, count]) => (
              <div
                key={cat}
                className="flex items-center gap-2 rounded-lg border border-stone-800 bg-stone-950/80 px-3 py-1.5 text-xs"
              >
                <span className="text-stone-400">{ASSET_CATEGORY_LABELS[cat] ? t(ASSET_CATEGORY_LABELS[cat]) : cat}</span>
                <span className="font-mono font-bold text-amber-300">{count}</span>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>
    </div>
  );
};

const PortraitSampleImg: React.FC<{
  id: string;
  name: string;
  headPrefix: string;
}> = ({ id, name, headPrefix }) => {
  const isLocal = Boolean(id && isLocalModAssetPath(id));
  const { url, pending } = useResolvedAsset(isLocal ? id : '');
  const src = isLocal
    ? pending
      ? ''
      : url || getFallbackPortraitUrl(id, name)
    : getPortraitUrl(id, name, headPrefix);
  if (!src) {
    return <div className="h-7 w-7 animate-pulse rounded bg-stone-950" />;
  }
  return (
    <img
      src={src}
      alt={name}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(id, name);
      }}
      className="h-7 w-7 rounded object-cover"
    />
  );
};
