import { create } from 'zustand';
import {
  AI_PROVIDER_PRESETS,
  type AiChatMessage,
  type AiProviderKind,
  type AiProviderSettings,
} from '../core/ai/aiChatProvider';
import {
  runAiEditorTurn,
  type AiAppliedChange,
  type AiEditorAgentHost,
} from '../core/ai/aiEditorAgent';
import { getLocale, t as tr } from '../core/i18n';
import { editorLog } from './editorConsoleStore';
import { editorTargetKey, useEditorStore } from './editorStore';

/** Local-only settings key. The API key never leaves this machine except in requests to the chosen endpoint. */
export const AI_ASSISTANT_SETTINGS_KEY = 'jyx3.aiAssistant.settings.v1';

export interface AiAssistantSettings extends AiProviderSettings {
  presetId: string;
  /** When false the key is kept in memory only and forgotten on reload. */
  rememberKey: boolean;
}

export type AiChatEntry =
  | { id: string; kind: 'user'; text: string }
  | { id: string; kind: 'assistant'; text: string }
  | { id: string; kind: 'tool'; toolName: string; args: string; ok: boolean; output: string }
  | { id: string; kind: 'change'; change: AiAppliedChange }
  | { id: string; kind: 'error'; text: string }
  | { id: string; kind: 'notice'; text: string };

interface AiAssistantState {
  open: boolean;
  settings: AiAssistantSettings;
  settingsOpen: boolean;
  history: AiChatMessage[];
  entries: AiChatEntry[];
  running: boolean;
  usage: { inputTokens: number; outputTokens: number };
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setSettingsOpen: (open: boolean) => void;
  updateSettings: (patch: Partial<AiAssistantSettings>) => void;
  applyPreset: (presetId: string) => void;
  send: (text: string) => Promise<void>;
  stop: () => void;
  clearConversation: () => void;
}

function defaultSettings(): AiAssistantSettings {
  const p = AI_PROVIDER_PRESETS[0];
  return { presetId: p.id, provider: p.provider, baseUrl: p.baseUrl, model: p.model, apiKey: '', rememberKey: true };
}

function loadSettings(): AiAssistantSettings {
  const base = defaultSettings();
  if (typeof window === 'undefined' || !window.localStorage) return base;
  try {
    const raw = window.localStorage.getItem(AI_ASSISTANT_SETTINGS_KEY);
    if (!raw) return base;
    const obj = JSON.parse(raw) as Partial<AiAssistantSettings>;
    const provider: AiProviderKind = obj.provider === 'anthropic' ? 'anthropic' : 'openai';
    return {
      presetId: typeof obj.presetId === 'string' ? obj.presetId : base.presetId,
      provider,
      baseUrl: typeof obj.baseUrl === 'string' && obj.baseUrl ? obj.baseUrl : base.baseUrl,
      model: typeof obj.model === 'string' && obj.model ? obj.model : base.model,
      apiKey: typeof obj.apiKey === 'string' ? obj.apiKey : '',
      rememberKey: obj.rememberKey !== false,
    };
  } catch {
    return base;
  }
}

function persistSettings(s: AiAssistantSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const toSave = { ...s, apiKey: s.rememberKey ? s.apiKey : '' };
    window.localStorage.setItem(AI_ASSISTANT_SETTINGS_KEY, JSON.stringify(toSave));
  } catch {
    // storage full or blocked: settings stay in memory
  }
}

let seq = 0;
const nextId = () => `ai_${Date.now().toString(36)}_${(seq++).toString(36)}`;

let abortController: AbortController | null = null;

function createEditorHost(): AiEditorAgentHost {
  return {
    getMod: () => useEditorStore.getState().mod,
    getEditorContext: () => {
      const s = useEditorStore.getState();
      return {
        activeTab: s.activeTab,
        selectedSceneId: s.selectedSceneId || undefined,
        selectedEventId: s.selectedEventId || undefined,
        selectedScriptKey: s.selectedLuaScriptKey || undefined,
        selection: s.selectedTargets.length
          ? s.selectedTargets.map(editorTargetKey).join(', ')
          : s.selectedTarget
            ? editorTargetKey(s.selectedTarget)
            : undefined,
        uiLocale: getLocale(),
      };
    },
    loadHandbook: async () =>
      (await import('../../handbook/mod-developer-handbook.zh-CN.md?raw')).default,
    applyMod: (next, change) => {
      useEditorStore
        .getState()
        .applyModReplacement(next, true, { sceneId: change.touchedSceneId, eventId: change.touchedEventId });
      editorLog(tr('AI 助手已修改工程：{summary}', { summary: change.summary.join('；') }), {
        level: 'info',
        source: 'Editor',
      });
    },
  };
}

function shortArgs(args: Record<string, unknown>): string {
  const text = JSON.stringify(args);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

export const useAiAssistantStore = create<AiAssistantState>((set, get) => ({
  open: false,
  settings: loadSettings(),
  settingsOpen: false,
  history: [],
  entries: [],
  running: false,
  usage: { inputTokens: 0, outputTokens: 0 },

  setOpen: (open) => set({ open }),
  toggleOpen: () => set((s) => ({ open: !s.open })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch };
    persistSettings(next);
    set({ settings: next });
  },

  applyPreset: (presetId) => {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    get().updateSettings({
      presetId,
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      model: preset.model,
    });
  },

  send: async (rawText) => {
    const text = rawText.trim();
    if (!text || get().running) return;
    const { settings } = get();
    // Local OpenAI-compatible servers (Ollama, LM Studio) usually need no key.
    if (!settings.apiKey.trim() && (settings.provider === 'anthropic' || settings.presetId !== 'custom')) {
      set((s) => ({ settingsOpen: true, entries: [...s.entries, { id: nextId(), kind: 'error', text: tr('请先填写 API Key') }] }));
      return;
    }

    const userMsg: AiChatMessage = { role: 'user', content: text };
    const history = [...get().history, userMsg];
    abortController = new AbortController();
    set((s) => ({
      history,
      running: true,
      entries: [...s.entries, { id: nextId(), kind: 'user', text }],
    }));

    try {
      const result = await runAiEditorTurn({
        settings,
        host: createEditorHost(),
        history,
        signal: abortController.signal,
        onEvent: (ev) => {
          if (ev.type === 'assistant') {
            if (ev.text.trim()) {
              set((s) => ({ entries: [...s.entries, { id: nextId(), kind: 'assistant', text: ev.text.trim() }] }));
            }
            return;
          }
          const toolEntry: AiChatEntry = {
            id: nextId(),
            kind: 'tool',
            toolName: ev.call.name,
            args: shortArgs(ev.call.arguments),
            ok: !ev.result.isError,
            output: ev.result.output.length > 4000 ? `${ev.result.output.slice(0, 4000)}…` : ev.result.output,
          };
          const extra: AiChatEntry[] = ev.result.change
            ? [{ id: nextId(), kind: 'change', change: ev.result.change }]
            : [];
          set((s) => ({ entries: [...s.entries, toolEntry, ...extra] }));
        },
      });
      set((s) => ({
        history: [...s.history, ...result.messages],
        usage: {
          inputTokens: s.usage.inputTokens + result.usage.inputTokens,
          outputTokens: s.usage.outputTokens + result.usage.outputTokens,
        },
        entries: result.stoppedAtStepLimit
          ? [...s.entries, { id: nextId(), kind: 'notice', text: tr('已达到单轮最多步骤数，回复「继续」可让 AI 接着做。') }]
          : s.entries,
      }));
    } catch (err) {
      const aborted = (err as Error)?.name === 'AbortError';
      set((s) => ({
        // Drop the unanswered user message so the next request stays well-formed.
        history: s.history.slice(0, -1),
        entries: [
          ...s.entries,
          aborted
            ? { id: nextId(), kind: 'notice', text: tr('已停止') }
            : {
                id: nextId(),
                kind: 'error',
                text: tr('请求失败：{message}', { message: (err as Error)?.message ?? String(err) }),
              },
        ],
      }));
    } finally {
      abortController = null;
      set({ running: false });
    }
  },

  stop: () => {
    abortController?.abort();
  },

  clearConversation: () => {
    abortController?.abort();
    set({ history: [], entries: [], usage: { inputTokens: 0, outputTokens: 0 } });
  },
}));
