// Trade offers: confirmed escrow trades between nearby humans (requirement 27, BR-SOCIAL-S2).
// A player offers a held item or first benched partner to another human within RANGE px; the
// target accepts or declines, the offerer may cancel, and offers expire after OFFER_TTL seconds.
// Accepting re-checks both trainers, performs the swap, starts a per-player trade cooldown and
// announces the result. Per-world state lives only in the WeakMap below; this module never
// reads or writes world.featureState, world RNG, clocks or the DOM.

const RANGE = 240;
const OFFER_TTL = 30;
const TRADE_CD = 20;
const MAX_OFFERS = 8;
const SNAP_ROWS = 16;
const LABEL_MAX = 20;

const ITEM = 0;
const MON = 1;

const TXT = Object.freeze({
  busy: 'Not now.',
  noTarget: 'No trainer nearby.',
  noItem: 'You have no held item to offer.',
  noBench: 'You have no benched partner to offer.',
  pendingFirst: 'Cancel your pending offer first.',
  waiting: 'They already have an offer waiting.',
  gone: 'That offer is gone.',
  outOfRange: 'The other trainer is out of range.',
  cool: 'Trade cooldown.',
  changed: 'Something changed — trade cancelled.',
  declined: 'Trade declined.',
  cancelled: 'Offer cancelled.',
  expired: 'The trade offer expired.',
  coolLeft(s) {
    return 'Trade cooldown: ' + Math.ceil(s) + 's.';
  },
  busyOther(name) {
    return name + ' is trading cooldown.';
  },
  declinedBy(name) {
    return name + ' declined the trade.';
  },
  offerSent(name, what) {
    return 'Offer sent to ' + name + ': ' + what + ' (' + OFFER_TTL + 's).';
  },
  offerIn(name, label) {
    return name + ' offers a trade: ' + label + ' — accept or decline.';
  },
  item(label) {
    return 'held item ' + label;
  },
  partner(label) {
    return 'partner ' + label;
  },
  confirmed(name, got, gave) {
    return 'Confirmed trade with ' + name + ': ' + got + ' for ' + gave + '.';
  },
  feed(a, b) {
    return a + ' and ' + b + ' confirmed a trade!';
  },
});

// Per-world feature state, keyed by the world object (never stored on the world).
const S = new WeakMap();

function state(world) {
  let st = S.get(world);
  if (!st) {
    st = { seq: 1, offers: [], rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function row(st, pid) {
  let entry = st.rows.get(pid);
  if (!entry) {
    entry = { done: 0, cd: 0 };
    st.rows.set(pid, entry);
  }
  return entry;
}

function findOffer(st, from, to) {
  for (const offer of st.offers) {
    if (offer.from === from && offer.to === to) return offer;
  }
  return null;
}

function findOfferFrom(st, from) {
  for (const offer of st.offers) {
    if (offer.from === from) return offer;
  }
  return null;
}

function findOfferTo(st, to) {
  for (const offer of st.offers) {
    if (offer.to === to) return offer;
  }
  return null;
}

function removeOffer(st, offer) {
  const index = st.offers.indexOf(offer);
  if (index < 0) return false;
  st.offers.splice(index, 1);
  return true;
}

function oldestOffer(st) {
  let best = null;
  for (const offer of st.offers) {
    if (!best || offer.t0 < best.t0 || (offer.t0 === best.t0 && offer.id < best.id)) best = offer;
  }
  return best;
}

function nameOf(p) {
  return (p && p.name) || 'Trainer';
}

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

function truncLabel(value) {
  if (value === undefined || value === null) return '';
  return String(value).slice(0, LABEL_MAX);
}

function monName(world, mon) {
  const sp = mon && mon.sp;
  const named = world && world.d && world.d.species && world.d.species[sp] && world.d.species[sp].n;
  return named || sp || 'partner';
}

function inRange(a, b) {
  if (!a || !b) return false;
  if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) return false;
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  return Math.hypot(a.x - b.x, a.y - b.y) <= RANGE;
}

function offerKind(raw) {
  if (raw === 'item') return ITEM;
  if (raw === 'mon') return MON;
  return -1;
}

// Returns { label } when the offerer holds the requested kind of thing, else null.
function stockFor(me, kind) {
  if (kind === ITEM) {
    if (typeof me.item !== 'string' || !me.item) return null;
    return { label: truncLabel(me.item) };
  }
  if (!Array.isArray(me.party) || me.party.length === 0) return null;
  const first = me.party[0];
  return { label: truncLabel(first ? first.sp : undefined) };
}

function pushTxt(world, p, s, x, y) {
  if (!world || !p || typeof s !== 'string' || !s) return;
  if (!Array.isArray(world.fx)) return;
  const msg = { k: 'txt', id: p.id, s };
  if (x !== undefined) {
    const px = Number.isFinite(x) ? x : p.x;
    const py = Number.isFinite(y) ? y : p.y;
    msg.x = Math.round(Number.isFinite(px) ? px : 0);
    msg.y = Math.round(Number.isFinite(py) ? py : 0);
  }
  world.fx.push(msg);
}

function pushFeed(world, s, x, y) {
  if (!world || !Array.isArray(world.fx) || typeof s !== 'string' || !s) return;
  const msg = { k: 'feed', s };
  if (x !== undefined) {
    msg.x = Math.round(x);
    msg.y = Math.round(y);
  }
  world.fx.push(msg);
}

function narrateExpired(world, offer) {
  const a = world.players && world.players.get(offer.from);
  const b = world.players && world.players.get(offer.to);
  if (a) pushTxt(world, a, TXT.expired, a.x, a.y);
  if (b) pushTxt(world, b, TXT.expired, b.x, b.y);
}

function expireOffer(world, st, offer) {
  if (!offer || !removeOffer(st, offer)) return false;
  narrateExpired(world, offer);
  return true;
}

function expireOldest(world, st) {
  return expireOffer(world, st, oldestOffer(st));
}

// op 'offer': record an outgoing offer from me to a nearby ready human.
function doOffer(world, st, me, msg) {
  if (!world.socialReady(me)) {
    pushTxt(world, me, TXT.busy, me.x, me.y);
    return;
  }
  const own = row(st, me.id);
  if (own.cd > 0) {
    pushTxt(world, me, TXT.coolLeft(own.cd), me.x, me.y);
    return;
  }
  const kind = offerKind(msg.kind);
  if (kind < 0) return;
  if (!Number.isInteger(msg.to)) {
    pushTxt(world, me, TXT.noTarget, me.x, me.y);
    return;
  }
  const q = world.socialTarget(me, msg.to, RANGE);
  if (!q || !world.socialReady(q)) {
    pushTxt(world, me, TXT.noTarget, me.x, me.y);
    return;
  }
  const theirs = row(st, q.id);
  if (theirs.cd > 0) {
    pushTxt(world, me, TXT.busyOther(nameOf(q)), me.x, me.y);
    return;
  }
  if (findOfferFrom(st, me.id)) {
    pushTxt(world, me, TXT.pendingFirst, me.x, me.y);
    return;
  }
  if (findOfferTo(st, q.id)) {
    pushTxt(world, me, TXT.waiting, me.x, me.y);
    return;
  }
  const stock = stockFor(me, kind);
  if (!stock) {
    pushTxt(world, me, kind === ITEM ? TXT.noItem : TXT.noBench, me.x, me.y);
    return;
  }
  while (st.offers.length >= MAX_OFFERS) {
    if (!expireOldest(world, st)) break;
  }
  const offer = {
    id: st.seq++,
    from: me.id,
    to: q.id,
    kind,
    t0: nowOf(world),
    label: stock.label,
  };
  st.offers.push(offer);
  const what = kind === ITEM ? TXT.item(stock.label) : TXT.partner(stock.label);
  pushTxt(world, me, TXT.offerSent(nameOf(q), what), me.x, me.y);
  pushTxt(world, q, TXT.offerIn(nameOf(me), stock.label), q.x, q.y);
}

// op 'accept': target resolves the offer from `from`; the offer is consumed even on failure.
function doAccept(world, st, me, msg) {
  if (!Number.isInteger(msg.from)) return;
  const offer = findOffer(st, msg.from, me.id);
  if (!offer) {
    pushTxt(world, me, TXT.gone, me.x, me.y);
    return;
  }
  removeOffer(st, offer);
  if (!world.socialReady(me)) {
    pushTxt(world, me, TXT.busy, me.x, me.y);
    return;
  }
  const q = world.players.get(offer.from);
  if (!q || !world.socialReady(q) || !inRange(me, q)) {
    pushTxt(world, me, TXT.outOfRange, me.x, me.y);
    return;
  }
  const own = row(st, me.id);
  const theirs = row(st, q.id);
  if (own.cd > 0 || theirs.cd > 0) {
    pushTxt(world, me, TXT.cool, me.x, me.y);
    return;
  }
  if (offer.kind === ITEM) completeItemTrade(world, me, q, own, theirs);
  else completeMonTrade(world, me, q, own, theirs);
}

function completeItemTrade(world, me, q, own, theirs) {
  const mineOk = typeof me.item === 'string' && !!me.item;
  const theirsOk = typeof q.item === 'string' && !!q.item;
  if (!mineOk || !theirsOk) {
    pushTxt(world, me, TXT.changed, me.x, me.y);
    return;
  }
  const a = me.item;
  const b = q.item;
  me.item = b;
  q.item = a;
  settleTrade(world, me, q, own, theirs, b, a);
}

function completeMonTrade(world, me, q, own, theirs) {
  const mineOk = Array.isArray(me.party) && me.party.length > 0;
  const theirsOk = Array.isArray(q.party) && q.party.length > 0;
  if (!mineOk || !theirsOk) {
    pushTxt(world, me, TXT.changed, me.x, me.y);
    return;
  }
  const ma = me.party[0];
  const mb = q.party[0];
  me.party[0] = mb;
  q.party[0] = ma;
  me.supCds = [];
  me.supT = 0;
  q.supCds = [];
  q.supT = 0;
  settleTrade(world, me, q, own, theirs, monName(world, mb), monName(world, ma));
}

// Applies cooldowns, counters, personal lines and the public feed line for a completed swap.
function settleTrade(world, me, q, own, theirs, got, gave) {
  own.cd = TRADE_CD;
  theirs.cd = TRADE_CD;
  own.done += 1;
  theirs.done += 1;
  pushTxt(world, me, TXT.confirmed(nameOf(q), got, gave), me.x, me.y);
  pushTxt(world, q, TXT.confirmed(nameOf(me), gave, got), q.x, q.y);
  const x = Math.round((me.x + q.x) / 2);
  const y = Math.round((me.y + q.y) / 2);
  pushFeed(world, TXT.feed(nameOf(q), nameOf(me)), x, y);
}

// op 'decline': target rejects an incoming offer from `from`.
function doDecline(world, st, me, msg) {
  const offer = findOffer(st, msg.from, me.id);
  if (!offer) {
    pushTxt(world, me, TXT.gone, me.x, me.y);
    return;
  }
  removeOffer(st, offer);
  pushTxt(world, me, TXT.declined, me.x, me.y);
  const q = world.players.get(offer.from);
  if (q) pushTxt(world, q, TXT.declinedBy(nameOf(me)), q.x, q.y);
}

// op 'cancel': offerer withdraws their own outgoing offer.
function doCancel(world, st, me) {
  const offer = findOfferFrom(st, me.id);
  if (!offer) return;
  removeOffer(st, offer);
  pushTxt(world, me, TXT.cancelled, me.x, me.y);
  const q = world.players.get(offer.to);
  if (q) pushTxt(world, q, TXT.cancelled, q.x, q.y);
}

function init(world) {
  if (!world || typeof world !== 'object') return;
  const st = state(world);
  st.seq = 1;
  st.offers.length = 0;
  st.rows.clear();
}

function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  if (!world.players || typeof world.players.has !== 'function') return;
  const st = state(world);
  const now = nowOf(world);
  const kept = [];
  for (const offer of st.offers) {
    if (now - offer.t0 >= OFFER_TTL) narrateExpired(world, offer);
    else kept.push(offer);
  }
  st.offers = kept.filter(o => world.players.has(o.from) && world.players.has(o.to));
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  for (const [pid, entry] of st.rows) {
    if (!world.players.has(pid)) {
      st.rows.delete(pid);
      continue;
    }
    if (entry.cd > 0) entry.cd = Math.max(0, entry.cd - step);
  }
}

function input(world, p, msg) {
  if (!world || typeof world !== 'object' || !msg || msg.f !== 'trade-offers') return;
  const me = p && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  const op = msg.op;
  if (typeof op !== 'string') return;
  const st = state(world);
  if (op === 'offer') doOffer(world, st, me, msg);
  else if (op === 'accept') doAccept(world, st, me, msg);
  else if (op === 'decline') doDecline(world, st, me, msg);
  else if (op === 'cancel') doCancel(world, st, me);
}

function snapshot(world, p) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  const now = nowOf(world);
  const o = [];
  for (const offer of st.offers) {
    if (o.length >= MAX_OFFERS) break;
    const left = Math.ceil(Math.max(0, OFFER_TTL - (now - offer.t0)));
    o.push([offer.id, offer.from, offer.to, offer.kind, left, truncLabel(offer.label)]);
  }
  const d = [];
  for (const [pid, entry] of st.rows) {
    if (entry.done <= 0) continue;
    d.push([pid, entry.done]);
    if (d.length >= SNAP_ROWS) break;
  }
  if (o.length === 0 && d.length === 0) return undefined;
  return { o, d };
}

export default { id: 'trade-offers', on: true, init, tick, input, snapshot };
