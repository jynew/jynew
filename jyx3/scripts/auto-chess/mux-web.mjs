// Windows post-processing for record-web.mjs. Requires FFmpeg with drawtext and Microsoft YaHei.
// Takes only the two synchronized browser viewports. Never record a desktop, account dialog or shell.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const [directory, target, quality] = process.argv.slice(2);
if (!directory || !target?.endsWith('.mp4') || (quality && quality !== '--full')) {
  throw Error('node scripts/auto-chess/mux-web.mjs <capture directory> <output.mp4> [--full]');
}
const lines = fs.readFileSync(path.join(directory, 'evidence.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
const finish = lines.find(l => ['verified-finish', 'recovery-finish', 'idle-finish'].includes(l.event));
assert(finish?.source === 'web' && !lines.some(l => ['failure', 'page-error'].includes(l.event)), 'Incomplete web recording');
const recovery = finish.event === 'recovery-finish';
const idle = finish.event === 'idle-finish';
if (recovery) assert(finish.purchasesConfirmed);
else if (idle) {
  assert(finish.sameStandings && finish.winner === 'guest' && finish.missed === 3 && finish.autoSelected);
  assert.deepEqual(lines.filter(l => l.event === 'auto-battle' && l.sameFrames).map(l => l.round), [1, 2]);
  assert.deepEqual(lines.filter(l => l.event === 'idle-deadline' && l.hostConnected).map(l => l.round), [1, 2, 3]);
  assert.deepEqual(lines.filter(l => l.event === 'click' && l.id === 'host' && l.time <= finish.time)
    .map(l => l.label), ['创建房间']);
}
else {
  assert(finish.sameStandings && finish.distinctSeats === 2);
  assert.equal(lines.filter(l => l.event === 'verified-duel' && l.sameFrames).length, finish.round);
}
const start = lines.filter(l => l.event === 'capture-start');
assert.deepEqual(start.map(l => l.id).sort(), ['guest', 'host']);
assert(start.every(l => l.width === 1440 && l.height === 920));
assert(Math.abs(Date.parse(start[0].time) - Date.parse(start[1].time)) < 250, 'Unsynchronized starts');
const input = ['host', 'guest'].map(name => path.join(directory, name + '.webm'));
const duration = Math.min(...input.map(file => {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file],
    { encoding: 'utf8', windowsHide: true });
  assert.equal(probe.status, 0, probe.stderr);
  return Math.floor(Number(JSON.parse(probe.stdout).format.duration) * 1000);
}));
const ms = l => Date.parse(l.time) - Date.parse(start[0].time);
assert(duration >= ms(finish) + 4000, 'Missing settlement screen');
const loss = lines.some(l => l.event === 'loss-recovered');
const title = idle ? '网页双端 · 房主挂机' : recovery ? '网页断线重连' : loss ? '网页双端 · 丢包恢复' :
  lines.some(l => l.event === 'imported-kit') ? '网页打包版复测' : '网页双端实录';
const chapters = [[0, '房主创建房间']];
const events = { join: '客方加入与准备', draft: '四选一 · 选择首发', repick: '锁定前改选', bank: '留银收息', upgrade: '升级商店', relaunch: '客方重载', rejoined: '恢复原席位', offline: '房主断网',
  'waiting-for-start': '房主不开始', 'idle-finish': '连续缺席判离',
  online: '自动重连', restored: '恢复阵容与银两', 'recovery-finish': '认输结算', 'verified-finish': '服务器结算' };
for (const l of lines) {
  const label = l.event === 'purchase' ? (l.kind === 'weapon' ? '装备神兵' :
    l.kind === 'manual' ? '研习秘籍' : l.stars > 1 ? '重复招募升星' : '招募侠客') :
    l.event === 'auto-battle' ? '第 ' + l.round + ' 轮自动出战' :
    l.event === 'snapshot' && l.id === 'host' && l.phase === 'prep'
    ? '第 ' + l.round + ' 轮' : l.event === 'dropped-request' ? '锁阵请求未送达' :
      l.event === 'dropped-reply' ? (l.action === 'buy' ? '购买回包丢失' : l.action === 'pick' ? '选将回包丢失' : '准备回包丢失') : events[l.event];
  if (label && !chapters.some(c => c[1] === label)) {
    const lead = l.event === 'join' ? 2200 : l.event === 'verified-finish' ? 1800 :
      l.event === 'dropped-reply' && l.action === 'ack' ? 1600 : 0;
    chapters.push([Math.max(ms(l) - lead, chapters.at(-1)[0] + 1), label]);
  }
}
const metadata = path.join(directory, 'chapters.txt');
fs.writeFileSync(metadata, ';FFMETADATA1\ntitle=江湖棋局 · Kysol 亚服' + title + '\n' + chapters.map(([time, name], k) =>
  '[CHAPTER]\nTIMEBASE=1/1000\nSTART=' + time + '\nEND=' + (chapters[k + 1]?.[0] ?? duration) + '\ntitle=' + name).join('\n'));
const label = (text, x, size, color, font = 'msyhbd') =>
  "drawtext=fontfile='C\\:/Windows/Fonts/" + font + ".ttc':text='" + text + "':fontsize=" + size +
  ':fontcolor=' + color + ':x=' + x + ':y=(78-th)/2';
const header = (side, x) => [label(side, x + 36, 34, '0xebd5a8'),
  label('江湖棋局    /    ' + title, x + 244, 26, '0xb9b4a5', 'msyh'),
  label('Kysol  ·  亚服', x + 1218, 25, '0xb9b4a5', 'msyh')].join(',');
const notices = lines.filter(l => ['dropped-reply', 'dropped-request', 'relaunch'].includes(l.event)).map(l => {
  const text = l.event === 'relaunch' ? '重载后恢复原席位' : {
    pick: '选将回包丢失 · 核对首发', buy: '购买回包丢失 · 核对银两', submit: '锁阵请求丢失 · 自动补发', ack: '准备回包丢失 · 核对轮次',
  }[l.action];
  const x = l.id === 'host' ? 732 : 2172;
  const at = Math.max(0, ms(l) / 1000 - 0.3);
  return label(text, x, 28, '0xf3bb75') + ":enable='between(t," + at + ',' + (at + 4.5) + ")',";
}).join('');
const filter = '[0:v]setpts=PTS-STARTPTS[a];[1:v]setpts=PTS-STARTPTS[b];[a][b]hstack=inputs=2:shortest=1,' +
  'pad=2880:1000:0:80:color=0x191c1a,drawbox=x=0:y=78:w=iw:h=2:c=0x8c744c:t=fill,' +
  'drawbox=x=1439:y=0:w=2:h=ih:c=0x8c744c:t=fill,' + header(idle ? '房主挂机' : '房主视角', 0) + ',' + header('客方视角', 1440) +
  ',' + notices + (quality ? '' : 'scale=2016:700:flags=lanczos,') + 'format=yuv420p[v]';
const run = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', input[0], '-i', input[1],
  '-f', 'ffmetadata', '-i', metadata, '-filter_complex', filter, '-map', '[v]', '-map_metadata', '2',
  '-map_chapters', '2', '-an', '-c:v', 'libx264', '-threads', '8', '-preset', quality ? 'veryfast' : 'fast',
  '-crf', quality ? '17' : '22', '-movflags', '+faststart', target], { stdio: 'inherit', windowsHide: true });
if (run.status !== 0) throw run.error ?? Error('FFmpeg failed');
console.log(JSON.stringify({ target, title, duration, chapters: chapters.length, bytes: fs.statSync(target).size }));
