import { overridable } from '../runtime/engineOverrides';
import type { EventGraph, EventNode } from '../schema/modSchema';
import { t } from '../i18n';

export interface EventRuntimeBridge {
  talk: (speakerId: string, speakerName: string | undefined, text: string) => Promise<void>;
  choice: (prompt: string, options: string[]) => Promise<number>;
  askYesNo: (prompt: string) => Promise<boolean>;
  showMessage: (message: string) => Promise<void>;
  startBattle: (battleId: string) => Promise<'victory' | 'defeat' | 'retreated'>;
  addItem: (itemId: string, count: number) => void;
  removeItem: (itemId: string, count: number) => boolean;
  hasItem: (itemId: string, minCount: number) => boolean;
  joinTeam: (characterId: string) => void;
  leaveTeam: (characterId: string) => void;
  isInTeam: (characterId: string) => boolean;
  modifyStat: (
    target: 'protagonist' | string,
    stat: string,
    delta: number
  ) => void;
  setFlag: (key: string, value: boolean | number | string) => void;
  getFlag: (key: string) => boolean | number | string | undefined;
  rest: () => Promise<void>;
  openShop: (shopId: string) => Promise<void>;
  teleport: (sceneId: string, x: number, y: number, z: number, rotY?: number) => Promise<void>;
  setEntityVisible: (entityId: string, visible: boolean) => void;
  runNpcBehavior?: (cmd: {
    npcId: string;
    action: 'start' | 'stop' | 'pause' | 'resume' | 'moveTo';
    position?: { x: number; y: number; z: number };
    rotY?: number;
    speed?: number;
    moveAnimation?: string;
    arriveAnimation?: string;
  }) => void;
  playAudio: (kind: 'bgm' | 'sfx', id: string) => void;
  endGame: (title: string, summary: string, endingKind: 'good' | 'neutral' | 'bad') => Promise<void>;
}

export interface EventExecutionReport {
  completed: boolean;
  stepsExecuted: number;
  visitedNodeIds: string[];
  abortReason?: string;
}

const MAX_EVENT_STEPS = 500;

function pickNextNodeId(node: EventNode, port: string): string | undefined {
  if (node.outputs && node.outputs[port]) {
    return node.outputs[port];
  }
  if (port === 'next' || port === 'default') {
    return node.next;
  }
  return node.next;
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function asBoolean(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * Runs one EventGraph node and returns the id of the next node (undefined ends the graph).
 * Overridable by engine-level MODs as `events.executeNode` (args: `[node, bridge]`), e.g. to
 * add custom node types or change a built-in node's behaviour.
 */
async function executeEventNodeImpl(
  node: EventNode,
  bridge: EventRuntimeBridge
): Promise<string | undefined> {
  const current = node;
  const data = current.data ?? {};
  let nextId: string | undefined;

  switch (current.type) {
    case 'start': {
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'talk': {
      await bridge.talk(
        asString(data.speakerId, 'protagonist'),
        typeof data.speakerName === 'string' ? data.speakerName : undefined,
        asString(data.text, '……')
      );
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'choice': {
      const prompt = asString(data.prompt, t('请选择：'));
      const choices = current.choices ?? [];
      if (choices.length === 0) {
        nextId = pickNextNodeId(current, 'next');
      } else {
        const pickedIdx = await bridge.choice(
          prompt,
          choices.map((c) => c.label)
        );
        const chosen = choices[pickedIdx] ?? choices[0];
        nextId =
          chosen?.nextNodeId ??
          pickNextNodeId(current, `option_${pickedIdx}`) ??
          current.next;
      }
      break;
    }
    case 'askYesNo': {
      const yes = await bridge.askYesNo(asString(data.prompt, t('是否确认？')));
      nextId = pickNextNodeId(current, yes ? 'yes' : 'no');
      break;
    }
    case 'showMessage': {
      await bridge.showMessage(asString(data.message, ''));
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'startBattle': {
      const outcome = await bridge.startBattle(asString(data.battleId, ''));
      if (outcome === 'victory') {
        nextId = pickNextNodeId(current, 'win');
      } else if (outcome === 'retreated') {
        nextId =
          current.outputs?.retreat ??
          current.outputs?.lose ??
          current.next;
      } else {
        nextId = pickNextNodeId(current, 'lose');
      }
      break;
    }
    case 'addItem': {
      bridge.addItem(asString(data.itemId, ''), Math.max(1, asNumber(data.count, 1)));
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'removeItem': {
      const ok = bridge.removeItem(
        asString(data.itemId, ''),
        Math.max(1, asNumber(data.count, 1))
      );
      nextId =
        current.outputs?.[ok ? 'yes' : 'no'] ??
        pickNextNodeId(current, 'next');
      break;
    }
    case 'checkItem': {
      const ok = bridge.hasItem(
        asString(data.itemId, ''),
        Math.max(1, asNumber(data.count, 1))
      );
      nextId = pickNextNodeId(current, ok ? 'yes' : 'no');
      break;
    }
    case 'joinTeam': {
      bridge.joinTeam(asString(data.characterId, ''));
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'leaveTeam': {
      bridge.leaveTeam(asString(data.characterId, ''));
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'checkTeam': {
      const ok = bridge.isInTeam(asString(data.characterId, ''));
      nextId = pickNextNodeId(current, ok ? 'yes' : 'no');
      break;
    }
    case 'modifyStat': {
      bridge.modifyStat(
        asString(data.target, 'protagonist'),
        asString(data.stat, 'pinde'),
        asNumber(data.delta, 0)
      );
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'setFlag': {
      const rawVal = data.value;
      const value =
        typeof rawVal === 'boolean' ||
        typeof rawVal === 'number' ||
        typeof rawVal === 'string'
          ? rawVal
          : true;
      bridge.setFlag(asString(data.key, ''), value);
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'checkFlag': {
      const key = asString(data.key, '');
      const currentVal = bridge.getFlag(key);
      const expected = data.equals !== undefined ? data.equals : true;
      const matched =
        expected === true
          ? Boolean(currentVal)
          : expected === false
            ? !currentVal
            : currentVal === expected;
      nextId = pickNextNodeId(current, matched ? 'yes' : 'no');
      break;
    }
    case 'rest': {
      await bridge.rest();
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'openShop': {
      await bridge.openShop(asString(data.shopId, ''));
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'teleport': {
      await bridge.teleport(
        asString(data.sceneId, ''),
        asNumber(data.x, 0),
        asNumber(data.y, 0),
        asNumber(data.z, 0),
        asNumber(data.rotY, 0)
      );
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'setEntityVisible': {
      bridge.setEntityVisible(
        asString(data.entityId, ''),
        asBoolean(data.visible, true)
      );
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'npcBehavior': {
      const actionRaw = asString(data.action, 'start');
      const action =
        actionRaw === 'stop' ||
        actionRaw === 'pause' ||
        actionRaw === 'resume' ||
        actionRaw === 'moveTo'
          ? actionRaw
          : 'start';
      bridge.runNpcBehavior?.({
        npcId: asString(data.npcId, ''),
        action,
        ...(action === 'moveTo'
          ? {
              position: {
                x: asNumber(data.x, 0),
                y: asNumber(data.y, 0),
                z: asNumber(data.z, 0),
              },
            }
          : {}),
        ...(data.rotY !== undefined ? { rotY: asNumber(data.rotY, 0) } : {}),
        ...(data.speed !== undefined ? { speed: asNumber(data.speed, 2.2) } : {}),
        ...(data.moveAnimation ? { moveAnimation: asString(data.moveAnimation, 'walk') } : {}),
        ...(data.arriveAnimation ? { arriveAnimation: asString(data.arriveAnimation, '') } : {}),
      });
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'playAudio': {
      const kind = data.kind === 'sfx' ? 'sfx' : 'bgm';
      bridge.playAudio(kind, asString(data.id, 'village'));
      nextId = pickNextNodeId(current, 'next');
      break;
    }
    case 'endGame': {
      const endingKind =
        data.endingKind === 'bad'
          ? 'bad'
          : data.endingKind === 'neutral'
            ? 'neutral'
            : 'good';
      await bridge.endGame(
        asString(data.title, t('江湖终章')),
        asString(data.summary, t('一段江湖传奇就此落幕。')),
        endingKind
      );
      nextId = undefined;
      break;
    }
  }
  return nextId;
}

export const executeEventNode = overridable('events.executeNode', executeEventNodeImpl);

export async function runEventGraph(
  graph: EventGraph,
  bridge: EventRuntimeBridge
): Promise<EventExecutionReport> {
  const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
  const startNode =
    graph.nodes.find((n) => n.type === 'start') ?? graph.nodes[0];

  if (!startNode) {
    return {
      completed: false,
      stepsExecuted: 0,
      visitedNodeIds: [],
      abortReason: t('事件图为空'),
    };
  }

  let current: EventNode | undefined = startNode;
  let steps = 0;
  const visitedNodeIds: string[] = [];

  while (current && steps < MAX_EVENT_STEPS) {
    steps += 1;
    visitedNodeIds.push(current.id);
    const nextId = await executeEventNode(current, bridge);

    current = nextId ? nodesById.get(nextId) : undefined;
  }

  if (steps >= MAX_EVENT_STEPS) {
    return {
      completed: false,
      stepsExecuted: steps,
      visitedNodeIds,
      abortReason: t('事件节点执行步数超过上限（可能存在死循环连线）'),
    };
  }

  return {
    completed: true,
    stepsExecuted: steps,
    visitedNodeIds,
  };
}
