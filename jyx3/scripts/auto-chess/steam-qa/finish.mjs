// Operator-side only. Query Kysol with the verified lobby number, never ship
// Steam IDs or private material back and forth with either recording.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { compare } from './compare.mjs';

const [host, guest, output, consent, ...rest] = process.argv.slice(2);
assert(host && guest && output && consent === '--kysol' && !rest.length,
  'node finish.mjs <host-dir> <guest-dir> <new-output-dir> --kysol');
assert(!fs.existsSync(output), 'Use a new output directory');

function run(cmd, args, options = {}) {
  const proc = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...options });
  if (proc.status !== 0) throw proc.error ?? Error(cmd + ' failed: ' + proc.stderr?.slice(-480));
  return proc.stdout;
}
function probe(file) {
  const { streams } = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_type,codec_name,width,height,duration', '-of', 'json', file]));
  assert(streams.length === 1 && streams[0].codec_name === 'h264' &&
    streams[0].width >= 960 && streams[0].height >= 600, 'Missing or invalid game video');
  return Math.floor(1000 * Number(streams[0].duration));
}
async function capture(dir) {
  const events = fs.readFileSync(path.resolve(dir, 'events.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert(events.at(-1)?.event === 'saved', 'Only completed game recordings qualify');
  const file = path.resolve(dir, 'window.mp4');
  const sum = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) sum.update(chunk);
  const videoHash = sum.digest('hex');
  assert.equal(videoHash, events.at(-1).videoHash);
  return { events, videoHash, duration: probe(file), file };
}
const [a, b] = await Promise.all([capture(host), capture(guest)]);
const lobby = c => c.events.find(e => e.event === 'seated')?.room;
const id = lobby(a);
assert(typeof id === 'string' && /^\d{18}$/.test(id) && BigInt(id) >> 52n === 24n && id === lobby(b),
  'Expected a matching Steam lobby');
const gitSsh = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'usr', 'bin', 'ssh.exe');
const ssh = process.platform === 'win32' && fs.existsSync(gitSsh) ? gitSsh : 'ssh';
const receipt = JSON.parse(run(ssh, ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', 'kysol',
  'node --no-warnings --input-type=module - ' + id], {
  input: fs.readFileSync(new URL('../verify-match.mjs', import.meta.url)), timeout: 30000,
}));
assert.equal(receipt.roomId, id);
const result = compare(receipt, a, b);
const { duration, actions, delays } = result;
fs.mkdirSync(output, { recursive: false });
const metadata = path.resolve(output, 'chapters.txt');
const file = path.resolve(output, 'steam-match.mp4');
const chapters = [[0, 'Steam 大厅']];
const names = { create: '创建房间', join: '加入房间', draft: '四选一 · 首发侠客', bank: '留银收息',
  upgrade: '升级商店', settlement: '亚服结算' };
for (const e of actions) {
  const title = e.event === 'purchase' ? e.kind === 'weapon' ? '装备神兵' : e.kind === 'manual' ? '研习秘籍' :
    e.stars > 1 ? '同名侠客升星' : '招募侠客' : e.event === 'duel' ? '第 ' + e.round + ' 轮交锋' : names[e.event];
  if (!title || chapters.some(([, s]) => s === title)) continue;
  const at = Math.max(chapters.at(-1)[0] + 1, e.at - (e.event === 'purchase' || e.event === 'join' ? 1600 : 900));
  assert(at < duration);
  chapters.push([at, title]);
}
fs.writeFileSync(metadata, ';FFMETADATA1\ntitle=江湖棋局 · Steam 双账号实录\n' + chapters.map(([ms, title], i) =>
  '[CHAPTER]\nTIMEBASE=1/1000\nSTART=' + ms + '\nEND=' + (chapters[i + 1]?.[0] ?? duration) + '\ntitle=' + title).join('\n'));
const pane = (n, wait) => '[' + n + ':v]setpts=PTS-STARTPTS,fps=25,scale=1366:840:force_original_aspect_ratio=decrease,' +
  'pad=1366:840:(ow-iw)/2:(oh-ih)/2:color=0x171916,setsar=1,tpad=start_duration=' + wait / 1000 +
  ':start_mode=add:color=0x171916:stop_mode=clone:stop_duration=' + duration / 1000 + '[p' + n + ']';
const label = (s, x, size, color) => "drawtext=fontfile='C\\:/Windows/Fonts/msyhbd.ttc':text='" + s +
  "':x=" + x + ':y=(80-th)/2:fontsize=' + size + ':fontcolor=' + color;
const graph = [pane(0, delays[0]), pane(1, delays[1]),
  '[p0][p1]hstack=inputs=2,pad=2732:920:0:80:color=0x191c1a,drawbox=x=0:y=78:w=iw:h=2:c=0x8c744c:t=fill,' +
  'drawbox=x=1365:y=0:w=2:h=ih:c=0x8c744c:t=fill,' +
  [0, 1366].flatMap((x, i) => [label(i ? '客方视角' : '房主视角', x + 36, 34, '0xebd5a8'),
    label('江湖棋局    /    Steam 双账号实录', x + 244, 26, '0xb9b4a5'),
    label('Kysol  ·  亚服', x + 1132, 25, '0xb9b4a5')]).join(',') + ',format=yuv420p[v]'].join(';');
run('ffmpeg', ['-n', '-loglevel', 'error', '-i', a.file, '-i', b.file, '-f', 'ffmetadata', '-i', metadata,
  '-filter_complex', graph, '-map', '[v]', '-map_metadata', '2', '-map_chapters', '2', '-an', '-c:v', 'libx264',
  '-crf', '17', '-threads', '8', '-preset', 'veryfast', '-movflags', '+faststart', '-t', String(duration / 1000), file]);
assert(Math.abs(probe(file) - duration) < 150, 'Mux duration mismatch');
const report = { ...receipt, recordingCompared: true, starUps: result.starUps, purchases: result.purchases,
  matchingFrames: result.matchingFrames, duration, delays, chapters, captures: [a.videoHash, b.videoHash] };
fs.writeFileSync(path.resolve(output, 'verified.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ file, room: id, round: receipt.round, starUps: result.starUps, duration }));
