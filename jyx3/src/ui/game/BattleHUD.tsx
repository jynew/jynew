import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Backpack,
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
  ShieldAlert,
  Swords,
  Undo2,
  X,
} from 'lucide-react';
import {
  getActionRange,
  getMovePoints,
  getReachableCells,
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
  type BattleHudExtraBadge,
  type BattleHudExtraData,
} from '../../core/extensions/coreHookTypes';
import { buildItemMap, getEffectiveStats } from '../../core/rpg/roleLogic';
import { useGameStore } from '../../store/gameStore';
import { KeyHint, Back } from './controls/Controls';
import { useControls } from './controls/controlStore';
import { useCommands } from './controls/navigation';
import { Confirm, Meter, Portrait, SkillArt, Vitals } from './Ink';
import { BagModal } from './GameModals';
import { GameSettings } from './GameSettings';
import type { Tactics } from './useTactics';
import './battle.css';

function Tags({ unit, extra }: { unit: BattleUnit; extra: BattleHudExtraData | null }) {
  const custom = extra?.unitBadges?.[unit.unitId];
  const labels = [
    ...(unit.role.poison > 0 ? ['毒 ' + unit.role.poison] : []),
    ...(unit.role.hurt > 0 ? ['伤 ' + unit.role.hurt] : []),
    ...Object.entries(unit.buffs ?? {})
      .filter(([, n]) => n > 0)
      .map(([k, n]) => k + ' ' + n),
    ...(custom ? toLuaArray<string>(custom) : []),
  ];
  if (!labels.length) return null;
  return (
    <span className="battle-tags" title={labels.join(' · ')}>
      {labels.join(' · ')}
    </span>
  );
}

function PredictedHit({
  hit,
  index,
  extra,
}: {
  hit: Forecast;
  index: number;
  extra: BattleHudExtraData | null;
}) {
  const { unit, hpLoss, mpLoss } = hit;
  const role = unit.role;
  const mp = mpLoss !== undefined;
  const loss = mpLoss ?? hpLoss;
  const val = mp ? role.mp : role.hp;
  return (
    <div className="forecast-hit">
      <div className="ink-row">
        <Portrait name={role.name} id={role.portraitId} />
        <b>{role.name}</b>
        <i>{'甲乙丙丁戊己庚辛壬癸'[index] ?? index + 1}</i>
      </div>
      <div className="ink-row forecast-stat">
        <span>{mp ? '内力' : '生命'}</span>
        {val}
        {loss !== undefined ? (
          <>
            <ArrowRight />
            <strong>约 {Math.max(0, val - loss)}</strong>
          </>
        ) : (
          <> / {mp ? role.maxMp : role.maxHp}</>
        )}
      </div>
      <Meter value={val} total={mp ? role.maxMp : role.maxHp} kind={mp ? 'mp' : 'hp'} delta={loss} />
      {loss !== undefined && (
        <div className="ink-row forecast-loss">
          {mp ? '预计削减' : '预估伤害'}
          <b>约 {loss}</b>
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
  const { battleUi: ui, activeMod, modExtensionRuntime: hooks, runtime } = useGameStore();
  const device = useControls((s) => s.device);
  const { unit, options: o, preview: p } = t;
  if (!unit || !o || !p) return null;
  const move = ui.mode === 'move',
    role = unit.role;
  const count = Math.max(0, p.path.length - 1);
  const danger = p.valid && t.overlay.danger?.some((c) => cellKey(c) === cellKey(p.valid!));
  const steps = move ? getMovePoints(unit, activeMod, hooks) : 0;
  const item = ui.mode === 'item' ? activeMod.items.find((i) => i.id === ui.selectedItemId) : null;
  const range =
    ui.mode === 'item'
      ? getActionRange(role.anqi, 'anqi', unit, hooks)
      : ui.mode === 'heal'
        ? getActionRange(role.heal, 'heal', unit, hooks)
        : ui.mode === 'use_poison'
          ? getActionRange(role.usePoison, 'use_poison', unit, hooks)
          : ui.mode === 'depoison'
            ? getActionRange(role.dePoison, 'depoison', unit, hooks)
            : 0;
  const title = o.skill?.name || item?.name || actionName[ui.mode];
  const remaining = item ? runtime?.inventory.find((i) => i.itemId === item.id)?.count : undefined;
  const cost = o.skill
    ? '内力 −' +
      Math.min(role.mp, getSkillNeedMp(o.skill, o.level)) +
      '　体力 −' +
      getSkillTiliCost(o.skill)
    : move
      ? danger
        ? '敌方威胁范围内'
        : '选择移动位置'
      : '射程 ' + range + ' 格' + (remaining === undefined ? '' : ' · 剩 ' + remaining + ' 件');
  const keyboard = device === 'gamepad' || device === 'keyboard';
  const hint =
    device === 'touch'
      ? '轻触选格，按下方按钮确认'
      : keyboard
        ? '方向选格，确认执行'
        : t.locked
          ? '再点落点确认，右键取消'
          : '移至格上预览，点击锁定';
  return (
    <>
      <div className="battle-guide">
        <span>
          <i className={move ? 'reachable' : 'castable'} />
          {move ? '可移动' : '可施展'}
        </span>
        <span>
          <i className={move ? 'path' : o.support ? 'support' : 'affected'} />
          {move ? '移动路径' : o.support ? '援护范围' : '作用范围'}
        </span>
        {t.threats && (
          <span>
            <i className="threat" />
            敌方威胁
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
              <strong>{count}</strong> / {steps} 格
            </div>
            <Meter value={count} total={steps} kind="tl" />
            <b className={danger ? 'at-risk' : ''}>
              {danger ? '落点处于威胁范围' : count ? '落位后可出招' : '请选择落点'}
            </b>
            <small>
              {device === 'touch'
                ? '轻触选格，按下方按钮确认'
                : keyboard
                  ? '方向选格，确认移动'
                  : '点击移动，右键取消'}
            </small>
          </>
        ) : (
          <>
            <h3 className="ink-row">
              {o.support ? '援护预判' : ui.mode === 'skill' ? '攻击预判' : '行动预判'}
              <span>{p.hits.length} 人</span>
            </h3>
            <small>
              {title} · {o.skill ? '范围 ' + p.affected.length + ' 格' : cost}
            </small>
            {o.effectLevel !== o.level && (
              <small className="at-risk">当前内力可发挥 {o.effectLevel} 级威力</small>
            )}
            <div data-scroll="" className="forecast-list">
              {p.hits.map((hit, i) => (
                <PredictedHit key={hit.unit.unitId} hit={hit} index={i} extra={extra} />
              ))}
              {!p.hits.length && (
                <div className="forecast-empty">
                  {!o.centers.length
                    ? '射程内没有目标'
                    : !p.valid
                      ? '请选择施展位置'
                      : o.skill
                        ? '未覆盖目标，仍会消耗资源并结束行动'
                        : '请选择有效目标'}
                </div>
              )}
            </div>
            <small>
              {p.hits.some((h) => h.hpLoss !== undefined || h.mpLoss !== undefined)
                ? '实际伤害有浮动'
                : hint}
            </small>
          </>
        )}
      </aside>
      <div className="battle-decide">
        <div className="battle-choice">
          {!move && <SkillArt name={item ? '暗器' : title} category={o.skill?.category} />}
          <div>
            <b>{move ? '移动 ' + count + ' 格' : title}</b>
            {o.skill && <small> {o.level} 级</small>}
            <div className={danger && move ? 'at-risk' : ''}>{cost}</div>
          </div>
        </div>
        <button className="tactical-button" onClick={t.cancel}>
          <KeyHint keyName="Esc" action="back" />
          取消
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
            ? '移至此处'
            : o.skill
              ? p.valid && !p.hits.length
                ? '向空地出招'
                : '确认出招'
              : '确认' + actionName[ui.mode]}
        </button>
      </div>
    </>
  );
}

function Summary() {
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
      aria-label="战斗结算"
      onClick={(e) => {
        if (e.target === e.currentTarget) resolve();
      }}
    >
      <section className="ink-dialog ink-paper">
        <h2 className="ink-sign">
          {victory ? '战斗胜利' : summary.outcome === 'retreated' ? '撤离战场' : '战斗失利'}
        </h2>
        <div data-scroll="" className="ink-scroll">
          {summary.lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
        <button
          className="ink-primary"
          data-command="back"
          data-default
          disabled={!ready}
          onClick={resolve}
        >
          确定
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
  const {
    battle,
    battleBanner,
    battleUi,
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
        getMovePoints(u, activeMod, hooks) > 0 &&
        getReachableCells(battle, u.unitId, activeMod, hooks).length
      ),
    [menu, battle, u, activeMod, hooks]
  );
  if (!battle || !runtime) return null;
  const turn = battle.status === 'ongoing';
  const badges = extra?.badges ? toLuaArray<BattleHudExtraBadge>(extra.badges) : [];
  const inspect =
    t.inspect && !selecting ? battle.units.find((o) => o.alive && o.unitId === t.inspect) : undefined;
  const autoOnly = !!activeMod.jyx2Meta?.autoBattleOnly;
  const tip = skills.find((s) => s.def.id === hovered);
  const stats = tip ? getSkillParamsForLevel(tip.def, tip.level) : null;
  const index = skills.findIndex((s) => s.ok);
  const message = battleBanner || (!autoBattle && u?.team === 'enemy' && turn ? '敌方回合' : '');
  const role = u?.role;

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
              <h2>{battle.battleName}</h2>
              <small>
                第 {battle.round} 回合 ·{' '}
                {autoBattle ? '自动战斗' : u?.team === 'enemy' ? '敌方行动' : '我方行动'}
              </small>
            </div>
          </div>
          <div className="battle-order" aria-label="行动顺序">
            {battle.turnOrder.map((id) => {
              const o = battle.units.find((v) => v.unitId === id);
              if (!o?.alive) return null;
              const speed = getEffectiveStats(o.role, items, hooks).qinggong;
              return (
                <button
                  key={id}
                  onClick={() => t.focus(id)}
                  className={o.team + (o.hasActed ? ' acted' : '') + (o === u ? ' current' : '')}
                  title={o.role.name + ' · 轻功 ' + speed + (o.hasActed ? ' · 已行动' : '')}
                >
                  <Portrait name={o.role.name} id={o.role.portraitId} />
                  <span>{speed}</span>
                </button>
              );
            })}
          </div>
          <div className="battle-tools">
            <button
              data-key="t"
              aria-label="敌方范围"
              title="敌方移动后可用武功的覆盖范围"
              aria-pressed={t.threats}
              onClick={() => t.setThreats((v) => !v)}
            >
              <ScanEye />
              <span>敌方范围</span>
              <KeyHint keyName="T" action="alt" />
            </button>
            <button data-key="v" onClick={toggleBattleSpeed} aria-label="切换战斗速度">
              <FastForward />
              {battleSpeed}×
            </button>
            <button
              data-key="e"
              data-command="info"
              disabled={autoOnly}
              title={autoOnly ? '当前模组仅支持自动战斗' : '自动战斗'}
              aria-pressed={autoBattle}
              onClick={toggleAutoBattle}
            >
              <Swords />
              自动
              <KeyHint keyName="E" action="info" />
            </button>
          </div>
        </header>
        <div className="battle-edge">
          {battle.canRetreat && turn && (
            <button data-key="p" className="tactical-button" onClick={() => setSurrender(true)}>
              <Flag />
              投降
            </button>
          )}
          {badges.map((b, i) => (
            <span key={i} style={{ color: b.color }}>
              {b.label} {b.value}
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
              敌方威胁范围
            </span>
          </div>
        )}
        <div className="battle-journal">
          <button className="tactical-button" data-key="l" onClick={() => t.setLog(true)}>
            <ScrollText />
            战报
            <KeyHint keyName="L" action="view" />
            <ChevronRight />
          </button>
          <button
            className="tactical-button"
            title="镜头回正 · Shift + Q / E 旋转 · Shift + WASD 平移"
            aria-label="镜头回正"
            onClick={t.center}
          >
            <Crosshair />
            <KeyHint keyName="Home" action="center" />
          </button>
          <button
            className="tactical-button"
            data-key="o"
            data-command="start"
            aria-label="游戏设置"
            title="游戏设置"
            onClick={() => setSettings(true)}
          >
            <Settings />
            <KeyHint keyName="O" action="start" />
          </button>
          {battle.logs.length > 0 && <span>{battle.logs.at(-1)}</span>}
        </div>
        {inspect && (
          <aside className="inspect-card tactical-card ink-paper">
            <div className="ink-row">
              <Portrait id={inspect.role.portraitId} name={inspect.role.name} />
              <h3>{inspect.role.name}</h3>
              <button aria-label="关闭详情" onClick={t.cancel}>
                <X />
              </button>
            </div>
            <div className="ink-row">
              <b>
                {inspect.team === 'enemy' ? '敌方' : '我方'} · {inspect.role.level} 级
              </b>
              轻功 {getEffectiveStats(inspect.role, items, hooks).qinggong}
            </div>
            <Vitals role={inspect.role} />
            <Tags unit={inspect} extra={extra} />
          </aside>
        )}
        {menu && u && role && (
          <nav className="battle-actions" aria-label="战斗指令">
            {canMove && (
              <button data-key="m" data-default onClick={() => setBattleMode({ mode: 'move' })}>
                <Move />
                移动
              </button>
            )}
            {role.usePoison >= 20 && role.tili >= 10 && (
              <button onClick={() => setBattleMode({ mode: 'use_poison' })}>
                <SkillArt name="用毒" />
                用毒
              </button>
            )}
            {role.dePoison >= 20 && role.tili >= 10 && (
              <button onClick={() => setBattleMode({ mode: 'depoison' })}>
                <SkillArt name="解毒" />
                解毒
              </button>
            )}
            {role.heal >= 20 && role.tili >= 50 && (
              <button onClick={() => setBattleMode({ mode: 'heal' })}>
                <SkillArt name="医疗" />
                医疗
              </button>
            )}
            <button
              data-key="b"
              data-default={(!canMove && index === -1) || undefined}
              onClick={() => setBag(true)}
            >
              <Backpack />
              物品
            </button>
            {!isLastUnactedRole(battle, u.unitId) && (
              <button onClick={performBattleWait}>
                <Hourglass />
                等待
              </button>
            )}
            <button onClick={performBattleRest}>
              <Moon />
              休息
            </button>
            {u.hasMoved && (
              <button onClick={t.cancel}>
                <Undo2 />
                撤销<span>移动</span>
              </button>
            )}
          </nav>
        )}
        <footer className="battle-dock">
          {role && u && (
            <div className={'battle-actor ' + u.team}>
              <Portrait name={role.name} id={role.portraitId} />
              <div>
                <div className="actor-title">
                  <b>{role.name}</b>
                  <small>{role.level} 级</small>
                  {u.hasMoved && (
                    <span>
                      <Footprints />
                      已移动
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
                  <Vitals role={role} />
                </div>
              </div>
            </div>
          )}
          {menu && (
            <div className="battle-skills" aria-label="武功">
              {skills.map(({ def, level, ok }, i) => (
                <button
                  key={def.id}
                  data-default={(!canMove && index === i) || undefined}
                  disabled={!ok}
                  data-key={i < 9 ? String(i + 1) : undefined}
                  onPointerEnter={() => setHovered(def.id)}
                  onPointerLeave={() => setHovered(null)}
                  onFocus={() => setHovered(def.id)}
                  onBlur={() => setHovered(null)}
                  onClick={() => setBattleMode({ mode: 'skill', selectedSkillId: def.id })}
                >
                  <SkillArt name={def.name} category={def.category} />
                  <div>
                    <b>{def.name}</b>
                    <small>
                      {level} 级 · 内力 {getSkillNeedMp(def, level)}
                    </small>
                  </div>
                  {i < 9 && <KeyHint keyName={String(i + 1)} />}
                </button>
              ))}
            </div>
          )}
          {tip && stats && (
            <div className="battle-tip">
              <b>{tip.def.name}</b>　{tip.level} 级　内力 {getSkillNeedMp(tip.def, tip.level)}　体力{' '}
              {getSkillTiliCost(tip.def)}
              <span>
                　射程 {stats.castRange}　范围 {stats.coverSize}　威力 {stats.power}
              </span>
              {!tip.ok && (
                <em>
                  {(role?.mp ?? 0) < tip.def.mpCost
                    ? '内力不足'
                    : '体力需达 ' + getSkillMinTiliToUse(tip.def)}
                </em>
              )}
            </div>
          )}
          {selecting && <Aim tactics={t} extra={extra} />}
          {!manual && <div className="battle-playing">{battle.logs.at(-1)}</div>}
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
              setBattleMode({ mode: 'item', selectedItemId: id });
            },
          }}
        />
      )}
      {surrender && (
        <Confirm
          title="投降"
          risk
          cancel={() => setSurrender(false)}
          confirm={() => {
            setSurrender(false);
            performBattleRetreat();
          }}
          yes="确定投降"
        >
          确定投降并放弃本场战斗？
        </Confirm>
      )}
      {t.log && (
        <div
          className="ink-shade"
          data-game-scope="battle-log"
          data-layer="85"
          role="dialog"
          aria-label="战报"
        >
          <section className="ink-dialog ink-paper">
            <div className="ink-row">
              <h2>战报</h2>
              <Back onClick={() => t.setLog(false)} primary keys="l" />
            </div>
            <div data-scroll="" className="ink-scroll battle-log">
              {battle.logs.length
                ? battle.logs
                    .slice()
                    .reverse()
                    .map((line, i) => <div key={i}>{line}</div>)
                : '尚未交手'}
            </div>
          </section>
        </div>
      )}
      {settings && <GameSettings onBack={() => setSettings(false)} />}
      {battleResultSummary && <Summary />}
    </>
  );
}
