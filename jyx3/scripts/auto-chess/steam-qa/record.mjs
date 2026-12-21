// Windows only. Run "node record.mjs <Steam build> probe", or explicitly opt
// into Kysol with "host --kysol" / "guest --kysol <18 digit lobby ID>".
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { createReadStream } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { driveMatch, nativeRun } from './driver.mjs';

const [source, side, consent, argument, ...rest] = process.argv.slice(2);
let target = argument;
if (side === 'guest' && consent === '--kysol' && !argument && process.stdin.isTTY) {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try { target = (await input.question('请输入房主画面上的 18 位 Steam 房间号 > ')).trim(); }
  finally { input.close(); }
}
if (process.platform !== 'win32' || !source || rest.length ||
    !(side === 'probe' ? !consent && !target : consent === '--kysol' &&
      (['host', 'room-probe'].includes(side) ? !target : side === 'guest' && /^\d{18}$/.test(target) && BigInt(target) >> 52n === 24n))) {
  throw Error('node record.mjs <Steam build> probe | room-probe --kysol | host --kysol | guest --kysol <Steam lobby ID>');
}
const game = path.resolve(source);
const epoch = Date.now() - performance.now();
const now = () => Math.round(epoch + performance.now());
const out = path.resolve('captures', side + '-' + now());
const www = path.join(game, 'www');
const mod = fs.readFileSync(path.join(www, 'mods', 'autochess.json'));
const { meta } = JSON.parse(mod);
if (meta.id !== 'jianghu-auto-chess' || meta.version !== '3.0.0' || !mod.includes('kysol.xiastart.com/api/jyx3-auto-chess/v3')) {
  throw Error('Expected the v3 Steam build');
}
const ffmpeg = process.env.JYX3_QA_FFMPEG || 'ffmpeg.exe';
const filters = spawnSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8', windowsHide: true });
if (filters.status !== 0 || !filters.stdout.includes('gfxcapture')) throw Error('FFmpeg with gfxcapture is required');
fs.mkdirSync(out, { recursive: true });
// The untouched original is never used as a write target. Only this new directory
// and process-local environment are used, even for a non-English Windows profile.
// Profiles never live alongside shareable media, even if the PC shuts down mid-game.
const scratch = path.resolve('.cache', 'steam-qa');
fs.mkdirSync(scratch, { recursive: true });
const run = fs.mkdtempSync(path.join(scratch, 'temporary-'));
const session = randomBytes(8).toString('hex');
const exe = 'jianghu_qa_' + session + '.exe';
const video = path.join(out, 'window.mp4');
const manifest = path.join(out, 'events.jsonl');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function fileHash(file) {
  const sum = createHash('sha256');
  for await (const chunk of createReadStream(file)) sum.update(chunk);
  return sum.digest('hex');
}
const write = row => {
  fs.appendFileSync(manifest, JSON.stringify({ ...row, side, time: now() }) + '\n');
  console.log(row.event, row.reason || row.room || row.round || '');
};
console.log(out);
let app, recorder, recorded, timer, done;
const finished = new Promise(resolve => { done = resolve; });
const limit = (ms, reason) => {
  clearTimeout(timer);
  timer = setTimeout(() => done(reason), ms);
};
for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.once(event, () => done('cancelled'));
}

async function capture() {
  if (recorder) throw Error('duplicate-capture');
  const graph = 'gfxcapture=window_exe=' + exe + ':capture_cursor=0:max_framerate=30:output_fmt=bgra,' +
    'hwdownload,format=bgra,crop=trunc(iw/2)*2:trunc(ih/2)*2,setpts=PTS-STARTPTS,fps=25,format=yuv420p[out]';
  recorder = spawn(ffmpeg, ['-hide_banner', '-nostats', '-loglevel', 'error', '-stats_period', '0.2',
    '-progress', 'pipe:1', '-filter_complex', graph, '-map', '[out]', '-an', '-c:v', 'libx264',
    '-threads', '6', '-crf', '17', '-tune', 'zerolatency', '-preset', 'veryfast', '-movflags', '+faststart', '-n', video],
  { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  recorder.stdin.on('error', () => {});
  const started = now();
  recorded = once(recorder, 'close').then(([code]) => code, () => -1);
  recorded.then(() => done('recorder-exited'));
  // Do not click the lobby until the encoder has actually produced video.
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('no-frames')), 12000);
    function ready(chunk) {
      const progress = /out_time_us=(\d+)/.exec(chunk);
      if (!progress || Number(progress[1]) <= 0) return;
      clearTimeout(timeout);
      recorder.stdout.off('data', ready);
      recorder.stdout.resume(); // Drain -progress throughout the entire match.
      write({ event: 'video', origin: Math.max(started, now() - Math.round(Number(progress[1]) / 1000)) });
      resolve();
    }
    recorder.stdout.on('data', ready);
  });
}

// No debug or control port. Accept a bounded stream of QA events only, from
// this WebView and this run. Never echo request bodies or record raw DTOs.
const channel = '/' + randomBytes(32).toString('hex');
const allowed = new Set('boot capture lobby identity probe-only create join seated pair start ready deal draft purchase bank upgrade lock duel settlement end failure'.split(' '));
const server = createServer(async (req, res) => {
  if (req.headers.origin !== 'http://tauri.localhost' || req.url !== channel || req.method !== 'POST') {
    res.writeHead(403).end();
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
  try {
    let raw = '';
    for await (const part of req) {
      raw += part;
      if (raw.length > 4096) throw Error('large-message');
    }
    const row = JSON.parse(raw);
    if (!allowed.has(row.event) || /76561\d{12}|ticket|sessionToken|displayName|playerId/i.test(JSON.stringify(row))) {
      throw Error('bad-message');
    }
    write(row);
    if (row.event === 'capture') await capture();
    if (row.event === 'seated' && side === 'host') console.log('客方请加入 Steam 房间 ' + row.room);
    res.writeHead(204).end();
    if (row.event === 'failure') {
      if (row.reason === 'steam-offline') console.log('Steam 未联网。请在客户端恢复登录后重新预检。');
      if (['same-account', 'wrong-role'].includes(row.reason)) console.log('当前账号没有取得指定席位。双端必须登录不同账号。');
      done('client-failed');
    } else if (row.event === (side.endsWith('probe') ? 'probe-only' : 'end')) done('complete');
    // A lobby wait includes a clean leave. A replay includes both ACKs and
    // waiting for the next shop to become visible on the slower machine.
    else limit(({ seated: 300000, duel: 230000 })[row.event] ?? 150000, 'client-stalled');
  } catch {
    res.writeHead(400).end();
    done('capture-error');
  }
});

let result;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port + channel;
  const web = path.join(run, 'www');
  fs.cpSync(www, web, { recursive: true });
  fs.copyFileSync(path.join(game, 'wuxia_launch.exe'), path.join(run, exe));
  fs.copyFileSync(path.join(game, 'steam_api64.dll'), path.join(run, 'steam_api64.dll'));
  fs.writeFileSync(path.join(run, 'steam_appid.txt'), '2098790\n');
  const page = path.join(web, 'index.html');
  if (!fs.lstatSync(page).isFile()) throw Error('Expected a regular HTML entry point');
  const original = fs.readFileSync(page, 'utf8');
  if (!original.includes('<head>')) throw Error('No entry point');
  const config = JSON.stringify({ side, target, endpoint });
  const bootstrap = '<script>document.currentScript.remove();history.replaceState(null,"","?mute=1&lang=zh-CN");(' +
    nativeRun.toString() + ')(' + driveMatch.toString() + ',' + config + ');</script>';
  fs.writeFileSync(page, original.replace('<head>', () => '<head><meta charset="utf-8">' + bootstrap));
  write({ event: 'launch', modHash: hash(mod), executableHash: hash(fs.readFileSync(path.join(run, exe))) });
  app = spawn(path.join(run, exe), [], { cwd: run, windowsHide: false, stdio: 'ignore',
    env: { ...process.env, SteamAppId: '2098790', JYX3_WWW_DIR: web,
      WEBVIEW2_USER_DATA_FOLDER: path.join(run, 'profile'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--mute-audio --disable-background-timer-throttling --disable-renderer-backgrounding' } });
  app.once('error', () => done('launch-error'));
  app.once('exit', () => done('game-closed'));
  limit(60000, 'no-client');
  result = await finished;
} finally {
  clearTimeout(timer);
  server.close();
  server.closeAllConnections();
  if (recorder) {
    if (result === 'client-failed') await delay(2500);
    recorder.stdin.end('q\n');
    if (result === 'capture-error') recorder.kill();
    const kill = setTimeout(() => recorder.kill(), 25000);
    if (await recorded !== 0) result = 'video-incomplete';
    clearTimeout(kill);
  }
  if (app?.pid && app.exitCode === null && !app.signalCode) {
    const closed = once(app, 'exit');
    app.kill();
    await closed;
  }
  // Never walk an externally supplied directory when cleaning up.
  if (path.dirname(run) === scratch && path.basename(run).startsWith('temporary-')) {
    try {
      await fs.promises.rm(run, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      console.warn('临时 WebView 配置仍被占用，请仅保留 captures 内的录像和事件文件。临时目录位于', run);
    }
  }
}
if (result !== 'complete' || side.endsWith('probe')) {
  if (fs.existsSync(video)) fs.renameSync(video, path.join(out, 'diagnostic-only.mp4'));
  write({ event: 'diagnostic-only', reason: result });
  if (result !== 'complete') process.exitCode = 1;
} else {
  write({ event: 'saved', bytes: fs.statSync(video).size, videoHash: await fileHash(video) });
  console.log('仅本端录制完毕。还需核对另一端录像和亚服账本。');
}
