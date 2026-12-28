/**
 * Provider-agnostic chat client for the in-editor AI assistant (XiaStart STUDIO "API Key mode").
 *
 * Pure TypeScript: no React / DOM globals. `fetch` is injected so the agent loop can be unit-tested
 * and so the same code runs in the browser, the Vite dev server and the Tauri webview.
 *
 * Two wire protocols are supported:
 * - `openai`: OpenAI Chat Completions with function tools. Works with any OpenAI-compatible endpoint
 *   (OpenAI, DeepSeek, Qwen / DashScope compatible mode, Moonshot, OpenRouter, local Ollama / LM Studio…).
 * - `anthropic`: Anthropic Messages API with tools.
 */

export type AiProviderKind = 'openai' | 'anthropic';

export interface AiProviderSettings {
  provider: AiProviderKind;
  /** API root, e.g. `https://api.openai.com/v1` or `https://api.anthropic.com`. */
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AiProviderPreset {
  id: string;
  /** zh-CN label key, translated by the UI layer. */
  label: string;
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  { id: 'openai', label: 'OpenAI', provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.5' },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-5-5',
  },
  { id: 'deepseek', label: 'DeepSeek', provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  {
    id: 'minimax',
    label: 'MiniMax',
    provider: 'openai',
    baseUrl: 'https://api.minimaxi.com/v1',
    model: 'MiniMax-M2.5',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    provider: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4.5',
  },
  {
    id: 'moonshot',
    label: 'Moonshot / Kimi',
    provider: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-auto',
  },
  {
    id: 'siliconflow',
    label: '硅基流动（SiliconFlow）',
    provider: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
  },
  {
    id: 'dashscope',
    label: '通义千问（阿里云百炼）',
    provider: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  { id: 'openrouter', label: 'OpenRouter', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5.5' },
  { id: 'ollama', label: 'Ollama（本地）', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'qwen3' },
  { id: 'custom', label: '自定义（OpenAI 兼容）', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'qwen3' },
];

export interface AiToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Raw argument text when the model sent something that is not a JSON object. */
  rawArguments?: string;
}

export type AiAttachment =
  | {
      id: string;
      kind: 'image';
      name: string;
      mimeType: string;
      dataUrl: string;
      width?: number;
      height?: number;
    }
  | {
      id: string;
      kind: 'text_file';
      name: string;
      mimeType?: string;
      content: string;
      truncated?: boolean;
    }
  | {
      id: string;
      kind: 'editor_context';
      contextType: 'scene' | 'selection' | 'table' | 'script' | 'validation';
      label: string;
      summary: string;
      content: string;
    };

export type AiChatMessage =
  | { role: 'user'; content: string; attachments?: AiAttachment[] }
  | {
      role: 'assistant';
      content: string;
      toolCalls?: AiToolCall[];
      /** Reasoning trace returned by OpenAI-compatible thinking models (DeepSeek / Kimi / Qwen / MiniMax). */
      reasoningContent?: string;
      /** Verbatim Anthropic thinking / redacted_thinking blocks required across tool-use turns. */
      thinkingBlocks?: Array<Record<string, unknown>>;
    }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export interface AiToolDefinition {
  name: string;
  description: string;
  /** JSON Schema of the tool's argument object. */
  parameters: Record<string, unknown>;
}

export interface AiCompletionRequest {
  /**
   * Optional stable leading part of the system prompt (instructions, docs). It is sent before
   * `system` and marked cacheable where the provider supports it (Anthropic `cache_control`;
   * OpenAI caches identical prefixes automatically).
   */
  systemPrefix?: string;
  system: string;
  messages: AiChatMessage[];
  tools: AiToolDefinition[];
  maxTokens?: number;
}

export interface AiCompletionResult {
  text: string;
  toolCalls: AiToolCall[];
  reasoningContent?: string;
  thinkingBlocks?: Array<Record<string, unknown>>;
  usage?: { inputTokens?: number; outputTokens?: number };
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class AiProviderError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AiProviderError';
    this.status = status;
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let withScheme = trimmed;
  if (!/^https?:\/\//i.test(withScheme)) {
    const isLocal = /^(localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(withScheme);
    withScheme = `${isLocal ? 'http' : 'https'}://${withScheme}`;
  }
  return withScheme.replace(/\/+$/, '');
}

export interface AiResolvedEndpoints {
  baseUrl: string;
  chatUrl: string;
  modelsUrl: string;
}

/**
 * Normalizes an OpenAI-compatible base URL into chat & models endpoints.
 * - Bare origin (`https://api.minimaxi.com`) gets `/v1` automatically.
 * - Full endpoint (`.../v1/chat/completions`) is used as-is without duplicating suffixes.
 * - Custom versioned path (`.../compatible-mode/v1`, `.../api/paas/v4`) is preserved.
 */
export function resolveOpenAiEndpoints(rawBaseUrl: string): AiResolvedEndpoints {
  const base = normalizeBaseUrl(rawBaseUrl);
  if (!base) return { baseUrl: '', chatUrl: '', modelsUrl: '' };
  if (/\/chat\/completions$/i.test(base)) {
    const root = base.replace(/\/chat\/completions$/i, '');
    return { baseUrl: root, chatUrl: base, modelsUrl: `${root}/models` };
  }
  let hasPath = false;
  try {
    const parsed = new URL(base);
    hasPath = parsed.pathname.replace(/\/+$/, '').length > 0;
  } catch {
    hasPath = /\/[^/]+/.test(base.replace(/^https?:\/\//i, ''));
  }
  const root = hasPath ? base : `${base}/v1`;
  return {
    baseUrl: root,
    chatUrl: `${root}/chat/completions`,
    modelsUrl: `${root}/models`,
  };
}

/**
 * Normalizes an Anthropic-compatible base URL into messages & models endpoints.
 * Compatible with `https://api.anthropic.com`, `https://api.anthropic.com/v1`,
 * and `https://api.minimaxi.com/anthropic`.
 */
export function resolveAnthropicEndpoints(rawBaseUrl: string): AiResolvedEndpoints {
  const base = normalizeBaseUrl(rawBaseUrl);
  if (!base) return { baseUrl: '', chatUrl: '', modelsUrl: '' };
  if (/\/messages$/i.test(base)) {
    const root = base.replace(/\/messages$/i, '');
    return { baseUrl: root, chatUrl: base, modelsUrl: `${root}/models?limit=100` };
  }
  const root = /\/v1$/i.test(base) ? base : `${base}/v1`;
  return {
    baseUrl: root,
    chatUrl: `${root}/messages`,
    modelsUrl: `${root}/models?limit=100`,
  };
}

export function resolveAiChatEndpoint(settings: Pick<AiProviderSettings, 'provider' | 'baseUrl'>): AiResolvedEndpoints {
  return settings.provider === 'anthropic'
    ? resolveAnthropicEndpoints(settings.baseUrl)
    : resolveOpenAiEndpoints(settings.baseUrl);
}

function formatUserTextWithAttachments(content: string, attachments?: AiAttachment[]): string {
  const textBlocks: string[] = [];
  for (const att of attachments ?? []) {
    if (att.kind === 'editor_context') {
      textBlocks.push(
        `<editor_context type="${att.contextType}" label="${att.label}">\n${att.content}\n</editor_context>`
      );
    } else if (att.kind === 'text_file') {
      const note = att.truncated ? ' (truncated)' : '';
      textBlocks.push(`<attachment name="${att.name}"${note}>\n${att.content}\n</attachment>`);
    }
  }
  if (!textBlocks.length) return content;
  return `${textBlocks.join('\n\n')}\n\n${content}`;
}

function parseDataUrl(dataUrl: string, fallbackMime = 'image/jpeg'): { mimeType: string; data: string } | null {
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1] || fallbackMime, data: match[2] };
}

function parseArgs(raw: unknown): { args: Record<string, unknown>; raw?: string } {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { args: raw as Record<string, unknown> };
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return { args: {} };
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { args: parsed as Record<string, unknown> };
      }
    } catch {
      // fall through: keep the raw text so the tool layer can report it to the model
    }
    return { args: {}, raw: text };
  }
  return { args: {} };
}

// ---------------------------------------------------------------------------------------------
// OpenAI-compatible wire format
// ---------------------------------------------------------------------------------------------

export function buildOpenAiRequestBody(model: string, req: AiCompletionRequest): Record<string, unknown> {
  const system = req.systemPrefix ? `${req.systemPrefix}\n\n${req.system}` : req.system;
  const messages: Array<Record<string, unknown>> = [{ role: 'system', content: system }];
  for (const m of req.messages) {
    if (m.role === 'user') {
      const text = formatUserTextWithAttachments(m.content, m.attachments);
      const images = (m.attachments ?? []).filter(
        (a): a is Extract<AiAttachment, { kind: 'image' }> => a.kind === 'image' && Boolean(a.dataUrl)
      );
      if (images.length > 0) {
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text },
            ...images.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } })),
          ],
        });
      } else {
        messages.push({ role: 'user', content: text });
      }
    } else if (m.role === 'assistant') {
      const out: Record<string, unknown> = { role: 'assistant', content: m.content || null };
      if (m.reasoningContent !== undefined) {
        out.reasoning_content = m.reasoningContent;
      }
      if (m.toolCalls?.length) {
        out.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.rawArguments ?? JSON.stringify(tc.arguments) },
        }));
      }
      messages.push(out);
    } else {
      messages.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    }
  }
  const body: Record<string, unknown> = { model, messages };
  if (req.tools.length) {
    body.tools = req.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
  }
  return body;
}

export function parseOpenAiResponse(json: unknown): AiCompletionResult {
  const root = (json ?? {}) as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }> | null;
        reasoning_content?: string | null;
        tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: unknown } }>;
      };
    }>;
    error?: { message?: string } | string;
    msg?: string;
    message?: string;
    base_resp?: { status_code?: number; status_msg?: string };
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const msg = root.choices?.[0]?.message;
  if (!msg) {
    const apiErr =
      root.base_resp?.status_msg ||
      (typeof root.error === 'string' ? root.error : root.error?.message) ||
      root.msg ||
      root.message;
    if (apiErr) {
      const code = root.base_resp?.status_code;
      throw new AiProviderError(code ? `API error (${code}): ${apiErr}` : `API error: ${apiErr}`);
    }
    throw new AiProviderError('Empty response: no choices returned');
  }
  const text =
    typeof msg.content === 'string'
      ? msg.content
      : Array.isArray(msg.content)
        ? msg.content.map((p) => p.text ?? '').join('')
        : '';
  const toolCalls: AiToolCall[] = (msg.tool_calls ?? []).map((tc, idx) => {
    const { args, raw } = parseArgs(tc.function?.arguments);
    return {
      id: tc.id || `call_${idx}`,
      name: tc.function?.name ?? '',
      arguments: args,
      ...(raw !== undefined ? { rawArguments: raw } : {}),
    };
  });
  const reasoningContent =
    typeof msg.reasoning_content === 'string' && msg.reasoning_content.length > 0
      ? msg.reasoning_content
      : undefined;
  return {
    text,
    toolCalls,
    ...(reasoningContent !== undefined ? { reasoningContent } : {}),
    usage: root.usage
      ? { inputTokens: root.usage.prompt_tokens, outputTokens: root.usage.completion_tokens }
      : undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// Anthropic Messages wire format
// ---------------------------------------------------------------------------------------------

export function buildAnthropicRequestBody(model: string, req: AiCompletionRequest): Record<string, unknown> {
  const messages: Array<{ role: 'user' | 'assistant'; content: Array<Record<string, unknown>> }> = [];
  const push = (role: 'user' | 'assistant', block: Record<string, unknown>) => {
    const last = messages[messages.length - 1];
    if (last && last.role === role) {
      last.content.push(block);
    } else {
      messages.push({ role, content: [block] });
    }
  };
  for (const m of req.messages) {
    if (m.role === 'user') {
      const images = (m.attachments ?? []).filter(
        (a): a is Extract<AiAttachment, { kind: 'image' }> => a.kind === 'image' && Boolean(a.dataUrl)
      );
      for (const img of images) {
        const parsed = parseDataUrl(img.dataUrl, img.mimeType);
        if (parsed) {
          push('user', {
            type: 'image',
            source: { type: 'base64', media_type: parsed.mimeType, data: parsed.data },
          });
        }
      }
      push('user', { type: 'text', text: formatUserTextWithAttachments(m.content, m.attachments) });
    } else if (m.role === 'assistant') {
      for (const tb of m.thinkingBlocks ?? []) {
        push('assistant', tb);
      }
      if (m.content) push('assistant', { type: 'text', text: m.content });
      for (const tc of m.toolCalls ?? []) {
        push('assistant', { type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments });
      }
      if (!m.thinkingBlocks?.length && !m.content && !m.toolCalls?.length) {
        push('assistant', { type: 'text', text: '…' });
      }
    } else {
      push('user', { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content });
    }
  }
  return {
    model,
    max_tokens: req.maxTokens ?? 8192,
    system: req.systemPrefix
      ? [
          { type: 'text', text: req.systemPrefix, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: req.system },
        ]
      : req.system,
    messages,
    ...(req.tools.length
      ? {
          tools: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters,
          })),
        }
      : {}),
  };
}

export function parseAnthropicResponse(json: unknown): AiCompletionResult {
  const root = (json ?? {}) as {
    content?: Array<Record<string, unknown> & { type?: string; text?: string; id?: string; name?: string; input?: unknown }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  if (!Array.isArray(root.content)) {
    throw new AiProviderError('Empty response: no content returned');
  }
  let text = '';
  const toolCalls: AiToolCall[] = [];
  const thinkingBlocks: Array<Record<string, unknown>> = [];
  for (const block of root.content) {
    if (block.type === 'thinking' || block.type === 'redacted_thinking') {
      thinkingBlocks.push({ ...block });
    } else if (block.type === 'text' && block.text) {
      text += block.text;
    } else if (block.type === 'tool_use') {
      const { args, raw } = parseArgs(block.input);
      toolCalls.push({
        id: block.id || `toolu_${toolCalls.length}`,
        name: block.name ?? '',
        arguments: args,
        ...(raw !== undefined ? { rawArguments: raw } : {}),
      });
    }
  }
  return {
    text,
    toolCalls,
    ...(thinkingBlocks.length > 0 ? { thinkingBlocks } : {}),
    usage: root.usage
      ? { inputTokens: root.usage.input_tokens, outputTokens: root.usage.output_tokens }
      : undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------

function extractErrorMessage(status: number, bodyText: string, hasImages = false): string {
  let baseMsg = '';
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
      msg?: string;
      base_resp?: { status_code?: number; status_msg?: string };
    };
    const msg =
      parsed.base_resp?.status_msg ??
      (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message ?? parsed.message ?? parsed.msg);
    if (msg) baseMsg = `HTTP ${status}: ${msg}`;
  } catch {
    // not JSON
  }
  if (!baseMsg) {
    const snippet = bodyText.trim().slice(0, 300);
    baseMsg = snippet ? `HTTP ${status}: ${snippet}` : `HTTP ${status}`;
  }
  if (hasImages && status === 400 && /image|vision|multimodal|content.*string|unsupported.*type/i.test(baseMsg)) {
    return `${baseMsg}（当前模型可能不支持图片输入，请切换支持视觉的模型或移除图片后重试）`;
  }
  return baseMsg;
}

function buildHeaders(settings: AiProviderSettings): Record<string, string> {
  if (settings.provider === 'anthropic') {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-api-key': settings.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      // Required for calls made directly from a browser / webview with the user's own key.
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    return headers;
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (settings.apiKey.trim()) headers.authorization = `Bearer ${settings.apiKey.trim()}`;
  return headers;
}

export async function requestAiCompletion(
  settings: AiProviderSettings,
  req: AiCompletionRequest,
  opts: { fetchImpl?: FetchLike; signal?: AbortSignal } = {}
): Promise<AiCompletionResult> {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const isAnthropic = settings.provider === 'anthropic';
  const endpoints = resolveAiChatEndpoint(settings);
  if (!endpoints.chatUrl) {
    throw new AiProviderError('Invalid Base URL: endpoint is empty');
  }
  const url = endpoints.chatUrl;
  const body = isAnthropic
    ? buildAnthropicRequestBody(settings.model, req)
    : buildOpenAiRequestBody(settings.model, req);
  const hasImages = req.messages.some(
    (m) => m.role === 'user' && (m.attachments ?? []).some((a) => a.kind === 'image')
  );

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: buildHeaders(settings),
      body: JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    if (err instanceof AiProviderError) throw err;
    throw new AiProviderError(`Network error: ${(err as Error)?.message ?? String(err)}`);
  }
  const bodyText = await res.text();
  if (!res.ok) {
    throw new AiProviderError(extractErrorMessage(res.status, bodyText, hasImages), res.status);
  }
  let json: unknown;
  try {
    json = JSON.parse(bodyText);
  } catch {
    throw new AiProviderError(`Invalid JSON response: ${bodyText.slice(0, 200)}`);
  }
  return isAnthropic ? parseAnthropicResponse(json) : parseOpenAiResponse(json);
}

/** Lists model ids offered by the endpoint (`GET /models`). */
export async function listAiModels(
  settings: AiProviderSettings,
  opts: { fetchImpl?: FetchLike; signal?: AbortSignal } = {}
): Promise<string[]> {
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const endpoints = resolveAiChatEndpoint(settings);
  if (!endpoints.modelsUrl) {
    throw new AiProviderError('Invalid Base URL: endpoint is empty');
  }
  const headers = buildHeaders(settings);
  delete headers['content-type'];
  let res: Response;
  try {
    res = await fetchImpl(endpoints.modelsUrl, { method: 'GET', headers, signal: opts.signal });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    if (err instanceof AiProviderError) throw err;
    throw new AiProviderError(`Network error: ${(err as Error)?.message ?? String(err)}`);
  }
  const bodyText = await res.text();
  if (!res.ok) throw new AiProviderError(extractErrorMessage(res.status, bodyText), res.status);
  let json: { data?: Array<{ id?: string }>; models?: Array<{ id?: string; name?: string }> };
  try {
    json = JSON.parse(bodyText) as typeof json;
  } catch {
    throw new AiProviderError(`Invalid JSON response: ${bodyText.slice(0, 200)}`);
  }
  const list = json.data ?? json.models ?? [];
  return Array.from(
    new Set(list.map((m) => (m as { id?: string }).id ?? (m as { name?: string }).name ?? '').filter(Boolean))
  ).sort();
}

/** Probes connectivity & API key against the configured endpoint (tries `/models`, then minimal completion). */
export async function testAiConnection(
  settings: AiProviderSettings,
  opts: { fetchImpl?: FetchLike; signal?: AbortSignal } = {}
): Promise<{ ok: true; endpoint: string; modelCount?: number; reply?: string }> {
  const endpoints = resolveAiChatEndpoint(settings);
  if (!endpoints.chatUrl) throw new AiProviderError('Invalid Base URL: endpoint is empty');
  try {
    const models = await listAiModels(settings, opts);
    return { ok: true, endpoint: endpoints.chatUrl, modelCount: models.length };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    // Some OpenAI-compatible gateways do not implement GET /models (404/405); fall back to a tiny chat probe.
    const status = err instanceof AiProviderError ? err.status : undefined;
    if (status === 404 || status === 405 || status === 501) {
      const probe = await requestAiCompletion(
        settings,
        { system: 'Reply with OK.', messages: [{ role: 'user', content: 'ping' }], tools: [], maxTokens: 16 },
        opts
      );
      return { ok: true, endpoint: endpoints.chatUrl, reply: probe.text.slice(0, 60) };
    }
    throw err;
  }
}
