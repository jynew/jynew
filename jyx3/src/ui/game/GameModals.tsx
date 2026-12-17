import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { audioEngine } from '../../assets/audioEngine';
import {
  getFallbackItemIconUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getJyx2UiUrl,
  getPortraitUrl,
} from '../../assets/jyx2Assets';
import {
  toLuaArray,
  type RolePanelExtraAction,
  type RolePanelExtraData,
  type RolePanelExtraTab,
  type ShopConfigExtension,
} from '../../core/extensions/coreHookTypes';
import { buildItemMap, expNeededForLevel, getEffectiveStats } from '../../core/rpg/roleLogic';
import {
  filterSavesForMod,
  findModSaveSlot,
  formatSaveSlotTitle,
} from '../../core/save/saveIsolation';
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
        <div className="fixed inset-0 z-40 flex items-end justify-end">
          <div className="flex w-full items-end">
            {dialogue.portraitId && dialogue.speakerId !== activeMod.protagonistId && dialogue.speakerId !== '0' && (
              <div className="relative h-48 w-48 shrink-0 overflow-hidden sm:h-64 sm:w-64">
                <img
                  src={getPortraitUrl(dialogue.portraitId, dialogue.speakerName ?? '', headPrefix)}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                      dialogue.portraitId!,
                      dialogue.speakerName ?? ''
                    );
                  }}
                  alt={dialogue.speakerName ?? ''}
                  className="h-full w-full bg-black object-cover p-2"
                />
                <div className="jyx2-frame-outline pointer-events-none absolute inset-0" />
              </div>
            )}

            <div className="flex min-w-0 flex-1 flex-col">
              {/* 1:1 ChatUIPanel SelectionPanel docked above the dialogue box */}
              <div className="mb-2 flex flex-col items-end gap-1.5 pr-4">
                {dialogue.kind === 'yesno' ? (
                  <>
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
                  </>
                ) : (
                  dialogue.options.map((opt, idx) => (
                    <button
                      key={`${opt}_${idx}`}
                      onMouseEnter={() => setFocusIdx(idx)}
                      onClick={() => dialogue.resolve(idx)}
                      className={`jyx2-font min-w-[260px] max-w-xl px-6 py-2 text-center text-xl text-white sm:text-2xl ${
                        focusIdx === idx ? 'jyx2-frame-active text-[#EFCB28]' : 'jyx2-selection'
                      }`}
                    >
                      {opt}
                    </button>
                  ))
                )}
              </div>

              {dialogue.speakerName && (
                <div
                  className={`flex ${
                    dialogue.speakerId === activeMod.protagonistId || dialogue.speakerId === '0'
                      ? 'justify-end'
                      : 'justify-start'
                  }`}
                >
                  <div className="jyx2-frame-sm jyx2-font min-w-[190px] px-6 py-1 text-center text-2xl text-white">
                    {dialogue.speakerName}
                  </div>
                </div>
              )}

              <div className="jyx2-frame relative min-h-[144px] w-full px-8 py-4 sm:min-h-[168px]">
                <p className="jyx2-font min-h-[4.5rem] text-xl leading-relaxed text-white sm:text-2xl">
                  {renderRichWuxiaText(dialogue.prompt)}
                </p>
              </div>
            </div>

            {dialogue.portraitId && (dialogue.speakerId === activeMod.protagonistId || dialogue.speakerId === '0') && (
              <div className="relative h-48 w-48 shrink-0 overflow-hidden sm:h-64 sm:w-64">
                <img
                  src={getPortraitUrl(dialogue.portraitId, dialogue.speakerName ?? '', headPrefix)}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                      dialogue.portraitId!,
                      dialogue.speakerName ?? ''
                    );
                  }}
                  alt={dialogue.speakerName ?? ''}
                  className="h-full w-full bg-black object-cover p-2"
                />
                <div className="jyx2-frame-outline pointer-events-none absolute inset-0" />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

/* ============================================================================
 * 1:1 SelectRolePanel.prefab (Single-Role Picker for Bag Use & Team Heal/Depoison)
 * ========================================================================== */
export const SelectRolePickerModal: React.FC<{
  title: string;
  isDefaultSelect?: boolean;
  onConfirm: (roleIndex: number) => void;
  onCancel: () => void;
}> = ({ title, isDefaultSelect = true, onConfirm, onCancel }) => {
  const { runtime, activeMod } = useGameStore();
  const [selectedIdx, setSelectedIdx] = useState<number | null>(() =>
    isDefaultSelect && (runtime?.party.length ?? 0) > 0 ? 0 : null
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if ((e.key === ' ' || e.key === 'Enter') && selectedIdx !== null) {
        e.preventDefault();
        e.stopPropagation();
        onConfirm(selectedIdx);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedIdx, onConfirm, onCancel]);

  if (!runtime) return null;
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const itemsById = buildItemMap(activeMod);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/82 p-4">
      <div className="jyx2-frame flex w-full max-w-4xl flex-col gap-4 p-6">
        <div className="border-b border-white/15 pb-3">
          <h2 className="jyx2-font text-2xl text-[#FF9610]">{title}</h2>
        </div>

        <div className="flex flex-col gap-4 md:flex-row">
          <div className="grid max-h-[55vh] flex-1 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {runtime.party.map((member, idx) => {
              const eff = getEffectiveStats(member, itemsById);
              const checked = selectedIdx === idx;
              return (
                <button
                  key={`${member.characterId}_${idx}`}
                  onClick={() => setSelectedIdx(idx)}
                  className={`flex items-center gap-3 px-3 py-2 text-left transition ${
                    checked ? 'jyx2-role-card-on' : 'jyx2-role-card hover:brightness-110'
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
                    className="h-16 w-16 shrink-0 border border-white/20 bg-black object-cover"
                  />
                  <div className="jyx2-font min-w-0 flex-1 text-sm text-white">
                    <div className="flex items-center justify-between">
                      <span className="truncate text-lg text-[#FFDB00]">{member.name}</span>
                      <span className="text-xs text-[#FF9610]">Lv.{member.level}</span>
                    </div>
                    <div>体力 {member.tili}/100</div>
                    <div>
                      生命 <span className="text-orange-300">{member.hp}</span>/
                      <span className="text-green-400">{eff.maxHp}</span>
                      {member.hurt > 0 && (
                        <span className="ml-1.5 text-xs text-red-400">内伤{member.hurt}</span>
                      )}
                    </div>
                    <div>
                      内力 {member.mp}/{eff.maxMp}
                      {member.poison > 0 && (
                        <span className="ml-1.5 text-xs text-emerald-300">毒{member.poison}</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-row justify-end gap-3 md:w-36 md:flex-col md:justify-start">
            <button
              disabled={selectedIdx === null}
              onClick={() => selectedIdx !== null && onConfirm(selectedIdx)}
              className={`jyx2-btn px-6 py-2 text-xl tracking-widest ${
                selectedIdx === null ? 'opacity-45' : ''
              }`}
            >
              确认
            </button>
            <button
              onClick={onCancel}
              className="jyx2-btn px-6 py-2 text-xl tracking-widest"
              style={{ color: '#FFFFFF' }}
            >
              取消
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 1:1 XiakeUIPanel.prefab
 * ========================================================================== */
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmLeaveIdx !== null) {
          e.preventDefault();
          e.stopPropagation();
          setConfirmLeaveIdx(null);
        } else if (equipPickKind) {
          e.preventDefault();
          e.stopPropagation();
          setEquipPickKind(null);
        } else if (rolePickerMode !== 'none') {
          e.preventDefault();
          e.stopPropagation();
          setRolePickerMode('none');
        }
        return;
      }
      if (!equipPickKind && rolePickerMode === 'none' && confirmLeaveIdx === null && partyLen > 1) {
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
  }, [equipPickKind, rolePickerMode, confirmLeaveIdx, partyLen]);

  if (!runtime) return null;

  const role = runtime.party[selectedIdx] ?? runtime.party[0];
  if (!role) return null;
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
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
    ? extraTabs.find((t) => t.id === activeExtraTabId) ?? null
    : null;
  const weapon = role.weaponId ? itemsById.get(role.weaponId) : undefined;
  const armor = role.armorId ? itemsById.get(role.armorId) : undefined;
  const manual = role.xiulianItemId ? itemsById.get(role.xiulianItemId) : undefined;
  const canHeal = role.heal >= 20 && role.tili >= 50;
  const canDepoison = role.dePoison >= 20 && role.tili >= 10;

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
                  onClick={() => setSelectedIdx(idx)}
                  className={`flex shrink-0 items-center gap-3 px-3 py-2 text-left transition ${
                    isSelected ? 'jyx2-role-card-on' : 'jyx2-role-card hover:brightness-110'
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
              <div>
                等级 {role.level}　经验 {role.exp}/{expNeededForLevel(role.level, role, modExtensionRuntime)}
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
              {extraLines.length > 0 && (
                <div className="mt-2 space-y-0.5 border-t border-white/15 pt-1.5 text-base text-amber-200">
                  {extraLines.map((line, i) => (
                    <div key={i}>{renderRichWuxiaText(String(line))}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Col 3: SkillText + Optional MOD Extra Tabs + Action Buttons */}
            <div className="flex shrink-0 flex-col justify-between gap-3 md:w-64">
              <div>
                {extraTabs.length > 0 ? (
                  <div className="mb-2 flex flex-wrap gap-1 border-b border-white/15 pb-1.5">
                    <button
                      onClick={() => setActiveExtraTabId(null)}
                      className={`jyx2-font px-2 py-0.5 text-sm ${
                        !activeExtraTab ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn text-stone-200'
                      }`}
                    >
                      武功({role.skills.length}
                      {rolePanelExtra?.maxSkillCount ? `/${rolePanelExtra.maxSkillCount}` : ''})
                    </button>
                    {extraTabs.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setActiveExtraTabId(t.id)}
                        className={`jyx2-font px-2 py-0.5 text-sm ${
                          activeExtraTab?.id === t.id
                            ? 'jyx2-frame-active text-[#FFDB00]'
                            : 'jyx2-btn text-stone-200'
                        }`}
                      >
                        {t.title}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="jyx2-font mb-2 border-b border-white/15 pb-1 text-xl text-[#FF9610]">
                    已习武功（{role.skills.length}
                    {rolePanelExtra?.maxSkillCount ? `/${rolePanelExtra.maxSkillCount}` : ''}）
                  </div>
                )}
                {activeExtraTab ? (
                  <div className="jyx2-font max-h-52 space-y-1.5 overflow-y-auto text-sm leading-relaxed text-amber-100">
                    {toLuaArray<string>(activeExtraTab.lines).map((ln, i) => (
                      <div key={i}>{renderRichWuxiaText(String(ln))}</div>
                    ))}
                  </div>
                ) : (
                  <div className="jyx2-font max-h-52 space-y-1.5 overflow-y-auto text-lg text-white">
                    {role.skills.map((sk) => {
                      const def = activeMod.skills.find((s) => s.id === sk.skillId);
                      if (!def) return null;
                      const note = rolePanelExtra?.skillNotes?.[sk.skillId];
                      return (
                        <div key={sk.skillId} className="flex items-center justify-between pr-2">
                          <span className="truncate">
                            {def.name}
                            {note && <span className="ml-1 text-xs text-sky-300">{note}</span>}
                          </span>
                          <span className="text-[#FF9610]">{sk.level}级</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {extraActions.map((act) => (
                  <button
                    key={act.id}
                    disabled={act.disabled}
                    onClick={() => void invokeCustomLuaApi(act.actionApi, [role.characterId])}
                    className={`jyx2-btn py-1 text-center text-lg ${act.disabled ? 'opacity-45' : ''}`}
                    style={{ color: '#FFDB00' }}
                  >
                    {act.label}
                  </button>
                ))}
                <button
                  onClick={() => {
                    if (selectedIdx === 0 || role.characterId === activeMod.protagonistId) {
                      pushToast('主角不能离开队伍', 'warn');
                      return;
                    }
                    setConfirmLeaveIdx(selectedIdx);
                  }}
                  className="jyx2-btn py-1 text-center text-lg"
                >
                  离队
                </button>
                {canHeal && (
                  <button
                    onClick={() => setRolePickerMode('heal')}
                    className="jyx2-btn py-1 text-center text-lg"
                  >
                    医疗
                  </button>
                )}
                {canDepoison && (
                  <button
                    onClick={() => setRolePickerMode('depoison')}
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

      {/* 1:1 SelectRolePanel for 医疗 / 解毒 */}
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

      {/* 1:1 BagUIPanel opened from XiakeUIPanel for 选择武器 / 选择防具 / 选择修炼 */}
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
        <div
          onClick={() => setConfirmLeaveIdx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="jyx2-frame flex w-full max-w-sm flex-col items-center gap-5 px-6 py-6 text-center"
          >
            <div className="jyx2-font text-2xl text-white">确定让该角色离开队伍?</div>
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
  const { runtime, activeMod, modExtensionRuntime, pushToast, useOrEquipInventoryItem } =
    useGameStore();
  const [tab, setTab] = useState<BagTab>('all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    equipSelect?.currentItemId ?? null
  );
  const [pickingItemForRole, setPickingItemForRole] = useState<string | null>(null);

  const activeActionRef = useRef<(() => void) | null>(null);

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

  useEffect(() => {
    if (pickingItemForRole) return;
    const tabList = visibleTabs.map((t) => t[0]);
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (k === 'q' && tabList.length > 1) {
        e.preventDefault();
        setTab((cur) => {
          const idx = tabList.indexOf(cur);
          return tabList[(Math.max(0, idx) - 1 + tabList.length) % tabList.length];
        });
        setSelectedItemId(null);
      } else if (k === 'e' && tabList.length > 1) {
        e.preventDefault();
        setTab((cur) => {
          const idx = tabList.indexOf(cur);
          return tabList[(Math.max(0, idx) + 1) % tabList.length];
        });
        setSelectedItemId(null);
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (activeActionRef.current) {
          e.preventDefault();
          e.stopPropagation();
          activeActionRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pickingItemForRole, onClose, visibleTabs.length]);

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

  const activeEntry =
    filtered.find((e) => e.itemId === selectedItemId) ?? filtered[0] ?? null;
  const activeItem = activeEntry ? itemsById.get(activeEntry.itemId) : undefined;
  const activeItemDesc = activeItem
    ? modExtensionRuntime?.hasHook('ui.getItemDescription')
      ? String(
          modExtensionRuntime.invokeHookSync(
            'ui.getItemDescription',
            { item: activeItem, defaultText: activeItem.description || '江湖器物' },
            () => activeItem.description || '江湖器物'
          ) || activeItem.description || '江湖器物'
        )
      : activeItem.description || '江湖器物'
    : '';
  const getItemColor = (item: (typeof activeMod.items)[number]): string | undefined => {
    if (!modExtensionRuntime?.hasHook('ui.getItemNameColor')) return undefined;
    const c = modExtensionRuntime.invokeHookSync('ui.getItemNameColor', { item }, () => null);
    return typeof c === 'string' && c ? c : undefined;
  };
  const isUnequipSelected = Boolean(
    equipSelect && activeItem && equipSelect.currentItemId === activeItem.id
  );
  const activeOwnerId = activeItem ? runtime.itemOwners[activeItem.id] : undefined;
  const activeOwnerName = activeOwnerId
    ? runtime.party.find((p) => p.characterId === activeOwnerId)?.name ??
      activeMod.characters.find((c) => c.id === activeOwnerId)?.name ??
      `角色${activeOwnerId}`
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

  activeActionRef.current = activeItem ? handleUseSelected : null;
  const pickingItemDef = pickingItemForRole ? itemsById.get(pickingItemForRole) : undefined;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-3 md:p-6">
      <div className="flex h-full max-h-[86vh] w-full max-w-6xl flex-col gap-3">
        {/* Top FilterTabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {visibleTabs.map(([id, lbl]) => (
              <button
                key={id}
                onClick={() => {
                  setTab(id);
                  setSelectedItemId(null);
                }}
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
                <div
                  className="text-2xl text-[#FFDB00]"
                  style={getItemColor(activeItem) ? { color: getItemColor(activeItem) } : undefined}
                >
                  {activeItem.name}
                </div>
                {activeOwnerName && (
                  <div className="text-sm text-[#65FF12]">使用人：{activeOwnerName}</div>
                )}
                <div className="whitespace-pre-line text-base leading-relaxed text-white">
                  {renderRichWuxiaText(activeItemDesc)}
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

          {/* Center: ItemScroll (1:1 BagUIPanel icon grid — click to select, button to use) */}
          <div className="jyx2-frame flex min-h-0 flex-1 flex-col p-4">
            <div className="grid flex-1 grid-cols-3 content-start gap-2.5 overflow-y-auto pr-1 sm:grid-cols-5 md:grid-cols-6">
              {filtered.length === 0 ? (
                <div className="jyx2-font col-span-full py-12 text-center text-xl text-stone-400">
                  行囊空空
                </div>
              ) : (
                filtered.map((entry) => {
                  const item = itemsById.get(entry.itemId)!;
                  const selected = activeEntry?.itemId === item.id;
                  const ownerId = runtime.itemOwners[item.id];
                  const isOwned = Boolean(ownerId);
                  return (
                    <button
                      key={entry.itemId}
                      onClick={() => setSelectedItemId(item.id)}
                      className={`relative flex aspect-square flex-col items-center justify-center p-2 transition hover:brightness-125 ${
                        selected ? 'jyx2-slot-on' : 'jyx2-slot'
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
                      <span
                        className="jyx2-font mt-1 line-clamp-1 text-xs text-white"
                        style={getItemColor(item) ? { color: getItemColor(item) } : undefined}
                      >
                        {item.name}
                      </span>
                      <span className="jyx2-font absolute top-1 right-1.5 text-xs text-[#FFDB00]">
                        {entry.count}
                      </span>
                      {isOwned && (
                        <span className="jyx2-font absolute top-1 left-1.5 text-[10px] text-[#65FF12]">
                          {item.type === 'manual' ? '修' : '用'}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Btns (使 用 / 卸 下 + 关 闭) */}
          <div className="flex shrink-0 flex-row justify-end gap-3 md:w-44 md:flex-col md:justify-start">
            {activeItem && (
              <button
                onClick={handleUseSelected}
                className="jyx2-btn px-6 py-2.5 text-2xl tracking-widest"
              >
                {isUnequipSelected ? '卸 下' : '使 用'}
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

      {/* 1:1 SelectRolePanel when clicking 使 用 in normal exploration BagModal */}
      {pickingItemForRole && (
        <SelectRolePickerModal
          title={`选择使用【${pickingItemDef?.name ?? '物品'}】的角色`}
          isDefaultSelect
          onConfirm={(pickedIdx) => {
            const idToUse = pickingItemForRole;
            setPickingItemForRole(null);
            useOrEquipInventoryItem(idToUse, pickedIdx);
          }}
          onCancel={() => setPickingItemForRole(null)}
        />
      )}
    </div>
  );
};

/* ============================================================================
 * 1:1 ShopUIPanel.prefab
 * ========================================================================== */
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
  const shopActionRef = useRef<{
    move: (delta: number) => void;
    adjustQty: (delta: number) => void;
    buy: () => void;
  } | null>(null);

  useEffect(() => {
    if (!activeShopId) return;
    const onKey = (e: KeyboardEvent) => {
      const act = shopActionRef.current;
      if (!act) return;
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        act.move(-1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        act.move(1);
      } else if (k === 'q' || e.key === 'ArrowLeft') {
        e.preventDefault();
        act.adjustQty(-1);
      } else if (k === 'e' || e.key === 'ArrowRight') {
        e.preventDefault();
        act.adjustQty(1);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        act.buy();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
    shopExt?.items && toLuaArray<{ itemId: string; price: number; stock: number }>(shopExt.items).length > 0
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

  const selectedEntry =
    effectiveShopItems.find((i) => i.itemId === selectedId) ?? effectiveShopItems[0];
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

  shopActionRef.current = {
    move: (delta) => {
      if (effectiveShopItems.length === 0) return;
      const curIdx = selectedEntry
        ? effectiveShopItems.findIndex((i) => i.itemId === selectedEntry.itemId)
        : 0;
      const nextIdx =
        (Math.max(0, curIdx) + delta + effectiveShopItems.length) % effectiveShopItems.length;
      setSelectedId(effectiveShopItems[nextIdx].itemId);
    },
    adjustQty: (delta) => {
      if (!selectedEntry || selectedRemaining <= 0) return;
      const maxQ = Number.isFinite(selectedRemaining) ? Math.max(1, selectedRemaining) : 99;
      setQtyMap((m) => ({
        ...m,
        [selectedEntry.itemId]: Math.max(1, Math.min(maxQ, qty + delta)),
      }));
    },
    buy: handleBuySelected,
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/84 p-3 md:p-6">
      <div className="flex h-full max-h-[82vh] w-full max-w-6xl flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="jyx2-font text-2xl text-[#FF9610]">{shopTitle}</div>
          <div className="jyx2-font text-2xl text-white">
            持有{currencyLabel}：{currencyAmount}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
          <div className="jyx2-frame jyx2-font shrink-0 overflow-y-auto p-4 md:w-72">
            {selectedItem ? (
              <>
                <div className="text-2xl text-[#FFDB00]">{selectedItem.name}</div>
                <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-white">
                  {selectedItem.description}
                </p>
                {selectedEntry && (
                  <div
                    className={`mt-4 text-lg ${
                      canAfford ? 'text-[#FFDB00]' : 'text-red-400'
                    }`}
                  >
                    总价：{totalCost} {currencyLabel}
                    {selectedRemaining <= 0 && '（已售罄）'}
                  </div>
                )}
              </>
            ) : null}
          </div>

          <div className="jyx2-frame grid flex-1 grid-cols-1 content-start gap-2.5 overflow-y-auto p-4 sm:grid-cols-2">
            {effectiveShopItems.map((entry) => {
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
export const SystemModal: React.FC<{
  onClose: () => void;
  initialView?: 'menu' | 'console';
}> = ({ onClose, initialView = 'menu' }) => {
  const {
    activeMod,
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
  const [view, setView] = useState<'menu' | 'save' | 'load' | 'settings' | 'console'>(initialView);
  const [confirmExit, setConfirmExit] = useState(false);
  const [bgmVol, setBgmVol] = useState(() => Math.round(audioEngine.getBgmVolume() * 100));
  const [sfxVol, setSfxVol] = useState(() => Math.round(audioEngine.getSfxVolume() * 100));
  const [cmdInput, setCmdInput] = useState('');
  const modSaves = filterSavesForMod(saves, activeMod.meta.id);
  const hasAutoSave = Boolean(findModSaveSlot(modSaves, activeMod.meta.id, 'autosave'));
  const slots =
    view === 'load' && hasAutoSave
      ? ['slot_1', 'slot_2', 'slot_3', 'autosave']
      : ['slot_1', 'slot_2', 'slot_3'];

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
            { label: '保存游戏', onClick: () => setView('save') },
            { label: '载入游戏', onClick: () => setView('load') },
            { label: '游戏设置', onClick: () => setView('settings') },
            { label: '回到主菜单', onClick: () => setConfirmExit(true) },
            { label: '返回游戏', onClick: onClose },
          ].map((btn) => (
            <button
              key={btn.label}
              onClick={btn.onClick}
              className="jyx2-selection jyx2-font w-full py-2.5 text-center text-2xl text-white"
            >
              {btn.label}
            </button>
          ))}
          <button
            onClick={() => setView('console')}
            className="jyx2-font mt-1 text-xs text-stone-400 hover:text-stone-200"
          >
            控制台 [`]
          </button>
        </div>
      )}

      {confirmExit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="jyx2-frame flex w-full max-w-sm flex-col items-center gap-5 px-6 py-6 text-center">
            <div className="jyx2-font text-2xl text-white">
              将丢失未保存进度，是否继续？
            </div>
            <div className="flex gap-4">
              <button
                onClick={() => {
                  setConfirmExit(false);
                  exitToTitle();
                }}
                className="jyx2-btn px-7 py-1.5 text-xl"
              >
                是
              </button>
              <button
                onClick={() => setConfirmExit(false)}
                className="jyx2-btn px-7 py-1.5 text-xl"
                style={{ color: '#FFFFFF' }}
              >
                否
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
              const existing = findModSaveSlot(modSaves, activeMod.meta.id, slotId);
              return (
                <div
                  key={`${activeMod.meta.id}::${slotId}`}
                  className="jyx2-frame-sm flex items-center justify-between gap-4 px-4 py-2.5"
                >
                  <div className="flex items-center gap-5">
                    <span className="jyx2-font text-2xl text-[#FF9610]">
                      {formatSaveSlotTitle(slotId, idx)}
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
  const { activeMod, gameOver, saves, loadFromSave, exitToTitle } = useGameStore();
  const [showLoads, setShowLoads] = useState(false);
  if (!gameOver) return null;
  const modSaves = filterSavesForMod(saves, activeMod.meta.id);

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
            {modSaves.length === 0 ? (
              <div className="jyx2-font py-4 text-center text-stone-400">当前 MOD 尚无可用存档</div>
            ) : (
              modSaves.map((sv) => (
                <div
                  key={`${sv.modId}::${sv.slotId}`}
                  className="jyx2-frame-sm flex items-center justify-between px-3 py-2"
                >
                  <div className="jyx2-font text-sm text-white">
                    {formatSaveSlotTitle(sv.slotId)} · {sv.label} · {sv.sceneName}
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

  useEffect(() => {
    if (!pendingBattleSelect) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pendingBattleSelect.battleDef.canRetreat !== false) {
        e.preventDefault();
        resolveBattlePartySelect(null);
      } else if (e.key === 'Enter' && selectedIds.length > 0) {
        e.preventDefault();
        resolveBattlePartySelect(selectedIds);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingBattleSelect, selectedIds, resolveBattlePartySelect]);

  if (!pendingBattleSelect || !runtime) return null;
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const reqSet = new Set(pendingBattleSelect.requiredIds);
  const canCancel = pendingBattleSelect.battleDef.canRetreat !== false;
  const canSelectAll = pendingBattleSelect.maxSize > 1;

  const toggle = (cid: string) => {
    if (reqSet.has(cid)) return;
    setSelectedIds((prev) => {
      if (prev.includes(cid)) return prev.filter((id) => id !== cid);
      if (prev.length >= pendingBattleSelect.maxSize) return prev;
      return [...prev, cid];
    });
  };

  const handleSelectAll = () => {
    const next = [...pendingBattleSelect.requiredIds];
    for (const member of runtime.party) {
      if (next.length >= pendingBattleSelect.maxSize) break;
      if (!next.includes(member.characterId)) {
        next.push(member.characterId);
      }
    }
    setSelectedIds(next);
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
          {canSelectAll && (
            <button
              onClick={handleSelectAll}
              className="jyx2-btn px-6 py-1.5 text-xl"
            >
              全选
            </button>
          )}
          {canCancel && (
            <button
              onClick={() => resolveBattlePartySelect(null)}
              className="jyx2-btn px-6 py-1.5 text-xl"
              style={{ color: '#FFFFFF' }}
            >
              取消
            </button>
          )}
          <button
            disabled={selectedIds.length === 0}
            onClick={() => resolveBattlePartySelect(selectedIds)}
            className="jyx2-btn px-7 py-1.5 text-xl"
          >
            确认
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
