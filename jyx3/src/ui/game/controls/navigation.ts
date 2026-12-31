import { useLayoutEffect, useRef } from 'react';
import { gameBounds } from '../../../engine/core/gameViewport';
import {
  adjacentIndex,
  directions,
  type Command,
  type Direction,
  type PadState,
} from '../../../core/navigation/controller';

type Handler = (command: Command, source: 'keyboard' | 'gamepad', key?: string) => boolean;
type PadHandler = (frame: PadState, dt: number) => void;
const handlers = new Map<string, Handler>();

// Limit each command to the frontmost surface. Retain focus per surface when a child opens.
export function useCommands(surface: string, callback: Handler) {
  const ref = useRef(callback);
  useLayoutEffect(() => {
    ref.current = callback;
  });
  useLayoutEffect(() => {
    handlers.set(surface, (...args) => ref.current(...args));
    return () => {
      handlers.delete(surface);
    };
  }, [surface]);
}

let padHandler: PadHandler | undefined;
export function usePadAxes(callback: PadHandler) {
  const ref = useRef(callback);
  useLayoutEffect(() => {
    ref.current = callback;
  });
  useLayoutEffect(() => {
    padHandler = (...args) => ref.current(...args);
    return () => {
      padHandler = undefined;
    };
  }, []);
}
export function applyAxes(frame: PadState, dt: number) {
  padHandler?.(frame, dt);
}

const selector = '[data-game-scope]';
const focusable =
  'button, input:not([type=hidden]):not([type=file]), textarea, select, a[href], [tabindex="0"], [contenteditable=true]';
const memory = new WeakMap<HTMLElement, HTMLElement>();
let pointerFocused: HTMLElement | null = null;
let previous: HTMLElement | null = null;
let previousKey = '';
let openKeys: ((input: HTMLInputElement | HTMLTextAreaElement) => void) | undefined;
export function attachKeyboard(show: typeof openKeys) {
  openKeys = show;
}

function visible(element: HTMLElement) {
  return (
    !element.matches(':disabled, [aria-disabled=true], [tabindex="-1"]') &&
    !element.closest('[hidden],[inert],[aria-hidden=true]') &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden'
  );
}
export function surface(): HTMLElement | null {
  let top: HTMLElement | null = null,
    layer = -1;
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const next = Number(el.dataset.layer || 0);
    if (next >= layer && !el.hidden && el.getClientRects().length) {
      top = el;
      layer = next;
    }
  }
  return top;
}
function options(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(focusable)).filter(
    (el) => el.closest(selector) === root && visible(el)
  );
}
export function textField(node: Element | null): node is HTMLInputElement | HTMLTextAreaElement {
  return (
    node instanceof HTMLTextAreaElement ||
    (node instanceof HTMLInputElement &&
      !['checkbox', 'radio', 'file', 'range', 'button', 'submit', 'reset', 'hidden'].includes(node.type))
  );
}
/** The nearest ancestor that really scrolls (overflow auto / scroll with content to scroll). */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const style = getComputedStyle(p);
    const y = /(auto|scroll)/.test(style.overflowY) && p.scrollHeight > p.clientHeight;
    const x = /(auto|scroll)/.test(style.overflowX) && p.scrollWidth > p.clientWidth;
    if (x || y) return p;
  }
  return null;
}

/**
 * Brings a focused control into view inside its own scrolling list only. `scrollIntoView` also
 * scrolls the overflow-hidden page roots, which shifted the whole game whenever a gamepad moved
 * focus to a control touching the screen edge (Android WebView insets): the screen shook.
 */
export function reveal(el: HTMLElement) {
  const box = scroller(el);
  if (box) {
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
    if (r.left < b.left) box.scrollLeft -= b.left - r.left;
    else if (r.right > b.right) box.scrollLeft += r.right - b.right;
  }
  // Undo any offset a non-scrolling (overflow hidden) ancestor picked up, the app shell included.
  for (let p: HTMLElement | null = (box ?? el).parentElement; p; p = p.parentElement) {
    if ((p.scrollTop || p.scrollLeft) && !/(auto|scroll)/.test(getComputedStyle(p).overflow)) {
      p.scrollTop = 0;
      p.scrollLeft = 0;
    }
  }
  const page = document.scrollingElement;
  if (page && (page.scrollTop || page.scrollLeft)) page.scrollTo(0, 0);
}

function focus(root: HTMLElement, el: HTMLElement) {
  memory.set(root, el);
  if (document.activeElement !== el) el.focus({ preventScroll: true });
  reveal(el);
}
export function focusElement(root: HTMLElement, el: HTMLElement) {
  focus(root, el);
}
function initial(root: HTMLElement, items: HTMLElement[]) {
  const saved = memory.get(root);
  return saved && items.includes(saved)
    ? saved
    : items.find((el) => el.hasAttribute('data-default')) ||
        items.find((el) => el.getAttribute('aria-pressed') === 'true') ||
        items[0];
}
export function isFormControl(node: EventTarget | null): node is HTMLElement {
  return (
    node instanceof HTMLTextAreaElement ||
    node instanceof HTMLSelectElement ||
    (node instanceof HTMLInputElement &&
      !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(node.type)) ||
    (node instanceof HTMLElement && node.isContentEditable)
  );
}
export function markPointerDown(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    pointerFocused = null;
    return;
  }
  const root = target.closest<HTMLElement>(selector);
  if (root) memory.delete(root);
  const hit = target.closest<HTMLElement>(focusable);
  if (hit && !isFormControl(hit)) {
    pointerFocused = hit;
  } else {
    pointerFocused = null;
  }
}
export function markPointerFocus(target: EventTarget | null) {
  if (!(target instanceof HTMLElement) || isFormControl(target)) {
    pointerFocused = null;
    return;
  }
  pointerFocused = target;
}
export function clearPointerFocus() {
  if (pointerFocused && document.activeElement === pointerFocused) {
    pointerFocused.blur();
  }
  pointerFocused = null;
}
export function syncFocus(force = false) {
  const root = surface();
  const key = root?.dataset.gameScope || '';
  const switched = previous !== root || previousKey !== key;
  if (previous === root && root && previousKey !== key) memory.delete(root);
  previous = root;
  previousKey = key;
  if (!root || root.hasAttribute('data-free') || root.hasAttribute('data-cursor')) return;
  if (root.hasAttribute('data-no-default-focus')) {
    memory.delete(root);
    return;
  }
  if (!force && document.documentElement.dataset.nav !== 'keys') return;
  const current = document.activeElement;
  if (
    !switched &&
    current instanceof HTMLElement &&
    current.closest(selector) === root &&
    visible(current)
  )
    return;
  const target = initial(root, options(root));
  if (target) focus(root, target);
}
export function rememberFocus(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return;
  const root = target.closest<HTMLElement>(selector);
  if (root && !root.hasAttribute('data-no-default-focus')) memory.set(root, target);
}

function adjustField(node: HTMLElement, step: number) {
  if (node instanceof HTMLInputElement && node.type === 'range') {
    if (step > 0) node.stepUp();
    else node.stepDown();
    node.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (node instanceof HTMLSelectElement) {
    const next = node.selectedIndex + step;
    if (next >= 0 && next < node.length) node.selectedIndex = next;
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  return false;
}

function scrollPane(root: HTMLElement, el: HTMLElement | null) {
  // Directional focus already scrolls the selected row. Keep long descriptions readable too.
  const detail = root.querySelector<HTMLElement>('[data-scroll="detail"]');
  if (detail?.closest(selector) === root && detail.scrollHeight > detail.clientHeight + 1) return detail;
  const pane = el?.closest<HTMLElement>('[data-scroll]');
  return pane?.closest(selector) === root ? pane : root.querySelector<HTMLElement>('[data-scroll]');
}
export function scrollActive(delta: number) {
  const root = surface();
  if (!root) return;
  const pane = scrollPane(root, document.activeElement as HTMLElement);
  if (pane) pane.scrollTop += delta;
}

export function shortcut(root: HTMLElement, key: string) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-key]')).find(
    (el) => el.closest(selector) === root && el.dataset.key?.split(' ').includes(key) && visible(el)
  );
}

export function navigate(
  root: HTMLElement,
  command: Command,
  source: 'gamepad' | 'keyboard',
  key?: string,
  reverse = false
) {
  const id = root.dataset.gameScope!;
  const handled = handlers.get(id)?.(command, source, key);
  if (handled) return true;
  const bound = Array.from(root.querySelectorAll<HTMLElement>('[data-command]')).find(
    (el) =>
      el.closest(selector) === root && el.dataset.command?.split(' ').includes(command) && visible(el)
  );
  if (bound) {
    bound.click();
    return true;
  }
  if (root.hasAttribute('data-free')) return false;
  const items = options(root);
  const current = items.find((el) => el === document.activeElement);
  const noDefaultFocus = root.hasAttribute('data-no-default-focus');
  if (command === 'back') return true;
  if (command === 'pageUp' || command === 'pageDown') {
    const pane = scrollPane(root, current || null);
    if (pane) pane.scrollTop += (command === 'pageUp' ? -1 : 1) * pane.clientHeight * 0.8;
    return true;
  }
  if (noDefaultFocus && !current) {
    if (items.length === 0 || command === 'accept') return true;
    if (command === 'cycle' || command === 'prev' || command === 'next') {
      const idx = reverse || command === 'prev' ? items.length - 1 : 0;
      focus(root, items[idx]);
      return true;
    }
    if (command in directions) {
      const idx = command === 'up' || command === 'left' ? items.length - 1 : 0;
      focus(root, items[idx]);
      return true;
    }
    return true;
  }
  const pos = current || initial(root, items);
  if (!pos) return true;
  if (command === 'accept') {
    if (textField(pos)) {
      if (source === 'gamepad') openKeys?.(pos);
      else focus(root, pos);
    } else if (pos instanceof HTMLSelectElement && source === 'gamepad') {
      adjustField(pos, pos.selectedIndex === pos.length - 1 ? 1 - pos.length : 1);
    } else pos.click();
    return true;
  }
  if (command === 'cycle' || command === 'prev' || command === 'next') {
    const i = items.indexOf(pos);
    focus(root, items[(i + items.length + (reverse || command === 'prev' ? -1 : 1)) % items.length]);
    return true;
  }
  if (command in directions) {
    if ((command === 'left' || command === 'right') && adjustField(pos, command === 'left' ? -1 : 1))
      return true;
    if (!current) {
      focus(root, pos);
      return true;
    }
    const dir = command as Direction;
    const next = adjacentIndex(gameBounds(pos), items.map(gameBounds), dir);
    if (next >= 0) focus(root, items[next]);
    else if (command === 'up' || command === 'down') scrollActive(command === 'up' ? -78 : 78);
    return true;
  }
  return true;
}
