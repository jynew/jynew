import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { dirname, resolve } from 'node:path';

// The child owns the native game-server handle and talks only to this process.
// Never log tickets or echo raw callback data to clients.
export function openSteamVerifier(script, appId) {
  const pending = new Map();
  let child, restarting, sequence = 0, online = false, closing = false;
  function start() {
    if (!script || closing) return;
    const cwd = dirname(resolve(script));
    child = spawn('/usr/bin/python3', ['-B', resolve(script)], {
      cwd, stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...process.env, SteamAppId: String(appId), LD_LIBRARY_PATH: cwd },
    });
    child.stdin.on('error', () => {});
    child.on('error', () => { online = false; });
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.startsWith('STEAM ')) return;
      let row;
      try { row = JSON.parse(line.slice(6)); } catch { return; }
      if (typeof row.ready === 'boolean') {
        online = row.ready;
        console.info('[steam] ticket verification', online ? 'online' : 'offline');
      } else {
        pending.get(row.id)?.(row.status);
      }
    });
    child.once('close', () => {
      online = false;
      for (const done of pending.values()) done('unavailable');
      if (!closing) restarting = setTimeout(start, 5000);
    });
  }
  start();
  return {
    isReady: () => online,
    verify(steamId, ticket) {
      if (!online || pending.size >= 64) return Promise.resolve('unavailable');
      const id = ++sequence;
      return new Promise((resolveTicket) => {
        const timer = setTimeout(() => pending.get(id)?.('unavailable'), 9500);
        pending.set(id, (status) => {
          pending.delete(id);
          clearTimeout(timer);
          resolveTicket(status);
        });
        child.stdin.write(JSON.stringify({ id, steamId, ticket }) + '\n');
      });
    },
    close() {
      closing = true;
      clearTimeout(restarting);
      child?.stdin.end();
    },
  };
}
