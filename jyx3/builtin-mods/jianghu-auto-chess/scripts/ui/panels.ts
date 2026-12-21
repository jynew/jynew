// @mod-owned
import type { CustomPanelSpec, Jyx3Sdk } from 'jyx3';
import type { ConnectionQuality } from '../shared/connectionQuality';
import type { RoomSummary } from '../shared/multiplayerSession';
import { me, opponent, remaining, type Session, type Snapshot, type Standing } from '../shared/authoritativeBattle';

import { action, back, type Action, type Widgets } from './panelActions';
import { marketPanel } from './marketPanel';

export const PANEL = 'jh_auto_chess';
type Translate = Jyx3Sdk['i18n']['t'];
export interface PanelState {
  rooms: RoomSummary[];
  busy: boolean;
  error: string;
  connectionError?: boolean;
  failures: number;
  confirm: boolean;
  alias: string;
  notice: string;
  retryReplay: boolean;
  targetOffer?: string;
}
const reason: Record<string, string> = {
  'last-standing': '决出胜者', 'round-limit': '十轮战罢，按声望排名',
  idle: '连续缺席判离', forfeit: '对手认输', abandoned: '全员离席，流局',
};
const exitName = (p: Standing) => p.exit === 'idle' ? '缺席' : p.exit === 'forfeit' ? '认输' :
  p.exit === 'defeat' ? '淘汰' : '在局';

// Scene loading is also triggered when a tactical battle hands control back. Keep
// players in the same match visually, without disclosing a pending replay's result.
export function matchCurtain(s: Snapshot | null, enteringBattle: boolean, t: Translate) {
  const rival = s && opponent(s);
  const round = s?.battle?.result?.replayRound ?? (s && me(s)?.outRound) ?? s?.battle?.round;
  return {
    theme: 'minimal' as const, backgroundUrl: '', logoUrl: '',
    backgroundColor: 'radial-gradient(ellipse at 50% 45%, #35372b, #191b16 60%, #100f0d)',
    accentColor: '#e6c588', seal: '棋局',
    title: round ? t('第 {n} 轮', { n: round }) : '江湖棋局',
    subtitle: rival ? t('对手 · {name}', { name: rival.displayName }) : '整军备战',
    loadingText: enteringBattle ? '正在进入战场…' : rival ? '正在返回棋局…' : '正在入席…',
  };
}

function ranks(s: Snapshot, t: Translate): Widgets[number] {
  return {
    kind: 'list', items: s.battle!.players.map((p, i) => ({
      id: p.id, label: t('第 {n} 名　{name}', { n: i + 1, name: p.id === s.playerId ? t('{name}（我）', { name: p.displayName }) : p.displayName }),
      value: t('{wins} 胜 {losses} 负　声望 {hp}', { wins: p.wins, losses: p.losses, hp: p.hp }),
      badge: p.id === s.battle!.winnerId ? '魁首' : exitName(p),
    })),
  };
}
// The same compact badge fits the panel header and the engine's tactical HUD.
// Keep warnings in the header so a change of latency never moves a purchase button.
export function pingBadge(link: ConnectionQuality, t: Translate) {
  const { state, pingMs } = link;
  const value = pingMs == null ? '—' : t('{n} ms', { n: pingMs });
  const warning = state === 'waiting' ? '等待响应' : state === 'busy' ? '服务器繁忙' : state === 'slow' ? '高延迟' :
    state === 'offline' ? '连接中断' : state === 'unavailable' ? '服务异常' : '';
  const severe = state === 'offline' || state === 'unavailable' || (pingMs ?? 0) >= 1000;
  return {
    label: 'Ping', value: warning ? value + ' · ' + t(warning) : value,
    color: severe ? '#ff8878' : warning ? '#f4bf62' : pingMs == null ? '#b8b2a6' : '#80d5ac',
  };
}

export function panel(sdk: Jyx3Sdk, mp: Session, ui: PanelState, waitingForBattle = false): CustomPanelSpec {
  const spec = roomPanel(sdk, mp, ui, waitingForBattle);
  const s = mp.snapshot();
  // Native Steam discovery doesn't contact the match authority. No made-up ping.
  if (s?.phase !== 'finished' && (s || mp.source === 'web')) {
    spec.headerBadges = [...(spec.headerBadges || []), pingBadge(mp.connection(), sdk.i18n.t)];
  }
  return spec;
}

function roomPanel(sdk: Jyx3Sdk, mp: Session, ui: PanelState, waitingForBattle: boolean): CustomPanelSpec {
  const t = sdk.i18n.t;
  const s = mp.snapshot();
  const origin = t(mp.source === 'steam' ? 'Steam · 亚服' : '网页 · 亚服');
  const base: CustomPanelSpec = { id: PANEL, title: '江湖棋局', theme: 'ink', size: 'lg', seal: '联机', closable: false };
  if (s?.battle && waitingForBattle) return {
    ...base, title: t('交锋在即 · 第 {n} 轮', { n: s.battle.result?.replayRound ?? s.battle.round }), subtitle: origin, seal: '对阵', size: 'md',
    widgets: [{ kind: 'banner', title: t('对手 · {name}', { name: opponent(s)?.displayName || t('江湖侠客') }),
      subtitle: '双方阵容已锁定，正在同步战斗。', tone: 'gold' }],
  };
  const banner: Widgets = ui.error ? [{
    kind: 'banner', title: ui.error, tone: 'crimson',
    ...(ui.connectionError ? {
      subtitle: ui.failures && s?.battle && s.phase !== 'finished'
        ? '正在自动重连，服务器仍按时推进对局。'
        : mp.connection().state === 'unavailable' ? '请稍后重试。' : '请检查连接后重试。',
      action: action('重试', 'Retry', 'primary'),
    } : {}),
  }] : ui.notice ? [{ kind: 'text', lines: [ui.notice] }] : [];
  if (!s) {
    const saved = mp.saved();
    if (saved && ui.confirm) return {
      ...base, size: 'md', title: '确定放弃旧席位？', seal: '离席',
      widgets: [{ kind: 'text', lines: ['本机将清除原房间的重连记录。', '对局仍会按时推进，连续缺席将被淘汰。'] }],
      footerActions: [action('保留席位', 'Cancel'), action('确定放弃', 'Forget', 'danger')],
    };
    return {
      ...base, title: '联机大厅', subtitle: origin + '　·　' + (ui.alias || t('江湖棋局')),
      closable: !ui.busy, onCloseApi: 'JhClose',
      headerBadges: [{ label: '对局人数', value: '2–8 人' }],
      widgets: [
        ...banner,
        ...(saved ? [{
          kind: 'banner' as const, title: '上次棋局', subtitle: t('房间 {id}', { id: saved.roomId }),
          action: action('重回棋局', 'Resume', 'primary', [], ui.busy),
        }] : []),
        { kind: 'divider', label: '等候中的房间' },
        ui.rooms.length ? { kind: 'list', items: ui.rooms.map((r) => ({
          id: r.id, label: r.name, description: t('房主 {name}', { name: r.hostName }), value: t('{n} / {max} 人', { n: r.players, max: r.maxPlayers }),
          action: action('加入房间', 'Join', 'primary', [r.id], ui.busy || !!saved),
        })) } : { kind: 'text', lines: [ui.busy ? '正在寻访各路侠客…' : '暂无空房。创建房间，等候少侠入席。'] },
      ],
      footerHint: '自选首发 · 招募升星 · 自动交锋',
      footerActions: [action('刷新', 'Refresh', 'secondary', [], ui.busy), saved
        ? action('放弃旧席位', 'Discard', 'danger', [], ui.busy)
        : action('创建房间', 'Create', 'primary', [], ui.busy)],
    };
  }
  const seat = s.players.find((p) => p.id === s.playerId)!;
  const seconds = remaining(mp, s);
  const count = t('{n} 秒', { n: seconds });
  const info = origin + '　·　' + t('房间 {id}', { id: s.room.id });
  const b = s.battle;
  const lock = ui.busy || ui.failures > 0;
  const missing = s.players.filter((p) => p.id !== s.playerId && !p.connected &&
    b?.players.some((entry) => entry.id === p.id && entry.alive)).length;
  if (ui.confirm && s.phase !== 'finished') return {
    ...base, size: 'md', title: '确定认输离席？', seal: '离席',
    widgets: [...banner, { kind: 'text', lines: ['认输将立即淘汰你的队伍，无法重新入局。', '临时离开请选「暂离」，回来后可继续原局。'] }],
    footerActions: [action('继续对局', 'Cancel'), action('确定认输', 'Forfeit', 'danger', [], lock)],
  };
  if (!b) {
    const wait = s.startAfter && Math.ceil((s.startAfter - mp.serverTime()) / 1000);
    return {
      ...base, title: s.room.name, subtitle: info,
      headerBadges: [
        { label: s.source === 'steam' ? 'Steam 已验证' : '席位', value: s.players.length + ' / ' + s.room.maxPlayers },
        { label: '已准备', value: t('{n} 人', { n: s.players.filter((p) => p.ready && p.connected).length }) },
      ],
      widgets: [...banner,
        { kind: 'list', items: s.players.map((p) => ({
          id: p.id, label: p.id === s.playerId ? t('{name}（我）', { name: p.displayName }) : p.displayName,
          value: p.host ? '房主' : '侠客', badge: !p.connected ? '重连中' : p.ready ? '已准备' : '未准备',
        })) },
        { kind: 'text', lines: [s.deadline
          ? (wait && wait > 0 && !s.canStart ? t('{n} 秒后可跳过未准备席位。', { n: wait }) + ' ' : '') + t('{n} 秒后已准备玩家自动开局。', { n: seconds })
          : '至少 2 人准备后开局。离线房主将自动交接。'] },
      ],
      footerHint: '仅已准备的在线玩家入局',
      footerActions: [action('离开房间', 'Leave', 'secondary', [], lock), back(), action(seat.ready ? '取消准备' : '准备', 'Ready',
        seat.ready ? 'secondary' : 'primary', [!seat.ready], lock),
        ...(seat.host ? [action('开始对局', 'Start', 'primary', [], lock || !s.canStart)] : [])],
    };
  }
  const self = me(s)!;
  const round = t('第 {n} 轮', { n: self.outRound ?? b.round });
  const id = b.result?.replayId;
  const battleBadges = [
    { label: '声望', value: self.hp + ' / ' + self.maxHp },
    { label: '银两', value: String(self.gold) },
    { label: '剩余', value: count },
  ];
  const retry: Action[] = ui.retryReplay && !b.acknowledged ? [action('重看战斗', 'ReplayAgain', 'primary')] : [];
  if (s.phase === 'finished') {
    const champion = b.players.find((p) => p.id === b.winnerId);
    const position = b.players.findIndex((p) => p.id === s.playerId) + 1;
    return {
      ...base, title: '棋局终了', subtitle: info + (s.source === 'steam' ? '　·　' + t('已验证 {n} 名玩家', { n: b.players.length }) : ''), theme: 'ritual', seal: '终局',
      headerBadges: [{ label: '战报', value: '服务器已结算' }, { label: '共计', value: t('{n} 轮', { n: b.round }) }],
      widgets: [...banner, {
        kind: 'banner', tone: 'gold', title: !champion ? '本局无胜者' :
          champion.id === s.playerId ? '独占鳌头 · 夺得魁首' : t('魁首 · {name}', { name: champion.displayName }),
        subtitle: reason[b.reason || ''] || '本局完结', badge: t('个人第 {n} 名', { n: position }),
      }, ranks(s, t)],
      footerHint: id && !b.result?.replayRound ? t('末轮战报 {id}', { id }) : '服务器已确认最终名次',
      footerActions: [...retry, action('返回大厅', 'Leave', 'gold', [], ui.busy)],
    };
  }
  if (!self.alive) return {
    ...base, title: t('本局止步 · {round}', { round }), subtitle: info, seal: '观战',
    widgets: [...banner, ranks(s, t)], footerHint: '比赛继续，留在此处可查看最终名次。',
    footerActions: [...retry, back(), action('返回大厅', 'Leave', 'secondary', [], lock)],
  };
  if (s.phase === 'prep') return marketPanel(sdk, s, base, banner, count, missing, lock, ranks(s, t), ui.targetOffer);
  const result = b.result!;
  const rival = opponent(s);
  const summary = (result.outcome === 'bye' ? t('本轮轮空') :
    t(result.outcome === 'victory' ? '胜过 {name}' : '惜败于 {name}', { name: rival?.displayName || t('对手') })) +
    (result.damage ? '　' + t('声望 −{n}', { n: result.damage }) : '') + '　' + t('银两 +{n}', { n: result.rewardGold });
  const income = t('底银 {base}　利息 {interest}　奖励 {bonus}', {
    base: result.base, interest: result.interest, bonus: result.bonus,
  });
  return {
    ...base, title: t('战后休整 · {round}', { round }), subtitle: summary, headerBadges: battleBadges, seal: '战报',
    widgets: [...banner, {
      kind: 'banner', tone: 'gold', title: income,
      subtitle: b.acknowledged ? (missing ? t('{n} 人重连中，倒计时结束自动开局。', { n: missing }) :
        '等候其他侠客，倒计时结束自动开局。') : '下轮全场同步换货，可购买侠客、神兵和秘籍。',
    }, ranks(s, t)],
    footerHint: (b.locked === 'auto' ? t('本轮自动出战') + '　' : '') + (id ? t('战报 {id}', { id }) : t('轮空不扣声望')),
    footerActions: [...retry, back(), action(b.acknowledged ? '已准备' : '前往商店', 'Continue', 'primary',
      [b.round], lock || b.acknowledged)],
  };
}
