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

const TALK_PAGE_CHARS = 156;

function paginateDialogueText(raw: string, maxChars = TALK_PAGE_CHARS): string[] {
  if (!raw || raw.length <= maxChars) return [raw];
  const pages: string[] = [];
  let cursor = 0;
  while (cursor < raw.length) {
    let end = Math.min(raw.length, cursor + maxChars);
    if (end < raw.length) {
      // Avoid splitting inside <color=...>...</color> tag or mid-sentence
      const lastOpenTag = raw.lastIndexOf('<color=', end);
      const lastCloseTag = raw.lastIndexOf('</color>', end);
      if (lastOpenTag > lastCloseTag) {
        const tagEnd = raw.indexOf('</color>', lastOpenTag);
        if (tagEnd >= 0 && tagEnd + 8 - cursor <= maxChars + 40) {
          end = tagEnd + 8;
        } else if (lastOpenTag > cursor + 20) {
          end = lastOpenTag;
        }
      } else {
        const punct = Math.max(
          raw.lastIndexOf('。', end),
          raw.lastIndexOf('！', end),
          raw.lastIndexOf('？', end),
          raw.lastIndexOf('\n', end)
        );
        if (punct > cursor + maxChars * 0.45) {
          end = punct + 1;
        }
      }
    }
    pages.push(raw.slice(cursor, end));
    cursor = end;
  }
  return pages.length > 0 ? pages : [raw];
}

/* ============================================================================
 * 1:1 ChatUIPanel.prefab
 * ========================================================================== */
export const DialogueModal: React.FC = () => {
  const { dialogue, activeMod } = useGameStore();
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const [focusIdx, setFocusIdx] = useState(0);
  const [pageIdx, setPageIdx] = useState(0);

  const pages =
    dialogue && (dialogue.kind === 'talk' || dialogue.kind === 'message')
      ? paginateDialogueText(dialogue.text)
      : [''];
  const activePageText = pages[Math.min(pageIdx, pages.length - 1)] ?? '';

  useEffect(() => {
    setFocusIdx(0);
    setPageIdx(0);
  }, [dialogue]);

  const handleAdvance = () => {
    if (!dialogue || (dialogue.kind !== 'talk' && dialogue.kind !== 'message')) return;
    if (pageIdx < pages.length - 1) {
      setPageIdx((p) => p + 1);
      return;
    }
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
  }, [dialogue, focusIdx, pageIdx, pages.length]);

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
            <div className="jyx2-frame relative min-h-[144px] w-full px-8 py-4 sm:min-h-[168px]">
              <p className="jyx2-font min-h-[4.5rem] text-xl leading-relaxed text-white sm:text-2xl">
                {renderRichWuxiaText(activePageText)}
              </p>
              {pages.length > 1 && (
                <div className="jyx2-font mt-1 text-right text-sm text-[#FF9610]">
                  ({pageIdx + 1}/{pages.length}) ▼
                </div>
              )}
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
              {renderRichWuxiaText(activePageText)}
            </p>
            <div className="jyx2-font mt-2 text-sm text-[#FF9610]">
              {pageIdx < pages.length - 1
                ? `点击或按空格继续 (${pageIdx + 1}/${pages.length})`
                : '点击或按空格继续'}
            </div>
          </div>
        </div>
      )}

      {(dialogue.kind === 'yesno' || dialogue.kind === 'choice') && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/55 p-4">
          <div className="jyx2-frame w-full max-w-xl px-6 py-5">
            {dialogue.speakerName && (
              <div className="mb-3 flex items-center gap-3 border-b border-white/15 pb-2.5">
                {dialogue.portraitId && (
                  <img
                    src={getPortraitUrl(dialogue.portraitId, dialogue.speakerName, headPrefix)}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                        dialogue.portraitId!,
                        dialogue.speakerName
                      );
                    }}
                    alt={dialogue.speakerName}
                    className="h-14 w-14 shrink-0 border border-white/20 bg-black object-cover"
                  />
                )}
                <div className="jyx2-font text-2xl text-[#FF9610]">{dialogue.speakerName}</div>
              </div>
            )}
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
  const [confirmLeaveIdx, setConfirmLeaveIdx] = useState<number | null>(null);

  const partyLen = runtime?.party.length ?? 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmLeaveIdx !== null) {
          e.stopPropagation();
          setConfirmLeaveIdx(null);
        } else if (equipPickKind) {
          e.stopPropagation();
          setEquipPickKind(null);
        } else if (actionTargetMode !== 'none') {
          e.stopPropagation();
          setActionTargetMode('none');
        }
        return;
      }
      if (!equipPickKind && confirmLeaveIdx === null && partyLen > 1) {
        const k = e.key.toLowerCase();
        if (k === 'q') {
          e.preventDefault();
          setSelectedIdx((i) => (i - 1 + partyLen) % partyLen);
        } else if (k === 'e') {
          e.preventDefault();
          setSelectedIdx((i) => (i + 1) % partyLen);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [equipPickKind, actionTargetMode, confirmLeaveIdx, partyLen]);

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
                生命：
                <span style={{ color: role.hp / Math.max(1, eff.maxHp) <= 0.3 ? '#EF4444' : '#FD726F' }}>
                  {role.hp}
                </span>
                /<span style={{ color: '#4ade80' }}>{eff.maxHp}</span>
                {role.hurt > 0 && <span className="ml-2 text-red-400">(内伤 {role.hurt})</span>}
              </div>
              <div>
                内力：
                <span
                  style={{
                    color:
                      role.mpType === 'yin'
                        ? '#C084FC'
                        : role.mpType === 'yang'
                          ? '#FACC15'
                          : '#FFFFFF',
                  }}
                >
                  {role.mp}/{eff.maxMp}
                </span>{' '}
                ({role.mpType === 'yin' ? '阴性' : role.mpType === 'yang' ? '阳性' : '调和'})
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
                    onClick={() => setConfirmLeaveIdx(selectedIdx)}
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

      {confirmLeaveIdx !== null && (
        <div
          onClick={() => setConfirmLeaveIdx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jyx2-frame flex w-full max-w-sm flex-col items-center gap-5 px-6 py-6 text-center"
          >
            <div className="jyx2-font text-2xl text-white">
              确定让【{runtime.party[confirmLeaveIdx]?.name ?? '队员'}】暂时离队？
            </div>
            <div className="flex gap-4">
              <button
                onClick={() => {
                  const idxToLeave = confirmLeaveIdx;
                  setConfirmLeaveIdx(null);
                  setSelectedIdx(0);
                  onClose();
                  void leavePartyMember(idxToLeave);
                }}
                className="jyx2-btn px-7 py-1.5 text-xl"
              >
                确定
              </button>
              <button
                onClick={() => setConfirmLeaveIdx(null)}
                className="jyx2-btn px-7 py-1.5 text-xl"
                style={{ color: '#FFFFFF' }}
              >
                取消
              </button>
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
const BAG_TABS: BagTab[] = ['all', 'quest', 'consumable', 'equip', 'manual', 'hidden'];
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

export const BagModal: React.FC<{
  onClose: () => void;
  onSelectForEvent?: (itemId: string) => void;
}> = ({ onClose, onSelectForEvent }) => {
  const { runtime, activeMod, useOrEquipInventoryItem } = useGameStore();
  const [targetIdx, setTargetIdx] = useState(0);
  const [tab, setTab] = useState<BagTab>(onSelectForEvent ? 'quest' : 'all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'q') {
        e.preventDefault();
        setTab((cur) => {
          const idx = BAG_TABS.indexOf(cur);
          return BAG_TABS[(idx - 1 + BAG_TABS.length) % BAG_TABS.length];
        });
      } else if (k === 'e') {
        e.preventDefault();
        setTab((cur) => {
          const idx = BAG_TABS.indexOf(cur);
          return BAG_TABS[(idx + 1) % BAG_TABS.length];
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
  const activeOwnerId = activeItem ? runtime.itemOwners[activeItem.id] : undefined;
  const activeOwnerName = activeOwnerId
    ? runtime.party.find((p) => p.characterId === activeOwnerId)?.name ??
      activeMod.characters.find((c) => c.id === activeOwnerId)?.name ??
      `角色${activeOwnerId}`
    : null;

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
                {activeOwnerName && (
                  <div className="text-sm text-[#65FF12]">使用人：{activeOwnerName}</div>
                )}
                <div className="text-base leading-relaxed text-white">
                  {activeItem.description || '江湖器物'}
                </div>
                <div className="mt-2 space-y-1 text-base text-[#FF9610]">
                  {activeItem.hpRestore > 0 && <div>生命恢复：+{activeItem.hpRestore}</div>}
                  {activeItem.mpRestore > 0 && <div>内力恢复：+{activeItem.mpRestore}</div>}
                  {activeItem.tiliRestore > 0 && <div>体力恢复：+{activeItem.tiliRestore}</div>}
                  {activeItem.hurtRestore > 0 && <div>治疗内伤：-{activeItem.hurtRestore}</div>}
                  {activeItem.poisonRestore > 0 && <div>解毒能力：-{activeItem.poisonRestore}</div>}
                  {activeItem.maxHp !== 0 && <div>生命上限：+{activeItem.maxHp}</div>}
                  {activeItem.maxMp !== 0 && <div>内力上限：+{activeItem.maxMp}</div>}
                  {activeItem.attack !== 0 && <div>攻击加成：+{activeItem.attack}</div>}
                  {activeItem.defence !== 0 && <div>防御加成：+{activeItem.defence}</div>}
                  {activeItem.qinggong !== 0 && <div>轻功加成：+{activeItem.qinggong}</div>}
                  {activeItem.poisonAttack > 0 && <div>攻击带毒：+{activeItem.poisonAttack}</div>}
                  {activeItem.teachesSkillId && (
                    <div className="text-[#FFDB00]">
                      习得：{activeMod.skills.find((s) => s.id === activeItem.teachesSkillId)?.name}
                    </div>
                  )}
                  {activeItem.type === 'manual' && activeItem.needMpType !== 'harmony' && (
                    <div className="text-sky-300">
                      内力需求：{activeItem.needMpType === 'yin' ? '阴性内力' : '阳性内力'}
                    </div>
                  )}
                  {activeItem.needCastration && (
                    <div className="text-red-400">修炼条件：需自宫方可习练</div>
                  )}
                  {activeItem.conditions &&
                    Object.entries(activeItem.conditions).map(([sk, req]) => (
                      <div key={sk} className="text-amber-300">
                        条件：{COND_STAT_LABELS[sk] ?? sk} {req >= 0 ? `≥ ${req}` : `≤ ${-req}`}
                      </div>
                    ))}
                  {activeItem.makeItems && activeItem.makeItems.length > 0 && (
                    <div className="text-emerald-300">
                      可炼制：
                      {activeItem.makeItems
                        .map((mk) => `${itemsById.get(mk.itemId)?.name ?? mk.itemId}×${mk.count}`)
                        .join('、')}
                      {activeItem.expForMakeItem ? `（需经验 ${activeItem.expForMakeItem}）` : ''}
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
  const getRemainingStock = (entry: (typeof shop.items)[number]) => {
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
  const canAfford = Boolean(selectedEntry && selectedRemaining > 0 && runtime.silver >= totalCost);

  const handleBuySelected = () => {
    if (!selectedEntry || !canAfford) return;
    buyShopItem(shop.id, selectedEntry.itemId, qty);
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
                {selectedEntry && (
                  <div
                    className={`mt-4 text-lg ${
                      canAfford ? 'text-[#FFDB00]' : 'text-red-400'
                    }`}
                  >
                    总价：{totalCost} 两
                    {selectedRemaining <= 0 && '（已售罄）'}
                  </div>
                )}
              </>
            ) : null}
          </div>

          <div className="jyx2-frame grid flex-1 grid-cols-1 content-start gap-2.5 overflow-y-auto p-4 sm:grid-cols-2">
            {shop.items.map((entry) => {
              const item = itemsById.get(entry.itemId);
              if (!item) return null;
              const isSel = selectedEntry?.itemId === entry.itemId;
              const rem = getRemainingStock(entry);
              const q = Number.isFinite(rem)
                ? Math.max(1, Math.min(qtyMap[entry.itemId] ?? 1, Math.max(1, rem)))
                : (qtyMap[entry.itemId] ?? 1);
              return (
                <div
                  key={entry.itemId}
                  onClick={() => setSelectedId(entry.itemId)}
                  className={`flex cursor-pointer items-center justify-between gap-2 p-2.5 ${
                    isSel ? 'jyx2-frame-active' : 'jyx2-frame-sm'
                  } ${rem <= 0 ? 'opacity-50' : ''}`}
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
                      <div className="text-sm text-[#FFDB00]">
                        单价：{entry.price}
                        {entry.stock >= 0 && (
                          <span className="ml-2 text-xs text-stone-300">余:{rem}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      disabled={rem <= 0}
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
                      disabled={rem <= 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        const maxQ = Number.isFinite(rem) ? Math.max(1, rem) : 99;
                        setQtyMap((m) => ({ ...m, [entry.itemId]: Math.min(maxQ, q + 1) }));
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
              disabled={!canAfford}
              onClick={handleBuySelected}
              className={`jyx2-btn px-6 py-2.5 text-2xl tracking-widest ${
                !canAfford ? 'opacity-45' : ''
              }`}
              style={{ color: canAfford ? '#EFCB28' : '#EF4444' }}
            >
              {selectedRemaining <= 0 ? '售 罄' : '购 买'}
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
    visualStyle,
    frameRateMode,
    drsEnabled,
    showPerfHud,
    viewportMode,
    toggleAudio,
    setGraphicsQuality,
    setVisualStyle,
    setFrameRateMode,
    setDrsEnabled,
    setShowPerfHud,
    setViewportMode,
    saveToSlot,
    loadFromSave,
    exitToTitle,
    runDebugCommand,
  } = useGameStore();
  const [view, setView] = useState<'menu' | 'save' | 'load' | 'settings' | 'console'>('menu');
  const [confirmExit, setConfirmExit] = useState(false);
  const [bgmVol, setBgmVol] = useState(() => Math.round(audioEngine.getBgmVolume() * 100));
  const [sfxVol, setSfxVol] = useState(() => Math.round(audioEngine.getSfxVolume() * 100));
  const [cmdInput, setCmdInput] = useState('');
  const slots = ['slot_1', 'slot_2', 'slot_3'];

  useEffect(() => {
    if (view === 'menu' && !confirmExit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (confirmExit) setConfirmExit(false);
        else setView('menu');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [view, confirmExit]);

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
            { label: '回到主菜单', onClick: () => setConfirmExit(true) },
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

      {confirmExit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="jyx2-frame flex w-full max-w-sm flex-col items-center gap-5 px-6 py-6 text-center">
            <div className="jyx2-font text-2xl text-white">未保存的进度将会丢失，确定回到主菜单？</div>
            <div className="flex gap-4">
              <button
                onClick={() => {
                  setConfirmExit(false);
                  exitToTitle();
                }}
                className="jyx2-btn px-7 py-1.5 text-xl"
              >
                确定
              </button>
              <button
                onClick={() => setConfirmExit(false)}
                className="jyx2-btn px-7 py-1.5 text-xl"
                style={{ color: '#FFFFFF' }}
              >
                取消
              </button>
            </div>
          </div>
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
        <div className="jyx2-frame max-h-[88vh] w-full max-w-lg overflow-y-auto overflow-x-hidden p-5">
          <div className="flex items-center justify-between border-b border-white/15 pb-2.5">
            <h2 className="jyx2-font text-2xl text-[#FF9610]">游戏设置</h2>
            <button onClick={() => setView('menu')} className="jyx2-btn px-4 py-1 text-base">
              返回
            </button>
          </div>
          <div className="mt-3.5 space-y-2.5">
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
            <div className="flex items-center justify-between gap-2">
              <span className="jyx2-font text-lg text-white">画面风格</span>
              <div className="flex gap-1.5">
                {(
                  [
                    ['nextgen_aa', '次世代 AA'],
                    ['classic', '经典复刻'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    onClick={() => setVisualStyle(val)}
                    className={`px-3 py-1 text-sm ${
                      visualStyle === val
                        ? 'jyx2-frame-active jyx2-font text-[#EFCB28]'
                        : 'jyx2-btn'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="jyx2-font text-lg text-white">帧率模式</span>
              <div className="flex gap-1.5">
                {(
                  [
                    ['steady60', '60fps 稳帧'],
                    ['high_refresh', '高刷极速 90+'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    onClick={() => setFrameRateMode(val)}
                    className={`px-3 py-1 text-sm ${
                      frameRateMode === val
                        ? 'jyx2-frame-active jyx2-font text-[#EFCB28]'
                        : 'jyx2-btn'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="jyx2-font text-lg text-white">动态分辨率 / 监控</span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setDrsEnabled(!drsEnabled)}
                  className={`px-2.5 py-1 text-xs ${
                    drsEnabled ? 'jyx2-frame-active jyx2-font text-[#EFCB28]' : 'jyx2-btn'
                  }`}
                >
                  DRS {drsEnabled ? '开' : '关'}
                </button>
                <button
                  onClick={() => setShowPerfHud(!showPerfHud)}
                  className={`px-2.5 py-1 text-xs ${
                    showPerfHud ? 'jyx2-frame-active jyx2-font text-[#EFCB28]' : 'jyx2-btn'
                  }`}
                >
                  帧率浮层 {showPerfHud ? '显' : '隐'}
                </button>
              </div>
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
 * 1:1 GameOver / TheEnd Panel + Confirmation & Battle Select Modals
 * ========================================================================== */
export const EndingModal: React.FC = () => {
  const { ending, runtime, exitToTitle } = useGameStore();
  const [creditsDone, setCreditsDone] = useState(false);
  const [fastForward, setFastForward] = useState(false);

  useEffect(() => {
    if (!ending) {
      setCreditsDone(false);
      setFastForward(false);
      return;
    }
    const timer = window.setTimeout(() => setCreditsDone(true), fastForward ? 1800 : 5200);
    return () => window.clearTimeout(timer);
  }, [ending, fastForward]);

  if (!ending) return null;

  const isDefeat = ending.title.includes('败') || ending.title.includes('死');
  const lead = runtime?.party[0];
  return (
    <div
      onClick={() => {
        if (!creditsDone) setFastForward(true);
      }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/94 p-4"
    >
      <div className="jyx2-frame flex w-full max-w-2xl flex-col items-center p-6 text-center">
        <img
          src={getJyx2UiUrl(isDefeat ? 'Jyx2UI/gameoverImage.png' : 'Jyx2UI/theend.png')}
          alt={ending.title}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
          className="max-h-52 w-auto object-contain"
        />
        <h2 className="jyx2-font-lishu mt-4 text-4xl text-[#FF9610]">{ending.title}</h2>
        <div className="mt-4 max-h-48 w-full overflow-hidden border-y border-white/15 py-3">
          <p className="jyx2-font text-lg leading-relaxed text-white">{ending.summary}</p>
          {lead && (
            <div className="jyx2-font mt-3 text-base text-[#FFDB00]">
              少侠【{lead.name}】· {lead.level}级 · 声望 {lead.shengwang} · 道德 {lead.pinde} · 同行 {runtime?.party.length ?? 1} 人
            </div>
          )}
          <div className="jyx2-font mt-3 text-sm text-stone-400">
            十四天书：飞雪连天射白鹿，笑书神侠倚碧鸳 · 侠客传奇，永志难忘
          </div>
        </div>
        {!creditsDone && !fastForward && (
          <div className="jyx2-font mt-3 text-xs text-stone-400">终章落幕中… 点击加速显示选项</div>
        )}
        {(creditsDone || fastForward) && (
          <div className="mt-5 flex justify-center gap-4">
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
        )}
      </div>
    </div>
  );
};

export const GameOverModal: React.FC = () => {
  const { gameOver, saves, loadFromSave, exitToTitle } = useGameStore();
  const [showLoads, setShowLoads] = useState(false);
  if (!gameOver) return null;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/95 p-4">
      <div className="jyx2-frame flex w-full max-w-xl flex-col items-center p-6 text-center">
        <img
          src={getJyx2UiUrl('Jyx2UI/gameoverImage.png')}
          alt="胜败乃兵家常事"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
          className="max-h-52 w-auto object-contain"
        />
        <h2 className="jyx2-font-lishu mt-4 text-4xl text-red-400">侠客陨落</h2>
        <p className="jyx2-font mt-2 text-lg text-stone-200">
          胜败乃兵家常事，请大侠重新来过！
        </p>

        {showLoads && (
          <div className="mt-4 max-h-48 w-full space-y-2 overflow-y-auto text-left">
            {saves.length === 0 ? (
              <div className="jyx2-font py-4 text-center text-stone-400">尚无可用存档</div>
            ) : (
              saves.map((sv) => (
                <div
                  key={sv.slotId}
                  className="jyx2-frame-sm flex items-center justify-between px-3 py-2"
                >
                  <div className="jyx2-font text-sm text-white">
                    {sv.label} · {sv.sceneName}
                  </div>
                  <button
                    onClick={() => {
                      setShowLoads(false);
                      loadFromSave(sv);
                    }}
                    className="jyx2-btn px-4 py-1 text-sm"
                  >
                    读取
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <div className="mt-6 flex gap-4">
          <button
            onClick={() => setShowLoads((v) => !v)}
            className="jyx2-btn px-6 py-2 text-xl"
            style={{ color: '#FFFFFF' }}
          >
            读取存档
          </button>
          <button
            onClick={() => {
              setShowLoads(false);
              exitToTitle();
            }}
            className="jyx2-btn px-6 py-2 text-xl"
          >
            返回标题
          </button>
        </div>
      </div>
    </div>
  );
};

export const BattleSelectRoleModal: React.FC = () => {
  const { pendingBattleSelect, runtime, activeMod, resolveBattlePartySelect } = useGameStore();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!pendingBattleSelect || !runtime) {
      setSelectedIds([]);
      return;
    }
    const init = [...pendingBattleSelect.requiredIds];
    for (const member of runtime.party) {
      if (init.length >= pendingBattleSelect.maxSize) break;
      if (!init.includes(member.characterId)) {
        init.push(member.characterId);
      }
    }
    setSelectedIds(init);
  }, [pendingBattleSelect, runtime]);

  if (!pendingBattleSelect || !runtime) return null;
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const reqSet = new Set(pendingBattleSelect.requiredIds);

  const toggle = (cid: string) => {
    if (reqSet.has(cid)) return;
    setSelectedIds((prev) => {
      if (prev.includes(cid)) return prev.filter((id) => id !== cid);
      if (prev.length >= pendingBattleSelect.maxSize) return prev;
      return [...prev, cid];
    });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4">
      <div className="jyx2-frame flex w-full max-w-2xl flex-col gap-4 p-6">
        <div className="flex items-center justify-between border-b border-white/15 pb-3">
          <h2 className="jyx2-font text-2xl text-[#FF9610]">
            选择出战人员 · {pendingBattleSelect.battleDef.name}
          </h2>
          <span className="jyx2-font text-lg text-[#FFDB00]">
            已选 {selectedIds.length} / {pendingBattleSelect.maxSize} 人
          </span>
        </div>

        <div className="grid max-h-80 grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2">
          {runtime.party.map((member) => {
            const isReq = reqSet.has(member.characterId);
            const checked = selectedIds.includes(member.characterId);
            return (
              <button
                key={member.characterId}
                onClick={() => toggle(member.characterId)}
                className={`flex items-center gap-3 px-3 py-2 text-left transition ${
                  checked ? 'jyx2-frame-active' : 'jyx2-frame-sm opacity-75'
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
                  className="h-14 w-14 shrink-0 border border-white/20 bg-black object-cover"
                />
                <div className="jyx2-font min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-lg text-white">{member.name}</span>
                    <span className="text-xs text-[#FFDB00]">
                      {isReq ? '必选' : checked ? '已出战' : '待命'}
                    </span>
                  </div>
                  <div className="text-xs text-stone-300">
                    Lv.{member.level} · HP {member.hp}/{member.maxHp} · 内力 {member.mp}/{member.maxMp}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex justify-end gap-3">
          <button
            onClick={() => resolveBattlePartySelect(null)}
            className="jyx2-btn px-6 py-1.5 text-xl"
            style={{ color: '#FFFFFF' }}
          >
            撤回
          </button>
          <button
            disabled={selectedIds.length === 0}
            onClick={() => resolveBattlePartySelect(selectedIds)}
            className="jyx2-btn px-7 py-1.5 text-xl"
          >
            开始战斗
          </button>
        </div>
      </div>
    </div>
  );
};

export const OwnerTransferConfirmModal: React.FC = () => {
  const {
    pendingOwnerTransfer,
    runtime,
    activeMod,
    confirmOwnerTransfer,
    cancelOwnerTransfer,
  } = useGameStore();
  if (!pendingOwnerTransfer || !runtime) return null;
  const item = activeMod.items.find((i) => i.id === pendingOwnerTransfer.itemId);
  const nextRole = runtime.party[pendingOwnerTransfer.roleIndex];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/78 p-4">
      <div className="jyx2-frame flex w-full max-w-md flex-col items-center gap-5 px-6 py-6 text-center">
        <div className="jyx2-font text-xl leading-relaxed text-white">
          【{item?.name ?? '物品'}】目前由 <span className="text-[#FF9610]">{pendingOwnerTransfer.currentOwnerName}</span> 持有修炼/装备，
          是否将其卸下并转交 <span className="text-[#EFCB28]">{nextRole?.name ?? '该角色'}</span>？
        </div>
        <div className="flex gap-4">
          <button onClick={confirmOwnerTransfer} className="jyx2-btn px-7 py-1.5 text-xl">
            确定
          </button>
          <button
            onClick={cancelOwnerTransfer}
            className="jyx2-btn px-7 py-1.5 text-xl"
            style={{ color: '#FFFFFF' }}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
};

export const CastrationConfirmModal: React.FC = () => {
  const { pendingCastration, activeMod, confirmCastrateAndUse, cancelCastration } =
    useGameStore();
  if (!pendingCastration) return null;
  const item = activeMod.items.find((i) => i.id === pendingCastration.itemId);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/82 p-4">
      <div className="jyx2-frame flex w-full max-w-md flex-col items-center gap-5 px-6 py-6 text-center">
        <div className="jyx2-font text-2xl text-red-400">
          欲练【{item?.name ?? '此神功'}】，必先自宫！
        </div>
        <p className="jyx2-font text-lg text-white">
          挥刀自宫后方可修炼绝世武学，此决定无法挽回，是否确定？
        </p>
        <div className="flex gap-4">
          <button
            onClick={confirmCastrateAndUse}
            className="jyx2-btn px-7 py-1.5 text-xl text-red-300"
          >
            是（挥刀自宫）
          </button>
          <button
            onClick={cancelCastration}
            className="jyx2-btn px-7 py-1.5 text-xl"
            style={{ color: '#FFFFFF' }}
          >
            否（取消）
          </button>
        </div>
      </div>
    </div>
  );
};
