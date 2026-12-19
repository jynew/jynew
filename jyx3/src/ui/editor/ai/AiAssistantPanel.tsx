import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  ListRestart,
  Loader2,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { AI_PROVIDER_PRESETS, listAiModels } from '../../../core/ai/aiChatProvider';
import { t as tr } from '../../../core/i18n';
import { useAiAssistantStore, type AiChatEntry } from '../../../store/aiAssistantStore';
import { useEditorStore } from '../../../store/editorStore';
import { MiniMarkdown } from '../../common/MiniMarkdown';
import { useLocale } from '../../common/useI18n';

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
  validate_mod: '校验工程',
  apply_mod_patch: '修改工程',
};

function openExternalLink(href: string): void {
  if (/^https?:\/\//i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
}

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
        <div className="ml-8 rounded-lg bg-amber-500/15 px-3 py-2 text-[12px] whitespace-pre-wrap text-amber-50">
          {entry.text}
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

  const fetchModels = async () => {
    setModelsState({ loading: true });
    try {
      const list = await listAiModels(settings);
      setModels(list);
      setModelsState({ loading: false });
    } catch (err) {
      setModelsState({ loading: false, error: (err as Error)?.message ?? String(err) });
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
            disabled={modelsState.loading || !settings.apiKey.trim()}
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
            placeholder={settings.provider === 'anthropic' ? 'sk-ant-…' : 'sk-…'}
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
      <label className="flex items-center gap-1.5 text-stone-300">
        <input
          type="checkbox"
          checked={settings.rememberKey}
          onChange={(e) => updateSettings({ rememberKey: e.target.checked })}
        />
        {tr('在本机记住 API Key')}
      </label>
      <p className="leading-relaxed text-stone-500">
        {tr('API Key 只保存在这台电脑上，只会发送给上面填写的接口地址。调用费用由该服务商按你的账号计费。')}
      </p>
    </div>
  );
};

export const AiAssistantPanel: React.FC = () => {
  useLocale();
  const entries = useAiAssistantStore((s) => s.entries);
  const running = useAiAssistantStore((s) => s.running);
  const settings = useAiAssistantStore((s) => s.settings);
  const settingsOpen = useAiAssistantStore((s) => s.settingsOpen);
  const usage = useAiAssistantStore((s) => s.usage);
  const setSettingsOpen = useAiAssistantStore((s) => s.setSettingsOpen);
  const setOpen = useAiAssistantStore((s) => s.setOpen);
  const send = useAiAssistantStore((s) => s.send);
  const stop = useAiAssistantStore((s) => s.stop);
  const clearConversation = useAiAssistantStore((s) => s.clearConversation);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const needsKey = !settings.apiKey.trim() && settings.presetId !== 'custom';

  useEffect(() => {
    if (needsKey) setSettingsOpen(true);
    // only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length, running]);

  const submit = (text: string) => {
    if (!text.trim() || running) return;
    setDraft('');
    void send(text);
  };

  return (
    <aside
      data-testid="ai-assistant-panel"
      className="flex h-full w-[380px] shrink-0 flex-col border-l border-stone-800 bg-stone-950"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-stone-800 bg-[#1a1714] px-2.5 text-[12px]">
        <Sparkles className="h-3.5 w-3.5 text-amber-400" />
        <span className="font-semibold text-stone-100">{tr('AI 助手')}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-stone-500" title={settings.model}>
          {settings.model}
        </span>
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
          onClick={clearConversation}
          disabled={entries.length === 0}
          title={tr('清空对话')}
          className="rounded p-1 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100 disabled:opacity-30"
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

      <div ref={listRef} data-testid="ai-chat-list" className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {entries.length === 0 && (
          <div className="space-y-3 pt-4 text-center text-[11px] text-stone-400">
            <Bot className="mx-auto h-8 w-8 text-amber-500/70" />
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
              <div className="space-y-1.5 text-left">
                {SUGGESTIONS.map((s) => (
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
            )}
          </div>
        )}
        {entries.map((entry) => (
          <ChatEntryView key={entry.id} entry={entry} />
        ))}
        {running && (
          <div className="flex items-center gap-1.5 text-[11px] text-stone-400" data-testid="ai-thinking">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            {tr('AI 正在思考…')}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-stone-800 p-2">
        <div className="flex items-end gap-1.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit(draft);
              }
            }}
            rows={3}
            placeholder={tr('描述你想做的修改，Enter 发送，Shift+Enter 换行')}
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
              disabled={!draft.trim()}
              title={tr('发送')}
              data-testid="ai-chat-send"
              className="rounded-md bg-amber-500 p-2 text-stone-950 hover:bg-amber-400 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
        {(usage.inputTokens > 0 || usage.outputTokens > 0) && (
          <div className="mt-1 text-right font-mono text-[10px] text-stone-600">
            {tr('本次对话用量：输入 {input} / 输出 {output} tokens', {
              input: usage.inputTokens,
              output: usage.outputTokens,
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
