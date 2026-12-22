import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  FileArchive,
  Gamepad2,
  Loader2,
  Lock,
  PenTool,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BUNDLE_SIZE_WARN_BYTES, collectModAssetPaths, formatByteSize } from '../../core/mod/modBundle';
import { t } from '../../core/i18n';
import {
  downloadPortableMod,
  portableExportFileName,
  supportsExportPathPicker,
  type PortableDownloadResult,
  type PortableExportMode,
} from '../../platform/modPortableExport';
import { editorLog } from '../../store/editorConsoleStore';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { useLocale } from '../common/useI18n';

/**
 * "Export & share": checks the MOD, writes one self-contained `.jyx3mod.json` (custom assets
 * embedded), and explains what the file is and how another player runs it.
 */
export const ShareModDialog: React.FC<{
  onClose: () => void;
  onOpenHandbook: (anchor?: string) => void;
  onOpenDiagnostics: () => void;
}> = ({ onClose, onOpenHandbook, onOpenDiagnostics }) => {
  useLocale();
  useEscapeKey(onClose);
  const { mod, activeProject, dirty, validation } = useEditorStore();
  const { pushToast } = useGameStore();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<PortableDownloadResult | null>(null);
  const [exportAnyway, setExportAnyway] = useState(false);
  const [exportMode, setExportMode] = useState<PortableExportMode>('shared');
  const [editPassword, setEditPassword] = useState('');

  const assetPaths = useMemo(() => collectModAssetPaths(mod), [mod]);
  const fileName = portableExportFileName(mod);
  const hasErrors = validation.errors.length > 0;
  const canPickPath = supportsExportPathPicker();

  const handleExport = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await downloadPortableMod(mod, activeProject, {
        mode: exportMode,
        editPassword: exportMode === 'protected' ? editPassword : undefined,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      if (res.cancelled) return;
      setResult(res);
      const msg = t('已导出 {fileName}（内嵌 {count} 个资源，{size}）', {
        fileName: res.fileName,
        count: res.bundledCount,
        size: formatByteSize(res.totalBytes),
      });
      pushToast(msg, res.missing.length > 0 ? 'warn' : 'success');
      editorLog(msg, { level: res.missing.length > 0 ? 'warn' : 'info', source: 'Editor' });
      for (const m of res.missing) {
        editorLog(t('导出时找不到资源文件，已跳过：{path}', { path: m }), { level: 'warn', source: 'Editor' });
      }
    } catch (e) {
      pushToast(t('导出失败：{message}', { message: e instanceof Error ? e.message : String(e) }), 'warn');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const steps = [
    {
      icon: <Gamepad2 className="h-4 w-4 text-emerald-300" />,
      title: t('自己试玩'),
      body: t('不需要导出：点编辑器顶部「试玩」即可。保存后，首页的本地工程里也能直接「进入游戏」。'),
    },
    {
      icon: <Share2 className="h-4 w-4 text-amber-300" />,
      title: t('发给别人玩'),
      body: t(
        '把导出的 .jyx3mod.json 发给对方。对方打开游戏 → 首页「数据源设置」→「添加数据源」→「导入 MOD / 文件」选中它；或在标题画面点「导入作品」。这个文件不能双击运行。'
      ),
    },
    exportMode === 'protected'
      ? {
          icon: <Lock className="h-4 w-4 text-amber-300" />,
          title: t('加密发行保护'),
          body: t('他人导入游戏可正常游玩，但无法导入编辑器、克隆或提取配置表；若设置了编辑解锁密码，仅持密码者可重新导入编辑。'),
        }
      : {
          icon: <PenTool className="h-4 w-4 text-sky-300" />,
          title: t('让别人接着改'),
          body: t('对方在侠启Studio 的「工程 → 打开 / 管理工程」里选「导入 .jyx3mod.json 为本地工程」，内嵌资源会自动还原到 assets/。'),
        },
  ];

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('导出与分享')}
      data-testid="share-mod-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-stone-800 px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-amber-100">
              <FileArchive className="h-4 w-4 text-amber-400" /> {t('导出与分享')}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-400">
              {t('把整个 MOD（数据、剧情、脚本和自定义资源）打包成一个 .jyx3mod.json 文件。它是 MOD 的安装包，要在游戏里导入后才能玩。')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t('关闭')}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* 1. Pre-flight checks */}
          <section className="space-y-2">
            <div className="text-[11px] font-semibold tracking-wide text-stone-400">{t('导出前检查')}</div>
            {hasErrors ? (
              <div className="flex items-start gap-2 rounded-lg border border-rose-700/60 bg-rose-950/40 px-3 py-2 text-rose-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">
                    {t('MOD 还有 {count} 处错误，别人导入时会被拒绝', { count: validation.errors.length })}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-rose-200/80">
                    {validation.errors[0]?.path}: {validation.errors[0]?.message}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={onOpenDiagnostics}
                      className="rounded border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[11px] hover:bg-rose-500/30"
                    >
                      {t('查看并修复错误')}
                    </button>
                    <label className="flex items-center gap-1 text-[11px] text-rose-200/80">
                      <input
                        type="checkbox"
                        checked={exportAnyway}
                        onChange={(e) => setExportAnyway(e.target.checked)}
                      />
                      {t('仍然导出（仅用于备份）')}
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-800/50 bg-emerald-950/25 px-3 py-2 text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                {validation.warnings.length > 0
                  ? t('校验通过（{count} 条警告不影响运行）', { count: validation.warnings.length })
                  : t('校验通过，可以分享')}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-stone-800 bg-stone-950/70 px-3 py-2">
                <div className="text-[10px] text-stone-500">{t('自定义资源（会内嵌进文件）')}</div>
                <div className="mt-0.5 font-semibold text-stone-100">
                  {assetPaths.length > 0
                    ? t('{count} 个文件（图片 / 模型 / 音频）', { count: assetPaths.length })
                    : t('无，只用了游戏内置素材')}
                </div>
              </div>
              <div className="rounded-lg border border-stone-800 bg-stone-950/70 px-3 py-2">
                <div className="text-[10px] text-stone-500">{t('文件名')}</div>
                <div className="mt-0.5 truncate font-mono text-stone-100" title={fileName}>
                  {fileName}
                </div>
              </div>
            </div>
            {dirty && (
              <div className="text-[11px] text-amber-300/90">
                {t('提示：有未保存的修改。导出的是编辑器里的当前内容（包含这些修改）。')}
              </div>
            )}
          </section>

          {/* 2. Export mode */}
          <section className="space-y-2">
            <div className="text-[11px] font-semibold tracking-wide text-stone-400">{t('导出模式')}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setExportMode('shared')}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  exportMode === 'shared'
                    ? 'border-amber-400/70 bg-amber-500/10 text-amber-100'
                    : 'border-stone-800 bg-stone-950/60 text-stone-300 hover:border-stone-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Share2 className="h-3.5 w-3.5 text-amber-400" />
                  {t('共享模式（可编辑）')}
                </div>
                <div className="mt-1 text-[11px] text-stone-400">
                  {t('明文 JSON，他人可导入游玩，也可导入编辑器继续修改。')}
                </div>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setExportMode('protected')}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  exportMode === 'protected'
                    ? 'border-emerald-400/70 bg-emerald-500/10 text-emerald-100'
                    : 'border-stone-800 bg-stone-950/60 text-stone-300 hover:border-stone-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  {t('加密模式（仅游玩）')}
                </div>
                <div className="mt-1 text-[11px] text-stone-400">
                  {t('加密配置表、剧情、场景与脚本，仅限游玩，防轻易改包。')}
                </div>
              </button>
            </div>
            {exportMode === 'protected' && (
              <div className="rounded-lg border border-stone-800 bg-stone-950/70 px-3 py-2">
                <label className="block text-[11px] text-stone-300">
                  {t('编辑解锁密码（可选，留空则不可通过此文件重新导入编辑）')}
                </label>
                <input
                  type="password"
                  disabled={busy}
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder={t('留空表示完全禁止导入编辑')}
                  className="mt-1.5 w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 outline-none focus:border-emerald-400"
                />
              </div>
            )}
          </section>

          {/* 3. Export */}
          <section className="space-y-2">
            <button
              type="button"
              data-testid="share-mod-export-btn"
              disabled={busy || (hasErrors && !exportAnyway)}
              onClick={() => void handleExport()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-stone-950 shadow-sm transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy
                ? progress && progress.total > 0
                  ? t('正在打包资源 {done}/{total}…', { done: progress.done, total: progress.total })
                  : t('正在导出…')
                : canPickPath
                  ? t('选择保存路径并导出')
                  : t('导出分享文件')}
            </button>

            {result && (
              <div
                className={`rounded-lg border px-3 py-2 ${
                  result.missing.length > 0
                    ? 'border-amber-700/60 bg-amber-950/30 text-amber-100'
                    : 'border-emerald-800/50 bg-emerald-950/25 text-emerald-100'
                }`}
              >
                <div className="font-semibold">
                  {result.savedPath
                    ? t('已保存到 {path}', { path: result.savedPath })
                    : t('已下载 {fileName}', { fileName: result.fileName })}
                </div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  {t('模式：{mode} · 内嵌 {count} 个资源，资源共 {size}', {
                    mode: result.mode === 'protected' ? t('加密模式') : t('共享模式'),
                    count: result.bundledCount,
                    size: formatByteSize(result.totalBytes),
                  })}
                </div>
                {result.totalBytes > BUNDLE_SIZE_WARN_BYTES && (
                  <div className="mt-1 text-[11px] text-amber-200">
                    {t('文件较大，聊天软件可能发不出去。可以压缩音频和图片，或改用 Steam 创意工坊发布。')}
                  </div>
                )}
                {result.missing.length > 0 && (
                  <div className="mt-1.5 text-[11px]">
                    <div>
                      {t('有 {count} 个引用的资源文件找不到，别人那边会显示缺失：', {
                        count: result.missing.length,
                      })}
                    </div>
                    <ul className="mt-0.5 max-h-24 list-disc overflow-y-auto pl-4 font-mono opacity-90">
                      {result.missing.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 3. How to use the file */}
          <section className="space-y-2">
            <div className="text-[11px] font-semibold tracking-wide text-stone-400">{t('这个文件怎么用？')}</div>
            <div className="space-y-2">
              {steps.map((s) => (
                <div key={s.title} className="flex gap-2.5 rounded-lg border border-stone-800 bg-stone-950/60 px-3 py-2">
                  <div className="mt-0.5 shrink-0">{s.icon}</div>
                  <div>
                    <div className="font-semibold text-stone-100">{s.title}</div>
                    <div className="mt-0.5 leading-relaxed text-stone-400">{s.body}</div>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onOpenHandbook('10-导出与分享做好的-mod-怎么给别人玩')}
              className="flex items-center gap-1.5 text-[11px] text-amber-300 hover:text-amber-200"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {t('更多分享方式（Steam 创意工坊、在线数据源）见《MOD 开发者手册》')}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
