import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const PROTOCOL = 'jianghu-auto-chess/v3';
export const APP_ID = 2098790;
export const DEFAULTS = Object.freeze({
  capacity: 256, onlineMs: 15_000, lobbyGraceMs: 45_000, readyWaitMs: 25_000,
  startMs: 45_000, idleRoomMs: 10 * 60_000, prepMs: 55_000, resultMs: 65_000,
  missedRounds: 3, maxRounds: 10, retentionMs: 12 * 60 * 60_000,
  idleGraceMs: 12_000, archiveCapacity: 1024, recoveryMs: 20_000,
  memberWaitMs: 2500, webRoomsPerOrigin: 12, steamRoomsPerAccount: 2,
});
export class RoomError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}
export function check(ok, code, status) {
  if (!ok) throw new RoomError(code, status);
}
const marketErrors = new Set(['invalid-upgrade', 'insufficient-gold', 'unknown-offer', 'invalid-pick',
  'max-stars', 'team-full', 'unknown-target', 'already-equipped', 'manual-mastered']);
function requireBody(body) {
  check(body && typeof body === 'object' && !Array.isArray(body), 'invalid-body', 400);
}
const unique = (items) => [...new Set(items)];
const digest = (v) => createHash('sha256').update(v).digest('hex');
const token = () => randomBytes(32).toString('hex');
const seedFor = (...parts) => Number.parseInt(digest(parts.join('/')).slice(0, 8), 16);
const validUser = (id) => typeof id === 'string' && /^76561\d{12}$/.test(id) &&
  BigInt(id) >> 32n === 0x1100001n;
const validLobby = (id) => typeof id === 'string' && /^\d{18}$/.test(id) &&
  (BigInt(id) >> 52n) === 0x18n;
const clean = (s, fallback, size = 24) =>
  typeof s === 'string' && s.replace(/[<>\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, size) || fallback;
const maxSeats = (n) => Number.isInteger(n) ? Math.max(2, Math.min(n, 8)) : 8;
const player = (r, id) => r.players.find((v) => v.id === id);
const active = (r) => r.players.filter((p) => r.battle.stats[p.id].alive);
const aliveCount = (r) => active(r).length;
function summary(r) {
  return { id: r.id, mode: r.mode, name: r.name, players: r.players.length, maxPlayers: r.maxPlayers,
    status: r.phase === 'room' ? 'waiting' : r.phase === 'finished' ? 'finished' : 'playing',
    hostName: player(r, r.host)?.displayName ?? '', source: r.source };
}

function participant(id, name, now, host) {
  return { id, displayName: clean(name, '少侠'), ready: host, joined: now, seen: now,
    members: [], owner: null, readyAt: host ? now : null };
}

function standings(r, viewer) {
  const b = r.battle;
  return r.players.map(({ id, displayName }) => {
    const { hp, maxHp, alive, wins, losses, streak, missed, outRound, exit, gold } = b.stats[id];
    return { id, displayName, hp, maxHp, alive, wins, losses, streak, missed, outRound, exit,
      ...(viewer && viewer !== id ? {} : { gold }) };
  })
    .sort((a, c) => Number(c.alive) - Number(a.alive) ||
      (c.outRound ?? 0) - (a.outRound ?? 0) || c.hp - a.hp || c.wins - a.wins ||
      a.losses - c.losses || seedFor(b.seed, a.id) - seedFor(b.seed, c.id));
}

function drop(stats, round, reason) {
  Object.assign(stats, { hp: 0, alive: false, outRound: round, exit: reason });
}

function finish(r, now, reason) {
  if (r.phase === 'finished') return;
  const b = r.battle;
  const ranked = standings(r);
  r.phase = 'finished';
  r.deadline = 0;
  b.finishedAt = now;
  b.reason = reason;
  b.winnerId = ranked.find((p) => p.alive)?.id ?? null;
  b.final = ranked;
}

function beginRound(r, now, rules, tactics) {
  const b = r.battle;
  // A survivor can continue before a defeated peer even receives its next
  // heartbeat. Keep just the last personal defeat for each eliminated participant.
  for (const duel of b.duels ?? []) {
    for (const id of [duel.left, duel.right]) {
      if (b.stats[id].exit === 'defeat' && b.stats[id].outRound === b.round) {
        (b.lastDefeats ??= {})[id] = { round: b.round, resolvedAt: b.resolvedAt, duel, result: b.results[id] };
      }
    }
  }
  r.phase = 'prep';
  b.recoveryUntil = 0;
  r.deadline = now + rules.prepMs;
  b.round += 1;
  b.participants = active(r).map((p) => p.id);
  b.preparingAt = now;
  b.offers = tactics.market.deal(b.round, seedFor(b.seed, 'draft'), seedFor(b.seed, 'shop', b.round));
  for (const id of b.participants) b.stats[id].bought = [];
  b.engaged = {};
  b.prepGrace = b.resultGrace = false;
  b.locked = {};
  b.acks = {};
  b.results = {};
  b.duels = [];
  b.resolvedAt = 0;
}

function createBattle(r, now, rules, seats, tactics) {
  const ids = seats.map((p) => p.id);
  check(unique(ids).length === seats.length && seats.length >= 2 && seats.length <= 8, 'need-two-players');
  r.players = seats;
  if (!ids.includes(r.host)) r.host = ids[0];
  r.battle = { seed: token(), round: 0, history: [], startedAt: now,
    stats: Object.fromEntries(ids.map((id) => [id, {
      hp: 100, maxHp: 100, wins: 0, losses: 0, streak: 0, lossStreak: 0, gold: 4, missed: 0, byes: 0,
      alive: true, team: [], shopLevel: 1, bought: [],
    }])) };
  beginRound(r, now, rules, tactics);
}

function resolveRound(r, now, rules, tactics) {
  const b = r.battle;
  // Only an existing seat can be played automatically. No new participant is ever created here.
  let participants = active(r);
  if (participants.length <= 1) { finish(r, now, 'last-standing'); return; }
  for (const p of participants) {
    const stats = b.stats[p.id];
    if (!stats.team.length && b.round === 1) {
      const pick = b.offers[seedFor(b.seed, 'timeout', p.id) % b.offers.length];
      stats.team = [{ characterId: pick.id, stars: 1 }];
    }
    if (b.locked[p.id] === 'auto' && !b.engaged[p.id]) stats.missed++;
    else stats.missed = 0;
    if (stats.missed >= rules.missedRounds) drop(stats, b.round, 'idle');
  }
  participants = active(r);
  if (participants.length <= 1) {
    finish(r, now, participants.length ? 'idle' : 'abandoned');
    return;
  }
  // Order by seeded lot, not by submitted strength or HTTP request arrival order.
  const lot = (id) => seedFor(b.seed, b.round, id);
  const ids = participants.map((p) => p.id).sort((a, c) => lot(a) - lot(c));
  if (ids.length % 2) {
    const bye = ids.reduce((a, c) => b.stats[c].byes < b.stats[a].byes ? c : a);
    ids.splice(ids.indexOf(bye), 1);
    b.stats[bye].byes++;
    b.results[bye] = { outcome: 'bye', damage: 0, opponentId: null, ...tactics.market.income(b.stats[bye], 'bye', 0) };
  }
  while (ids.length) {
    const left = ids.shift(), right = ids.shift();
    const duel = tactics.fight(b.stats[left], b.stats[right], seedFor(b.seed, b.round, left, right));
    const winner = duel.leftWon ? left : right;
    const loser = winner === left ? right : left;
    const w = b.stats[winner], l = b.stats[loser];
    const damage = Math.min(l.hp, 9 + duel.survivors * 2 + Math.floor((b.round - 1) * 1.5));
    w.wins++; w.streak++; w.lossStreak = 0;
    l.hp -= damage;
    l.losses++; l.streak = 0; l.lossStreak++;
    if (!l.hp) drop(l, b.round, 'defeat');
    const replayId = digest(JSON.stringify(duel.playback)).slice(0, 16);
    b.duels.push({ left, right, replayId, playback: duel.playback });
    const common = { replayId, capped: duel.capped };
    b.results[winner] = { ...common, outcome: 'victory', opponentId: loser, damage: 0,
      ...tactics.market.income(w, 'victory', 0) };
    b.results[loser] = { ...common, outcome: 'defeat', opponentId: winner, damage,
      ...tactics.market.income(l, 'defeat', l.lossStreak) };
  }
  b.resolvedAt = now;
  b.recoveryUntil = 0;
  b.history.push({ round: b.round, at: now, inputs: { ...b.locked }, results: { ...b.results } });
  if (aliveCount(r) <= 1 || b.round >= rules.maxRounds) {
    finish(r, now, aliveCount(r) <= 1 ? 'last-standing' : 'round-limit');
  } else {
    r.phase = 'result';
    r.deadline = now + rules.resultMs;
  }
}

function advanceBattle(r, now, rules, tactics) {
  const b = r.battle;
  if (r.phase === 'finished') return false;
  if (aliveCount(r) <= 1) {
    finish(r, now, 'forfeit');
    return true;
  }
  const alive = active(r);
  if (r.phase === 'prep') {
    const pending = alive.filter((p) => !b.locked[p.id]);
    if (now < r.deadline && pending.length) {
      // The first missed turn has a full reconnect window. After that, only shorten
      // the wait when every active player is finished and only repeat idlers remain.
      const cutoff = (b.preparingAt ?? now) + rules.idleGraceMs;
      if (pending.length < alive.length && cutoff < r.deadline && !b.prepGrace &&
        pending.every((p) => b.stats[p.id].missed > 0 && !b.engaged?.[p.id])) {
        b.prepGrace = true;
        r.deadline = Math.min(r.deadline, Math.max(now + 3000, cutoff, b.recoveryUntil ?? 0));
        return true;
      }
      return false;
    }
    // Commit every pairing together. A failure in the second duel must not award
    // the first pair twice when the server retries on its next tick.
    const draft = { ...r, battle: { ...b, stats: structuredClone(b.stats), locked: { ...b.locked },
      results: {}, duels: [], history: [...b.history] } };
    for (const p of alive) draft.battle.locked[p.id] ??= 'auto';
    resolveRound(draft, now, rules, tactics);
    Object.assign(r, draft);
    return true;
  }
  if (r.phase === 'result') {
    const pending = alive.filter((p) => !b.acks[p.id]);
    if (now < r.deadline && pending.length) {
      const cutoff = b.resolvedAt + rules.idleGraceMs;
      if (pending.length < alive.length && cutoff < r.deadline && !b.resultGrace &&
        pending.every((p) => b.locked[p.id] === 'auto' && !b.engaged[p.id])) {
        b.resultGrace = true;
        r.deadline = Math.min(r.deadline, Math.max(now + 3000, cutoff, b.recoveryUntil ?? 0));
        return true;
      }
      return false;
    }
    beginRound(r, now, rules, tactics);
    return true;
  }
  return false;
}

function perspective(duel, pid) {
  const { initial, frames, outcome } = duel.playback;
  if (duel.left === pid) return duel.playback;
  // Unit ids, movement, skill cells, HP deltas and timing stay identical for both peers.
  return { frames, outcome: outcome === 'victory' ? 'defeat' : 'victory',
    initial: { ...initial, units: initial.units.map((u) => ({ ...u, team: u.team === 'player' ? 'enemy' : 'player' })) } };
}

export function createRooms({ tactics, now = Date.now, settings = {}, saved, onChange = () => {},
  onTickError = error => console.error('[rooms] step failed', error?.name, error?.code || '') }) {
  const rules = { ...DEFAULTS, ...settings };
  const rooms = new Map();
  const online = (p, time) => time - p.seen < rules.onlineMs;
  const pendingWrites = new Set();
  function persist(changed) {
    if (changed) pendingWrites.add(changed);
    onChange({ version: 3, savedAt: now(), rooms: [...rooms.values()] }, changed);
    if (changed) pendingWrites.delete(changed);
    else pendingWrites.clear();
  }
  if (saved && saved.version !== 3) throw Error('Incompatible room store');
  if (saved) {
    const restart = now();
    for (const room of saved.rooms) {
      if (room.phase === 'prep' || room.phase === 'result') {
        const b = room.battle;
        const duration = room.phase === 'prep' ? rules.prepMs : rules.resultMs;
        const recovery = restart + Math.min(rules.recoveryMs, duration);
        const nearTimeout = room.deadline < recovery;
        b.recoveryUntil = recovery;
        room.deadline = Math.max(room.deadline, recovery);
        if (room.phase === 'prep') {
          // A player returning during grace can still shop to reclaim a full prep window.
          b.preparingAt = restart;
          b.prepGrace = nearTimeout || !!b.prepGrace;
        } else if (nearTimeout || restart - b.resolvedAt > rules.resultMs) {
          b.resolvedAt = restart;
          room.deadline = restart + duration;
          b.resultGrace = false;
        }
        room.revision++;
      } else if (room.phase === 'room' && restart - saved.savedAt < rules.idleRoomMs) {
        // Re-establish presence after a restart. Old heartbeats must not start an empty lobby.
        const pause = Math.max(0, restart - saved.savedAt);
        room.created += pause;
        for (const p of room.players) {
          p.seen = Math.min(restart - rules.onlineMs, p.seen + pause);
          p.members = [];
          p.owner = null;
        }
        room.eligibleSince = null;
        room.deadline = 0;
        room.revision++;
      }
      rooms.set(room.id, room);
    }
  }
  function touch(r) {
    r.revision++;
    r.updated = now();
    persist(r.id);
  }
  function create(id, source, body, host, origin) {
    const all = [...rooms.values()];
    const archived = all.filter((r) => r.phase === 'finished');
    const live = all.filter((r) => r.phase !== 'finished');
    // Keep capacity for the other transport during a public-lobby surge.
    check(live.length < rules.capacity &&
      live.filter(r => r.source === source).length < rules.capacity - Math.floor(rules.capacity / 4), 'server-full', 503);
    if (source === 'web') {
      check(typeof origin === 'string' && origin.length > 0, 'invalid-origin', 400);
      check(live.filter(r => r.origin === origin).length < rules.webRoomsPerOrigin, 'rate-limited', 429);
    }
    if (source === 'steam') {
      check(live.filter(r => r.source === source && r.host === host.id).length < rules.steamRoomsPerAccount, 'rate-limited', 429);
    }
    if (archived.length >= rules.archiveCapacity) {
      const oldest = archived.reduce((a, b) => a.battle.finishedAt < b.battle.finishedAt ? a : b);
      rooms.delete(oldest.id);
      persist(oldest.id);
    }
    const at = now();
    const r = { id, source, mode: clean(body.mode, '江湖棋局'), name: clean(body.name, '江湖棋局', 48),
      maxPlayers: maxSeats(body.maxPlayers), players: [host], host: host.id, phase: 'room', revision: 0,
      created: at, updated: at, deadline: 0, eligibleSince: null, battle: null };
    if (origin) r.origin = origin;
    rooms.set(id, r);
    return r;
  }
  function onlineReady(r, at) {
    const ready = r.players.filter((p) => p.ready && online(p, at));
    if (r.source !== 'steam') return ready;
    // Each selected SteamID must have proved its own ticket AND see the other seats
    // in the native lobby. Ignore a one-sided claim without blocking the genuine peers.
    const owner = player(r, r.host);
    if (!owner) return [];
    const candidates = ready.filter(p => owner.members.includes(p.id) && p.members.includes(owner.id));
    // Eight seats give at most 255 subsets. A stale early join must not veto a larger
    // group of verified peers who all see one another in the native lobby.
    let best = [];
    for (let mask = 1; mask < (1 << candidates.length); mask++) {
      const group = candidates.filter((_, i) => mask & (1 << i));
      if (group.length <= best.length) continue;
      if (group.every(p => group.every(peer => p.members.includes(peer.id)))) best = group;
    }
    return best;
  }
  function lobbyAdvance(r, at) {
    const before = r.players.length;
    r.players = r.players.filter((p) => at - p.seen < rules.lobbyGraceMs);
    if (!r.players.length || at - r.created >= rules.idleRoomMs) {
      rooms.delete(r.id);
      return true;
    }
    let changed = r.players.length !== before;
    const current = player(r, r.host);
    const connected = r.players.filter(p => online(p, at));
    const transfer = r.source === 'steam' && connected.find(p => p.owner === p.id &&
      connected.filter(x => x.owner === p.id && p.members.includes(x.id) && x.members.includes(p.id)).length > connected.length / 2);
    const next = transfer || (!current || !online(current, at) ? r.players.find((p) => online(p, at)) : current) || current || r.players[0];
    if (next.id !== r.host) {
      r.host = next.id;
      // A promoted player still must opt in if they haven't readied.
      changed = true;
    }
    const ready = onlineReady(r, at);
    if (ready.length >= 2) {
      if (r.eligibleSince == null) {
        r.eligibleSince = at;
        r.deadline = at + rules.startMs;
        changed = true;
      }
      if (at >= r.deadline) {
        createBattle(r, at, rules, ready, tactics);
        changed = true;
      }
    } else if (r.eligibleSince != null) {
      r.eligibleSince = null;
      r.deadline = 0;
      changed = true;
    }
    return changed;
  }
  function advance(r, at) {
    if (r.phase === 'room') return lobbyAdvance(r, at);
    if (r.phase === 'finished' && at - r.battle.finishedAt >= rules.retentionMs) {
      rooms.delete(r.id);
      return true;
    }
    return advanceBattle(r, at, rules, tactics);
  }
  function tick() {
    const at = now();
    // Failed writes include deletions, whose rooms are already absent from the map.
    for (const id of [...pendingWrites]) {
      try { persist(id); } catch (error) { onTickError(error); }
    }
    for (const r of rooms.values()) {
      try { if (advance(r, at)) touch(r); } catch (error) { onTickError(error); }
    }
  }
  function find(id) {
    const r = rooms.get(id);
    if (pendingWrites.has(id)) persist(id);
    if (r && advance(r, now())) touch(r);
    check(r && rooms.has(id), 'room-not-found', 404);
    return r;
  }
  function canStart(r, at) {
    if (r.phase !== 'room') return false;
    const ready = onlineReady(r, at);
    return ready.length >= 2 && ready.some((p) => p.id === r.host) &&
      (ready.length === r.players.length || (r.eligibleSince != null && at - r.eligibleSince >= rules.readyWaitMs));
  }
  function view(r, p) {
    const at = now(), b = r.battle;
    check(player(r, p.id), 'seat-not-found', 403);
    const players = r.players.map((v) => ({ id: v.id, displayName: v.displayName,
      host: v.id === r.host, ready: v.ready, connected: online(v, at) }));
    const me = b?.stats[p.id];
    const last = b?.lastDefeats?.[p.id];
    const required = r.phase === 'prep' ? active(r).map(x => x.id) : b?.participants;
    const battle = !b ? null : {
      round: b.round, roundId: r.id + ':' + b.round, winnerId: b.winnerId ?? null, reason: b.reason,
      players: b.final || standings(r, p.id),
      submittedCount: required.filter(id => b.locked[id]).length, requiredCount: required.length,
      locked: b.locked[p.id] ?? null, acknowledged: !!b.acks[p.id],
      result: last ? { ...last.result, replayRound: last.round, replayAt: last.resolvedAt } : b.results[p.id] ?? null,
      offers: r.phase === 'prep' && me.alive ? b.offers.map(o => ({ ...o })) : [],
      team: tactics.describe(me), ...tactics.market.describe(me),
      missedLimit: rules.missedRounds, serverTime: at, resolvedAt: b.resolvedAt,
    };
    return { phase: r.phase, room: summary(r), playerId: p.id, players, revision: r.revision,
      source: r.source, serverTime: at, deadline: r.deadline, canStart: canStart(r, at),
      startAfter: r.eligibleSince == null ? null : r.eligibleSince + rules.readyWaitMs, battle };
  }
  function grant(r, p) {
    const secret = token();
    p.auth = digest(secret);
    if (r.phase === 'room') lobbyAdvance(r, now());
    touch(r);
    return { ...view(r, p), sessionToken: secret };
  }

  function auth(r, body) {
    const p = player(r, body.playerId);
    if (r.source === 'steam') check(p, 'seat-not-found', 403);
    const valid = p && typeof body.sessionToken === 'string' && body.sessionToken.length === 64 &&
      timingSafeEqual(Buffer.from(p.auth), Buffer.from(digest(body.sessionToken)));
    check(valid, 'session-invalid', 403);
    return p;
  }
  function webCreate(body, origin = 'local') {
    requireBody(body);
    const p = participant('web_' + token().slice(0, 16), body.displayName, now(), true);
    return grant(create('room_' + token().slice(0, 20), 'web', body, p, origin), p);
  }
  function webJoin(id, body) {
    requireBody(body);
    const r = find(id);
    check(r.source === 'web', 'steam-required', 403);
    check(!r.battle, 'room-started');
    check(r.players.length < r.maxPlayers, 'room-full');
    const p = participant('web_' + token().slice(0, 16), body.displayName, now(), false);
    r.players.push(p);
    return grant(r, p);
  }

  async function steamAuth(body, verifier) {
    requireBody(body);
    check(body.resume === undefined || typeof body.resume === 'boolean', 'invalid-steam-claim', 400);
    check(body.scope === undefined || body.scope === PROTOCOL, 'version-mismatch', 426);
    const { appId, lobbyId: id, steamId: pid, ticket } = body;
    check(appId === APP_ID && validLobby(id) && validUser(pid) &&
      typeof ticket === 'string' && /^(?:[0-9a-f]{2}){16,4096}$/.test(ticket), 'invalid-steam-claim', 400);
    const resume = body.resume === true;
    if (!resume) {
      check(body.scope === PROTOCOL && Array.isArray(body.members) && body.members.length <= 8 &&
        body.members.every(validUser) && body.members.includes(pid) && body.members.includes(body.ownerId) &&
        unique(body.members).length === body.members.length, 'invalid-members', 400);
    }
    const status = await verifier.verify(pid, ticket);
    check(status !== 'unavailable', 'steam-auth-unavailable', 503);
    check(status === 'verified', 'steam-ticket-rejected', 403);
    // Re-read after awaiting Steam. A different request may have started the game meanwhile.
    let r = rooms.get(id);
    if (pendingWrites.has(id)) persist(id);
    if (r && advance(r, now())) touch(r);
    r = rooms.get(id);
    if (!r) {
      check(!resume, 'room-not-found', 404);
      check(body.ownerId === pid, 'host-not-registered');
      r = create(id, 'steam', body, participant(pid, body.displayName, now(), true));
    }
    check(r.source === 'steam', 'wrong-transport', 403);
    if (!resume && !player(r, pid)) {
      check(!r.battle, 'room-started');
      check(body.ownerId === r.host, 'owner-changed');
      // A verified Steam ticket proves identity, not lobby membership. Give the
      // host a poll cycle to see a native join before allocating a server seat.
      const deadline = performance.now() + rules.memberWaitMs;
      const admitted = () => {
        const host = player(r, r.host);
        return host && online(host, now()) && host.members.includes(pid);
      };
      while (!admitted() && performance.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 100));
        check(find(id) === r && !r.battle, 'room-started');
        check(body.ownerId === r.host, 'owner-changed');
      }
      check(admitted(), 'membership-pending', 409);
    }
    let p = player(r, pid);
    if (!p) {
      check(!resume && !r.battle, 'seat-not-found', 403);
      check(r.players.length < r.maxPlayers, 'room-full');
      check(body.ownerId === r.host, 'owner-changed');
      p = participant(pid, body.displayName, now(), false);
      r.players.push(p);
    }
    if (!r.battle) {
      // A new ticket proves identity only. A returning lobby player must refresh
      // native membership before they can be counted toward the start barrier.
      p.members = resume ? [] : [...body.members];
      p.owner = resume ? null : body.ownerId;
    }
    if (!resume || r.battle) p.seen = now();
    return grant(r, p);
  }
  function command(id, action, body) {
    requireBody(body);
    const r = find(id);
    const p = auth(r, body);
    const at = now(), b = r.battle;
    if (action === 'sync' && body.observe === true) return view(r, p);
    if (action === 'sync' && !b && r.source === 'steam') {
      check(Array.isArray(body.members) && body.members.length <= 8 && body.members.every(validUser) &&
        body.members.includes(p.id) && body.members.includes(body.ownerId) &&
        unique(body.members).length === body.members.length, 'invalid-members', 400);
    }
    if (action === 'sync' || b) p.seen = at;
    if (action === 'sync') {
      if (!b && r.source === 'steam') {
        const members = unique(body.members).sort();
        const changed = p.members.join() !== members.join() || p.owner !== body.ownerId;
        p.members = members;
        p.owner = body.ownerId;
        if (lobbyAdvance(r, at) || changed) touch(r);
      }
      if (!r.battle && at - r.updated >= 10_000) touch(r);
      return view(r, p);
    }
    if (action === 'leave') {
      if (!b) {
        r.players = r.players.filter((v) => v !== p);
        lobbyAdvance(r, at);
        touch(r);
      } else if (r.phase !== 'finished' && b.stats[p.id].alive) {
        check(body.forfeit === true, 'forfeit-confirmation-required');
        drop(b.stats[p.id], b.round, 'forfeit');
        advanceBattle(r, at, rules, tactics);
        touch(r);
      }
      return { left: true };
    }
    if (action === 'start') {
      check(r.host === p.id, 'host-only', 403);
      if (!b) {
        check(canStart(r, at), 'players-not-ready');
        createBattle(r, at, rules, onlineReady(r, at), tactics);
        touch(r);
      }
      return view(r, p);
    }
    if (action === 'ready') {
      if (b) return view(r, p);
      check(typeof body.ready === 'boolean', 'invalid-ready', 400);
      if (r.source === 'web') p.seen = at;
      if (p.ready !== body.ready) {
        p.ready = body.ready;
        p.readyAt = p.ready ? at : null;
        lobbyAdvance(r, at);
        touch(r);
      }
      return view(r, p);
    }
    check(b, 'battle-not-started');
    const stat = b.stats[p.id];
    if (action === 'battle/replay') {
      const saved = b.lastDefeats?.[p.id];
      const round = saved?.round ?? b.round;
      check(body.round === round, 'round-mismatch');
      const duel = saved?.duel ?? b.duels.find((d) => d.left === p.id || d.right === p.id);
      check(duel && body.replayId === duel.replayId, 'replay-unavailable', 404);
      return { roomId: r.id, round, replayId: duel.replayId, playback: perspective(duel, p.id) };
    }
    check(Number.isInteger(body.round) && body.round === b.round, 'round-mismatch');
    if (action === 'battle/submit' && b.locked[p.id]) return view(r, p);
    if (action === 'battle/ack' && (r.phase === 'finished' || b.acks[p.id])) return view(r, p);
    check(stat.alive && r.phase !== 'finished', 'not-active');
    if (['battle/pick', 'battle/buy', 'battle/upgrade'].includes(action)) {
      check(r.phase === 'prep' && !b.locked[p.id], 'formation-locked');
      check((b.round === 1) === (action === 'battle/pick'), 'wrong-market');
      const accepted = tactics.market.trade(stat, b.offers, action, body);
      if (typeof accepted === 'string') throw new RoomError(marketErrors.has(accepted) ? accepted : 'trade-rejected');
      if (!accepted) return view(r, p);
      b.engaged[p.id] = true;
      if (b.prepGrace) {
        r.deadline = Math.max(r.deadline, (b.preparingAt ?? at) + rules.prepMs);
        b.prepGrace = false;
      }
    } else if (action === 'battle/submit') {
      check(r.phase === 'prep', 'formation-locked');
      check(!['power', 'defence', 'hp', 'roster', 'intent', 'outcome', 'winnerId', 'team', 'gold', 'stars',
        'shopLevel', 'skills', 'reward'].some((k) => k in body), 'unexpected-stats', 400);
      check(stat.team.length, 'pick-first');
      b.locked[p.id] = 'player';
    } else if (action === 'battle/ack') {
      check(r.phase === 'result', 'result-not-ready');
      b.acks[p.id] = true;
    } else {
      throw new RoomError('not-found', 404);
    }
    advanceBattle(r, at, rules, tactics);
    touch(r);
    return view(r, p);
  }
  return {
    tick, steamAuth, webCreate, webJoin, command, persist,
    // Discovery is read-only. The independent server timer advances and persists rooms.
    list: () => {
      const at = now();
      return [...rooms.values()].filter(r => r.phase === 'room' && r.source === 'web' &&
        at - r.created < rules.idleRoomMs && (!r.deadline || at < r.deadline) &&
        r.players.length < r.maxPlayers && r.players.some(p => online(p, at))).map(summary);
    },
    counts: () => ({ rooms: rooms.size, running: [...rooms.values()].filter((r) => ['prep', 'result'].includes(r.phase)).length }),
  };
}
