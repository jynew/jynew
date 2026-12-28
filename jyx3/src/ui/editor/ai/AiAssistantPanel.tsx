import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  FileText,
  History,
  Image as ImageIcon,
  KeyRound,
  Layers,
  ListRestart,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  PlugZap,
  Search,
  Send,
  Settings2,
  Sparkles,
  Square,
  Star,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  listAiModels,
  resolveAiChatEndpoint,
  testAiConnection,
  type AiAttachment,
} from '../../../core/ai/aiChatProvider';
import { AI_EDITOR_SKILLS, getAiEditorSkillById } from '../../../core/ai/aiSkills';
import {
  filterAndGroupAiTasks,
  formatAiTaskTime,
  type AiTaskSummary,
} from '../../../core/ai/aiTaskHistory';
import { t as tr } from '../../../core/i18n';
import { createAiFetch } from '../../../platform/aiHttp';
import {
  buildEditorContextAttachment,
  captureEditorViewportDataUrl,
  isLocalOpenAiPreset,
  nextAiId,
  useAiAssistantStore,
  type AiChatEntry,
  type AiEditorContextKind,
} from '../../../store/aiAssistantStore';
import { useEditorStore } from '../../../store/editorStore';
import { MiniMarkdown } from '../../common/MiniMarkdown';
import { useLocale } from '../../common/useI18n';

const MAX_TEXT_ATTACHMENT_BYTES = 32 * 1024;
const MAX_IMAGE_EDGE = 1280;

const SUGGESTIONS = [
  '介绍一下这个 MOD 现在有哪些场景和剧情',
  '在当前场景放一个宝箱，里面放 100 两银子',
  '新建一个会教主角新武功的 NPC，并配上对话',
  '检查工程里的校验错误并尽量修复',
];

const TOOL_LABELS: Record<string, string> = {
  get_mod_overview: '读取工程概览',
  get_entity: '读取数据',
  search_mod: '搜索工程',
  get_schema: '查阅数据格式',
  read_docs: '查阅开发文档',
  list_vfx_prefabs: '查询 VFX 特效库',
  list_builtin_assets: '查询内置资产库',
  validate_mod: '校验工程',
  apply_mod_patch: '修改工程',
};

const CONTEXT_OPTIONS: Array<{ kind: AiEditorContextKind; label: string }> = [
  { kind: 'scene', label: '当前场景' },
  { kind: 'selection', label: '当前选中对象' },
  { kind: 'table', label: '当前数据表' },
  { kind: 'script', label: '当前脚本' },
  { kind: 'validation', label: '校验报错列表' },
];

function openExternalLink(href: string): void {
  if (/^https?:\/\//i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
}

function resizeImageToDataUrl(file: Blob, maxEdge = MAX_IMAGE_EDGE): Promise<{ dataUrl: string; mimeType: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D unavailable');
        ctx.drawImage(img, 0, 0, width, height);
        const mimeType = 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, 0.85);
        resolve({ dataUrl, mimeType, width, height });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image'));
    };
    img.src = url;
  });
}

async function fileToAttachment(file: File): Promise<AiAttachment | null> {
  if (file.type.startsWith('image/')) {
    const { dataUrl, mimeType, width, height } = await resizeImageToDataUrl(file);
    return {
      id: nextAiId(),
      kind: 'image',
      name: file.name || 'image.jpg',
      mimeType,
      dataUrl,
      width,
      height,
    };
  }
  const text = await file.text();
  const truncated = text.length > MAX_TEXT_ATTACHMENT_BYTES;
  return {
    id: nextAiId(),
    kind: 'text_file',
    name: file.name,
    mimeType: file.type || 'text/plain',
    content: truncated ? text.slice(0, MAX_TEXT_ATTACHMENT_BYTES) : text,
    truncated,
  };
}

const AttachmentChip: React.FC<{ attachment: AiAttachment; onRemove?: () => void }> = ({ attachment, onRemove }) => {
  if (attachment.kind === 'image') {
    return (
      <div className="group relative flex items-center gap-1 rounded border border-stone-700 bg-stone-900 p-0.5 pr-1.5 text-[10px] text-stone-300">
        <img src={attachment.dataUrl} alt={attachment.name} className="h-7 w-7 rounded object-cover" />
        <span className="max-w-[90px] truncate">{attachment.name}</span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="ml-0.5 rounded p-0.5 text-stone-500 hover:bg-stone-800 hover:text-stone-100"
            title={tr('移除')}
          >
            <X className="h-2.5 w-2.5" />
          </button>
        )}
      </div>
    );
  }
  const isCtx = attachment.kind === 'editor_context';
  return (
    <div className="flex max-w-[180px] items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300">
      {isCtx ? <Layers className="h-3 w-3 shrink-0 text-amber-400" /> : <FileText className="h-3 w-3 shrink-0 text-sky-400" />}
      <span className="truncate">
        {isCtx ? `${attachment.label}: ${attachment.summary}` : attachment.name}
      </span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="ml-0.5 shrink-0 rounded p-0.5 text-stone-500 hover:bg-stone-800 hover:text-stone-100"
          title={tr('移除')}
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
    </div>
  );
};

const ToolEntry: React.FC<{ entry: Extract<AiChatEntry, { kind: 'tool' }> }> = ({ entry }) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-md border border-stone-800 bg-stone-900/60 text-[11px]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-stone-400 hover:text-stone-200"
      >
        {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Wrench className="h-3 w-3 text-stone-500" />
        <span className="font-medium">{tr(TOOL_LABELS[entry.toolName] ?? entry.toolName)}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-stone-500">{entry.args}</span>
        {entry.ok ? (
          <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
        ) : (
          <XCircle className="h-3 w-3 shrink-0 text-rose-400" />
        )}
      </button>
      {expanded && (
        <pre className="max-h-60 overflow-auto border-t border-stone-800 px-2 py-1 font-mono text-[10px] whitespace-pre-wrap text-stone-400">
          {entry.output}
        </pre>
      )}
    </div>
  );
};

const ChatEntryView: React.FC<{ entry: AiChatEntry }> = ({ entry }) => {
  const undo = useEditorStore((s) => s.undo);
  switch (entry.kind) {
    case 'user':
      return (
        <div className="ml-6 space-y-1.5 rounded-lg bg-amber-500/15 px-3 py-2 text-[12px] text-amber-50">
          {entry.attachments && entry.attachments.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {entry.attachments.map((att) =>
                att.kind === 'image' ? (
                  <img
                    key={att.id}
                    src={att.dataUrl}
                    alt={att.name}
                    className="max-h-28 max-w-full rounded border border-amber-500/30 object-contain"
                  />
                ) : (
                  <AttachmentChip key={att.id} attachment={att} />
                )
              )}
            </div>
          )}
          <div className="whitespace-pre-wrap">{entry.text}</div>
        </div>
      );
    case 'assistant':
      return (
        <div className="ai-assistant-md mr-2 text-[12px] leading-relaxed text-stone-200">
          <MiniMarkdown source={entry.text} onLink={openExternalLink} />
        </div>
      );
    case 'tool':
      return <ToolEntry entry={entry} />;
    case 'change':
      return (
        <div
          data-testid="ai-change-card"
          className="rounded-md border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] text-emerald-100"
        >
          <div className="mb-0.5 flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="flex-1">{tr('已修改工程（{count} 项操作）', { count: entry.change.operationsApplied })}</span>
            <button
              type="button"
              onClick={() => undo()}
              title={tr('撤销这次修改 (Ctrl+Z)')}
              className="rounded border border-emerald-700/70 px-1.5 py-0.5 text-[10px] font-normal text-emerald-200 hover:bg-emerald-900/60"
            >
              {tr('撤销')}
            </button>
          </div>
          <ul className="list-disc pl-5 text-emerald-200/90">
            {entry.change.summary.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      );
    case 'error':
      return (
        <div className="rounded-md border border-rose-700/60 bg-rose-950/50 px-2.5 py-1.5 text-[11px] break-words text-rose-100">
          {entry.text}
        </div>
      );
    case 'notice':
      return <div className="text-center text-[11px] text-stone-500">{entry.text}</div>;
  }
};

const SettingsSection: React.FC = () => {
  const settings = useAiAssistantStore((s) => s.settings);
  const updateSettings = useAiAssistantStore((s) => s.updateSettings);
  const applyPreset = useAiAssistantStore((s) => s.applyPreset);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelsState, setModelsState] = useState<{ loading: boolean; error?: string }>({ loading: false });
  const [testState, setTestState] = useState<{ loading: boolean; ok?: boolean; msg?: string }>({ loading: false });

  const resolved = resolveAiChatEndpoint(settings);
  const allowEmptyKey = isLocalOpenAiPreset(settings.presetId);

  const fetchModels = async () => {
    setModelsState({ loading: true });
    try {
      const list = await listAiModels(settings, { fetchImpl: createAiFetch() });
      setModels(list);
      setModelsState({ loading: false });
    } catch (err) {
      setModelsState({ loading: false, error: (err as Error)?.message ?? String(err) });
    }
  };

  const runTest = async () => {
    setTestState({ loading: true });
    try {
      const res = await testAiConnection(settings, { fetchImpl: createAiFetch() });
      setTestState({
        loading: false,
        ok: true,
        msg:
          res.modelCount !== undefined
            ? tr('连接成功（检测到 {count} 个模型）', { count: res.modelCount })
            : tr('连接成功'),
      });
    } catch (err) {
      setTestState({ loading: false, ok: false, msg: (err as Error)?.message ?? String(err) });
    }
  };

  const inputCls =
    'w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-100 outline-none focus:border-amber-500/70';

  return (
    <div data-testid="ai-settings" className="space-y-2 border-b border-stone-800 bg-stone-900/70 px-3 py-2.5 text-[11px]">
      <label className="block">
        <span className="mb-0.5 block text-stone-400">{tr('服务商')}</span>
        <select
          value={settings.presetId}
          onChange={(e) => applyPreset(e.target.value)}
          className={inputCls}
          data-testid="ai-settings-preset"
        >
          {AI_PROVIDER_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {tr(p.label)}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-0.5 block text-stone-400">{tr('接口地址 (Base URL)')}</span>
        <input
          value={settings.baseUrl}
          onChange={(e) => updateSettings({ baseUrl: e.target.value })}
          className={`${inputCls} font-mono`}
          spellCheck={false}
        />
        {resolved.chatUrl && (
          <span
            data-testid="ai-resolved-endpoint"
            className="mt-0.5 block truncate font-mono text-[10px] text-stone-500"
            title={resolved.chatUrl}
          >
            {tr('实际请求地址：{url}', { url: resolved.chatUrl })}
          </span>
        )}
      </label>
      {settings.presetId === 'custom' && (
        <label className="block">
          <span className="mb-0.5 block text-stone-400">{tr('接口协议')}</span>
          <select
            value={settings.provider}
            onChange={(e) => updateSettings({ provider: e.target.value === 'anthropic' ? 'anthropic' : 'openai' })}
            className={inputCls}
          >
            <option value="openai">{tr('OpenAI 兼容 (Chat Completions)')}</option>
            <option value="anthropic">{tr('Anthropic Messages')}</option>
          </select>
        </label>
      )}
      <label className="block">
        <span className="mb-0.5 flex items-center justify-between text-stone-400">
          <span>{tr('模型')}</span>
          <button
            type="button"
            onClick={() => void fetchModels()}
            disabled={modelsState.loading || (!settings.apiKey.trim() && !allowEmptyKey)}
            className="flex items-center gap-1 text-[10px] text-amber-300 hover:text-amber-200 disabled:opacity-40"
          >
            {modelsState.loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <ListRestart className="h-3 w-3" />}
            {tr('获取模型列表')}
          </button>
        </span>
        <input
          value={settings.model}
          onChange={(e) => updateSettings({ model: e.target.value })}
          list="ai-assistant-models"
          className={`${inputCls} font-mono`}
          spellCheck={false}
          data-testid="ai-settings-model"
        />
        <datalist id="ai-assistant-models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        {modelsState.error && <span className="mt-0.5 block break-words text-rose-300">{modelsState.error}</span>}
        {!modelsState.error && models.length > 0 && (
          <span className="mt-0.5 block text-stone-500">{tr('已获取 {count} 个模型，可在输入框中选择', { count: models.length })}</span>
        )}
      </label>
      <label className="block">
        <span className="mb-0.5 block text-stone-400">API Key</span>
        <span className="flex items-center gap-1">
          <input
            type={showKey ? 'text' : 'password'}
            value={settings.apiKey}
            onChange={(e) => updateSettings({ apiKey: e.target.value })}
            placeholder={settings.provider === 'anthropic' ? 'sk-ant-…' : allowEmptyKey ? tr('本地服务可留空') : 'sk-…'}
            className={`${inputCls} font-mono`}
            autoComplete="off"
            spellCheck={false}
            data-testid="ai-settings-key"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            title={showKey ? tr('隐藏') : tr('显示')}
            className="rounded border border-stone-700 p-1 text-stone-400 hover:text-stone-100"
          >
            {showKey ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          </button>
        </span>
      </label>
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 text-stone-300">
          <input
            type="checkbox"
            checked={settings.rememberKey}
            onChange={(e) => updateSettings({ rememberKey: e.target.checked })}
          />
          {tr('在本机记住 API Key')}
        </label>
        <button
          type="button"
          onClick={() => void runTest()}
          disabled={testState.loading || (!settings.apiKey.trim() && !allowEmptyKey)}
          data-testid="ai-test-connection"
          className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
        >
          {testState.loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlugZap className="h-3 w-3" />}
          {tr('测试连接')}
        </button>
      </div>
      {testState.msg && (
        <p className={`break-words text-[10px] ${testState.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
          {testState.msg}
        </p>
      )}
      <p className="leading-relaxed text-stone-500">
        {tr('API Key 只保存在这台电脑上，只会发送给上面填写的接口地址。调用费用由该服务商按你的账号计费。')}
      </p>
    </div>
  );
};

const TaskHistoryDrawer: React.FC = () => {
  const tasks = useAiAssistantStore((s) => s.tasks);
  const activeTaskId = useAiAssistantStore((s) => s.activeTaskId);
  const selectTask = useAiAssistantStore((s) => s.selectTask);
  const deleteTask = useAiAssistantStore((s) => s.deleteTask);
  const toggleStarTask = useAiAssistantStore((s) => s.toggleStarTask);
  const renameTask = useAiAssistantStore((s) => s.renameTask);
  const newTask = useAiAssistantStore((s) => s.newTask);
  const clearAllTasks = useAiAssistantStore((s) => s.clearAllTasks);
  const setHistoryOpen = useAiAssistantStore((s) => s.setHistoryOpen);
  const currentModId = useEditorStore((s) => s.mod.meta.id);

  const [query, setQuery] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [currentModOnly, setCurrentModOnly] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const grouped = useMemo(
    () =>
      filterAndGroupAiTasks(tasks, {
        query,
        starredOnly,
        modId: currentModOnly ? currentModId : null,
      }),
    [tasks, query, starredOnly, currentModOnly, currentModId]
  );

  const totalMatched = grouped.today.length + grouped.earlier.length;

  const commitRename = (id: string) => {
    const clean = renameDraft.trim();
    if (clean) void renameTask(id, clean);
    setRenamingId(null);
  };

  const renderCard = (task: AiTaskSummary) => {
    const isActive = task.id === activeTaskId;
    const isRenaming = renamingId === task.id;
    const totalTokens = task.usage.inputTokens + task.usage.outputTokens;
    return (
      <div
        key={task.id}
        data-testid={`ai-task-item-${task.id}`}
        onClick={() => {
          if (!isRenaming) void selectTask(task.id);
        }}
        className={`group cursor-pointer rounded-lg border px-2.5 py-2 transition ${
          isActive
            ? 'border-amber-500/70 bg-amber-500/12'
            : 'border-stone-800 bg-stone-900/75 hover:border-stone-700 hover:bg-stone-900'
        }`}
      >
        <div className="flex items-start gap-1.5">
          {isRenaming ? (
            <div
              className="flex flex-1 items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                value={renameDraft}
                autoFocus
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(task.id);
                  if (e.key === 'Escape') setRenamingId(null);
                }}
                className="min-w-0 flex-1 rounded border border-amber-500/70 bg-stone-950 px-1.5 py-0.5 text-[11px] text-stone-100 outline-none"
              />
              <button
                type="button"
                onClick={() => commitRename(task.id)}
                className="rounded bg-amber-500 p-0.5 text-stone-950 hover:bg-amber-400"
                title={tr('确认')}
              >
                <Check className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[11px] font-semibold text-stone-100">
                  {task.title}
                </span>
                {isActive && (
                  <span className="shrink-0 rounded bg-amber-500/25 px-1 py-0.2 text-[9px] text-amber-200">
                    {tr('当前')}
                  </span>
                )}
              </div>
              {task.preview && (
                <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-stone-400">
                  {task.preview}
                </p>
              )}
            </div>
          )}

          {!isRenaming && (
            <div
              className="flex shrink-0 items-center gap-0.5 opacity-80 transition group-hover:opacity-100"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => void toggleStarTask(task.id)}
                title={task.starred ? tr('取消收藏') : tr('收藏任务')}
                className={`rounded p-1 hover:bg-stone-800 ${
                  task.starred ? 'text-amber-400' : 'text-stone-500 hover:text-stone-200'
                }`}
              >
                <Star className={`h-3 w-3 ${task.starred ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRenamingId(task.id);
                  setRenameDraft(task.title);
                }}
                title={tr('重命名任务')}
                className="rounded p-1 text-stone-500 hover:bg-stone-800 hover:text-stone-200"
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid={`ai-task-delete-${task.id}`}
                onClick={() => void deleteTask(task.id)}
                title={tr('删除任务')}
                className="rounded p-1 text-stone-500 hover:bg-rose-950/70 hover:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        <div className="mt-1.5 flex items-center justify-between text-[10px] text-stone-500">
          <span className="flex items-center gap-1">
            <Clock className="h-2.5 w-2.5" />
            {formatAiTaskTime(task.updatedAt)}
            <span>·</span>
            <span>{tr('{count} 条对话', { count: task.messageCount })}</span>
            {task.changeCount > 0 && (
              <>
                <span>·</span>
                <span className="text-emerald-400/90">
                  {tr('{count} 次修改', { count: task.changeCount })}
                </span>
              </>
            )}
          </span>
          {totalTokens > 0 && (
            <span className="font-mono text-[9px] text-stone-600">{totalTokens} tok</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="ai-history-drawer"
      className="flex min-h-0 flex-1 flex-col bg-stone-950"
    >
      <div className="space-y-2 border-b border-stone-800 bg-stone-900/70 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-stone-200">
            {tr('历史任务')} ({tasks.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={newTask}
              className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <MessageSquarePlus className="h-3 w-3" />
              {tr('新建任务')}
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="rounded border border-stone-700 px-1.5 py-0.5 text-[10px] text-stone-400 hover:text-stone-100"
            >
              {tr('返回对话')}
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
          <input
            data-testid="ai-history-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('模糊搜索任务标题或内容…')}
            className="w-full rounded border border-stone-700 bg-stone-950 py-1 pr-6 pl-7 text-[11px] text-stone-100 placeholder:text-stone-500 outline-none focus:border-amber-500/70"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 text-stone-500 hover:text-stone-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setStarredOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 transition ${
                starredOnly
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                  : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
              }`}
            >
              <Star className="h-2.5 w-2.5" /> {tr('仅收藏')}
            </button>
            <button
              type="button"
              onClick={() => setCurrentModOnly((v) => !v)}
              className={`rounded border px-1.5 py-0.5 transition ${
                currentModOnly
                  ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                  : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
              }`}
            >
              {tr('当前 MOD')}
            </button>
          </div>
          {tasks.length > 0 && (
            confirmClear ? (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    void clearAllTasks();
                    setConfirmClear(false);
                  }}
                  className="rounded bg-rose-600 px-1.5 py-0.5 text-white hover:bg-rose-500"
                >
                  {tr('确认清空全部')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-stone-400 hover:text-stone-200"
                >
                  {tr('取消')}
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-stone-500 hover:text-rose-300"
              >
                {tr('清空全部')}
              </button>
            )
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-2.5">
        {totalMatched === 0 ? (
          <div className="py-10 text-center text-[11px] text-stone-500">
            {tasks.length === 0
              ? tr('暂无本地保存的历史任务，发送首条消息后会自动保存，可随时回溯继续。')
              : tr('没有匹配的历史任务')}
          </div>
        ) : (
          <>
            {grouped.today.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                  {tr('今天')} ({grouped.today.length})
                </div>
                {grouped.today.map(renderCard)}
              </div>
            )}
            {grouped.earlier.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                  {tr('更早')} ({grouped.earlier.length})
                </div>
                {grouped.earlier.map(renderCard)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export const AiAssistantPanel: React.FC = () => {
  useLocale();
  const entries = useAiAssistantStore((s) => s.entries);
  const running = useAiAssistantStore((s) => s.running);
  const stepProgress = useAiAssistantStore((s) => s.stepProgress);
  const canContinue = useAiAssistantStore((s) => s.canContinue);
  const settings = useAiAssistantStore((s) => s.settings);
  const settingsOpen = useAiAssistantStore((s) => s.settingsOpen);
  const historyOpen = useAiAssistantStore((s) => s.historyOpen);
  const activeSkillId = useAiAssistantStore((s) => s.activeSkillId);
  const activeTaskId = useAiAssistantStore((s) => s.activeTaskId);
  const activeTaskTitle = useAiAssistantStore((s) => s.activeTaskTitle);
  const tasks = useAiAssistantStore((s) => s.tasks);
  const usage = useAiAssistantStore((s) => s.usage);
  const setSettingsOpen = useAiAssistantStore((s) => s.setSettingsOpen);
  const setHistoryOpen = useAiAssistantStore((s) => s.setHistoryOpen);
  const setActiveSkillId = useAiAssistantStore((s) => s.setActiveSkillId);
  const setOpen = useAiAssistantStore((s) => s.setOpen);
  const loadTasks = useAiAssistantStore((s) => s.loadTasks);
  const newTask = useAiAssistantStore((s) => s.newTask);
  const deleteTask = useAiAssistantStore((s) => s.deleteTask);
  const send = useAiAssistantStore((s) => s.send);
  const continueTask = useAiAssistantStore((s) => s.continueTask);
  const stop = useAiAssistantStore((s) => s.stop);
  const clearConversation = useAiAssistantStore((s) => s.clearConversation);

  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [ctxMenuOpen, setCtxMenuOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [attachHint, setAttachHint] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeSkill = getAiEditorSkillById(activeSkillId);
  const needsKey = !settings.apiKey.trim() && !isLocalOpenAiPreset(settings.presetId);

  useEffect(() => {
    void loadTasks();
    if (needsKey && !useAiAssistantStore.getState().historyOpen) setSettingsOpen(true);
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length, running]);

  const showHint = (msg: string) => {
    setAttachHint(msg);
    window.setTimeout(() => setAttachHint((prev) => (prev === msg ? null : prev)), 2500);
  };

  const addFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length) return;
    const added: AiAttachment[] = [];
    for (const file of arr.slice(0, 6)) {
      try {
        const att = await fileToAttachment(file);
        if (att) added.push(att);
      } catch {
        showHint(tr('附件读取失败：{name}', { name: file.name }));
      }
    }
    if (added.length) setAttachments((prev) => [...prev, ...added].slice(0, 8));
  };

  const attachContext = (kind: AiEditorContextKind) => {
    setCtxMenuOpen(false);
    const att = buildEditorContextAttachment(kind);
    if (!att) {
      showHint(tr('当前没有可附带的对应内容'));
      return;
    }
    setAttachments((prev) => [...prev.filter((a) => !(a.kind === 'editor_context' && a.contextType === kind)), att]);
  };

  const captureViewport = () => {
    const dataUrl = captureEditorViewportDataUrl();
    if (!dataUrl) {
      showHint(tr('请先切换到 3D 场景视图再截图'));
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: nextAiId(),
        kind: 'image',
        name: `viewport_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.jpg`,
        mimeType: 'image/jpeg',
        dataUrl,
      },
    ]);
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const submit = (text: string) => {
    if ((!text.trim() && attachments.length === 0) || running) return;
    const currentAttachments = attachments;
    setDraft('');
    setAttachments([]);
    void send(text, currentAttachments);
  };

  return (
    <aside
      data-testid="ai-assistant-panel"
      className={`flex h-full w-[380px] shrink-0 flex-col border-l bg-stone-950 ${
        dragOver ? 'border-amber-400' : 'border-stone-800'
      }`}
      onKeyDown={(e) => e.stopPropagation()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false);
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-stone-800 bg-[#1a1714] px-2 text-[12px]">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span className="shrink-0 font-semibold text-stone-100">{tr('AI 助手')}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-stone-500" title={activeTaskTitle || settings.model}>
          {activeTaskTitle || settings.model}
        </span>
        <button
          type="button"
          onClick={newTask}
          title={tr('新建隔离对话任务')}
          data-testid="ai-new-task-btn"
          className="rounded p-1 text-amber-300 transition hover:bg-stone-800 hover:text-amber-200"
        >
          <MessageSquarePlus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setHistoryOpen(!historyOpen)}
          title={tr('历史任务记录')}
          data-testid="ai-history-toggle"
          className={`flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] transition hover:bg-stone-800 ${
            historyOpen ? 'bg-stone-800 text-amber-300' : 'text-stone-400 hover:text-stone-100'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          {tasks.length > 0 && <span className="font-mono text-[9px]">{tasks.length}</span>}
        </button>
        <button
          type="button"
          onClick={() => setSkillsOpen((v) => !v)}
          title={tr('技能库')}
          data-testid="ai-skills-toggle"
          className={`rounded px-1.5 py-0.5 text-[10px] transition hover:bg-stone-800 ${
            skillsOpen || activeSkill ? 'text-amber-300' : 'text-stone-400'
          }`}
        >
          {tr('技能')}
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen(!settingsOpen)}
          title={tr('API Key 与模型设置')}
          data-testid="ai-settings-toggle"
          className={`rounded p-1 transition hover:bg-stone-800 ${settingsOpen ? 'text-amber-300' : 'text-stone-400'}`}
        >
          <Settings2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => (activeTaskId ? void deleteTask(activeTaskId) : clearConversation())}
          disabled={entries.length === 0 && !activeTaskId}
          title={tr('删除当前任务')}
          data-testid="ai-delete-current-task-btn"
          className="rounded p-1 text-stone-400 transition hover:bg-stone-800 hover:text-rose-300 disabled:opacity-30"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          title={tr('关闭 AI 助手')}
          className="rounded p-1 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {settingsOpen && <SettingsSection />}

      {historyOpen ? (
        <TaskHistoryDrawer />
      ) : (
        <>

      {skillsOpen && (
        <div
          data-testid="ai-skills-drawer"
          className="max-h-56 overflow-y-auto border-b border-stone-800 bg-stone-900/80 p-2 text-[11px]"
        >
          <div className="mb-1.5 flex items-center justify-between text-[10px] text-stone-400">
            <span>{tr('选择内置小白技能（自动注入操作规范）')}</span>
            {activeSkill && (
              <button
                type="button"
                onClick={() => setActiveSkillId(null)}
                className="text-amber-300 hover:text-amber-200"
              >
                {tr('取消选择')}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {AI_EDITOR_SKILLS.map((skill) => {
              const selected = activeSkillId === skill.id;
              return (
                <button
                  key={skill.id}
                  type="button"
                  data-testid={`ai-skill-${skill.id}`}
                  onClick={() => {
                    setActiveSkillId(selected ? null : skill.id);
                    setSkillsOpen(false);
                  }}
                  className={`rounded-md border px-2 py-1.5 text-left transition ${
                    selected
                      ? 'border-amber-500/70 bg-amber-500/15 text-amber-100'
                      : 'border-stone-800 bg-stone-950/70 text-stone-300 hover:border-amber-500/40'
                  }`}
                >
                  <div className="font-medium">{tr(skill.title)}</div>
                  <div className="mt-0.5 line-clamp-2 text-[10px] text-stone-500">{tr(skill.description)}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div ref={listRef} data-testid="ai-chat-list" className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {entries.length === 0 && (
          <div className="space-y-3 pt-2 text-center text-[11px] text-stone-400">
            <Bot className="mx-auto h-7 w-7 text-amber-500/70" />
            <p className="leading-relaxed">
              {tr('用自己的 API Key 接入大模型，直接在编辑器里对话：查看工程、新增场景物件、NPC、剧情、物品和脚本。每次修改都会先校验，可随时撤销。')}
            </p>
            {needsKey ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="mx-auto flex items-center gap-1 rounded-md border border-amber-500/60 bg-amber-500/15 px-3 py-1 text-amber-200 hover:bg-amber-500/25"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {tr('填写 API Key')}
              </button>
            ) : (
              <>
                <div className="space-y-1 text-left">
                  <div className="text-[10px] text-stone-500">{tr('内置技能（点选快速上手）')}</div>
                  <div className="grid grid-cols-2 gap-1.5" data-testid="ai-welcome-skills">
                    {AI_EDITOR_SKILLS.map((skill) => {
                      const selected = activeSkillId === skill.id;
                      return (
                        <button
                          key={skill.id}
                          type="button"
                          onClick={() => setActiveSkillId(selected ? null : skill.id)}
                          className={`rounded-md border px-2 py-1.5 text-left transition ${
                            selected
                              ? 'border-amber-500/70 bg-amber-500/15 text-amber-100'
                              : 'border-stone-800 bg-stone-900/70 text-stone-300 hover:border-amber-500/40'
                          }`}
                        >
                          <div className="text-[11px] font-medium">{tr(skill.title)}</div>
                          <div className="mt-0.5 line-clamp-1 text-[10px] text-stone-500">{tr(skill.description)}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1.5 text-left">
                  {(activeSkill ? activeSkill.starterPrompts : SUGGESTIONS).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => submit(tr(s))}
                      className="block w-full rounded-md border border-stone-800 bg-stone-900/70 px-2.5 py-1.5 text-left text-stone-300 hover:border-amber-500/50 hover:text-amber-100"
                    >
                      {tr(s)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {entries.map((entry) => (
          <ChatEntryView key={entry.id} entry={entry} />
        ))}
        {running && (
          <div className="flex items-center gap-1.5 text-[11px] text-stone-400" data-testid="ai-thinking">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            {stepProgress
              ? tr('AI 正在执行（第 {current}/{max} 步）…', {
                  current: stepProgress.current,
                  max: stepProgress.max,
                })
              : tr('AI 正在思考…')}
          </div>
        )}
        {!running && canContinue && (
          <div className="flex items-center justify-end pt-1">
            <button
              type="button"
              data-testid="ai-continue-btn"
              onClick={() => void continueTask()}
              className="flex items-center gap-1 rounded-md border border-amber-500/60 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
            >
              <ListRestart className="h-3.5 w-3.5" />
              {tr('继续执行')}
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-1.5 border-t border-stone-800 p-2">
        <div className="relative flex flex-wrap items-center gap-1">
          {activeSkill && (
            <span className="flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">
              <Sparkles className="h-2.5 w-2.5" />
              {tr(activeSkill.title)}
              <button
                type="button"
                onClick={() => setActiveSkillId(null)}
                className="rounded hover:bg-amber-500/20"
                title={tr('移除技能')}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          )}
          <div className="relative">
            <button
              type="button"
              onClick={() => setCtxMenuOpen((v) => !v)}
              data-testid="ai-attach-context-btn"
              className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-500/50 hover:text-amber-100"
            >
              <Layers className="h-3 w-3" />
              {tr('附带上下文')}
            </button>
            {ctxMenuOpen && (
              <div
                data-testid="ai-context-menu"
                className="absolute bottom-full left-0 z-20 mb-1 w-40 rounded-md border border-stone-700 bg-stone-900 p-1 shadow-xl"
              >
                {CONTEXT_OPTIONS.map((opt) => (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => attachContext(opt.kind)}
                    className="block w-full rounded px-2 py-1 text-left text-[11px] text-stone-200 hover:bg-stone-800"
                  >
                    {tr(opt.label)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="ai-attach-file-btn"
            className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-500/50 hover:text-amber-100"
          >
            <Paperclip className="h-3 w-3" />
            {tr('附件/图片')}
          </button>
          <button
            type="button"
            onClick={captureViewport}
            title={tr('截取当前 3D 视口作为图片附件')}
            data-testid="ai-capture-viewport-btn"
            className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-500/50 hover:text-amber-100"
          >
            <Camera className="h-3 w-3" />
            {tr('截图')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.json,.ts,.tsx,.js,.lua,.csv,.txt,.md,.yaml,.yml"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {attachHint && <span className="text-[10px] text-amber-300">{attachHint}</span>}
        </div>

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1" data-testid="ai-attachment-list">
            {attachments.map((att) => (
              <AttachmentChip key={att.id} attachment={att} onRemove={() => removeAttachment(att.id)} />
            ))}
          </div>
        )}

        <div className="flex items-end gap-1.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={(e) => {
              const items = Array.from(e.clipboardData?.items ?? []);
              const imgFiles = items
                .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
                .map((it) => it.getAsFile())
                .filter((f): f is File => Boolean(f));
              if (imgFiles.length > 0) {
                e.preventDefault();
                void addFiles(imgFiles);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit(draft);
              }
            }}
            rows={3}
            placeholder={
              activeSkill
                ? tr(activeSkill.placeholder)
                : tr('描述你想做的修改，支持粘贴/拖入图片与附件（Enter 发送）')
            }
            data-testid="ai-chat-input"
            className="min-h-[56px] flex-1 resize-none rounded-md border border-stone-700 bg-stone-900 px-2 py-1.5 text-[12px] text-stone-100 outline-none placeholder:text-stone-500 focus:border-amber-500/70"
          />
          {running ? (
            <button
              type="button"
              onClick={stop}
              title={tr('停止')}
              data-testid="ai-chat-stop"
              className="rounded-md border border-rose-700/70 bg-rose-950/60 p-2 text-rose-200 hover:bg-rose-900/60"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => submit(draft)}
              disabled={!draft.trim() && attachments.length === 0}
              title={tr('发送')}
              data-testid="ai-chat-send"
              className="rounded-md bg-amber-500 p-2 text-stone-950 hover:bg-amber-400 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
        {(usage.inputTokens > 0 || usage.outputTokens > 0) && (
          <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-stone-600">
            <span className="flex items-center gap-1">
              <ImageIcon className="h-2.5 w-2.5" />
              {tr('支持图片/附件/截图')}
            </span>
            <span>
              {tr('本次对话用量：输入 {input} / 输出 {output} tokens', {
                input: usage.inputTokens,
                output: usage.outputTokens,
              })}
            </span>
          </div>
        )}
      </div>
        </>
      )}
    </aside>
  );
};
