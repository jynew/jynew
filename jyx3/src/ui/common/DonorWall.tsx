import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Crown, ExternalLink, Heart, History, Sparkles } from 'lucide-react';
import { APP_META } from '../../core/meta/appMeta';
import {
  CURRENT_DONORS_BY_TIER,
  DONOR_TIER_META,
  DONORS_LIST,
  DONORS_SNAPSHOT,
  getDonorInitial,
  JYX2_DONORS_BY_TIER,
  JYX2_DONORS_LIST,
  type DonorEntry,
  type DonorSource,
  type DonorTier,
  type GroupedDonorTier,
} from '../../core/meta/donors';
import { ANONYMOUS_DISPLAY_NAME } from '../../core/meta/donorsCore';
import { t } from '../../core/i18n';
import { useLocale } from './useI18n';

export interface DonorWallProps {
  /** 'dark' for Studio dark modal; 'ink' for rice-paper game/store dialogs */
  variant: 'dark' | 'ink';
  /** Show external GitHub Sponsors / Afdian donate CTA buttons (must be false in desktop/Steam builds) */
  showDonateCta: boolean;
  /** Compact spacing for embedded sheets like TitleScreen info */
  compact?: boolean;
}

const DonorAvatar: React.FC<{
  donor: DonorEntry;
  sizePx: number;
  variant: 'dark' | 'ink';
}> = ({ donor, sizePx, variant }) => {
  const [failed, setFailed] = useState(false);
  const displayName = donor.anonymous ? t(ANONYMOUS_DISPLAY_NAME) : donor.name;
  const initial = getDonorInitial(displayName);

  if (donor.avatarUrl && !failed) {
    return (
      <img
        src={donor.avatarUrl}
        alt={displayName}
        width={sizePx}
        height={sizePx}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={{ width: sizePx, height: sizePx }}
        className="shrink-0 rounded-full object-cover ring-1 ring-amber-500/40"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      style={{ width: sizePx, height: sizePx, fontSize: Math.max(10, Math.round(sizePx * 0.44)) }}
      className={
        variant === 'dark'
          ? 'inline-flex shrink-0 items-center justify-center rounded-full border border-amber-500/45 bg-amber-500/15 font-serif font-bold text-amber-200'
          : 'inline-flex shrink-0 items-center justify-center rounded-full border border-[#a83228]/40 bg-[#a83228]/12 font-serif font-bold text-[#8c231c]'
      }
    >
      {initial}
    </span>
  );
};

function formatSourceLabel(source: DonorSource): string {
  if (source === 'github') return 'GitHub';
  if (source === 'afdian') return t('爱发电');
  return t('社区');
}

function formatDonorOrigin(donor: DonorEntry): string {
  if (donor.period === 'jyx2') return t('JYX2 开发期间捐款');
  return donor.sources.map(formatSourceLabel).join(' · ');
}

function tierCardClasses(tier: DonorTier, variant: 'dark' | 'ink'): string {
  if (variant === 'dark') {
    switch (tier) {
      case 5:
        return 'border-amber-400/55 bg-gradient-to-br from-rose-950/55 via-amber-950/35 to-stone-950/90 hover:border-amber-300/80 px-3 py-2.5';
      case 4:
        return 'border-emerald-500/40 bg-emerald-950/25 hover:border-emerald-400/70 px-2.5 py-2';
      case 3:
        return 'border-sky-500/35 bg-sky-950/20 hover:border-sky-400/65 px-2.5 py-1.5';
      case 2:
        return 'border-amber-500/30 bg-stone-950/75 hover:border-amber-400/60 px-2.5 py-1.5';
      case 1:
      default:
        return 'border-stone-700/80 bg-stone-950/70 hover:border-stone-500 px-2 py-1';
    }
  }

  switch (tier) {
    case 5:
      return 'border-[#b91c1c]/45 bg-gradient-to-br from-[#b91c1c]/12 via-[#d97706]/10 to-transparent hover:border-[#b91c1c]/75 px-3 py-2.5';
    case 4:
      return 'border-[#0f766e]/40 bg-[#0f766e]/8 hover:border-[#0f766e]/70 px-2.5 py-2';
    case 3:
      return 'border-[#1d4ed8]/30 bg-[#1d4ed8]/6 hover:border-[#1d4ed8]/60 px-2.5 py-1.5';
    case 2:
      return 'border-[#b45309]/30 bg-[#b45309]/6 hover:border-[#b45309]/60 px-2.5 py-1.5';
    case 1:
    default:
      return 'border-[#533d2b]/25 bg-[#533d2b]/5 hover:border-[#533d2b]/50 px-2 py-1';
  }
}

function tierHeadingColor(tier: DonorTier, variant: 'dark' | 'ink'): string {
  if (variant === 'dark') {
    switch (tier) {
      case 5:
        return 'text-amber-300';
      case 4:
        return 'text-emerald-300';
      case 3:
        return 'text-sky-300';
      case 2:
        return 'text-amber-200/90';
      case 1:
      default:
        return 'text-stone-300';
    }
  }
  switch (tier) {
    case 5:
      return 'text-[#991b1b]';
    case 4:
      return 'text-[#0f766e]';
    case 3:
      return 'text-[#1e40af]';
    case 2:
      return 'text-[#92400e]';
    case 1:
    default:
      return 'text-[#4a3728]';
  }
}

export const DonorWall: React.FC<DonorWallProps> = ({ variant, showDonateCta, compact = false }) => {
  useLocale();
  const [showAllJyx2, setShowAllJyx2] = useState(!compact);
  const updatedDate = DONORS_SNAPSHOT.updatedAt.slice(0, 10);
  const isDark = variant === 'dark';

  const renderTierGroups = (
    groups: readonly GroupedDonorTier[],
    options?: { compactLowerTiers?: boolean }
  ) => (
    <div className="space-y-3.5">
      {groups.map(({ meta, donors }) => {
        const avatarSize =
          meta.tier === 5 ? 38 : meta.tier === 4 ? 32 : meta.tier === 3 ? 26 : meta.tier === 2 ? 22 : 20;
        const compactPills = Boolean(options?.compactLowerTiers && meta.tier <= 3);
        const useGrid = !compactPills && meta.tier >= 3;
        const gridCols =
          meta.tier === 5
            ? 'grid grid-cols-1 gap-2 sm:grid-cols-2'
            : 'grid grid-cols-2 gap-2 sm:grid-cols-3';

        return (
          <section key={meta.tier} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h4
                className={`flex items-center gap-1.5 text-[11px] font-bold ${tierHeadingColor(
                  meta.tier,
                  variant
                )}`}
              >
                {meta.tier === 5 && <Crown className="h-3.5 w-3.5 shrink-0" />}
                <span>{t(meta.labelKey)}</span>
                <span
                  className={`font-mono text-[10px] font-normal ${
                    isDark ? 'text-stone-400' : 'text-[#6c5844]'
                  }`}
                >
                  (￥{meta.minCny} / ${meta.minUsd})
                </span>
              </h4>
              <span
                className={`font-mono text-[10px] ${
                  isDark ? 'text-stone-500' : 'text-[#6c5844]'
                }`}
              >
                {donors.length}
              </span>
            </div>

            {compactPills ? (
              <div className="flex flex-wrap gap-1.5">
                {donors.map((donor) => {
                  const displayName = donor.anonymous ? t(ANONYMOUS_DISPLAY_NAME) : donor.name;
                  const countSuffix = (donor.count ?? 1) > 1 ? ` ×${donor.count}` : '';
                  const tooltip = `${displayName}${countSuffix} · ${formatDonorOrigin(donor)}${
                    donor.latestDate ? ` · ${donor.latestDate}` : ''
                  }`;
                  return (
                    <span
                      key={donor.id}
                      title={tooltip}
                      className={`inline-flex items-center gap-1 rounded-lg border text-[11px] font-medium transition ${tierCardClasses(
                        meta.tier,
                        variant
                      )} ${isDark ? 'text-stone-200' : 'text-[#2b1f14]'}`}
                    >
                      <span>{displayName}</span>
                      {(donor.count ?? 1) > 1 && (
                        <span
                          className={`font-mono text-[9px] ${
                            isDark ? 'text-stone-400' : 'text-[#6c5844]'
                          }`}
                        >
                          ×{donor.count}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className={useGrid ? gridCols : 'flex flex-wrap gap-1.5'}>
                {donors.map((donor) => {
                  const displayName = donor.anonymous ? t(ANONYMOUS_DISPLAY_NAME) : donor.name;
                  const countSuffix = (donor.count ?? 1) > 1 ? ` ×${donor.count}` : '';
                  const cardClass = `inline-flex items-center gap-2 rounded-xl border transition ${tierCardClasses(
                    meta.tier,
                    variant
                  )}`;

                  const inner = (
                    <>
                      <DonorAvatar donor={donor} sizePx={avatarSize} variant={variant} />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate font-semibold ${
                            meta.tier >= 5 ? 'text-xs' : 'text-[11px]'
                          } ${isDark ? 'text-stone-100' : 'text-[#2b1f14]'}`}
                        >
                          {displayName}
                          {countSuffix && (
                            <span
                              className={`ml-1 font-mono text-[10px] font-normal ${
                                isDark ? 'text-stone-400' : 'text-[#6c5844]'
                              }`}
                            >
                              {countSuffix.trim()}
                            </span>
                          )}
                        </div>
                        {meta.tier >= 4 && (
                          <div
                            className={`mt-0.5 flex flex-wrap items-center gap-1 text-[10px] ${
                              isDark ? 'text-stone-400' : 'text-[#6c5844]'
                            }`}
                          >
                            <span>{formatDonorOrigin(donor)}</span>
                            {donor.latestDate && <span>· {donor.latestDate}</span>}
                          </div>
                        )}
                      </div>
                    </>
                  );

                  return donor.profileUrl ? (
                    <a
                      key={donor.id}
                      href={donor.profileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${cardClass} !no-underline`}
                    >
                      {inner}
                    </a>
                  ) : (
                    <div key={donor.id} className={cardClass}>
                      {inner}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );

  const visibleJyx2Groups = showAllJyx2
    ? JYX2_DONORS_BY_TIER
    : JYX2_DONORS_BY_TIER.filter((g) => g.meta.tier >= 4);
  const hasHiddenJyx2 = JYX2_DONORS_BY_TIER.some((g) => g.meta.tier < 4);

  return (
    <div
      data-testid="donor-wall"
      className={compact ? 'space-y-3 text-xs' : 'space-y-4 text-xs'}
    >
      {/* Header Banner (LeaferJS-inspired support card) */}
      <div
        className={
          isDark
            ? 'rounded-xl border border-rose-500/35 bg-gradient-to-br from-rose-950/35 via-amber-950/20 to-stone-950/90 p-3.5'
            : 'rounded-xl border border-[#a83228]/30 bg-gradient-to-br from-[#a83228]/10 via-[#d97706]/8 to-transparent p-3.5'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`flex items-center gap-1.5 text-xs font-bold ${
              isDark ? 'text-rose-200' : 'text-[#8c231c]'
            }`}
          >
            <Heart className="h-3.5 w-3.5 shrink-0" />
            <span>{t('捐赠与支持者名单')}</span>
          </div>
          <div
            className={`flex flex-wrap items-center gap-2 text-[10px] ${
              isDark ? 'text-stone-400' : 'text-[#5c4836]'
            }`}
          >
            <span>{t('共 {count} 位支持者', { count: DONORS_LIST.length })}</span>
            <span>·</span>
            <span>{t('最近同步：{date}', { date: updatedDate })}</span>
          </div>
        </div>

        <p
          className={`mt-1.5 text-[11px] leading-relaxed ${
            isDark ? 'text-stone-300' : 'text-[#3c2d20]'
          }`}
        >
          {t('本项目核心功能与编辑器永久免费，衷心感谢每一位自愿无偿捐赠的支持者。')}
        </p>

        {showDonateCta && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <a
              href={APP_META.afdianUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="donor-wall-afdian-cta"
              title={t('通过爱发电（微信 / 支付宝）自愿无偿捐赠')}
              className={
                isDark
                  ? 'inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-700/80 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-rose-600'
                  : 'inline-flex items-center gap-1.5 rounded-lg border border-[#991b1b] bg-[#b91c1c] px-3 py-1.5 text-[11px] font-semibold !text-white !no-underline transition hover:bg-[#991b1b]'
              }
            >
              <Heart className="h-3.5 w-3.5" />
              <span>{t('爱发电')}</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
            <a
              href={APP_META.sponsorsUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="donor-wall-github-cta"
              title={t('通过 GitHub Sponsors 自愿赞助项目')}
              className={
                isDark
                  ? 'inline-flex items-center gap-1.5 rounded-lg border border-pink-500/45 bg-pink-950/60 px-3 py-1.5 text-[11px] font-semibold text-pink-200 transition hover:border-pink-400 hover:bg-pink-900/60'
                  : 'inline-flex items-center gap-1.5 rounded-lg border border-[#be185d]/45 bg-[#be185d]/10 px-3 py-1.5 text-[11px] font-semibold !text-[#9d174d] !no-underline transition hover:bg-[#be185d]/18'
              }
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>GitHub Sponsors</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
          </div>
        )}
      </div>

      {/* Current Era Tiered Donor Wall or Empty / Sync Note */}
      {CURRENT_DONORS_BY_TIER.length > 0 ? (
        renderTierGroups(CURRENT_DONORS_BY_TIER)
      ) : JYX2_DONORS_LIST.length === 0 ? (
        <div
          data-testid="donor-wall-empty"
          className={
            isDark
              ? 'rounded-xl border border-dashed border-stone-700 bg-stone-950/60 px-4 py-5 text-center'
              : 'rounded-xl border border-dashed border-[#533d2b]/35 bg-[#533d2b]/4 px-4 py-5 text-center'
          }
        >
          <div
            className={`inline-flex items-center gap-1.5 text-xs font-bold ${
              isDark ? 'text-amber-300' : 'text-[#8c231c]'
            }`}
          >
            <Crown className="h-3.5 w-3.5" />
            <span>{t('虚位以待')}</span>
          </div>
          <p
            className={`mx-auto mt-1.5 max-w-md text-[11px] leading-relaxed ${
              isDark ? 'text-stone-400' : 'text-[#5c4836]'
            }`}
          >
            {t(
              '欢迎成为首批自愿无偿捐赠支持者，名单将通过 GitHub Actions 每 6 小时自动从爱发电与 GitHub Sponsors 同步更新。'
            )}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {[...DONOR_TIER_META].reverse().map((m) => (
              <span
                key={m.tier}
                className={
                  isDark
                    ? 'rounded-full border border-stone-700/80 bg-stone-900 px-2.5 py-0.5 font-mono text-[10px] text-stone-300'
                    : 'rounded-full border border-[#533d2b]/25 bg-[#f7f1e3] px-2.5 py-0.5 font-mono text-[10px] text-[#4a3728]'
                }
              >
                Tier {m.tier} · ￥{m.minCny} / ${m.minUsd}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p
          className={`rounded-lg border border-dashed px-3 py-2 text-[11px] ${
            isDark
              ? 'border-stone-700/80 bg-stone-950/50 text-stone-400'
              : 'border-[#533d2b]/25 bg-[#533d2b]/4 text-[#5c4836]'
          }`}
        >
          {t('爱发电与 GitHub Sponsors 新捐赠将通过 GitHub Actions 每 6 小时自动同步展示于此。')}
        </p>
      )}

      {/* JYX2 Development Era Donors Section */}
      {JYX2_DONORS_BY_TIER.length > 0 && (
        <div
          data-testid="donor-wall-jyx2"
          className={
            isDark
              ? 'space-y-3 rounded-xl border border-amber-500/25 bg-stone-950/55 p-3.5'
              : 'space-y-3 rounded-xl border border-[#8c5a2b]/25 bg-[#f7f1e3]/55 p-3.5'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`flex items-center gap-1.5 text-xs font-bold ${
                isDark ? 'text-amber-200' : 'text-[#7c3f14]'
              }`}
            >
              <History className="h-3.5 w-3.5 shrink-0" />
              <span>{t('JYX2 开发期间捐款名单')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={
                  isDark
                    ? 'rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200'
                    : 'rounded-full border border-[#8c5a2b]/35 bg-[#8c5a2b]/10 px-2 py-0.5 text-[10px] font-semibold text-[#7c3f14]'
                }
              >
                {t('JYX2 开发期间捐款')}
              </span>
              <span
                className={`font-mono text-[10px] ${
                  isDark ? 'text-stone-400' : 'text-[#6c5844]'
                }`}
              >
                2022-03 ~ 2023-02 · {JYX2_DONORS_LIST.length}
              </span>
            </div>
          </div>

          <p
            className={`text-[11px] leading-relaxed ${
              isDark ? 'text-stone-400' : 'text-[#5c4836]'
            }`}
          >
            {t('以下为 JYX2 开发期间通过微信 / 支付宝自愿捐赠的支持者（仅统计捐款者），衷心感谢一路相伴。')}
          </p>

          {renderTierGroups(visibleJyx2Groups, { compactLowerTiers: true })}

          {hasHiddenJyx2 && (
            <div className="pt-1 text-center">
              <button
                type="button"
                data-testid="donor-wall-jyx2-toggle"
                onClick={() => setShowAllJyx2((prev) => !prev)}
                className={
                  isDark
                    ? 'inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-stone-900 px-3 py-1 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400/70 hover:bg-stone-800'
                    : 'inline-flex items-center gap-1 rounded-lg border border-[#8c5a2b]/35 bg-[#f7f1e3] px-3 py-1 text-[11px] font-semibold text-[#7c3f14] transition hover:border-[#8c5a2b]/70 hover:bg-[#efe6d0]'
                }
              >
                {showAllJyx2 ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    <span>{t('收起部分名单')}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    <span>
                      {t('展开全部 {count} 位 JYX2 开发期间捐款者', {
                        count: JYX2_DONORS_LIST.length,
                      })}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Footer note & link to DONORS.md */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] ${
          isDark ? 'text-stone-500' : 'text-[#6c5844]'
        }`}
      >
        <span>{t('全部档位均为纯自愿无偿捐赠，权益一致，均会更新录入项目捐赠者名单。')}</span>
        <a
          href={APP_META.donorsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={
            isDark
              ? 'inline-flex items-center gap-1 text-amber-300/90 hover:text-amber-200 hover:underline'
              : 'inline-flex items-center gap-1 text-[#8c231c] underline-offset-2 hover:underline'
          }
        >
          <span>{t('查看完整捐赠者名单')}</span>
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>
    </div>
  );
};
