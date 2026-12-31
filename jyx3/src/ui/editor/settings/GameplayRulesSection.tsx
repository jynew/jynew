import React, { useMemo, useState } from 'react';
import {
  Backpack,
  Compass,
  ExternalLink,
  FileCode2,
  Gauge,
  Plus,
  RotateCcw,
  Sparkles,
  Swords,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { useResolvedAssetUrl } from '../../../assets/assetResolver';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getPortraitUrl,
} from '../../../assets/jyx2Assets';
import { ensureJyx2MetaDefaults } from '../../../core/editor/projectSettingsSearch';
import {
  DEFAULT_EXPLORE_PLAYER_SPEED,
  DEFAULT_WORLD_MAP_PLAYER_SPEED,
} from '../../../core/rules/modRules';
import { sortScriptKeys } from '../../../core/editor/scriptWorkspace';
import { useEditorStore } from '../../../store/editorStore';
import {
  FieldLabel,
  QuantityStepper,
  SettingsCard,
  SettingsToggleRow,
} from './SettingsWidgets';
import { ModSettingsSection } from './ModSettingsSection';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

const CharacterMiniPortrait: React.FC<{
  portraitId: string;
  name: string;
  headPrefix: string;
  sizeClass?: string;
}> = ({ portraitId, name, headPrefix, sizeClass = 'h-10 w-10' }) => {
  useLocale();
  const asyncUrl = useResolvedAssetUrl(portraitId);
  const src =
    asyncUrl && asyncUrl !== portraitId
      ? asyncUrl
      : getPortraitUrl(portraitId, name, headPrefix);
  return (
    <img
      src={src}
      alt={name}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(portraitId, name);
      }}
      className={`${sizeClass} shrink-0 rounded-lg border border-stone-700 bg-stone-950 object-cover`}
    />
  );
};

const ItemMiniIcon: React.FC<{ iconId: string; name: string }> = ({ iconId, name }) => {
  useLocale();
  const asyncUrl = useResolvedAssetUrl(iconId);
  const src = asyncUrl && asyncUrl !== iconId ? asyncUrl : getItemIconUrl(iconId);
  return (
    <img
      src={src}
      alt={name}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).src = getFallbackItemIconUrl(iconId);
      }}
      className="h-8 w-8 shrink-0 rounded-lg border border-stone-700 bg-stone-950 object-contain p-0.5"
    />
  );
};

const SILVER_PRESETS = [0, 200, 500, 1000, 5000] as const;
const SPEED_PRESETS = [0.75, 1, 1.5, 2, 3, 4] as const;

export const GameplayRulesSection: React.FC = () => {
  useLocale();
  const { mod, mutateMod, setActiveTab, setSelectedSceneId, setSelectedLuaScriptKey } =
    useEditorStore();
  const [partyCandidateId, setPartyCandidateId] = useState('');

  const jm = mod.jyx2Meta;
  const headPrefix = jm?.assetHeadPrefix || 'head';
  const preset = mod.preset ?? 'classic-wuxia';
  const scriptKeys = useMemo(() => sortScriptKeys(Object.keys(mod.scripts ?? {})), [mod.scripts]);

  const protagonist = useMemo(
    () => mod.characters.find((c) => c.id === mod.protagonistId) ?? mod.characters[0],
    [mod.characters, mod.protagonistId]
  );

  const availablePartyCandidates = useMemo(
    () =>
      mod.characters.filter(
        (c) => c.id !== mod.protagonistId && !mod.startingPartyIds.includes(c.id)
      ),
    [mod.characters, mod.protagonistId, mod.startingPartyIds]
  );

  const battleTimeScale = jm?.battleTimeScale ?? 1;
  const hasExplicitBattleSpeed = typeof jm?.battleTimeScale === 'number';
  const hasExploreSpeed = typeof mod.rules?.explorePlayerSpeed === 'number';
  const explorePlayerSpeed = mod.rules?.explorePlayerSpeed ?? DEFAULT_EXPLORE_PLAYER_SPEED;
  const hasWorldMapSpeed = typeof mod.rules?.worldMapPlayerSpeed === 'number';
  const worldMapPlayerSpeed = mod.rules?.worldMapPlayerSpeed ?? DEFAULT_WORLD_MAP_PLAYER_SPEED;

  const handleAddPartyMember = () => {
    const targetId = partyCandidateId || availablePartyCandidates[0]?.id;
    if (!targetId) return;
    mutateMod((d) => {
      if (!d.startingPartyIds.includes(targetId)) {
        d.startingPartyIds.push(targetId);
      }
    });
    setPartyCandidateId('');
  };

  return (
    <div className="space-y-4">
      {/* 1. Gameplay Preset & Entry Script */}
      <SettingsCard
        title={t('玩法规则预设与脚本入口')}
        subtitle={t('控制 MOD 默认继承的底层规则集，以及 TypeScript / Lua 扩展入口脚本')}
        icon={<FileCode2 className="h-4 w-4" />}
        action={
          <button
            type="button"
            onClick={() => {
              if (mod.entryScript && mod.scripts?.[mod.entryScript] !== undefined) {
                setSelectedLuaScriptKey(mod.entryScript);
              }
              setActiveTab('events');
            }}
            className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[11px] text-stone-300 transition hover:border-amber-500/60 hover:text-amber-200"
          >
            {t('前往脚本编辑器')} <ExternalLink className="h-3 w-3" />
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <FieldLabel label={t('玩法预设框架')} schemaKey="preset" />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(
                [
                  {
                    id: 'classic-wuxia' as const,
                    title: t('经典武侠规则 (classic-wuxia)'),
                    desc: t('继承完整的《群侠传，启动！》武侠数值体系、战棋招式计算、内力轻功与修炼规则（推荐默认）。'),
                  },
                  {
                    id: 'blank' as const,
                    title: t('空白沙盒框架 (blank)'),
                    desc: t('最小化内置规则干扰，适合通过 TypeScript SDK 完全自定义战斗、肉鸽或全新玩法。'),
                  },
                ] as const
              ).map((opt) => {
                const active = preset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        d.preset = opt.id;
                      })
                    }
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/12 ring-1 ring-amber-500/30'
                        : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-bold ${
                          active ? 'text-amber-200' : 'text-stone-200'
                        }`}
                      >
                        {opt.title}
                      </span>
                      <span
                        className={`h-3.5 w-3.5 rounded-full border-2 ${
                          active
                            ? 'border-amber-400 bg-amber-400 shadow-[inset_0_0_0_2px_#1c1917]'
                            : 'border-stone-600'
                        }`}
                      />
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-stone-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel
                label={t('入口脚本键')}
                schemaKey="entryScript"
                hint={t('默认自动加载 scripts/index.ts')}
              />
              <div className="flex gap-1.5">
                <select
                  value={mod.entryScript ?? ''}
                  onChange={(e) =>
                    mutateMod((d) => {
                      d.entryScript = e.target.value || undefined;
                    })
                  }
                  className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="">{t('默认自动（index，如存在）')}</option>
                  {scriptKeys.map((k) => (
                    <option key={k} value={k}>
                      scripts/{k}.ts
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-end">
              <div className="w-full rounded-lg border border-stone-800 bg-stone-950/70 px-3 py-2 text-[11px] text-stone-400">
                {t('当前工程共包含')}{' '}
                <strong className="font-mono text-amber-300">{scriptKeys.length}</strong> {t('个脚本文件')}
                {scriptKeys.includes('index') && (
                  <span className="ml-1.5 rounded bg-emerald-950/70 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    {t('已检测到 index 入口')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </SettingsCard>

      {/* 2. Spawn Point & Protagonist */}
      <SettingsCard
        title={t('开局出生点、主角与货币配置')}
        subtitle={t('设定新游戏开局落点场景、大地图返回点、默认主角与初始银两')}
        icon={<Compass className="h-4 w-4" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <FieldLabel
                label={t('开局出生场景')}
                schemaKey="startSceneId"
                right={
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSceneId(mod.startSceneId);
                      setActiveTab('scene');
                    }}
                    className="text-[10px] text-amber-300 hover:underline"
                  >
                    {t('在 3D 场景中打开 →')}
                  </button>
                }
              />
              <select
                value={mod.startSceneId}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.startSceneId = e.target.value;
                  })
                }
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              >
                {mod.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.isBattleScene ? t('战斗') : t('探索')}] {s.name} ({s.id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <FieldLabel
                label={t('大地图场景')}
                schemaKey="jyx2Meta.worldMapSceneId"
                hint={t('离开普通场景时返回的大地图')}
              />
              <select
                value={jm?.worldMapSceneId ?? ''}
                onChange={(e) =>
                  mutateMod((d) => {
                    ensureJyx2MetaDefaults(d).worldMapSceneId = e.target.value;
                  })
                }
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              >
                <option value="">{t('（未绑定大地图）')}</option>
                {mod.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    [{s.isBattleScene ? t('战斗') : t('探索')}] {s.name} ({s.id})
                  </option>
                ))}
                {jm?.worldMapSceneId && !mod.scenes.some((s) => s.id === jm.worldMapSceneId) && (
                  <option value={jm.worldMapSceneId}>
                    {t('[外部/自定义 ID]')} {jm.worldMapSceneId}
                  </option>
                )}
              </select>
            </div>
          </div>

          {/* Protagonist Preview + Selectors */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
              <FieldLabel
                label={t('开局主角')}
                schemaKey="protagonistId"
                right={
                  <button
                    type="button"
                    onClick={() => setActiveTab('characters')}
                    className="text-[10px] text-amber-300 hover:underline"
                  >
                    {t('编辑角色数值 →')}
                  </button>
                }
              />
              <div className="mt-1.5 flex items-center gap-3">
                {protagonist ? (
                  <CharacterMiniPortrait
                    portraitId={protagonist.portraitId}
                    name={protagonist.name}
                    headPrefix={headPrefix}
                    sizeClass="h-12 w-12"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-stone-800 bg-stone-900">
                    <User className="h-5 w-5 text-stone-600" />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <select
                    value={mod.protagonistId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        d.protagonistId = e.target.value;
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  >
                    {mod.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                  {protagonist && (
                    <div className="flex flex-wrap gap-2 text-[10px] text-stone-400">
                      <span>HP {protagonist.maxHp}</span>
                      <span>MP {protagonist.maxMp}</span>
                      <span>{t('攻')} {protagonist.attack}</span>
                      <span>{t('防')} {protagonist.defence}</span>
                      <span>{t('轻')} {protagonist.qinggong}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-stone-800 bg-stone-950/60 p-3">
              <div>
                <FieldLabel label={t('开局默认主角姓名')} schemaKey="jyx2Meta.defaultRoleName" />
                <input
                  value={jm?.defaultRoleName ?? protagonist?.name ?? t('小虾米')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      ensureJyx2MetaDefaults(d).defaultRoleName = e.target.value;
                    })
                  }
                  placeholder={t('小虾米')}
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <FieldLabel label={t('初始银两')} schemaKey="startingSilver" />
                  <input
                    type="number"
                    min={0}
                    value={mod.startingSilver}
                    onChange={(e) =>
                      mutateMod((d) => {
                        d.startingSilver = Math.max(0, Math.round(Number(e.target.value) || 0));
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                  <div className="mt-1 flex flex-wrap gap-1">
                    {SILVER_PRESETS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() =>
                          mutateMod((d) => {
                            d.startingSilver = v;
                          })
                        }
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                          mod.startingSilver === v
                            ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                            : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <FieldLabel label={t('银两道具 ID')} schemaKey="jyx2Meta.moneyItemId" />
                  <select
                    value={jm?.moneyItemId ?? '174'}
                    onChange={(e) =>
                      mutateMod((d) => {
                        ensureJyx2MetaDefaults(d).moneyItemId = e.target.value;
                      })
                    }
                    className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  >
                    {!mod.items.some((i) => i.id === (jm?.moneyItemId ?? '174')) && (
                      <option value={jm?.moneyItemId ?? '174'}>
                        ID #{jm?.moneyItemId ?? '174'}{t('（自定义）')}
                      </option>
                    )}
                    {mod.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.id})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>
      </SettingsCard>

      {/* 3. Starting Party & Starting Items */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SettingsCard
          title={t('初始队友阵容')}
          subtitle={t('主角之外，新开局自动入队的江湖同伴')}
          icon={<Users className="h-4 w-4" />}
          badge={
            <span className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {mod.startingPartyIds.length} {t('人')}
            </span>
          }
        >
          <div className="space-y-3">
            {mod.startingPartyIds.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-800 bg-stone-950/40 px-4 py-6 text-center text-xs text-stone-500">
                {t('当前为单人开局（无初始队友）')}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {mod.startingPartyIds.map((pid, idx) => {
                  const ch = mod.characters.find((c) => c.id === pid);
                  return (
                    <div
                      key={`${pid}-${idx}`}
                      className="flex items-center gap-2.5 rounded-xl border border-stone-800 bg-stone-950/75 p-2"
                    >
                      {ch ? (
                        <CharacterMiniPortrait
                          portraitId={ch.portraitId}
                          name={ch.name}
                          headPrefix={headPrefix}
                          sizeClass="h-9 w-9"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rose-800/60 bg-rose-950/40 text-rose-300">
                          <User className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-stone-100">
                          {ch?.name ?? t('未知角色 ({pid})', { pid })}
                        </div>
                        <div className="truncate text-[10px] text-stone-500">
                          {ch ? `Lv.${ch.level} · HP ${ch.maxHp}` : t('角色 ID 不存在')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          mutateMod((d) => {
                            d.startingPartyIds.splice(idx, 1);
                          })
                        }
                        aria-label={t('移除队友 {val}', { val: ch?.name ?? pid })}
                        className="rounded-md p-1 text-stone-500 transition hover:bg-rose-950/60 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-2">
              <select
                value={partyCandidateId || availablePartyCandidates[0]?.id || ''}
                onChange={(e) => setPartyCandidateId(e.target.value)}
                disabled={availablePartyCandidates.length === 0}
                className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 disabled:opacity-50"
              >
                {availablePartyCandidates.length === 0 ? (
                  <option value="">{t('无可添加的其余角色')}</option>
                ) : (
                  availablePartyCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={availablePartyCandidates.length === 0}
                onClick={handleAddPartyMember}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> {t('添加队友')}
              </button>
            </div>
          </div>
        </SettingsCard>

        <SettingsCard
          title={t('初始背包道具')}
          subtitle={t('新开局自动放入玩家背包的装备、药品或秘籍')}
          icon={<Backpack className="h-4 w-4" />}
          badge={
            <span className="rounded-md border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
              {mod.startingItems.length} {t('项')}
            </span>
          }
          action={
            <button
              type="button"
              disabled={mod.items.length === 0}
              onClick={() =>
                mutateMod((d) => {
                  const firstId = d.items[0]?.id;
                  if (firstId) d.startingItems.push({ itemId: firstId, count: 1 });
                })
              }
              className="flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> {t('添加道具')}
            </button>
          }
        >
          <div className="space-y-2">
            {mod.startingItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-800 bg-stone-950/40 px-4 py-6 text-center text-xs text-stone-500">
                {t('暂无初始道具，点击右上角「添加道具」配置开局行囊')}
              </div>
            ) : (
              mod.startingItems.map((entry, idx) => {
                const itemDef = mod.items.find((it) => it.id === entry.itemId);
                return (
                  <div
                    key={`${entry.itemId}-${idx}`}
                    className="flex items-center gap-2 rounded-xl border border-stone-800 bg-stone-950/75 p-2"
                  >
                    {itemDef ? (
                      <ItemMiniIcon iconId={itemDef.iconId} name={itemDef.name} />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-800/60 bg-rose-950/40 text-rose-300">
                        <Sparkles className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <select
                      value={entry.itemId}
                      onChange={(e) =>
                        mutateMod((d) => {
                          if (d.startingItems[idx]) d.startingItems[idx].itemId = e.target.value;
                        })
                      }
                      className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100"
                    >
                      {!itemDef && (
                        <option value={entry.itemId}>{t('未知道具 (')}{entry.itemId})</option>
                      )}
                      {mod.items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name} ({it.id})
                        </option>
                      ))}
                    </select>
                    <QuantityStepper
                      value={entry.count}
                      min={1}
                      onChange={(nextCount) =>
                        mutateMod((d) => {
                          if (d.startingItems[idx]) d.startingItems[idx].count = nextCount;
                        })
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          d.startingItems.splice(idx, 1);
                        })
                      }
                      aria-label={t('移除初始道具')}
                      className="rounded-md p-1 text-stone-500 transition hover:bg-rose-950/60 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </SettingsCard>
      </div>

      {/* 4. Combat & Creation Switches */}
      <SettingsCard
        title={t('建角流程与战斗节奏')}
        subtitle={t('控制开局属性摇点流程、AI 全自动战斗模式与战棋动画全局时间倍率')}
        icon={<Swords className="h-4 w-4" />}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SettingsToggleRow
              label={t('启用开局随机属性摇点')}
              schemaKey="jyx2Meta.useJyx2Roller"
              description={t('开启后，玩家在标题屏新建存档时可多次随机重摇主角资质、攻防与兵器系数。')}
              checked={jm?.useJyx2Roller ?? true}
              onChange={(checked) =>
                mutateMod((d) => {
                  ensureJyx2MetaDefaults(d).useJyx2Roller = checked;
                })
              }
            />
            <SettingsToggleRow
              label={t('全自动战斗模式')}
              schemaKey="jyx2Meta.autoBattleOnly"
              description={t('开启后，战棋战斗由 AI 自动托管执行，适合肉鸽构筑或自动演武类玩法。')}
              checked={jm?.autoBattleOnly ?? false}
              accent="emerald"
              onChange={(checked) =>
                mutateMod((d) => {
                  ensureJyx2MetaDefaults(d).autoBattleOnly = checked;
                })
              }
            />
          </div>

          <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-semibold text-stone-100">{t('战斗动画时间倍率')}</span>
                <code className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-500">
                  jyx2Meta.battleTimeScale
                </code>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-200">
                  {battleTimeScale.toFixed(2).replace(/\.00$/, '')}×
                  {!hasExplicitBattleSpeed && (
                    <span className="ml-1 font-sans text-[10px] font-normal text-amber-300/70">
                      {t('(默认)')}
                    </span>
                  )}
                </span>
                {hasExplicitBattleSpeed && (
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        if (d.jyx2Meta) d.jyx2Meta.battleTimeScale = undefined;
                      })
                    }
                    className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-400 hover:text-white"
                    title={t('重置为未指定默认倍率')}
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> {t('重置')}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.25}
                value={battleTimeScale}
                onChange={(e) =>
                  mutateMod((d) => {
                    ensureJyx2MetaDefaults(d).battleTimeScale = Number(e.target.value);
                  })
                }
                className="h-1.5 min-w-[180px] flex-1 cursor-pointer accent-amber-500"
              />
              <div className="flex flex-wrap items-center gap-1">
                {SPEED_PRESETS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        ensureJyx2MetaDefaults(d).battleTimeScale = sp;
                      })
                    }
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                      hasExplicitBattleSpeed && Math.abs(battleTimeScale - sp) < 0.01
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200 font-bold'
                        : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-700 hover:text-stone-200'
                    }`}
                  >
                    {sp}×
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Player movement speed for explore scenes & world map (#1569) */}
          <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-semibold text-stone-100">{t('探索场景玩家移动速度')}</span>
                <code className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-500">
                  rules.explorePlayerSpeed
                </code>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-bold text-emerald-200">
                  {explorePlayerSpeed.toFixed(1).replace(/\.0$/, '')} m/s
                  {!hasExploreSpeed && (
                    <span className="ml-1 font-sans text-[10px] font-normal text-emerald-300/70">
                      {t('(默认)')}
                    </span>
                  )}
                </span>
                {hasExploreSpeed && (
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        if (!d.rules) return;
                        delete d.rules.explorePlayerSpeed;
                        if (Object.keys(d.rules).length === 0) delete d.rules;
                      })
                    }
                    className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-400 hover:text-white"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> {t('重置')}
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={2}
                max={30}
                step={0.5}
                value={explorePlayerSpeed}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.rules = { ...(d.rules ?? {}), explorePlayerSpeed: Number(e.target.value) };
                  })
                }
                className="h-1.5 min-w-[180px] flex-1 cursor-pointer accent-emerald-500"
              />
              <div className="flex flex-wrap items-center gap-1">
                {[5, 7.8, 10, 12, 16].map((sp) => (
                  <button
                    key={`exp-${sp}`}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        d.rules = { ...(d.rules ?? {}), explorePlayerSpeed: sp };
                      })
                    }
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                      hasExploreSpeed && Math.abs(explorePlayerSpeed - sp) < 0.05
                        ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200 font-bold'
                        : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-700 hover:text-stone-200'
                    }`}
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-stone-800/80 pt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-sky-400" />
                <span className="text-xs font-semibold text-stone-100">{t('江湖大地图玩家移动速度')}</span>
                <code className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-500">
                  rules.worldMapPlayerSpeed
                </code>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-mono text-xs font-bold text-sky-200">
                  {worldMapPlayerSpeed.toFixed(1).replace(/\.0$/, '')} m/s
                  {!hasWorldMapSpeed && (
                    <span className="ml-1 font-sans text-[10px] font-normal text-sky-300/70">
                      {t('(默认)')}
                    </span>
                  )}
                </span>
                {hasWorldMapSpeed && (
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        if (!d.rules) return;
                        delete d.rules.worldMapPlayerSpeed;
                        if (Object.keys(d.rules).length === 0) delete d.rules;
                      })
                    }
                    className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-400 hover:text-white"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> {t('重置')}
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="range"
                min={2}
                max={30}
                step={0.5}
                value={worldMapPlayerSpeed}
                onChange={(e) =>
                  mutateMod((d) => {
                    d.rules = { ...(d.rules ?? {}), worldMapPlayerSpeed: Number(e.target.value) };
                  })
                }
                className="h-1.5 min-w-[180px] flex-1 cursor-pointer accent-sky-500"
              />
              <div className="flex flex-wrap items-center gap-1">
                {[8, 12, 16, 20, 24].map((sp) => (
                  <button
                    key={`wm-${sp}`}
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        d.rules = { ...(d.rules ?? {}), worldMapPlayerSpeed: sp };
                      })
                    }
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                      hasWorldMapSpeed && Math.abs(worldMapPlayerSpeed - sp) < 0.05
                        ? 'border-sky-500/60 bg-sky-500/20 text-sky-200 font-bold'
                        : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-700 hover:text-stone-200'
                    }`}
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </SettingsCard>

      {/* 5. Declarative MOD settings */}
      <ModSettingsSection />
    </div>
  );
};
