import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Backpack,
  BookOpen,
  ChevronRight,
  Crosshair,
  FastForward,
  Flag,
  Footprints,
  Hourglass,
  Moon,
  Move,
  ScanEye,
  ScrollText,
  Settings,
  Shield,
  ShieldAlert,
  Sword,
  Swords,
  Undo2,
  X,
} from 'lucide-react';
import {
  getActionRange,
  getReachableCells,
  getRemainingMovePoints,
  getSkillMinTiliToUse,
  getSkillNeedMp,
  getSkillParamsForLevel,
  getSkillTiliCost,
  getUsableBattleSkills,
  isLastUnactedRole,
  type BattleUnit,
} from '../../core/battle/battleEngine';
import { cellKey, type Forecast } from '../../core/battle/tacticalPreview';
import {
  toLuaArray,
  type BattleActionKind,
  type BattleHudExtraAction,
  type BattleHudExtraBadge,
  type BattleHudExtraData,
  type BattleInspectExtraData,
  type CoreHookInvoker,
  type RolePanelExtraAction,
  type RoleSheetItemStyle,
} from '../../core/extensions/coreHookTypes';
import {
  buildItemMap,
  getEffectiveStats,
  getManualMakeExpNeeded,
  getManualStepExpNeeded,
  isManualSkillMaxed,
} from '../../core/rpg/roleLogic';
import type { ItemDef } from '../../core/schema/modSchema';
import { useGameStore } from '../../store/gameStore';
import { KeyHint, Back } from './controls/Controls';
import { useControls } from './controls/controlStore';
import { useCommands } from './controls/navigation';
import { Confirm, Meter, mpMeterKind, Portrait, SkillArt, Vitals, renderRichWuxiaText } from './Ink';
import { BagModal } from './GameModals';
import { GameSettings } from './GameSettings';
import type { Tactics } from './useTactics';
import './battle.css';
import { t as tr, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { RoleSheetPages, SheetAttrGrid, sheetAttrs } from './RoleSheet';
import { BuffChips, BuffList } from './BuffBadges';
import { fillBuffText, getBuffDef } from '../../core/battle/battleBuffs';

const stripRichText = (s: string) => s.replace(/<\/?(?:color|size|b|i)(?:=[^>]*)?>/gi, '').trim();

function Tags({ unit, extra }: { unit: BattleUnit; extra: BattleHudExtraData | null }) {
  useLocale();
  const custom = extra?.unitBadges?.[unit.unitId];
  const labels = [
    ...(unit.role.poison > 0 ? [`<color=#64ff00>${tr('毒 ') + unit.role.poison}</color>`] : []),
    ...(unit.role.hurt > 0 ? [`<color=#ff4a3d>${tr('伤 ') + unit.role.hurt}</color>`] : []),
    // Declared buffs draw as icons unless they carry their own text; undeclared ids are never shown.
    ...Object.entries(unit.buffs ?? {}).flatMap(([k, n]) => {
      const def = n > 0 ? getBuffDef(k) : undefined;
      return def?.text && !def.hidden ? [fillBuffText(tMod(def.text), n)] : [];
    }),
    ...(custom ? toLuaArray<string>(custom).map((s) => tMod(s)) : []),
  ].filter((s) => stripRichText(s));
  const chips = <BuffChips unit={unit} limit={6} />;
  if (!labels.length) return chips;
  return (
    <>
      {chips}
      <span className="battle-tags" title={labels.map(stripRichText).join(' · ')}>
        {labels.map((s, i) => (
          <Fragment key={i}>
            {i > 0 && ' · '}
            {renderRichWuxiaText(s, 82)}
          </Fragment>
        ))}
      </span>
    </>
  );
}

function UnitLines({ unit, extra }: { unit: BattleUnit; extra: BattleHudExtraData | null }) {
  useLocale();
  const lines = toLuaArray<string>(extra?.unitLines?.[unit.unitId]);
  if (!lines.length) return null;
  return (
    <div className="battle-unit-lines">
      {lines.map((ln, i) => (
        <div key={i}>{renderRichWuxiaText(tMod(String(ln)))}</div>
      ))}
    </div>
  );
}

function formatEquipHint(item: ItemDef, hooks?: CoreHookInvoker | null): string | undefined {
  const bonuses: string[] = [];
  const push = (label: string, val?: number) => {
    if (val) bonuses.push(`${tr(label)}${val > 0 ? '+' : ''}${val}`);
  };
  push('攻击', item.attack);
  push('防御', item.defence);
  push('轻功', item.qinggong);
  push('生命', item.maxHp);
  push('内力', item.maxMp);
  push('拳掌', item.quanzhangGain);
  push('御剑', item.yujianGain);
  push('耍刀', item.shuadaoGain);
  push('特殊', item.qimenGain);
  push('暗器', item.anqiGain);
  push('医疗', item.healGain);
  push('用毒', item.usePoisonGain);
  push('解毒', item.dePoisonGain);
  push('抗毒', item.antiPoisonGain);
  push('攻击带毒', item.poisonAttack);
  push('武学', item.wuxueGain);
  push('品德', item.pindeGain);
  const desc = item.description ? tMod(item.description) : '';
  const defaultText = [desc, bonuses.join(' ')].filter(Boolean).join('\n');
  const raw = hooks?.hasHook('ui.getItemDescription')
    ? String(
        hooks.invokeHookSync('ui.getItemDescription', { item, defaultText }, () => defaultText) ??
          defaultText
      )
    : defaultText;
  const clean = stripRichText(raw);
  return clean || undefined;
}

function InspectGear({
  unit,
  items,
  hooks,
  styles,
}: {
  unit: BattleUnit;
  items: Map<string, ItemDef>;
  hooks?: CoreHookInvoker | null;
  styles?: Partial<Record<'weapon' | 'armor' | 'manual', RoleSheetItemStyle>>;
}) {
  useLocale();
  const role = unit.role;
  const weapon = role.weaponId ? items.get(role.weaponId) : undefined;
  const armor = role.armorId ? items.get(role.armorId) : undefined;
  const manual = role.xiulianItemId ? items.get(role.xiulianItemId) : undefined;
  const slots: Array<readonly ['weapon' | 'armor' | 'manual', typeof Sword, string, ItemDef | undefined]> = [
    ['weapon', Sword, tr('武器'), weapon],
    ['armor', Shield, tr('防具'), armor],
    ...(unit.team === 'player' || manual ? ([['manual', BookOpen, tr('修炼'), manual]] as const) : []),
  ];
  return (
    <div className="inspect-gear">
      {slots.map(([kind, Icon, label, item]) => {
        const slotStyle = styles?.[kind];
        const nameColor =
          slotStyle?.valueColor ??
          (item && hooks?.hasHook('ui.getItemNameColor')
            ? (hooks.invokeHookSync('ui.getItemNameColor', { item }, () => undefined) as string | undefined)
            : undefined);
        const hint = slotStyle?.hint ? tMod(slotStyle.hint) : item ? formatEquipHint(item, hooks) : undefined;
        return (
          <div key={kind} className="inspect-gear-row" title={hint}>
            <span className="inspect-gear-label" style={slotStyle?.labelColor ? { color: slotStyle.labelColor } : undefined}>
              <Icon size={13} />
              {label}
            </span>
            {item ? (
              <strong style={nameColor ? { color: nameColor } : undefined}>
                {tMod(item.name)}
                {kind === 'manual' && (
                  <small>
                    {' '}
                    {isManualSkillMaxed(role, item)
                      ? tr('已满级')
                      : `${role.expForItem}/${getManualStepExpNeeded(role, item, hooks)}`}
                    {item.makeItems?.length && item.expForMakeItem
                      ? ` · ${tr('炼制')} ${role.expForMakeItem ?? 0}/${getManualMakeExpNeeded(role, item)}`
                      : ''}
                  </small>
                )}
              </strong>
            ) : (
              <span className="inspect-gear-empty">{tr('未装备')}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function unitNameStyle(unit: BattleUnit, extra: BattleHudExtraData | null): React.CSSProperties | undefined {
  const color = extra?.unitNameColors?.[unit.unitId];
  return color ? { color } : undefined;
}

function PredictedHit({
  hit,
  index,
  extra,
  items,
  hooks,
}: {
  hit: Forecast;
  index: number;
  extra: BattleHudExtraData | null;
  items: Map<string, ItemDef>;
  hooks?: CoreHookInvoker | null;
}) {
  useLocale();
  const { unit, hpLoss, mpLoss } = hit;
  const role = unit.role;
  const eff = getEffectiveStats(role, items, hooks);
  // Show HP bar whenever hpLoss is present (even if mpLoss also applies); only switch to MP bar
  // for pure MP-drain skills where hpLoss is undefined.
  const mp = hpLoss === undefined && mpLoss !== undefined;
  const loss = mp ? mpLoss : hpLoss;
  const secondaryMpLoss = !mp && mpLoss !== undefined && mpLoss > 0 ? mpLoss : undefined;
  const val = mp ? role.mp : role.hp;
  const total = mp ? eff.maxMp : eff.maxHp;
  return (
    <div className="forecast-hit">
      <div className="ink-row">
        <Portrait name={tMod(role.name)} id={role.portraitId} />
        <b style={unitNameStyle(unit, extra)}>{tMod(role.name)}</b>
        <i>{tr('甲乙丙丁戊己庚辛壬癸')[index] ?? index + 1}</i>
      </div>
      <div className="ink-row forecast-stat">
        <span>{mp ? tr('内力') : tr('生命')}</span>
        {val}
        {loss !== undefined ? (
          <>
            <ArrowRight />
            <strong>{tr('约')} {Math.max(0, val - loss)}</strong>
          </>
        ) : (
          <> / {total}</>
        )}
      </div>
      <Meter value={val} total={total} kind={mp ? mpMeterKind(role.mpType) : 'hp'} delta={loss} />
      {loss !== undefined && (
        <div className="ink-row forecast-loss">
          {mp ? tr('预计削减') : tr('预估伤害')}
          <b>{tr('约')} {loss}</b>
          {secondaryMpLoss !== undefined && (
            <small> · {tr('内力')} -{secondaryMpLoss}</small>
          )}
        </div>
      )}
      <Tags unit={unit} extra={extra} />
    </div>
  );
}

const actionName = {
  move: '移动',
  item: '暗器',
  heal: '医疗',
  depoison: '解毒',
  use_poison: '用毒',
  skill: '出招',
  menu: '',
  animating: '',
};
function Aim({ tactics: t, extra }: { tactics: Tactics; extra: BattleHudExtraData | null }) {
  useLocale();
  const { battleUi: ui, activeMod, modExtensionRuntime: hooks, runtime } = useGameStore();
  const device = useControls((s) => s.device);
  const { unit, options: o, preview: p } = t;
  const aimItems = useMemo(() => buildItemMap(activeMod), [activeMod]);
  if (!unit || !o || !p) return null;
  const move = ui.mode === 'move',
    role = unit.role,
    eff = getEffectiveStats(role, aimItems, hooks);
  const count = Math.max(0, p.path.length - 1);
  const danger = p.valid && t.overlay.danger?.some((c) => cellKey(c) === cellKey(p.valid!));
  const steps = move ? getRemainingMovePoints(unit, activeMod, hooks) : 0;
  const item = ui.mode === 'item' ? activeMod.items.find((i) => i.id === ui.selectedItemId) : null;
  const range =
    ui.mode === 'item'
      ? getActionRange(eff.anqi, 'anqi', unit, hooks)
      : ui.mode === 'heal'
        ? getActionRange(eff.heal, 'heal', unit, hooks)
        : ui.mode === 'use_poison'
          ? getActionRange(eff.usePoison, 'use_poison', unit, hooks)
          : ui.mode === 'depoison'
            ? getActionRange(eff.dePoison, 'depoison', unit, hooks)
            : 0;
  const title =
    (o.skill?.name ? tMod(o.skill.name) : '') ||
    (item?.name ? tMod(item.name) : '') ||
    tr(actionName[ui.mode]);
  const remaining = item ? runtime?.inventory.find((i) => i.itemId === item.id)?.count : undefined;
  const cost = o.skill
    ? tr('内力 −') +
      Math.min(role.mp, getSkillNeedMp(o.skill, o.level)) +
      tr('　体力 −') +
      getSkillTiliCost(o.skill)
    : move
      ? danger
        ? tr('敌方威胁范围内')
        : tr('选择移动位置')
      : tr('射程 ') + range + tr(' 格') + (remaining === undefined ? '' : tr(' · 剩 ') + remaining + tr(' 件'));
  const keyboard = device === 'gamepad' || device === 'keyboard';
  const hint =
    device === 'touch'
      ? tr('轻触选格，按下方按钮确认')
      : keyboard
        ? tr('方向选格，确认执行')
        : t.locked
          ? tr('再点落点确认，右键取消')
          : tr('移至格上预览，点击锁定');
  return (
    <>
      <div className="battle-guide">
        <span>
          <i className={move ? 'reachable' : 'castable'} />
          {move ? tr('可移动') : tr('可施展')}
        </span>
        <span>
          <i className={move ? 'path' : o.support ? 'support' : 'affected'} />
          {move ? tr('移动路径') : o.support ? tr('援护范围') : tr('作用范围')}
        </span>
        {t.threats && (
          <span>
            <i className="threat" />
            {tr('敌方威胁')}
          </span>
        )}
      </div>
      <aside
        className={'tactical-card ink-paper ' + (move ? 'route-card' : 'forecast-card')}
        aria-live="polite"
      >
        {move ? (
          <>
            <h3>
              <Move />
              {title}
            </h3>
            <div className="battle-step">
              <strong>{count}</strong> / {steps} {tr('格')}
            </div>
            <Meter value={count} total={steps} kind="tl" />
            <b className={danger ? 'at-risk' : ''}>
              {danger ? tr('落点处于威胁范围') : count ? tr('落位后可出招') : tr('请选择落点')}
            </b>
            <small>
              {device === 'touch'
                ? tr('轻触选格，按下方按钮确认')
                : keyboard
                  ? tr('方向选格，确认移动')
                  : tr('点击移动，右键取消')}
            </small>
          </>
        ) : (
          <>
            <h3 className="ink-row">
              {o.support ? tr('援护预判') : ui.mode === 'skill' ? tr('攻击预判') : tr('行动预判')}
              <span>{p.hits.length} {tr('人')}</span>
            </h3>
            <small>
              {title} · {o.skill ? tr('范围 ') + p.affected.length + tr(' 格') : cost}
            </small>
            {o.effectLevel !== o.level && (
              <small className="at-risk">{tr('当前内力可发挥')} {o.effectLevel} {tr('级威力')}</small>
            )}
            <div data-scroll="" className="forecast-list">
              {p.hits.map((hit, i) => (
                <PredictedHit key={hit.unit.unitId} hit={hit} index={i} extra={extra} items={aimItems} hooks={hooks} />
              ))}
              {!p.hits.length && (
                <div className="forecast-empty">
                  {!o.centers.length
                    ? tr('射程内没有目标')
                    : !p.valid
                      ? tr('请选择施展位置')
                      : o.skill
                        ? tr('未覆盖目标，仍会消耗资源并结束行动')
                        : tr('请选择有效目标')}
                </div>
              )}
            </div>
            <small>
              {p.hits.some((h) => h.hpLoss !== undefined || h.mpLoss !== undefined)
                ? tr('实际伤害有浮动')
                : hint}
            </small>
          </>
        )}
      </aside>
      <div className="battle-decide">
        <div className="battle-choice">
          {!move && <SkillArt name={item ? tr('暗器') : (o.skill?.name ?? title)} category={o.skill?.category} iconUrl={item ? undefined : o.skill?.iconUrl} />}
          <div>
            <b>{move ? tr('移动 ') + count + tr(' 格') : title}</b>
            {o.skill && <small> {o.level} {tr('级')}</small>}
            <div className={danger && move ? 'at-risk' : ''}>{cost}</div>
          </div>
        </div>
        <button className="tactical-button" onClick={t.cancel}>
          <KeyHint keyName="Esc" action="back" />
          {tr('取消')}
        </button>
        <button
          className="tactical-ok"
          data-default
          data-aim
          disabled={!p.canCommit}
          onClick={() => t.confirm()}
        >
          <KeyHint keyName="Space / Enter" action="accept" />
          {move
            ? tr('移至此处')
            : o.skill
              ? p.valid && !p.hits.length
                ? tr('向空地出招')
                : tr('确认出招')
              : `${tr('确认')} ${tr(actionName[ui.mode])}`}
        </button>
      </div>
    </>
  );
}

function Summary() {
  useLocale();
  const summary = useGameStore((s) => s.battleResultSummary);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
    const timer = window.setTimeout(() => setReady(true), 500);
    return () => clearTimeout(timer);
  }, [summary]);
  if (!summary) return null;
  const resolve = () => {
    if (ready && useGameStore.getState().battleResultSummary === summary) summary.resolve();
  };
  const victory = summary.outcome === 'victory';
  return (
    <div
      className="ink-shade battle-result"
      data-layer="95"
      data-game-scope="result"
      role="dialog"
      aria-label={tr('战斗结算')}
      onClick={(e) => {
        if (e.target === e.currentTarget) resolve();
      }}
    >
      <section className="ink-dialog ink-paper">
        <h2 className="ink-sign">
          {victory ? tr('战斗胜利') : summary.outcome === 'retreated' ? tr('撤离战场') : tr('战斗失利')}
        </h2>
        <div data-scroll="" className="ink-scroll">
          {summary.lines.map((line, i) => (
            <div key={i}>{renderRichWuxiaText(tMod(line))}</div>
          ))}
        </div>
        <button
          className="ink-primary"
          data-command="back"
          data-default
          disabled={!ready}
          onClick={resolve}
        >
          {tr('确定')}
          <KeyHint keyName="Space / Enter" action="accept" />
        </button>
      </section>
    </div>
  );
}

export function BattleHUD({
  tactics: t,
  onDialogChange,
}: {
  tactics: Tactics;
  onDialogChange: (visible: boolean) => void;
}) {
  useLocale();
  const {
    battle,
    battleBanner,
    battleUi,
    battleLastSkillByUnit,
    battleLastSkillByRole,
    autoBattle,
    battleSpeed,
    battleResultSummary,
    activeMod,
    runtime,
    modExtensionRuntime: hooks,
    setBattleMode,
    toggleAutoBattle,
    toggleBattleSpeed,
    performBattleSelfItem,
    performBattleWait,
    performBattleRest,
    performBattleRetreat,
    invokeCustomLuaApi,
  } = useGameStore();
  const [bag, setBag] = useState(false);
  const [surrender, setSurrender] = useState(false);
  const [settings, setSettings] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const { unit: u, manual, selecting } = t;
  const menu = manual && !selecting;
  const hasDialog = (menu && bag) || surrender || t.log || settings || !!battleResultSummary;
  useEffect(() => {
    onDialogChange(hasDialog);
  }, [hasDialog, onDialogChange]);
  useEffect(() => {
    setBag(false);
    setHovered(null);
  }, [battleUi.mode, u?.unitId, manual]);
  useEffect(() => {
    if (battleResultSummary) {
      setSurrender(false);
      setSettings(false);
      t.setLog(false);
    }
  }, [battleResultSummary, t.setLog]);
  useCommands('battle-log', (cmd) => {
    if (cmd !== 'view') return false;
    t.setLog(false);
    return true;
  });
  const extra = useMemo(
    () =>
      battle && hooks?.hasHook('ui.getBattleHudExtra')
        ? (hooks.invokeHookSync(
            'ui.getBattleHudExtra',
            { battle, activeUnit: u ?? null },
            () => null
          ) as BattleHudExtraData | null)
        : null,
    [battle, u, hooks]
  );
  const skills = useMemo(
    () =>
      menu && u
        ? getUsableBattleSkills(u, activeMod, hooks).flatMap(({ skillId, level }) => {
            const def = activeMod.skills.find((s) => s.id === skillId);
            return def
              ? [{ def, level, ok: u.role.mp >= def.mpCost && u.role.tili >= getSkillMinTiliToUse(def) }]
              : [];
          })
        : [],
    [menu, u, activeMod, hooks]
  );
  const items = useMemo(() => buildItemMap(activeMod), [activeMod]);
  const canMove = useMemo(
    () =>
      !!(
        menu &&
        battle &&
        u &&
        !u.hasMoved &&
        getRemainingMovePoints(u, activeMod, hooks) > 0 &&
        getReachableCells(battle, u.unitId, activeMod, hooks).length
      ),
    [menu, battle, u, activeMod, hooks]
  );
  // MOD unit sheet of the inspect panel, asked once per battle state change.
  const sheet = useMemo(() => {
    const unit =
      battle && t.inspect && !selecting ? battle.units.find((o) => o.alive && o.unitId === t.inspect) : undefined;
    return unit && hooks?.hasHook('ui.getBattleInspectExtra')
      ? ((hooks.invokeHookSync('ui.getBattleInspectExtra', { battle, unit }, () => null) as
          | BattleInspectExtraData
          | null) ?? null)
      : null;
  }, [battle, t.inspect, selecting, hooks]);
  if (!battle || !runtime) return null;
  const turn = battle.status === 'ongoing';
  const badges = extra?.badges ? toLuaArray<BattleHudExtraBadge>(extra.badges) : [];
  const hiddenActs = new Set(toLuaArray<BattleActionKind>(extra?.hiddenActions));
  const disabledActs = new Set(toLuaArray<BattleActionKind>(extra?.disabledActions));
  const shown = (k: BattleActionKind) => !hiddenActs.has(k);
  const off = (k: BattleActionKind) => disabledActs.has(k) || undefined;
  const modActions = toLuaArray<BattleHudExtraAction>(extra?.actions).filter((a) => a && a.id && a.actionApi);
  const inspect =
    t.inspect && !selecting ? battle.units.find((o) => o.alive && o.unitId === t.inspect) : undefined;
  const sheetAttrList = sheetAttrs(sheet);
  const sheetActions = toLuaArray<RolePanelExtraAction>(sheet?.actions).filter((a) => a && a.id && a.actionApi);
  const autoOnly = !!battle.recorded || !!activeMod.jyx2Meta?.autoBattleOnly;
  const tip = skills.find((s) => s.def.id === hovered);
  const stats = tip ? getSkillParamsForLevel(tip.def, tip.level) : null;
  const lastSkillId = u
    ? (battleLastSkillByUnit[u.unitId] ?? battleLastSkillByRole[u.role.characterId])
    : undefined;
  const lastUsableIndex = lastSkillId
    ? skills.findIndex((s) => s.def.id === lastSkillId && s.ok)
    : -1;
  const index = lastUsableIndex >= 0 ? lastUsableIndex : skills.findIndex((s) => s.ok);
  const message = battleBanner || (!autoBattle && u?.team === 'enemy' && turn ? tr('敌方回合') : '');
  const role = u?.role;
  const activeEff = role ? getEffectiveStats(role, items, hooks) : null;

  return (
    <>
      <section
        className={'tactical-hud ' + (selecting ? 'aiming' : '')}
        data-game-scope="tactical"
        data-layer="10"
        data-camera
        data-cursor={selecting || undefined}
        key={(u?.unitId || '') + battleUi.mode + manual + u?.hasMoved}
      >
        <header className="battle-top">
          <div className="battle-heading">
            <span className="round-stamp">{battle.round}</span>
            <div>
              <h2>{tMod(battle.battleName)}</h2>
              <small>
                {tr('第')} {battle.round} {tr('回合 ·')}{' '}
                {autoBattle ? tr('自动战斗') : u?.team === 'enemy' ? tr('敌方行动') : tr('我方行动')}
              </small>
            </div>
          </div>
          <div className="battle-order" aria-label={tr('行动顺序')}>
            {battle.turnOrder.map((id) => {
              const o = battle.units.find((v) => v.unitId === id);
              if (!o?.alive) return null;
              const speed = getEffectiveStats(o.role, items, hooks).qinggong;
              return (
                <button
                  key={id}
                  onClick={() => t.focus(id)}
                  className={o.team + (o.hasActed ? ' acted' : '') + (o === u ? ' current' : '')}
                  title={tMod(o.role.name) + tr(' · 轻功 ') + speed + (o.hasActed ? tr(' · 已行动') : '')}
                >
                  <Portrait name={tMod(o.role.name)} id={o.role.portraitId} />
                  <span>{speed}</span>
                </button>
              );
            })}
          </div>
          <div className="battle-tools">
            <button
              data-key="t"
              aria-label={tr('敌方范围')}
              title={tr('敌方移动后可用武功的覆盖范围')}
              aria-pressed={t.threats}
              onClick={() => t.setThreats((v) => !v)}
            >
              <ScanEye />
              <span>{tr('敌方范围')}</span>
              <KeyHint keyName="T" action="alt" />
            </button>
            <button data-key="v" disabled={battle.recorded} onClick={toggleBattleSpeed} aria-label={tr('切换战斗速度')}>
              <FastForward />
              {battleSpeed}×
            </button>
            <button
              data-key="e"
              data-command="info"
              disabled={autoOnly}
              title={autoOnly ? tr('当前模组仅支持自动战斗') : tr('自动战斗')}
              aria-pressed={autoBattle}
              onClick={toggleAutoBattle}
            >
              <Swords />
              {tr('自动')}
              <KeyHint keyName="E" action="info" />
            </button>
          </div>
        </header>
        <div className="battle-edge">
          {extra?.title && <span className="battle-title">{renderRichWuxiaText(tMod(String(extra.title)))}</span>}
          {battle.canRetreat && turn && (
            <button data-key="p" className="tactical-button" onClick={() => setSurrender(true)}>
              <Flag />
              {tr('投降')}
            </button>
          )}
          {badges.map((b, i) => (
            <span key={i} style={{ color: b.color }}>
              {tMod(b.label)} {tMod(b.value)}
            </span>
          ))}
        </div>
        {message && (
          <div className="battle-banner ink-sign" key={message}>
            {message}
          </div>
        )}
        {t.threats && !selecting && (
          <div className="battle-guide">
            <span>
              <ShieldAlert />
              {tr('敌方威胁范围')}
            </span>
          </div>
        )}
        <div className="battle-journal">
          <button className="tactical-button" data-key="l" onClick={() => t.setLog(true)}>
            <ScrollText />
            {tr('战报')}
            <KeyHint keyName="L" action="view" />
            <ChevronRight />
          </button>
          <button
            className="tactical-button"
            title={tr('镜头回正 · Shift + Q / E 旋转 · Shift + WASD 平移')}
            aria-label={tr('镜头回正')}
            onClick={t.center}
          >
            <Crosshair />
            <KeyHint keyName="Home" action="center" />
          </button>
          <button
            className="tactical-button"
            data-key="o"
            data-command="start"
            aria-label={tr('游戏设置')}
            title={tr('游戏设置')}
            onClick={() => setSettings(true)}
          >
            <Settings />
            <KeyHint keyName="O" action="start" />
          </button>
          {battle.logs.length > 0 && <span>{tMod(battle.logs.at(-1))}</span>}
        </div>
        {inspect && (() => {
          const inspectEff = getEffectiveStats(inspect.role, items, hooks);
          const showInspectGear = sheet?.showEquipment !== false;
          const inspectVitalsStyles =
            extra?.unitVitalsStyles?.[inspect.unitId] || sheet?.vitalsStyles
              ? { ...extra?.unitVitalsStyles?.[inspect.unitId], ...sheet?.vitalsStyles }
              : undefined;
          return (
          <aside className={'inspect-card tactical-card ink-paper' + (sheet ? ' inspect-sheet' : '')}>
            <div className="ink-row">
              <Portrait id={inspect.role.portraitId} name={tMod(inspect.role.name)} />
              <h3 style={unitNameStyle(inspect, extra)}>{tMod(inspect.role.name)}</h3>
              <button className="inspect-close" aria-label={tr('关闭详情')} onClick={t.cancel}>
                <X />
              </button>
            </div>
            <div className="ink-row">
              <b>
                {inspect.team === 'enemy' ? tr('敌方') : tr('我方')} · {inspect.role.level} {tr('级')}
              </b>
              {tr('轻功')} {inspectEff.qinggong}
            </div>
            <Vitals
              role={{ ...inspect.role, maxHp: inspectEff.maxHp, maxMp: inspectEff.maxMp }}
              styles={inspectVitalsStyles}
            />
            <Tags unit={inspect} extra={extra} />
            <BuffList unit={inspect} />
            <UnitLines unit={inspect} extra={extra} />
            {!sheet && showInspectGear && (
              <InspectGear unit={inspect} items={items} hooks={hooks} />
            )}
            {sheet && (
              <div className="inspect-body" data-scroll="" key={inspect.unitId}>
                {toLuaArray<string>(sheet.lines).map((ln, i) => (
                  <div key={i} className="battle-unit-lines">
                    {renderRichWuxiaText(tMod(String(ln)))}
                  </div>
                ))}
                {showInspectGear && (
                  <InspectGear
                    unit={inspect}
                    items={items}
                    hooks={hooks}
                    styles={sheet.equipSlotStyles}
                  />
                )}
                {sheetAttrList.length > 0 && (
                  <>
                    {sheet.attrsTitle && <h4>{tMod(sheet.attrsTitle)}</h4>}
                    <SheetAttrGrid attrs={sheetAttrList} className="inspect-attrs" columns={sheet.attrColumns ?? 2} rowColumns={sheet.attrRowColumns} />
                  </>
                )}
                <RoleSheetPages
                  compact
                  skills={inspect.role.skills}
                  extra={sheet}
                  showSkills={sheet.showSkills !== false}
                  skillsTitle={
                    <>
                      {tr('武功')} {inspect.role.skills.length}
                      {sheet.maxSkillCount ? '/' + sheet.maxSkillCount : ''}
                    </>
                  }
                />
                {sheetActions.length > 0 && (
                  <div className="inspect-actions">
                    {sheetActions.map((a) => (
                      <button
                        key={a.id}
                        className="ink-btn"
                        disabled={a.disabled || undefined}
                        title={a.hint ? tMod(a.hint) : undefined}
                        onClick={() => void invokeCustomLuaApi(a.actionApi, [inspect.unitId])}
                      >
                        {tMod(a.label)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
          );
        })()}
        {menu && u && role && (() => {
          const hasMoveDefault = canMove && shown('move');
          const hasItemDefault = !hasMoveDefault && index === -1 && shown('item');
          return (
          <nav
            className="battle-actions"
            aria-label={tr('战斗指令')}
            onFocusCapture={(e) => {
              if (e.target instanceof HTMLButtonElement) t.rememberRightAction(e.target);
            }}
          >
            {canMove && shown('move') && (
              <button data-key="m" data-default disabled={off('move')} onClick={() => setBattleMode({ mode: 'move' })}>
                <Move />
                {tr('移动')}
                <KeyHint keyName="M" />
              </button>
            )}
            {(activeEff?.usePoison ?? role.usePoison) >= 20 && role.tili >= 10 && shown('use_poison') && (
              <button disabled={off('use_poison')} onClick={() => setBattleMode({ mode: 'use_poison' })}>
                <SkillArt name="用毒" />
                {tr('用毒')}
              </button>
            )}
            {(activeEff?.dePoison ?? role.dePoison) >= 20 && role.tili >= 10 && shown('depoison') && (
              <button disabled={off('depoison')} onClick={() => setBattleMode({ mode: 'depoison' })}>
                <SkillArt name="解毒" />
                {tr('解毒')}
              </button>
            )}
            {(activeEff?.heal ?? role.heal) >= 20 && role.tili >= 50 && shown('heal') && (
              <button disabled={off('heal')} onClick={() => setBattleMode({ mode: 'heal' })}>
                <SkillArt name="医疗" />
                {tr('医疗')}
              </button>
            )}
            {shown('item') && (
              <button
                data-key="b"
                data-default={hasItemDefault || undefined}
                disabled={off('item')}
                onClick={() => setBag(true)}
              >
                <Backpack />
                {tr('物品')}
                <KeyHint keyName="B" />
              </button>
            )}
            {!isLastUnactedRole(battle, u.unitId) && shown('wait') && (
              <button data-key="x" disabled={off('wait')} onClick={performBattleWait}>
                <Hourglass />
                {tr('等待')}
                <KeyHint keyName="X" />
              </button>
            )}
            {shown('rest') && (
              <button
                data-key="c"
                data-default={(!hasMoveDefault && index === -1 && !shown('item')) || undefined}
                disabled={off('rest')}
                onClick={performBattleRest}
              >
                <Moon />
                {tr('休息')}
                <KeyHint keyName="C" />
              </button>
            )}
            {modActions.map((a) => (
              <button
                key={'mod_' + a.id}
                disabled={a.disabled || undefined}
                title={a.hint ? tMod(a.hint) : undefined}
                onClick={() => void invokeCustomLuaApi(a.actionApi, [u.unitId])}
              >
                <SkillArt name={a.label} />
                {tMod(a.label)}
              </button>
            ))}
            {u.hasMoved && Boolean(u.turnStartPos) && (
              <button onClick={t.cancel}>
                <Undo2 />
                {tr('撤销')}<span>{tr('移动')}</span>
              </button>
            )}
          </nav>
          );
        })()}
        <footer
          className={
            'battle-dock' +
            (u &&
            (toLuaArray<string>(extra?.unitLines?.[u.unitId]).length > 0 ||
              Boolean(extra?.activeHurtText?.trim()))
              ? ' has-mid'
              : '') +
            (!manual ? ' is-auto' : '')
          }
        >
          {role && u && (
            <div className={'battle-actor ' + u.team}>
              <Portrait name={tMod(role.name)} id={role.portraitId} />
              <div>
                <div className="actor-title">
                  <b style={unitNameStyle(u, extra)}>{tMod(role.name)}</b>
                  <small>{role.level} {tr('级')}</small>
                  {u.hasMoved && (
                    <span>
                      <Footprints />
                      {tr('已移动')}
                    </span>
                  )}
                  <Tags unit={u} extra={extra} />
                </div>
                <div
                  className="actor-status"
                  style={
                    {
                      '--hp-ink': extra?.hpColor || undefined,
                      '--mp-ink':
                        role.mpType === 'yin'
                          ? '#d5c3ee'
                          : role.mpType === 'yang'
                            ? '#eaca96'
                            : undefined,
                    } as React.CSSProperties
                  }
                >
                  <Vitals
                    role={
                      activeEff
                        ? { ...role, maxHp: activeEff.maxHp, maxMp: activeEff.maxMp }
                        : role
                    }
                    styles={extra?.unitVitalsStyles?.[u.unitId]}
                  />
                </div>
              </div>
            </div>
          )}
          {u &&
            (toLuaArray<string>(extra?.unitLines?.[u.unitId]).length > 0 ||
              Boolean(extra?.activeHurtText?.trim())) && (
            <div className="battle-dock-mid">
              {extra?.activeHurtText?.trim() && (
                <div className="battle-active-hurt">{renderRichWuxiaText(tMod(extra.activeHurtText.trim()))}</div>
              )}
              <UnitLines unit={u} extra={extra} />
            </div>
          )}
          {menu && shown('attack') && (
            <div className="battle-skills" aria-label={tr('武功')}>
              {skills.map(({ def, level, ok }, i) => {
                const needMp = getSkillNeedMp(def, level);
                const skillKey = i < 9 ? String(i + 1) : i === 9 ? '0' : undefined;
                return (
                <button
                  key={def.id}
                  data-skill-id={def.id}
                  data-default={(!(canMove && shown('move')) && index === i) || undefined}
                  disabled={!ok || disabledActs.has('attack')}
                  data-key={skillKey}
                  title={`${tMod(def.name)} · ${level}${tr('级')} · ${tr('内力')}${needMp}`}
                  onPointerEnter={() => setHovered(def.id)}
                  onPointerLeave={() => setHovered(null)}
                  onFocus={() => setHovered(def.id)}
                  onBlur={() => setHovered(null)}
                  onClick={() => setBattleMode({ mode: 'skill', selectedSkillId: def.id })}
                >
                  <span className="skill-slot">
                    <SkillArt name={def.name} category={def.category} iconUrl={def.iconUrl} />
                    {skillKey && <KeyHint keyName={skillKey} />}
                    <span className="skill-lv">L{level}</span>
                    {needMp > 0 && <span className="skill-mp">{needMp}</span>}
                  </span>
                  <b className="skill-name">{tMod(def.name)}</b>
                </button>
                );
              })}
            </div>
          )}
          {tip && stats && (
            <div className="battle-tip">
              <b>{tMod(tip.def.name)}</b>　{tip.level} {tr('级 内力')} {getSkillNeedMp(tip.def, tip.level)}　{tr('体力')}{' '}
              {getSkillTiliCost(tip.def)}
              <span>
                　{tr('射程')} {stats.castRange}　{tr('范围')} {stats.coverSize}　{tr('威力')} {stats.power}
              </span>
              {!tip.ok && (
                <em>
                  {(role?.mp ?? 0) < tip.def.mpCost
                    ? tr('内力不足')
                    : tr('体力需达 ') + getSkillMinTiliToUse(tip.def)}
                </em>
              )}
            </div>
          )}
          {selecting && <Aim tactics={t} extra={extra} />}
          {!manual && <div className="battle-playing">{tMod(battle.logs.at(-1))}</div>}
        </footer>
      </section>
      {menu && bag && (
        <BagModal
          onClose={() => setBag(false)}
          battleItemSelect={{
            onUseConsumable: (id) => {
              setBag(false);
              performBattleSelfItem(id);
            },
            onSelectAnqi: (id) => {
              setBag(false);
              if (hiddenActs.has('anqi') || disabledActs.has('anqi')) return;
              setBattleMode({ mode: 'item', selectedItemId: id });
            },
          }}
        />
      )}
      {surrender && (
        <Confirm
          title={tr('投降')}
          risk
          cancel={() => setSurrender(false)}
          confirm={() => {
            setSurrender(false);
            performBattleRetreat();
          }}
          yes={tr('确定投降')}
        >
          {tr('确定投降并放弃本场战斗？')}
        </Confirm>
      )}
      {t.log && (
        <div
          className="ink-shade"
          data-game-scope="battle-log"
          data-layer="85"
          role="dialog"
          aria-label={tr('战报')}
        >
          <section className="ink-dialog ink-paper">
            <div className="ink-row">
              <h2>{tr('战报')}</h2>
              <Back onClick={() => t.setLog(false)} primary keys="l" />
            </div>
            <div data-scroll="" className="ink-scroll battle-log">
              {battle.logs.length
                ? battle.logs
                    .slice()
                    .reverse()
                    .map((line, i) => <div key={i}>{renderRichWuxiaText(tMod(line))}</div>)
                : tr('尚未交手')}
            </div>
          </section>
        </div>
      )}
      {settings && <GameSettings onBack={() => setSettings(false)} />}
      {battleResultSummary && <Summary />}
    </>
  );
}
