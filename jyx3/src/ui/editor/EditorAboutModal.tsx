import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Heart,
  HeartHandshake,
  Info,
  Mail,
  Scale,
  ShieldAlert,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { APP_META, getAppReleaseInfo } from '../../core/meta/appMeta';
import { DONORS_LIST } from '../../core/meta/donors';
import {
  OPEN_SOURCE_CREDITS,
  RUNTIME_AND_EDITOR_CREDITS,
  TOOLCHAIN_CREDITS,
} from '../../core/meta/openSourceCredits';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { DonorWall } from '../common/DonorWall';
import { useEscapeKey } from '../common/useEscapeKey';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

interface EditorAboutModalProps {
  onClose: () => void;
}

export const EditorAboutModal: React.FC<EditorAboutModalProps> = ({ onClose }) => {
  useLocale();
  const mod = useEditorStore((s) => s.mod);
  const pushToast = useGameStore((s) => s.pushToast);
  const [copied, setCopied] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'credits' | 'donors'>('overview');

  useEscapeKey(onClose);

  const isTauri =
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
  const runtimeLabel = isTauri ? t('Tauri v2 原生桌面端') : t('Web 浏览器端');
  const release = getAppReleaseInfo();
  const appVersion = release.version;

  const handleCopyEmail = () => {
    void navigator.clipboard?.writeText(APP_META.contactEmail).then(() => {
      setCopiedEmail(true);
      pushToast(t('已复制联系邮箱 {contactEmail}', { contactEmail: APP_META.contactEmail }), 'success');
      window.setTimeout(() => setCopiedEmail(false), 1600);
    });
  };

  const handleCopyInfo = () => {
    const creditSummary = RUNTIME_AND_EDITOR_CREDITS.map(
      (c) => `${c.name} (${c.license})`
    ).join(', ');
    const text = [
      `${APP_META.studioName}（${APP_META.productName}）${release.displayVersion}${release.builtAt ? ` · ${release.builtAt}` : ''}`,
      t('联系我们：{contactEmail}', { contactEmail: APP_META.contactEmail }),
      t('开源仓库：{repoUrl}', { repoUrl: APP_META.repoUrl }),
      t('协议说明：jynew 项目授权协议 & 金群社区素材协议 (COMMUNITY_LICENSE_FOR_JYX2)'),
      t('引用开源组件：{creditSummary}', { creditSummary }),
      t('运行环境：{runtimeLabel}', { runtimeLabel }),
      `MOD Schema：v${mod.schemaVersion}`,
      t('当前工程：{name} ({id}) v{version}', { name: mod.meta.name, id: mod.meta.id, version: mod.meta.version }),
    ].join('\n');
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      pushToast(t('已复制编辑器信息'), 'success');
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div
      data-testid="editor-about-modal"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-about-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-700/90 bg-stone-900 text-xs text-stone-200 shadow-2xl"
      >
        {/* Top Hero Header */}
        <div className="relative shrink-0 border-b border-stone-800 bg-gradient-to-br from-amber-500/12 via-stone-900 to-stone-950 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 font-serif text-sm font-black tracking-wider text-amber-300 shadow-inner">
                {t('侠启')}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="editor-about-title" className="text-sm font-bold text-stone-100">
                    {t('侠启Studio · 编辑器信息')}
                  </h2>
                  <span className="rounded-md border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                    {release.displayVersion}
                  </span>
                  {release.builtAt && (
                    <span className="rounded-md border border-stone-700/80 bg-stone-900/80 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
                      {release.builtAt}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-stone-400">
                  {t('《群侠传，启动！》官方所见即所得 3D 武侠 MOD 创作工作室')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('关闭编辑器信息')}
              className="rounded-lg p-1 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Sub-tabs: Overview vs Full Open-Source Credits */}
          <div className="mt-3 flex items-center gap-1.5">
            <button
              type="button"
              data-testid="about-tab-overview"
              onClick={() => setActiveTab('overview')}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1 text-[11px] font-semibold transition ${
                activeTab === 'overview'
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-100'
                  : 'border-stone-800 bg-stone-950/60 text-stone-400 hover:text-stone-200'
              }`}
            >
              <Scale className="h-3.5 w-3.5" /> {t('版本与开源信息')}
            </button>
            <button
              type="button"
              data-testid="about-tab-credits"
              onClick={() => setActiveTab('credits')}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1 text-[11px] font-semibold transition ${
                activeTab === 'credits'
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-100'
                  : 'border-stone-800 bg-stone-950/60 text-stone-400 hover:text-stone-200'
              }`}
            >
              <HeartHandshake className="h-3.5 w-3.5" />
              {t('第三方开源组件致谢 (')}{OPEN_SOURCE_CREDITS.length})
            </button>
            <button
              type="button"
              data-testid="about-tab-donors"
              onClick={() => setActiveTab('donors')}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1 text-[11px] font-semibold transition ${
                activeTab === 'donors'
                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-100'
                  : 'border-stone-800 bg-stone-950/60 text-stone-400 hover:text-stone-200'
              }`}
            >
              <Heart className="h-3.5 w-3.5" />
              {t('捐赠致谢')}
              {DONORS_LIST.length > 0 ? ` (${DONORS_LIST.length})` : ''}
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3.5 overflow-y-auto p-5">
          {activeTab === 'overview' ? (
            <>
              {/* Release & Open-Source Info Card */}
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-amber-200">
                  <span className="flex items-center gap-2">
                    <Scale className="h-4 w-4 text-amber-400" />
                    <span>{t('发布版本与项目授权协议')}</span>
                  </span>
                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200/90">
                    {APP_META.communitySlogan}
                  </span>
                </div>
                <div className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-stone-200">
                  <div className="flex flex-wrap items-baseline gap-1.5">
                    <span className="text-stone-400">{t('发布版本：')}</span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-stone-100">
                      <Tag className="h-3 w-3 text-amber-400" />
                      v{appVersion}
                      {release.gitCommit && (
                        <span className="text-stone-400">({release.gitCommit})</span>
                      )}
                      {release.builtAt && (
                        <span className="text-stone-400">{t('· 构建日期')} {release.builtAt}</span>
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                    <a
                      href={APP_META.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline"
                    >
                      github.com/jynew/jynew <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={APP_META.licenseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-stone-300 underline-offset-2 hover:text-amber-200 hover:underline"
                    >
                      {t('项目 LICENSE')} <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={APP_META.communityLicenseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-stone-300 underline-offset-2 hover:text-amber-200 hover:underline"
                    >
                      {t('金群社区素材协议')} <ExternalLink className="h-3 w-3" />
                    </a>
                    {!isTauri && (
                      <>
                        <a
                          href={APP_META.sponsorsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="about-sponsors-link"
                          title={t('通过 GitHub Sponsors 自愿赞助项目')}
                          className="inline-flex items-center gap-1 text-[11px] text-rose-300 underline-offset-2 hover:text-rose-200 hover:underline"
                        >
                          <Heart className="h-3 w-3" />
                          GitHub Sponsors <ExternalLink className="h-3 w-3" />
                        </a>
                        <a
                          href={APP_META.afdianUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="about-afdian-link"
                          title={t('通过爱发电（微信 / 支付宝）自愿无偿捐赠')}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-300 underline-offset-2 hover:text-amber-200 hover:underline"
                        >
                          <Heart className="h-3 w-3" />
                          {t('爱发电')} <ExternalLink className="h-3 w-3" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Contact Us Card */}
              <div
                data-testid="about-contact-card"
                className="rounded-xl border border-sky-500/30 bg-sky-950/15 p-3.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
                  <Mail className="h-4 w-4 text-sky-400" />
                  <span>{t('联系我们')}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-300">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-stone-400">{t('官方邮箱：')}</span>
                    <a
                      href={APP_META.contactMailto}
                      className="font-mono font-semibold text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline"
                    >
                      {APP_META.contactEmail}
                    </a>
                    <button
                      type="button"
                      onClick={handleCopyEmail}
                      className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-300 transition hover:border-sky-500/60 hover:text-sky-200"
                    >
                      {copiedEmail ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedEmail ? t('已复制') : t('复制邮箱')}
                    </button>
                  </div>
                  <a
                    href={APP_META.issuesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-stone-300 underline-offset-2 hover:text-amber-200 hover:underline"
                  >
                    {t('社区反馈 / Issues')} <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {/* License Notice */}
              <div className="flex items-start gap-2 rounded-xl border border-stone-800 bg-stone-950/75 px-3 py-2.5 text-[11px] leading-relaxed text-stone-400">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400/80" />
                <div>
                  {t('本项目由')} <strong className="text-stone-200">{t('jynew开源')}</strong> {t('社区维护并公开源码；内置美术/音频等社区版权素材受')}
                  <code className="mx-1 rounded bg-stone-900 px-1 py-0.5 font-mono text-[10px] text-stone-300">
                    COMMUNITY_LICENSE_FOR_JYX2
                  </code>
                  {t('约束，严禁将本项目代码或社区素材用于任何未授权商业用途。')}
                </div>
              </div>

              {/* Core Open-Source Components Quick Summary */}
              <div className="rounded-xl border border-stone-800/90 bg-stone-950/65 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-stone-200">
                    <HeartHandshake className="h-3.5 w-3.5 text-amber-400" />
                    {t('引用的核心第三方开源组件')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('credits')}
                    className="text-[11px] text-amber-300 hover:underline"
                  >
                    {t('查看全部')} {OPEN_SOURCE_CREDITS.length} {t('项清单 →')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RUNTIME_AND_EDITOR_CREDITS.map((c) => (
                    <a
                      key={c.name}
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`${c.name} (${c.license}) — ${t(c.purpose)}`}
                      className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 px-2 py-1 text-[11px] text-stone-200 transition hover:border-amber-500/50 hover:text-amber-200"
                    >
                      <span className="font-medium">{c.name}</span>
                      <span className="rounded bg-stone-950 px-1 py-0.5 font-mono text-[9px] text-stone-400">
                        {c.license}
                      </span>
                    </a>
                  ))}
                </div>
              </div>

              {/* Editor & Environment Specs */}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-stone-800/90 bg-stone-950/60 px-3 py-2">
                  <div className="text-[10px] text-stone-500">{t('运行环境 / Schema')}</div>
                  <div className="mt-0.5 font-medium text-stone-200">
                    {runtimeLabel} · Schema v{mod.schemaVersion}
                  </div>
                </div>
                <div className="rounded-lg border border-stone-800/90 bg-stone-950/60 px-3 py-2">
                  <div className="text-[10px] text-stone-500">{t('当前工程规模')}</div>
                  <div className="mt-0.5 font-mono font-medium text-stone-200">
                    {mod.scenes.length} {t('场景 ·')} {mod.characters.length} {t('角色 ·')}{' '}
                    {Object.keys(mod.scripts ?? {}).length} {t('脚本')}
                  </div>
                </div>
                <div className="col-span-2 rounded-lg border border-stone-800/90 bg-stone-950/60 px-3 py-2">
                  <div className="text-[10px] text-stone-500">{t('当前打开工程')}</div>
                  <div className="mt-0.5 truncate font-medium text-stone-200">
                    {mod.meta.name}{' '}
                    <span className="font-mono text-[10px] text-stone-400">
                      ({mod.meta.id} · v{mod.meta.version})
                    </span>
                  </div>
                </div>
              </div>
            </>
          ) : activeTab === 'donors' ? (
            <DonorWall variant="dark" showDonateCta={!isTauri} />
          ) : (
            <div className="space-y-4">
              <p className="text-[11px] leading-relaxed text-stone-400">
                {t('《群侠传，启动！》与 侠启Studio 衷心感谢以下优秀开源项目与社区贡献者。下列全部组件均按其各自开源协议使用并清晰署名（同步载于仓库首页')}{' '}
                <code className="text-stone-300">README.md</code>）：
              </p>

              {/* Group 1: Runtime & Editor */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-amber-200">
                  {t('核心运行时与编辑器组件 (')}{RUNTIME_AND_EDITOR_CREDITS.length})
                </div>
                <div className="space-y-1.5">
                  {RUNTIME_AND_EDITOR_CREDITS.map((c) => (
                    <div
                      key={c.name}
                      className="flex items-start justify-between gap-3 rounded-xl border border-stone-800 bg-stone-950/75 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-stone-100 hover:text-amber-200 hover:underline"
                          >
                            {c.name} <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          </a>
                          <span className="rounded border border-emerald-700/40 bg-emerald-950/50 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                            {c.license}
                          </span>
                          <code className="font-mono text-[10px] text-stone-500">
                            {c.packages.join(', ')}
                          </code>
                        </div>
                        <p className="mt-0.5 text-[11px] text-stone-400">{t(c.purpose)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Group 2: Toolchain */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-sky-200">
                  {t('构建、测试与离线资产工具链 (')}{TOOLCHAIN_CREDITS.length})
                </div>
                <div className="space-y-1.5">
                  {TOOLCHAIN_CREDITS.map((c) => (
                    <div
                      key={c.name}
                      className="flex items-start justify-between gap-3 rounded-xl border border-stone-800/80 bg-stone-950/55 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-stone-200 hover:text-sky-200 hover:underline"
                          >
                            {c.name} <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          </a>
                          <span className="rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 font-mono text-[9px] text-stone-300">
                            {c.license}
                          </span>
                          <code className="font-mono text-[10px] text-stone-500">
                            {c.packages.join(', ')}
                          </code>
                        </div>
                        <p className="mt-0.5 text-[11px] text-stone-400">{t(c.purpose)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-stone-950/80 px-5 py-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyInfo}
              className="flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-stone-200 transition hover:border-stone-600 hover:bg-stone-800"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {t('复制编辑器信息')}
            </button>
            <a
              href={APP_META.treeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-sky-300 transition hover:border-sky-600/60 hover:bg-sky-950/40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t('查看开源源码')}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 rounded-lg bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-stone-950 transition hover:bg-amber-400"
          >
            <Info className="h-3.5 w-3.5" /> {t('知道了')}
          </button>
        </footer>
      </div>
    </div>
  );
};
