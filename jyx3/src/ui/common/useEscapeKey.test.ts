import { afterEach, describe, expect, it, vi } from 'vitest';

function createWindowStub() {
  const listeners = new Map<string, Set<(e: KeyboardEvent) => void>>();
  return {
    addEventListener: vi.fn((type: string, fn: (e: KeyboardEvent) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: (e: KeyboardEvent) => void) => {
      listeners.get(type)?.delete(fn);
    }),
    dispatchKeyDown(partial: Partial<KeyboardEvent>) {
      const event = {
        key: 'Escape',
        isComposing: false,
        keyCode: 27,
        defaultPrevented: false,
        preventDefault: vi.fn(function (this: { defaultPrevented: boolean }) {
          this.defaultPrevented = true;
        }),
        stopPropagation: vi.fn(),
        stopImmediatePropagation: vi.fn(),
        ...partial,
      } as unknown as KeyboardEvent;
      for (const fn of Array.from(listeners.get('keydown') ?? [])) {
        fn(event);
      }
      return event;
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('useEscapeKey LIFO modal stack', () => {
  it('closes nested modals strictly in LIFO order and stops event propagation', async () => {
    const win = createWindowStub();
    vi.stubGlobal('window', win);
    const { registerEscapeHandler } = await import('./useEscapeKey');

    const closed: string[] = [];
    let disposeChild: (() => void) | null = null;
    let disposeParent: (() => void) | null = null;

    disposeParent = registerEscapeHandler(() => {
      closed.push('parent');
      disposeParent?.();
    });
    disposeChild = registerEscapeHandler(() => {
      closed.push('child');
      disposeChild?.();
    });

    expect(win.listenerCount('keydown')).toBe(1);

    const ev1 = win.dispatchKeyDown({ key: 'Escape' });
    expect(closed).toEqual(['child']);
    expect(ev1.preventDefault).toHaveBeenCalledTimes(1);
    expect(ev1.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(win.listenerCount('keydown')).toBe(1);

    const ev2 = win.dispatchKeyDown({ key: 'Escape' });
    expect(closed).toEqual(['child', 'parent']);
    expect(ev2.preventDefault).toHaveBeenCalledTimes(1);
    expect(win.listenerCount('keydown')).toBe(0);
  });

  it('ignores non-Escape keys, IME composition, and already-prevented events', async () => {
    const win = createWindowStub();
    vi.stubGlobal('window', win);
    const { registerEscapeHandler } = await import('./useEscapeKey');

    const onEsc = vi.fn();
    const dispose = registerEscapeHandler(onEsc);

    win.dispatchKeyDown({ key: 'Enter' });
    win.dispatchKeyDown({ key: 'Escape', isComposing: true });
    win.dispatchKeyDown({ key: 'Escape', keyCode: 229 });
    win.dispatchKeyDown({ key: 'Escape', defaultPrevented: true });
    expect(onEsc).not.toHaveBeenCalled();

    win.dispatchKeyDown({ key: 'Escape' });
    expect(onEsc).toHaveBeenCalledTimes(1);

    dispose();
    expect(win.listenerCount('keydown')).toBe(0);
  });
});
