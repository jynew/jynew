import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  BookOpen,
  Shield,
  Sword,
  Plus,
  Minus,
  HeartPulse,
  Leaf,
  UserMinus,
} from 'lucide-react';
import { useCommands } from './controls/navigation';
import { KeyHint } from './controls/Controls';
import {
  Confirm,
  ItemArt,
  Meter,
  Portrait,
  Purse,
  Sheet,
  SkillArt,
  Vitals,
  renderRichWuxiaText,
} from './Ink';
import { useGameStore } from '../../store/gameStore';
import { canUseItem } from '../../core/rpg/roleLogic';
import type { ModPackage } from '../../core/schema/modSchema';
import './inventory.css';
import {
  toLuaArray,
  type RolePanelExtraAction,
  type RolePanelExtraData,
  type RolePanelExtraTab,
  type ShopConfigExtension,
} from '../../core/extensions/coreHookTypes';
import { buildItemMap, expNeededForLevel, getEffectiveStats } from '../../core/rpg/roleLogic';

type Item = ModPackage['items'][number];
export const SelectRolePickerModal: React.FC<{
  title: string;
  item?: Item;
  isDefaultSelect?: boolean;
  onConfirm: (roleIndex: number) => void;
  onCancel: () => void;
}> = ({ title, item, isDefaultSelect = true, onConfirm, onCancel }) => {
  const { runtime, activeMod, modExtensionRuntime } = useGameStore();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(() =>
    isDefaultSelect && (runtime?.party.length ?? 0) > 0 ? 0 : null
  );

  if (!runtime) return null;
  const itemsById = buildItemMap(activeMod);
  return (
    <div className="ink-shade" data-game-scope="picker" data-layer="78">
      <section className="ink-dialog ink-paper select-role">
        <h2>{title}</h2>
        <div className="picker-grid ink-scroll" data-scroll="">
          {runtime.party.map((member, i) => {
            const eff = getEffectiveStats(member, itemsById, modExtensionRuntime);
            const status =
              item &&
              ['weapon', 'armor', 'manual'].includes(item.type) &&
              !modExtensionRuntime?.hasHook('rpg.canUseItem')
                ? canUseItem(member, item)
                : null;
            const equipped =
              item && [member.weaponId, member.armorId, member.xiulianItemId].includes(item.id);
            return (
              <button
                key={member.characterId}
                aria-pressed={selectedIdx === i}
                data-default={i === 0 || undefined}
                onFocus={() => {
                  if (document.documentElement.dataset.nav === 'keys') setSelectedIdx(i);
                }}
                onClick={(e) => {
                  if (e.detail === 0 && selectedIdx === i) onConfirm(i);
                  else setSelectedIdx(i);
                }}
              >
                <Portrait id={member.portraitId} name={member.name} />
                <div>
                  <b>
                    {member.name}　<small>{member.level} 级</small>
                  </b>
                  <Vitals role={{ ...member, maxHp: eff.maxHp, maxMp: eff.maxMp }} />
                  {(member.hurt > 0 || member.poison > 0) && (
                    <small>
                      内伤 {member.hurt}　中毒 {member.poison}
                    </small>
                  )}
                  {status && (
                    <p>
                      {equipped
                        ? '已持有 · 可卸下'
                        : status.ok
                          ? status.needsCastration
                            ? '需自宫'
                            : '条件满足'
                          : status.reason || '条件不足'}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        <footer className="ink-actions">
          <button className="ink-btn" data-command="back" onClick={onCancel}>
            取消
          </button>
          <button
            data-command="start"
            disabled={selectedIdx === null}
            className="ink-primary"
            onClick={() => selectedIdx !== null && onConfirm(selectedIdx)}
          >
            确认
            <KeyHint keyName="Enter" action="accept" />
          </button>
        </footer>
      </section>
    </div>
  );
};

export const TeamModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    runtime,
    activeMod,
    modExtensionRuntime,
    pushToast,
    healPartyMemberOutOfBattle,
    depoisonPartyMemberOutOfBattle,
    leavePartyMember,
    invokeCustomLuaApi,
  } = useGameStore();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [activeExtraTabId, setActiveExtraTabId] = useState<string | null>(null);
  const [rolePickerMode, setRolePickerMode] = useState<'none' | 'heal' | 'depoison'>('none');
  const [equipPickKind, setEquipPickKind] = useState<'weapon' | 'armor' | 'manual' | null>(null);
  const [confirmLeaveIdx, setConfirmLeaveIdx] = useState<number | null>(null);

  const partyLen = runtime?.party.length ?? 0;

  const select = (i: number) => {
    setSelectedIdx(i);
    setActiveExtraTabId(null);
  };
  useCommands('team', (cmd) => {
    if (!partyLen || (cmd !== 'next' && cmd !== 'prev')) return false;
    const index = (selectedIdx + partyLen + (cmd === 'next' ? 1 : -1)) % partyLen;
    select(index);
    document.querySelector<HTMLElement>('[data-member="' + index + '"]')?.focus();
    return true;
  });
  if (!runtime) return null;

  const role = runtime.party[selectedIdx] ?? runtime.party[0];
  if (!role) return null;
  const itemsById = buildItemMap(activeMod);
  const eff = getEffectiveStats(role, itemsById, modExtensionRuntime);
  const rolePanelExtra: RolePanelExtraData | null = modExtensionRuntime?.hasHook('ui.getRolePanelExtra')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getRolePanelExtra',
        { role, runtime },
        () => null
      ) as RolePanelExtraData | null)
    : null;
  const extraLines = rolePanelExtra?.extraLines ? toLuaArray<string>(rolePanelExtra.extraLines) : [];
  const extraTabs = rolePanelExtra?.tabs ? toLuaArray<RolePanelExtraTab>(rolePanelExtra.tabs) : [];
  const extraActions = rolePanelExtra?.actions
    ? toLuaArray<RolePanelExtraAction>(rolePanelExtra.actions)
    : [];
  const activeExtraTab = activeExtraTabId
    ? (extraTabs.find((t) => t.id === activeExtraTabId) ?? null)
    : null;
  const weapon = role.weaponId ? itemsById.get(role.weaponId) : undefined;
  const armor = role.armorId ? itemsById.get(role.armorId) : undefined;
  const manual = role.xiulianItemId ? itemsById.get(role.xiulianItemId) : undefined;
  const canHeal = role.heal >= 20 && role.tili >= 50;
  const canDepoison = role.dePoison >= 20 && role.tili >= 10;

  const required = expNeededForLevel(role.level, role, modExtensionRuntime);
  const attrs = [
    ['攻击', eff.attack],
    ['防御', eff.defence],
    ['轻功', eff.qinggong],
    ['资质', role.iq],
    ['拳掌', role.quanzhang],
    ['御剑', role.yujian],
    ['耍刀', role.shuadao],
    ['特殊', role.qimen],
    ['暗器', role.anqi],
    ['医疗', role.heal],
    ['用毒', role.usePoison],
    ['解毒', role.dePoison],
    ['抗毒', role.antiPoison],
    ['中毒', role.poison],
    ['品德', role.pinde],
    ['声望', role.shengwang],
    ['武学', role.wuxuechangshi],
    ['互搏', role.zuoyouhubo ? '是' : '否'],
  ];
  return (
    <Sheet
      id="team"
      title="侠客"
      className="ink-team"
      onBack={onClose}
      keys="c"
      tools={<Purse amount={runtime.silver} />}
    >
      <div className="team-layout">
        <div className="team-members">
          <h3>
            同行 {partyLen} 人{' '}
            <span>
              <KeyHint keyName="Q" action="prev" /> <KeyHint keyName="E" action="next" />
            </span>
          </h3>
          <div className="team-list ink-scroll" data-scroll="">
            {runtime.party.map((member, i) => {
              const max = getEffectiveStats(member, itemsById, modExtensionRuntime);
              return (
                <button
                  data-member={i}
                  data-default={i === selectedIdx || undefined}
                  key={member.characterId}
                  aria-pressed={i === selectedIdx}
                  onClick={() => select(i)}
                  onFocus={() => {
                    if (document.documentElement.dataset.nav === 'keys' && i !== selectedIdx) select(i);
                  }}
                >
                  <Portrait id={member.portraitId} name={member.name} />
                  <div>
                    <div className="ink-row">
                      <b>{member.name}</b>
                      <small>{member.level} 级</small>
                    </div>
                    <div className="team-bars">
                      <Meter value={member.hp} total={max.maxHp} />
                      <Meter kind="mp" value={member.mp} total={max.maxMp} />
                      <Meter kind="tl" value={member.tili} total={100} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        <div className="team-gear">
          <div className="team-face" key={role.characterId}>
            <Portrait large id={role.portraitId} name={role.name} />
            <div className="ink-sign">
              <span className="ink-seal">{selectedIdx === 0 ? '主角' : '同伴'}</span>
              {role.name}
            </div>
          </div>
          <div className="team-slots ink-scroll">
            {(
              [
                ['weapon', Sword, '武器', weapon],
                ['armor', Shield, '防具', armor],
                ['manual', BookOpen, '修炼', manual],
              ] as const
            ).map(([kind, Icon, label, item]) => (
              <button key={kind} aria-label={'选择' + label} onClick={() => setEquipPickKind(kind)}>
                <Icon size={20} />
                <span>{label}</span>
                <strong>
                  {item?.name || '未选择'}
                  {kind === 'manual' && manual && (
                    <small>
                      {' '}
                      {role.expForItem}/{manual.expNeeded}
                    </small>
                  )}
                </strong>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </div>
        <div className="team-data">
          <div className="ink-scroll" data-scroll="detail" key={role.characterId}>
            <div className="ink-row">
              <h3>
                {role.name} · {role.level} 级
              </h3>
              <span className="team-mp">
                {role.mpType === 'yin' ? '阴性' : role.mpType === 'yang' ? '阳性' : '调和'}内力
              </span>
            </div>
            <div className="team-exp">
              经验
              <Meter kind="exp" value={role.exp} total={required} />
              {role.exp} / {required}
            </div>
            <Vitals role={{ ...role, maxHp: eff.maxHp, maxMp: eff.maxMp }} />
            {role.hurt > 0 && <p className="ink-warning">内伤 {role.hurt}</p>}
            <h3>人物属性</h3>
            <div className="team-attrs">
              {attrs.map(([key, value]) => (
                <div key={key}>
                  {key} <b>{value}</b>
                </div>
              ))}
            </div>
            {extraLines.map((line, i) => (
              <p key={i}>{renderRichWuxiaText(String(line))}</p>
            ))}
            <div className="ink-tabs">
              <button aria-pressed={!activeExtraTab} onClick={() => setActiveExtraTabId(null)}>
                已习武功 {role.skills.length}
                {rolePanelExtra?.maxSkillCount ? '/' + rolePanelExtra.maxSkillCount : ''}
              </button>
              {extraTabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveExtraTabId(t.id)}
                  aria-pressed={activeExtraTab?.id === t.id}
                >
                  {t.title}
                </button>
              ))}
            </div>
            {activeExtraTab ? (
              toLuaArray<string>(activeExtraTab.lines).map((ln, i) => (
                <p key={i}>{renderRichWuxiaText(String(ln))}</p>
              ))
            ) : (
              <div className="learned-arts">
                {role.skills.map((sk) => {
                  const def = activeMod.skills.find((s) => s.id === sk.skillId);
                  if (!def) return null;
                  return (
                    <div key={sk.skillId}>
                      <SkillArt name={def.name} category={def.category} />
                      <span>
                        {def.name}
                        <small>{rolePanelExtra?.skillNotes?.[sk.skillId]}</small>
                      </span>
                      <small>{sk.level} 级</small>
                    </div>
                  );
                })}
              </div>
            )}
            {extraActions.map((act) => (
              <button
                className="ink-btn"
                key={act.id}
                disabled={act.disabled}
                onClick={() => void invokeCustomLuaApi(act.actionApi, [role.characterId])}
              >
                {act.label}
              </button>
            ))}
          </div>
          <footer className="ink-actions">
            <button
              className="ink-danger"
              onClick={() => {
                if (selectedIdx === 0 || role.characterId === activeMod.protagonistId)
                  pushToast('主角不能离开队伍', 'warn');
                else setConfirmLeaveIdx(selectedIdx);
              }}
            >
              <UserMinus size={16} />
              离队
            </button>
            <button
              className="ink-btn"
              disabled={!canHeal}
              title="医疗至少 20，体力至少 50"
              onClick={() => setRolePickerMode('heal')}
            >
              <HeartPulse size={16} />
              医疗
            </button>
            <button
              className="ink-btn"
              disabled={!canDepoison}
              title="解毒至少 20，体力至少 10"
              onClick={() => setRolePickerMode('depoison')}
            >
              <Leaf size={16} />
              解毒
            </button>
          </footer>
        </div>
      </div>

      {rolePickerMode !== 'none' && (
        <SelectRolePickerModal
          title={rolePickerMode === 'heal' ? '选择需要医疗的人' : '选择需要解毒的人'}
          isDefaultSelect={false}
          onConfirm={(targetIdx) => {
            if (rolePickerMode === 'heal') {
              healPartyMemberOutOfBattle(selectedIdx, targetIdx);
            } else {
              depoisonPartyMemberOutOfBattle(selectedIdx, targetIdx);
            }
            setRolePickerMode('none');
          }}
          onCancel={() => setRolePickerMode('none')}
        />
      )}

      {equipPickKind && (
        <BagModal
          onClose={() => setEquipPickKind(null)}
          equipSelect={{
            kind: equipPickKind,
            roleIndex: selectedIdx,
            currentItemId:
              equipPickKind === 'weapon'
                ? role.weaponId
                : equipPickKind === 'armor'
                  ? role.armorId
                  : role.xiulianItemId,
          }}
        />
      )}

      {confirmLeaveIdx !== null && (
        <Confirm
          title="离开队伍？"
          risk
          yes="确认离队"
          cancel={() => setConfirmLeaveIdx(null)}
          confirm={() => {
            setConfirmLeaveIdx(null);
            setSelectedIdx(0);
            onClose();
            void leavePartyMember(confirmLeaveIdx);
          }}
        >
          确定让{runtime.party[confirmLeaveIdx]?.name}离开队伍？
        </Confirm>
      )}
    </Sheet>
  );
};

type BagTab = 'all' | 'quest' | 'consumable' | 'equip' | 'manual' | 'hidden';
const COND_STAT_LABELS: Record<string, string> = {
  attack: '攻击',
  defence: '防御',
  qinggong: '轻功',
  maxHp: '生命',
  maxMp: '内力',
  usePoison: '用毒',
  heal: '医疗',
  dePoison: '解毒',
  quanzhang: '拳掌',
  yujian: '御剑',
  shuadao: '耍刀',
  qimen: '特殊兵器',
  anqi: '暗器',
  iq: '资质',
};

export interface BagEquipSelectProps {
  kind: 'weapon' | 'armor' | 'manual';
  roleIndex: number;
  currentItemId?: string;
}

export interface BagBattleItemSelectProps {
  onUseConsumable: (itemId: string) => void;
  onSelectAnqi: (itemId: string) => void;
}

export const BagModal: React.FC<{
  onClose: () => void;
  onSelectForEvent?: (itemId: string) => void;
  equipSelect?: BagEquipSelectProps;
  battleItemSelect?: BagBattleItemSelectProps;
}> = ({ onClose, onSelectForEvent, equipSelect, battleItemSelect }) => {
  const { runtime, activeMod, modExtensionRuntime, pushToast, useOrEquipInventoryItem } = useGameStore();
  const [tab, setTab] = useState<BagTab>('all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    equipSelect?.currentItemId ?? null
  );
  const [pickingItemForRole, setPickingItemForRole] = useState<string | null>(null);

  const visibleTabs: Array<readonly [BagTab, string]> = battleItemSelect
    ? [
        ['all', '全部'],
        ['consumable', '消耗品'],
        ['hidden', '暗器'],
      ]
    : equipSelect
      ? []
      : [
          ['all', '全部'],
          ['quest', '道具'],
          ['consumable', '消耗品'],
          ['equip', '装备'],
          ['manual', '经书'],
          ['hidden', '暗器'],
        ];

  useEffect(() => {
    setSelectedItemId(equipSelect?.currentItemId ?? null);
  }, [equipSelect?.kind, equipSelect?.roleIndex, equipSelect?.currentItemId]);

  const switchTab = (next: BagTab) => {
    setTab(next);
    setSelectedItemId(null);
  };
  useCommands('bag', (command) => {
    if (visibleTabs.length < 2 || (command !== 'prev' && command !== 'next')) return false;
    const at = visibleTabs.findIndex(([id]) => id === tab);
    const [to] =
      visibleTabs[(at + visibleTabs.length + (command === 'next' ? 1 : -1)) % visibleTabs.length];
    switchTab(to);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('[data-game-scope="bag"] [data-default]')?.focus()
    );
    return true;
  });
  if (!runtime) return null;
  const itemsById = buildItemMap(activeMod);
  const equipRole = equipSelect ? runtime.party[equipSelect.roleIndex] : undefined;

  const filtered = runtime.inventory.filter((entry) => {
    const it = itemsById.get(entry.itemId);
    if (!it) return false;
    if (equipSelect) {
      if (it.type !== equipSelect.kind) return false;
      const ownerId = runtime.itemOwners[it.id];
      return !ownerId || ownerId === equipRole?.characterId;
    }
    if (battleItemSelect) {
      if (it.type !== 'consumable' && it.type !== 'hidden_weapon') return false;
    }
    if (tab === 'all') return true;
    if (tab === 'quest') return it.type === 'quest';
    if (tab === 'consumable') return it.type === 'consumable';
    if (tab === 'equip') return it.type === 'weapon' || it.type === 'armor';
    if (tab === 'manual') return it.type === 'manual';
    if (tab === 'hidden') return it.type === 'hidden_weapon';
    return true;
  });

  const activeEntry = filtered.find((e) => e.itemId === selectedItemId) ?? filtered[0] ?? null;
  const activeItem = activeEntry ? itemsById.get(activeEntry.itemId) : undefined;
  const activeItemDesc = activeItem
    ? modExtensionRuntime?.hasHook('ui.getItemDescription')
      ? String(
          modExtensionRuntime.invokeHookSync(
            'ui.getItemDescription',
            { item: activeItem, defaultText: activeItem.description || '江湖器物' },
            () => activeItem.description || '江湖器物'
          ) ||
            activeItem.description ||
            '江湖器物'
        )
      : activeItem.description || '江湖器物'
    : '';
  const getItemColor = (item: (typeof activeMod.items)[number]): string | undefined => {
    if (!modExtensionRuntime?.hasHook('ui.getItemNameColor')) return undefined;
    const c = modExtensionRuntime.invokeHookSync('ui.getItemNameColor', { item }, () => null);
    return typeof c === 'string' && c ? `color-mix(in srgb, ${c} 41%, currentColor)` : undefined;
  };
  const isUnequipSelected = Boolean(
    equipSelect && activeItem && equipSelect.currentItemId === activeItem.id
  );
  const activeOwnerId = activeItem ? runtime.itemOwners[activeItem.id] : undefined;
  const activeOwnerName = activeOwnerId
    ? (runtime.party.find((p) => p.characterId === activeOwnerId)?.name ??
      activeMod.characters.find((c) => c.id === activeOwnerId)?.name ??
      `角色${activeOwnerId}`)
    : null;

  const handleUseSelected = () => {
    if (!activeItem) return;
    if (onSelectForEvent) {
      onSelectForEvent(activeItem.id);
      return;
    }
    if (equipSelect) {
      useOrEquipInventoryItem(activeItem.id, equipSelect.roleIndex);
      onClose();
      return;
    }
    if (battleItemSelect) {
      if (activeItem.type === 'consumable') {
        battleItemSelect.onUseConsumable(activeItem.id);
      } else if (activeItem.type === 'hidden_weapon') {
        battleItemSelect.onSelectAnqi(activeItem.id);
      }
      return;
    }
    // 1:1 MainUIPanel.OnUseItem: quest & anqi cannot be used directly in bag
    if (activeItem.type === 'quest' || activeItem.type === 'hidden_weapon') {
      pushToast('此道具不能在此使用', 'warn');
      return;
    }
    setPickingItemForRole(activeItem.id);
  };

  const pickingItemDef = pickingItemForRole ? itemsById.get(pickingItemForRole) : undefined;

  const heading = equipSelect
    ? '选择' + { manual: '修炼', weapon: '武器', armor: '防具' }[equipSelect.kind]
    : battleItemSelect
      ? '战斗物品'
      : onSelectForEvent
        ? '选择剧情物品'
        : '背包';
  const label = isUnequipSelected
    ? '卸下'
    : onSelectForEvent
      ? '交付'
      : battleItemSelect && activeItem?.type === 'hidden_weapon'
        ? '选择目标'
        : equipSelect?.kind === 'manual'
          ? '修炼'
          : equipSelect
            ? '装备'
            : '使用';
  return (
    <Sheet
      id="bag"
      title={heading}
      onBack={onClose}
      seal="行囊"
      className="ink-bag"
      keys="b"
      layer={45}
      tools={<Purse amount={runtime.silver} />}
    >
      <div className="inventory-layout">
        <div className="item-collection">
          {!!visibleTabs.length && (
            <div className="ink-tabs">
              <KeyHint keyName="Q" action="prev" />
              {visibleTabs.map(([id, name]) => (
                <button
                  key={id}
                  aria-pressed={tab === id}
                  data-default={(!activeItem && id === tab) || undefined}
                  onClick={() => switchTab(id)}
                >
                  {name}
                </button>
              ))}
              <KeyHint keyName="E" action="next" />
            </div>
          )}
          {equipRole && (
            <div className="ink-row">
              <h3>{equipRole.name}</h3>
              <span>选择已装备的物品可卸下</span>
            </div>
          )}
          <div className="item-grid ink-scroll" key={tab} data-scroll="">
            {!filtered.length && <p>此处空空</p>}
            {filtered.map((entry) => {
              const item = itemsById.get(entry.itemId)!;
              const selected = activeItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  aria-pressed={selected}
                  data-default={selected || undefined}
                  onFocus={() => {
                    if (document.documentElement.dataset.nav === 'keys') setSelectedItemId(item.id);
                  }}
                  onClick={(e) => {
                    if (e.detail === 0 && selected) handleUseSelected();
                    else setSelectedItemId(item.id);
                  }}
                >
                  {runtime.itemOwners[item.id] && <span className="ink-seal">持有</span>}
                  <small>×{entry.count}</small>
                  <ItemArt item={item} />
                  <span style={{ color: getItemColor(item) }}>{item.name}</span>
                </button>
              );
            })}
          </div>
        </div>
        {activeItem && (
          <aside className="item-detail">
            <div className="ink-scroll" data-scroll="detail" key={activeItem.id}>
              <div className="item-hero">
                <ItemArt item={activeItem} />
              </div>
              <h3 style={{ color: getItemColor(activeItem) }}>
                {activeItem.name} <small>×{activeEntry?.count}</small>
              </h3>
              {activeOwnerName && <p className="ink-warning">持有人　{activeOwnerName}</p>}
              <p>{renderRichWuxiaText(activeItemDesc)}</p>
              <ItemEffects item={activeItem} />
            </div>
            <button className="ink-primary" data-command="start" onClick={handleUseSelected}>
              {label}
              <KeyHint keyName="Enter" action="accept" />
            </button>
          </aside>
        )}
      </div>
      {pickingItemForRole && (
        <SelectRolePickerModal
          title={`选择使用【${pickingItemDef?.name ?? '物品'}】的角色`}
          item={pickingItemDef}
          isDefaultSelect
          onConfirm={(pickedIdx) => {
            const idToUse = pickingItemForRole;
            setPickingItemForRole(null);
            useOrEquipInventoryItem(idToUse, pickedIdx);
          }}
          onCancel={() => setPickingItemForRole(null)}
        />
      )}
    </Sheet>
  );
};

function ItemEffects({ item }: { item: Item }) {
  const mod = useGameStore((s) => s.activeMod);
  const stats = [
    ['生命', item.hpRestore],
    ['内力', item.mpRestore],
    ['体力', item.tiliRestore],
    ['内伤', -item.hurtRestore],
    ['中毒', -item.poisonRestore],
    ['生命上限', item.maxHp],
    ['内力上限', item.maxMp],
    ['攻击', item.attack],
    ['防御', item.defence],
    ['轻功', item.qinggong],
    ['攻击带毒', item.poisonAttack],
    ['医疗', item.healGain],
    ['用毒', item.usePoisonGain],
    ['解毒', item.dePoisonGain],
    ['抗毒', item.antiPoisonGain],
    ['拳掌', item.quanzhangGain],
    ['御剑', item.yujianGain],
    ['耍刀', item.shuadaoGain],
    ['特殊', item.qimenGain],
    ['暗器', item.anqiGain],
    ['武学', item.wuxueGain],
    ['品德', item.pindeGain],
  ] as const;
  return (
    <div className="item-effects">
      {stats
        .filter(([, amount]) => amount)
        .map(([label, n]) => (
          <span key={label}>
            {label}{' '}
            <b>
              {(n ?? 0) > 0 ? '+' : ''}
              {n}
            </b>
          </span>
        ))}
      {item.teachesSkillId && (
        <span>习得 {mod.skills.find((s) => s.id === item.teachesSkillId)?.name}</span>
      )}
      {item.type === 'manual' && item.needMpType !== 'harmony' && (
        <span>需{item.needMpType === 'yin' ? '阴' : '阳'}性内力</span>
      )}
      {item.needCastration && <span className="ink-warning">需自宫方可习练</span>}
      {Object.entries(item.conditions ?? {}).map(([key, n]) => (
        <span key={key}>
          需 {COND_STAT_LABELS[key] ?? key} {n >= 0 ? '≥ ' + n : '≤ ' + -n}
        </span>
      ))}
      {!!item.makeItems?.length && (
        <span>
          可炼制{' '}
          {item.makeItems
            .map(
              (mk) => (mod.items.find((it) => it.id === mk.itemId)?.name ?? mk.itemId) + '×' + mk.count
            )
            .join('、')}
          {item.expForMakeItem ? '（需经验 ' + item.expForMakeItem + '）' : ''}
        </span>
      )}
    </div>
  );
}

export const ShopModal: React.FC = () => {
  const {
    activeShopId,
    activeMod,
    runtime,
    modExtensionRuntime,
    buyShopItem,
    closeShop,
    invokeCustomLuaApi,
  } = useGameStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});

  useEffect(() => {
    setSelectedId(null);
    setQtyMap({});
  }, [activeShopId]);
  if (!activeShopId || !runtime) return null;
  const shop = activeMod.shops.find((s) => s.id === activeShopId);
  if (!shop) return null;
  const itemsById = buildItemMap(activeMod);

  const shopExt: ShopConfigExtension | null = modExtensionRuntime?.hasHook('ui.getShopConfig')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getShopConfig',
        { shopId: shop.id, shop, runtime },
        () => null
      ) as ShopConfigExtension | null)
    : null;
  const effectiveShopItems =
    shopExt?.items &&
    toLuaArray<{ itemId: string; price: number; stock: number }>(shopExt.items).length > 0
      ? toLuaArray<{ itemId: string; price: number; stock: number }>(shopExt.items).map((e) => ({
          itemId: String(e.itemId),
          price: Math.max(0, Number(e.price) || 0),
          stock: typeof e.stock === 'number' ? e.stock : -1,
        }))
      : shop.items;
  const currencyLabel = shopExt?.currencyLabel || '银两';
  const currencyAmount =
    typeof shopExt?.currencyAmount === 'number' ? shopExt.currencyAmount : runtime.silver;
  const shopTitle = shopExt?.title || shop.name;

  const selectedEntry = effectiveShopItems.find((i) => i.itemId === selectedId) ?? effectiveShopItems[0];
  const selectedItem = selectedEntry ? itemsById.get(selectedEntry.itemId) : undefined;
  const getRemainingStock = (entry: (typeof effectiveShopItems)[number]) => {
    if (entry.stock < 0) return Infinity;
    const bought = runtime.shopBoughtCounts[`${shop.id}:${entry.itemId}`] ?? 0;
    return Math.max(0, entry.stock - bought);
  };
  const selectedRemaining = selectedEntry ? getRemainingStock(selectedEntry) : 0;
  const rawQty = selectedEntry ? (qtyMap[selectedEntry.itemId] ?? 1) : 1;
  const qty = Number.isFinite(selectedRemaining)
    ? Math.max(1, Math.min(rawQty, Math.max(1, selectedRemaining)))
    : rawQty;
  const totalCost = selectedEntry ? selectedEntry.price * qty : 0;
  const canAfford = Boolean(selectedEntry && selectedRemaining > 0 && currencyAmount >= totalCost);

  const handleBuySelected = () => {
    if (!selectedEntry || !canAfford) return;
    if (shopExt?.customBuyApi) {
      void invokeCustomLuaApi(shopExt.customBuyApi, [shop.id, selectedEntry.itemId, qty, totalCost]);
      return;
    }
    buyShopItem(shop.id, selectedEntry.itemId, qty);
  };

  const max = Number.isFinite(selectedRemaining) ? Math.max(1, selectedRemaining) : 99;
  const adjust = (delta: number) => {
    if (!selectedEntry || selectedRemaining <= 0) return;
    setQtyMap((m) => ({ ...m, [selectedEntry.itemId]: Math.min(max, Math.max(1, qty + delta)) }));
  };
  return (
    <Sheet
      id="shop"
      title={shopTitle}
      onBack={closeShop}
      className="ink-shop"
      layer={48}
      seal="市集"
      tools={<Purse amount={currencyAmount} label={currencyLabel} />}
    >
      <div className="inventory-layout">
        <section className="item-collection">
          <div className="shop-columns">
            <span>在售物品</span>
            <span>库存</span>
            <span>单价</span>
          </div>
          <div className="ink-scroll shop-list" data-scroll="">
            {effectiveShopItems.map((entry) => {
              const item = itemsById.get(entry.itemId);
              if (!item) return null;
              const remain = getRemainingStock(entry),
                selected = selectedEntry?.itemId === item.id;
              return (
                <button
                  key={item.id}
                  className="shop-columns"
                  aria-pressed={selected}
                  data-default={selected || undefined}
                  onFocus={() => {
                    if (document.documentElement.dataset.nav === 'keys') setSelectedId(item.id);
                  }}
                  onClick={(e) => {
                    if (e.detail === 0 && selected) handleBuySelected();
                    else setSelectedId(item.id);
                  }}
                >
                  <span>
                    <ItemArt item={item} />
                    {item.name}
                  </span>
                  <span>{Number.isFinite(remain) ? remain : '不限'}</span>
                  <span>{entry.price.toLocaleString()}</span>
                </button>
              );
            })}
            {!effectiveShopItems.length && <p>暂无货物</p>}
          </div>
        </section>
        {selectedItem && (
          <aside className="item-detail">
            <div className="ink-scroll" data-scroll="detail" key={selectedItem.id}>
              <div className="item-hero">
                <ItemArt item={selectedItem} />
              </div>
              <h3>{selectedItem.name}</h3>
              <p>{renderRichWuxiaText(selectedItem.description || '')}</p>
              <ItemEffects item={selectedItem} />
            </div>
            <div className="shop-total">
              <div className="ink-row">
                <span>数量</span>
                <button
                  aria-label="减少数量"
                  disabled={qty <= 1 || selectedRemaining <= 0}
                  className="ink-btn"
                  data-command="prev left"
                  onClick={() => adjust(-1)}
                >
                  <Minus size={16} />
                </button>
                <b>{qty}</b>
                <button
                  aria-label="增加数量"
                  disabled={qty >= max || selectedRemaining <= 0}
                  className="ink-btn"
                  data-command="next right"
                  onClick={() => adjust(1)}
                >
                  <Plus size={16} />
                </button>
              </div>
              <div className="ink-row">
                <span>合计</span>
                <Purse amount={totalCost} label={currencyLabel} />
              </div>
            </div>
            <button
              className="ink-primary"
              onClick={handleBuySelected}
              disabled={!canAfford}
              data-command="start"
            >
              {selectedRemaining <= 0 ? '售罄' : canAfford ? '购买' : currencyLabel + '不足'}
              <KeyHint keyName="Enter" action="accept" />
            </button>
          </aside>
        )}
      </div>
    </Sheet>
  );
};
