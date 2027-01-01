import React, { useEffect, useMemo, useState } from 'react';
import { pickActiveBagEntry } from './bagSelection';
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
  mpMeterKind,
  Portrait,
  Purse,
  Sheet,
  Vitals,
  renderRichWuxiaText,
} from './Ink';
import { useGameStore } from '../../store/gameStore';
import { canUseItem } from '../../core/rpg/roleLogic';
import { sexName } from '../../core/rpg/sex';
import type { ModPackage } from '../../core/schema/modSchema';
import './inventory.css';
import {
  toLuaArray,
  type RolePanelExtraAction,
  type RolePanelExtraTag,
  type RolePanelExtraData,
  type ShopConfigExtension,
} from '../../core/extensions/coreHookTypes';
import type { BagTabsExtension } from '../../sdk/hooks';
import {
  buildItemMap,
  evaluateOutOfBattleSupport,
  expNeededForLevel,
  getEffectiveStats,
  getManualMakeExpNeeded,
  getManualStepExpNeeded,
  getRoleMaxTili,
  isManualSkillMaxed,
} from '../../core/rpg/roleLogic';
import { getModRules } from '../../core/rules/modRules';
import type { RoleInstance } from '../../core/schema/saveSchema';
import { t as tr, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { RoleSheetPages, SheetAttrGrid, sheetAttrs } from './RoleSheet';

type Item = ModPackage['items'][number];
export const SelectRolePickerModal: React.FC<{
  title: string;
  item?: Item;
  isDefaultSelect?: boolean;
  supportMode?: { mode: 'heal' | 'depoison'; healer: RoleInstance };
  onConfirm: (roleIndex: number) => void;
  onCancel: () => void;
}> = ({ title, item, isDefaultSelect = true, supportMode, onConfirm, onCancel }) => {
  useLocale();
  const { runtime, activeMod, modExtensionRuntime } = useGameStore();
  const supportEvals = supportMode && runtime
    ? runtime.party.map((member) =>
        evaluateOutOfBattleSupport(supportMode.mode, supportMode.healer, member, activeMod, modExtensionRuntime, false, {
          isEstimate: true,
        })
      )
    : null;
  const bestSupportIdx = supportEvals
    ? supportEvals.reduce(
        (best, ev, idx) => (ev.usable && (best < 0 || ev.urgency > supportEvals[best].urgency) ? idx : best),
        -1
      )
    : -1;
  const [selectedIdx, setSelectedIdx] = useState<number | null>(() => {
    if (supportMode) return bestSupportIdx >= 0 ? bestSupportIdx : null;
    return isDefaultSelect && (runtime?.party.length ?? 0) > 0 ? 0 : null;
  });

  if (!runtime) return null;
  const itemsById = buildItemMap(activeMod);
  const noSupportTarget = supportMode && bestSupportIdx < 0;
  return (
    <div className="ink-shade" data-game-scope="picker" data-layer="78">
      <section className="ink-dialog ink-paper select-role">
        <h2>{tMod(title)}</h2>
        {noSupportTarget && (
          <p className="ink-empty">
            {supportMode.mode === 'heal' ? tr('当前无人需要医疗') : tr('当前无人可解毒')}
          </p>
        )}
        <div className="picker-grid ink-scroll" data-scroll="">
          {runtime.party.map((member, i) => {
            const eff = getEffectiveStats(member, itemsById, modExtensionRuntime);
            const supportEv = supportEvals?.[i];
            const supportDisabled = Boolean(supportEv && !supportEv.usable);
            const status =
              item &&
              ['weapon', 'armor', 'manual'].includes(item.type) &&
              !modExtensionRuntime?.hasHook('rpg.canUseItem')
                ? canUseItem(member, item, modExtensionRuntime, itemsById)
                : null;
            const equipped =
              item && [member.weaponId, member.armorId, member.xiulianItemId].includes(item.id);
            const isDefaultItem =
              selectedIdx !== null
                ? i === selectedIdx
                : supportMode
                  ? i === bestSupportIdx
                  : i === 0;
            return (
              <button
                key={member.characterId}
                disabled={supportDisabled}
                aria-pressed={selectedIdx === i}
                data-default={isDefaultItem || undefined}
                onFocus={() => {
                  if (!supportDisabled && document.documentElement.dataset.nav === 'keys') setSelectedIdx(i);
                }}
                onClick={(e) => {
                  if (supportDisabled) return;
                  if (e.detail === 0 && selectedIdx === i) onConfirm(i);
                  else setSelectedIdx(i);
                }}
              >
                <Portrait id={member.portraitId} name={tMod(member.name)} />
                <div>
                  <b>
                    {tMod(member.name)}　<small>{member.level} {tr('级')}</small>
                  </b>
                  <Vitals role={{ ...member, maxHp: eff.maxHp, maxMp: eff.maxMp }} />
                  {(member.hurt > 0 || member.poison > 0) && (
                    <small>
                      {tr('受伤')} {member.hurt}　{tr('中毒')} {member.poison}
                    </small>
                  )}
                  {supportDisabled && supportEv?.reason && <p>{supportEv.reason}</p>}
                  {status && (
                    <p>
                      {equipped
                        ? tr('已持有 · 可卸下')
                        : status.ok
                          ? status.needsCastration
                            ? tr('需自宫')
                            : tr('条件满足')
                          : tMod(status.reason) || tr('条件不足')}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        <footer className="ink-actions">
          <button className="ink-btn" data-command="back" onClick={onCancel}>
            {tr('取消')}
          </button>
          <button
            data-command="start"
            disabled={selectedIdx === null}
            className="ink-primary"
            onClick={() => selectedIdx !== null && onConfirm(selectedIdx)}
          >
            {tr('确认')}
            <KeyHint keyName="Enter" action="accept" />
          </button>
        </footer>
      </section>
    </div>
  );
};

export const TeamModal: React.FC<{ onClose: () => void; initialMemberId?: string }> = ({
  onClose,
  initialMemberId,
}) => {
  useLocale();
  const {
    runtime,
    activeMod,
    modExtensionRuntime,
    pushToast,
    healPartyMemberOutOfBattle,
    depoisonPartyMemberOutOfBattle,
    leavePartyMember,
    getLeavePartyGate,
    invokeCustomLuaApi,
  } = useGameStore();
  // Opened from a party portrait: show that member first.
  const [selectedIdx, setSelectedIdx] = useState(() =>
    Math.max(0, runtime?.party.findIndex((m) => m.characterId === initialMemberId) ?? 0)
  );
  const [rolePickerMode, setRolePickerMode] = useState<'none' | 'heal' | 'depoison'>('none');
  const [equipPickKind, setEquipPickKind] = useState<'weapon' | 'armor' | 'manual' | null>(null);
  const [confirmLeaveIdx, setConfirmLeaveIdx] = useState<number | null>(null);
  const [isLargeViewport, setIsLargeViewport] = useState(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return true;
    const root = document.getElementById('root');
    const w = root?.clientWidth || window.innerWidth;
    const h = root?.clientHeight || window.innerHeight;
    return w > 940 && h > 550;
  });

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const root = document.getElementById('root');
    const update = () => {
      const w = root?.clientWidth || window.innerWidth;
      const h = root?.clientHeight || window.innerHeight;
      setIsLargeViewport(w > 940 && h > 550);
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' && root ? new ResizeObserver(update) : null;
    if (ro && root) ro.observe(root);
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const partyLen = runtime?.party.length ?? 0;

  const select = (i: number) => {
    setSelectedIdx(i);
  };
  useCommands('team', (cmd) => {
    if (!partyLen || (cmd !== 'next' && cmd !== 'prev')) return false;
    const index = (selectedIdx + partyLen + (cmd === 'next' ? 1 : -1)) % partyLen;
    select(index);
    document.querySelector<HTMLElement>('[data-member="' + index + '"]')?.focus();
    return true;
  });
  const shownRole = runtime ? (runtime.party[selectedIdx] ?? runtime.party[0]) : undefined;
  // MOD sheet (`ui.getRolePanelExtra`), asked again only when the role or the save changes.
  const rolePanelExtra = useMemo<RolePanelExtraData | null>(
    () =>
      shownRole && modExtensionRuntime?.hasHook('ui.getRolePanelExtra')
        ? (modExtensionRuntime.invokeHookSync(
            'ui.getRolePanelExtra',
            { role: shownRole, runtime },
            () => null
          ) as RolePanelExtraData | null)
        : null,
    [shownRole, runtime, modExtensionRuntime]
  );
  if (!runtime) return null;

  const role = shownRole;
  if (!role) return null;
  const itemsById = buildItemMap(activeMod);
  const eff = getEffectiveStats(role, itemsById, modExtensionRuntime);
  const extraLines = rolePanelExtra?.extraLines ? toLuaArray<string>(rolePanelExtra.extraLines) : [];
  const extraActions = rolePanelExtra?.actions
    ? toLuaArray<RolePanelExtraAction>(rolePanelExtra.actions)
    : [];
  const extraTags = toLuaArray<RolePanelExtraTag>(rolePanelExtra?.tags).filter((tag) => tag && tag.label);
  const roleNameStyle = rolePanelExtra?.nameColor ? { color: rolePanelExtra.nameColor } : undefined;
  const roleTitle = rolePanelExtra?.title ? renderRichWuxiaText(tMod(String(rolePanelExtra.title))) : null;
  const modAttrs = sheetAttrs(rolePanelExtra);
  const weapon = role.weaponId ? itemsById.get(role.weaponId) : undefined;
  const armor = role.armorId ? itemsById.get(role.armorId) : undefined;
  const manual = role.xiulianItemId ? itemsById.get(role.xiulianItemId) : undefined;
  const canHeal = eff.heal >= 20 && role.tili >= 50;
  const leaveGate = getLeavePartyGate(runtime.party.indexOf(role));
  const canDepoison = eff.dePoison >= 20 && role.tili >= 10;

  const required = expNeededForLevel(role.level, role, modExtensionRuntime);
  const attrs: Array<[string, string | number, string?]> = [
    [tr('攻击'), eff.attack],
    [tr('防御'), eff.defence],
    [tr('轻功'), eff.qinggong],
    [tr('资质'), role.iq],
    [tr('拳掌'), eff.quanzhang],
    [tr('御剑'), eff.yujian],
    [tr('耍刀'), eff.shuadao],
    [tr('特殊'), eff.qimen],
    [tr('暗器'), eff.anqi],
    [tr('医疗'), eff.heal],
    [tr('用毒'), eff.usePoison],
    [tr('解毒'), eff.dePoison],
    [tr('抗毒'), eff.antiPoison],
    [tr('带毒'), eff.attackPoison, tr('攻击带毒')],
    [tr('品德'), eff.pinde],
    [tr('声望'), role.shengwang],
    [tr('武学'), eff.wuxuechangshi],
    [tr('性别'), sexName(role.sex)],
    [tr('互搏'), role.zuoyouhubo ? tr('是') : tr('否')],
  ];
  return (
    <Sheet
      id="team"
      title={tr('侠客')}
      className="ink-team"
      onBack={onClose}
      keys="c"
      tools={<Purse amount={runtime.silver} />}
    >
      <div className="team-layout">
        <div className="team-members">
          <h3>
            {tr('同行')} {partyLen} {tr('人')}{' '}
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
                  <Portrait id={member.portraitId} name={tMod(member.name)} />
                  <div>
                    <div className="ink-row">
                      <b>{tMod(member.name)}</b>
                      <small>{member.level} {tr('级')}</small>
                    </div>
                    <div className="team-bars">
                      <Meter value={member.hp} total={max.maxHp} />
                      <Meter kind={mpMeterKind(member.mpType)} value={member.mp} total={max.maxMp} />
                      <Meter kind="tl" value={member.tili} total={getRoleMaxTili(member, modExtensionRuntime)} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        <div className="team-gear">
          <div className="team-face" key={role.characterId}>
            <Portrait large id={role.portraitId} name={tMod(role.name)} />
            <div className="ink-sign">
              <span className="ink-seal">{selectedIdx === 0 ? tr('主角') : tr('同伴')}</span>
              <span style={roleNameStyle}>{tMod(role.name)}</span>
            </div>
          </div>
          <div className="team-slots ink-scroll">
            {(
              [
                ['weapon', Sword, tr('武器'), weapon],
                ['armor', Shield, tr('防具'), armor],
                ['manual', BookOpen, tr('修炼'), manual],
              ] as const
            ).map(([kind, Icon, label, item]) => {
              const slotStyle = rolePanelExtra?.equipSlotStyles?.[kind];
              return (
                <button
                  key={kind}
                  aria-label={tr('选择') + label}
                  title={slotStyle?.hint ? tMod(slotStyle.hint) : undefined}
                  onClick={() => setEquipPickKind(kind)}
                >
                  <Icon size={20} />
                  <span style={slotStyle?.labelColor ? { color: slotStyle.labelColor } : undefined}>{label}</span>
                  <strong style={slotStyle?.valueColor ? { color: slotStyle.valueColor } : undefined}>
                    {item?.name ? tMod(item.name) : tr('未选择')}
                    {kind === 'manual' && manual && (
                      <small>
                        {' '}
                        {isManualSkillMaxed(role, manual)
                          ? tr('已满级')
                          : `${role.expForItem}/${getManualStepExpNeeded(role, manual, modExtensionRuntime)}`}
                        {manual.makeItems?.length && manual.expForMakeItem
                          ? ` · ${tr('炼制')} ${role.expForMakeItem ?? 0}/${getManualMakeExpNeeded(role, manual)}`
                          : ''}
                      </small>
                    )}
                  </strong>
                  <ChevronRight size={16} />
                </button>
              );
            })}
          </div>
        </div>
        <div className="team-data">
          <div className="ink-scroll" data-scroll="detail" key={role.characterId}>
            <div className="ink-row">
              <h3>
                <span style={roleNameStyle}>{tMod(role.name)}</span> · {role.level} {tr('级')}
                {roleTitle && <small className="team-title"> {roleTitle}</small>}
              </h3>
              <span
                className={`team-mp ${mpMeterKind(role.mpType)}`}
                style={rolePanelExtra?.mpTypeColor ? { color: rolePanelExtra.mpTypeColor } : undefined}
                title={rolePanelExtra?.mpTypeHint ? tMod(rolePanelExtra.mpTypeHint) : undefined}
              >
                {role.mpType === 'yin' ? tr('阴性') : role.mpType === 'yang' ? tr('阳性') : tr('调和')}{tr('内力')}
              </span>
            </div>
            <div className="team-exp">
              {tr('经验')}
              <Meter kind="exp" value={role.exp} total={required} />
              {role.exp} / {required}
            </div>
            <Vitals role={{ ...role, maxHp: eff.maxHp, maxMp: eff.maxMp }} styles={rolePanelExtra?.vitalsStyles} />
            <div className="team-status-row">
              <span className={'team-status-hurt' + (role.hurt > 0 ? ' is-active' : '')}>
                {tr('受伤')} <b>{role.hurt}</b>
              </span>
              <span className={'team-status-poison' + (role.poison > 0 ? ' is-active' : '')}>
                {tr('中毒')} <b>{role.poison}</b>
              </span>
            </div>
            <h3>{rolePanelExtra?.attrsTitle ? tMod(rolePanelExtra.attrsTitle) : tr('人物属性')}</h3>
            {modAttrs.length ? (
              <SheetAttrGrid
                attrs={modAttrs}
                className="team-attrs"
                columns={rolePanelExtra?.attrColumns}
                rowColumns={rolePanelExtra?.attrRowColumns}
              />
            ) : (
              <div className="team-attrs">
                {attrs.map(([key, value, hint]) => (
                  <div key={key} title={hint}>
                    <span>{key}</span> <b>{value}</b>
                  </div>
                ))}
              </div>
            )}
            {extraLines.map((line, i) => (
              <p key={i}>{renderRichWuxiaText(tMod(String(line)))}</p>
            ))}
            {extraTags.length > 0 && (
              <div className="team-tags">
                {extraTags.map((tag, i) =>
                  tag.actionApi ? (
                    <button
                      key={tag.id ?? i}
                      title={tag.hint ? tMod(tag.hint) : undefined}
                      style={tag.color ? { color: tag.color } : undefined}
                      onClick={() =>
                        void invokeCustomLuaApi(String(tag.actionApi), [role.characterId, tag.id ?? tag.label])
                      }
                    >
                      {tMod(tag.label)}
                    </button>
                  ) : (
                    <span
                      key={tag.id ?? i}
                      title={tag.hint ? tMod(tag.hint) : undefined}
                      style={tag.color ? { color: tag.color } : undefined}
                    >
                      {tMod(tag.label)}
                    </span>
                  )
                )}
              </div>
            )}
            <RoleSheetPages
              key={role.characterId}
              skills={role.skills}
              extra={rolePanelExtra}
              pageSize={isLargeViewport ? 0 : 12}
              skillsTitle={
                <>
                  {tr('已习武功')} {role.skills.length}
                  {rolePanelExtra?.maxSkillCount
                    ? '/' + rolePanelExtra.maxSkillCount
                    : getModRules().maxSkillCount
                      ? '/' + getModRules().maxSkillCount
                      : ''}
                </>
              }
            />
            {extraActions
              .filter((act) => act.placement !== 'footer')
              .map((act) => (
                <button
                  className="ink-btn"
                  key={act.id}
                  disabled={act.disabled}
                  title={act.hint ? tMod(act.hint) : undefined}
                  onClick={() => void invokeCustomLuaApi(act.actionApi, [role.characterId])}
                >
                  {tMod(act.label)}
                </button>
              ))}
          </div>
          <footer className="ink-actions">
            {!leaveGate.hidden && (
              <button
                className="ink-danger"
                onClick={() => {
                  if (!leaveGate.allow) {
                    pushToast(leaveGate.reason || tr('此人不能离开队伍'), 'warn');
                  } else if (leaveGate.runApi) {
                    // The MOD runs its own leave flow (dialogue, confirm, removal).
                    const idx = selectedIdx;
                    setSelectedIdx(0);
                    onClose();
                    void leavePartyMember(idx);
                  } else setConfirmLeaveIdx(selectedIdx);
                }}
              >
                <UserMinus size={16} />
                {tr('离队')}
              </button>
            )}
            <button
              className="ink-btn"
              disabled={!canHeal}
              title={tr('医疗至少 20，体力至少 50')}
              onClick={() => setRolePickerMode('heal')}
            >
              <HeartPulse size={16} />
              {tr('医疗')}
            </button>
            {extraActions
              .filter((act) => act.placement === 'footer')
              .map((act) => (
                <button
                  className="ink-btn"
                  key={act.id}
                  disabled={act.disabled}
                  title={act.hint ? tMod(act.hint) : undefined}
                  onClick={() => void invokeCustomLuaApi(act.actionApi, [role.characterId])}
                >
                  {tMod(act.label)}
                </button>
              ))}
            <button
              className="ink-btn"
              disabled={!canDepoison}
              title={tr('解毒至少 20，体力至少 10')}
              onClick={() => setRolePickerMode('depoison')}
            >
              <Leaf size={16} />
              {tr('解毒')}
            </button>
          </footer>
        </div>
      </div>

      {rolePickerMode !== 'none' && (
        <SelectRolePickerModal
          title={rolePickerMode === 'heal' ? tr('选择需要医疗的人') : tr('选择需要解毒的人')}
          supportMode={{ mode: rolePickerMode, healer: role }}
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
          title={tr('离开队伍？')}
          risk
          yes={tr('确认离队')}
          cancel={() => setConfirmLeaveIdx(null)}
          confirm={() => {
            setConfirmLeaveIdx(null);
            setSelectedIdx(0);
            onClose();
            void leavePartyMember(confirmLeaveIdx);
          }}
        >
          {tr('确定让')}{tMod(runtime.party[confirmLeaveIdx]?.name)}{tr('离开队伍？')}
        </Confirm>
      )}
    </Sheet>
  );
};

type BagTab = 'all' | 'quest' | 'consumable' | 'equip' | 'manual' | 'hidden';
const BAG_TAB_IDS: readonly string[] = ['all', 'quest', 'consumable', 'equip', 'manual', 'hidden'];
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
  useLocale();
  const { runtime, activeMod, modExtensionRuntime, pushToast, useOrEquipInventoryItem, useItemFromBag } =
    useGameStore();
  const plainBag = !equipSelect && !battleItemSelect && !onSelectForEvent;
  // `sdk.ui.openBag({ tab, subTab, itemId })`: consumed once by the plain bag.
  const [initialRequest] = useState(() => {
    const req = plainBag ? useGameStore.getState().bagRequest : null;
    if (req) useGameStore.setState({ bagRequest: null });
    return req;
  });
  const [tab, setTab] = useState<BagTab>(() =>
    initialRequest?.tab && BAG_TAB_IDS.includes(initialRequest.tab) ? initialRequest.tab : 'all'
  );
  const [subTab, setSubTab] = useState<string | undefined>(initialRequest?.subTab);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    equipSelect?.currentItemId ?? initialRequest?.itemId ?? null
  );
  const [pickingItemForRole, setPickingItemForRole] = useState<string | null>(null);

  const visibleTabs: Array<readonly [BagTab, string]> = battleItemSelect
    ? [
        ['all', tr('全部')],
        ['consumable', tr('消耗品')],
        ['hidden', tr('暗器')],
      ]
    : equipSelect
      ? []
      : [
          ['all', tr('全部')],
          ['quest', tr('道具')],
          ['consumable', tr('消耗品')],
          ['equip', tr('装备')],
          ['manual', tr('经书')],
          ['hidden', tr('暗器')],
        ];

  useEffect(() => {
    setSelectedItemId(equipSelect?.currentItemId ?? null);
  }, [equipSelect?.kind, equipSelect?.roleIndex, equipSelect?.currentItemId]);

  const switchTab = (next: BagTab) => {
    setTab(next);
    setSubTab(undefined);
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

  // MOD sub-tabs under the current tab (`ui.getBagTabs`) and per-item filter (`ui.filterBagItem`).
  // The 选择修炼 picker (equipSelect kind 'manual') offers the same MOD sub-tabs as the bag's 经书 tab.
  const cultivatePicker = equipSelect?.kind === 'manual';
  const hookTab: BagTab = cultivatePicker ? 'manual' : tab;
  const bagHooks = plainBag || cultivatePicker || Boolean(battleItemSelect);
  const bagTabsExt: BagTabsExtension | null =
    bagHooks && modExtensionRuntime?.hasHook('ui.getBagTabs')
      ? (modExtensionRuntime.invokeHookSync('ui.getBagTabs', { tab: hookTab, subTab, runtime }, () => null) as
          | BagTabsExtension
          | null)
      : null;
  const tabLabels: Partial<Record<string, string>> = (bagHooks && bagTabsExt?.tabLabels) || {};
  const subTabs = toLuaArray<{ id: string; label: string }>(bagTabsExt?.subTabs).filter(
    (st) => st && st.id !== undefined
  );
  const activeSubTab = subTabs.length
    ? (subTab ?? (bagTabsExt?.activeSubTab ? String(bagTabsExt.activeSubTab) : undefined))
    : undefined;
  const hasBagFilter = bagHooks && Boolean(modExtensionRuntime?.hasHook('ui.filterBagItem'));

  const isDefaultVisible = (entry: (typeof runtime.inventory)[number]) => {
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
  };
  const moneyItemId = activeMod.jyx2Meta?.moneyItemId ?? '174';
  const sourceEntries =
    onSelectForEvent && runtime.silver > 0 && itemsById.has(moneyItemId)
      ? [
          { itemId: moneyItemId, count: runtime.silver },
          ...runtime.inventory.filter((e) => e.itemId !== moneyItemId),
        ]
      : runtime.inventory;
  const filtered = sourceEntries.filter((entry) => {
    const defaultVisible = isDefaultVisible(entry);
    const it = itemsById.get(entry.itemId);
    if (!hasBagFilter || !it) return defaultVisible;
    return Boolean(
      modExtensionRuntime!.invokeHookSync(
        'ui.filterBagItem',
        { item: it, count: entry.count, tab: hookTab, subTab: activeSubTab, defaultVisible },
        (ctx) => ctx.defaultVisible
      )
    );
  });

  // Nothing picked yet: the MOD may pre-select one (`ui.getBagTabs` → `selectItemId`).
  const hookSelectId =
    plainBag && bagTabsExt?.selectItemId != null ? String(bagTabsExt.selectItemId) : null;
  const activeEntry = pickActiveBagEntry(filtered, selectedItemId, hookSelectId);
  const activeItem = activeEntry ? itemsById.get(activeEntry.itemId) : undefined;
  const activeItemDesc = activeItem
    ? modExtensionRuntime?.hasHook('ui.getItemDescription')
      ? String(
          modExtensionRuntime.invokeHookSync(
            'ui.getItemDescription',
            { item: activeItem, defaultText: activeItem.description || tr('江湖器物') },
            () => activeItem.description || tr('江湖器物')
          ) ||
            activeItem.description ||
            tr('江湖器物')
        )
      : activeItem.description || tr('江湖器物')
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
    ? (() => {
        const rawOwnerName =
          runtime.party.find((p) => p.characterId === activeOwnerId)?.name ??
          activeMod.characters.find((c) => c.id === activeOwnerId)?.name;
        return rawOwnerName ? tMod(rawOwnerName) : tr('角色{activeOwnerId}', { activeOwnerId });
      })()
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
    // Items flagged `usableFromBag` — or quest/collectible items when a MOD hooks
    // `rpg.onUseItemNoTarget` (e.g. collectible picture albums) — invoke no-target use.
    if (
      activeItem.usableFromBag ||
      (activeItem.type === 'quest' && modExtensionRuntime?.hasHook('rpg.onUseItemNoTarget'))
    ) {
      useItemFromBag(activeItem.id);
      return;
    }
    // 1:1 MainUIPanel.OnUseItem: quest & anqi cannot be used directly in bag
    if (activeItem.type === 'quest' || activeItem.type === 'hidden_weapon') {
      pushToast(tr('此道具不能在此使用'), 'warn');
      return;
    }
    setPickingItemForRole(activeItem.id);
  };

  const pickingItemDef = pickingItemForRole ? itemsById.get(pickingItemForRole) : undefined;

  const heading = equipSelect
    ? tr('选择') + { manual: tr('修炼'), weapon: tr('武器'), armor: tr('防具') }[equipSelect.kind]
    : battleItemSelect
      ? tr('战斗物品')
      : onSelectForEvent
        ? tr('选择剧情物品')
        : tr('背包');
  const label = isUnequipSelected
    ? tr('卸下')
    : onSelectForEvent
      ? tr('交付')
      : battleItemSelect && activeItem?.type === 'hidden_weapon'
        ? tr('选择目标')
        : equipSelect?.kind === 'manual'
          ? tr('修炼')
          : equipSelect
            ? tr('装备')
            : tr('使用');
  return (
    <Sheet
      id="bag"
      title={heading}
      onBack={onClose}
      seal={tr('行囊')}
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
                  {tabLabels[id] ? tMod(String(tabLabels[id])) : name}
                </button>
              ))}
              <KeyHint keyName="E" action="next" />
            </div>
          )}
          {subTabs.length > 0 && (
            <div className="ink-tabs bag-subtabs">
              {subTabs.map((st) => (
                <button
                  key={String(st.id)}
                  aria-pressed={activeSubTab === String(st.id)}
                  onClick={() => {
                    setSubTab(String(st.id));
                    setSelectedItemId(null);
                  }}
                >
                  {tMod(String(st.label ?? st.id))}
                </button>
              ))}
            </div>
          )}
          {equipRole && (
            <div className="ink-row">
              <h3>{tMod(equipRole.name)}</h3>
              <span>{tr('选择已装备的物品可卸下')}</span>
            </div>
          )}
          <div className="item-grid ink-scroll" key={tab + ':' + (activeSubTab ?? '')} data-scroll="">
            {!filtered.length && <p>{tr('此处空空')}</p>}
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
                  <div className="item-cell-meta">
                    {runtime.itemOwners[item.id] && <span className="ink-seal">{tr('持有')}</span>}
                    <small>×{entry.count}</small>
                  </div>
                  <ItemArt item={item} />
                  <span style={{ color: getItemColor(item) }}>{tMod(item.name)}</span>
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
                {tMod(activeItem.name)} <small>×{activeEntry?.count}</small>
              </h3>
              {activeOwnerName && <p className="ink-warning">{tr('持有人')}　{activeOwnerName}</p>}
              <p>{renderRichWuxiaText(tMod(activeItemDesc))}</p>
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
          title={tr('选择使用【{val}】的角色', { val: pickingItemDef?.name ? tMod(pickingItemDef.name) : tr('物品') })}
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
  useLocale();
  const mod = useGameStore((s) => s.activeMod);
  const stats = [
    [tr('生命'), item.hpRestore],
    [tr('内力'), item.mpRestore],
    [tr('体力'), item.tiliRestore],
    [tr('内伤'), -item.hurtRestore],
    [tr('中毒'), -item.poisonRestore],
    [tr('生命上限'), item.maxHp],
    [tr('内力上限'), item.maxMp],
    [tr('攻击'), item.attack],
    [tr('防御'), item.defence],
    [tr('轻功'), item.qinggong],
    [tr('攻击带毒'), item.poisonAttack],
    [tr('医疗'), item.healGain],
    [tr('用毒'), item.usePoisonGain],
    [tr('解毒'), item.dePoisonGain],
    [tr('抗毒'), item.antiPoisonGain],
    [tr('拳掌'), item.quanzhangGain],
    [tr('御剑'), item.yujianGain],
    [tr('耍刀'), item.shuadaoGain],
    [tr('特殊'), item.qimenGain],
    [tr('暗器'), item.anqiGain],
    [tr('武学'), item.wuxueGain],
    [tr('品德'), item.pindeGain],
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
        <span>{tr('习得')} {tMod(mod.skills.find((s) => s.id === item.teachesSkillId)?.name)}</span>
      )}
      {item.type === 'manual' && (item.needMpType === 'yin' || item.needMpType === 'yang') && (
        <span>{tr('需')}{item.needMpType === 'yin' ? tr('阴') : tr('阳')}{tr('性内力')}</span>
      )}
      {item.setsMpType === 'harmony' && <span>{tr('调和内力')}</span>}
      {item.setsMpType === 'yin' && <span>{tr('转为阴性内力')}</span>}
      {item.setsMpType === 'yang' && <span>{tr('转为阳性内力')}</span>}
      {item.needCastration && <span className="ink-warning">{tr('需自宫方可习练')}</span>}
      {Object.entries(item.conditions ?? {}).map(([key, n]) => (
        <span key={key}>
          {tr('需')} {COND_STAT_LABELS[key] ? tr(COND_STAT_LABELS[key]) : key} {n >= 0 ? '≥ ' + n : '≤ ' + -n}
        </span>
      ))}
      {!!item.makeItems?.length && (
        <span>
          {tr('可炼制')}{' '}
          {item.makeItems
            .map((mk) => {
              const mkName = mod.items.find((it) => it.id === mk.itemId)?.name;
              const matName = item.needMaterialId
                ? mod.items.find((it) => it.id === item.needMaterialId)?.name
                : undefined;
              const costLabel = `${matName ? tMod(matName) : tr('材料')}×${mk.count}`;
              return `${mkName ? tMod(mkName) : mk.itemId}（${tr('耗')} ${costLabel}）`;
            })
            .join('、')}
          {item.expForMakeItem ? tr('（需经验 ') + item.expForMakeItem + '）' : ''}
        </span>
      )}
    </div>
  );
}

export const ShopModal: React.FC = () => {
  useLocale();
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
  // `shop` is missing for a virtual shop id (`ctx.openShop` / `sdk.ui.openShop`): the
  // `ui.getShopConfig` hook then supplies the whole stock.
  const shop = activeMod.shops.find((s) => s.id === activeShopId) ?? {
    id: activeShopId,
    name: tr('商店'),
    items: [] as Array<{ itemId: string; price: number; stock: number }>,
  };
  const itemsById = buildItemMap(activeMod);

  const shopExt: ShopConfigExtension | null = modExtensionRuntime?.hasHook('ui.getShopConfig')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getShopConfig',
        { shopId: shop.id, shop: activeMod.shops.find((s) => s.id === activeShopId), runtime },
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
  const currencyLabel = tMod(shopExt?.currencyLabel) || tr('银两');
  const currencyAmount =
    typeof shopExt?.currencyAmount === 'number' ? shopExt.currencyAmount : runtime.silver;
  const shopTitle = tMod(shopExt?.title) || tMod(shop.name);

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
    buyShopItem(shop.id, selectedEntry.itemId, qty, { price: selectedEntry.price, stock: selectedEntry.stock });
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
      seal={tr('市集')}
      tools={<Purse amount={currencyAmount} label={currencyLabel} />}
    >
      <div className="inventory-layout">
        <section className="item-collection">
          <div className="shop-columns">
            <span>{tr('在售物品')}</span>
            <span>{tr('库存')}</span>
            <span>{tr('单价')}</span>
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
                    {tMod(item.name)}
                  </span>
                  <span>{Number.isFinite(remain) ? remain : tr('不限')}</span>
                  <span>{entry.price.toLocaleString()}</span>
                </button>
              );
            })}
            {!effectiveShopItems.length && <p>{tr('暂无货物')}</p>}
          </div>
        </section>
        {selectedItem && (
          <aside className="item-detail">
            <div className="ink-scroll" data-scroll="detail" key={selectedItem.id}>
              <div className="item-hero">
                <ItemArt item={selectedItem} />
              </div>
              <h3>{tMod(selectedItem.name)}</h3>
              <p>
                {renderRichWuxiaText(
                  tMod(
                    modExtensionRuntime?.hasHook('ui.getItemDescription')
                      ? String(
                          modExtensionRuntime.invokeHookSync(
                            'ui.getItemDescription',
                            { item: selectedItem, defaultText: selectedItem.description || '' },
                            () => selectedItem.description || ''
                          ) ||
                            selectedItem.description ||
                            ''
                        )
                      : selectedItem.description || ''
                  )
                )}
              </p>
              <ItemEffects item={selectedItem} />
            </div>
            <div className="shop-total">
              <div className="ink-row">
                <span>{tr('数量')}</span>
                <button
                  aria-label={tr('减少数量')}
                  disabled={qty <= 1 || selectedRemaining <= 0}
                  className="ink-btn"
                  data-command="prev left"
                  onClick={() => adjust(-1)}
                >
                  <Minus size={16} />
                </button>
                <b>{qty}</b>
                <button
                  aria-label={tr('增加数量')}
                  disabled={qty >= max || selectedRemaining <= 0}
                  className="ink-btn"
                  data-command="next right"
                  onClick={() => adjust(1)}
                >
                  <Plus size={16} />
                </button>
              </div>
              <div className="ink-row">
                <span>{tr('合计')}</span>
                <Purse amount={totalCost} label={currencyLabel} />
              </div>
            </div>
            <button
              className="ink-primary"
              onClick={handleBuySelected}
              disabled={!canAfford}
              data-command="start"
            >
              {selectedRemaining <= 0 ? tr('售罄') : canAfford ? tr('购买') : currencyLabel + tr('不足')}
              <KeyHint keyName="Enter" action="accept" />
            </button>
          </aside>
        )}
      </div>
    </Sheet>
  );
};
