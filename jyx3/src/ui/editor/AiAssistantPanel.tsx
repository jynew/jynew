import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCopy,
  FolderSync,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  applyAiModPatch,
  buildAiPromptPackage,
  extractJsonPayload,
  type ApplyAiPatchResult,
} from '../../core/mod/aiModPatch';
import { buildAiContextSnapshot } from '../../core/mod/modProjectFormat';
import { reloadLocalModProject, saveLocalModProject } from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';

const LS_LLM_CFG_KEY = 'jyx3_ai_llm_config_v1';

interface LlmConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

function loadLlmConfig(): LlmConfig {
  try {
    const raw =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(LS_LLM_CFG_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LlmConfig>;
      return {
        baseUrl: parsed.baseUrl || 'https://api.openai.com/v1',
        model: parsed.model || 'gpt-4o-mini',
        apiKey: parsed.apiKey || '',
      };
    }
  } catch {
    // ignore storage restriction
  }
  return {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: '',
  };
}

const PRESET_REQUESTS: Array<{
  label: string;
  scope: 'scene' | 'story' | 'data' | 'full';
  prompt: string;
}> = [
  {
    label: '布置当前场景 (建筑+宝箱+NPC)',
    scope: 'scene',
    prompt:
      '请为当前场景设计并放置合理的 3D 武侠建筑/自然摆件（如凉亭、松树、石灯笼），再放置 1 个含银两与物品的宝箱和 1 名带对话事件的 NPC。',
  },
  {
    label: '生成分支剧情与对话',
    scope: 'story',
    prompt:
      '请为当前场景创建一段包含开场对话、是非抉择（askYesNo）、奖励物品或触发战斗的完整 EventGraph 剧情事件。',
  },
  {
    label: '新增角色与武学',
    scope: 'data',
    prompt:
      '请新增 1 名独具特色的江湖侠客角色、1 门对应的新武学招式（含合适的 coverType 与威力）以及 1 本传授该武学的秘籍道具。',
  },
  {
    label: '配置商店与宝箱秘籍',
    scope: 'data',
    prompt:
      '请新增 1 间武林商铺并上架常用药品与兵器，同时在当前场景中放置 1 只隐藏在角落的秘籍宝箱。',
  },
  {
    label: '生成全新 3D 场景与传送',
    scope: 'full',
    prompt:
      '请新建 1 个独立 3D 江湖场景（含场景氛围主题、建筑摆件、NPC、宝箱、战棋棋盘），并在当前场景与新场景之间建立双向传送点。',
  },
];

export const AiAssistantPanel: React.FC = () => {
  const {
    mod,
    activeProject,
    selectedSceneId,
    applyModReplacement,
    markSaved,
    markReloaded,
    setActiveTab,
  } = useEditorStore();
  const { customMods, saveCustomMod, pushToast } = useGameStore();

  const [scope, setScope] = useState<'scene' | 'story' | 'data' | 'full'>('scene');
  const [userRequest, setUserRequest] = useState(PRESET_REQUESTS[0].prompt);
  const [patchText, setPatchText] = useState('');
  const [previewResult, setPreviewResult] = useState<ApplyAiPatchResult | null>(null);
  const [llmConfig, setLlmConfig] = useState<LlmConfig>(loadLlmConfig);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [syncingDisk, setSyncingDisk] = useState(false);

  const promptPackage = useMemo(
    () =>
      buildAiPromptPackage(mod, {
        userRequest,
        focusSceneId: selectedSceneId,
        focusScope: scope,
      }),
    [mod, userRequest, selectedSceneId, scope]
  );

  const saveLlmConfig = (next: LlmConfig) => {
    setLlmConfig(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(LS_LLM_CFG_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore
    }
  };

  const copyToClipboard = (text: string, msg: string) => {
    void navigator.clipboard?.writeText(text).then(() => pushToast(msg, 'success'));
  };

  const runDryRunPreview = (rawText: string) => {
    const extracted = extractJsonPayload(rawText);
    if (!extracted.ok) {
      setPreviewResult({ ok: false, error: extracted.error });
      return;
    }
    const res = applyAiModPatch(mod, extracted.data);
    setPreviewResult(res);
  };

  const handleApplyPatch = () => {
    const targetText = patchText.trim();
    if (!targetText) return;
    const extracted = extractJsonPayload(targetText);
    if (!extracted.ok) {
      setPreviewResult({ ok: false, error: extracted.error });
      return;
    }
    const res = applyAiModPatch(mod, extracted.data);
    setPreviewResult(res);
    if (!res.ok) {
      pushToast(res.error, 'warn');
      return;
    }
    applyModReplacement(res.mod, true, {
      sceneId: res.touchedSceneId,
      eventId: res.touchedEventId,
    });
    pushToast(`已应用 AI 补丁 (${res.operationsApplied} 项变更，支持 Ctrl+Z 撤销)`, 'success');
  };

  const handleGenerateViaApi = async () => {
    if (!llmConfig.apiKey.trim() || !llmConfig.baseUrl.trim()) {
      setShowApiConfig(true);
      pushToast('请先填写 OpenAI 兼容 API Base URL 与 Key', 'warn');
      return;
    }
    setGenerating(true);
    try {
      const endpoint = `${llmConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${llmConfig.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: llmConfig.model.trim() || 'gpt-4o-mini',
          temperature: 0.3,
          messages: [
            { role: 'system', content: promptPackage.systemPrompt },
            { role: 'user', content: promptPackage.userPrompt },
          ],
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 160)}`);
      }
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content?.trim() ?? '';
      if (!content) {
        throw new Error('模型返回内容为空');
      }
      setPatchText(content);
      runDryRunPreview(content);
      pushToast('AI 已生成补丁，请检查预览后点击应用', 'success');
    } catch (err) {
      pushToast(`AI 调用失败: ${(err as Error).message}`, 'warn');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveDisk = async () => {
    if (!activeProject) {
      await saveCustomMod(mod);
      markSaved();
      pushToast('已保存到浏览器本地工程库', 'success');
      return;
    }
    setSyncingDisk(true);
    try {
      const res = await saveLocalModProject(activeProject, mod);
      if (!res.ok) {
        pushToast(res.error || '保存失败', 'warn');
        return;
      }
      useModStore.getState().invalidateModCache(mod.meta.id);
      await useModStore.getState().syncLocalWorkspace(customMods);
      markSaved();
      pushToast('已将最新拆分文件 (AGENTS.md / ai-context.json / scenes / events) 写入本地目录', 'success');
    } finally {
      setSyncingDisk(false);
    }
  };

  const handleReloadDisk = async () => {
    if (!activeProject || activeProject.backend === 'browser-idb') {
      pushToast('当前工程未绑定本地磁盘目录', 'warn');
      return;
    }
    setSyncingDisk(true);
    try {
      const res = await reloadLocalModProject(activeProject);
      if (!res.ok || !res.mod) {
        pushToast(res.error || '重载失败', 'warn');
        return;
      }
      applyModReplacement(res.mod, true);
      markReloaded();
      useModStore.getState().invalidateModCache(res.mod.meta.id);
      pushToast(
        res.error ? res.error : `已从磁盘重载【${res.mod.meta.name}】`,
        res.error ? 'warn' : 'success'
      );
    } finally {
      setSyncingDisk(false);
    }
  };

  return (
    <div className="flex h-full overflow-hidden bg-stone-950 text-xs">
      {/* Left: Prompt Builder & Local Disk AI Workflow */}
      <div className="flex w-[440px] shrink-0 flex-col overflow-y-auto border-r border-stone-800 bg-stone-900/80 p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-bold text-amber-200">AI 协同生成与调整工作台</h2>
          </div>
          <button
            onClick={() => setShowApiConfig((v) => !v)}
            className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-300 hover:border-amber-500"
          >
            {showApiConfig ? '收起 API 设置' : '直连 LLM API'}
          </button>
        </div>

        {/* Local Disk Agent Sync Box */}
        <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-950/15 p-3">
          <div className="flex items-center gap-1.5 font-bold text-amber-200">
            <FolderSync className="h-4 w-4" />
            <span>外部 AI Agent 本地目录协同 (Cursor / Claude Code / Antigravity)</span>
          </div>
          <p className="text-[11px] leading-relaxed text-stone-300">
            本地工程自动拆分为 <code className="text-amber-300">scenes/*.scene.json</code>、
            <code className="text-amber-300">events/*.event.json</code>、
            <code className="text-amber-300">data/*.json</code>，并附带{' '}
            <code className="text-amber-300">AGENTS.md</code> 与{' '}
            <code className="text-amber-300">ai/ai-context.json</code>。外部 AI 直接改盘后点击下方重载即可实时预览。
          </p>
          <div className="rounded bg-stone-950/80 px-2.5 py-1.5 font-mono text-[11px] text-stone-300">
            {activeProject?.backend === 'disk-path'
              ? `磁盘路径: ${activeProject.projectPath}`
              : activeProject?.backend === 'fs-handle'
                ? `授权文件夹: ${activeProject.dirName}${activeProject.relativePath ? `/${activeProject.relativePath}` : ''}`
                : '当前为浏览器本地工程库（可在顶部「工程管理」另存到本地磁盘目录）'}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              disabled={syncingDisk}
              onClick={() => void handleSaveDisk()}
              className="flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> 同步写入磁盘
            </button>
            {(activeProject?.backend === 'disk-path' ||
              activeProject?.backend === 'fs-handle') && (
              <button
                disabled={syncingDisk}
                onClick={() => void handleReloadDisk()}
                className="flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-950/40 px-2.5 py-1.5 font-medium text-emerald-200 hover:bg-emerald-900/50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingDisk ? 'animate-spin' : ''}`} />
                从磁盘重载
              </button>
            )}
          </div>
        </div>

        {/* Optional API Config */}
        {showApiConfig && (
          <div className="space-y-2 rounded-xl border border-stone-700 bg-stone-950 p-3">
            <div className="text-[11px] font-semibold text-stone-300">
              OpenAI 兼容接口（仅保存在本地浏览器 localStorage，不会写入 MOD）
            </div>
            <input
              value={llmConfig.baseUrl}
              onChange={(e) => saveLlmConfig({ ...llmConfig, baseUrl: e.target.value })}
              placeholder="Base URL (如 https://api.openai.com/v1)"
              className="w-full rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 font-mono text-[11px] text-stone-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={llmConfig.model}
                onChange={(e) => saveLlmConfig({ ...llmConfig, model: e.target.value })}
                placeholder="Model"
                className="rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 font-mono text-[11px] text-stone-100"
              />
              <input
                type="password"
                value={llmConfig.apiKey}
                onChange={(e) => saveLlmConfig({ ...llmConfig, apiKey: e.target.value })}
                placeholder="API Key (sk-...)"
                className="rounded border border-stone-700 bg-stone-900 px-2.5 py-1.5 font-mono text-[11px] text-stone-100"
              />
            </div>
          </div>
        )}

        {/* Scope & Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-stone-300">聚焦范围</span>
            <div className="flex gap-1">
              {(
                [
                  ['scene', '当前场景'],
                  ['story', '剧情事件'],
                  ['data', '角色武学'],
                  ['full', '全工程'],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  onClick={() => setScope(id)}
                  className={`rounded px-2 py-0.5 text-[11px] ${
                    scope === id
                      ? 'bg-amber-500 font-bold text-stone-950'
                      : 'border border-stone-700 bg-stone-950 text-stone-300'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PRESET_REQUESTS.map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  setScope(p.scope);
                  setUserRequest(p.prompt);
                }}
                className="rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-300 hover:border-amber-500/60 hover:text-amber-200"
              >
                {p.label}
              </button>
            ))}
          </div>

          <textarea
            rows={4}
            value={userRequest}
            onChange={(e) => setUserRequest(e.target.value)}
            placeholder="描述你想让 AI 生成或修改的场景、宝箱、NPC、剧情或武学..."
            className="w-full rounded-xl border border-stone-700 bg-stone-950 p-2.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={generating}
              onClick={() => void handleGenerateViaApi()}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bot className="h-3.5 w-3.5" />
              )}
              AI 直接生成补丁
            </button>
            <button
              onClick={() =>
                copyToClipboard(
                  promptPackage.fullPrompt,
                  '已复制完整 AI Prompt（含上下文与 AiModPatch 协议）'
                )
              }
              className="flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-stone-200 hover:border-amber-500"
            >
              <ClipboardCopy className="h-3.5 w-3.5" /> 复制 AI Prompt
            </button>
            <button
              onClick={() =>
                copyToClipboard(
                  JSON.stringify(buildAiContextSnapshot(mod), null, 2),
                  '已复制 ai-context.json 索引'
                )
              }
              className="flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-stone-300 hover:border-amber-500"
            >
              复制上下文
            </button>
          </div>
        </div>
      </div>

      {/* Right: Patch JSON Paste, Dry-Run Validation & Apply */}
      <div className="flex flex-1 flex-col p-5 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-stone-100">
              AI 补丁 JSON 预览与安全应用（支持 AiModPatch / SceneDef / EventGraph / ModPackage）
            </h3>
            <p className="text-[11px] text-stone-400">
              粘贴任意大模型返回的 JSON（支持 ```json 代码块），先预演校验引用完整性，再一键应用到编辑器。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              disabled={!patchText.trim()}
              onClick={() => runDryRunPreview(patchText)}
              className="flex items-center gap-1 rounded-xl border border-sky-500/50 bg-sky-950/40 px-3 py-1.5 font-medium text-sky-200 hover:bg-sky-900/50 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" /> 解析预览并校验
            </button>
            <button
              disabled={!patchText.trim()}
              onClick={handleApplyPatch}
              className="flex items-center gap-1 rounded-xl bg-emerald-500 px-3.5 py-1.5 font-bold text-stone-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              <Wand2 className="h-3.5 w-3.5" /> 应用补丁（支持撤销）
            </button>
          </div>
        </div>

        <textarea
          value={patchText}
          onChange={(e) => setPatchText(e.target.value)}
          placeholder='在此粘贴 AI 输出的 AiModPatch JSON，例如：&#10;{&#10;  "summary": "放置宝箱和引路侠客",&#10;  "operations": [ ... ]&#10;}'
          className="flex-1 rounded-xl border border-stone-800 bg-stone-900 p-3 font-mono text-xs text-emerald-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
        />

        {previewResult && (
          <div
            className={`max-h-52 overflow-y-auto rounded-xl border p-3.5 ${
              previewResult.ok
                ? previewResult.validation.valid
                  ? 'border-emerald-500/45 bg-emerald-950/25'
                  : 'border-amber-500/45 bg-amber-950/25'
                : 'border-red-500/45 bg-red-950/25'
            }`}
          >
            {!previewResult.ok ? (
              <div className="flex items-center gap-2 text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{previewResult.error}</span>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      预演成功 ({previewResult.operationsApplied} 项操作) · Schema 校验：
                      {previewResult.validation.valid
                        ? '全部通过'
                        : `${previewResult.validation.errors.length} 处错误`}
                    </span>
                  </div>
                  {previewResult.touchedSceneId && (
                    <button
                      onClick={() => setActiveTab('scene')}
                      className="text-[11px] text-amber-300 hover:underline"
                    >
                      前往 3D 场景查看 →
                    </button>
                  )}
                </div>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-stone-200">
                  {previewResult.summary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                {previewResult.validation.errors.map((err, i) => (
                  <div key={i} className="text-[11px] text-red-300">
                    • [{err.path}] {err.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
