// Shared feature (id 'ace-sightcones'): forward vision cones for ace-tier trainers and elite bots.
// Purely geometric and deterministic: no RNG, clocks, DOM or AI/aggro mutation. State lives in a
// per-world WeakMap; the only world interaction is one bounded fx text when a human is noticed.

export const ID = 'ace-sightcones';

export const SIGHT = Object.freeze({
  range: 300,
  half: 0.55,
  notice: 0.9,
  ambushCd: 6,
  rowCap: 8,
  max: 8,
});

export const HUMAN_CAP = 6;
export const TXT_MAX = 80;

const STATES = new WeakMap();

function isObj(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function timeOf(world) {
  return isObj(world) && num(world.time) ? world.time : 0;
}

function cmpId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function playersOf(world) {
  if (!isObj(world)) return null;
  const raw = world.players;
  if (!isObj(raw)) return null;
  if (typeof raw.values === 'function' && typeof raw.get === 'function') return raw;
  const m = new Map();
  if (Array.isArray(raw)) {
    for (const q of raw) if (isObj(q) && q.id != null) m.set(q.id, q);
    return m;
  }
  if (typeof raw === 'object') {
    for (const k of Object.keys(raw)) {
      const q = raw[k];
      if (isObj(q) && q.id != null) m.set(q.id, q);
    }
    return m;
  }
  return null;
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map(), humans: new Map() };
    STATES.set(world, st);
  }
  return st;
}

function isAceBot(q) {
  if (!isObj(q) || q.id == null) return false;
  if (q.dead || q.wild) return false;
  if (!(q.bot || q.npc)) return false;
  if (q.tier !== 'ace') return false;
  return num(q.x) && num(q.y);
}

function isHuman(h) {
  if (!isObj(h) || h.id == null || h.dead) return false;
  if (h.bot || h.wild || h.npc) return false;
  return num(h.x) && num(h.y);
}

function facingOf(bot) {
  const raw = num(bot.face) ? bot.face : bot.aim;
  const f = num(raw) ? raw : 0;
  const a = Math.atan2(Math.sin(f), Math.cos(f));
  return num(a) ? a : 0;
}

function angleDiff(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function pickHuman(world, bot, facing) {
  const map = playersOf(world);
  if (!map) return null;
  const seen = new Set();
  const cand = [];
  for (const h of map.values()) {
    if (!isHuman(h) || seen.has(h.id)) continue;
    seen.add(h.id);
    const dx = h.x - bot.x;
    const dy = h.y - bot.y;
    const dist = Math.hypot(dx, dy);
    if (!(dist > 0) || dist > SIGHT.range) continue;
    const ang = Math.atan2(dy, dx);
    if (Math.abs(angleDiff(ang, facing)) > SIGHT.half) continue;
    cand.push({ h, dist });
  }
  if (!cand.length) return null;
  cand.sort((u, v) => (u.dist !== v.dist ? u.dist - v.dist : cmpId(u.h.id, v.h.id)));
  return cand[0].h;
}

function botName(bot) {
  if (typeof bot.name === 'string' && bot.name.length) return bot.name;
  if (isObj(bot.npc) && typeof bot.npc.name === 'string' && bot.npc.name.length) return bot.npc.name;
  return 'Ace trainer';
}

function spottedText(bot) {
  const s = botName(bot) + ' spotted you!';
  return s.length > TXT_MAX ? s.slice(0, TXT_MAX) : s;
}

function bumpSeen(st, humanId, now) {
  const key = String(humanId);
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
  let row = st.humans.get(key);
  if (!row) {
    row = { seen: 0, alertUntil: 0 };
    st.humans.set(key, row);
  }
  row.seen += 1;
  row.alertUntil = now + SIGHT.notice;
}

function say(world, humanId, text) {
  if (!isObj(world)) return;
  const fx = world.fx;
  if (!fx || typeof fx.push !== 'function') return;
  fx.push({ k: 'txt', id: humanId, s: text });
}

export function init(world) {
  if (!isObj(world)) return;
  STATES.set(world, { rows: new Map(), humans: new Map() });
}

export function playerTick(world, p, dt) {
  void dt;
  if (!isObj(world) || !isAceBot(p)) return;
  const st = stateOf(world);
  if (!st) return;
  const now = timeOf(world);
  const facing = facingOf(p);
  const botId = p.id;
  let row = st.rows.get(botId);
  const fresh = !row;
  if (fresh) {
    row = { x: p.x, y: p.y, a: facing, seeId: 0, seenAt: 0, at: -SIGHT.ambushCd, noticed: false };
    st.rows.set(botId, row);
  }
  row.x = p.x;
  row.y = p.y;
  row.a = facing;

  const h = pickHuman(world, p, facing);
  if (!h) {
    row.seeId = 0;
    row.seenAt = 0;
    row.noticed = false;
    return;
  }
  if (fresh || row.seeId !== h.id) {
    row.seeId = h.id;
    row.seenAt = now;
    row.noticed = false;
  }
  if (!row.noticed && now - row.seenAt >= SIGHT.notice && now >= row.at + SIGHT.ambushCd) {
    row.noticed = true;
    row.at = now;
    say(world, h.id, spottedText(p));
    bumpSeen(st, h.id, now);
  }
}

export function tick(world, dt) {
  void dt;
  if (!isObj(world)) return;
  const st = stateOf(world);
  if (!st) return;
  const map = playersOf(world);
  for (const id of [...st.rows.keys()]) {
    const q = map ? map.get(id) : undefined;
    if (!isAceBot(q)) st.rows.delete(id);
  }
}

export function snapshot(world, p) {
  void p;
  if (!isObj(world)) return undefined;
  const st = stateOf(world);
  if (!st) return undefined;
  const now = timeOf(world);
  const c = [];
  const botIds = [...st.rows.keys()].sort(cmpId);
  for (const id of botIds) {
    if (c.length >= SIGHT.rowCap) break;
    const row = st.rows.get(id);
    if (!row || !num(row.x) || !num(row.y) || !num(row.a)) continue;
    const a100 = Math.max(-314, Math.min(314, Math.round(row.a * 100)));
    const seenId0 = row.seeId ? row.seeId | 0 : 0;
    c.push([id, Math.round(row.x), Math.round(row.y), a100, seenId0]);
  }
  const out = {};
  const humanIds = [...st.humans.keys()].sort(cmpId);
  let n = 0;
  for (const hid of humanIds) {
    if (n >= HUMAN_CAP) break;
    const hrow = st.humans.get(hid);
    if (!hrow) continue;
    const key = String(hid);
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = [Math.max(0, hrow.seen | 0), now < hrow.alertUntil ? 1 : 0];
    n++;
  }
  if (c.length === 0 && n === 0) return undefined;
  return { c, p: out };
}

export function conesOf(world) {
  if (!isObj(world)) return null;
  const st = stateOf(world);
  if (!st || st.rows.size === 0) return null;
  const ids = [...st.rows.keys()].sort(cmpId);
  const list = [];
  for (const id of ids) {
    if (list.length >= SIGHT.rowCap) break;
    const row = st.rows.get(id);
    if (!row) continue;
    list.push(Object.freeze({ id, x: row.x, y: row.y, a: row.a, seenId: row.seeId, noticed: !!row.noticed }));
  }
  if (!list.length) return null;
  return Object.freeze(list);
}

export default { id: ID, on: true, init, tick, playerTick, snapshot };
