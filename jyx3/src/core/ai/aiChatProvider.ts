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
    id: 'dashscope',
    label: '通义千问（阿里云百炼）',
    provider: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  { id: 'openrouter', label: 'OpenRouter', provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5.5' },
  { id: 'custom', label: '自定义（OpenAI 兼容）', provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'qwen3' },
];

export interface AiToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Raw argument text when the model sent something that is not a JSON object. */
  rawArguments?: string;
}

export type AiChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: AiToolCall[] }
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
  return raw.trim().replace(/\/+$/, '');
}

function anthropicRoot(baseUrl: string): string {
  // Accept both `https://api.anthropic.com` and `https://api.anthropic.com/v1`.
  return normalizeBaseUrl(baseUrl).replace(/\/v1$/, '');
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
      messages.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const out: Record<string, unknown> = { role: 'assistant', content: m.content || null };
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
        tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: unknown } }>;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const msg = root.choices?.[0]?.message;
  if (!msg) {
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
  return {
    text,
    toolCalls,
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
      push('user', { type: 'text', text: m.content });
    } else if (m.role === 'assistant') {
      if (m.content) push('assistant', { type: 'text', text: m.content });
      for (const tc of m.toolCalls ?? []) {
        push('assistant', { type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments });
      }
      if (!m.content && !m.toolCalls?.length) push('assistant', { type: 'text', text: '…' });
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
    content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: unknown }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  if (!Array.isArray(root.content)) {
    throw new AiProviderError('Empty response: no content returned');
  }
  let text = '';
  const toolCalls: AiToolCall[] = [];
  for (const block of root.content) {
    if (block.type === 'text' && block.text) {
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
    usage: root.usage
      ? { inputTokens: root.usage.input_tokens, outputTokens: root.usage.output_tokens }
      : undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------

function extractErrorMessage(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    const msg =
      typeof parsed.error === 'string' ? parsed.error : parsed.error?.message ?? parsed.message;
    if (msg) return `HTTP ${status}: ${msg}`;
  } catch {
    // not JSON
  }
  const snippet = bodyText.trim().slice(0, 300);
  return snippet ? `HTTP ${status}: ${snippet}` : `HTTP ${status}`;
}

function buildHeaders(settings: AiProviderSettings): Record<string, string> {
  if (settings.provider === 'anthropic') {
    return {
      'content-type': 'application/json',
      'x-api-key': settings.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      // Required for calls made directly from a browser / webview with the user's own key.
      'anthropic-dangerous-direct-browser-access': 'true',
    };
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
  const url = isAnthropic
    ? `${anthropicRoot(settings.baseUrl)}/v1/messages`
    : `${normalizeBaseUrl(settings.baseUrl)}/chat/completions`;
  const body = isAnthropic
    ? buildAnthropicRequestBody(settings.model, req)
    : buildOpenAiRequestBody(settings.model, req);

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
    throw new AiProviderError(`Network error: ${(err as Error)?.message ?? String(err)}`);
  }
  const bodyText = await res.text();
  if (!res.ok) {
    throw new AiProviderError(extractErrorMessage(res.status, bodyText), res.status);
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
  const url =
    settings.provider === 'anthropic'
      ? `${anthropicRoot(settings.baseUrl)}/v1/models?limit=100`
      : `${normalizeBaseUrl(settings.baseUrl)}/models`;
  const headers = buildHeaders(settings);
  delete headers['content-type'];
  const res = await fetchImpl(url, { method: 'GET', headers, signal: opts.signal });
  const bodyText = await res.text();
  if (!res.ok) throw new AiProviderError(extractErrorMessage(res.status, bodyText), res.status);
  const json = JSON.parse(bodyText) as { data?: Array<{ id?: string }>; models?: Array<{ id?: string; name?: string }> };
  const list = json.data ?? json.models ?? [];
  return Array.from(
    new Set(list.map((m) => (m as { id?: string }).id ?? (m as { name?: string }).name ?? '').filter(Boolean))
  ).sort();
}
