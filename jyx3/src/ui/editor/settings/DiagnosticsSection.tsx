import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { inferEditorTabFromValidationPath } from '../../../core/editor/projectSettingsSearch';
import { collectModAssetPaths } from '../../../core/mod/modBundle';
import { dispatchEditorCommand } from '../../../store/editorCommandBus';
import { editorLog } from '../../../store/editorConsoleStore';
import { useEditorStore } from '../../../store/editorStore';
import { useGameStore } from '../../../store/gameStore';
import { SettingsCard } from './SettingsWidgets';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

const TAB_LABEL_MAP: Record<string, string> = {
  scene: '3D 场景',
  data: '数据配置',
  characters: '角色库',
  skills: '武学库',
  items: '道具秘籍',
  battles: '战斗配置',
  shops: '商店货架',
  events: '脚本',
  meta: '工程设置',
};

export const DiagnosticsSection: React.FC = () => {
  useLocale();
  const { mod, activeProject, lastSavedAt, lastReloadedAt, dirty, validation, setActiveTab } =
    useEditorStore();
  const { pushToast } = useGameStore();
  const [filterLevel, setFilterLevel] = useState<'all' | 'error' | 'warning'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const assetCount = useMemo(() => collectModAssetPaths(mod).length, [mod]);

  const allIssues = useMemo(
    () => [...validation.errors, ...validation.warnings],
    [validation.errors, validation.warnings]
  );

  const visibleIssues = useMemo(() => {
    if (filterLevel === 'error') return validation.errors;
    if (filterLevel === 'warning') return validation.warnings;
    return allIssues;
  }, [allIssues, filterLevel, validation.errors, validation.warnings]);

  const workspaceSummary = useMemo(() => {
    if (!activeProject) {
      return {
        kind: t('临时内存工程'),
        location: t('尚未绑定本地目录或浏览器存储，点击顶部「保存工程」可持久化'),
      };
    }
    if (activeProject.backend === 'disk-path') {
      return {
        kind:
          activeProject.format === 'single-file'
            ? t('本地磁盘单文件 (.jyx3mod.json)')
            : t('本地磁盘多文件工程目录'),
        location: activeProject.projectPath,
      };
    }
    if (activeProject.backend === 'fs-handle') {
      return {
        kind: t('浏览器本地授权目录 (File System Access)'),
        location: activeProject.relativePath
          ? `${activeProject.dirName}/${activeProject.relativePath}`
          : activeProject.dirName,
      };
    }
    return {
      kind: t('浏览器本地数据库 (IndexedDB)'),
      location: `IDB · ${activeProject.modId}`,
    };
  }, [activeProject]);

  const copyText = (key: string, text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      pushToast(t('已复制{label}', { label }), 'success');
      window.setTimeout(() => setCopiedKey(null), 1600);
    });
  };

  const handleDumpToConsole = () => {
    if (allIssues.length === 0) {
      editorLog(t('Schema 校验通过：{name} ({id})，无错误或警告', { name: mod.meta.name, id: mod.meta.id }), {
        level: 'info',
        source: 'Validation',
      });
      pushToast(t('已将校验结果输出到日志 Console'), 'info');
      return;
    }
    for (const issue of allIssues) {
      editorLog(`[${issue.path}] ${issue.message}`, {
        level: issue.level === 'error' ? 'error' : 'warn',
        source: 'Validation',
      });
    }
    pushToast(t('已将 {allIssuesCount} 条诊断日志输出到 Console', { allIssuesCount: allIssues.length }), 'info');
  };

  const handleCopyMetaSnippet = () => {
    const snippet = JSON.stringify(
      {
        schemaVersion: mod.schemaVersion,
        meta: mod.meta,
        preset: mod.preset,
        entryScript: mod.entryScript,
        startSceneId: mod.startSceneId,
        protagonistId: mod.protagonistId,
        jyx2Meta: mod.jyx2Meta,
      },
      null,
      2
    );
    copyText('meta', snippet, t('工程元信息 JSON'));
  };

  const handleCopyValidationReport = () => {
    const lines = [
      `MOD: ${mod.meta.name} (${mod.meta.id}) v${mod.meta.version}`,
      `Status: ${validation.valid ? 'PASS' : 'FAILED'} (${validation.errors.length} errors, ${validation.warnings.length} warnings)`,
      ...allIssues.map((it) => `[${it.level.toUpperCase()}] ${it.path}: ${it.message}`),
    ];
    copyText('report', lines.join('\n'), t('校验诊断报告'));
  };

  return (
    <div className="space-y-4">
      {/* 1. Schema & Cross-Reference Validation */}
      <SettingsCard
        title={t('Schema 与跨表引用实时诊断')}
        subtitle={t('自动校验 MOD 结构合法性、场景/角色/武学/道具交叉引用与脚本语法静态检查')}
        icon={<ShieldCheck className="h-4 w-4" />}
        badge={
          validation.valid ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-600/50 bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> {t('校验通过')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-600/60 bg-rose-950/60 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
              <AlertTriangle className="h-3 w-3" /> {validation.errors.length} {t('处错误')}
            </span>
          )
        }
        action={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleDumpToConsole}
              className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-300 transition hover:border-stone-600 hover:text-white"
            >
              <Terminal className="h-3 w-3" /> {t('输出日志')}
            </button>
            <button
              type="button"
              onClick={handleCopyValidationReport}
              className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-300 transition hover:border-stone-600 hover:text-white"
            >
              {copiedKey === 'report' ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {t('复制报告')}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {/* Summary KPI + Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-lg border border-stone-800 bg-stone-950 px-3 py-1.5">
                <span className="text-stone-400">{t('错误 Errors:')} </span>
                <span
                  className={`font-mono font-bold ${
                    validation.errors.length > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {validation.errors.length}
                </span>
              </div>
              <div className="rounded-lg border border-stone-800 bg-stone-950 px-3 py-1.5">
                <span className="text-stone-400">{t('警告 Warnings:')} </span>
                <span
                  className={`font-mono font-bold ${
                    validation.warnings.length > 0 ? 'text-amber-300' : 'text-stone-300'
                  }`}
                >
                  {validation.warnings.length}
                </span>
              </div>
            </div>

            {allIssues.length > 0 && (
              <div className="inline-flex rounded-lg border border-stone-800 bg-stone-950 p-0.5 text-[11px]">
                {(
                  [
                    ['all', t('全部 ({allIssuesCount})', { allIssuesCount: allIssues.length })],
                    ['error', t('错误 ({errorsCount})', { errorsCount: validation.errors.length })],
                    ['warning', t('警告 ({warningsCount})', { warningsCount: validation.warnings.length })],
                  ] as const
                ).map(([lv, label]) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setFilterLevel(lv)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      filterLevel === lv
                        ? 'bg-stone-700 text-stone-100 font-semibold'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Issue List */}
          {visibleIssues.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-800/40 bg-emerald-950/20 px-4 py-4 text-xs text-emerald-200">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <div className="font-semibold">
                  {allIssues.length === 0
                    ? t('MOD 结构与全部跨表引用校验通过，可直接打包导出或试玩。')
                    : t('当前筛选条件下无诊断条目。')}
                </div>
                <div className="mt-0.5 text-[11px] text-emerald-300/70">
                  {t('Schema 版本 v')}{mod.schemaVersion} {t('· 已覆盖场景、角色、武学、道具、战斗、商店与脚本引用检查')}
                </div>
              </div>
            </div>
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {visibleIssues.map((issue, idx) => {
                const targetTab = inferEditorTabFromValidationPath(issue.path);
                return (
                  <div
                    key={`${issue.level}-${issue.path}-${idx}`}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                      issue.level === 'error'
                        ? 'border-rose-800/60 bg-rose-950/35 text-rose-100'
                        : 'border-amber-800/50 bg-amber-950/25 text-amber-100'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <span
                        className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          issue.level === 'error'
                            ? 'bg-rose-500/25 text-rose-200'
                            : 'bg-amber-500/25 text-amber-200'
                        }`}
                      >
                        {issue.level === 'error' ? 'ERR' : 'WARN'}
                      </span>
                      <div className="min-w-0">
                        <code className="font-mono text-[11px] opacity-80">{issue.path}</code>
                        <div className="mt-0.5 text-xs">{issue.message}</div>
                      </div>
                    </div>
                    {targetTab !== 'meta' && (
                      <button
                        type="button"
                        onClick={() => setActiveTab(targetTab)}
                        className="flex shrink-0 items-center gap-1 rounded border border-white/15 bg-black/25 px-2 py-1 text-[10px] text-stone-200 hover:bg-black/45"
                      >
                        {t('前往')} {TAB_LABEL_MAP[targetTab] ? t(TAB_LABEL_MAP[targetTab]) : targetTab} <ExternalLink className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SettingsCard>

      {/* 2. Local Workspace & Export Tools */}
      <SettingsCard
        title={t('工作区绑定与导出')}
        subtitle={t('查看工程存在哪里；导出一个包含全部内容的 .jyx3mod.json 发给别人玩')}
        icon={<HardDrive className="h-4 w-4" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-3">
              <div className="flex items-center gap-1.5 text-[10px] text-stone-500">
                <FolderOpen className="h-3 w-3" /> {t('存储后端')}
              </div>
              <div className="mt-1 text-xs font-semibold text-stone-100">
                {workspaceSummary.kind}
              </div>
              <div
                className="mt-1 truncate font-mono text-[10px] text-stone-400"
                title={workspaceSummary.location}
              >
                {workspaceSummary.location}
              </div>
            </div>

            <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-3">
              <div className="text-[10px] text-stone-500">{t('编辑状态与 Schema')}</div>
              <div className="mt-1 flex items-center gap-2 text-xs font-semibold">
                <span
                  className={dirty ? 'text-amber-300' : 'text-emerald-300'}
                >
                  {dirty ? t('有未保存修改') : t('与工作区已同步')}
                </span>
                <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
                  Schema {mod.schemaVersion}
                </span>
              </div>
              <div className="mt-1 text-[10px] text-stone-500">
                MOD ID: <code className="text-stone-300">{mod.meta.id}</code>
              </div>
            </div>

            <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-3">
              <div className="text-[10px] text-stone-500">{t('同步时间戳')}</div>
              <div className="mt-1 space-y-0.5 text-[11px] text-stone-300">
                <div>{t('最近保存：')}{lastSavedAt ? new Date(lastSavedAt).toLocaleString() : '—'}</div>
                <div>
                  {t('最近重载：')}{lastReloadedAt ? new Date(lastReloadedAt).toLocaleString() : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-stone-800 bg-stone-950/50 px-3.5 py-2.5 text-[11px] leading-relaxed text-stone-400">
            <div className="font-semibold text-stone-200">{t('.jyx3mod.json 是什么？')}</div>
            <div className="mt-0.5">
              {t('它是 MOD 的安装包，不能双击运行。别人在游戏首页「数据源设置 → 添加数据源 → 导入 MOD / 文件」选中它即可游玩。')}
              {assetCount > 0 &&
                ' ' + t('你用到的 {count} 个自定义资源会一起打包进去。', { count: assetCount })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="diagnostics-share-btn"
              onClick={() => dispatchEditorCommand({ type: 'project.openShareDialog' })}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 shadow-sm transition hover:bg-amber-400"
            >
              <Download className="h-3.5 w-3.5" /> {t('导出与分享')}
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchEditorCommand({
                  type: 'project.openHandbook',
                  anchor: '10-导出与分享做好的-mod-怎么给别人玩',
                })
              }
              className="flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-2 text-xs font-medium text-stone-200 transition hover:border-stone-600 hover:bg-stone-800"
            >
              <BookOpen className="h-3.5 w-3.5" /> {t('分享说明')}
            </button>
            <button
              type="button"
              onClick={handleCopyMetaSnippet}
              className="flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-2 text-xs font-medium text-stone-200 transition hover:border-stone-600 hover:bg-stone-800"
            >
              {copiedKey === 'meta' ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {t('复制元信息（反馈问题时用）')}
            </button>
          </div>
        </div>
      </SettingsCard>
    </div>
  );
};
