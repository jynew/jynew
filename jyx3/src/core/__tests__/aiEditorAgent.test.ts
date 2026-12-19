import { describe, expect, it } from 'vitest';
import {
  buildAnthropicRequestBody,
  buildOpenAiRequestBody,
  parseAnthropicResponse,
  parseOpenAiResponse,
  requestAiCompletion,
  type AiChatMessage,
  type AiProviderSettings,
  type FetchLike,
} from '../ai/aiChatProvider';
import {
  AI_EDITOR_TOOLS,
  executeAiEditorTool,
  runAiEditorTurn,
  searchMod,
  type AiAppliedChange,
  type AiEditorAgentHost,
} from '../ai/aiEditorAgent';
import type { ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function makeHost(initial: ModPackage = TEST_MOD) {
  let mod = JSON.parse(JSON.stringify(initial)) as ModPackage;
  const applied: AiAppliedChange[] = [];
  const host: AiEditorAgentHost = {
    getMod: () => mod,
    getEditorContext: () => ({ activeTab: 'scene', selectedSceneId: initial.startSceneId }),
    applyMod: (next, change) => {
      mod = next;
      applied.push(change);
    },
  };
  return { host, applied, current: () => mod };
}

const OPENAI: AiProviderSettings = {
  provider: 'openai',
  baseUrl: 'https://api.example.com/v1/',
  model: 'test-model',
  apiKey: 'sk-test',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('AI chat provider wire formats', () => {
  const history: AiChatMessage[] = [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'get_mod_overview', arguments: {} }] },
    { role: 'tool', toolCallId: 'c1', name: 'get_mod_overview', content: '{}' },
    { role: 'tool', toolCallId: 'c2', name: 'validate_mod', content: 'ok' },
  ];

  it('builds OpenAI chat completion bodies with system prompt, tool calls and tool results', () => {
    const body = buildOpenAiRequestBody('m', { system: 'sys', messages: history, tools: AI_EDITOR_TOOLS });
    const msgs = body.messages as Array<Record<string, unknown>>;
    expect(msgs[0]).toEqual({ role: 'system', content: 'sys' });
    expect(msgs[2].tool_calls).toEqual([
      { id: 'c1', type: 'function', function: { name: 'get_mod_overview', arguments: '{}' } },
    ]);
    expect(msgs[3]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{}' });
    expect((body.tools as unknown[]).length).toBe(AI_EDITOR_TOOLS.length);
  });

  it('merges consecutive Anthropic tool results into one user turn', () => {
    const body = buildAnthropicRequestBody('m', { system: 'sys', messages: history, tools: AI_EDITOR_TOOLS });
    const msgs = body.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    expect(body.system).toBe('sys');
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[1].content[0]).toMatchObject({ type: 'tool_use', id: 'c1', name: 'get_mod_overview' });
    expect(msgs[2].content.map((b) => b.tool_use_id)).toEqual(['c1', 'c2']);
  });

  it('parses tool calls from both providers, keeping malformed arguments as raw text', () => {
    const oa = parseOpenAiResponse({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              { id: 'a', function: { name: 'search_mod', arguments: '{"query":"x"}' } },
              { id: 'b', function: { name: 'search_mod', arguments: '{oops' } },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    });
    expect(oa.toolCalls[0].arguments).toEqual({ query: 'x' });
    expect(oa.toolCalls[1].rawArguments).toBe('{oops');
    expect(oa.usage).toEqual({ inputTokens: 10, outputTokens: 2 });

    const an = parseAnthropicResponse({
      content: [
        { type: 'text', text: 'Looking' },
        { type: 'tool_use', id: 't1', name: 'validate_mod', input: {} },
      ],
    });
    expect(an.text).toBe('Looking');
    expect(an.toolCalls).toEqual([{ id: 't1', name: 'validate_mod', arguments: {} }]);
  });

  it('sends the key to the configured endpoint and surfaces API error messages', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return jsonResponse({ error: { message: 'Incorrect API key provided' } }, 401);
    };
    await expect(
      requestAiCompletion(OPENAI, { system: 's', messages: [{ role: 'user', content: 'x' }], tools: [] }, { fetchImpl })
    ).rejects.toThrow('HTTP 401: Incorrect API key provided');
    expect(calls[0].url).toBe('https://api.example.com/v1/chat/completions');
    expect((calls[0].init?.headers as Record<string, string>).authorization).toBe('Bearer sk-test');

    const anthropicCalls: string[] = [];
    await requestAiCompletion(
      { provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'c', apiKey: 'k' },
      { system: 's', messages: [{ role: 'user', content: 'x' }], tools: [] },
      {
        fetchImpl: async (url, init) => {
          anthropicCalls.push(url);
          const headers = init?.headers as Record<string, string>;
          expect(headers['x-api-key']).toBe('k');
          expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
          return jsonResponse({ content: [{ type: 'text', text: 'ok' }] });
        },
      }
    );
    expect(anthropicCalls).toEqual(['https://api.anthropic.com/v1/messages']);
  });
});

describe('AI editor tools', () => {
  it('reads overview, entities, schemas and search results without changing the MOD', () => {
    const { host, applied } = makeHost();
    const overview = executeAiEditorTool(host, { id: '1', name: 'get_mod_overview', arguments: {} });
    expect(overview.isError).toBe(false);
    expect(overview.output).toContain(TEST_MOD.startSceneId);

    const scene = executeAiEditorTool(host, {
      id: '2',
      name: 'get_entity',
      arguments: { kind: 'scene', id: TEST_MOD.scenes[0].id },
    });
    expect(JSON.parse(scene.output).id).toBe(TEST_MOD.scenes[0].id);

    const missing = executeAiEditorTool(host, { id: '3', name: 'get_entity', arguments: { kind: 'item', id: 'nope' } });
    expect(missing.isError).toBe(true);
    expect(missing.output).toContain('Existing ids');

    const schema = executeAiEditorTool(host, { id: '4', name: 'get_schema', arguments: { type: 'SceneChest' } });
    expect(schema.isError).toBe(false);
    expect(JSON.parse(schema.output).properties.silver).toBeDefined();

    expect(searchMod(TEST_MOD, TEST_MOD.characters[0].name).length).toBeGreaterThan(0);
    expect(applied).toEqual([]);
  });

  it('applies a valid patch as one change and rejects patches that add validator errors', () => {
    const { host, applied, current } = makeHost();
    const sceneId = TEST_MOD.startSceneId;
    const ok = executeAiEditorTool(host, {
      id: '1',
      name: 'apply_mod_patch',
      arguments: {
        summary: 'add chest',
        operations: [
          {
            op: 'upsertChest',
            sceneId,
            chest: { id: 'chest_ai_test', name: '测试宝箱', position: { x: 1, y: 0, z: 2 }, silver: 100, items: [] },
          },
        ],
      },
    });
    expect(ok.isError).toBe(false);
    expect(applied).toHaveLength(1);
    expect(current().scenes.find((s) => s.id === sceneId)!.chests.some((c) => c.id === 'chest_ai_test')).toBe(true);

    const bad = executeAiEditorTool(host, {
      id: '2',
      name: 'apply_mod_patch',
      arguments: { summary: 'bad', operations: [{ op: 'updateStartConfig', startSceneId: 'scene_does_not_exist' }] },
    });
    expect(bad.isError).toBe(true);
    expect(bad.output).toContain('Patch rejected');
    expect(applied).toHaveLength(1);
    expect(current().startSceneId).toBe(TEST_MOD.startSceneId);

    const malformed = executeAiEditorTool(host, {
      id: '3',
      name: 'apply_mod_patch',
      arguments: {},
      rawArguments: '{"operations": [',
    });
    expect(malformed.isError).toBe(true);
  });

  it('runs the tool loop until the model stops calling tools', async () => {
    const { host, applied } = makeHost();
    const replies = [
      {
        choices: [
          {
            message: {
              content: '',
              tool_calls: [{ id: 'c1', function: { name: 'get_mod_overview', arguments: '{}' } }],
            },
          },
        ],
      },
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'c2',
                  function: {
                    name: 'apply_mod_patch',
                    arguments: JSON.stringify({
                      summary: 'rename',
                      operations: [{ op: 'updateMeta', meta: { description: 'AI 改写的简介' } }],
                    }),
                  },
                },
              ],
            },
          },
        ],
      },
      { choices: [{ message: { content: '已更新简介。' } }] },
    ];
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: FetchLike = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return jsonResponse(replies[bodies.length - 1]);
    };
    const events: string[] = [];
    const res = await runAiEditorTurn({
      settings: OPENAI,
      host,
      history: [{ role: 'user', content: '改一下简介' }],
      fetchImpl,
      onEvent: (e) => events.push(e.type === 'tool' ? `tool:${e.call.name}` : 'assistant'),
    });
    expect(bodies).toHaveLength(3);
    expect(res.stoppedAtStepLimit).toBe(false);
    expect(res.changes).toHaveLength(1);
    expect(applied).toHaveLength(1);
    expect(host.getMod().meta.description).toBe('AI 改写的简介');
    expect(events).toEqual(['assistant', 'tool:get_mod_overview', 'assistant', 'tool:apply_mod_patch', 'assistant']);
    const last = res.messages[res.messages.length - 1];
    expect(last).toEqual({ role: 'assistant', content: '已更新简介。' });
    // Third request carries both tool results back to the model.
    const thirdMsgs = bodies[2].messages as Array<{ role: string }>;
    expect(thirdMsgs.filter((m) => m.role === 'tool')).toHaveLength(2);
  });

  it('stops at the step limit', async () => {
    const { host } = makeHost();
    const fetchImpl: FetchLike = async () =>
      jsonResponse({
        choices: [{ message: { content: '', tool_calls: [{ id: 'x', function: { name: 'validate_mod', arguments: '{}' } }] } }],
      });
    const res = await runAiEditorTurn({
      settings: OPENAI,
      host,
      history: [{ role: 'user', content: 'loop' }],
      fetchImpl,
      maxSteps: 2,
    });
    expect(res.stoppedAtStepLimit).toBe(true);
  });
});
