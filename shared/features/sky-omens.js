// Sky omens: seeded rare weather set-pieces (aurora, duststorm, geyser) layered on top of
// the EVENT_TABLE rows that remain ready:false in the world-event system.
//
// A slot opens at 75 s of world time and every 90 s after that. Each slot hashes the world
// seed and slot index: 30% of slots roll an omen, anchored on the region of the first living
// human. The omen telegraphs for 6 s with one feed line, then runs for its table duration.
// Aurora and duststorm pin the region sky (via the `ev` marker stepSky skips) and scatter
// EXP orbs; the geyser spouts in a ring around a nearby vent and drenches humans inside it.
//
// All state lives in a WeakMap keyed by world. The module never calls world.rand(), never
// uses Math.random or Date, never touches world.ev/world.evC, and never touches the
// delivered event schedule in shared/world/events.js.
import { EVENT_TABLE, hash32 } from '../worldevents.js';
import { REGIONS } from '../regions.js';
import { TILE, WORLD } from '../map.js';

const FIRST = 75;
const CYCLE = 90;
const CHANCE = 0.3;
const TELE = 6;
const SALT = 0x0ade5;
const HIST_MAX = 4;

const AURORA = 0;
const DUSTSTORM = 1;
const GEYSER = 2;
const KIND_COUNT = 3;

const AURORA_ORB = 'e';
const DUST_ORB = 'x';
const GEYSER_ORB = 'e';
const GEYSER_ORB_DX = 24;

const GEYSER_R = EVENT_TABLE.geyser.r;
const GEYSER_WET = EVENT_TABLE.geyser.wet;

const BOUND_LO = TILE * 3;
const BOUND_HI = WORLD - TILE * 3;
const SCATTER = 161;
const SCATTER_HALF = 80;

const TELE_RUMBLE = 'A geyser rumbles underfoot...';
const GEYSER_TEXT = 'The geyser drenches and energises you!';

// Frozen omen table: order is aurora (0), duststorm (1), geyser (2). `n` is the display
// name used by the forecast line; feed/startLine/endLine take the region name.
const OMENS = Object.freeze([
  Object.freeze({
    k: 'aurora',
    n: 'aurora',
    dur: EVENT_TABLE.aurora.dur,
    sky: EVENT_TABLE.aurora.sky,
    every: 4,
    cap: 12,
    feed: rn => `${rn}: the sky shimmers; an aurora is coming!`,
    startLine: rn => `${rn}: an aurora ribbons across the sky and EXP orbs drift down!`,
    endLine: rn => `${rn}: the aurora fades and the sky returns to normal.`,
  }),
  Object.freeze({
    k: 'duststorm',
    n: 'duststorm',
    dur: EVENT_TABLE.duststorm.dur,
    sky: EVENT_TABLE.duststorm.sky,
    every: 5,
    cap: 14,
    feed: rn => `${rn}: the air grows dry; a duststorm is brewing!`,
    startLine: rn => `${rn}: a duststorm sweeps in and scatters EXP orbs on the gusts!`,
    endLine: rn => `${rn}: the duststorm settles and the sky clears.`,
  }),
  Object.freeze({
    k: 'geyser',
    n: 'geyser',
    dur: EVENT_TABLE.geyser.dur,
    sky: null,
    every: EVENT_TABLE.geyser.every,
    cap: 0,
    feed: rn => `${rn}: the ground rumbles; a geyser is about to blow!`,
    startLine: () => 'A geyser vent forces its way open!',
    endLine: () => 'The geyser subsides.',
  }),
]);

// Per-world feature state. Never stored on world.featureState.
const S = new WeakMap();

function newState() {
  return { slot: -1, cur: null, hist: [], rows: [] };
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = newState();
    S.set(world, st);
  }
  return st;
}

function isHuman(p) {
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot;
}

function isLivingHumanAt(p) {
  return isHuman(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function findAnchor(world) {
  if (!world || !world.players || typeof world.players.values !== 'function') return null;
  for (const q of world.players.values()) {
    if (isLivingHumanAt(q)) return q;
  }
  return null;
}

function forEachHuman(world, fn, region) {
  if (!world || !world.players || typeof world.players.values !== 'function') return;
  const filter = region !== undefined && region !== null;
  for (const q of world.players.values()) {
    if (!isHuman(q)) continue;
    if (filter) {
      if (typeof world.regionOf !== 'function') continue;
      if (world.regionOf(q.x, q.y) !== region) continue;
    }
    fn(q);
  }
}

function pushFeed(world, line) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s: String(line) });
}

function pushText(world, id, text) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s: text });
}

function pushPositionedText(world, id, x, y, text) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, x, y, s: text });
}

function clampCoord(v) {
  if (!Number.isFinite(v)) return BOUND_LO;
  if (v < BOUND_LO) return BOUND_LO;
  if (v > BOUND_HI) return BOUND_HI;
  return v;
}

function scatterOffset(seed, slot, index, axis) {
  return (hash32(seed, slot, index, axis) % SCATTER) - SCATTER_HALF;
}

function regionCentre(world, r) {
  let centre = null;
  if (world && world.world && typeof world.world.regionCenter === 'function') {
    centre = world.world.regionCenter(r);
  }
  if (Array.isArray(centre) && Number.isFinite(centre[0]) && Number.isFinite(centre[1])) {
    return { x: centre[0], y: centre[1] };
  }
  if (centre && Number.isFinite(centre.x) && Number.isFinite(centre.y)) {
    return { x: centre.x, y: centre.y };
  }
  return { x: 0, y: 0 };
}

// Spawns one tracked orb and records its id on cur.ids. Returns the new id (or null).
// Uses the spawnOrb side effect world.oid++ and world.orbs insertion; does not trust the
// return value because spawnOrb returns undefined.
function spawnTracked(world, cur, kind, x, y, value) {
  if (!world || typeof world.spawnOrb !== 'function' || !world.orbs) return null;
  const beforeOid = world.oid;
  if (value === undefined) world.spawnOrb(kind, x, y);
  else world.spawnOrb(kind, x, y, value);
  let orb = null;
  if (Number.isFinite(beforeOid) && world.oid !== beforeOid) {
    orb = world.orbs.get(beforeOid) || null;
  }
  if (!orb) {
    let last = null;
    if (typeof world.orbs.keys === 'function') {
      for (const id of world.orbs.keys()) last = id;
    }
    if (last !== null) orb = world.orbs.get(last) || null;
  }
  if (!orb) return null;
  cur.ids.push(orb.id);
  return orb.id;
}

function pulseScatter(world, cur, row) {
  const cap = row.cap;
  if (!Array.isArray(cur.ids) || cur.ids.length >= cap) return;
  const kind = cur.kIndex === AURORA ? AURORA_ORB : DUST_ORB;
  const targets = [];
  forEachHuman(world, q => targets.push(q), cur.r);
  if (targets.length > 0) {
    for (const q of targets) {
      if (cur.ids.length >= cap) break;
      const i = cur.ids.length;
      const x = q.x + scatterOffset(world.seed, cur.seq, i, 'x');
      const y = q.y + scatterOffset(world.seed, cur.seq, i, 'y');
      spawnTracked(world, cur, kind, x, y);
    }
    return;
  }
  if (cur.ids.length >= cap) return;
  const centre = regionCentre(world, cur.r);
  const i = cur.ids.length;
  const x = centre.x + scatterOffset(world.seed, cur.seq, i, 'x');
  const y = centre.y + scatterOffset(world.seed, cur.seq, i, 'y');
  spawnTracked(world, cur, kind, x, y);
}

function pulseGeyser(world, cur) {
  if (cur.warned === 0) {
    cur.warned = 1;
    pushText(world, cur.aid, TELE_RUMBLE);
  }
  const hit = [];
  forEachHuman(world, q => {
    if (Math.hypot(q.x - cur.gx, q.y - cur.gy) <= GEYSER_R) hit.push(q);
  });
  if (hit.length === 0) return;
  for (const q of hit) {
    q.wet = Math.max(q.wet || 0, GEYSER_WET);
    if (typeof world.lvlChunk === 'function' && typeof world.gain === 'function') {
      world.gain(q, world.lvlChunk(q) * 1.5);
    }
    pushPositionedText(world, q.id, Math.round(q.x), Math.round(q.y), GEYSER_TEXT);
    if (typeof world.spawnOrb === 'function') {
      world.spawnOrb(GEYSER_ORB, cur.gx + GEYSER_ORB_DX, cur.gy);
    }
  }
}

function pulse(world, st, cur, row) {
  if (!row) return;
  if (cur.kIndex === AURORA || cur.kIndex === DUSTSTORM) pulseScatter(world, cur, row);
  else if (cur.kIndex === GEYSER) pulseGeyser(world, cur);
}

function endOmen(world, st, cur) {
  const row = OMENS[cur.kIndex];
  if (Array.isArray(cur.ids) && world && world.orbs) {
    for (const id of cur.ids) {
      const orb = world.orbs.get(id);
      if (orb && typeof world.removeOrb === 'function') world.removeOrb(orb);
    }
    cur.ids.length = 0;
  }
  if (row && row.sky && world && Array.isArray(world.sky)) {
    const sky = world.sky[cur.r];
    if (sky && cur.saved && sky.ev === 'omen:' + cur.seq) {
      sky.k = cur.saved.k;
      sky.t = cur.saved.t;
      delete sky.ev;
    }
  }
  if (row) {
    const rn = REGIONS[cur.r] && REGIONS[cur.r].n ? REGIONS[cur.r].n : '';
    pushFeed(world, row.endLine(rn));
  }
  if (Array.isArray(st.hist)) {
    st.hist.push(cur.kIndex);
    while (st.hist.length > HIST_MAX) st.hist.shift();
  }
  st.cur = null;
}

function createOmen(world, st, slot, row, kIndex, r, anchor) {
  const cur = {
    k: row.k,
    kIndex,
    r,
    ph: 0,
    t: TELE,
    dur: row.dur,
    seq: slot,
    next: row.every,
    ids: [],
    gx: 0,
    gy: 0,
    warned: 0,
    saved: null,
    aid: anchor.id,
  };
  if (kIndex === GEYSER) {
    const angle = ((hash32(world.seed, slot, 'ga') % 360) * Math.PI) / 180;
    const dist = 70 + (hash32(world.seed, slot, 'gd') % 41);
    cur.gx = clampCoord(anchor.x + Math.cos(angle) * dist);
    cur.gy = clampCoord(anchor.y + Math.sin(angle) * dist);
  }
  st.cur = cur;
  const rn = REGIONS[r] && REGIONS[r].n ? REGIONS[r].n : '';
  pushFeed(world, row.feed(rn));
  return cur;
}

function rollSlot(world, st, slot) {
  if (st.cur || world.ev) return null;
  if (world.mode === 'br' || world.over) return null;
  if (!Array.isArray(world.sky) || typeof world.regionOf !== 'function') return null;
  const h = hash32(world.seed, slot, SALT);
  if (h % 1000 >= CHANCE * 1000) return null;
  const anchor = findAnchor(world);
  if (!anchor) return null;
  const r = world.regionOf(anchor.x, anchor.y);
  if (!Number.isInteger(r) || r < 0 || r >= REGIONS.length) return null;
  const skyRow = world.sky[r];
  if (!skyRow || Object.hasOwn(skyRow, 'ev')) return null;
  const kIndex = hash32(world.seed, slot, SALT, 'k') % KIND_COUNT;
  const row = OMENS[kIndex];
  if (!row) return null;
  return createOmen(world, st, slot, row, kIndex, r, anchor);
}

function schedule(world, st) {
  if (!Number.isFinite(world.time) || world.time < FIRST) return;
  const slot = Math.floor((world.time - FIRST) / CYCLE);
  if (slot <= st.slot) return;
  st.slot = slot;
  rollSlot(world, st, slot);
}

function tickTelegraph(world, cur, row, dt) {
  cur.t -= dt;
  if (cur.t > 0) return;
  cur.ph = 1;
  cur.t = cur.dur;
  cur.next = 0;
  cur.warned = 0;
  if (row.sky && Array.isArray(world.sky)) {
    const sky = world.sky[cur.r];
    if (sky) {
      cur.saved = { k: sky.k, t: sky.t };
      sky.k = row.sky;
      sky.t = Infinity;
      sky.ev = 'omen:' + cur.seq;
    }
  }
  const rn = REGIONS[cur.r] && REGIONS[cur.r].n ? REGIONS[cur.r].n : '';
  pushFeed(world, row.startLine(rn));
}

function tickActive(world, st, cur, row, dt) {
  cur.t -= dt;
  if (cur.t <= 0) {
    endOmen(world, st, cur);
    return;
  }
  cur.next -= dt;
  if (cur.next <= 0) {
    cur.next = row.every;
    cur.warned = 0;
    pulse(world, st, cur, row);
  }
}

function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const st = stateOf(world);
  schedule(world, st);
  const cur = st.cur;
  if (!cur) return;
  if (world.over || world.mode === 'br') {
    endOmen(world, st, cur);
    return;
  }
  const row = OMENS[cur.kIndex];
  if (!row) {
    endOmen(world, st, cur);
    return;
  }
  if (cur.ph === 0) tickTelegraph(world, cur, row, step);
  else tickActive(world, st, cur, row, step);
}

function nextSlotAtOf(st) {
  return FIRST + (Math.max(st.slot, 0) + 1) * CYCLE;
}

function onForecast(world, p) {
  if (!world || typeof world !== 'object' || !p) return;
  const me = p && world.players && typeof world.players.get === 'function' ? world.players.get(p.id) : null;
  if (!me || me !== p || me.bot || me.wild || me.npc) return;
  if (!Array.isArray(world.fx)) return;
  const st = stateOf(world);
  const time = Number.isFinite(world.time) ? world.time : 0;
  const wait = Math.max(0, Math.ceil(nextSlotAtOf(st) - time));
  const last = st.hist.length ? OMENS[st.hist[st.hist.length - 1] % 3].n : 'none';
  pushText(world, p.id, 'Sky omen forecast: next roll in ' + wait + 's. Last omen: ' + last + '.');
}

function init(world) {
  if (!world || typeof world !== 'object') return;
  if (!S.has(world)) S.set(world, newState());
}

function playerTick() {}

function input(world, p, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.op !== 'forecast') return;
  onForecast(world, p);
}

function snapshot(world) {
  const st = world && typeof world === 'object' ? S.get(world) : null;
  if (!st) return { o: null, n: 0, g: null, h: [] };
  const time = Number.isFinite(world.time) ? world.time : 0;
  const cur = st.cur;
  return {
    o: cur ? [cur.kIndex, cur.r, cur.ph, Math.ceil(Math.max(0, cur.t))] : null,
    n: Math.max(0, Math.ceil(nextSlotAtOf(st) - time)),
    g: cur && cur.kIndex === GEYSER ? [Math.round(cur.gx), Math.round(cur.gy)] : null,
    h: Array.isArray(st.hist) ? st.hist.slice(-3) : [],
  };
}

export default { id: 'sky-omens', on: true, init, tick, playerTick, input, snapshot };
