import React, { useState } from 'react';
import {
  getFallbackPortraitUrl,
  getJyx2UiUrl,
  getPortraitUrl,
} from '../../assets/jyx2Assets';
import {
  estimateSkillDamage,
  getActiveUnit,
  getUnitAt,
  type GridCoord,
} from '../../core/battle/battleEngine';
import type { SkillCategory } from '../../core/schema/modSchema';
import { useGameStore } from '../../store/gameStore';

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
}> = ({ hoverCell = null, onCancelOrUndo }) => {
  const {
    battle,
    battleUi,
    autoBattle,
    battleSpeed,
    battleResultSummary,
    activeMod,
    runtime,
    setBattleMode,
    toggleAutoBattle,
    toggleBattleSpeed,
    performBattleSelfItem,
    performBattleWait,
    performBattleRest,
    performBattleRetreat,
  } = useGameStore();

  const [showItemsTray, setShowItemsTray] = useState(false);
  const [hoveredSkillId, setHoveredSkillId] = useState<string | null>(null);
  const [confirmSurrender, setConfirmSurrender] = useState(false);

  if (!battle || !runtime) return null;

  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const active = getActiveUnit(battle);
  const isPlayerTurn =
    active?.team === 'player' && battle.status === 'ongoing' && !autoBattle;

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
    selectedSkillDef.healPower === 0
      ? estimateSkillDamage(
          active,
          targetPreview,
          selectedSkillDef,
          selectedLearned?.level ?? 1,
          activeMod
        )
      : null;

  const canCancelOrUndo = Boolean(
    isPlayerTurn &&
      active &&
      !active.hasActed &&
      (active.hasMoved || battleUi.mode !== 'move')
  );
  const hasRemainingWait = Boolean(
    active &&
      !active.hasDeferred &&
      battle.turnOrder
        .slice(battle.activeUnitIndex + 1)
        .some((uid) => battle.units.find((u) => u.unitId === uid)?.alive)
  );

  const battleItems = runtime.inventory.filter((entry) => {
    const def = activeMod.items.find((i) => i.id === entry.itemId);
    return def && (def.type === 'consumable' || def.type === 'hidden_weapon');
  });

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between">
      {/* Top Row: Surrender (Left) | Turn Order (Center) | AutoBattle (Right) */}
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
        </div>

        {/* Turn Order Strip (1:1 BattleActionOrderPanel.prefab: 120x120 HeadItem + 轻功XX badge) */}
        <div className="pointer-events-auto hidden max-w-2xl items-center gap-1.5 overflow-x-auto px-2 py-0.5 md:flex">
          {battle.turnOrder.map((uid, idx) => {
            const u = battle.units.find((x) => x.unitId === uid);
            if (!u || !u.alive) return null;
            const isCur = idx === battle.activeUnitIndex;
            return (
              <div
                key={uid}
                className={`relative h-14 w-14 shrink-0 overflow-hidden bg-black/75 ${
                  isCur ? 'jyx2-frame-active' : 'jyx2-frame-sm'
                }`}
              >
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
                  className={`jyx2-font absolute inset-x-0 bottom-0 bg-black/75 text-center text-[10px] leading-tight ${
                    isCur ? 'text-[#FF9610]' : u.team === 'player' ? 'text-sky-200' : 'text-red-300'
                  }`}
                >
                  轻功{u.role.qinggong}
                </span>
              </div>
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
            onClick={toggleAutoBattle}
            className={`flex items-center gap-1.5 px-5 py-1 text-xl tracking-widest ${
              autoBattle ? 'jyx2-frame-active jyx2-font text-[#EFCB28]' : 'jyx2-btn'
            }`}
          >
            {autoBattle && (
              <img src={getJyx2UiUrl('Common/checkmark.png')} alt="" className="h-5 w-5" />
            )}
            <span>自动</span>
          </button>
        </div>
      </div>

      {/* Middle Row: CurrentRole (Left) | Hovered Target Preview + RightActions (Right) */}
      <div className="flex flex-1 items-center justify-between px-2.5">
        {/* Left: CurrentRole matching BattleMainUIPanel.prefab */}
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
                  生命 {active.role.hp}/{active.role.maxHp}
                </div>
                <div>
                  内力 {active.role.mp}/{active.role.maxMp}
                </div>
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
                  <span className="ml-2 text-purple-300">毒{targetPreview.role.poison}</span>
                )}
              </div>
              {previewEstDamage !== null && (
                <div className="text-sm font-bold text-amber-300">
                  预估伤害 ~{previewEstDamage}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Vertical RightActions matching BattleActionUIPanel.prefab */}
        {isPlayerTurn && active && (
          <div className="pointer-events-auto flex flex-col gap-1.5">
            <button
              disabled={active.hasMoved}
              onClick={() => {
                setShowItemsTray(false);
                setBattleMode({ mode: 'move' });
              }}
              className={`jyx2-font w-32 py-1 text-center text-xl tracking-widest ${
                battleUi.mode === 'move' ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
              }`}
            >
              {active.hasMoved ? '已移动' : '移动'}
            </button>

            {!active.hasActed && active.role.usePoison >= 15 && (
              <button
                onClick={() => {
                  setShowItemsTray(false);
                  setBattleMode({ mode: 'use_poison' });
                }}
                className={`jyx2-font w-32 py-1 text-center text-xl tracking-widest ${
                  battleUi.mode === 'use_poison' ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
                }`}
              >
                用毒
              </button>
            )}

            {!active.hasActed && active.role.dePoison >= 15 && (
              <button
                onClick={() => {
                  setShowItemsTray(false);
                  setBattleMode({ mode: 'depoison' });
                }}
                className={`jyx2-font w-32 py-1 text-center text-xl tracking-widest ${
                  battleUi.mode === 'depoison' ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
                }`}
              >
                解毒
              </button>
            )}

            {!active.hasActed && active.role.heal >= 15 && (
              <button
                onClick={() => {
                  setShowItemsTray(false);
                  setBattleMode({ mode: 'heal' });
                }}
                className={`jyx2-font w-32 py-1 text-center text-xl tracking-widest ${
                  battleUi.mode === 'heal' ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
                }`}
              >
                医疗
              </button>
            )}

            {!active.hasActed && battleItems.length > 0 && (
              <button
                onClick={() => setShowItemsTray((v) => !v)}
                className={`jyx2-font w-32 py-1 text-center text-xl tracking-widest ${
                  showItemsTray || battleUi.mode === 'item'
                    ? 'jyx2-frame-active text-[#FFDB00]'
                    : 'jyx2-btn'
                }`}
              >
                物品
              </button>
            )}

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

            {(showItemsTray || canCancelOrUndo) && (
              <button
                onClick={() => {
                  setShowItemsTray(false);
                  onCancelOrUndo?.();
                }}
                className="jyx2-btn w-32 py-1 text-center text-xl tracking-widest"
                style={{ color: '#FFFFFF' }}
              >
                {active.hasMoved &&
                battleUi.mode !== 'item' &&
                battleUi.mode !== 'use_poison' &&
                battleUi.mode !== 'heal' &&
                battleUi.mode !== 'depoison'
                  ? '撤回移动'
                  : '取消'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom: Compact Log + Item Tray + 1:1 ui-frame-statusbar Skills Bar */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-end justify-between gap-3 px-2.5">
          {/* Compact Combat Log */}
          <div className="pointer-events-auto jyx2-frame-sm max-h-24 w-72 overflow-y-auto px-3 py-1.5 text-xs leading-relaxed text-stone-200">
            {battle.logs.slice(-5).map((line, i) => (
              <div key={`${i}_${line.slice(0, 8)}`}>• {line}</div>
            ))}
          </div>

          {/* Toggleable Battle Item Picker */}
          {isPlayerTurn && showItemsTray && battleItems.length > 0 && (
            <div className="pointer-events-auto jyx2-frame flex max-w-xl flex-wrap gap-2 px-4 py-2">
              {battleItems.map((entry) => {
                const item = activeMod.items.find((i) => i.id === entry.itemId);
                if (!item) return null;
                const selected =
                  battleUi.mode === 'item' && battleUi.selectedItemId === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setShowItemsTray(false);
                      if (item.type === 'consumable') {
                        performBattleSelfItem(item.id);
                      } else {
                        setBattleMode({ mode: 'item', selectedItemId: item.id });
                      }
                    }}
                    className={`jyx2-font px-3 py-1 text-base ${
                      selected ? 'jyx2-frame-active text-[#FFDB00]' : 'jyx2-btn'
                    }`}
                  >
                    {item.name} ×{entry.count}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Hovered Skill Tooltip */}
        {isPlayerTurn && hoveredSkillId && (() => {
          const skDef = activeMod.skills.find((s) => s.id === hoveredSkillId);
          const learned = active?.role.skills.find((s) => s.skillId === hoveredSkillId);
          if (!skDef) return null;
          return (
            <div className="pointer-events-none mx-auto jyx2-frame-sm jyx2-font px-4 py-1 text-sm text-stone-100">
              <span className="text-[#FF9610]">{skDef.name}</span> · Lv{learned?.level ?? 1} · 内力
              {skDef.mpCost} · 体力{skDef.tiliCost} · 射程{skDef.castRange} · 威力{skDef.basePower}
            </div>
          );
        })()}

        {/* Full-width bottom Skills Strip (1:1 ui-frame-statusbar.png) */}
        {isPlayerTurn && active && (
          <div
            style={{
              backgroundImage: `url(${getJyx2UiUrl('ui-frame-statusbar.png')})`,
              backgroundSize: '100% 100%',
            }}
            className="pointer-events-auto flex min-h-[76px] w-full items-center gap-3 overflow-x-auto bg-black/50 px-4 py-2"
          >
            {!active.hasActed ? (
              active.role.skills.map((sk) => {
                const def = activeMod.skills.find((s) => s.id === sk.skillId);
                if (!def) return null;
                const canPay =
                  active.role.mp >= def.mpCost && active.role.tili >= def.tiliCost;
                const selected =
                  battleUi.mode === 'skill' && battleUi.selectedSkillId === def.id;
                return (
                  <button
                    key={def.id}
                    disabled={!canPay}
                    onMouseEnter={() => setHoveredSkillId(def.id)}
                    onMouseLeave={() => setHoveredSkillId(null)}
                    onClick={() => {
                      setShowItemsTray(false);
                      setBattleMode({ mode: 'skill', selectedSkillId: def.id });
                    }}
                    className={`flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-0.5 px-1 py-0.5 transition ${
                      selected
                        ? 'jyx2-frame-tile-active'
                        : canPay
                          ? 'jyx2-frame-tile hover:brightness-125'
                          : 'jyx2-frame-tile opacity-45'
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
              })
            ) : (
              <div className="jyx2-font mx-auto text-lg text-stone-200">
                本回合已出招，若尚未移动可点击蓝色格子走位，或选择“等待/休息”。
              </div>
            )}
          </div>
        )}
      </div>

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
        <div className="pointer-events-auto fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black/94 p-4">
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
            onClick={battleResultSummary.resolve}
            className="jyx2-btn px-10 py-2 text-2xl tracking-widest"
          >
            确定
          </button>
        </div>
      )}
    </div>
  );
};
