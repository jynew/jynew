import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getActiveUnit, getUnitAt, isUnitAIControlled, type GridCoord } from '../../core/battle/battleEngine';
import {
  cellKey,
  enemyReach,
  isSingleTargetSkill,
  previewAt,
  sameCell,
  snapTargetCell,
  stepCursor,
  targetOptions,
} from '../../core/battle/tacticalPreview';
import { directions, type Direction } from '../../core/navigation/controller';
import type { BattleGridOverlayState } from '../../engine/core/types';
import type { SceneRenderer } from '../../engine/SceneRenderer';
import { useGameStore } from '../../store/gameStore';
import { useCommands, focusElement } from './controls/navigation';
import { useControls } from './controls/controlStore';

export type Tactics = ReturnType<typeof useTactics>;

export function useTactics(renderer: RefObject<SceneRenderer | null>, onConsoleKey?: () => void) {
  const reduced = useControls((s) => s.prefs.reducedMotion);
  const [systemReduced, setSystemReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setSystemReduced(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  const battle = useGameStore((s) => s.battle);
  const battleUi = useGameStore((s) => s.battleUi);
  const battleLastSkillByUnit = useGameStore((s) => s.battleLastSkillByUnit);
  const battleLastSkillByRole = useGameStore((s) => s.battleLastSkillByRole);
  const activeMod = useGameStore((s) => s.activeMod);
  const autoBattle = useGameStore((s) => s.autoBattle);
  const hooks = useGameStore((s) => s.modExtensionRuntime);
  const battleResultSummary = useGameStore((s) => s.battleResultSummary);
  const battleInspectRequest = useGameStore((s) => s.battleInspectRequest);
  const unit = battle && getActiveUnit(battle);
  const manual = !!(
    battle &&
    unit &&
    !isUnitAIControlled(unit, autoBattle) &&
    !unit.hasActed &&
    battle.status === 'ongoing' &&
    !battleResultSummary &&
    battleUi.mode !== 'animating'
  );
  const selecting = manual && battleUi.mode !== 'menu';
  const [threats, setThreats] = useState(false);
  const [cursor, setCursor] = useState<{
    scope: typeof battleUi;
    cell: GridCoord | null;
    pin: boolean;
  } | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [log, setLog] = useState(false);
  const lastRightActionRef = useRef<HTMLElement | null>(null);
  const rememberRightAction = (el: HTMLElement | null) => {
    if (el) lastRightActionRef.current = el;
  };
  useEffect(() => {
    lastRightActionRef.current = null;
  }, [unit?.unitId, unit?.hasMoved, battleUi.mode]);
  const toggleFocus = () => {
    if (!manual || selecting || typeof document === 'undefined') return;
    const root = document.querySelector<HTMLElement>('[data-game-scope="tactical"]');
    if (!root) return;
    const skillsBox = root.querySelector<HTMLElement>('.battle-skills');
    const actionsBox = root.querySelector<HTMLElement>('.battle-actions');
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (skillsBox && activeEl && skillsBox.contains(activeEl)) {
      const remembered = lastRightActionRef.current;
      const target =
        remembered &&
        actionsBox?.contains(remembered) &&
        remembered.matches('button:not(:disabled)')
          ? remembered
          : actionsBox?.querySelector<HTMLElement>('button[data-default]:not(:disabled)') ??
            actionsBox?.querySelector<HTMLElement>('button:not(:disabled)') ??
            null;
      if (target) focusElement(root, target);
      return;
    }
    if (!skillsBox) return;
    const lastSkillId = unit
      ? (battleLastSkillByUnit[unit.unitId] ?? battleLastSkillByRole[unit.role.characterId])
      : undefined;
    let target: HTMLElement | null = null;
    if (lastSkillId) {
      const buttons = skillsBox.querySelectorAll<HTMLElement>('button[data-skill-id]:not(:disabled)');
      for (const btn of buttons) {
        if (btn.dataset.skillId === lastSkillId) {
          target = btn;
          break;
        }
      }
    }
    target ??= skillsBox.querySelector<HTMLElement>('button:not(:disabled)');
    if (target) focusElement(root, target);
  };
  const options = useMemo(
    () => (battle && unit && selecting ? targetOptions(battle, unit, battleUi, activeMod, hooks) : null),
    [battle, unit, selecting, battleUi, activeMod, hooks]
  );
  const aim = options ? (cursor?.scope === battleUi ? cursor.cell : options.preferred) : null;
  const locked = !!(aim && cursor?.scope === battleUi && cursor.pin);
  const preview = useMemo(
    () =>
      battle && unit && options
        ? previewAt(battle, unit, battleUi, options, aim, activeMod, hooks)
        : null,
    [battle, unit, battleUi, options, aim, activeMod, hooks]
  );
  const danger = useMemo(
    () => (battle && threats && battle.status === 'ongoing' ? enemyReach(battle, activeMod, hooks) : []),
    [battle, threats, activeMod, hooks]
  );
  const overlay = useMemo<BattleGridOverlayState>(
    () => ({
      reachable: options && battleUi.mode === 'move' ? options.centers : [],
      castable: options && battleUi.mode !== 'move' ? options.centers : [],
      inaccessible: options?.skill?.coverType === 'LINE' ? [options.origin] : [],
      affected: preview?.affected ?? [],
      hoverCell: preview?.valid ?? null,
      support: options?.support,
      preferTilePick:
        battleUi.mode === 'skill' &&
        Boolean(options?.skill) &&
        !isSingleTargetSkill(options!.skill!, options!.effectLevel ?? 1),
      targetTeam:
        options && unit && battleUi.mode !== 'move'
          ? options.support
            ? unit.team
            : unit.team === 'player'
              ? 'enemy'
              : 'player'
          : undefined,
      route: preview?.path,
      danger,
      reducedMotion: reduced || systemReduced,
    }),
    [options, preview, battleUi, unit, danger, reduced, systemReduced]
  );

  useEffect(() => {
    setThreats(false);
    setLog(false);
    setInspect(null);
    setCursor(null);
  }, [battle?.battleId, battle?.sessionId]);
  useEffect(() => {
    setInspect(null);
  }, [battleUi, unit?.unitId]);
  // `sdk.battle.inspectUnit(unitId | null)`; a request left from before this HUD mounted is ignored.
  const inspectSeq = useRef(battleInspectRequest?.seq ?? 0);
  useEffect(() => {
    if (!battleInspectRequest || battleInspectRequest.seq === inspectSeq.current) return;
    inspectSeq.current = battleInspectRequest.seq;
    const id = battleInspectRequest.unitId;
    if (id) renderer.current?.focusBattleUnit(id);
    setInspect(id);
  }, [battleInspectRequest, renderer]);
  useEffect(() => {
    if (!options?.preferred) return;
    renderer.current?.tileScreenPoint(options.preferred, true);
  }, [options, renderer]);

  const setAim = (cell: GridCoord | null, pin: boolean, reveal = false) => {
    if (cell && reveal) renderer.current?.tileScreenPoint(cell, true);
    if (cursor?.scope === battleUi && sameCell(cursor.cell, cell) && cursor.pin === pin) return;
    setCursor({ scope: battleUi, cell, pin });
  };
  const focus = (id: string) => {
    renderer.current?.focusBattleUnit(id);
    if (!selecting) setInspect((i) => (i === id ? null : id));
  };
  const cancel = () => {
    if (log) {
      setLog(false);
      return;
    }
    if (inspect) {
      setInspect(null);
      return;
    }
    if (!manual || !unit) return;
    const st = useGameStore.getState();
    if (st.battle !== battle || st.battleUi !== battleUi) return;
    if (selecting) st.setBattleMode({ mode: 'menu' });
    else if (unit.hasMoved && unit.turnStartPos) st.performBattleUndoMove();
  };
  const confirm = (at?: GridCoord) => {
    const coord = at ?? preview?.valid;
    if (!manual || !coord || !options?.keys.has(cellKey(coord)) || !battle) return;
    const st = useGameStore.getState();
    if (
      st.battle !== battle ||
      st.battleUi !== battleUi ||
      st.autoBattle ||
      st.activeCustomPanel ||
      st.battleResultSummary
    )
      return;
    if (battleUi.mode === 'move') {
      if (!sameCell(coord, options.origin)) st.performBattleMove(coord);
      return;
    }
    if (!preview?.canCommit || !sameCell(preview.valid, coord)) return;
    switch (battleUi.mode) {
      case 'skill':
        if (battleUi.selectedSkillId) st.performBattleSkill(battleUi.selectedSkillId, coord);
        break;
      case 'item':
        if (battleUi.selectedItemId) st.performBattleItem(battleUi.selectedItemId, coord);
        break;
      case 'heal':
        st.performBattleHeal(coord);
        break;
      case 'depoison':
        st.performBattleDepoison(coord);
        break;
      case 'use_poison':
        st.performBattleUsePoison(coord);
        break;
    }
  };
  const snapTarget = (coord: GridCoord | null) =>
    battle && unit && options ? snapTargetCell(battle, unit, battleUi.mode, options, coord) : null;
  const hover = (coord: GridCoord | null) => {
    if (!options || locked) return;
    if (typeof document !== 'undefined' && document.documentElement.dataset.nav === 'keys') return;
    setAim(snapTarget(coord), false);
  };
  const click = (coord: GridCoord, pointerType: string) => {
    if (!battle) return;
    if (!selecting) {
      const target = getUnitAt(battle.units, coord);
      if (target && battleUi.mode === 'menu') focus(target.unitId);
      else setInspect(null);
      return;
    }
    const target = snapTarget(coord);
    if (!target) {
      setAim(null, false);
      return;
    }
    const touch = pointerType === 'touch' || pointerType === 'pen';
    if (!touch && (battleUi.mode === 'move' || (locked && sameCell(aim, target)))) confirm(target);
    else setAim(target, true, touch);
  };
  const center = () => renderer.current?.recenterBattleCamera();
  const step = (dir: Direction) => {
    if (!options || !options.centers.length) return;
    const at = aim || options.preferred;
    if (!at) return;
    const next = stepCursor(
      options.centers,
      at,
      dir,
      (c) => renderer.current?.tileScreenPoint(c) ?? null
    );
    setAim(next, false, true);
  };
  const cycle = (sign: number) => {
    if (!battle) return;
    if (options) {
      const targets =
        options.preferredTargets && options.preferredTargets.length > 0
          ? options.preferredTargets
          : options.centers.filter((c) => {
              const target = getUnitAt(battle.units, c);
              return target && (target.team === unit?.team) === options.support;
            });
      const choices = targets.length ? targets : options.centers;
      if (!choices.length) return;
      const i = choices.findIndex((c) => sameCell(c, aim));
      setAim(
        choices[
          i < 0 ? (sign > 0 ? 0 : choices.length - 1) : (i + choices.length + sign) % choices.length
        ],
        false,
        true
      );
    } else {
      const ids = battle.turnOrder.filter((id) => battle.units.some((u) => u.unitId === id && u.alive));
      if (ids.length)
        focus(ids[(ids.indexOf(inspect || unit?.unitId || '') + ids.length + sign) % ids.length]);
    }
  };
  useCommands('tactical', (cmd, _source, key) => {
    if (key === '`' && onConsoleKey) {
      onConsoleKey();
      return true;
    }
    if (!battle) return false;
    if (cmd === 'back') {
      cancel();
      return true;
    }
    if (cmd === 'center') {
      center();
      return true;
    }
    if (cmd === 'alt') {
      setThreats((s) => !s);
      return true;
    }
    if (cmd === 'view') {
      setLog((s) => !s);
      return true;
    }
    if (cmd === 'accept') {
      if (selecting) {
        confirm();
        return true;
      }
      if (!manual) return true;
      // Allow Enter/Space to activate an explicitly focused tactical menu button (e.g. 查看敌人/状态/休息),
      // while still swallowing unfocused accepts so navigation never falls back to top-bar "敌方范围".
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (
        active instanceof HTMLElement &&
        Boolean(active.closest('[data-game-scope="tactical"]')) &&
        active.matches('button:not(:disabled), [role="button"]') &&
        active.getAttribute('aria-disabled') !== 'true'
      ) {
        return false;
      }
      return true;
    }
    if (selecting && cmd in directions) {
      step(cmd as Direction);
      return true;
    }
    if (cmd === 'prev' || cmd === 'next') {
      cycle(cmd === 'prev' ? -1 : 1);
      return true;
    }
    if (cmd === 'cycle' && selecting) {
      cycle(1);
      return true;
    }
    if (cmd === 'toggleFocus') {
      toggleFocus();
      return true;
    }
    return false;
  });

  return {
    unit,
    manual,
    selecting,
    options,
    preview,
    overlay,
    locked,
    threats,
    setThreats,
    log,
    setLog,
    inspect,
    focus,
    cancel,
    confirm,
    click,
    hover,
    center,
    step,
    cycle,
    rememberRightAction,
    toggleFocus,
  };
}
