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

function isEditableElement(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = (el as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean((el as HTMLElement).isContentEditable);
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
  const syncViewportVars = () => {
    const style = (html as { style?: CSSStyleDeclaration }).style;
    if (!style?.setProperty) return;
    if (isEditableElement(document.activeElement)) return;
    const w = typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : undefined;
    const h = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : undefined;
    if (w !== undefined) style.setProperty('--app-vw', `${w}px`);
    if (h !== undefined) style.setProperty('--app-vh', `${h}px`);
  };
  function update() {
    syncViewportVars();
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
  // Browsers only grant fullscreen inside a user gesture, so phones enter it on the
  // first tap and again after the player swipes out of it (e.g. the system back bar).
  const page = html as HTMLElement & {
    requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
    webkitRequestFullscreen?: () => void;
  };
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  let entered = false;
  // Only browsers get the Fullscreen API. In the Tauri Android WebView every tap or pad
  // press re-requests fullscreen, the system bars flap in and out, and the viewport
  // resizes under the dialogue, so the whole scene jumps up and down. The native shell
  // hides the bars itself (src-tauri/src/android_immersive.rs).
  const hasFullscreenApi = Boolean(page.requestFullscreen || page.webkitRequestFullscreen);
  const browserFullscreen = phone && hasFullscreenApi && !('__TAURI_INTERNALS__' in window);
  const enter = () => {
    if (!browserFullscreen || doc.fullscreenElement || doc.webkitFullscreenElement) return;
    try {
      if (page.requestFullscreen) {
        page
          .requestFullscreen({ navigationUI: 'hide' })
          .then(() => (entered = true))
          .catch(() => {});
      } else if (page.webkitRequestFullscreen) {
        page.webkitRequestFullscreen();
        entered = true;
      }
    } catch {
      /* iPhone Safari has no element fullscreen: the rotated CSS viewport remains. */
    }
  };
  const preventGesture = (e: Event) => {
    e.preventDefault();
  };
  const gestures = ['touchend', 'click'] as const;
  const iosGestures = ['gesturestart', 'gesturechange', 'gestureend'] as const;
  const visualViewport = typeof window !== 'undefined' ? window.visualViewport : undefined;
  update();
  // Set the logical size before Three.js handles resize. A quarter turn can leave
  // the final container dimensions unchanged, so ResizeObserver alone can miss it.
  window.addEventListener('resize', update, true);
  visualViewport?.addEventListener('resize', syncViewportVars);
  narrow.addEventListener('change', update);
  document.addEventListener('fullscreenchange', lock);
  if (browserFullscreen) for (const g of gestures) document.addEventListener(g, enter, true);
  if (phone) for (const g of iosGestures) document.addEventListener(g, preventGesture, { passive: false });
  lock();
  return () => {
    window.removeEventListener('resize', update, true);
    visualViewport?.removeEventListener('resize', syncViewportVars);
    narrow.removeEventListener('change', update);
    document.removeEventListener('fullscreenchange', lock);
    for (const g of gestures) document.removeEventListener(g, enter, true);
    for (const g of iosGestures) document.removeEventListener(g, preventGesture);
    const style = (html as { style?: CSSStyleDeclaration }).style;
    if (style?.removeProperty) {
      style.removeProperty('--app-vw');
      style.removeProperty('--app-vh');
    }
    if (locked) orientation?.unlock?.();
    if (entered && doc.fullscreenElement) doc.exitFullscreen?.().catch(() => {});
    sideways = false;
    delete html.dataset.gameLayout;
  };
}
