import { RELIC, RELICS, STORY } from '../story.js';

export const RANGE = STORY.tradeRange;
export const TTL = 30;
export const CD = 15;
export const MAX_PAIRS = 2;
export const MAX_OFFERS = 8;
export const ROW_CAP = 8;

export const MSG = Object.freeze({
  far: () => 'No trainer close enough for a relic trade.',
  self: () => 'You cannot trade relics with yourself.',
  none: () => 'No new relic pairs to trade.',
  cool: (sec) => 'Relic trade cooldown: ' + sec + 's.',
  busy: () => 'Not now.',
  pending: () => 'You already have a pending relic offer.',
  offered: (ng, nw) => 'Relic offer sent: ' + ng + ' offered, ' + nw + ' requested (30s).',
  gotOffer: (name, ng, nw) => name + ' offers a relic trade: ' + ng + ' offered, ' + nw + ' requested.',
  accepted: (ng, nw) => 'Relic trade complete: ' + ng + ' for ' + nw + '.',
  declined: (name) => name + ' declined the relic trade.',
  cancelled: () => 'Relic offer cancelled.',
  gone: () => 'That relic offer is gone.',
  feed: (who, name) => who + ' and ' + name + ' traded relics.',
  names: (ids) => (Array.isArray(ids) ? ids : []).map((id) => RELICS[id]?.n || ('Relic #' + id)).join(', '),
});

const O = new WeakMap();

function freshState() {
  return { offers: [], next: 1, cd: new Map() };
}

export function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return freshState();
  let st = O.get(world);
  if (!st) {
    st = freshState();
    O.set(world, st);
  }
  if (!Array.isArray(st.offers)) st.offers = [];
  if (!(st.cd instanceof Map)) st.cd = new Map();
  if (!Number.isFinite(st.next) || st.next < 1) st.next = 1;
  return st;
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  O.set(world, freshState());
}

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

export function isHuman(p) {
  if (!p || typeof p !== 'object') return false;
  if (p.bot || p.wild || p.npc) return false;
  return true;
}

function hasPos(p) {
  return !!p && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y);
}

export function alive(world, p) {
  if (!isHuman(p) || p.dead || p.id == null) return false;
  return hasPos(p);
}

export function actor(world, p) {
  if (!p || typeof p !== 'object' || p.id == null) return null;
  if (!world || !world.players || typeof world.players.get !== 'function') return null;
  return world.players.get(p.id) === p ? p : null;
}

export function ready(world, p) {
  if (!alive(world, p) || !world || world.over || world.mode === 'br') return false;
  if (p.duel || p.race) return false;
  return true;
}

export function relicsOf(p) {
  const src = p && Array.isArray(p.relics) ? p.relics : [];
  const seen = new Set();
  for (const r of src) {
    if (!Number.isInteger(r) || r < 0 || r >= RELIC.count) continue;
    seen.add(r);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function pickPairs(a, b) {
  const relicsA = relicsOf(a);
  const relicsB = relicsOf(b);
  const setA = new Set(relicsA);
  const setB = new Set(relicsB);
  const give = relicsA.filter((r) => !setB.has(r)).slice(0, MAX_PAIRS);
  const want = relicsB.filter((r) => !setA.has(r)).slice(0, MAX_PAIRS);
  const n = Math.min(give.length, want.length);
  if (n < 1) return null;
  return { g: give.slice(0, n), w: want.slice(0, n) };
}

function playerById(world, id) {
  if (!world || !world.players || typeof world.players.get !== 'function') return null;
  const q = world.players.get(id);
  return q && typeof q === 'object' ? q : null;
}

function mapHas(players, id) {
  if (!players) return false;
  if (typeof players.has === 'function') return players.has(id);
  if (typeof players.get === 'function') return players.get(id) !== undefined;
  return false;
}

function roundOr(v) {
  return Number.isFinite(v) ? Math.round(v) : 0;
}

function txt(world, p, s) {
  if (!world || !Array.isArray(world.fx) || !p || p.id == null) return;
  world.fx.push({ k: 'txt', id: p.id, x: roundOr(p.x), y: roundOr(p.y), s });
}

function feed(world, a, b, s) {
  if (!world || !Array.isArray(world.fx)) return;
  const ax = a && Number.isFinite(a.x) ? a.x : null;
  const bx = b && Number.isFinite(b.x) ? b.x : null;
  const ay = a && Number.isFinite(a.y) ? a.y : null;
  const by = b && Number.isFinite(b.y) ? b.y : null;
  const x = ax != null && bx != null ? roundOr((ax + bx) / 2) : 0;
  const y = ay != null && by != null ? roundOr((ay + by) / 2) : 0;
  world.fx.push({ k: 'feed', s, x, y });
}

function distance(a, b) {
  if (!hasPos(a) || !hasPos(b)) return Infinity;
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  return Number.isFinite(d) ? d : Infinity;
}

function nearestTarget(world, me) {
  if (!world || !world.players || typeof world.players.values !== 'function') return null;
  let best = null;
  let bestDist = Infinity;
  for (const q of world.players.values()) {
    if (!q || typeof q !== 'object' || q === me || q.id == null || q.id === me.id) continue;
    if (!alive(world, q)) continue;
    const d = distance(me, q);
    if (!(d <= RANGE) || d >= bestDist) continue;
    best = q;
    bestDist = d;
  }
  return best;
}

function resolveTarget(world, me, msg) {
  if (!Number.isFinite(msg.to)) return { q: nearestTarget(world, me), self: false };
  if (msg.to === me.id) return { q: null, self: true };
  const q = playerById(world, msg.to);
  if (!q) return { q: null, self: false };
  if (q === me || q.id === me.id) return { q: null, self: true };
  return { q, self: false };
}

function cooldownLeft(st, pid, now) {
  if (!st || !(st.cd instanceof Map)) return 0;
  const until = st.cd.get(pid);
  if (!Number.isFinite(until)) return 0;
  const left = until - now;
  return left > 0 ? left : 0;
}

function blockedByCooldown(world, st, me, q, now) {
  const mine = cooldownLeft(st, me.id, now);
  if (mine > 0) {
    txt(world, me, MSG.cool(Math.ceil(mine)));
    return true;
  }
  const theirs = cooldownLeft(st, q.id, now);
  if (theirs > 0) {
    txt(world, me, MSG.cool(Math.ceil(theirs)));
    return true;
  }
  return false;
}

function trimOffers(st) {
  if (!st || !Array.isArray(st.offers)) return;
  while (st.offers.length > MAX_OFFERS) {
    let oldest = 0;
    for (let i = 1; i < st.offers.length; i++) {
      if (st.offers[i].id < st.offers[oldest].id) oldest = i;
    }
    st.offers.splice(oldest, 1);
  }
}

function uniqueSet(ids) {
  if (!Array.isArray(ids)) return null;
  const out = new Set();
  for (const r of ids) {
    if (!Number.isInteger(r) || r < 0 || r >= RELIC.count || out.has(r)) return null;
    out.add(r);
  }
  return out;
}

function validOfferPairs(offer, fromSet, toSet) {
  if (!offer || !Array.isArray(offer.g) || !Array.isArray(offer.w)) return false;
  if (!offer.g.length || !offer.w.length) return false;
  if (offer.g.length > MAX_PAIRS || offer.w.length > MAX_PAIRS) return false;
  if (offer.g.length !== offer.w.length) return false;
  const give = uniqueSet(offer.g);
  const want = uniqueSet(offer.w);
  if (!give || !want) return false;
  for (const r of give) {
    if (!fromSet.has(r) || want.has(r)) return false;
  }
  for (const r of want) {
    if (!toSet.has(r) || give.has(r)) return false;
  }
  return true;
}

function mergeRelics(list, drop, add) {
  const out = new Set(list);
  for (const r of drop) out.delete(r);
  for (const r of add) out.add(r);
  return Array.from(out).sort((a, b) => a - b);
}

function doOffer(world, p, msg, st, now) {
  const me = actor(world, p);
  if (!ready(world, me)) {
    txt(world, me || p, MSG.busy());
    return;
  }
  const picked = resolveTarget(world, me, msg);
  if (picked.self) {
    txt(world, me, MSG.self());
    return;
  }
  const q = picked.q;
  if (!q) {
    txt(world, me, MSG.far());
    return;
  }
  if (q === me || q.id === me.id) {
    txt(world, me, MSG.self());
    return;
  }
  if (!ready(world, q)) {
    txt(world, me, MSG.far());
    return;
  }
  if (distance(me, q) > RANGE) {
    txt(world, me, MSG.far());
    return;
  }
  if (blockedByCooldown(world, st, me, q, now)) return;
  const hasPending = st.offers.some((o) => o && o.from === me.id && Number.isFinite(o.t) && o.t > now);
  if (hasPending) {
    txt(world, me, MSG.pending());
    return;
  }
  const pairs = pickPairs(me, q);
  if (!pairs) {
    txt(world, me, MSG.none());
    return;
  }
  st.offers = st.offers.filter((o) => o && o.from !== me.id);
  st.offers.push({
    id: st.next++,
    from: me.id,
    to: q.id,
    g: pairs.g.slice(),
    w: pairs.w.slice(),
    t: now + TTL,
  });
  trimOffers(st);
  const ng = pairs.g.length;
  const nw = pairs.w.length;
  const myName = me.name || 'A trainer';
  const theirName = q.name || 'a trainer';
  txt(world, me, MSG.offered(ng, nw));
  txt(world, q, MSG.gotOffer(myName, ng, nw));
  feed(world, me, q, MSG.feed(myName, theirName));
}

function doAccept(world, p, msg, st, now) {
  const me = actor(world, p);
  if (!me) return;
  const idx = st.offers.findIndex((o) => o && o.from === msg.from && o.to === me.id);
  if (idx < 0) {
    txt(world, me, MSG.gone());
    return;
  }
  const offer = st.offers[idx];
  if (!Number.isFinite(offer.t) || offer.t <= now) {
    st.offers.splice(idx, 1);
    txt(world, me, MSG.gone());
    return;
  }
  const fromP = playerById(world, offer.from);
  if (!fromP || fromP === me || offer.from === offer.to) {
    st.offers.splice(idx, 1);
    txt(world, me, MSG.gone());
    return;
  }
  if (!ready(world, me) || !ready(world, fromP) || distance(me, fromP) > RANGE) {
    st.offers.splice(idx, 1);
    txt(world, me, MSG.gone());
    return;
  }
  const mineLeft = cooldownLeft(st, me.id, now);
  if (mineLeft > 0) {
    txt(world, me, MSG.cool(Math.ceil(mineLeft)));
    return;
  }
  const fromLeft = cooldownLeft(st, fromP.id, now);
  if (fromLeft > 0) {
    txt(world, me, MSG.cool(Math.ceil(fromLeft)));
    return;
  }
  const fromRelics = relicsOf(fromP);
  const toRelics = relicsOf(me);
  if (!validOfferPairs(offer, new Set(fromRelics), new Set(toRelics))) {
    st.offers.splice(idx, 1);
    txt(world, me, MSG.gone());
    return;
  }
  const give = offer.g.slice();
  const want = offer.w.slice();
  fromP.relics = mergeRelics(fromRelics, give, want);
  me.relics = mergeRelics(toRelics, want, give);
  st.cd.set(fromP.id, now + CD);
  st.cd.set(me.id, now + CD);
  st.offers.splice(idx, 1);
  const done = MSG.accepted(MSG.names(give), MSG.names(want));
  txt(world, fromP, done);
  txt(world, me, done);
  feed(world, fromP, me, MSG.feed(fromP.name || 'A trainer', me.name || 'a trainer'));
}

function doDecline(world, p, msg, st) {
  const me = actor(world, p);
  if (!me) return;
  const idx = st.offers.findIndex((o) => o && o.from === msg.from && o.to === me.id);
  if (idx < 0) {
    txt(world, me, MSG.gone());
    return;
  }
  const offer = st.offers[idx];
  st.offers.splice(idx, 1);
  const fromP = playerById(world, offer.from);
  const name = me.name || 'A trainer';
  txt(world, me, MSG.declined(name));
  if (fromP) txt(world, fromP, MSG.declined(name));
}

function doCancel(world, p, st) {
  const me = actor(world, p);
  if (!me) return;
  st.offers = st.offers.filter((o) => o && o.from !== me.id);
  txt(world, me, MSG.cancelled());
}

export function input(world, p, msg) {
  if (!msg || typeof msg.op !== 'string') return;
  const op = msg.op;
  if (op !== 'offer' && op !== 'accept' && op !== 'decline' && op !== 'cancel') return;
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const st = stateOf(world);
  const now = nowOf(world);
  if (op === 'offer') return doOffer(world, p, msg, st, now);
  if (op === 'accept') return doAccept(world, p, msg, st, now);
  if (op === 'decline') return doDecline(world, p, msg, st);
  doCancel(world, p, st);
}

export function tick(world, dt) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const st = O.get(world);
  if (!st) return;
  const now = nowOf(world);
  const players = world.players;
  if (!Array.isArray(st.offers)) st.offers = [];
  st.offers = st.offers.filter((o) => {
    if (!o || !Number.isFinite(o.t) || o.t <= now) return false;
    const fromP = playerById(world, o.from);
    const toP = playerById(world, o.to);
    return !!fromP && !!toP && alive(world, fromP) && alive(world, toP);
  });
  if (st.cd instanceof Map) {
    for (const pid of Array.from(st.cd.keys())) {
      if (!mapHas(players, pid)) st.cd.delete(pid);
    }
  }
}

export function snapshot(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return { o: [] };
  const st = O.get(world);
  if (!st || !Array.isArray(st.offers)) return { o: [] };
  const now = nowOf(world);
  const rows = [];
  for (const o of st.offers) {
    if (rows.length >= ROW_CAP) break;
    if (!o || !Number.isFinite(o.t) || o.t <= now) continue;
    const fromId = Number(o.from);
    const toId = Number(o.to);
    if (!Number.isFinite(fromId) || !Number.isFinite(toId)) continue;
    const given = Array.isArray(o.g) ? o.g.length : 0;
    const wanted = Array.isArray(o.w) ? o.w.length : 0;
    const left = Math.max(0, Math.ceil(o.t - now));
    rows.push([fromId, toId, given, wanted, left]);
  }
  return { o: rows };
}

export default { id: 'relic-offer', on: true, init, tick, input, snapshot };
