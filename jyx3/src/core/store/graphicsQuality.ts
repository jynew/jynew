/** Device selection shared by game settings and the renderer. */
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'extreme';

interface DeviceHints {
  userAgent: string;
  maxTouchPoints?: number;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export function recommendedQuality(mobile: boolean, cores?: number, memoryGB?: number): GraphicsQuality {
  if ((memoryGB && memoryGB <= 2) || (cores && cores <= 2)) return 'low';
  // Device Memory is rounded and often absent on WebKit. Avoid MSAA and
  // real-time shadows on small phones even if their CPU has many cores.
  if (mobile && ((!cores && !memoryGB) || (cores && cores <= 4) || (memoryGB && memoryGB <= 4))) return 'low';
  if (cores && cores <= 4 && memoryGB && memoryGB <= 4) return 'low';
  if (mobile || (memoryGB && memoryGB <= 4) || (cores && cores <= 4)) return 'medium';
  return 'high';
}

export function mobileGraphicsDevice(device: DeviceHints, shortSide = Infinity): boolean {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|HarmonyOS/i.test(device.userAgent)
    || ((device.maxTouchPoints ?? 0) > 1 && (/Macintosh/i.test(device.userAgent) || shortSide <= 540));
}

export function initialQuality(device?: DeviceHints, shortSide?: number): GraphicsQuality {
  if (!device) return 'high';
  return recommendedQuality(mobileGraphicsDevice(device, shortSide), device.hardwareConcurrency, device.deviceMemory);
}

// Some devices expose desktop CPU counts despite software WebGL. Classify
// locally, after a context exists and before loading the first exploration map.
export function graphicsBackend(maxTextureSize: number, renderer = ''): 'software' | 'limited' | 'integrated' | 'hardware' {
  if (/SwiftShader|llvmpipe|softpipe|Microsoft Basic Render Driver|\bWARP\b/i.test(renderer)) return 'software';
  if (maxTextureSize > 0 && maxTextureSize <= 4096) return 'limited';
  // These parts can expose large texture limits while struggling with 1080p MSAA.
  // Leave discrete Radeon / Arc and unrecognized devices to the frame monitor.
  if (/AMD Radeon\(TM\) Graphics\b|Intel(?:\(R\))? (?:UHD|HD) Graphics\b/i.test(renderer)) return 'integrated';
  return 'hardware';
}
