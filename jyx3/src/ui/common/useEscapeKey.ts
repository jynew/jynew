import { useEffect, useRef } from 'react';

interface EscapeHandlerEntry {
  id: number;
  invoke: () => void;
}

let nextEscapeId = 1;
const escapeStack: EscapeHandlerEntry[] = [];
let listenerAttached = false;

function handleWindowKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (e.isComposing || e.keyCode === 229) return;
  if (e.defaultPrevented) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  top.invoke();
}

function syncGlobalListener() {
  if (typeof window === 'undefined') return;
  if (escapeStack.length > 0 && !listenerAttached) {
    window.addEventListener('keydown', handleWindowKeyDown, true);
    listenerAttached = true;
  } else if (escapeStack.length === 0 && listenerAttached) {
    window.removeEventListener('keydown', handleWindowKeyDown, true);
    listenerAttached = false;
  }
}

/**
 * Imperatively pushes an Escape-key handler onto the shared LIFO modal stack.
 * Returns a disposer function that removes the handler and cleans up the global listener.
 */
export function registerEscapeHandler(handler: () => void): () => void {
  const id = nextEscapeId++;
  escapeStack.push({ id, invoke: handler });
  syncGlobalListener();

  return () => {
    const idx = escapeStack.findIndex((item) => item.id === id);
    if (idx !== -1) {
      escapeStack.splice(idx, 1);
    }
    syncGlobalListener();
  };
}

/**
 * Registers an Escape-key dismissal handler on a shared LIFO modal stack.
 *
 * - Always fires only the topmost (most recently opened) active modal or popover.
 * - Uses capture-phase `keydown` with `preventDefault` + `stopImmediatePropagation`
 *   so pressing Escape closes only the frontmost modal without leaking to parent modals,
 *   3D scene hotkeys, or game navigation listeners.
 * - Ignores IME composition (`isComposing` / `keyCode === 229`) so CJK input cancels
 *   composition first and closes the modal on the next Escape press.
 */
export function useEscapeKey(onEscape: () => void, enabled = true): void {
  const handlerRef = useRef(onEscape);
  handlerRef.current = onEscape;

  useEffect(() => {
    if (!enabled) return;
    return registerEscapeHandler(() => handlerRef.current());
  }, [enabled]);
}
