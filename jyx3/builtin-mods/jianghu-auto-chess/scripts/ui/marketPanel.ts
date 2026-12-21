// @mod-owned
import type { CustomPanelCardItem, CustomPanelSpec, Jyx3Sdk } from 'jyx3';
import { me, type Snapshot } from '../shared/authoritativeBattle';
import { MAX_MANUAL_LEVEL, STAR_GAINS, interestOn, type TeamMember, type Offer } from '../shared/market';
import { action, back, type Widgets } from './panelActions';

type Stats = Pick<TeamMember, 'attack' | 'defence' | 'maxHp' | 'qinggong'>;

export function marketPanel(sdk: Jyx3Sdk, s: Snapshot, base: CustomPanelSpec, banner: Widgets,
  count: string, missing: number, lock: boolean, ranks: Widgets[number], targetOffer?: string): CustomPanelSpec {
  const b = s.battle!;
  const self = me(s)!;
  const gold = self.gold ?? 0;
  const t = sdk.i18n.t;
  const { characters, items, skills } = sdk.data;
  const stats = (c: Stats) => t('血 {hp}　攻 {atk}　防 {def}　轻 {speed}',
    { hp: c.maxHp, atk: c.attack, def: c.defence, speed: c.qinggong });
  const skill = (id: string) => skills[characters[id]!.skills[0].skillId]!;
  const move = (name: string, level: number) => t('{name} · {n} 级', { name: t(name), n: level });
  const stars = (n: number) => '★'.repeat(n);
  const squad = b.team.map(m => t(characters[m.characterId]!.name) + stars(m.stars)).join('　');
  const clock = { label: '剩余', value: count };
  const waiting = t('{n} / {max} 人锁定', { n: b.submittedCount, max: b.requiredCount });
  const warning = missing ? t('{n} 人重连中，超时自动出战', { n: missing }) :
    self.missed ? t('已连续缺席 {n} 轮，连续 {max} 轮将离席', { n: self.missed, max: b.missedLimit }) : '';
  const finish = action('锁定出战', 'Submit', 'primary', [b.round], lock || !b.team.length);
  const exit = action('认输', 'Confirm', 'danger');
  const prep: CustomPanelSpec = { ...base, size: 'xl', seal: '备战' };
  const pool = (kind: Offer['kind']) => b.offers.filter(o => o.kind === kind);

  if (b.round === 1 && !b.locked) {
    const chosen = b.team[0]?.characterId;
    return {
      ...prep, title: '首发侠客', subtitle: '全场四选一 · 可同选，锁定前可改选', theme: 'ritual', seal: '初遇',
      headerBadges: [{ label: '已选', value: chosen ? characters[chosen]!.name : '待选' }, clock],
      widgets: [...banner, {
        kind: 'cardDraft', draftId: b.roundId, revealMode: 'instant',
        cards: pool('hero').map(({ id }) => {
          const c = characters[id]!, art = skill(id), selected = chosen === id;
          return {
            id, title: c.name, subtitle: c.title, portraitId: c.portraitId, category: '侠客',
            rarity: selected ? 'legendary' : 'rare', rarityLabel: '1 级',
            highlight: move(art.name, 1), description: stats(c), tags: [art.description],
            selectedLabel: '已选择',
            action: action(selected ? '已选择' : chosen ? '改选' : '选择出战', 'Pick', 'gold',
              [b.round, id, chosen || ''], lock || selected),
          };
        }),
      }],
      footerHint: warning || (waiting + '　·　' + t('未选时由服务器随机分配一名侠客。')),
      footerActions: [exit, back(), finish],
    };
  }

  const badges = [
    { label: '声望', value: String(self.hp) },
    { label: '银两', value: String(gold) },
    { label: '利息', value: '+' + b.interest },
    clock,
  ];
  const memberCard = (m: TeamMember): CustomPanelCardItem => {
    const id = m.characterId, c = characters[id]!;
    const weapon = m.weaponId ? t(items[m.weaponId]!.name) : t('未装备');
    const book = m.manualId ? move(items[m.manualId]!.name, m.manualLevel || 1) : t('未研习');
    return {
      id, title: c.name, portraitId: c.portraitId, badge: stars(m.stars), badgeColor: '#b38334',
      subtitle: move(skill(id).name, m.stars), description: stats(m), meta: weapon + '　·　' + book,
    };
  };
  const formation: Widgets[number] = { kind: 'cards', columns: b.team.length === 1 ? 1 : 2, items: b.team.map(memberCard) };
  const size = t('上阵 {n}/{max}', { n: b.team.length, max: b.capacity });
  const round = t('第 {n} 轮', { n: b.round });
  if (b.locked) return {
    ...prep, title: t('整军备战 · {round}', { round }), subtitle: size, headerBadges: badges,
    widgets: [...banner, {
      kind: 'progress', label: '已锁定阵容，等候对手', value: b.submittedCount, max: b.requiredCount, hint: waiting,
    }, formation],
    footerHint: warning || t('逾时自动出战 · 连续 {n} 轮缺席将离席', { n: b.missedLimit }),
    footerActions: [exit, back()],
  };

  // Choosing a recipient is local. Only the final button sends a paid order.
  const selected = b.offers.find(o => o.id === targetOffer && !b.bought.includes(o.id));
  if (selected) {
    const { kind, id, price } = selected;
    const name = t(kind === 'hero' ? characters[id]!.name : items[id]!.name);
    const hint = kind === 'hero' ? '新侠客从一星开始，继承该位置的神兵和秘籍。' :
      kind === 'weapon' ? '每人一件神兵，换下的神兵不再保留。' : '同本重读升一级，换书后从一级研习。';
    return {
      ...prep, title: t('分配「{name}」', { name }), subtitle: hint, headerBadges: badges,
      widgets: [...banner, {
        kind: 'cards', columns: b.team.length === 1 ? 1 : 2,
        items: b.team.map(m => {
          const sameBook = kind === 'manual' && id === m.manualId;
          const blocked = (kind === 'weapon' && id === m.weaponId) ||
            (sameBook && (m.manualLevel || 1) >= MAX_MANUAL_LEVEL);
          const label = kind === 'hero' ? '替换侠客' : kind === 'weapon' ? (m.weaponId ? '更换神兵' : '装备神兵') :
            sameBook ? '研习升级' : m.manualId ? '更换秘籍' : '研习秘籍';
          return {
            ...memberCard(m),
            action: action(blocked ? '已装备或满级' : t('{action} · {n} 两', { action: t(label), n: price }),
              'Buy', 'primary', [b.round, id, m.characterId], lock || blocked || gold < price),
          };
        }),
      }],
      footerHint: gold < price ? t('还差 {n} 两', { n: price - gold }) :
        t('购买后余 {gold} 两，本轮利息 +{n}', { gold: gold - price, n: interestOn(gold - price) }),
      footerActions: [action('返回商店', 'BackToShop')],
    };
  }

  function offerCard({ id, kind, price }: Offer): CustomPanelCardItem {
    const owned = b.team.find(m => m.characterId === id);
    const bought = b.bought.includes(id);
    const full = !owned && b.team.length >= b.capacity;
    const gain = owned && STAR_GAINS[owned.stars - 1];
    const maxed = !!owned && !gain;
    const needsTarget = kind !== 'hero' || full;
    const label = owned ? t('升至 {n} 星', { n: owned.stars + 1 }) :
      kind !== 'hero' ? t('选人') : t(full ? '换将' : '招募');
    const cta = bought ? '本轮已购' : maxed ? '已满星' : t('{action} · {n} 两', { action: label, n: price });
    const buy = action(cta, needsTarget ? 'Target' : 'Buy', owned ? 'gold' : 'primary', [b.round, id],
      lock || bought || !!maxed || gold < price);
    const meta = bought || maxed ? undefined : gold < price ? t('还差 {n} 两', { n: price - gold }) :
      t('余 {gold} 两 · 息 +{n}', { gold: gold - price, n: interestOn(gold - price) });
    if (kind === 'hero') {
      const c = characters[id]!, art = skill(id);
      return {
        id, title: c.name, portraitId: c.portraitId,
        badge: owned ? stars(owned.stars) : c.title, active: !!owned && !bought && !maxed,
        subtitle: move(art.name, owned?.stars || 1) + '　·　' + t(art.description),
        description: gain && !bought ?
          t('血 +{hp}　攻 +{attack}　防 +{defence}　轻 +{qinggong}　绝技 +1 级', gain) : stats(owned || c),
        meta, action: buy, locked: bought || maxed,
      };
    }
    const item = items[id]!;
    const art = item.teachesSkillId ? skills[item.teachesSkillId] : undefined;
    const modifiers = (['attack', 'defence', 'qinggong'] as const).map((key, i) => {
      const n = item[key];
      return n ? t(['攻击', '防御', '轻功'][i]) + ' ' + (n > 0 ? '+' : '') + n : '';
    }).filter(Boolean).join('　');
    return {
      id, title: item.name, itemIconId: item.iconId, badge: art ? '秘籍' : '神兵',
      subtitle: art ? move(art.name, 1) + '　·　' + t(art.description) : '装备后生效',
      description: modifiers, meta, action: buy, locked: bought,
    };
  }
  const tab = (kind: Offer['kind'], title: string, hint: string) => {
    const goods = pool(kind);
    const widgets: Widgets = [
      ...banner, { kind: 'cards', columns: kind === 'hero' ? 2 : 3, items: goods.map(offerCard) },
      { kind: 'text', lines: [hint] },
    ];
    return { id: kind + b.round, title, badge: String(goods.filter(o => !b.bought.includes(o.id)).length), widgets };
  };
  const up = b.upgradeCost;
  return {
    ...prep, title: t('江湖商店 · {round}', { round }), seal: '集市',
    subtitle: t('商店 {n} 级', { n: b.shopLevel }) + '　·　' + size + '　·　' + squad,
    headerBadges: badges,
    tabs: [
      tab('hero', '侠客', '全场同货，各自购买。再招同名侠客升一星，最高三星。'),
      tab('weapon', '神兵', '每人一件神兵，换下的神兵不再保留。'),
      tab('manual', '秘籍', '同本重读升一级，换书后从一级研习。'),
      { id: 'team' + b.round, title: '我的阵容', widgets: [...banner, formation] },
      { id: 'ranks' + b.round, title: '排名', widgets: [...banner, ranks] },
    ],
    footerHint: warning || t('每存 10 两得 1 两利息，最多 5 两。'),
    footerActions: [exit, back(),
      ...(up ? [action(t('升店上阵 +1 · {n} 两', { n: up }), 'Upgrade', 'gold',
        [b.round, b.shopLevel + 1], lock || gold < up)] : []), finish],
  };
}
