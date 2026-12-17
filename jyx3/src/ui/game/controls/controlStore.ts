import { create } from 'zustand';
import { t } from '../../../core/i18n';
import {
  defaultControls,
  readControls,
  type ControlSettings,
  type Device,
  type Scheme,
} from '../../../core/navigation/controller';

const storageKey = 'jyx3.controls.v1';
function preferences() {
  try {
    return readControls(JSON.parse(localStorage.getItem(storageKey) ?? 'null'));
  } catch {
    return defaultControls;
  }
}

export function nativeDevice(): Device {
  if (typeof window === 'undefined') return 'mouse';
  return window.matchMedia?.('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && !window.matchMedia?.('(any-pointer: fine)').matches)
    ? 'touch'
    : 'mouse';
}

export const schemeNames: Record<Scheme, string> = {
  auto: '自动识别',
  mouse: '键鼠',
  keyboard: '纯键盘',
  gamepad: '手柄',
  touch: '触屏摇杆',
};

export function getSchemeName(scheme: Scheme): string {
  return t(schemeNames[scheme]);
}

type Controls = {
  prefs: ControlSettings;
  device: Device;
  lastInput: Device;
  fallbackDevice: Device;
  padNames: string[];
  unavailable: boolean;
  setPrefs: (change: Partial<ControlSettings>) => void;
  useDevice: (device: Device) => void;
  setPads: (padNames: string[], unavailable: boolean) => void;
};
const initial = preferences();
const detected = nativeDevice();
export const useControls = create<Controls>((set, get) => ({
  prefs: initial,
  lastInput: detected,
  device: initial.scheme === 'auto' || initial.scheme === 'gamepad' ? detected : initial.scheme,
  fallbackDevice: detected,
  padNames: [],
  unavailable: false,
  setPrefs(change) {
    const s = get();
    const prefs = readControls({ ...s.prefs, ...change });
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      /* session-only in private mode */
    }
    const device =
      prefs.scheme === 'auto'
        ? s.lastInput
        : prefs.scheme === 'gamepad' && !s.padNames.length
          ? s.fallbackDevice
          : prefs.scheme;
    set({ prefs, device });
  },
  useDevice(device) {
    const s = get();
    if (s.lastInput === device) return;
    const follow = s.prefs.scheme === 'auto' || (s.prefs.scheme === 'gamepad' && !s.padNames.length);
    set({
      device: follow ? device : s.device,
      lastInput: device,
      fallbackDevice: device === 'gamepad' ? s.fallbackDevice : device,
    });
  },
  setPads(padNames, unavailable) {
    const s = get();
    if (
      s.unavailable === unavailable &&
      s.padNames.length === padNames.length &&
      s.padNames.every((id, i) => id === padNames[i])
    )
      return;
    const device =
      !padNames.length && s.device === 'gamepad'
        ? s.fallbackDevice
        : padNames.length && s.prefs.scheme === 'gamepad'
          ? 'gamepad'
          : s.device;
    const lastInput = !padNames.length && s.lastInput === 'gamepad' ? s.fallbackDevice : s.lastInput;
    set({ padNames, unavailable, device, lastInput });
  },
}));
