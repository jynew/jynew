import React, { useEffect, useState } from 'react';
import { Code2, FileCode2, GitBranch, Play, Plus, Trash2, Unlink } from 'lucide-react';
import { runEventGraph, type EventRuntimeBridge } from '../../core/events/eventRunner';
import {
  EventGraphSchema,
  type EventGraph,
  type EventNode,
  type EventNodeType,
} from '../../core/schema/modSchema';
import { useEditorStore } from '../../store/editorStore';
import { AudioAssetField } from './AssetPreviewWidgets';

const NODE_TYPES: Array<{ type: EventNodeType; label: string; color: string }> = [
  { type: 'talk', label: '角色对话', color: 'border-sky-500/60 bg-sky-950/60' },
  { type: 'askYesNo', label: '是非询问', color: 'border-amber-500/60 bg-amber-950/60' },
  { type: 'choice', label: '多分支选择', color: 'border-amber-400/60 bg-amber-950/60' },
  { type: 'showMessage', label: '提示框', color: 'border-stone-500/60 bg-stone-900' },
  { type: 'startBattle', label: '触发战斗', color: 'border-red-500/60 bg-red-950/60' },
  { type: 'addItem', label: '获得物品', color: 'border-emerald-500/60 bg-emerald-950/60' },
  { type: 'removeItem', label: '移除物品', color: 'border-emerald-700/60 bg-emerald-950/50' },
  { type: 'checkItem', label: '检查物品', color: 'border-teal-500/60 bg-teal-950/60' },
  { type: 'joinTeam', label: '邀入队伍', color: 'border-cyan-500/60 bg-cyan-950/60' },
  { type: 'leaveTeam', label: '移出队伍', color: 'border-cyan-700/60 bg-cyan-950/50' },
  { type: 'checkTeam', label: '检查入队', color: 'border-cyan-500/60 bg-cyan-950/60' },
  { type: 'setFlag', label: '设置Flag', color: 'border-purple-500/60 bg-purple-950/60' },
  { type: 'checkFlag', label: '检查Flag', color: 'border-purple-500/60 bg-purple-950/60' },
  { type: 'modifyStat', label: '修改属性', color: 'border-indigo-500/60 bg-indigo-950/60' },
  { type: 'openShop', label: '打开商店', color: 'border-yellow-500/60 bg-yellow-950/60' },
  { type: 'rest', label: '客栈休息', color: 'border-green-500/60 bg-green-950/60' },
  { type: 'teleport', label: '场景传送', color: 'border-blue-500/60 bg-blue-950/60' },
  { type: 'setEntityVisible', label: '实体显隐', color: 'border-pink-500/60 bg-pink-950/60' },
  { type: 'playAudio', label: '播放音频', color: 'border-violet-500/60 bg-violet-950/60' },
  { type: 'endGame', label: '结局终章', color: 'border-rose-500/60 bg-rose-950/70' },
];

function getPortsForNode(node: EventNode): Array<{ port: string; label: string }> {
  if (node.type === 'askYesNo' || node.type === 'checkFlag' || node.type === 'checkItem' || node.type === 'checkTeam') {
    return [
      { port: 'yes', label: '是 (yes)' },
      { port: 'no', label: '否 (no)' },
    ];
  }
  if (node.type === 'startBattle') {
    return [
      { port: 'win', label: '胜 (win)' },
      { port: 'lose', label: '败 (lose)' },
    ];
  }
  if (node.type === 'choice') {
    return (node.choices ?? []).map((c, idx) => ({
      port: `choice_${idx}`,
      label: `选项${idx + 1}: ${c.label.slice(0, 8)}`,
    }));
  }
  if (node.type === 'endGame') return [];
  return [{ port: 'next', label: '下一步' }];
}

function getEdgeTarget(node: EventNode, port: string): string | undefined {
  if (port.startsWith('choice_')) {
    const idx = Number(port.replace('choice_', ''));
    return node.choices?.[idx]?.nextNodeId;
  }
  if (port === 'next') return node.next;
  return node.outputs?.[port];
}

export const EventGraphEditor: React.FC = () => {
  const {
    mod,
    selectedEventId,
    selectedNodeId,
    eventViewMode,
    setSelectedEventId,
    setSelectedNodeId,
    setEventViewMode,
    mutateMod,
  } = useEditorStore();

  const eventGraph = mod.events.find((e) => e.id === selectedEventId) ?? mod.events[0];
  const luaKeys = Object.keys(mod.luaScripts ?? {}).sort((a, b) => Number(a) - Number(b));
  const [selectedLuaKey, setSelectedLuaKey] = useState<string>(() => luaKeys[0] ?? '1');
  const [luaFilter, setLuaFilter] = useState('');
  const [modeSwitch, setModeSwitch] = useState<'lua' | 'graph'>(() =>
    mod.events.length === 0 && luaKeys.length > 0 ? 'lua' : 'graph'
  );
  const [linkingFrom, setLinkingFrom] = useState<{ nodeId: string; port: string } | null>(null);
  const [dragging, setDragging] = useState<{
    nodeId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [testLogs, setTestLogs] = useState<string[] | null>(null);

  useEffect(() => {
    if (eventGraph) {
      setJsonText(JSON.stringify(eventGraph, null, 2));
      setJsonError(null);
    }
  }, [eventGraph]);

  const createNewEvent = () => {
    const id = `ev_${Date.now().toString(36)}`;
    mutateMod((d) => {
      const ev: EventGraph = {
        id,
        name: `新剧情事件 ${d.events.length + 1}`,
        description: '',
        nodes: [
          {
            id: 'n_start',
            type: 'start',
            position: { x: 80, y: 140 },
            data: {},
            next: 'n_talk',
            outputs: {},
          },
          {
            id: 'n_talk',
            type: 'talk',
            position: { x: 320, y: 140 },
            data: { speakerId: d.protagonistId, text: '少侠请留步！' },
            outputs: {},
          },
        ],
      };
      d.events.push(ev);
    });
    setSelectedEventId(id);
    setModeSwitch('graph');
  };

  if (modeSwitch === 'lua' || !eventGraph) {
    const filteredLua = luaKeys.filter((k) => !luaFilter || k.includes(luaFilter)).slice(0, 120);
    const activeLuaCode = mod.luaScripts?.[selectedLuaKey] ?? '';
    return (
      <div className="flex h-full w-full overflow-hidden">
        <div className="flex w-64 shrink-0 flex-col border-r border-stone-800 bg-stone-900/95">
          <div className="border-b border-stone-800 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-amber-200">
                Lua 剧情脚本 ({luaKeys.length})
              </span>
              <button
                onClick={createNewEvent}
                className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300"
              >
                <Plus className="h-3 w-3" /> 节点图
              </button>
            </div>
            <input
              value={luaFilter}
              onChange={(e) => setLuaFilter(e.target.value)}
              placeholder="搜索脚本编号 (如 1, 693)..."
              className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs text-stone-100"
            />
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2 text-xs">
            {filteredLua.map((k) => (
              <button
                key={k}
                onClick={() => setSelectedLuaKey(k)}
                className={`block w-full truncate rounded px-2.5 py-1.5 text-left ${
                  selectedLuaKey === k
                    ? 'bg-amber-500/20 text-amber-200 font-bold'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                ka{k}.lua
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-1 flex-col bg-stone-950">
          <div className="flex items-center justify-between border-b border-stone-800 bg-stone-900 px-4 py-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 font-bold text-amber-200">
                <FileCode2 className="h-4 w-4" /> ka{selectedLuaKey}.lua
              </span>
              {mod.events.length > 0 && (
                <button
                  onClick={() => setModeSwitch('graph')}
                  className="rounded border border-stone-700 px-2.5 py-1 text-stone-300 hover:border-amber-500"
                >
                  切换至可视化节点图 ({mod.events.length})
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {selectedLuaKey && mod.luaScripts?.[selectedLuaKey] !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    let nextKey = '';
                    mutateMod((d) => {
                      if (!d.luaScripts) return;
                      delete d.luaScripts[selectedLuaKey];
                      nextKey = Object.keys(d.luaScripts)[0] ?? '';
                    });
                    setSelectedLuaKey(nextKey);
                  }}
                  className="flex items-center gap-1 rounded border border-red-900/60 bg-red-950/50 px-2.5 py-1 text-red-300 hover:bg-red-900/60"
                >
                  <Trash2 className="h-3.5 w-3.5" /> 删除脚本
                </button>
              )}
              <button
                onClick={() => {
                  const nk = `custom_${Date.now().toString(36)}`;
                  mutateMod((d) => {
                    d.luaScripts = { ...(d.luaScripts ?? {}), [nk]: 'Talk(0, "新脚本测试", "talkname0", 1);\ndo return end;' };
                  });
                  setSelectedLuaKey(nk);
                }}
                className="rounded bg-amber-500/20 px-3 py-1 text-amber-300 hover:bg-amber-500/30"
              >
                + 新建 Lua 脚本
              </button>
            </div>
          </div>
          <textarea
            value={activeLuaCode}
            onChange={(e) =>
              mutateMod((d) => {
                d.luaScripts = { ...(d.luaScripts ?? {}), [selectedLuaKey]: e.target.value };
              })
            }
            className="flex-1 bg-stone-950 p-4 font-mono text-xs leading-relaxed text-emerald-200 focus:outline-none"
          />
        </div>
      </div>
    );
  }

  const selectedNode = eventGraph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const addNode = (type: EventNodeType) => {
    const id = `n_${Date.now().toString(36)}`;
    const defaultData: Record<string, unknown> =
      type === 'talk'
        ? { speakerId: mod.protagonistId, text: '新对话内容……' }
        : type === 'askYesNo'
          ? { prompt: '是否继续？' }
          : type === 'showMessage'
            ? { message: '获得提示信息' }
            : type === 'startBattle'
              ? { battleId: mod.battles[0]?.id ?? '' }
              : type === 'openShop'
                ? { shopId: mod.shops[0]?.id ?? '' }
                : type === 'addItem' || type === 'removeItem' || type === 'checkItem'
                  ? { itemId: mod.items[0]?.id ?? '', count: 1 }
                  : type === 'joinTeam' || type === 'leaveTeam' || type === 'checkTeam'
                    ? { characterId: mod.characters[1]?.id ?? mod.protagonistId }
                    : type === 'setFlag' || type === 'checkFlag'
                      ? { key: 'custom_flag', value: true, equals: true }
                      : type === 'modifyStat'
                        ? { targetId: 'protagonist', stat: 'pinde', delta: 5 }
                        : type === 'teleport'
                          ? { sceneId: mod.scenes[0]?.id ?? '' }
                          : type === 'setEntityVisible'
                            ? { entityId: '', visible: false }
                            : type === 'playAudio'
                              ? { kind: 'sfx', id: 'click' }
                              : type === 'endGame'
                                ? { title: '江湖新篇', summary: '自定义结局描述', endingKind: 'good' }
                                : {};

    mutateMod((d) => {
      const ev = d.events.find((e) => e.id === eventGraph.id);
      if (!ev) return;
      ev.nodes.push({
        id,
        type,
        position: { x: 220 + (ev.nodes.length % 4) * 90, y: 100 + (ev.nodes.length % 5) * 60 },
        data: defaultData,
        outputs: {},
        choices:
          type === 'choice'
            ? [{ label: '选项一' }, { label: '选项二' }]
            : undefined,
      });
    });
    setSelectedNodeId(id);
  };

  const connectPortTo = (targetNodeId: string) => {
    if (!linkingFrom || linkingFrom.nodeId === targetNodeId) {
      setLinkingFrom(null);
      return;
    }
    mutateMod((d) => {
      const ev = d.events.find((e) => e.id === eventGraph.id);
      const src = ev?.nodes.find((n) => n.id === linkingFrom.nodeId);
      if (!src) return;
      if (linkingFrom.port.startsWith('choice_')) {
        const idx = Number(linkingFrom.port.replace('choice_', ''));
        if (src.choices && src.choices[idx]) {
          src.choices[idx].nextNodeId = targetNodeId;
        }
      } else if (linkingFrom.port === 'next') {
        src.next = targetNodeId;
      } else {
        src.outputs = { ...src.outputs, [linkingFrom.port]: targetNodeId };
      }
    });
    setLinkingFrom(null);
  };

  const clearPort = (nodeId: string, port: string) => {
    mutateMod((d) => {
      const ev = d.events.find((e) => e.id === eventGraph.id);
      const src = ev?.nodes.find((n) => n.id === nodeId);
      if (!src) return;
      if (port.startsWith('choice_')) {
        const idx = Number(port.replace('choice_', ''));
        if (src.choices?.[idx]) src.choices[idx].nextNodeId = undefined;
      } else if (port === 'next') {
        src.next = undefined;
      } else if (src.outputs) {
        delete src.outputs[port];
      }
    });
  };

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      const res = EventGraphSchema.safeParse(parsed);
      if (!res.success) {
        setJsonError(res.error.issues[0]?.message ?? 'Schema 校验失败');
        return;
      }
      mutateMod((d) => {
        const idx = d.events.findIndex((e) => e.id === eventGraph.id);
        if (idx >= 0) d.events[idx] = res.data;
      });
      setJsonError(null);
    } catch (e) {
      setJsonError((e as Error).message);
    }
  };

  const handleTestRun = async () => {
    const logs: string[] = [];
    const flags: Record<string, boolean | number | string> = {};
    const mockBridge: EventRuntimeBridge = {
      talk: async (sid, sname, txt) => {
        logs.push(`[对话] ${sname || sid}: ${txt}`);
      },
      choice: async (prompt, opts) => {
        logs.push(`[选择] ${prompt} -> 自动选[0] ${opts[0] ?? ''}`);
        return 0;
      },
      askYesNo: async (prompt) => {
        logs.push(`[是非] ${prompt} -> 模拟回答: 是`);
        return true;
      },
      showMessage: async (msg) => {
        logs.push(`[提示] ${msg}`);
      },
      startBattle: async (bid) => {
        logs.push(`[战斗] 触发战斗 "${bid}" -> 模拟胜利`);
        return 'victory';
      },
      addItem: (iid, cnt) => {
        logs.push(`[物品+] ${iid} × ${cnt}`);
      },
      removeItem: (iid, cnt) => {
        logs.push(`[物品-] ${iid} × ${cnt}`);
        return true;
      },
      hasItem: (iid) => {
        logs.push(`[检查物品] ${iid} -> true`);
        return true;
      },
      joinTeam: (cid) => logs.push(`[入队] ${cid}`),
      leaveTeam: (cid) => logs.push(`[离队] ${cid}`),
      isInTeam: () => false,
      modifyStat: (t, s, delta) => logs.push(`[属性] ${t}.${s} += ${delta}`),
      setFlag: (k, v) => {
        flags[k] = v;
        logs.push(`[SetFlag] ${k} = ${String(v)}`);
      },
      getFlag: (k) => flags[k],
      rest: async () => {
        logs.push(`[休息] 全队状态回满`);
      },
      openShop: async (sid) => {
        logs.push(`[商店] 打开 ${sid}`);
      },
      teleport: async (sc) => {
        logs.push(`[传送] 前往场景 ${sc}`);
      },
      setEntityVisible: (eid, vis) => logs.push(`[显隐] ${eid} = ${vis}`),
      playAudio: (k, id) => logs.push(`[音频] ${k}:${id}`),
      endGame: async (title) => {
        logs.push(`[结局] ${title}`);
      },
    };
    const report = await runEventGraph(eventGraph, mockBridge);
    logs.push(`执行完成：共 ${report.stepsExecuted} 步`);
    setTestLogs(logs);
  };

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Left Event List & Add Node Palette */}
      <div className="flex w-64 shrink-0 flex-col border-r border-stone-800 bg-stone-900/95">
        <div className="border-b border-stone-800 p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-400">事件图列表</span>
            <button
              onClick={createNewEvent}
              className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300"
            >
              <Plus className="h-3 w-3" /> 新建事件
            </button>
          </div>
          <select
            value={eventGraph.id}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100"
          >
            {mod.events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} ({ev.id})
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          <div className="mb-2 text-xs font-semibold text-stone-400">添加节点</div>
          <div className="grid grid-cols-2 gap-1.5">
            {NODE_TYPES.map((nt) => (
              <button
                key={nt.type}
                onClick={() => addNode(nt.type)}
                className="rounded-lg border border-stone-800 bg-stone-950 px-2 py-1.5 text-left text-[11px] text-stone-200 hover:border-amber-500/60"
              >
                + {nt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Center Graph / JSON Canvas */}
      <div className="relative flex flex-1 flex-col bg-stone-950">
        <div className="flex items-center justify-between border-b border-stone-800 bg-stone-900/80 px-4 py-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setEventViewMode('graph')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 ${
                eventViewMode === 'graph'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" /> 可视化节点图
            </button>
            <button
              onClick={() => setEventViewMode('json')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 ${
                eventViewMode === 'json'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> JSON DSL 源码
            </button>
            <button
              onClick={() => setModeSwitch('lua')}
              className="flex items-center gap-1.5 rounded-lg border border-stone-700 px-3 py-1.5 text-stone-300 hover:border-amber-500"
            >
              <FileCode2 className="h-3.5 w-3.5" /> Lua 脚本 ({luaKeys.length})
            </button>
            {linkingFrom && (
              <span className="ml-2 rounded-full bg-sky-500/20 px-3 py-1 text-sky-200">
                请点击目标节点卡片完成连线（右键或点击空白取消）
              </span>
            )}
          </div>
          <button
            onClick={() => void handleTestRun()}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-emerald-200 hover:bg-emerald-500/30"
          >
            <Play className="h-3.5 w-3.5" /> 模拟推演事件
          </button>
        </div>

        {eventViewMode === 'graph' ? (
          <div
            className="relative flex-1 overflow-auto bg-[radial-gradient(#292524_1px,transparent_1px)] [background-size:20px_20px]"
            onPointerMove={(e) => {
              if (!dragging) return;
              const dx = e.clientX - dragging.startX;
              const dy = e.clientY - dragging.startY;
              mutateMod((d) => {
                const ev = d.events.find((x) => x.id === eventGraph.id);
                const nd = ev?.nodes.find((n) => n.id === dragging.nodeId);
                if (nd) {
                  nd.position = {
                    x: Math.max(20, Math.round(dragging.origX + dx)),
                    y: Math.max(20, Math.round(dragging.origY + dy)),
                  };
                }
              }, false);
            }}
            onPointerUp={() => setDragging(null)}
            onClick={() => {
              if (linkingFrom) setLinkingFrom(null);
            }}
          >
            <div className="relative h-[1100px] w-[2000px]">
              {/* Bezier SVG Edges */}
              <svg className="pointer-events-none absolute inset-0 h-full w-full">
                {eventGraph.nodes.flatMap((src) =>
                  getPortsForNode(src).map(({ port }) => {
                    const tid = getEdgeTarget(src, port);
                    const dst = tid
                      ? eventGraph.nodes.find((n) => n.id === tid)
                      : undefined;
                    if (!dst) return null;
                    const x1 = src.position.x + 210;
                    const y1 = src.position.y + 42;
                    const x2 = dst.position.x;
                    const y2 = dst.position.y + 30;
                    const mx = (x1 + x2) / 2;
                    return (
                      <path
                        key={`${src.id}_${port}_${dst.id}`}
                        d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                        stroke={port === 'no' || port === 'lose' ? '#f87171' : '#f59e0b'}
                        strokeWidth="2.2"
                        fill="none"
                        opacity="0.8"
                      />
                    );
                  })
                )}
              </svg>

              {/* Node Cards */}
              {eventGraph.nodes.map((node) => {
                const styleMeta = NODE_TYPES.find((nt) => nt.type === node.type);
                const isSel = selectedNodeId === node.id;
                const ports = getPortsForNode(node);
                return (
                  <div
                    key={node.id}
                    style={{ left: node.position.x, top: node.position.y }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (linkingFrom) {
                        connectPortTo(node.id);
                      } else {
                        setSelectedNodeId(node.id);
                      }
                    }}
                    className={`absolute w-[210px] rounded-xl border p-2.5 text-xs shadow-xl transition ${
                      styleMeta?.color ?? 'border-amber-400/70 bg-stone-900'
                    } ${isSel ? 'ring-2 ring-amber-400' : ''}`}
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedNodeId(node.id);
                        setDragging({
                          nodeId: node.id,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX: node.position.x,
                          origY: node.position.y,
                        });
                      }}
                      className="flex cursor-grab items-center justify-between border-b border-white/10 pb-1.5 font-bold text-stone-100"
                    >
                      <span>{styleMeta?.label ?? node.type}</span>
                      <span className="text-[10px] font-normal text-stone-400">
                        {node.id}
                      </span>
                    </div>

                    <div className="mt-1.5 line-clamp-2 min-h-[24px] text-[11px] text-stone-300">
                      {String(
                        node.data?.text ??
                          node.data?.prompt ??
                          node.data?.message ??
                          node.data?.battleId ??
                          node.data?.shopId ??
                          node.data?.key ??
                          node.type
                      )}
                    </div>

                    {/* Output Ports */}
                    {ports.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-white/10 pt-1.5">
                        {ports.map(({ port, label }) => {
                          const targetId = getEdgeTarget(node, port);
                          return (
                            <div
                              key={port}
                              className="flex items-center justify-between gap-1 text-[10px]"
                            >
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLinkingFrom({ nodeId: node.id, port });
                                }}
                                className="rounded bg-black/35 px-1.5 py-0.5 text-amber-200 hover:bg-amber-500 hover:text-stone-950"
                              >
                                {label} → {targetId ?? '未连'}
                              </button>
                              {targetId && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    clearPort(node.id, port);
                                  }}
                                  title="断开连线"
                                  className="text-stone-400 hover:text-red-400"
                                >
                                  <Unlink className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col p-4">
            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              className="flex-1 rounded-xl border border-stone-800 bg-stone-900 p-3 font-mono text-xs text-emerald-200 focus:border-amber-500 focus:outline-none"
            />
            {jsonError && (
              <div className="mt-2 text-xs text-red-400">校验错误：{jsonError}</div>
            )}
            <div className="mt-3 flex justify-end">
              <button
                onClick={handleApplyJson}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                应用 JSON 修改
              </button>
            </div>
          </div>
        )}

        {testLogs && (
          <div className="border-t border-stone-800 bg-stone-900 p-3 text-xs">
            <div className="mb-1 flex items-center justify-between font-bold text-emerald-300">
              <span>事件推演日志</span>
              <button
                onClick={() => setTestLogs(null)}
                className="text-stone-400 hover:text-stone-200"
              >
                收起
              </button>
            </div>
            <div className="max-h-28 overflow-y-auto space-y-0.5 text-stone-300">
              {testLogs.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Right Node Inspector */}
      <div className="w-72 shrink-0 overflow-y-auto border-l border-stone-800 bg-stone-900/95 p-4 text-xs">
        <div className="mb-3 border-b border-stone-800 pb-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-amber-200">事件基本属性</span>
            <button
              type="button"
              onClick={() => {
                let nextId = '';
                mutateMod((d) => {
                  d.events = d.events.filter((x) => x.id !== eventGraph.id);
                  nextId = d.events[0]?.id ?? '';
                });
                setSelectedEventId(nextId);
                setSelectedNodeId(null);
              }}
              className="rounded border border-red-900/60 bg-red-950/50 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-900/60"
            >
              删除事件
            </button>
          </div>
          <label className="mt-2 block text-[11px] text-stone-400">事件名称</label>
          <input
            value={eventGraph.name}
            onChange={(e) =>
              mutateMod((d) => {
                const ev = d.events.find((x) => x.id === eventGraph.id);
                if (ev) ev.name = e.target.value;
              })
            }
            className="mt-1 w-full rounded border border-stone-700 bg-stone-950 px-2 py-1 text-stone-100"
          />
        </div>

        {selectedNode ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sky-200">
                节点：{selectedNode.type} ({selectedNode.id})
              </span>
              {selectedNode.type !== 'start' && (
                <button
                  onClick={() => {
                    mutateMod((d) => {
                      const ev = d.events.find((x) => x.id === eventGraph.id);
                      if (ev) {
                        ev.nodes = ev.nodes.filter((n) => n.id !== selectedNode.id);
                      }
                    });
                    setSelectedNodeId(null);
                  }}
                  className="rounded bg-red-950/70 p-1 text-red-300 hover:bg-red-900"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {selectedNode.type === 'talk' && (
              <>
                <label className="block text-[11px] text-stone-400">说话角色</label>
                <select
                  value={String(selectedNode.data.speakerId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.speakerId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <label className="block text-[11px] text-stone-400">对白内容</label>
                <textarea
                  rows={4}
                  value={String(selectedNode.data.text ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.text = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 p-2"
                />
              </>
            )}

            {(selectedNode.type === 'askYesNo' || selectedNode.type === 'choice') && (
              <>
                <label className="block text-[11px] text-stone-400">询问文案</label>
                <textarea
                  rows={3}
                  value={String(selectedNode.data.prompt ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.prompt = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 p-2"
                />
              </>
            )}

            {selectedNode.type === 'showMessage' && (
              <>
                <label className="block text-[11px] text-stone-400">提示文本</label>
                <textarea
                  rows={3}
                  value={String(selectedNode.data.message ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.message = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 p-2"
                />
              </>
            )}

            {selectedNode.type === 'startBattle' && (
              <>
                <label className="block text-[11px] text-stone-400">选择战斗</label>
                <select
                  value={String(selectedNode.data.battleId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.battleId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.battles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </>
            )}

            {selectedNode.type === 'openShop' && (
              <>
                <label className="block text-[11px] text-stone-400">选择商店</label>
                <select
                  value={String(selectedNode.data.shopId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.shopId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </>
            )}

            {selectedNode.type === 'choice' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-stone-400">分支选项</span>
                  <button
                    type="button"
                    onClick={() =>
                      mutateMod((d) => {
                        const n = d.events
                          .find((x) => x.id === eventGraph.id)
                          ?.nodes.find((x) => x.id === selectedNode.id);
                        if (!n) return;
                        n.choices = [...(n.choices ?? []), { label: `选项 ${(n.choices?.length ?? 0) + 1}` }];
                      })
                    }
                    className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300"
                  >
                    + 选项
                  </button>
                </div>
                {(selectedNode.choices ?? []).map((ch, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      value={ch.label}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const n = d.events
                            .find((x) => x.id === eventGraph.id)
                            ?.nodes.find((x) => x.id === selectedNode.id);
                          if (n?.choices?.[idx]) n.choices[idx].label = e.target.value;
                        })
                      }
                      className="flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mutateMod((d) => {
                          const n = d.events
                            .find((x) => x.id === eventGraph.id)
                            ?.nodes.find((x) => x.id === selectedNode.id);
                          if (n?.choices && n.choices.length > 1) n.choices.splice(idx, 1);
                        })
                      }
                      className="text-stone-500 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {(selectedNode.type === 'addItem' ||
              selectedNode.type === 'removeItem' ||
              selectedNode.type === 'checkItem') && (
              <>
                <label className="block text-[11px] text-stone-400">选择道具</label>
                <select
                  value={String(selectedNode.data.itemId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.itemId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.id})
                    </option>
                  ))}
                </select>
                <label className="block text-[11px] text-stone-400">数量</label>
                <input
                  type="number"
                  min={1}
                  value={Number(selectedNode.data.count ?? 1)}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.count = Math.max(1, Number(e.target.value) || 1);
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
              </>
            )}

            {(selectedNode.type === 'joinTeam' ||
              selectedNode.type === 'leaveTeam' ||
              selectedNode.type === 'checkTeam') && (
              <>
                <label className="block text-[11px] text-stone-400">选择角色</label>
                <select
                  value={String(selectedNode.data.characterId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.characterId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </select>
              </>
            )}

            {selectedNode.type === 'modifyStat' && (
              <>
                <label className="block text-[11px] text-stone-400">目标角色</label>
                <select
                  value={String(selectedNode.data.targetId ?? 'protagonist')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.targetId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  <option value="protagonist">主角 (protagonist)</option>
                  {mod.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))}
                </select>
                <label className="block text-[11px] text-stone-400">属性名 (如 pinde / silver / attack / hp)</label>
                <input
                  value={String(selectedNode.data.stat ?? 'pinde')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.stat = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
                <label className="block text-[11px] text-stone-400">变化值 (delta)</label>
                <input
                  type="number"
                  value={Number(selectedNode.data.delta ?? 0)}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.delta = Number(e.target.value) || 0;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
              </>
            )}

            {selectedNode.type === 'teleport' && (
              <>
                <label className="block text-[11px] text-stone-400">目标场景</label>
                <select
                  value={String(selectedNode.data.sceneId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.sceneId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  {mod.scenes.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name} ({sc.id})
                    </option>
                  ))}
                </select>
              </>
            )}

            {selectedNode.type === 'setEntityVisible' && (
              <>
                <label className="block text-[11px] text-stone-400">实体 ID</label>
                <input
                  value={String(selectedNode.data.entityId ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.entityId = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedNode.data.visible)}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const n = d.events
                          .find((x) => x.id === eventGraph.id)
                          ?.nodes.find((x) => x.id === selectedNode.id);
                        if (n) n.data.visible = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  显示该实体 (visible)
                </label>
              </>
            )}

            {selectedNode.type === 'playAudio' && (
              <>
                <label className="block text-[11px] text-stone-400">音频类型</label>
                <select
                  value={String(selectedNode.data.kind ?? 'sfx')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.kind = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                >
                  <option value="sfx">音效 (sfx)</option>
                  <option value="bgm">背景音乐 (bgm)</option>
                </select>
                <AudioAssetField
                  label="音频资源"
                  kind={String(selectedNode.data.kind) === 'bgm' ? 'bgm' : 'sfx'}
                  value={String(selectedNode.data.id ?? '')}
                  onChange={(val) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.id = val;
                    })
                  }
                />
              </>
            )}

            {(selectedNode.type === 'setFlag' || selectedNode.type === 'checkFlag') && (
              <>
                <label className="block text-[11px] text-stone-400">Flag 键名</label>
                <input
                  value={String(selectedNode.data.key ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.key = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
                <label className="block text-[11px] text-stone-400">
                  {selectedNode.type === 'setFlag' ? '设定值 (value)' : '比较值 (equals)'}
                </label>
                <input
                  value={String(
                    selectedNode.type === 'setFlag'
                      ? selectedNode.data.value ?? true
                      : selectedNode.data.equals ?? true
                  )}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const parsed: boolean | number | string =
                      raw === 'true'
                        ? true
                        : raw === 'false'
                          ? false
                          : raw !== '' && !Number.isNaN(Number(raw))
                            ? Number(raw)
                            : raw;
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (!n) return;
                      if (selectedNode.type === 'setFlag') n.data.value = parsed;
                      else n.data.equals = parsed;
                    });
                  }}
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
              </>
            )}

            {selectedNode.type === 'endGame' && (
              <>
                <label className="block text-[11px] text-stone-400">结局标题</label>
                <input
                  value={String(selectedNode.data.title ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.title = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1"
                />
                <label className="block text-[11px] text-stone-400">结局摘要</label>
                <textarea
                  rows={4}
                  value={String(selectedNode.data.summary ?? '')}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const n = d.events
                        .find((x) => x.id === eventGraph.id)
                        ?.nodes.find((x) => x.id === selectedNode.id);
                      if (n) n.data.summary = e.target.value;
                    })
                  }
                  className="w-full rounded border border-stone-700 bg-stone-950 p-2"
                />
              </>
            )}
          </div>
        ) : (
          <p className="text-stone-500">点击画布中的任意节点卡片进行编辑或连线。</p>
        )}
      </div>
    </div>
  );
};
