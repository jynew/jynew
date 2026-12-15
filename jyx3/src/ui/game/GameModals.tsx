import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { audioEngine } from '../../assets/audioEngine';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getJyx2UiUrl,
  getPortraitUrl,
} from '../../assets/jyx2Assets';
import { buildItemMap, expNeededForLevel, getEffectiveStats } from '../../core/rpg/roleLogic';
import { useGameStore } from '../../store/gameStore';

function renderRichWuxiaText(raw: string): React.ReactNode {
  const parts = raw.split(/(<color=[^>]+>.*?<\/color>)/gi);
  return parts.map((part, idx) => {
    const m = /^<color=([^>]+)>(.*?)<\/color>$/i.exec(part);
    if (m) {
      return (
        <span key={idx} style={{ color: m[1] }} className="font-bold">
          {m[2]}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/* ============================================================================
 * 1:1 ChatUIPanel.prefab
 * ========================================================================== */
export const DialogueModal: React.FC = () => {
  const { dialogue, activeMod } = useGameStore();
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const [focusIdx, setFocusIdx] = useState(0);

  useEffect(() => {
    setFocusIdx(0);
  }, [dialogue]);

  const handleAdvance = () => {
    if (!dialogue || (dialogue.kind !== 'talk' && dialogue.kind !== 'message')) return;
    dialogue.resolve();
  };

  useEffect(() => {
    if (!dialogue) return;
    const onKey = (e: KeyboardEvent) => {
      if (dialogue.kind === 'talk' || dialogue.kind === 'message') {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handleAdvance();
        }
        return;
      }

      if (dialogue.kind === 'yesno') {
        const k = e.key.toLowerCase();
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          setFocusIdx((i) => (i === 0 ? 1 : 0));
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          dialogue.resolve(focusIdx === 0);
        } else if (e.key === '1' || k === 'z') {
          e.preventDefault();
          dialogue.resolve(true);
        } else if (e.key === '2' || k === 'x' || e.key === 'Escape') {
          e.preventDefault();
          dialogue.resolve(false);
        }
        return;
      }

      if (dialogue.kind === 'choice') {
        const len = dialogue.options.length;
        if (len === 0) return;
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setFocusIdx((i) => (i - 1 + len) % len);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setFocusIdx((i) => (i + 1) % len);
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          dialogue.resolve(Math.max(0, Math.min(len - 1, focusIdx)));
        } else if (/^[1-9]$/.test(e.key)) {
          const num = Number(e.key) - 1;
          if (num < len) {
            e.preventDefault();
            dialogue.resolve(num);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogue, focusIdx]);

  if (!dialogue) return null;

  return (
    <>
      {dialogue.kind === 'talk' && (
        <div
          onClick={handleAdvance}
          className="fixed inset-0 z-40 flex cursor-pointer items-end"
        >
          {dialogue.side === 'left' && (
            <div className="relative h-48 w-48 shrink-0 overflow-hidden sm:h-64 sm:w-64">
              <img
                src={getPortraitUrl(dialogue.portraitId, dialogue.speakerName, headPrefix)}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                    dialogue.portraitId,
                    dialogue.speakerName
                  );
                }}
                alt={dialogue.speakerName}
                className="h-full w-full bg-black object-cover p-2"
              />
              <div className="jyx2-frame-outline pointer-events-none absolute inset-0" />
            </div>
          )}

          <div className="flex min-w-0 flex-1 flex-col">
            <div
              className={`flex ${dialogue.side === 'right' ? 'justify-end' : 'justify-start'}`}
            >
              <div className="jyx2-frame-sm jyx2-font min-w-[190px] px-6 py-1 text-center text-2xl text-white">
                {dialogue.speakerName}
              </div>
            </div>
            <div className="jyx2-frame min-h-[144px] w-full px-8 py-4 sm:min-h-[168px]">
              <p className="jyx2-font min-h-[4.5rem] text-xl leading-relaxed text-white sm:text-2xl">
                {renderRichWuxiaText(dialogue.text)}
              </p>
            </div>
          </div>

          {dialogue.side === 'right' && (
            <div className="relative h-48 w-48 shrink-0 overflow-hidden sm:h-64 sm:w-64">
              <img
                src={getPortraitUrl(dialogue.portraitId, dialogue.speakerName, headPrefix)}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                    dialogue.portraitId,
                    dialogue.speakerName
                  );
                }}
                alt={dialogue.speakerName}
                className="h-full w-full bg-black object-cover p-2"
              />
              <div className="jyx2-frame-outline pointer-events-none absolute inset-0" />
            </div>
          )}
        </div>
      )}

      {dialogue.kind === 'message' && (
        <div
          onClick={handleAdvance}
          className="fixed inset-0 z-40 flex cursor-pointer items-end justify-center"
        >
          <div className="jyx2-frame w-full px-8 py-5 text-center">
            <p className="jyx2-font text-xl leading-relaxed text-white sm:text-2xl">
              {renderRichWuxiaText(dialogue.text)}
            </p>
            <div className="jyx2-font mt-2 text-sm text-[#FF9610]">点击或按空格继续</div>
          </div>
        </div>
      )}

      {(dialogue.kind === 'yesno' || dialogue.kind === 'choice') && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/55 p-4">
          <div className="jyx2-frame w-full max-w-xl px-6 py-5">
            <p className="jyx2-font mb-4 text-center text-xl leading-relaxed text-white sm:text-2xl">
              {renderRichWuxiaText(dialogue.prompt)}
            </p>
            {dialogue.kind === 'yesno' ? (
              <div className="flex flex-col items-center gap-2">
                <button
                  onMouseEnter={() => setFocusIdx(0)}
                  onClick={() => dialogue.resolve(true)}
                  className={`jyx2-font w-64 py-2 text-center text-2xl text-white ${
                    focusIdx === 0 ? 'jyx2-frame-active text-[#EFCB28]' : 'jyx2-selection'
                  }`}
                >
                  是
                </button>
                <button
                  onMouseEnter={() => setFocusIdx(1)}
                  onClick={() => dialogue.resolve(false)}
                  className={`jyx2-font w-64 py-2 text-center text-2xl text-white ${
                    focusIdx === 1 ? 'jyx2-frame-active text-[#EFCB28]' : 'jyx2-selection'
                  }`}
                >
                  否
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                {dialogue.options.map((opt, idx) => (
                  <button
                    key={`${opt}_${idx}`}
                    onMouseEnter={() => setFocusIdx(idx)}
                    onClick={() => dialogue.resolve(idx)}
                    className={`jyx2-font w-full py-2 text-center text-xl text-white sm:text-2xl ${
                      focusIdx === idx ? 'jyx2-frame-active text-[#EFCB28]' : 'jyx2-selection'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

/* ============================================================================
 * 1:1 XiakeUIPanel.prefab
 * ========================================================================== */
export const TeamModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    runtime,
    activeMod,
    healPartyMemberOutOfBattle,
    depoisonPartyMemberOutOfBattle,
    leavePartyMember,
    useOrEquipInventoryItem,
  } = useGameStore();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [actionTargetMode, setActionTargetMode] = useState<'none' | 'heal' | 'depoison'>('none');
  const [equipPickKind, setEquipPickKind] = useState<'weapon' | 'armor' | 'manual' | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (equipPickKind) {
        e.stopPropagation();
        setEquipPickKind(null);
      } else if (actionTargetMode !== 'none') {
        e.stopPropagation();
        setActionTargetMode('none');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [equipPickKind, actionTargetMode]);

  if (!runtime) return null;

  const role = runtime.party[selectedIdx] ?? runtime.party[0];
  if (!role) return null;
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const itemsById = buildItemMap(activeMod);
  const eff = getEffectiveStats(role, itemsById);
  const weapon = role.weaponId ? itemsById.get(role.weaponId) : undefined;
  const armor = role.armorId ? itemsById.get(role.armorId) : undefined;
  const manual = role.xiulianItemId ? itemsById.get(role.xiulianItemId) : undefined;
  const selectableItems = equipPickKind
    ? runtime.inventory.filter((inv) => itemsById.get(inv.itemId)?.type === equipPickKind)
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-3 md:p-6">
      <div className="relative flex h-full max-h-[86vh] w-full max-w-6xl flex-col gap-2">
        {/* BackButton matching XiakeUIPanel.prefab: anchored top-right outside MainContent */}
        <div className="flex justify-end">
          <button
            onClick={onClose}
            className="jyx2-btn px-8 py-1 text-2xl tracking-widest"
          >
            关闭
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
          {/* Left: RoleScroll with 1:1 XiakeUIRoleItem cards (bag-kuang-None / bag-kuang-on) */}
          <div className="flex shrink-0 gap-2 overflow-x-auto p-1 md:w-72 md:flex-col md:overflow-y-auto">
            {runtime.party.map((member, idx) => {
              const mEff = getEffectiveStats(member, itemsById);
              const isSelected = idx === selectedIdx;
              return (
                <button
                  key={member.characterId}
                  onClick={() => {
                    if (actionTargetMode === 'heal') {
                      healPartyMemberOutOfBattle(selectedIdx, idx);
                      setActionTargetMode('none');
                    } else if (actionTargetMode === 'depoison') {
                      depoisonPartyMemberOutOfBattle(selectedIdx, idx);
                      setActionTargetMode('none');
                    } else {
                      setSelectedIdx(idx);
                    }
                  }}
                  className={`flex shrink-0 items-center gap-3 px-3 py-2 text-left transition ${
                    actionTargetMode !== 'none'
                      ? 'jyx2-role-card-on ring-1 ring-[#FF9610]'
                      : isSelected
                        ? 'jyx2-role-card-on'
                        : 'jyx2-role-card hover:brightness-110'
                  }`}
                >
                  <img
                    src={getPortraitUrl(member.portraitId, member.name, headPrefix)}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                        member.portraitId,
                        member.name
                      );
                    }}
                    alt={member.name}
                    className="h-16 w-16 shrink-0 border border-white/15 bg-black object-cover"
                  />
                  <div className="jyx2-font min-w-0 flex-1">
                    <div className="truncate text-lg text-white">
                      {member.name} <span className="text-sm text-[#FF9610]">Lv.{member.level}</span>
                    </div>
                    <div className="mt-0.5 text-xs leading-tight text-white">
                      <div>体力: {member.tili}/100</div>
                      <div>
                        生命: <span className="text-orange-400">{member.hp}</span>/
                        <span className="text-green-400">{mEff.maxHp}</span>
                      </div>
                      <div>
                        内力: {member.mp}/{mEff.maxMp}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: MainContent */}
          <div className="jyx2-frame flex flex-1 flex-col gap-4 overflow-y-auto p-5 md:flex-row">
            {/* Col 1: Portrait + Name + Equipment */}
            <div className="flex shrink-0 flex-col items-center gap-3 md:w-56">
              <img
                src={getPortraitUrl(role.portraitId, role.name, headPrefix)}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                    role.portraitId,
                    role.name
                  );
                }}
                alt={role.name}
                className="h-44 w-44 border border-white/25 bg-black object-cover"
              />
              <div className="jyx2-font text-3xl text-white">{role.name}</div>
              <div className="jyx2-font w-full space-y-1.5 text-base leading-relaxed text-white">
                <div>武器：{weapon?.name ?? '无'}</div>
                <div>防具：{armor?.name ?? '无'}</div>
                <div>
                  修炼：
                  {manual
                    ? `${manual.name} (${role.expForItem}/${manual.expNeeded})`
                    : '无'}
                </div>
              </div>
            </div>

            {/* Col 2: InfoText (Classic 1:1 Attribute List) */}
            <div className="jyx2-font flex-1 space-y-1 text-lg leading-relaxed text-[#f0f0f0]">
              {actionTargetMode !== 'none' && (
                <div className="jyx2-frame-active mb-2 flex items-center justify-between px-3 py-1 text-base text-[#EFCB28]">
                  <span>请在左侧点击要{actionTargetMode === 'heal' ? '医疗' : '解毒'}的侠客…</span>
                  <button onClick={() => setActionTargetMode('none')} className="underline">
                    取消
                  </button>
                </div>
              )}
              <div>
                等级 {role.level}　经验 {role.exp}/{expNeededForLevel(role.level)}
              </div>
              <div>体力 {role.tili}/100</div>
              <div>
                生命：<span style={{ color: '#FD726F' }}>{role.hp}</span>/
                <span style={{ color: '#4ade80' }}>{eff.maxHp}</span>
                {role.hurt > 0 && <span className="ml-2 text-red-400">(内伤 {role.hurt})</span>}
              </div>
              <div>
                内力：{role.mp}/{eff.maxMp} (
                {role.mpType === 'yin' ? '阴性' : role.mpType === 'yang' ? '阳性' : '调和'})
              </div>
              <div className="grid grid-cols-2 gap-x-4 pt-1">
                <div>攻击 {eff.attack}</div>
                <div>防御 {eff.defence}</div>
                <div>轻功 {eff.qinggong}</div>
                <div>资质 {role.iq}</div>
                <div>拳掌 {role.quanzhang}</div>
                <div>御剑 {role.yujian}</div>
                <div>耍刀 {role.shuadao}</div>
                <div>特殊 {role.qimen}</div>
                <div>暗器 {role.anqi}</div>
                <div>医疗 {role.heal}</div>
                <div>用毒 {role.usePoison}</div>
                <div>解毒 {role.dePoison}</div>
                <div>抗毒 {role.antiPoison}</div>
                <div>中毒 {role.poison}</div>
                <div>品德 {role.pinde}</div>
                <div>声望 {role.shengwang}</div>
                <div>武学 {role.wuxuechangshi}</div>
                <div>互搏 {role.zuoyouhubo ? '是' : '否'}</div>
              </div>
            </div>

            {/* Col 3: SkillText + ALL 6 Original Action Buttons */}
            <div className="flex shrink-0 flex-col justify-between gap-3 md:w-64">
              <div>
                <div className="jyx2-font mb-2 border-b border-white/15 pb-1 text-xl text-[#FF9610]">
                  已习武功（{role.skills.length}）
                </div>
                <div className="jyx2-font max-h-52 space-y-1.5 overflow-y-auto text-lg text-white">
                  {role.skills.map((sk) => {
                    const def = activeMod.skills.find((s) => s.id === sk.skillId);
                    if (!def) return null;
                    return (
                      <div key={sk.skillId} className="flex items-center justify-between pr-2">
                        <span>{def.name}</span>
                        <span className="text-[#FF9610]">{sk.level}级</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {selectedIdx > 0 && (
                  <button
                    onClick={() => {
                      onClose();
                      void leavePartyMember(selectedIdx);
                    }}
                    className="jyx2-btn py-1 text-center text-lg"
                  >
                    离队
                  </button>
                )}
                {role.heal >= 20 && (
                  <button
                    onClick={() => setActionTargetMode('heal')}
                    className="jyx2-btn py-1 text-center text-lg"
                  >
                    医疗
                  </button>
                )}
                {role.dePoison >= 20 && (
                  <button
                    onClick={() => setActionTargetMode('depoison')}
                    className="jyx2-btn py-1 text-center text-lg"
                  >
                    解毒
                  </button>
                )}
                <button
                  onClick={() => setEquipPickKind('weapon')}
                  className="jyx2-btn py-1 text-center text-lg"
                >
                  选择武器
                </button>
                <button
                  onClick={() => setEquipPickKind('armor')}
                  className="jyx2-btn py-1 text-center text-lg"
                >
                  选择防具
                </button>
                <button
                  onClick={() => setEquipPickKind('manual')}
                  className="jyx2-btn py-1 text-center text-lg"
                >
                  选择修炼
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Filtered Selector for 武器 / 防具 / 修炼 */}
      {equipPickKind && (
        <div
          onClick={() => setEquipPickKind(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jyx2-frame w-full max-w-md p-5"
          >
            <div className="flex items-center justify-between border-b border-white/15 pb-2">
              <h3 className="jyx2-font text-2xl text-[#FF9610]">
                {equipPickKind === 'weapon'
                  ? '选择武器'
                  : equipPickKind === 'armor'
                    ? '选择防具'
                    : '选择修炼'}
              </h3>
              <button onClick={() => setEquipPickKind(null)} className="jyx2-btn px-3 py-0.5 text-base">
                关闭
              </button>
            </div>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
              {selectableItems.length === 0 ? (
                <div className="jyx2-font py-8 text-center text-lg text-stone-400">
                  行囊中暂无可选物品
                </div>
              ) : (
                selectableItems.map((inv) => {
                  const item = itemsById.get(inv.itemId)!;
                  const equipped =
                    role.weaponId === item.id ||
                    role.armorId === item.id ||
                    role.xiulianItemId === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        useOrEquipInventoryItem(item.id, selectedIdx);
                        setEquipPickKind(null);
                      }}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left ${
                        equipped ? 'jyx2-frame-active' : 'jyx2-frame-sm hover:brightness-110'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <img
                          src={getItemIconUrl(item.iconId)}
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = getFallbackItemIconUrl(
                              item.iconId
                            );
                          }}
                          alt={item.name}
                          className="h-9 w-9 object-contain"
                        />
                        <div className="jyx2-font">
                          <div className="text-lg text-white">{item.name}</div>
                          <div className="text-xs text-[#FF9610]">{item.description}</div>
                        </div>
                      </div>
                      <span className="jyx2-font text-sm text-[#EFCB28]">
                        {equipped ? '已装备' : `×${inv.count}`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 1:1 BagUIPanel.prefab
 * ========================================================================== */
type BagTab = 'all' | 'quest' | 'consumable' | 'equip' | 'manual' | 'hidden';

export const BagModal: React.FC<{
  onClose: () => void;
  onSelectForEvent?: (itemId: string) => void;
}> = ({ onClose, onSelectForEvent }) => {
  const { runtime, activeMod, useOrEquipInventoryItem } = useGameStore();
  const [targetIdx, setTargetIdx] = useState(0);
  const [tab, setTab] = useState<BagTab>(onSelectForEvent ? 'quest' : 'all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  if (!runtime) return null;
  const itemsById = buildItemMap(activeMod);

  const filtered = runtime.inventory.filter((entry) => {
    const it = itemsById.get(entry.itemId);
    if (!it) return false;
    if (tab === 'all') return true;
    if (tab === 'quest') return it.type === 'quest';
    if (tab === 'consumable') return it.type === 'consumable';
    if (tab === 'equip') return it.type === 'weapon' || it.type === 'armor';
    if (tab === 'manual') return it.type === 'manual';
    if (tab === 'hidden') return it.type === 'hidden_weapon';
    return true;
  });

  const activeEntry =
    filtered.find((e) => e.itemId === selectedItemId) ?? filtered[0] ?? null;
  const activeItem = activeEntry ? itemsById.get(activeEntry.itemId) : undefined;
  const targetRole = runtime.party[targetIdx];
  const isEquipped =
    activeItem &&
    (targetRole?.weaponId === activeItem.id ||
      targetRole?.armorId === activeItem.id ||
      targetRole?.xiulianItemId === activeItem.id);

  const canUse =
    activeItem &&
    (onSelectForEvent ||
      activeItem.type === 'consumable' ||
      activeItem.type === 'weapon' ||
      activeItem.type === 'armor' ||
      activeItem.type === 'manual');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-3 md:p-6">
      <div className="flex h-full max-h-[86vh] w-full max-w-6xl flex-col gap-3">
        {/* Top FilterTabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', '全部'],
                ['quest', '道具'],
                ['consumable', '消耗品'],
                ['equip', '装备'],
                ['manual', '经书'],
                ['hidden', '暗器'],
              ] as const
            ).map(([id, lbl]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`jyx2-font px-5 py-1 text-xl tracking-wider ${
                  tab === id ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="jyx2-font text-xl text-[#FFDB00]">
            持有银两：{runtime.silver} 两
          </div>
        </div>

        {/* 3-Column Body matching BagUIPanel.prefab: ItemDes | ItemScroll | Btns */}
        <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
          {/* Left: ItemDes */}
          <div className="jyx2-frame jyx2-font flex shrink-0 flex-col gap-2 overflow-y-auto p-4 md:w-72">
            {activeItem ? (
              <>
                <div className="text-2xl text-[#FFDB00]">{activeItem.name}</div>
                <div className="text-base leading-relaxed text-white">
                  {activeItem.description || '江湖器物'}
                </div>
                <div className="mt-2 space-y-1 text-base text-[#FF9610]">
                  {activeItem.hpRestore > 0 && <div>生命恢复：+{activeItem.hpRestore}</div>}
                  {activeItem.mpRestore > 0 && <div>内力恢复：+{activeItem.mpRestore}</div>}
                  {activeItem.attack !== 0 && <div>攻击加成：+{activeItem.attack}</div>}
                  {activeItem.defence !== 0 && <div>防御加成：+{activeItem.defence}</div>}
                  {activeItem.qinggong !== 0 && <div>轻功加成：+{activeItem.qinggong}</div>}
                  {activeItem.teachesSkillId && (
                    <div className="text-[#FFDB00]">
                      习得：{activeMod.skills.find((s) => s.id === activeItem.teachesSkillId)?.name}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="text-lg text-stone-400">
                {onSelectForEvent ? '请选择剧情物品' : '点击格位查看物品说明'}
              </div>
            )}
          </div>

          {/* Center: ItemScroll (bag-kuang.png icon grid + party target selector) */}
          <div className="jyx2-frame flex min-h-0 flex-1 flex-col p-4">
            {!onSelectForEvent && (
              <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-white/15 pb-2">
                <span className="jyx2-font text-base text-stone-300">使用对象：</span>
                {runtime.party.map((m, idx) => (
                  <button
                    key={m.characterId}
                    onClick={() => setTargetIdx(idx)}
                    className={`jyx2-font px-3 py-0.5 text-base ${
                      idx === targetIdx
                        ? 'jyx2-frame-active text-[#FFDB00]'
                        : 'jyx2-frame-sm text-white'
                    }`}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            )}

            <div className="grid flex-1 grid-cols-3 content-start gap-2.5 overflow-y-auto pr-1 sm:grid-cols-5 md:grid-cols-6">
              {filtered.length === 0 ? (
                <div className="jyx2-font col-span-full py-12 text-center text-xl text-stone-400">
                  行囊空空
                </div>
              ) : (
                filtered.map((entry) => {
                  const item = itemsById.get(entry.itemId)!;
                  const selected = activeEntry?.itemId === item.id;
                  const equippedThis =
                    targetRole?.weaponId === item.id ||
                    targetRole?.armorId === item.id ||
                    targetRole?.xiulianItemId === item.id;
                  return (
                    <button
                      key={entry.itemId}
                      onClick={() => setSelectedItemId(item.id)}
                      onDoubleClick={() => {
                        if (onSelectForEvent) onSelectForEvent(item.id);
                        else if (
                          item.type === 'consumable' ||
                          item.type === 'weapon' ||
                          item.type === 'armor' ||
                          item.type === 'manual'
                        ) {
                          useOrEquipInventoryItem(item.id, targetIdx);
                        }
                      }}
                      className={`relative flex aspect-square flex-col items-center justify-center p-2 transition hover:brightness-125 ${
                        selected || equippedThis ? 'jyx2-slot-on' : 'jyx2-slot'
                      }`}
                    >
                      <img
                        src={getItemIconUrl(item.iconId)}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src =
                            getFallbackItemIconUrl(item.iconId);
                        }}
                        alt={item.name}
                        className="h-10 w-10 object-contain"
                      />
                      <span className="jyx2-font mt-1 line-clamp-1 text-xs text-white">
                        {item.name}
                      </span>
                      <span className="jyx2-font absolute top-1 right-1.5 text-xs text-[#FFDB00]">
                        {entry.count}
                      </span>
                      {equippedThis && (
                        <span className="jyx2-font absolute top-1 left-1.5 text-[10px] text-[#65FF12]">
                          {item.type === 'manual' ? '修' : '装'}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Btns (使 用 / 关 闭) */}
          <div className="flex shrink-0 flex-row justify-end gap-3 md:w-44 md:flex-col md:justify-start">
            {canUse && activeItem && (
              <button
                onClick={() => {
                  if (onSelectForEvent) onSelectForEvent(activeItem.id);
                  else useOrEquipInventoryItem(activeItem.id, targetIdx);
                }}
                className="jyx2-btn px-6 py-2.5 text-2xl tracking-widest"
              >
                {onSelectForEvent
                  ? '使 用'
                  : activeItem.type === 'manual'
                    ? isEquipped
                      ? '停 修'
                      : '修 炼'
                    : activeItem.type === 'weapon' || activeItem.type === 'armor'
                      ? isEquipped
                        ? '卸 下'
                        : '装 备'
                      : '使 用'}
              </button>
            )}
            <button
              onClick={onClose}
              className="jyx2-btn px-6 py-2.5 text-2xl tracking-widest"
            >
              关 闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 1:1 ShopUIPanel.prefab
 * ========================================================================== */
export const ShopModal: React.FC = () => {
  const { activeShopId, activeMod, runtime, buyShopItem, closeShop } = useGameStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});

  if (!activeShopId || !runtime) return null;
  const shop = activeMod.shops.find((s) => s.id === activeShopId);
  if (!shop) return null;
  const itemsById = buildItemMap(activeMod);

  const selectedEntry = shop.items.find((i) => i.itemId === selectedId) ?? shop.items[0];
  const selectedItem = selectedEntry ? itemsById.get(selectedEntry.itemId) : undefined;
  const qty = selectedEntry ? (qtyMap[selectedEntry.itemId] ?? 1) : 1;

  const handleBuySelected = () => {
    if (!selectedEntry) return;
    for (let k = 0; k < qty; k++) {
      buyShopItem(shop.id, selectedEntry.itemId);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/84 p-3 md:p-6">
      <div className="flex h-full max-h-[82vh] w-full max-w-6xl flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="jyx2-font text-2xl text-[#FF9610]">{shop.name}</div>
          <div className="jyx2-font text-2xl text-white">持有银两：{runtime.silver}</div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
          <div className="jyx2-frame jyx2-font shrink-0 overflow-y-auto p-4 md:w-72">
            {selectedItem ? (
              <>
                <div className="text-2xl text-[#FFDB00]">{selectedItem.name}</div>
                <p className="mt-2 text-base leading-relaxed text-white">
                  {selectedItem.description}
                </p>
              </>
            ) : null}
          </div>

          <div className="jyx2-frame grid flex-1 grid-cols-1 content-start gap-2.5 overflow-y-auto p-4 sm:grid-cols-2">
            {shop.items.map((entry) => {
              const item = itemsById.get(entry.itemId);
              if (!item) return null;
              const isSel = selectedEntry?.itemId === entry.itemId;
              const q = qtyMap[entry.itemId] ?? 1;
              return (
                <div
                  key={entry.itemId}
                  onClick={() => setSelectedId(entry.itemId)}
                  className={`flex cursor-pointer items-center justify-between gap-2 p-2.5 ${
                    isSel ? 'jyx2-frame-active' : 'jyx2-frame-sm'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={getItemIconUrl(item.iconId)}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src =
                          getFallbackItemIconUrl(item.iconId);
                      }}
                      alt={item.name}
                      className="h-12 w-12 shrink-0 object-contain"
                    />
                    <div className="jyx2-font text-white">
                      <div className="text-lg">{item.name}</div>
                      <div className="text-sm text-[#FFDB00]">单价：{entry.price}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setQtyMap((m) => ({ ...m, [entry.itemId]: Math.max(1, q - 1) }));
                      }}
                      className="p-1"
                    >
                      <img src={getJyx2UiUrl('Common/button-jian.png')} alt="-" className="w-5" />
                    </button>
                    <span className="jyx2-font w-6 text-center text-lg text-white">{q}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setQtyMap((m) => ({ ...m, [entry.itemId]: Math.min(99, q + 1) }));
                      }}
                      className="p-1"
                    >
                      <img src={getJyx2UiUrl('Common/button-jia.png')} alt="+" className="w-5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-row justify-end gap-3 md:w-44 md:flex-col md:justify-start">
            <button
              disabled={!selectedEntry || runtime.silver < selectedEntry.price * qty}
              onClick={handleBuySelected}
              className="jyx2-btn px-6 py-2.5 text-2xl tracking-widest"
            >
              购 买
            </button>
            <button
              onClick={closeShop}
              className="jyx2-btn px-6 py-2.5 text-2xl tracking-widest"
              style={{ color: '#FFFFFF' }}
            >
              关 闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 1:1 SystemUIPanel.prefab + SavePanel.prefab
 * ========================================================================== */
export const SystemModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    saves,
    audioMuted,
    graphicsQuality,
    viewportMode,
    toggleAudio,
    setGraphicsQuality,
    setViewportMode,
    saveToSlot,
    loadFromSave,
    exitToTitle,
    runDebugCommand,
  } = useGameStore();
  const [view, setView] = useState<'menu' | 'save' | 'load' | 'settings' | 'console'>('menu');
  const [bgmVol, setBgmVol] = useState(() => Math.round(audioEngine.getBgmVolume() * 100));
  const [sfxVol, setSfxVol] = useState(() => Math.round(audioEngine.getSfxVolume() * 100));
  const [cmdInput, setCmdInput] = useState('');
  const slots = ['slot_1', 'slot_2', 'slot_3'];

  useEffect(() => {
    if (view === 'menu') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setView('menu');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [view]);

  const handleExecConsole = async () => {
    const closedNeeded = await runDebugCommand(cmdInput);
    if (closedNeeded) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4">
      {view === 'menu' && (
        <div className="jyx2-frame flex w-72 flex-col items-center gap-2 px-4 py-6">
          {[
            { label: '返回游戏', onClick: onClose },
            { label: '保存游戏', onClick: () => setView('save') },
            { label: '载入游戏', onClick: () => setView('load') },
            { label: '游戏设置', onClick: () => setView('settings') },
            { label: '调试台', onClick: () => setView('console') },
            { label: '回到主菜单', onClick: exitToTitle },
          ].map((btn) => (
            <button
              key={btn.label}
              onClick={btn.onClick}
              className="jyx2-selection jyx2-font w-full py-2.5 text-center text-2xl text-white"
            >
              {btn.label}
            </button>
          ))}
        </div>
      )}

      {(view === 'save' || view === 'load') && (
        <div className="jyx2-frame w-full max-w-lg p-6">
          <div className="flex items-center justify-between border-b border-white/15 pb-3">
            <h2 className="jyx2-font text-2xl text-white">
              {view === 'save' ? '选择存档位（保存）' : '选择存档位（读取）'}
            </h2>
            <button onClick={() => setView('menu')} className="jyx2-btn px-4 py-1 text-base">
              返回
            </button>
          </div>
          <div className="mt-4 space-y-2.5">
            {slots.map((slotId, idx) => {
              const existing = saves.find((s) => s.slotId === slotId);
              return (
                <div
                  key={slotId}
                  className="jyx2-frame-sm flex items-center justify-between gap-4 px-4 py-2.5"
                >
                  <div className="flex items-center gap-5">
                    <span className="jyx2-font text-2xl text-[#FF9610]">
                      存档{['一', '二', '三'][idx] ?? idx + 1}
                    </span>
                    <div>
                      <div className="jyx2-font text-lg text-white">
                        {existing ? existing.label : '空档案'}
                      </div>
                      <div className="text-xs text-[#C8C8C8]">
                        {existing
                          ? `${existing.sceneName} · ${new Date(existing.savedAt).toLocaleString()}`
                          : '尚无存档'}
                      </div>
                    </div>
                  </div>
                  {view === 'save' ? (
                    <button
                      onClick={() => void saveToSlot(slotId)}
                      className="jyx2-btn px-4 py-1 text-base"
                    >
                      保存
                    </button>
                  ) : (
                    existing && (
                      <button
                        onClick={() => {
                          loadFromSave(existing);
                          onClose();
                        }}
                        className="jyx2-btn px-4 py-1 text-base"
                      >
                        载入
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === 'settings' && (
        <div className="jyx2-frame w-full max-w-md p-6">
          <div className="flex items-center justify-between border-b border-white/15 pb-3">
            <h2 className="jyx2-font text-2xl text-[#FF9610]">游戏设置</h2>
            <button onClick={() => setView('menu')} className="jyx2-btn px-4 py-1 text-base">
              返回
            </button>
          </div>
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="jyx2-font text-lg text-white">音频开关</span>
              <button
                onClick={toggleAudio}
                className="jyx2-btn flex items-center gap-1.5 px-4 py-1 text-base"
              >
                {audioMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                <span>{audioMuted ? '已静音' : '开启中'}</span>
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="jyx2-font text-lg text-white">画面品质</span>
              <div className="flex gap-1.5">
                {(
                  [
                    ['low', '低'],
                    ['medium', '中'],
                    ['high', '高'],
                    ['extreme', '极致'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    onClick={() => setGraphicsQuality(val)}
                    className={`px-3 py-1 text-base ${
                      graphicsQuality === val
                        ? 'jyx2-frame-active jyx2-font text-[#EFCB28]'
                        : 'jyx2-btn'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="jyx2-font whitespace-nowrap text-lg text-white">镜头视角</span>
                <div className="flex shrink-0 gap-1.5">
                  {(
                    [
                      ['topdown', '顶视角(远)'],
                      ['topdown_close', '顶视角(近)'],
                      ['follow', '跟随视角'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      onClick={() => setViewportMode(val)}
                      className={`whitespace-nowrap px-2.5 py-1 text-sm ${
                        viewportMode === val
                          ? 'jyx2-frame-active jyx2-font text-[#EFCB28]'
                          : 'jyx2-btn'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-1 text-right text-xs text-[#9e9483]">
                注：大地图固定视角；场景内按右键拖拽或 Q/E 旋转，滚轮缩放
              </p>
            </div>
            <div>
              <div className="jyx2-font mb-1 flex justify-between text-lg text-white">
                <span>背景音乐</span>
                <span className="text-[#FF9610]">{bgmVol}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={bgmVol}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setBgmVol(v);
                  audioEngine.setBgmVolume(v / 100);
                }}
                className="w-full accent-[#ff9610]"
              />
            </div>
            <div>
              <div className="jyx2-font mb-1 flex justify-between text-lg text-white">
                <span>动作音效</span>
                <span className="text-[#FF9610]">{sfxVol}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={sfxVol}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSfxVol(v);
                  audioEngine.setSfxVolume(v / 100);
                }}
                className="w-full accent-[#ff9610]"
              />
            </div>
          </div>
        </div>
      )}

      {view === 'console' && (
        <div className="jyx2-frame w-full max-w-md p-6">
          <div className="flex items-center justify-between border-b border-white/15 pb-3">
            <h2 className="jyx2-font text-2xl text-[#FF9610]">Jyx2 控制台</h2>
            <button onClick={() => setView('menu')} className="jyx2-btn px-4 py-1 text-base">
              返回
            </button>
          </div>
          <div className="mt-4 flex gap-2">
            <input
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleExecConsole();
              }}
              placeholder="tp 28 或 event lua:91"
              className="jyx2-frame-sm jyx2-font flex-1 bg-transparent px-3 py-1 text-lg text-white focus:outline-none"
            />
            <button onClick={() => void handleExecConsole()} className="jyx2-btn px-4 py-1 text-lg">
              执行
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 1:1 GameOver / TheEnd Panel
 * ========================================================================== */
export const EndingModal: React.FC = () => {
  const { ending, exitToTitle } = useGameStore();
  if (!ending) return null;

  const isDefeat = ending.title.includes('败') || ending.title.includes('死');
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/92 p-4">
      <div className="jyx2-frame flex w-full max-w-2xl flex-col items-center p-6 text-center">
        <img
          src={getJyx2UiUrl(isDefeat ? 'Jyx2UI/gameoverImage.png' : 'Jyx2UI/theend.png')}
          alt={ending.title}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
          className="max-h-56 w-auto object-contain"
        />
        <h2 className="jyx2-font-lishu mt-4 text-4xl text-[#FF9610]">{ending.title}</h2>
        <p className="jyx2-font mt-3 text-lg leading-relaxed text-white">{ending.summary}</p>
        <div className="mt-6 flex justify-center gap-4">
          <button
            onClick={() => ending.resolve()}
            className="jyx2-btn px-6 py-2 text-xl"
            style={{ color: '#FFFFFF' }}
          >
            继续江湖
          </button>
          <button
            onClick={() => {
              ending.resolve();
              exitToTitle();
            }}
            className="jyx2-btn px-6 py-2 text-xl"
          >
            回到主菜单
          </button>
        </div>
      </div>
    </div>
  );
};
