import { create } from 'zustand';
import {
  AI_PROVIDER_PRESETS,
  type AiAttachment,
  type AiChatMessage,
  type AiProviderKind,
  type AiProviderSettings,
} from '../core/ai/aiChatProvider';
import {
  runAiEditorTurn,
  type AiAppliedChange,
  type AiBuiltinAssetSummary,
  type AiEditorAgentHost,
  type AiVfxPrefabSummary,
} from '../core/ai/aiEditorAgent';
import {
  deriveAiTaskPreview,
  deriveAiTaskTitle,
  toAiTaskSummary,
  type AiTaskRecord,
  type AiTaskSummary,
} from '../core/ai/aiTaskHistory';
import { getLocale, t as tr } from '../core/i18n';
import { validateMod } from '../core/mod/validateMod';
import { loadBuiltinAssetCatalog } from '../assets/builtinCatalog';
import { getCachedJyx2VfxCatalog, loadJyx2VfxCatalog, loadModVfxCatalog } from '../engine/battle/Jyx2VfxPlayer';
import { createAiFetch } from '../platform/aiHttp';
import {
  clearStoredAiTasks,
  deleteStoredAiTask,
  getStoredAiTask,
  listStoredAiTasks,
  saveStoredAiTask,
} from '../platform/storage';
import { editorLog } from './editorConsoleStore';
import { editorTargetKey, useEditorStore } from './editorStore';

/** Local-only settings key. The API key never leaves this machine except in requests to the chosen endpoint. */
export const AI_ASSISTANT_SETTINGS_KEY = 'jyx3.aiAssistant.settings.v1';

export type AiEditorContextKind = 'scene' | 'selection' | 'table' | 'script' | 'validation';

export interface AiAssistantSettings extends AiProviderSettings {
  presetId: string;
  /** When false the key is kept in memory only and forgotten on reload. */
  rememberKey: boolean;
}

export type AiChatEntry =
  | { id: string; kind: 'user'; text: string; attachments?: AiAttachment[] }
  | { id: string; kind: 'assistant'; text: string }
  | { id: string; kind: 'tool'; toolName: string; args: string; ok: boolean; output: string }
  | { id: string; kind: 'change'; change: AiAppliedChange }
  | { id: string; kind: 'error'; text: string }
  | { id: string; kind: 'notice'; text: string };

interface AiAssistantState {
  open: boolean;
  settings: AiAssistantSettings;
  settingsOpen: boolean;
  historyOpen: boolean;
  activeSkillId: string | null;
  activeTaskId: string | null;
  activeTaskTitle: string;
  tasks: AiTaskSummary[];
  tasksLoaded: boolean;
  history: AiChatMessage[];
  entries: AiChatEntry[];
  running: boolean;
  stepProgress: { current: number; max: number } | null;
  canContinue: boolean;
  usage: { inputTokens: number; outputTokens: number };
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setSettingsOpen: (open: boolean) => void;
  setHistoryOpen: (open: boolean) => void;
  setActiveSkillId: (skillId: string | null) => void;
  updateSettings: (patch: Partial<AiAssistantSettings>) => void;
  applyPreset: (presetId: string) => void;
  loadTasks: () => Promise<void>;
  newTask: () => void;
  selectTask: (taskId: string) => Promise<boolean>;
  deleteTask: (taskId: string) => Promise<void>;
  toggleStarTask: (taskId: string) => Promise<void>;
  renameTask: (taskId: string, title: string) => Promise<void>;
  clearAllTasks: () => Promise<void>;
  send: (text: string, attachments?: AiAttachment[]) => Promise<void>;
  continueTask: () => Promise<void>;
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
export const nextAiId = () => `ai_${Date.now().toString(36)}_${(seq++).toString(36)}`;

let abortController: AbortController | null = null;
let viewportCapturer: (() => string | null) | null = null;

/** Registered by `SceneEditorPanel` so the AI assistant can snapshot the 3D viewport on demand. */
export function registerEditorViewportCapturer(fn: (() => string | null) | null): void {
  viewportCapturer = fn;
}

export function captureEditorViewportDataUrl(): string | null {
  try {
    return viewportCapturer ? viewportCapturer() : null;
  } catch {
    return null;
  }
}

function clipText(text: string, maxLen = 24_000): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}\n…[truncated ${text.length - maxLen} chars]`;
}

/** Builds an explicit user-attached context snippet from the current editor state. */
export function buildEditorContextAttachment(kind: AiEditorContextKind): AiAttachment | null {
  const s = useEditorStore.getState();
  const mod = s.mod;

  switch (kind) {
    case 'scene': {
      const sc = mod.scenes.find((x) => x.id === s.selectedSceneId) ?? mod.scenes[0];
      if (!sc) return null;
      const summary = `${sc.name} (${sc.id})`;
      return {
        id: nextAiId(),
        kind: 'editor_context',
        contextType: 'scene',
        label: tr('当前场景'),
        summary,
        content: clipText(JSON.stringify(sc, null, 1)),
      };
    }
    case 'selection': {
      const targets = s.selectedTargets.length
        ? s.selectedTargets
        : s.selectedTarget
          ? [s.selectedTarget]
          : [];
      if (targets.length === 0) return null;
      const sc = mod.scenes.find((x) => x.id === s.selectedSceneId);
      const items = targets.map((t) => {
        const key = editorTargetKey(t);
        if (!sc) return { target: key };
        if (t.kind === 'prop') return { target: key, data: sc.props.find((x) => x.id === t.id) };
        if (t.kind === 'npc') return { target: key, data: sc.npcs.find((x) => x.id === t.id) };
        if (t.kind === 'chest') return { target: key, data: sc.chests.find((x) => x.id === t.id) };
        if (t.kind === 'portal') return { target: key, data: sc.portals.find((x) => x.id === t.id) };
        if (t.kind === 'trigger') return { target: key, data: sc.triggers.find((x) => x.id === t.id) };
        return { target: key };
      });
      const summary = targets.map(editorTargetKey).slice(0, 3).join(', ');
      return {
        id: nextAiId(),
        kind: 'editor_context',
        contextType: 'selection',
        label: tr('当前选中'),
        summary,
        content: clipText(JSON.stringify(items, null, 1)),
      };
    }
    case 'table': {
      const tbl = s.activeDataTable;
      let payload: unknown;
      let summary: string = tbl;
      if (tbl === 'characters') {
        const found = mod.characters.find((x) => x.id === s.selectedCharacterId);
        payload = found ?? mod.characters.slice(0, 20);
        summary = found ? `${tbl}:${found.name}` : `${tbl} (${mod.characters.length})`;
      } else if (tbl === 'skills') {
        const found = mod.skills.find((x) => x.id === s.selectedSkillId);
        payload = found ?? mod.skills.slice(0, 20);
        summary = found ? `${tbl}:${found.name}` : `${tbl} (${mod.skills.length})`;
      } else if (tbl === 'items') {
        const found = mod.items.find((x) => x.id === s.selectedItemId);
        payload = found ?? mod.items.slice(0, 20);
        summary = found ? `${tbl}:${found.name}` : `${tbl} (${mod.items.length})`;
      } else if (tbl === 'battles') {
        const found = mod.battles.find((x) => x.id === s.selectedBattleId);
        payload = found ?? mod.battles.slice(0, 20);
        summary = found ? `${tbl}:${found.name}` : `${tbl} (${mod.battles.length})`;
      } else if (tbl === 'shops') {
        const found = mod.shops.find((x) => x.id === s.selectedShopId);
        payload = found ?? mod.shops.slice(0, 20);
        summary = found ? `${tbl}:${found.name}` : `${tbl} (${mod.shops.length})`;
      } else if (tbl.startsWith('custom:')) {
        const id = tbl.slice('custom:'.length);
        const ct = (mod.customTables ?? []).find((x) => x.id === id);
        if (!ct) return null;
        const row = ct.rows.find((r) => r.id === s.selectedCustomRowId);
        payload = row ? { table: ct.id, name: ct.name, fields: ct.fields, row } : ct;
        summary = row ? `${ct.name}:${row.id}` : `${ct.name} (${ct.rows.length})`;
      } else {
        payload = mod.customTables ?? [];
      }
      return {
        id: nextAiId(),
        kind: 'editor_context',
        contextType: 'table',
        label: tr('当前数据表'),
        summary,
        content: clipText(JSON.stringify(payload, null, 1)),
      };
    }
    case 'script': {
      const key = s.selectedLuaScriptKey;
      const code = key ? mod.scripts?.[key] : undefined;
      if (!key || code === undefined) return null;
      return {
        id: nextAiId(),
        kind: 'editor_context',
        contextType: 'script',
        label: tr('当前脚本'),
        summary: key,
        content: clipText(code),
      };
    }
    case 'validation': {
      const report = validateMod(mod);
      return {
        id: nextAiId(),
        kind: 'editor_context',
        contextType: 'validation',
        label: tr('校验报告'),
        summary: tr('{errors} 错误 / {warnings} 警告', {
          errors: report.errors.length,
          warnings: report.warnings.length,
        }),
        content: clipText(
          JSON.stringify(
            {
              valid: report.valid,
              errors: report.errors.slice(0, 60),
              warnings: report.warnings.slice(0, 40),
            },
            null,
            1
          )
        ),
      };
    }
  }
}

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
        activeDataTable: s.activeDataTable || undefined,
        selectedCharacterId: s.selectedCharacterId || undefined,
        selectedSkillId: s.selectedSkillId || undefined,
        selectedItemId: s.selectedItemId || undefined,
        selectedBattleId: s.selectedBattleId || undefined,
        selectedShopId: s.selectedShopId || undefined,
        selectedCustomRowId: s.selectedCustomRowId || undefined,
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
    listVfxPrefabs: async () => {
      await Promise.allSettled([loadJyx2VfxCatalog(), loadModVfxCatalog()]);
      const catalog = getCachedJyx2VfxCatalog();
      const out: AiVfxPrefabSummary[] = [];
      for (const p of catalog?.prefabs ?? []) {
        out.push({
          id: p.id,
          name: p.name || p.id,
          group: p.group,
          duration: p.duration,
        });
      }
      return out;
    },
    listBuiltinAssets: async ({ category }) => {
      const catalog = await loadBuiltinAssetCatalog();
      const mod = useEditorStore.getState().mod;
      const out: AiBuiltinAssetSummary[] = [];
      switch (category) {
        case 'prefab':
          for (const p of catalog.prefabs) {
            out.push({ id: p.id, name: p.name || p.id, category: p.category || 'prefab', url: p.gltfUrl });
          }
          break;
        case 'scene':
          for (const sc of catalog.builtinAssets.scenes) {
            out.push({
              id: sc.name,
              name: sc.name,
              category: sc.isBattle ? 'battle_scene' : 'scene',
              url: sc.gltfUrl,
            });
          }
          break;
        case 'bgm':
          for (const id of catalog.builtinAssets.musics) out.push({ id, name: id, category: 'bgm' });
          break;
        case 'sfx':
          for (const id of catalog.builtinAssets.sfx) out.push({ id, name: id, category: 'sfx' });
          break;
        case 'portrait':
          for (const id of catalog.builtinAssets.heads) out.push({ id, name: id, category: 'portrait' });
          for (const id of catalog.builtinAssets.sampleHeads) out.push({ id, name: id, category: 'sample_portrait' });
          break;
        case 'icon':
          for (const id of catalog.builtinAssets.items) out.push({ id, name: id, category: 'icon' });
          break;
        case 'mod_asset':
          for (const k of Object.keys(mod.scripts ?? {})) out.push({ id: k, name: k, category: 'script' });
          for (const sc of mod.scenes) out.push({ id: sc.id, name: sc.name, category: 'scene', url: sc.sceneGltfUrl });
          break;
      }
      return out;
    },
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

export function isLocalOpenAiPreset(presetId: string): boolean {
  return presetId === 'custom' || presetId === 'ollama';
}

function upsertSummaryList(list: AiTaskSummary[], summary: AiTaskSummary): AiTaskSummary[] {
  const rest = list.filter((t) => t.id !== summary.id);
  return [summary, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
}

export const useAiAssistantStore = create<AiAssistantState>((set, get) => {
  const persistCurrentTask = async (
    taskId: string,
    opts?: { createdAt?: number; title?: string; starred?: boolean }
  ): Promise<void> => {
    const s = get();
    const existing = s.tasks.find((t) => t.id === taskId);
    const now = Date.now();
    const modId = useEditorStore.getState().mod.meta.id || 'default';
    const title =
      opts?.title ??
      (existing?.title && existing.title !== tr('新任务')
        ? existing.title
        : deriveAiTaskTitle(s.entries, tr('新任务')));
    const record: AiTaskRecord<AiChatEntry> = {
      id: taskId,
      modId: existing?.modId || modId,
      title,
      preview: deriveAiTaskPreview(s.entries),
      createdAt: opts?.createdAt ?? existing?.createdAt ?? now,
      updatedAt: now,
      starred: opts?.starred ?? existing?.starred ?? false,
      activeSkillId: s.activeSkillId,
      messageCount: s.entries.filter((e) => e.kind === 'user' || e.kind === 'assistant').length,
      changeCount: s.entries.filter((e) => e.kind === 'change').length,
      usage: { ...s.usage },
      history: s.history,
      entries: s.entries,
    };
    await saveStoredAiTask(taskId, record);
    const summary = toAiTaskSummary(record);
    set((cur) => ({
      activeTaskTitle: cur.activeTaskId === taskId ? title : cur.activeTaskTitle,
      tasks: upsertSummaryList(cur.tasks, summary),
    }));
  };

  return {
    open: false,
    settings: loadSettings(),
    settingsOpen: false,
    historyOpen: false,
    activeSkillId: null,
    activeTaskId: null,
    activeTaskTitle: '',
    tasks: [],
    tasksLoaded: false,
    history: [],
    entries: [],
    running: false,
    stepProgress: null,
    canContinue: false,
    usage: { inputTokens: 0, outputTokens: 0 },

    setOpen: (open) => {
      set({ open });
      if (open && !get().tasksLoaded) {
        void get().loadTasks();
      }
    },
    toggleOpen: () => {
      const next = !get().open;
      set({ open: next });
      if (next && !get().tasksLoaded) {
        void get().loadTasks();
      }
    },
    setSettingsOpen: (settingsOpen) =>
      set((s) => ({ settingsOpen, historyOpen: settingsOpen ? false : s.historyOpen })),
    setHistoryOpen: (historyOpen) => {
      set((s) => ({ historyOpen, settingsOpen: historyOpen ? false : s.settingsOpen }));
      if (historyOpen && !get().tasksLoaded) {
        void get().loadTasks();
      }
    },
    setActiveSkillId: (activeSkillId) => set({ activeSkillId }),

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

    loadTasks: async () => {
      const raw = await listStoredAiTasks<AiTaskRecord<AiChatEntry>>();
      const summaries = raw
        .filter((r): r is AiTaskRecord<AiChatEntry> => Boolean(r && typeof r.id === 'string'))
        .map((r) => toAiTaskSummary(r))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      set({ tasks: summaries, tasksLoaded: true });
    },

    newTask: () => {
      abortController?.abort();
      set({
        activeTaskId: null,
        activeTaskTitle: '',
        historyOpen: false,
        history: [],
        entries: [],
        running: false,
        stepProgress: null,
        canContinue: false,
        usage: { inputTokens: 0, outputTokens: 0 },
      });
    },

    selectTask: async (taskId) => {
      abortController?.abort();
      const record = await getStoredAiTask<AiTaskRecord<AiChatEntry>>(taskId);
      if (!record) return false;
      set({
        activeTaskId: record.id,
        activeTaskTitle: record.title,
        activeSkillId: record.activeSkillId ?? null,
        history: Array.isArray(record.history) ? record.history : [],
        entries: Array.isArray(record.entries) ? record.entries : [],
        usage: record.usage ?? { inputTokens: 0, outputTokens: 0 },
        running: false,
        stepProgress: null,
        canContinue: false,
        historyOpen: false,
        settingsOpen: false,
      });
      return true;
    },

    deleteTask: async (taskId) => {
      await deleteStoredAiTask(taskId);
      const isCurrent = get().activeTaskId === taskId;
      if (isCurrent) {
        abortController?.abort();
      }
      set((s) => ({
        tasks: s.tasks.filter((t) => t.id !== taskId),
        ...(isCurrent
          ? {
              activeTaskId: null,
              activeTaskTitle: '',
              history: [],
              entries: [],
              running: false,
              usage: { inputTokens: 0, outputTokens: 0 },
            }
          : {}),
      }));
    },

    toggleStarTask: async (taskId) => {
      const record = await getStoredAiTask<AiTaskRecord<AiChatEntry>>(taskId);
      if (!record) return;
      const nextStarred = !record.starred;
      const updated: AiTaskRecord<AiChatEntry> = { ...record, starred: nextStarred };
      await saveStoredAiTask(taskId, updated);
      set((s) => ({
        tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, starred: nextStarred } : t)),
      }));
    },

    renameTask: async (taskId, rawTitle) => {
      const title = rawTitle.trim();
      if (!title) return;
      const record = await getStoredAiTask<AiTaskRecord<AiChatEntry>>(taskId);
      if (!record) return;
      const updated: AiTaskRecord<AiChatEntry> = { ...record, title };
      await saveStoredAiTask(taskId, updated);
      set((s) => ({
        activeTaskTitle: s.activeTaskId === taskId ? title : s.activeTaskTitle,
        tasks: s.tasks.map((t) => (t.id === taskId ? { ...t, title } : t)),
      }));
    },

    clearAllTasks: async () => {
      abortController?.abort();
      await clearStoredAiTasks();
      set({
        tasks: [],
        activeTaskId: null,
        activeTaskTitle: '',
        history: [],
        entries: [],
        running: false,
        stepProgress: null,
        canContinue: false,
        usage: { inputTokens: 0, outputTokens: 0 },
      });
    },

    send: async (rawText, attachments = []) => {
      const text = rawText.trim();
      if ((!text && attachments.length === 0) || get().running) return;
      const { settings, activeSkillId } = get();
      // Local OpenAI-compatible servers (Ollama, LM Studio) usually need no key.
      if (!settings.apiKey.trim() && (settings.provider === 'anthropic' || !isLocalOpenAiPreset(settings.presetId))) {
        set((s) => ({ settingsOpen: true, entries: [...s.entries, { id: nextAiId(), kind: 'error', text: tr('请先填写 API Key') }] }));
        return;
      }

      const taskId = get().activeTaskId ?? nextAiId();
      const isBrandNewTask = !get().activeTaskId;
      const userText = text || tr('请分析附带的内容');
      const userMsg: AiChatMessage = {
        role: 'user',
        content: userText,
        ...(attachments.length > 0 ? { attachments } : {}),
      };
      const history = [...get().history, userMsg];
      abortController = new AbortController();
      const userEntry: AiChatEntry = {
        id: nextAiId(),
        kind: 'user',
        text: userText,
        ...(attachments.length > 0 ? { attachments } : {}),
      };
      set((s) => ({
        activeTaskId: taskId,
        activeTaskTitle: isBrandNewTask ? deriveAiTaskTitle([userEntry], tr('新任务')) : s.activeTaskTitle,
        historyOpen: false,
        history,
        running: true,
        stepProgress: { current: 1, max: 32 },
        canContinue: false,
        entries: [...s.entries, userEntry],
      }));
      void persistCurrentTask(taskId);

      let producedCount = 0;
      try {
        const result = await runAiEditorTurn({
          settings,
          host: createEditorHost(),
          history,
          activeSkillId: activeSkillId ?? undefined,
          fetchImpl: createAiFetch(),
          signal: abortController.signal,
          onStep: (current, max) => {
            if (get().activeTaskId !== taskId) return;
            set({ stepProgress: { current, max } });
          },
          onMessage: (msg) => {
            if (get().activeTaskId !== taskId) return;
            producedCount++;
            set((s) => ({ history: [...s.history, msg] }));
            void persistCurrentTask(taskId);
          },
          onEvent: (ev) => {
            if (get().activeTaskId !== taskId) return;
            if (ev.type === 'assistant') {
              if (ev.text.trim()) {
                set((s) => ({ entries: [...s.entries, { id: nextAiId(), kind: 'assistant', text: ev.text.trim() }] }));
              }
              return;
            }
            const toolEntry: AiChatEntry = {
              id: nextAiId(),
              kind: 'tool',
              toolName: ev.call.name,
              args: shortArgs(ev.call.arguments),
              ok: !ev.result.isError,
              output: ev.result.output.length > 4000 ? `${ev.result.output.slice(0, 4000)}…` : ev.result.output,
            };
            const extra: AiChatEntry[] = ev.result.change
              ? [{ id: nextAiId(), kind: 'change', change: ev.result.change }]
              : [];
            set((s) => ({ entries: [...s.entries, toolEntry, ...extra] }));
          },
        });
        if (get().activeTaskId !== taskId) return;
        set((s) => ({
          usage: {
            inputTokens: s.usage.inputTokens + result.usage.inputTokens,
            outputTokens: s.usage.outputTokens + result.usage.outputTokens,
          },
          canContinue: result.stoppedAtStepLimit,
          entries: result.stoppedAtStepLimit
            ? [...s.entries, { id: nextAiId(), kind: 'notice', text: tr('已达到单轮最多步骤数，点击「继续执行」或回复「继续」即可从断点接着做。') }]
            : s.entries,
        }));
      } catch (err) {
        if (get().activeTaskId !== taskId) return;
        const aborted = (err as Error)?.name === 'AbortError';
        set((s) => ({
          // Only drop the unanswered user message if ZERO steps completed; otherwise preserve all
          // completed assistant/tool messages so continuing resumes from the exact breakpoint.
          history: producedCount === 0 ? s.history.slice(0, -1) : s.history,
          canContinue: producedCount > 0,
          entries: [
            ...s.entries,
            aborted
              ? { id: nextAiId(), kind: 'notice', text: tr('已停止') }
              : {
                  id: nextAiId(),
                  kind: 'error',
                  text: tr('请求失败：{message}', { message: (err as Error)?.message ?? String(err) }),
                },
          ],
        }));
      } finally {
        abortController = null;
        if (get().activeTaskId === taskId) {
          set({ running: false, stepProgress: null });
          void persistCurrentTask(taskId);
        }
      }
    },

    continueTask: async () => {
      await get().send(tr('请从上一步断点继续执行剩余步骤，不要重复已完成的操作。'));
    },

    stop: () => {
      abortController?.abort();
    },

    clearConversation: () => {
      const id = get().activeTaskId;
      if (id) {
        void get().deleteTask(id);
      } else {
        get().newTask();
      }
    },
  };
});
