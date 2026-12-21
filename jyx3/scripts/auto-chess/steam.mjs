import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { dirname, resolve } from 'node:path';

// Only the child owns the native handle. A ticket must never enter argv, logs or the ledger.
export function openSteamVerifier(script, appId, launch = spawn) {
  const pending = new Map();
  let child, restarting, heartbeat, sequence = 0, online = false, closing = false;
  function offline() {
    online = false;
    for (const done of pending.values()) done('unavailable');
  }
  function start() {
    if (!script || closing) return;
    const cwd = dirname(resolve(script));
    const worker = launch('/usr/bin/python3', ['-I', '-B', resolve(script)], {
      cwd, stdio: ['pipe', 'pipe', 'ignore'],
      env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', SteamAppId: String(appId), LD_LIBRARY_PATH: cwd },
    });
    child = worker;
    let failed = false;
    const retired = () => {
      if (worker !== child) return;
      child = undefined;
      clearTimeout(heartbeat);
      offline();
      if (!closing) restarting = setTimeout(start, 5000);
    };
    const fail = () => {
      if (worker !== child || failed || closing) return;
      failed = true;
      clearTimeout(heartbeat);
      offline();
      if (worker.pid == null) retired();
      else worker.kill('SIGKILL');
    };
    // The game continues even if the native verifier stops pumping callbacks.
    heartbeat = setTimeout(fail, 60_000);
    worker.once('error', fail);
    worker.once('close', retired);
    // A failed launch may have no pipes or PID. A later close must not queue a second restart.
    if (!worker.stdin || !worker.stdout) return fail();
    worker.stdin.on('error', fail);
    worker.stdout.on('error', fail);
    const lines = createInterface({ input: worker.stdout });
    lines.on('error', fail);
    lines.on('line', line => {
      if (worker !== child || failed || closing || !line.startsWith('STEAM ')) return;
      let row;
      try { row = JSON.parse(line.slice(6)); } catch { return; }
      if (!row || typeof row !== 'object') return;
      if (typeof row.ready === 'boolean') {
        clearTimeout(heartbeat);
        heartbeat = setTimeout(fail, 20_000);
        if (row.ready !== online) console.info('[steam] ticket verification', row.ready ? 'online' : 'offline');
        if (row.ready) online = true;
        else offline();
      } else if (online && Number.isSafeInteger(row.id)) {
        const result = row.status === 'verified' || row.status === 'rejected' ? row.status : 'unavailable';
        pending.get(row.id)?.(result);
      }
    });
  }
  start();
  return {
    isReady: () => online,
    verify(steamId, ticket) {
      if (!online || pending.size >= 64 || !child?.stdin.writable || child.stdin.writableNeedDrain) {
        return Promise.resolve('unavailable');
      }
      if (typeof steamId !== 'string' || !/^76561\d{12}$/.test(steamId) ||
          typeof ticket !== 'string' || !/^(?:[0-9a-f]{2}){16,4096}$/.test(ticket)) {
        return Promise.resolve('rejected');
      }
      const id = ++sequence;
      return new Promise(resolveTicket => {
        const timer = setTimeout(() => pending.get(id)?.('unavailable'), 9500);
        pending.set(id, status => {
          pending.delete(id);
          clearTimeout(timer);
          resolveTicket(status);
        });
        try {
          child.stdin.write(JSON.stringify({ id, steamId, ticket }) + '\n', err => {
            if (err) pending.get(id)?.('unavailable');
          });
        } catch { pending.get(id)?.('unavailable'); }
      });
    },
    close() {
      closing = true;
      clearTimeout(restarting);
      clearTimeout(heartbeat);
      offline();
      child?.stdin?.end();
    },
  };
}
