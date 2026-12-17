import type { Box, Point } from '../../core/navigation/controller';

// The browser maps clicks on transformed DOM controls itself. Canvas picking, stick
// deltas and directional focus need the inverse of the same quarter turn.
let sideways = false;
export const viewportTurn = 'jyx3-viewport-turn';

export function gameDelta(x: number, y: number): Point {
  return sideways ? { x: y, y: -x } : { x, y };
}

export function gameBounds(element: HTMLElement): Box {
  const r = element.getBoundingClientRect();
  return sideways ? { x: r.top, y: -r.right, width: r.height, height: r.width } : r;
}

export function canvasFraction(r: DOMRect, x: number, y: number): Point {
  const u = (x - r.left) / r.width,
    v = (y - r.top) / r.height;
  return sideways ? { x: v, y: 1 - u } : { x: u, y: v };
}

/** A single landscape viewport for phones, including browsers that refuse orientation locks. */
export function bindGameViewport() {
  const html = document.documentElement;
  const mobileAgent = /iPhone|Mobile/i.test(navigator.userAgent);
  const phone =
    navigator.maxTouchPoints > 0 &&
    (mobileAgent ||
      (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) <= 650));
  const narrow = matchMedia('(orientation: portrait)');
  function update() {
    const next = phone && narrow.matches;
    const layout = next ? 'sideways' : 'normal';
    if (html.dataset.gameLayout !== layout) html.dataset.gameLayout = layout;
    if (sideways === next) return;
    sideways = next;
    window.dispatchEvent(new Event(viewportTurn));
  }
  const orientation = screen.orientation as
    | (ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> })
    | undefined;
  let locked = false;
  const lock = async () => {
    if (!phone || !orientation?.lock) return;
    try {
      await orientation.lock('landscape');
      locked = true;
    } catch {
      /* The CSS viewport still works outside fullscreen. */
    }
  };
  update();
  // Set the logical size before Three.js handles resize. A quarter turn can leave
  // the final container dimensions unchanged, so ResizeObserver alone can miss it.
  window.addEventListener('resize', update, true);
  narrow.addEventListener('change', update);
  document.addEventListener('fullscreenchange', lock);
  lock();
  return () => {
    window.removeEventListener('resize', update, true);
    narrow.removeEventListener('change', update);
    document.removeEventListener('fullscreenchange', lock);
    if (locked) orientation?.unlock?.();
    sideways = false;
    delete html.dataset.gameLayout;
  };
}
