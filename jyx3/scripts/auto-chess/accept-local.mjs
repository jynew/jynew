// Real-time, opt-in HTTP checks. Never share a port, ledger, or verifier with a running server.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cache = path.join(root, '.cache');
fs.mkdirSync(cache, { recursive: true });
const temp = fs.mkdtempSync(path.join(cache, 'accept-rooms-'));
const children = [];
const run = (args, env, server = false) => {
  const child = spawn(process.execPath, args, {
    cwd: root, windowsHide: true, env: { ...process.env, ...env },
    stdio: ['ignore', server ? 'pipe' : 'inherit', 'inherit'],
  });
  children.push(child);
  return child;
};
function stop() {
  for (const child of children) if (child.exitCode == null && !child.signalCode) child.kill();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  const server = run(['release/auto-chess-server/server.mjs'], {
    PORT: '0', JYX3_AUTOCHESS_DATA: path.join(temp, 'rooms.json'),
    JYX3_AUTOCHESS_PREFIX: '/api/jyx3-auto-chess/v3', JYX3_STEAM_VERIFIER: '',
  }, true);
  const [startup] = await Promise.race([once(server.stdout, 'data'),
    once(server, 'exit').then(() => { throw Error('Local room server failed to start'); })]);
  const port = String(startup).match(/127\.0\.0\.1:(\d+)\/api\/jyx3-auto-chess/)?.[1];
  if (!port) throw Error('Local room server did not report a port');
  const checks = ['live-web', 'live-eight-web'].map(async name => {
    const client = run(['scripts/auto-chess/' + name + '.mjs', '--local'], { JYX3_TEST_PORT: port });
    const [code] = await once(client, 'exit');
    if (code !== 0) throw Error(name + ' failed');
  });
  await Promise.all(checks);
} finally {
  const exits = children.filter(c => c.exitCode == null && !c.signalCode && c.pid).map(c => once(c, 'exit'));
  stop();
  await Promise.allSettled(exits);
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
