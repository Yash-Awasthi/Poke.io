// Crew Link: proximity-driven cooperative pulse inside active co-op expeditions.
// This module keeps all of its state in a WeakMap keyed by the world so distinct
// worlds and distinct expeditions never share charge, cooldown or pulse counts.

export const CREW_LINK = Object.freeze({
  RANGE: 200,
  CHARGE_RATE: 0.125,
  DECAY_RATE: 0.2,
  PULSE_CD: 30,
  MAX_PULSES: 3,
  HEAL_ACTIVE: 0.08,
  HEAL_BENCH: 0.05,
  BOND_GAIN: 1,
  MAX_LINKS: 4,
  EPS: 1e-9,
});

const {
  RANGE,
  CHARGE_RATE,
  DECAY_RATE,
  PULSE_CD,
  MAX_PULSES,
  HEAL_ACTIVE,
  HEAL_BENCH,
  BOND_GAIN,
  MAX_LINKS,
  EPS,
} = CREW_LINK;

const STR = Object.freeze({
  pulseTxt: 'Crew Link pulse!',
  pulseFeed: 'Crew Link pulse! The crew restores and bonds.',
});

const S = new WeakMap();
const EMPTY_LINKS = Object.freeze([]);

// ---------------------------------------------------------------------------
// Per-world state
// ---------------------------------------------------------------------------

function newState(seq) {
  return {
    seq: seq,
    charge: 0,
    cd: 0,
    pulses: 0,
    links: [],
  };
}

function clearState(st) {
  if (!st) return st;
  st.seq = 0;
  st.charge = 0;
  st.cd = 0;
  st.pulses = 0;
  st.links = [];
  return st;
}

function activeState(world, exp) {
  const current = S.get(world);
  if (current && current.seq === exp.seq) return current;
  const next = newState(exp.seq);
  S.set(world, next);
  return next;
}

function readableState(world, exp) {
  const current = S.get(world);
  if (!current || current.seq !== exp.seq) return null;
  return current;
}

// ---------------------------------------------------------------------------
// Expedition membership
// ---------------------------------------------------------------------------

function isLivingHuman(q) {
  if (!q) return false;
  if (q.dead) return false;
  if (q.wild) return false;
  if (q.npc) return false;
  if (q.bot) return false;
  return true;
}

function collectFromExpedition(world, exp) {
  const out = [];
  if (!world || !exp || !(exp.members instanceof Set)) return out;
  const players = world.players;
  if (!players) return out;
  for (const id of exp.members) {
    let q = null;
    if (typeof players.get === 'function') q = players.get(id);
    else if (typeof players === 'object') q = players[id];
    if (isLivingHuman(q)) out.push(q);
  }
  return out;
}

function livingMembers(world, exp) {
  if (world && typeof world.expeditionMembers === 'function') {
    const helper = world.expeditionMembers();
    if (Array.isArray(helper)) {
      const out = [];
      for (let i = 0; i < helper.length; i++) {
        const q = helper[i];
        if (isLivingHuman(q)) out.push(q);
      }
      return out;
    }
  }
  return collectFromExpedition(world, exp);
}

// ---------------------------------------------------------------------------
// Coordinates and link scanning
// ---------------------------------------------------------------------------

function coord(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 0;
}

function roundCoord(v) {
  return Math.round(coord(v));
}

function pairDistance(a, b) {
  const dx = coord(a.x) - coord(b.x);
  const dy = coord(a.y) - coord(b.y);
  return Math.hypot(dx, dy);
}

function canonicalPair(a, b) {
  const lo = Math.min(a.id, b.id);
  const hi = Math.max(a.id, b.id);
  return [lo, hi];
}

function pairKey(pair) {
  return String(pair[0]) + ':' + String(pair[1]);
}

function appendLink(links, seen, a, b) {
  if (links.length >= MAX_LINKS) return false;
  const pair = canonicalPair(a, b);
  const key = pairKey(pair);
  if (seen.has(key)) return false;
  seen.add(key);
  links.push(pair);
  return true;
}

function scanCrewLinks(members) {
  const links = [];
  const seen = new Set();
  let any = false;
  const n = members.length;
  for (let i = 0; i < n; i++) {
    const a = members[i];
    if (!a) continue;
    for (let j = i + 1; j < n; j++) {
      const b = members[j];
      if (!b) continue;
      if (!(pairDistance(a, b) <= RANGE)) continue;
      any = true;
      if (links.length < MAX_LINKS) appendLink(links, seen, a, b);
    }
  }
  return { any: any, links: links };
}

// ---------------------------------------------------------------------------
// Charge, cooldown and pulse readiness
// ---------------------------------------------------------------------------

function raiseCharge(st, dt) {
  const next = st.charge + CHARGE_RATE * dt;
  st.charge = next >= 1 ? 1 : next;
  return st.charge;
}

function lowerCharge(st, dt) {
  const next = st.charge - DECAY_RATE * dt;
  st.charge = next <= 0 ? 0 : next;
  return st.charge;
}

function updateCharge(st, linked, dt) {
  if (linked) return raiseCharge(st, dt);
  return lowerCharge(st, dt);
}

function decreaseCooldown(st, dt) {
  const next = st.cd - dt;
  st.cd = next > 0 ? next : 0;
  return st.cd;
}

function canPulse(st) {
  if (st.pulses >= MAX_PULSES) return false;
  if (st.cd > 0) return false;
  return st.charge >= 1 - EPS;
}

// ---------------------------------------------------------------------------
// Pulse effects: healing, bond, text and feed
// ---------------------------------------------------------------------------

function healActive(q) {
  if (!q) return false;
  if (!(q.hp > 0)) return false;
  if (!(q.mh > 0)) return false;
  const cap = q.mh;
  const next = q.hp + cap * HEAL_ACTIVE;
  const before = q.hp;
  q.hp = next < cap ? next : cap;
  return q.hp !== before;
}

function healBenchSlot(m) {
  if (!m) return false;
  if (m.fainted) return false;
  if (!(m.hp > 0)) return false;
  if (!(m.mh > 0)) return false;
  const cap = m.mh;
  const next = m.hp + cap * HEAL_BENCH;
  const before = m.hp;
  m.hp = next < cap ? next : cap;
  return m.hp !== before;
}

function healBench(q) {
  if (!q || !Array.isArray(q.party)) return 0;
  let healed = 0;
  for (let i = 0; i < q.party.length; i++) {
    if (healBenchSlot(q.party[i])) healed += 1;
  }
  return healed;
}

function grantBond(world, q) {
  if (!world) return false;
  if (typeof world.gainBond !== 'function') return false;
  world.gainBond(q, BOND_GAIN);
  return true;
}

function pushFx(world, item) {
  if (!world) return false;
  const fx = world.fx;
  if (!fx) return false;
  if (typeof fx.push !== 'function') return false;
  fx.push(item);
  return true;
}

function pulseTextFx(q) {
  return {
    k: 'txt',
    id: q.id,
    x: roundCoord(q.x),
    y: roundCoord(q.y),
    s: STR.pulseTxt,
  };
}

function pulseFeedFx(centre, exp) {
  const cx = centre ? centre.x : exp ? exp.x : 0;
  const cy = centre ? centre.y : exp ? exp.y : 0;
  return {
    k: 'feed',
    s: STR.pulseFeed,
    x: roundCoord(cx),
    y: roundCoord(cy),
  };
}

function roomCentre(world, exp) {
  if (world && typeof world.expeditionRoomCenter === 'function') {
    const c = world.expeditionRoomCenter(exp, exp.wave);
    if (c && typeof c === 'object') {
      if (Number.isFinite(c.x) && Number.isFinite(c.y)) {
        return { x: c.x, y: c.y };
      }
    }
  }
  return { x: exp ? exp.x : 0, y: exp ? exp.y : 0 };
}

function applyPulse(world, st, exp, members) {
  st.charge = 0;
  st.cd = PULSE_CD;
  st.pulses += 1;
  const centre = roomCentre(world, exp);
  for (let i = 0; i < members.length; i++) {
    const q = members[i];
    if (!isLivingHuman(q)) continue;
    healActive(q);
    healBench(q);
    grantBond(world, q);
    pushFx(world, pulseTextFx(q));
  }
  pushFx(world, pulseFeedFx(centre, exp));
  return st.pulses;
}

// ---------------------------------------------------------------------------
// Snapshot assembly
// ---------------------------------------------------------------------------

function snapshotPairs(links) {
  const pairs = [];
  const source = Array.isArray(links) ? links : EMPTY_LINKS;
  const n = source.length < MAX_LINKS ? source.length : MAX_LINKS;
  for (let i = 0; i < n; i++) {
    const pair = source[i];
    if (!pair) continue;
    pairs.push([pair[0] | 0, pair[1] | 0]);
  }
  return pairs;
}

function snapshotCharge(st) {
  const value = st && Number.isFinite(st.charge) ? st.charge : 0;
  return Math.round(value * 100);
}

function snapshotCooldown(st) {
  const value = st && Number.isFinite(st.cd) ? st.cd : 0;
  return Math.ceil(value > 0 ? value : 0);
}

function snapshotPulses(st) {
  const value = st ? st.pulses : 0;
  return value | 0;
}

// ---------------------------------------------------------------------------
// Registry hooks
// ---------------------------------------------------------------------------

export function init(world) {
  if (!world) return;
  if (typeof world !== 'object' && typeof world !== 'function') return;
  S.set(world, newState(0));
}

export function tick(world, dt) {
  if (!world || !(dt > 0)) return;
  const exp = world.exp;
  if (!exp || !(exp.members instanceof Set)) {
    const stale = S.get(world);
    if (stale) clearState(stale);
    return;
  }
  const st = activeState(world, exp);
  decreaseCooldown(st, dt);
  const members = livingMembers(world, exp);
  const scan = scanCrewLinks(members);
  st.links = scan.links;
  updateCharge(st, scan.any, dt);
  if (canPulse(st)) applyPulse(world, st, exp, members);
}

export function snapshot(world) {
  const exp = world && world.exp;
  if (!exp || !(exp.members instanceof Set)) return undefined;
  const members = livingMembers(world, exp);
  if (!members.length) return undefined;
  const st = readableState(world, exp);
  return {
    c: snapshotCharge(st),
    cd: snapshotCooldown(st),
    p: snapshotPulses(st),
    m: members.length,
    l: st ? snapshotPairs(st.links) : [],
  };
}

export default {
  id: 'crew-link',
  on: true,
  init,
  tick,
  snapshot,
};
