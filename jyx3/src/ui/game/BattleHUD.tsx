import React, { useEffect, useRef, useState } from 'react';
import {
  getFallbackPortraitUrl,
  getJyx2UiUrl,
  getPortraitUrl,
} from '../../assets/jyx2Assets';
import {
  estimateSkillDamage,
  getActionRange,
  getActiveUnit,
  getMovePoints,
  getReachableCells,
  getSkillMinTiliToUse,
  getSkillNeedMp,
  getSkillParamsForLevel,
  getSkillTiliCost,
  getUnitAt,
  getUsableBattleSkills,
  isLastUnactedRole,
  type GridCoord,
} from '../../core/battle/battleEngine';
import {
  toLuaArray,
  type BattleHudExtraBadge,
  type BattleHudExtraData,
} from '../../core/extensions/coreHookTypes';
import { buildItemMap, getEffectiveStats } from '../../core/rpg/roleLogic';
import type { SkillCategory } from '../../core/schema/modSchema';
import { useGameStore } from '../../store/gameStore';
import { BagModal } from './GameModals';

// Circular 69x69 icon coordinates in 1024x1024 /assets/jyx2/ui/Jyx2UI/icons.png (top-left origin)
const SKILL_ICON_COORDS: Record<SkillCategory, { x: number; y: number }> = {
  quanzhang: { x: 641, y: 1 },
  yujian: { x: 569, y: 72 },
  shuadao: { x: 285, y: 72 },
  qimen: { x: 498, y: 72 },
  anqi: { x: 641, y: 72 },
  heal: { x: 214, y: 72 },
  poison: { x: 427, y: 72 },
  neigong: { x: 925, y: 1 },
};

const SkillSpriteIcon: React.FC<{ category: SkillCategory }> = ({ category }) => {
  const pt = SKILL_ICON_COORDS[category] ?? SKILL_ICON_COORDS.quanzhang;
  const scale = 36 / 69;
  return (
    <div
      style={{
        width: 36,
        height: 36,
        backgroundImage: `url(${getJyx2UiUrl('Jyx2UI/icons.png')})`,
        backgroundPosition: `${-pt.x * scale}px ${-pt.y * scale}px`,
        backgroundSize: `${1024 * scale}px ${1024 * scale}px`,
        backgroundRepeat: 'no-repeat',
      }}
      className="shrink-0 rounded-full shadow"
    />
  );
};

export const BattleHUD: React.FC<{
  hoverCell?: GridCoord | null;
  onCancelOrUndo?: () => void;
  onFocusUnit?: (unitId: string) => void;
}> = ({ hoverCell = null, onCancelOrUndo, onFocusUnit }) => {
  const {
    battle,
    battleBanner,
    battleUi,
    autoBattle,
    battleSpeed,
    battleResultSummary,
    activeMod,
    runtime,
    modExtensionRuntime,
    setBattleMode,
    toggleAutoBattle,
    toggleBattleSpeed,
    performBattleSelfItem,
    performBattleWait,
    performBattleRest,
    performBattleRetreat,
  } = useGameStore();

  const [showBattleBag, setShowBattleBag] = useState(false);
  const [hoveredSkillId, setHoveredSkillId] = useState<string | null>(null);
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const [logExpanded, setLogExpanded] = useState(false);
  const summaryOpenedAtRef = useRef<number>(0);

  useEffect(() => {
    if (battleUi.mode !== 'menu') {
      setHoveredSkillId(null);
      setShowBattleBag(false);
    }
  }, [battleUi.mode]);

  useEffect(() => {
    if (battleResultSummary) {
      summaryOpenedAtRef.current = Date.now();
    }
  }, [battleResultSummary]);

  useEffect(() => {
    if (!battleResultSummary && !confirmSurrender && !showBattleBag) return;
    const onKey = (e: KeyboardEvent) => {
      if (battleResultSummary) {
        if (
          (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') &&
          Date.now() - summaryOpenedAtRef.current >= 500
        ) {
          e.preventDefault();
          e.stopPropagation();
          battleResultSummary.resolve();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (confirmSurrender) {
          e.preventDefault();
          e.stopPropagation();
          setConfirmSurrender(false);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [battleResultSummary, confirmSurrender, showBattleBag]);

  if (!battle || !runtime) return null;

  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const itemsById = buildItemMap(activeMod);
  const active = getActiveUnit(battle);
  const isPlayerTurn = Boolean(
    active &&
      active.team === 'player' &&
      !active.hasActed &&
      battle.status === 'ongoing' &&
      !autoBattle &&
      battleUi.mode !== 'animating'
  );
  const isPhase1Menu = isPlayerTurn && battleUi.mode === 'menu';
  const isPhase2Selecting = isPlayerTurn && battleUi.mode !== 'menu';

  const hoveredUnit = hoverCell ? getUnitAt(battle.units, hoverCell) : undefined;
  const targetPreview =
    hoveredUnit && hoveredUnit.unitId !== active?.unitId ? hoveredUnit : null;
  const selectedSkillDef =
    battleUi.mode === 'skill' && battleUi.selectedSkillId
      ? activeMod.skills.find((s) => s.id === battleUi.selectedSkillId)
      : undefined;
  const selectedLearned =
    selectedSkillDef && active
      ? active.role.skills.find((s) => s.skillId === selectedSkillDef.id)
      : undefined;
  const previewEstDamage =
    targetPreview &&
    active &&
    targetPreview.team !== active.team &&
    selectedSkillDef &&
    selectedSkillDef.healPower === 0 &&
    selectedSkillDef.damageType !== 1
      ? estimateSkillDamage(
          active,
          targetPreview,
          selectedSkillDef,
          selectedLearned?.level ?? 1,
          activeMod,
          { units: battle.units, targetCenterPos: hoverCell ?? undefined },
          modExtensionRuntime
        )
      : null;

  const canMove = Boolean(
    active &&
      !active.hasMoved &&
      getMovePoints(active, activeMod, modExtensionRuntime) > 0 &&
      getReachableCells(battle, active.unitId, activeMod, modExtensionRuntime).length > 0
  );
  const canUsePoison = Boolean(active && active.role.usePoison >= 20 && active.role.tili >= 10);
  const canDepoison = Boolean(active && active.role.dePoison >= 20 && active.role.tili >= 10);
  const canHeal = Boolean(active && active.role.heal >= 20 && active.role.tili >= 50);
  const hasRemainingWait = Boolean(
    active && !active.hasActed && !isLastUnactedRole(battle, active.unitId)
  );
  const canCancelInMenu = Boolean(active && active.hasMoved);
  const isAutoOnly = Boolean(activeMod.jyx2Meta?.autoBattleOnly);

  const hudExtra: BattleHudExtraData | null = modExtensionRuntime?.hasHook('ui.getBattleHudExtra')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getBattleHudExtra',
        { battle, activeUnit: active ?? null },
        () => null
      ) as BattleHudExtraData | null)
    : null;
  const extraBadges = hudExtra?.badges ? toLuaArray<BattleHudExtraBadge>(hudExtra.badges) : [];
  const activeCustomTags = active && hudExtra?.unitBadges?.[active.unitId]
    ? toLuaArray<string>(hudExtra.unitBadges[active.unitId])
    : [];
  const activeBuffEntries = active?.buffs ? Object.entries(active.buffs).filter(([, v]) => v > 0) : [];
  const targetBuffEntries = targetPreview?.buffs
    ? Object.entries(targetPreview.buffs).filter(([, v]) => v > 0)
    : [];
  const targetCustomTags =
    targetPreview && hudExtra?.unitBadges?.[targetPreview.unitId]
      ? toLuaArray<string>(hudExtra.unitBadges[targetPreview.unitId])
      : [];

  // 1:1 RoleInstance.GetHPColor1 / GetHPColor2 / GetMPColor (with MOD override support)
  const hpColor =
    hudExtra?.hpColor ||
    (active
      ? active.role.hurt > 20
        ? '#F8413E'
        : active.role.hurt > 0
          ? '#FD726F'
          : '#FFFFFF'
      : '#FFFFFF');
  const maxHpColor = active && active.role.poison > 0 ? '#4ADE80' : '#FFFFFF';
  const mpColor =
    active?.role.mpType === 'yin'
      ? '#A564DB'
      : active?.role.mpType === 'yang'
        ? '#FFA700'
        : '#FFFFFF';

  const usableSkills = active ? getUsableBattleSkills(active, activeMod, modExtensionRuntime) : [];

  const blockNoticeLabel =
    battleUi.mode === 'move'
      ? '请选择移动位置 · 左键确认 · 右键/ESC取消'
      : battleUi.mode === 'skill' && selectedSkillDef
        ? `请选择【${selectedSkillDef.name}】施展目标 · 左键确认 · 右键/ESC取消`
        : battleUi.mode === 'item' && battleUi.selectedItemId
          ? `请选择暗器【${activeMod.items.find((i) => i.id === battleUi.selectedItemId)?.name ?? '暗器'}】目标（${getActionRange(active?.role.anqi ?? 0, 'anqi', active, modExtensionRuntime)}格） · 左键投掷 · 右键/ESC取消`
          : battleUi.mode === 'use_poison'
            ? `请选择用毒目标（${getActionRange(active?.role.usePoison ?? 0, 'use_poison', active, modExtensionRuntime)}格内敌方） · 左键确认 · 右键/ESC取消`
            : battleUi.mode === 'heal'
              ? `请选择医疗目标（${getActionRange(active?.role.heal ?? 0, 'heal', active, modExtensionRuntime)}格内我方） · 左键确认 · 右键/ESC取消`
              : battleUi.mode === 'depoison'
                ? `请选择解毒目标（${getActionRange(active?.role.dePoison ?? 0, 'depoison', active, modExtensionRuntime)}格内我方） · 左键确认 · 右键/ESC取消`
                : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between">
      {/* 1:1 CommonTipsUIPanel "战斗开始" / "敌方回合" center-top banner */}
      {(battleBanner || (active?.team === 'enemy' && battle.status === 'ongoing' && !autoBattle)) && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-40 flex justify-center">
          <div className="jyx2-frame jyx2-font px-10 py-2 text-2xl tracking-[0.25em] text-[#FFDB00] shadow-2xl">
            {battleBanner || '敌方回合'}
          </div>
        </div>
      )}

      {/* Top Row: Surrender (Left) | Turn Order (Center) | Speed+AutoBattle (Right) */}
      <div className="flex items-start justify-between gap-2 p-2.5">
        <div className="pointer-events-auto flex items-center gap-2">
          {battle.canRetreat && battle.status === 'ongoing' && (
            <button
              onClick={() => setConfirmSurrender(true)}
              className="jyx2-btn px-5 py-1 text-xl tracking-widest"
            >
              投降
            </button>
          )}
          <div className="jyx2-frame-sm jyx2-font px-3 py-1 text-sm text-white">
            {battle.battleName} · 第 {battle.round} 回合
          </div>
          {extraBadges.map((b, i) => (
            <div
              key={`${b.label}_${i}`}
              className="jyx2-frame-sm jyx2-font px-2.5 py-1 text-xs"
              style={{ color: b.color || '#FFDB00' }}
            >
              {b.label}：{b.value}
            </div>
          ))}
        </div>

        {/* Turn Order Strip (1:1 rotating BattleFieldModel.Roles queue: index 0 is current actor at 1.2x scale) */}
        <div className="pointer-events-auto hidden max-w-2xl items-center gap-2 overflow-x-auto px-3 py-1.5 md:flex">
          {battle.turnOrder.map((uid, idx) => {
            const u = battle.units.find((x) => x.unitId === uid);
            if (!u || !u.alive) return null;
            const isCur = idx === 0;
            const effQg = getEffectiveStats(u.role, itemsById, modExtensionRuntime).qinggong;
            return (
              <button
                key={uid}
                type="button"
                title={`${u.role.name}（轻功:${effQg}${u.hasActed ? ' · 本回合已行动' : ''}）`}
                onClick={() => onFocusUnit?.(uid)}
                className={`block h-16 w-16 shrink-0 bg-black/80 p-0 transition-transform hover:brightness-110 ${
                  isCur ? 'jyx2-frame-active scale-115' : u.hasActed ? 'jyx2-frame-sm opacity-60' : 'jyx2-frame-sm'
                }`}
              >
                <div className="relative h-full w-full overflow-hidden">
                  <img
                    src={getPortraitUrl(u.role.portraitId, u.role.name, headPrefix)}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                        u.role.portraitId,
                        u.role.name
                      );
                    }}
                    alt={u.role.name}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute inset-x-0 top-0 h-[3px] ${
                      u.team === 'player' ? 'bg-emerald-400' : 'bg-red-500'
                    }`}
                  />
                  <span
                    className={`jyx2-font absolute inset-x-0 bottom-0 whitespace-nowrap bg-black/85 px-0.5 text-center text-[10px] leading-[14px] ${
                      isCur ? 'text-[#FF9610]' : u.team === 'player' ? 'text-sky-200' : 'text-red-300'
                    }`}
                  >
                    轻功:{effQg}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Speed + AutoBattle Buttons (1:1 BattleMainUIPanel) */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            onClick={toggleBattleSpeed}
            className={`px-3.5 py-1 text-lg tracking-wider ${
              battleSpeed === 2 ? 'jyx2-frame-active jyx2-font text-[#EFCB28]' : 'jyx2-btn'
            }`}
          >
            {battleSpeed}x
          </button>
          <button
            disabled={isAutoOnly}
            onClick={toggleAutoBattle}
            title={isAutoOnly ? '本MOD仅允许自动战斗' : '切换自动战斗 [E]'}
            className={`flex items-center gap-1.5 px-5 py-1 text-xl tracking-widest ${
              autoBattle ? 'jyx2-frame-active jyx2-font text-[#EFCB28]' : 'jyx2-btn'
            } ${isAutoOnly ? 'cursor-not-allowed opacity-85' : ''}`}
          >
            {autoBattle && (
              <img src={getJyx2UiUrl('Common/checkmark.png')} alt="" className="h-5 w-5" />
            )}
            <span>自动</span>
          </button>
        </div>
      </div>

      {/* Middle Row: CurrentRole (Left) | Hovered Target Preview + RightActions (Right, Phase 1 ONLY) */}
      <div className="flex flex-1 items-center justify-between px-2.5">
        {/* Left: CurrentRole matching BattleMainUIPanel.prefab + BattleMainUIPanel.cs */}
        <div className="flex flex-col gap-2">
          {active && (
            <div className="pointer-events-auto jyx2-frame flex w-40 flex-col items-center px-3 py-3 sm:w-48">
              <img
                src={getPortraitUrl(active.role.portraitId, active.role.name, headPrefix)}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                    active.role.portraitId,
                    active.role.name
                  );
                }}
                alt={active.role.name}
                className="h-24 w-24 border border-white/25 bg-black object-cover sm:h-28 sm:w-28"
              />
              <div
                className="jyx2-font mt-1.5 text-xl tracking-wide"
                style={{ color: '#FFA700' }}
              >
                {active.role.name}
              </div>
              <div className="jyx2-font mt-1 w-full space-y-0.5 text-sm leading-snug text-white">
                <div>体力 {active.role.tili}/100</div>
                <div>
                  生命 <span style={{ color: hpColor }}>{active.role.hp}</span>/
                  <span style={{ color: maxHpColor }}>{active.role.maxHp}</span>
                </div>
                <div>
                  内力{' '}
                  <span style={{ color: mpColor }}>
                    {active.role.mp}/{active.role.maxMp}
                  </span>
                </div>
                {(active.role.hurt > 0 || active.role.poison > 0 || hudExtra?.activeHurtText) && (
                  <div className="flex flex-wrap gap-2 pt-0.5 text-xs">
                    {(active.role.hurt > 0 || hudExtra?.activeHurtText) && (
                      <span className="text-amber-300">
                        {hudExtra?.activeHurtText || `内伤${active.role.hurt}`}
                      </span>
                    )}
                    {active.role.poison > 0 && (
                      <span className="text-emerald-300">中毒{active.role.poison}</span>
                    )}
                  </div>
                )}
                {(activeBuffEntries.length > 0 || activeCustomTags.length > 0) && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {activeBuffEntries.map(([bid, stacks]) => (
                      <span
                        key={bid}
                        className="rounded border border-amber-400/40 bg-amber-950/70 px-1.5 py-0.5 text-[10px] text-amber-200"
                      >
                        {bid}{stacks > 1 ? `×${stacks}` : ''}
                      </span>
                    ))}
                    {activeCustomTags.map((tag, idx) => (
                      <span
                        key={`tag_${idx}`}
                        className="rounded border border-sky-400/40 bg-sky-950/70 px-1.5 py-0.5 text-[10px] text-sky-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Hovered Unit Preview Card */}
          {targetPreview && (
            <div className="pointer-events-none jyx2-frame-sm jyx2-font flex w-40 flex-col gap-1 px-3 py-2 text-xs text-white sm:w-48">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#FDE047]">
                  {targetPreview.role.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    targetPreview.team === 'enemy' ? 'bg-red-700/80' : 'bg-sky-700/80'
                  }`}
                >
                  {targetPreview.team === 'enemy' ? '敌方' : '友方'}
                </span>
              </div>
              <div>
                生命 {targetPreview.role.hp}/{targetPreview.role.maxHp}
              </div>
              <div>
                内力 {targetPreview.role.mp}/{targetPreview.role.maxMp}
                {targetPreview.role.poison > 0 && (
                  <span className="ml-2 text-emerald-300">毒{targetPreview.role.poison}</span>
                )}
              </div>
              {(targetBuffEntries.length > 0 || targetCustomTags.length > 0) && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {targetBuffEntries.map(([bid, stacks]) => (
                    <span
                      key={bid}
                      className="rounded bg-amber-900/75 px-1 py-0.5 text-[10px] text-amber-200"
                    >
                      {bid}{stacks > 1 ? `×${stacks}` : ''}
                    </span>
                  ))}
                  {targetCustomTags.map((tag, idx) => (
                    <span
                      key={`tt_${idx}`}
                      className="rounded bg-sky-900/75 px-1 py-0.5 text-[10px] text-sky-200"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
              {previewEstDamage !== null && (
                <div className="text-sm font-bold text-amber-300">
                  预估伤害 ~{previewEstDamage}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Vertical RightActions matching BattleActionUIPanel (Phase 1 Menu ONLY) */}
        {isPhase1Menu && active && (
          <div className="pointer-events-auto flex flex-col gap-1.5">
            {canMove && (
              <button
                onClick={() => {
                  setShowBattleBag(false);
                  setBattleMode({ mode: 'move' });
                }}
                className="jyx2-btn jyx2-font w-32 py-1 text-center text-xl tracking-widest"
              >
                移动
              </button>
            )}

            {canUsePoison && (
              <button
                onClick={() => {
                  setShowBattleBag(false);
                  setBattleMode({ mode: 'use_poison' });
                }}
                className="jyx2-btn jyx2-font w-32 py-1 text-center text-xl tracking-widest"
              >
                用毒
              </button>
            )}

            {canDepoison && (
              <button
                onClick={() => {
                  setShowBattleBag(false);
                  setBattleMode({ mode: 'depoison' });
                }}
                className="jyx2-btn jyx2-font w-32 py-1 text-center text-xl tracking-widest"
              >
                解毒
              </button>
            )}

            {canHeal && (
              <button
                onClick={() => {
                  setShowBattleBag(false);
                  setBattleMode({ mode: 'heal' });
                }}
                className="jyx2-btn jyx2-font w-32 py-1 text-center text-xl tracking-widest"
              >
                医疗
              </button>
            )}

            <button
              onClick={() => setShowBattleBag(true)}
              className={`jyx2-font w-32 py-1 text-center text-xl tracking-widest ${
                showBattleBag ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
              }`}
            >
              物品
            </button>

            {hasRemainingWait && (
              <button
                onClick={performBattleWait}
                className="jyx2-btn w-32 py-1 text-center text-xl tracking-widest"
              >
                等待
              </button>
            )}
            <button
              onClick={performBattleRest}
              className="jyx2-btn w-32 py-1 text-center text-xl tracking-widest"
            >
              休息
            </button>

            {canCancelInMenu && (
              <button
                onClick={() => {
                  setShowBattleBag(false);
                  onCancelOrUndo?.();
                }}
                className="jyx2-btn w-32 py-1 text-center text-xl tracking-widest"
                style={{ color: '#FFFFFF' }}
              >
                取消
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom: Compact Collapsible Log + BlockNotice (Phase 2) / Skills Strip (Phase 1) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-end justify-between gap-3 px-2.5">
          {/* Compact Collapsible Combat Log */}
          <div className="pointer-events-auto jyx2-frame-sm w-64 px-2.5 py-1 text-xs leading-snug text-stone-200 sm:w-72">
            <div className="flex items-center justify-between text-[11px] text-amber-300/90">
              <span className="jyx2-font">战报</span>
              <button
                type="button"
                onClick={() => setLogExpanded((v) => !v)}
                className="text-stone-300 hover:text-white"
              >
                {logExpanded ? '收起' : '展开'}
              </button>
            </div>
            <div className={logExpanded ? 'mt-0.5 max-h-28 overflow-y-auto' : 'mt-0.5 max-h-10 overflow-hidden'}>
              {(logExpanded ? battle.logs.slice(-10) : battle.logs.slice(-2)).map((line, i) => (
                <div key={`${i}_${line.slice(0, 8)}`} className="truncate">
                  • {line}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Hovered Skill Tooltip (Phase 1 ONLY) */}
        {isPhase1Menu && hoveredSkillId && (() => {
          const skDef = activeMod.skills.find((s) => s.id === hoveredSkillId);
          const learned = active?.role.skills.find((s) => s.skillId === hoveredSkillId);
          if (!skDef) return null;
          const lv = learned?.level ?? 1;
          const params = getSkillParamsForLevel(skDef, lv);
          const needMp = getSkillNeedMp(skDef, lv);
          const tiliCost = getSkillTiliCost(skDef);
          return (
            <div className="pointer-events-none mx-auto jyx2-frame-sm jyx2-font px-4 py-1 text-sm text-stone-100">
              <span className="text-[#FF9610]">{skDef.name}</span> · Lv{lv} · 内力{needMp} · 体力{tiliCost} · 射程{params.castRange} · 范围{params.coverSize} · 威力{params.power}
            </div>
          );
        })()}

        {/* 1:1 BlockNotice Bar (Phase 2 Tile Selection ONLY) */}
        {isPhase2Selecting && blockNoticeLabel && (
          <div className="pointer-events-auto mx-auto mb-4 flex items-center gap-4 jyx2-frame px-5 py-2">
            <span className="jyx2-font text-base tracking-wide text-[#FFDB00]">
              {blockNoticeLabel}
            </span>
            <button
              type="button"
              onClick={() => onCancelOrUndo?.()}
              className="jyx2-btn jyx2-font px-4 py-0.5 text-base"
              style={{ color: '#FFFFFF' }}
            >
              取消
            </button>
          </div>
        )}

        {/* Full-width bottom Skills Strip (1:1 ui-frame-statusbar.png, Phase 1 Menu ONLY) */}
        {isPhase1Menu && active && (
          <div
            style={{
              backgroundImage: `url(${getJyx2UiUrl('ui-frame-statusbar.png')})`,
              backgroundSize: '100% 100%',
            }}
            className="pointer-events-auto flex min-h-[76px] w-full items-center gap-3 overflow-x-auto bg-black/50 px-4 py-2"
          >
            {usableSkills.map((sk) => {
              const def = activeMod.skills.find((s) => s.id === sk.skillId);
              if (!def) return null;
              const minTili = getSkillMinTiliToUse(def);
              const canPay =
                active.role.mp >= def.mpCost && active.role.tili >= minTili;
              return (
                <button
                  key={def.id}
                  disabled={!canPay}
                  onMouseEnter={() => setHoveredSkillId(def.id)}
                  onMouseLeave={() => setHoveredSkillId(null)}
                  onClick={() => {
                    setShowBattleBag(false);
                    setHoveredSkillId(null);
                    setBattleMode({ mode: 'skill', selectedSkillId: def.id });
                  }}
                  className={`flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-0.5 px-1 py-0.5 transition ${
                    canPay ? 'jyx2-frame-tile hover:brightness-125' : 'jyx2-frame-tile opacity-45'
                  }`}
                >
                  <SkillSpriteIcon category={def.category} />
                  <div className="jyx2-font line-clamp-1 text-center text-[13px] leading-tight text-white">
                    {def.name}
                  </div>
                  <div className="jyx2-font text-[11px] leading-tight text-[#FF9610]">
                    Lv{sk.level}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 1:1 BagUIPanel opened in battle for Consumables + Anqi */}
      {isPhase1Menu && showBattleBag && (
        <div className="pointer-events-auto">
          <BagModal
            onClose={() => setShowBattleBag(false)}
            battleItemSelect={{
              onUseConsumable: (id) => {
                setShowBattleBag(false);
                performBattleSelfItem(id);
              },
              onSelectAnqi: (id) => {
                setShowBattleBag(false);
                setBattleMode({ mode: 'item', selectedItemId: id });
              },
            }}
          />
        </div>
      )}

      {/* Surrender Confirmation (1:1 BattleActionUIPanel.OnSurrenderClick) */}
      {confirmSurrender && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="jyx2-frame flex w-full max-w-sm flex-col items-center gap-5 px-6 py-6 text-center">
            <div className="jyx2-font text-2xl text-white">确定投降并放弃本场战斗？</div>
            <div className="flex gap-4">
              <button
                onClick={() => {
                  setConfirmSurrender(false);
                  performBattleRetreat();
                }}
                className="jyx2-btn px-7 py-1.5 text-xl"
              >
                确定
              </button>
              <button
                onClick={() => setConfirmSurrender(false)}
                className="jyx2-btn px-7 py-1.5 text-xl"
                style={{ color: '#FFFFFF' }}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1:1 FullSuggestUIPanel.prefab */}
      {battleResultSummary && (
        <div
          onClick={() => {
            if (Date.now() - summaryOpenedAtRef.current >= 500) {
              battleResultSummary.resolve();
            }
          }}
          className="pointer-events-auto fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center gap-4 bg-black/94 p-4"
        >
          <div className="jyx2-frame jyx2-font w-full max-w-2xl py-2.5 text-center text-3xl tracking-widest text-white">
            {battleResultSummary.outcome === 'victory'
              ? '战斗胜利'
              : battleResultSummary.outcome === 'retreated'
                ? '撤离战场'
                : '战斗失利'}
          </div>
          <div className="jyx2-frame jyx2-font max-h-[55vh] w-full max-w-2xl space-y-2 overflow-y-auto px-8 py-6 text-xl leading-relaxed text-white">
            {battleResultSummary.lines.map((line, i) => (
              <div key={i}>• {line}</div>
            ))}
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              battleResultSummary.resolve();
            }}
            className="jyx2-btn px-10 py-2 text-2xl tracking-widest"
          >
            确定
          </button>
          <div className="jyx2-font text-sm text-stone-400">点击任意位置或按空格继续</div>
        </div>
      )}
    </div>
  );
};
