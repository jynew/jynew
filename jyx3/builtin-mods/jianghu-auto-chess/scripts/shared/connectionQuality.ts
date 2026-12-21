// @mod-owned
// Passive, application-level RTT. The authority may attach timing outside the game payload.
export interface ServerTiming { busy?: boolean; processingMs?: number }
export type LinkState = 'normal' | 'waiting' | 'slow' | 'busy' | 'offline' | 'unavailable';
export interface ConnectionQuality { pingMs: number | null; state: LinkState }

export function createConnectionQuality(now: () => number) {
  let sent = 0, accepted = 0, measuredAt = -Infinity;
  let slow = 0, healthy = 0, pendingAt = Infinity;
  let state: LinkState = 'normal';
  let pingMs: number | null = null;
  function reset() {
    accepted = ++sent;
    measuredAt = -Infinity;
    pendingAt = Infinity;
    state = 'normal';
    pingMs = null;
    slow = healthy = 0;
  }
  function begin() {
    const id = ++sent;
    const start = now();
    pendingAt = start;
    return (failure?: 'offline' | 'unavailable' | 'ignore', timing?: ServerTiming) => {
      if (id <= accepted) return;
      accepted = id;
      if (id === sent) pendingAt = Infinity;
      if (failure === 'ignore') return;
      measuredAt = now();
      if (failure) {
        state = failure;
        pingMs = null;
        slow = healthy = 0;
        return;
      }
      pingMs = Math.max(1, Math.round(measuredAt - start));
      // Don't attribute a long turn on the server to the player's connection.
      const work = timing?.processingMs;
      const serviceMs = typeof work === 'number' && Number.isFinite(work) && work >= 0
        ? Math.min(work, pingMs) : 0;
      const delay = pingMs - serviceMs;
      if (state === 'offline' || state === 'unavailable') state = 'normal';
      if (timing?.busy === true || serviceMs >= 300) {
        state = 'busy';
        slow = healthy = 0;
        return;
      }
      slow = delay >= 300 ? slow + 1 : 0;
      healthy = delay < (state === 'busy' ? 300 : 220) ? healthy + 1 : 0;
      if (delay >= 1000 || slow >= 2) state = 'slow';
      else if (healthy >= 2) state = 'normal';
    };
  }
  function read(): ConnectionQuality {
    const time = now();
    if (time - pendingAt >= 1500) return { pingMs: null, state: 'waiting' };
    if (time - measuredAt > 12_000 && pingMs != null) return { pingMs: null, state: 'normal' };
    return { pingMs, state };
  }
  return { begin, read, reset };
}
