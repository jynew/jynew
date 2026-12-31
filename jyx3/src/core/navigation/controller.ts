/** Device-independent actions. Axes follow screen coordinates (+y is down). */
export type Direction = 'up' | 'down' | 'left' | 'right';
export type Command =
  | Direction
  | 'accept'
  | 'back'
  | 'alt'
  | 'info'
  | 'start'
  | 'view'
  | 'prev'
  | 'next'
  | 'center'
  | 'cycle'
  | 'toggleFocus'
  | 'pageUp'
  | 'pageDown';
export type Device = 'mouse' | 'keyboard' | 'touch' | 'gamepad';
export type Scheme = Device | 'auto';
export type Point = { x: number; y: number };
export const neutral = { x: 0, y: 0 } as const;

export interface ControlSettings {
  scheme: Scheme;
  swapAB: boolean;
  deadZone: number;
  stickSize: number;
  leftHanded: boolean;
  reducedMotion: boolean;
  defaultRun: boolean;
}
export const defaultControls: ControlSettings = {
  scheme: 'auto',
  swapAB: false,
  deadZone: 0.22,
  stickSize: 100,
  leftHanded: false,
  reducedMotion: false,
  defaultRun: false,
};

const between = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
export function readControls(data: Partial<ControlSettings> | null): ControlSettings {
  const scheme = data?.scheme;
  return {
    scheme:
      scheme && ['auto', 'keyboard', 'mouse', 'gamepad', 'touch'].includes(scheme) ? scheme : 'auto',
    swapAB: data?.swapAB === true,
    leftHanded: data?.leftHanded === true,
    reducedMotion: data?.reducedMotion === true,
    defaultRun: data?.defaultRun === true,
    stickSize: Number.isFinite(data?.stickSize)
      ? between(data!.stickSize!, 75, 135)
      : defaultControls.stickSize,
    deadZone: Number.isFinite(data?.deadZone)
      ? between(data!.deadZone!, 0.1, 0.5)
      : defaultControls.deadZone,
  };
}

export function stick(x = 0, y = 0, deadZone = 0.22): Point {
  const length = Math.hypot(x, y);
  if (!Number.isFinite(length) || length <= deadZone) return neutral;
  const scale = Math.min(1, (length - deadZone) / (1 - deadZone)) / length;
  return { x: x * scale, y: y * scale };
}

export const directions: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  down: { x: 0, y: 1 },
};

export function stickDirection(point: Point, held?: Direction): Direction | undefined {
  const { x, y } = point;
  if (Math.hypot(x, y) < (held ? 0.28 : 0.52)) return;
  const prev = held && directions[held];
  if (prev && x * prev.x + y * prev.y > Math.max(Math.abs(x), Math.abs(y)) * 0.76) return held;
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? 'left' : 'right';
  return y < 0 ? 'up' : 'down';
}

export interface ControllerFrame {
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
  axes: readonly number[];
}
export interface PadState {
  move: Point;
  look: Point;
  zoom: number;
  sprint: boolean;
  direction?: Direction;
  pressed: Set<Command>;
  repeatAt: number;
}
export const idlePad: PadState = {
  move: neutral,
  look: neutral,
  zoom: 0,
  sprint: false,
  pressed: new Set(),
  repeatAt: 0,
};
const buttonOrder: Array<Command | null> = [
  'accept',
  'back',
  'alt',
  'info',
  'prev',
  'next',
  null,
  null,
  'view',
  'start',
  null,
  'center',
  'up',
  'down',
  'left',
  'right',
];

/** Edge-trigger all actions except navigation. Analog and D-pad share a single repeat clock. */
export function samplePad(
  frame: ControllerFrame,
  previous: PadState,
  now: number,
  prefs: ControlSettings
) {
  const pressed = new Set<Command>();
  let dpad: Direction | undefined;
  for (let i = 0; i < buttonOrder.length; i++) {
    if (!frame.buttons[i]?.pressed) continue;
    const command = buttonOrder[prefs.swapAB && i < 2 ? 1 - i : i];
    if (!command) continue;
    if (i >= 12) dpad = command as Direction;
    else pressed.add(command);
  }
  const axis = (i: number) => (Number.isFinite(frame.axes[i]) ? frame.axes[i] : 0);
  const analog = stick(axis(0), axis(1), prefs.deadZone);
  const look = stick(axis(2), axis(3), prefs.deadZone);
  const direction = dpad ?? stickDirection(analog, previous.direction);
  const dx = Number(!!frame.buttons[15]?.pressed) - Number(!!frame.buttons[14]?.pressed);
  const dy = Number(!!frame.buttons[13]?.pressed) - Number(!!frame.buttons[12]?.pressed);
  const move = dpad ? stick(dx, dy, 0) : analog;
  const trigger = (i: number) => frame.buttons[i]?.value || Number(!!frame.buttons[i]?.pressed);
  const zoom = trigger(6) - trigger(7);
  const sprint = !!frame.buttons[10]?.pressed;
  const changed = direction !== previous.direction;
  const actions = [...pressed].filter((c) => !previous.pressed.has(c));
  const newButton = actions.length > 0;
  const repeating = !!direction && !changed && now >= previous.repeatAt;
  if (direction && (changed || repeating) && !actions.length) actions.push(direction);
  const repeatAt = !direction ? 0 : changed ? now + 370 : repeating ? now + 115 : previous.repeatAt;
  const significant = (a: Point, b: Point) =>
    Math.hypot(a.x, a.y) > 0.13 &&
    (Math.hypot(b.x, b.y) <= 0.13 || Math.hypot(a.x - b.x, a.y - b.y) > 0.24);
  const active =
    newButton ||
    (!!direction && changed) ||
    significant(move, previous.move) ||
    significant(look, previous.look) ||
    (Math.abs(zoom) > 0.15 && Math.abs(previous.zoom) <= 0.15) ||
    (sprint && !previous.sprint);
  return {
    state: { move, look, zoom, sprint, direction, pressed, repeatAt },
    actions,
    active,
    repeating,
  };
}

export type Box = Point & { width: number; height: number };
/** Prefer the same row/column, even if the next control is just outside the scroll viewport. */
export function adjacentIndex(start: Box, candidates: Box[], dir: Direction): number {
  const delta = directions[dir];
  let index = -1,
    best = Infinity;
  candidates.forEach((rect, i) => {
    const x = rect.x + rect.width / 2 - start.x - start.width / 2;
    const y = rect.y + rect.height / 2 - start.y - start.height / 2;
    const forward = x * delta.x + y * delta.y;
    if (forward < 2) return;
    const cross = Math.abs(x * delta.y - y * delta.x);
    const overlap = delta.x ? (rect.height + start.height) / 2 : (rect.width + start.width) / 2;
    const near = delta.x ? (rect.width + start.width) / 2 : (rect.height + start.height) / 2;
    const score =
      Math.max(0, forward - near) +
      forward * 0.22 +
      cross * 0.48 +
      Math.max(0, cross - overlap) * 3 +
      (cross >= overlap ? 90 : 0);
    if (score < best) {
      index = i;
      best = score;
    }
  });
  return index;
}
