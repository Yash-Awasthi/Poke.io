// Arena League: host-configured tournaments.
// A host opens a 4- or 8-seat arena with a 30 s registration window and an
// optional held-item entry fee that pools into the champion's prize. Humans
// within range join or leave; when seats fill or time runs out a seeded
// single-elimination bracket resolves with sparScore/sparWinner, paying out
// rewards, leaderboard points and a recent-results history.
// Registry module: no DOM, no clocks, no world RNG.

import { HOSTED } from '../hosted.js';
import { sparScore, sparWinner, hash32 } from '../social.js';

const CFG = Object.freeze({
  RANGE: 420,
  REG_TIME: 30,
  CLOSE_CD: HOSTED.tourneyCooldown,
  SIZES: Object.freeze([4, 8]),
  FEES: Object.freeze([0, 1]),
  CHAMP_EXP: 8,
  CHAMP_BOND: 4,
  RUNNER_BOND: 2,
  MAX_BOARD: 32,
  MAX_HIST: 4,
  PTS_CHAMP: 3,
  PTS_RUNNER: 1,
});

const TXT = Object.freeze({
  notNow: 'Not now.',
  busy: 'A hosted event is already running.',
  cool: s => 'Hosting cooldown: ' + Math.ceil(s) + 's.',
  noItemOpen: 'Entry fee: hold a held item to open a prize tournament.',
  open: (size, fee) =>
    'Arena open: ' + size + ' seats, ' + (fee ? 'item entry fee' : 'free entry') + ', registration 30s.',
  openFeed: (name, size) =>
    (name || 'A trainer') + ' opened a ' + size + '-seat arena tournament! Join within 420 px.',
  closed: 'Registration is closed.',
  already: 'You are already registered.',
  noTarget: 'Move within 420 px of the host to join.',
  noItemJoin: 'Entry fee: hold a held item to join.',
  joined: (n, size) => 'Registered for the arena (' + n + '/' + size + ').',
  joinedFeed: (name, n, size) =>
    (name || 'A trainer') + ' joined the arena (' + n + '/' + size + ')!',
  notReg: 'Not registered.',
  left: 'Left the arena; entry item returned.',
  needTwo: 'Arena cancelled: not enough entrants.',
  cancel: 'Arena cancelled.',
  cancelHost: 'Arena cancelled: the host left.',
  resChamp: 'Arena champion: you won the arena! (+8x EXP, +4 bond)',
  resRunner: 'Arena runner-up: +2 bond.',
  resOut: 'Arena: eliminated.',
  winFeed: (champ, size, runner) =>
    (champ || 'Trainer') + ' won the ' + size + '-seat arena, beating ' + (runner || 'the field') + '!',
});

/** Per-world arena state: sequence, active registration, leaderboard and history. */
const S = new WeakMap();

function ensure(world) {
  if (!world || typeof world !== 'object') return null;
  let st = S.get(world);
  if (!st) {
    st = { seq: 1, cur: null, board: new Map(), hist: [] };
    S.set(world, st);
  }
  return st;
}

function playerAt(world, id) {
  if (!world || !world.players || typeof world.players.get !== 'function') return null;
  return world.players.get(id) || null;
}

function ready(world, p) {
  if (typeof world.hostedReady === 'function') return world.hostedReady(p);
  return (
    !!p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    !world.over &&
    world.mode !== 'br' &&
    !p.duel &&
    !p.race
  );
}

function score(p) {
  return sparScore({
    lvl: p.lvl,
    bench: Array.isArray(p.party) ? p.party.length : 0,
    bond: p.bd ?? 0,
    hpRatio: p.mh > 0 ? p.hp / p.mh : 1,
    kos: p.kills || 0,
  });
}

function boardRow(st, pid) {
  let r = st.board.get(pid);
  if (!r) {
    r = { events: 0, wins: 0, pts: 0 };
    st.board.set(pid, r);
  }
  return r;
}

function pushTxt(world, p, s) {
  if (!p || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

function pushFx(world, ev) {
  if (Array.isArray(world.fx)) world.fx.push(ev);
}

function pushFeed(world, s, at) {
  const feed = { k: 'feed', s };
  if (at) { feed.x = at.x; feed.y = at.y; }
  pushFx(world, feed);
}

function hostPos(world, cur) {
  const h = playerAt(world, cur.host);
  if (h && Number.isFinite(h.x) && Number.isFinite(h.y)) {
    return { x: Math.round(h.x), y: Math.round(h.y) };
  }
  return null;
}

function posFor(world, ownerId, hostId) {
  const owner = playerAt(world, ownerId);
  if (owner && Number.isFinite(owner.x) && Number.isFinite(owner.y)) {
    return { x: owner.x, y: owner.y };
  }
  const host = playerAt(world, hostId);
  if (host && Number.isFinite(host.x) && Number.isFinite(host.y)) {
    return { x: host.x, y: host.y };
  }
  return { x: 0, y: 0 };
}

function notify(world, cur, s) {
  const seen = new Set();
  const ids = [cur.host, ...cur.ent];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const p = playerAt(world, id);
    if (p) pushTxt(world, p, s);
  }
}

function refundPool(world, cur) {
  if (!cur || !cur.items || !cur.items.size) return;
  for (const [owner, item] of cur.items) {
    const at = posFor(world, owner, cur.host);
    if (typeof world.spawnOrb === 'function') world.spawnOrb(item, Math.round(at.x), Math.round(at.y));
  }
  cur.items.clear();
}

function cancel(world, st, why) {
  const cur = st && st.cur;
  if (!cur) return;
  st.cur = null;
  refundPool(world, cur);
  const s = why === 'host' ? TXT.cancelHost : TXT.cancel;
  notify(world, cur, s);
  pushFeed(world, s, hostPos(world, cur));
  world.hostCd = CFG.CLOSE_CD;
}

function resolve(world, st) {
  const cur = st.cur;
  if (!cur) return;
  st.cur = null;
  const ents = cur.ent.slice();
  if (ents.length < 2) {
    refundPool(world, cur);
    notify(world, cur, TXT.needTwo);
    pushFeed(world, TXT.needTwo, hostPos(world, cur));
    world.hostCd = CFG.CLOSE_CD;
    return;
  }
  // Seeded single-elimination bracket; byes advance when a round is short.
  let players = ents;
  let round = 0;
  let final = null;
  while (players.length > 1) {
    const next = [];
    const last = players.length <= 2;
    for (let m = 0; m * 2 < players.length; m++) {
      const idA = players[m * 2];
      const idB = players[m * 2 + 1];
      if (idB === undefined) {
        next.push(idA);
        continue;
      }
      const a = playerAt(world, idA);
      const b = playerAt(world, idB);
      let winnerId;
      if (!a || a.dead) {
        winnerId = b && !b.dead ? idB : idA;
      } else if (!b || b.dead) {
        winnerId = idA;
      } else {
        const sa = score(a);
        const sb = score(b);
        const seed = hash32(world.seed, 'arena', cur.seq, round, m, idA, idB);
        winnerId = sparWinner(seed, idA, idB, sa, sb) === 0 ? idA : idB;
      }
      if (last) final = [idA, idB];
      next.push(winnerId);
    }
    players = next;
    round++;
  }
  const champId = players[0];
  const runnerId = final ? (final[0] === champId ? final[1] : final[0]) : 0;
  const champ = playerAt(world, champId);
  const runner = playerAt(world, runnerId);
  // Rewards.
  if (champ) {
    if (typeof world.gain === 'function') {
      world.gain(champ, world.lvlChunk(champ) * CFG.CHAMP_EXP);
    }
    if (typeof world.gainBond === 'function') {
      world.gainBond(champ, CFG.CHAMP_BOND);
    }
    if (cur.fee === 1 && typeof world.spawnOrb === 'function') {
      let i = 0;
      for (const [, item] of cur.items) {
        const ox = Math.round(champ.x) + 30 + 18 * i;
        const oy = Math.round(champ.y);
        world.spawnOrb(item, ox, oy);
        i++;
      }
    }
  }
  if (runner && typeof world.gainBond === 'function') {
    world.gainBond(runner, CFG.RUNNER_BOND);
  }
  // Leaderboard: events, titles, points (champion 3, runner-up 1).
  for (const id of cur.ent) {
    const p = playerAt(world, id);
    if (!p) continue;
    const r = boardRow(st, id);
    r.events++;
    if (id === champId) {
      r.wins++;
      r.pts += CFG.PTS_CHAMP;
    } else if (id === runnerId) {
      r.pts += CFG.PTS_RUNNER;
    }
  }
  // Personal results.
  for (const id of cur.ent) {
    const p = playerAt(world, id);
    if (!p) continue;
    const s = id === champId ? TXT.resChamp : id === runnerId ? TXT.resRunner : TXT.resOut;
    pushTxt(world, p, s);
  }
  if (champ) {
    pushFx(world, {
      k: 'txt',
      id: champ.id,
      x: Math.round(champ.x),
      y: Math.round(champ.y),
      s: TXT.resChamp,
    });
  }
  // Announcement feed.
  const cpos =
    champ && Number.isFinite(champ.x) && Number.isFinite(champ.y)
      ? { x: Math.round(champ.x), y: Math.round(champ.y) }
      : null;
  pushFeed(world, TXT.winFeed(champ && champ.name, cur.size, runner && runner.name), cpos);
  // Recent results history and cooldown.
  st.hist.push([cur.seq, cur.size, champId, runnerId]);
  while (st.hist.length > CFG.MAX_HIST) st.hist.shift();
  world.hostCd = CFG.CLOSE_CD;
}

function openArena(world, st, me, msg) {
  if (!ready(world, me)) {
    pushTxt(world, me, TXT.notNow);
    return;
  }
  if (world.survey || st.cur) {
    pushTxt(world, me, TXT.busy);
    return;
  }
  if ((world.hostCd || 0) > 0) {
    pushTxt(world, me, TXT.cool(world.hostCd));
    return;
  }
  const size = CFG.SIZES.includes(msg.size) ? msg.size : 4;
  const fee = msg.fee === 1 ? 1 : 0;
  if (fee === 1 && !(typeof me.item === 'string' && me.item)) {
    pushTxt(world, me, TXT.noItemOpen);
    return;
  }
  const cur = {
    seq: st.seq++,
    host: me.id,
    size,
    fee,
    reg: 1,
    t: 0,
    lim: CFG.REG_TIME,
    ent: [me.id],
    items: new Map(),
  };
  st.cur = cur;
  if (fee === 1) { cur.items.set(me.id, me.item); me.item = null; }
  pushTxt(world, me, TXT.open(size, fee));
  pushFeed(world, TXT.openFeed(me.name, size), null);
}

function joinArena(world, st, me) {
  const cur = st.cur;
  if (!cur || cur.reg !== 1) {
    pushTxt(world, me, TXT.closed);
    return;
  }
  if (!ready(world, me)) {
    pushTxt(world, me, TXT.notNow);
    return;
  }
  if (cur.ent.includes(me.id)) {
    pushTxt(world, me, TXT.already);
    return;
  }
  const host = playerAt(world, cur.host);
  const dist =
    host &&
    Number.isFinite(me.x) &&
    Number.isFinite(me.y) &&
    Number.isFinite(host.x) &&
    Number.isFinite(host.y)
      ? Math.hypot(me.x - host.x, me.y - host.y)
      : Infinity;
  if (!(dist <= CFG.RANGE)) {
    pushTxt(world, me, TXT.noTarget);
    return;
  }
  if (cur.fee === 1) {
    if (!(typeof me.item === 'string' && me.item)) {
      pushTxt(world, me, TXT.noItemJoin);
      return;
    }
    cur.items.set(me.id, me.item);
    me.item = null;
  }
  cur.ent.push(me.id);
  pushTxt(world, me, TXT.joined(cur.ent.length, cur.size));
  const at =
    Number.isFinite(me.x) && Number.isFinite(me.y)
      ? { x: Math.round(me.x), y: Math.round(me.y) }
      : null;
  pushFeed(world, TXT.joinedFeed(me.name, cur.ent.length, cur.size), at);
  if (cur.ent.length >= cur.size) resolve(world, st);
}

function leaveArena(world, st, me) {
  const cur = st.cur;
  if (!cur || !cur.ent.includes(me.id)) {
    pushTxt(world, me, TXT.notReg);
    return;
  }
  if (me.id === cur.host) {
    cancel(world, st, 'host');
    return;
  }
  const i = cur.ent.indexOf(me.id);
  if (i >= 0) cur.ent.splice(i, 1);
  const item = cur.items.get(me.id);
  if (typeof item === 'string' && item) {
    if (typeof world.spawnOrb === 'function') {
      world.spawnOrb(item, Math.round(me.x) + 24, Math.round(me.y));
    }
    cur.items.delete(me.id);
  }
  pushTxt(world, me, TXT.left);
}

function init(world) {
  ensure(world);
}

function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  const cur = st && st.cur;
  if (!cur) return;
  if (!(dt > 0)) return;
  cur.t += dt;
  const host = playerAt(world, cur.host);
  if (world.over || world.mode === 'br' || !host || host.dead || host.npc || host.bot) {
    cancel(world, st, 'host');
    return;
  }
  if (cur.t >= cur.lim) resolve(world, st);
}

function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || msg.f !== 'arena-league') return;
  const me = p && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  const op = msg.op;
  if (op !== 'open' && op !== 'join' && op !== 'leave') return;
  const st = ensure(world);
  if (!st) return;
  if (op === 'open') openArena(world, st, me, msg);
  else if (op === 'join') joinArena(world, st, me);
  else leaveArena(world, st, me);
}

function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  const cur = st.cur;
  const e = cur
    ? [
        cur.host,
        cur.size,
        cur.fee,
        cur.reg,
        Math.ceil(Math.max(0, cur.lim - cur.t)),
        cur.ent.slice(0, 8),
        cur.items.size,
      ]
    : null;
  const boardRows = [];
  for (const [pid, row] of st.board) {
    if (!row || !(row.events > 0)) continue;
    if (!playerAt(world, pid)) continue;
    boardRows.push([pid, row.events, row.wins, row.pts]);
  }
  boardRows.sort((a, b) => b[3] - a[3] || b[2] - a[2] || a[0] - b[0]);
  const b = boardRows.slice(0, CFG.MAX_BOARD);
  const r = st.hist.length ? st.hist[st.hist.length - 1] : null;
  const h = st.hist.slice(-CFG.MAX_HIST);
  return { e, b, r, h };
}

export default { id: 'arena-league', on: true, init, tick, input, snapshot };
