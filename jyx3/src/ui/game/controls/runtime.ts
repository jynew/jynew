import {
  directions,
  idlePad,
  samplePad,
  type Command,
  type PadState,
} from '../../../core/navigation/controller';
import { BACK_GESTURE_EVENT } from '../../../core/navigation/backGesture';
import { TalkAdvanceGuard } from '../../../core/navigation/talkGuard';
import { useControls } from './controlStore';
import { runKeyInterceptors } from './keyIntercept';
import {
  applyAxes,
  clearPointerFocus,
  markPointerDown,
  markPointerFocus,
  navigate,
  rememberFocus,
  scrollActive,
  shortcut,
  surface,
  syncFocus,
  textField,
} from './navigation';

const keyActions: Record<string, Command> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
  enter: 'accept',
  ' ': 'accept',
  escape: 'back',
  tab: 'cycle',
  pageup: 'pageUp',
  pagedown: 'pageDown',
  q: 'prev',
  e: 'next',
  '[': 'prev',
  ']': 'next',
  home: 'center',
  '`': 'view',
};

const on = <K extends keyof WindowEventMap>(type: K, fn: (event: WindowEventMap[K]) => void) => {
  window.addEventListener(type, fn, true);
  return () => window.removeEventListener(type, fn, true);
};

/** One driver for store, title and gameplay. Never installed in the editor. */
export function startControls() {
  const html = document.documentElement;
  const pads = new Map<number, PadState>();
  const state = useControls.getState;
  let active = -1,
    raf = 0,
    focusFrame = 0,
    last = 0;
  let paused = false,
    requireNeutral = false,
    usingPad = false;
  let lastPointer: { x: number; y: number } | null = null;
  let lastTouch = -Infinity;
  const clearAxes = () => {
    if (usingPad) applyAxes(idlePad, 0);
    usingPad = false;
  };
  function scheduleFocus() {
    if (focusFrame || html.dataset.nav !== 'keys') return;
    focusFrame = requestAnimationFrame(() => {
      focusFrame = 0;
      syncFocus();
    });
  }
  function reflect() {
    const { device, prefs } = state();
    html.dataset.device = device;
    html.dataset.motion = prefs.reducedMotion ? 'reduced' : 'normal';
    if (device === 'keyboard' || device === 'gamepad') {
      html.dataset.nav = 'keys';
      scheduleFocus();
    }
  }
  reflect();
  const unsubscribe = useControls.subscribe((s, prev) => {
    // Rebinding a held confirm button must not turn the same press into a cancel.
    if (s.prefs.swapAB !== prev.prefs.swapAB && pads.size) {
      requireNeutral = true;
      clearAxes();
    }
    if (s.prefs !== prev.prefs || s.device !== prev.device) reflect();
  });

  const talkGuard = new TalkAdvanceGuard();
  talkGuard.syncScope(surface()?.dataset.gameScope, performance.now());

  function keyboard(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229 || e.metaKey || e.altKey || e.ctrlKey) return;
    const root = surface();
    // Video skip, MOD panel key bindings and MOD hotkeys see keys first (never while typing).
    if (!textField(e.target as HTMLElement | null) && runKeyInterceptors(e, root?.dataset.gameScope, 'down')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!root) return;
    clearAxes();
    clearPointerFocus();
    state().useDevice('keyboard');
    html.dataset.nav = 'keys';
    const k = e.key.toLowerCase();
    const target = e.target as HTMLElement | null;
    // Let IMEs, text selection, editing and native drop-downs own their ordinary keys.
    if (textField(target) && !['escape', 'tab'].includes(k)) {
      if (k === 'enter' && e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (target instanceof HTMLSelectElement && !['tab', 'escape'].includes(k)) return;
    const direct = shortcut(root, k);
    const searchScope = root.dataset.gameScope === 'store' || root.dataset.gameScope === 'workshop';
    const cmd =
      k === '/' && searchScope
        ? 'view'
        : !direct && root.dataset.gameScope === 'tactical' && k === 'z' && !e.shiftKey
          ? 'toggleFocus'
          : keyActions[k];
    if (!direct && !cmd) return;
    if (
      root.dataset.gameScope === 'tactical' &&
      e.shiftKey &&
      ['w', 'a', 's', 'd', 'q', 'e'].includes(k)
    )
      return;
    if (root.hasAttribute('data-free') && !direct && ['w', 'a', 's', 'd', 'q', 'e'].includes(k)) return;
    if (!direct && cmd === 'accept') {
      if (!talkGuard.shouldAllowAccept(root.dataset.gameScope, e.repeat, performance.now())) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    } else if (
      e.repeat &&
      (direct || (!(cmd in directions) && cmd !== 'pageUp' && cmd !== 'pageDown'))
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (direct) direct.click();
    else if (!navigate(root, cmd, 'keyboard', k, e.shiftKey)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function keyup(e: KeyboardEvent) {
    if (
      !e.isComposing &&
      !textField(e.target as HTMLElement | null) &&
      runKeyInterceptors(e, surface()?.dataset.gameScope, 'up')
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (keyActions[e.key.toLowerCase()] === 'accept') {
      talkGuard.onAcceptKeyUp();
    }
  }
  function pointer(e: PointerEvent) {
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (touch) lastTouch = performance.now();
    if (e.type === 'pointermove') {
      if (touch) return;
      if (performance.now() - lastTouch < 600) return;
      if (!lastPointer) lastPointer = { x: e.clientX - e.movementX, y: e.clientY - e.movementY };
      if (Math.hypot(e.clientX - lastPointer.x, e.clientY - lastPointer.y) < 5) return;
    }
    lastPointer = { x: e.clientX, y: e.clientY };
    if (e.type === 'pointerdown') {
      markPointerDown(e.target);
    }
    clearAxes();
    state().useDevice(touch ? 'touch' : 'mouse');
    html.dataset.nav = 'pointer';
  }
  const pause = () => {
    paused = true;
    requireNeutral = true;
    talkGuard.reset();
    clearAxes();
    pads.clear();
    active = -1;
    last = 0;
  };
  const resume = () => {
    paused = false;
  };
  const visibility = () => {
    if (document.hidden) pause();
    else resume();
  };
  function focusIn(e: FocusEvent) {
    if (html.dataset.nav === 'pointer') {
      markPointerFocus(e.target);
      if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable="true"]')) {
        rememberFocus(e.target);
      }
      return;
    }
    markPointerFocus(null);
    rememberFocus(e.target);
  }
  function disconnect(e: GamepadEvent) {
    pads.delete(e.gamepad.index);
    if (active === e.gamepad.index) {
      clearAxes();
      active = -1;
    }
  }
  function discover() {
    try {
      if (!navigator.getGamepads) {
        state().setPads([], true);
        return [];
      }
      return Array.from(navigator.getGamepads()).filter(
        (p): p is Gamepad => !!p && p.connected !== false
      );
    } catch {
      state().setPads([], true);
      return [];
    }
  }

  let padCheck = 0;
  function frame(time: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (time - last) / 1000);
    last = time;
    if (paused || document.hidden) return;
    if (!pads.size && time < padCheck) return;
    padCheck = time + 160;
    const devices = discover();
    if (devices.length || !state().unavailable)
      state().setPads(
        devices.map((p) => p.id),
        false
      );
    for (const index of pads.keys()) {
      if (!devices.some((d) => d.index === index)) {
        pads.delete(index);
        if (index === active) {
          active = -1;
          clearAxes();
        }
      }
    }
    if (!devices.length) {
      requireNeutral = false;
      return;
    }
    let intent: Command | undefined;
    let held = false;
    for (const device of devices) {
      const sample = samplePad(device, pads.get(device.index) || idlePad, time, state().prefs);
      pads.set(device.index, sample.state);
      held ||=
        !!sample.state.direction ||
        !!sample.state.pressed.size ||
        Math.abs(sample.state.zoom) > 0.15 ||
        Math.hypot(sample.state.move.x, sample.state.move.y) > 0.12 ||
        Math.hypot(sample.state.look.x, sample.state.look.y) > 0.12;
      if (requireNeutral) continue;
      if (sample.active) {
        active = device.index;
        usingPad = true;
        clearPointerFocus();
        state().useDevice('gamepad');
        html.dataset.nav = 'keys';
        scheduleFocus();
      }
      if (usingPad && device.index === active && sample.actions.length) intent = sample.actions[0];
    }
    if (requireNeutral) {
      requireNeutral = held;
      return;
    }
    if (!usingPad) return;
    const pad = pads.get(active);
    if (!pad) return;
    const root = surface();
    if (!root) {
      applyAxes(idlePad, 0);
      return;
    }
    if (intent) navigate(root, intent, 'gamepad');
    const reading = root.hasAttribute('data-cursor') && pad.sprint;
    if (root.hasAttribute('data-camera') && !reading) applyAxes(pad, dt);
    else {
      applyAxes(idlePad, 0);
      if (Math.abs(pad.look.y) > 0.1) scrollActive(pad.look.y * dt * 670);
    }
  }

  // A swipe-back kept inside the game acts like Esc / B on the top surface.
  const backGesture = () => {
    const root = surface();
    if (root) navigate(root, 'back', 'keyboard');
  };
  window.addEventListener(BACK_GESTURE_EVENT, backGesture);
  const remove = [
    () => window.removeEventListener(BACK_GESTURE_EVENT, backGesture),
    on('keydown', keyboard),
    on('keyup', keyup),
    on('pointerdown', pointer),
    on('pointermove', pointer),
    on('wheel', () => {
      clearAxes();
      state().useDevice('mouse');
      html.dataset.nav = 'pointer';
    }),
    on('focusin', focusIn),
    on('blur', (e) => {
      if (e.target === window) pause();
    }),
    on('focus', (e) => {
      if (e.target === window) resume();
    }),
    on('gamepaddisconnected', disconnect),
    on('gamepadconnected', () => {
      padCheck = 0;
    }),
  ];
  const mutation = new MutationObserver(() => {
    talkGuard.syncScope(surface()?.dataset.gameScope, performance.now());
    scheduleFocus();
  });
  mutation.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-game-scope', 'disabled', 'hidden', 'inert', 'data-default'],
  });
  document.addEventListener('visibilitychange', visibility);
  raf = requestAnimationFrame(frame);

  return () => {
    clearAxes();
    cancelAnimationFrame(raf);
    cancelAnimationFrame(focusFrame);
    remove.forEach((fn) => fn());
    document.removeEventListener('visibilitychange', visibility);
    mutation.disconnect();
    unsubscribe();
    delete html.dataset.device;
    delete html.dataset.nav;
    delete html.dataset.motion;
  };
}
