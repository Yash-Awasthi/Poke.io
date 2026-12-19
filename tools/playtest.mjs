// Deterministic play-feel harness (BR-FUN, user_requirement.md item 6).
//
// Usage:
//   node tools/playtest.mjs [--scenario all|solo|starter|multi|party|leader|boss|duel]
//                           [--seed 20261219] [--dt 0.05] [--max-starters 24]
//                           [--all-starters] [--starter charmander] [--ticks N]
//                           [--data data/game.json] [--json] [--md docs/PLAYTEST.md]
//
// Every scenario constructs a normal `World` with an explicit seed and drives the human
// player only through its public input API (`setInput`, `challenge`, `tick`, `snapshot`,
// `mine`, `flush`). No wall clock, Math.random or performance.now is read: the same
// scenario, seed and dt always produce byte-identical metrics JSON and digest.
// These numbers are diagnostics for relative before/after comparisons, not goals.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { World } from '../shared/sim.js';
import { KIND, MELEE, typeMul } from '../shared/rules.js';
import { BUDGET } from '../shared/world/util.js';

export const DT = 0.05;
export const DEFAULT_SEED = 20261219;
export const DEFAULT_TICKS = Object.freeze({
  solo: 1200,
  starter: 400,
  multi: 2400,
  party: 1200,
  leader: 3600,
  boss: 2700,
  duel: 2400,
});
export const SCENARIO_NAMES = Object.freeze(['solo', 'starter', 'multi', 'party', 'leader', 'boss', 'duel']);
export const SCENARIOS = Object.freeze({
  solo: Object.freeze({ name: 'solo', ticks: DEFAULT_TICKS.solo, blurb: '60 s of a lone L5 starter fighting naturally spawned wilds.' }),
  starter: Object.freeze({ name: 'starter', ticks: DEFAULT_TICKS.starter, blurb: 'every sampled L5 starter against one L5 wild (sampled evenly; --all-starters for all).' }),
  multi: Object.freeze({ name: 'multi', ticks: DEFAULT_TICKS.multi, blurb: '3-mon L20 trainer vs a 3-mon L20 bot, auto step-in on KO.' }),
  party: Object.freeze({ name: 'party', ticks: DEFAULT_TICKS.party, blurb: 'L20 active with two bench partners vs sturdy wilds: assists, bench AOE, heal-over-time.' }),
  leader: Object.freeze({ name: 'leader', ticks: DEFAULT_TICKS.leader, blurb: 'L20 trainer challenges the first gym leader.' }),
  boss: Object.freeze({ name: 'boss', ticks: DEFAULT_TICKS.boss, blurb: 'L20 trainer vs a spawned legendary raid boss 320 px away.' }),
  duel: Object.freeze({ name: 'duel', ticks: DEFAULT_TICKS.duel, blurb: 'L20 trainer triggers a catch duel on a wild 140 px away and tries to win it.' }),
});
export const POLICIES = Object.freeze({
  'beat-nearest': 'close on the nearest living wild/bot (or duel partner), shoot the best ready move, dodge predicted shots',
  kite: 'hold 240-420 px, strafe and use the best long-range move',
  farm: 'race levels on orbs and retreat when the foe is close',
  melee: 'close to contact and use the best short-range move',
  duelist: 'trigger a catch duel with a nearby wild, then fight the partner until caught or the duel ends',
  'party-cycler': 'alternate the best AOE slot, heal slot and attack slots while closing like beat-nearest',
});

const CAST_KINDS = new Set(Object.keys(KIND));
const SPEED = 520;
const ENV_TEXTS = new Set(['The water conducts!', 'The grass catches fire!', 'The water freezes over!']);
const DUEL_END = {
  'The duel timed out!': 'timeouts',
  'The duel broke off!': 'leash',
  'Duel lost!': 'lost',
  'The duel ended.': 'gone',
};

/** Deterministic 32-bit PRNG returning floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeds for sub-runs, matching tools/tournament.mjs. */
export function scenarioSeed(baseSeed, idx) {
  return (baseSeed ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0;
}

const finite = v => (Number.isFinite(v) ? v : 0);
const round6 = v => Math.round(finite(v) * 1e6) / 1e6;
const clamp01 = v => Math.min(1, Math.max(0, finite(v)));

/** Canonical digest: recursively sorted keys, wall-time fields dropped. */
export function digest(obj) {
  const canon = v => {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort()) {
        if (k === 'wallMs' || k === 'digest' || k === 'heap') continue;
        out[k] = canon(v[k]);
      }
      return out;
    }
    return v;
  };
  return createHash('sha256')
    .update(JSON.stringify(canon(obj)))
    .digest('hex');
}

const DEFAULTS = {
  scenario: 'all',
  seed: DEFAULT_SEED,
  dt: DT,
  maxStarters: 24,
  allStarters: false,
  starter: 'charmander',
  ticks: 0,
  data: 'data/game.json',
  json: false,
  md: '',
};

/** Parse CLI arguments; rejects unknown flags, scenarios and non-integer seeds. */
export function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith('--')) throw new Error(`unexpected argument: ${raw}`);
    const eq = raw.indexOf('=');
    const rawName = raw.slice(2, eq >= 0 ? eq : undefined);
    const name = rawName === 'max-starters' ? 'maxStarters' : rawName === 'all-starters' ? 'allStarters' : rawName;
    if (!Object.hasOwn(DEFAULTS, name)) throw new Error(`unknown flag: --${rawName}`);
    if (name === 'allStarters' || name === 'json') {
      if (eq >= 0) {
        const v = raw.slice(eq + 1);
        if (!['true', '1', 'false', '0'].includes(v)) throw new Error(`--${rawName} expects true/false`);
        opts[name] = v === 'true' || v === '1';
      } else opts[name] = true;
      continue;
    }
    const value = eq >= 0 ? raw.slice(eq + 1) : argv[++i];
    if (value === undefined || value === '') throw new Error(`--${name} needs a value`);
    if (name === 'scenario') {
      if (value !== 'all' && !Object.hasOwn(SCENARIOS, value)) throw new Error(`unknown scenario: ${value}`);
      opts.scenario = value;
      continue;
    }
    if (name === 'data' || name === 'md' || name === 'starter') {
      opts[name] = value;
      continue;
    }
    if (name === 'dt') {
      const dt = Number(value);
      if (!Number.isFinite(dt) || dt <= 0 || dt > 0.25) throw new Error(`--dt must be a number in (0, 0.25] (got ${value})`);
      opts.dt = dt;
      continue;
    }
    if (!/^\d+$/.test(value)) throw new Error(`--${name} must be a non-negative integer (got ${JSON.stringify(value)})`);
    const n = Number(value);
    if (!Number.isSafeInteger(n)) throw new Error(`--${name} is out of range (got ${value})`);
    if (name === 'seed') {
      opts.seed = n;
      continue;
    }
    if (n <= 0) throw new Error(`--${name} must be positive (got ${n})`);
    opts[name] = n;
  }
  if (opts.seed > 0xffffffff) throw new Error(`--seed must fit in 32 bits (got ${opts.seed})`);
  return opts;
}

// ---------------------------------------------------------------------------
// Shared geometry / policy helpers (pure functions of the world and state)
// ---------------------------------------------------------------------------

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function rowTypes(data, row) {
  const form = data.pokemon?.[row.f];
  if (form && Array.isArray(form.t) && form.t.length) return form.t;
  const sp = data.species?.[row.sp];
  return Array.isArray(sp?.t) ? sp.t : [];
}

function kindRange(p, f, m) {
  const k = m.k;
  if (k === 'melee') return p.r + 85 + MELEE.lunge + (f.r || 14);
  if (k === 'aoe' || k === 'quake') return 130 + p.r * 1.5 + (f.r || 14);
  return KIND[k]?.range ?? 0;
}

function aimAt(p, f, lead = 0) {
  const d = dist(p, f);
  if (lead && f.vx !== undefined) {
    const t = Math.min(0.35, d / SPEED);
    return { aim: Math.atan2(f.y - p.y, f.x - p.x), ad: d };
  }
  return { aim: Math.atan2(f.y - p.y, f.x - p.x), ad: d };
}

function scoreMove(data, pTypes, m, fTypes) {
  return (m.p || 50) * typeMul(data.types, m.t, fTypes) * (pTypes.includes(m.t) ? 1.5 : 1);
}

/** Best ready move that can reach the foe. style: any|ranged|melee|status-ok. */
function chooseAttack(data, p, pTypes, fRow, fTypes, d, style) {
  let best = -1;
  let bestScore = -1;
  const moves = Array.isArray(p.moves) ? p.moves : [];
  for (let i = 0; i < moves.length; i++) {
    const name = moves[i];
    const m = data.moves[name];
    if (!m || (p.cd?.[i] ?? 0) > 0) continue;
    if (m.c === 'status') {
      if (style === 'status-ok' && ['heal', 'shield', 'weather', 'self', 'zone'].includes(m.k)) {
        const s = 30;
        if (s > bestScore) {
          bestScore = s;
          best = i;
        }
      }
      continue;
    }
    if (!(m.p > 0)) continue;
    if (d > kindRange(p, fRow, m)) continue;
    let s = scoreMove(data, pTypes, m, fTypes);
    if (style === 'melee') s *= m.k === 'melee' ? 1.8 : m.k === 'aoe' || m.k === 'quake' ? 1.2 : 0.8;
    else if (style === 'ranged') s *= m.k === 'melee' ? 0.5 : m.k === 'aoe' || m.k === 'quake' ? 0.7 : 1.25;
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  }
  return best;
}

/** One step toward a point with a cheap slope around solids and lava. */
function steer(w, p, tx, ty) {
  let dx = tx - p.x;
  let dy = ty - p.y;
  const L = Math.hypot(dx, dy) || 1;
  dx /= L;
  dy /= L;
  const open = (ux, uy) => !w.solid(p, p.x + ux * 44, p.y + uy * 44);
  if (open(dx, dy)) return { ix: dx, iy: dy };
  const a0 = Math.atan2(dy, dx);
  for (const off of [0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.6, -2.6]) {
    const a = a0 + off;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    if (open(ux, uy)) return { ix: ux, iy: uy };
  }
  return { ix: 0, iy: 0 };
}

function nearestOrb(w, p) {
  let best = null;
  let bestScore = Infinity;
  const hurt = p.hp < p.mh * 0.6;
  for (const o of w.orbsNear(p.x, p.y, 1200)) {
    let s = (o.x - p.x) ** 2 + (o.y - p.y) ** 2;
    if (o.k !== 'e') s *= 0.5;
    if (o.k === 'rare-candy') s *= 0.3;
    if (hurt && (o.k === 'oran-berry' || o.k === 'sitrus-berry')) s *= 0.2;
    if (s < bestScore) {
      bestScore = s;
      best = o;
    }
  }
  return best;
}

/** Predict whether any live projectile passes within me.r + 16 inside the next 0.25 s. */
function incomingThreat(snap, me) {
  if (!Array.isArray(snap?.pr)) return false;
  const r = (Number.isFinite(me.r) ? me.r : 14) + 16;
  const reach = SPEED * 0.25;
  for (const b of snap.pr) {
    if (!b || b.ball || b.o === me.id) continue;
    const ax = Math.cos(b.a || 0) * reach;
    const ay = Math.sin(b.a || 0) * reach;
    const vx = ax;
    const vy = ay;
    const wx = me.x - b.x;
    const wy = me.y - b.y;
    const len2 = vx * vx + vy * vy || 1;
    const t = Math.min(1, Math.max(0, (wx * vx + wy * vy) / len2));
    const px = b.x + vx * t;
    const py = b.y + vy * t;
    if (Math.hypot(me.x - px, me.y - py) <= r) return true;
  }
  return false;
}

function hostileRows(snap, me) {
  return snap.p.filter(r => r.id !== me.id && !r.d && (r.w === 1 || r.bt === 1));
}

function targetRow(snap, me, maxDist = 900) {
  if (me.duel) {
    const duelRow = snap.p.find(r => r.id === me.duel.id && !r.d);
    if (duelRow) return duelRow;
  }
  let best = null;
  let bd = maxDist;
  for (const r of hostileRows(snap, me)) {
    if (r.pt === 1) continue;
    if (Array.isArray(r.np) && r.np[3] === 1) continue;
    const d = Math.hypot(r.x - me.x, r.y - me.y);
    if (d < bd) {
      bd = d;
      best = r;
    }
  }
  return best;
}

const beatNearest = ({ w, me, data, snap, mine, tick }) => {
  const foe = targetRow(snap, me, 1500);
  if (!foe) {
    const dir = steer(w, me, me.hx ?? 1200, me.hy ?? 1200);
    return { ...dir, aim: me.face || 0, ad: 200, use: -1, dodge: incomingThreat(snap, me), throw: false };
  }
  const d = dist(me, foe);
  const pTypes = me.types || [];
  const fTypes = rowTypes(data, foe);
  const a = aimAt(me, foe, 1);
  let dir;
  if (d > 150) dir = steer(w, me, foe.x, foe.y);
  else if (d < 90 && !me.duel) dir = steer(w, me, me.x * 2 - foe.x, me.y * 2 - foe.y);
  else dir = { ix: 0, iy: 0 };
  const use = chooseAttack(data, me, pTypes, foe, fTypes, d, 'status-ok');
  return { ...dir, ...a, use, dodge: incomingThreat(snap, me), throw: false };
};

const kiteInput = ({ w, me, data, snap, mine, tick }) => {
  const foe = targetRow(snap, me, 1400);
  if (!foe) return { ix: 0, iy: 0, aim: me.face || 0, ad: 240, use: -1, dodge: incomingThreat(snap, me) };
  const d = dist(me, foe);
  const pTypes = me.types || [];
  const fTypes = rowTypes(data, foe);
  const a = aimAt(me, foe, 1);
  let dir;
  if (d < 220) dir = steer(w, me, me.x * 2 - foe.x, me.y * 2 - foe.y);
  else if (d > 420) dir = steer(w, me, foe.x, foe.y);
  else {
    const side = Math.floor(tick / 75) % 2 ? 1 : -1;
    const ux = foe.x - me.x;
    const uy = foe.y - me.y;
    const L = Math.hypot(ux, uy) || 1;
    dir = steer(w, me, me.x - (uy / L) * 300 * side, me.y + (ux / L) * 300 * side);
  }
  const use = chooseAttack(data, me, pTypes, foe, fTypes, d, 'ranged');
  return { ...dir, ...a, use, dodge: incomingThreat(snap, me), throw: false };
};

const farmInput = ({ w, me, data, snap, tick }) => {
  const foe = targetRow(snap, me, 1400);
  if (!foe) {
    const dir = steer(w, me, me.hx ?? 1200, me.hy ?? 1200);
    return { ...dir, aim: me.face || 0, ad: 240, use: -1, dodge: false };
  }
  const d = dist(me, foe);
  const pTypes = me.types || [];
  const fTypes = rowTypes(data, foe);
  const a = aimAt(me, foe, 1);
  const use = chooseAttack(data, me, pTypes, foe, fTypes, d, 'ranged');
  if (d < 260 || me.hp < me.mh * 0.4) {
    const dir = steer(w, me, me.x * 2 - foe.x, me.y * 2 - foe.y);
    return { ...dir, ...a, use, dodge: false };
  }
  const orb = nearestOrb(w, me);
  if (orb) {
    const dir = steer(w, me, orb.x, orb.y);
    return { ...dir, ...a, use, dodge: false };
  }
  const dir = steer(w, me, (me.hx ?? 1200) + Math.cos(tick / 120) * 500, (me.hy ?? 1200) + Math.sin(tick / 120) * 500);
  return { ...dir, ...a, use, dodge: false };
};

const meleeInput = ({ w, me, data, snap }) => {
  const foe = targetRow(snap, me, 1400);
  if (!foe) return { ix: 0, iy: 0, aim: me.face || 0, ad: 90, use: -1, dodge: false };
  const d = dist(me, foe);
  const pTypes = me.types || [];
  const fTypes = rowTypes(data, foe);
  const a = aimAt(me, foe, 1);
  const dir = steer(w, me, foe.x, foe.y);
  const use = chooseAttack(data, me, pTypes, foe, fTypes, d, 'melee');
  return { ...dir, ...a, use, dodge: false };
};

const duelistInput = ({ w, me, data, snap, mine }) => {
  if (!me.duel) {
    let target = null;
    let bd = 240;
    for (const r of hostileRows(snap, me)) {
      if (r.b) continue;
      const d = Math.hypot(r.x - me.x, r.y - me.y);
      if (d < bd) {
        bd = d;
        target = r;
      }
    }
    if (target) {
      const pTypes = me.types || [];
      const fTypes = rowTypes(data, target);
      const a = aimAt(me, target, 1);
      const use = chooseAttack(data, me, pTypes, target, fTypes, bd, 'ranged');
      return { ix: 0, iy: 0, ...a, use, dodge: incomingThreat(snap, me), throw: true };
    }
    const dir = steer(w, me, me.hx ?? 1200, me.hy ?? 1200);
    return { ...dir, aim: me.face || 0, ad: 200, use: -1, dodge: false, throw: false };
  }
  const partner = snap.p.find(r => r.id === me.duel.id && !r.d);
  if (!partner) return { ix: 0, iy: 0, aim: me.face || 0, ad: 150, use: -1, dodge: false, throw: false };
  const d = dist(me, partner);
  const pTypes = me.types || [];
  const fTypes = rowTypes(data, partner);
  const a = aimAt(me, partner, 1);
  const dir = d < 80 ? steer(w, me, me.x * 2 - partner.x, me.y * 2 - partner.y) : { ix: 0, iy: 0 };
  const use = chooseAttack(data, me, pTypes, partner, fTypes, d, 'ranged');
  return { ...dir, ...a, use, dodge: incomingThreat(snap, me), throw: false };
};

function partySlots(data, me) {
  const moves = Array.isArray(me.moves) ? me.moves : [];
  let aoe = -1;
  let heal = -1;
  const attacks = [];
  for (let i = 0; i < moves.length; i++) {
    const m = data.moves[moves[i]];
    if (!m) continue;
    if (m.k === 'heal' && heal < 0) heal = i;
    if ((m.k === 'aoe' || m.k === 'quake') && aoe < 0 && m.c !== 'status') aoe = i;
    if (m.c !== 'status' && m.p > 0) attacks.push([scoreMove(data, me.types || [], m, rowTypes(data, { sp: me.sp, f: me.form })), i]);
  }
  attacks.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const order = [aoe, heal, attacks[0]?.[1] ?? -1, attacks[1]?.[1] ?? attacks[0]?.[1] ?? -1].filter(i => i >= 0);
  return order;
}

const partyCyclerInput = ctx => {
  const base = beatNearest(ctx);
  if (base.use < 0) return base;
  const slots = partySlots(ctx.data, ctx.me);
  if (!slots.length) return base;
  const slot = slots[Math.floor(ctx.tick / 30) % slots.length];
  if (slot >= 0 && (ctx.me.cd?.[slot] ?? 0) <= 0) return { ...base, use: slot };
  return base;
};

const POLICY_FNS = {
  'beat-nearest': beatNearest,
  kite: kiteInput,
  farm: farmInput,
  melee: meleeInput,
  duelist: duelistInput,
  'party-cycler': partyCyclerInput,
};

// ---------------------------------------------------------------------------
// Metrics tracker
// ---------------------------------------------------------------------------

function newCounters() {
  return {
    ttd: -1,
    ttk: -1,
    timeToFirstLevel: -1,
    casts: 0,
    assistShots: 0,
    assistCasts: 0,
    hits: 0,
    hitsIncoming: 0,
    assistHits: 0,
    ownHits: 0,
    capHits: 0,
    capHitsIncoming: 0,
    slotCounts: [0, 0, 0, 0],
    allCdTicks: 0,
    topSlotTicks: 0,
    ticksTracked: 0,
    meRestored: 0,
    hotRestored: 0,
    benchLoss: 0,
    ownLoss: 0,
    deaths: 0,
    busyTicks: 0,
    paralysisTicks: 0,
    interruptions: 0,
    statusesApplied: 0,
    statusesCleansed: 0,
    kos: 0,
    duelStarts: 0,
    duelWins: 0,
    duelTimeouts: 0,
    duelLeash: 0,
    duelLost: 0,
    duelGone: 0,
    duelInterruptions: 0,
    budgetHits: 0,
    mechanism: {
      assist: 0,
      healCasts: 0,
      duelStarts: 0,
      ko: 0,
      lvl: 0,
      envReactions: 0,
      signatureCasts: 0,
      bondTierUps: 0,
      swaps: 0,
      rolls: 0,
      zonesEnv: 0,
      catchFx: 0,
      feed: 0,
    },
    zoneEnv: new Set(),
  };
}

function makeTracker(me, startExp, startLvl) {
  const c = newCounters();
  let prevStatus = null;
  let prevDead = false;
  let prevSup1 = new Set();
  let prevOwn = new Set();
  const seenSup = new Set();
  const lastMh = new Map();
  let prevMeHp = me.hp;
  let prevPartyHp = Array.isArray(me.party) ? me.party.map(m => m.hp) : [];
  let prevExp = finite(Number.isFinite(me.exp) ? me.exp : 0);
  let expGainTotal = 0;
  let duelPair = null;
  let prevRow = null;

  return {
    get firstLevel() {
      return c.timeToFirstLevel;
    },
    feed(tick, rawFx, snap, mine, w, dt) {
      void dt;
      c.ticksTracked++;
      const row = snap.p.find(r => r.id === me.id) || prevRow;
      if (!row) return;
      const secs = (tick + 1) * dt;
      const meAlive = row.hp > 0 && !row.d;

      // Projectile sets for assist attribution: only this player's own projectiles count.
      const curSup1 = new Set();
      const curOwn = new Set();
      for (const b of snap.pr || []) {
        if (!b || b.o !== me.id) continue;
        if (b.sup === 1) curSup1.add(b.id);
        else curOwn.add(b.id);
      }
      for (const id of curSup1) {
        if (!seenSup.has(id)) {
          seenSup.add(id);
          c.assistShots++;
        }
      }
      const vanishedSup = [...prevSup1].filter(id => !curSup1.has(id)).length;
      prevSup1 = curSup1;
      prevOwn = curOwn;

      let tickHits = 0;
      for (const f of rawFx) {
        if (!f) continue;
        if (f.k === 'dmg' && f.by === me.id && f.v > 0) tickHits++;
      }
      c.assistHits += Math.min(vanishedSup, tickHits);

      // Active swaps and KO step-ins replace the active and reshuffle party slots; never book those as HP deltas.
      // Evolution/level-up keeps the active species identity for EXP purposes and must not be skipped.
      const swapped = rawFx.some(f => f && f.k === 'swap' && f.id === me.id);
      // EXP is cumulative for the active only; skip swap/step-in ticks where the growth curve jumps.
      if (!swapped) {
        const de = finite(mine.exp) - prevExp;
        if (de > 0) expGainTotal += de;
      }
      prevExp = finite(mine.exp);
      const myMhBefore = lastMh.get(me.id) || mine.mh;

      // Tick-level status/HP transitions.
      if (row.s && !prevStatus) c.statusesApplied++;
      if (!row.s && prevStatus) c.statusesCleansed++;
      const nowBusy = row.s === 'sleep' || row.s === 'freeze';
      const wasBusy = prevStatus === 'sleep' || prevStatus === 'freeze';
      if (nowBusy) c.busyTicks++;
      if (nowBusy && !wasBusy) c.interruptions++;
      if (row.s === 'paralysis') c.paralysisTicks++;
      if (prevRow) {
        const wasDead = prevRow.hp <= 0 || prevRow.d === 1;
        if (!wasDead && !meAlive) c.deaths++;
      }
      if (c.timeToFirstLevel < 0 && row.l > startLvl) c.timeToFirstLevel = secs;

      // HP shares (restored, bench loss, own loss); a swap/step-in tick resets the baselines without booking deltas.
      if (!swapped && meAlive) {
        const meDelta = row.hp - prevMeHp;
        if (meDelta > 0) {
          c.meRestored += meDelta;
          if ((mine.hots && mine.hots.length) || (mine.party || []).some(m => (m.ht || 0) > 0)) c.hotRestored += meDelta;
        } else if (meDelta < 0) c.ownLoss += -meDelta;
        const party = Array.isArray(mine.party) ? mine.party : [];
        const inDuel = !!row.dl;
        for (let i = 0; i < party.length; i++) {
          const before = prevPartyHp[i];
          if (!Number.isFinite(before) || inDuel) continue;
          const drop = before - party[i].hp;
          if (drop > 0) c.benchLoss += drop;
        }
      }
      prevMeHp = row.hp;
      prevPartyHp = (mine.party || []).map(m => m.hp);

      // Cooldown coverage + top slot.
      const cd = Array.isArray(mine.cd) ? mine.cd : [];
      if ([0, 1, 2, 3].every(i => (cd[i] ?? 0) > 0)) c.allCdTicks++;
      const moves = Array.isArray(mine.moves) ? mine.moves : [];
      const pk = w.d.pokemon?.[me.form] || { t: me.types || [], s: [0, ...(me.stat || [])] };
      let topSlot = -1;
      let topScore = -Infinity;
      for (let i = 0; i < moves.length; i++) {
        const s = w.moveScore(pk, moves[i]);
        if (s > topScore) {
          topScore = s;
          topSlot = i;
        }
      }
      if (topSlot >= 0 && (cd[topSlot] ?? 0) > 0) c.topSlotTicks++;

      // fx events.
      for (const f of rawFx) {
        if (!f) continue;
        if (f.k === 'ko' && f.by === me.id) {
          c.kos++;
          c.mechanism.ko++;
          if (c.ttd < 0) c.ttd = secs;
        }
        if (f.k === 'catch' && f.id === me.id) {
          c.mechanism.catchFx++;
          c.duelWins++;
          if (c.ttk < 0) c.ttk = secs;
        }
        if (f.k === 'lvl' && f.id === me.id) c.mechanism.lvl++;
        if (f.k === 'assist' && f.id === me.id) {
          c.assistCasts++;
          c.mechanism.assist++;
        }
        if (f.k === 'swap' && f.id === me.id) c.mechanism.swaps++;
        if (f.k === 'roll' && f.id === me.id) c.mechanism.rolls++;
        if (f.k === 'feed') c.mechanism.feed++;
        if (CAST_KINDS.has(f.k) && f.id === me.id) {
          c.casts++;
          if (f.k === 'heal') c.mechanism.healCasts++;
          if (f.sg === 1) c.mechanism.signatureCasts++;
          const idx = moves.indexOf(f.mv);
          if (idx >= 0 && idx < 4) c.slotCounts[idx]++;
        }
        if (f.k === 'txt') {
          if (ENV_TEXTS.has(f.s) && f.id === me.id) c.mechanism.envReactions++;
          if (f.id === me.id && f.s === 'Paralyzed!') c.interruptions++;
          if (f.id === me.id && / became (Friendly|Bonded)!$/.test(f.s || '')) c.mechanism.bondTierUps++;
        }
        if (f.k === 'duel' && f.by === me.id) {
          c.duelStarts++;
          c.mechanism.duelStarts++;
          duelPair = { a: f.a ?? f.by, w: f.to ?? f.w ?? f.other };
        }
        if (f.k === 'dmg') {
          if (f.v > 0) {
            if (f.by === me.id) {
              c.hits++;
              const targetRow = snap.p.find(r => r.id === f.id);
              const mh = lastMh.get(f.id) || targetRow?.mh || 0;
              if (mh > 0 && f.v >= Math.ceil(mh * 0.35)) c.capHits++;
            }
            if (f.id === me.id) {
              c.hitsIncoming++;
              if (myMhBefore > 0 && f.v >= Math.ceil(myMhBefore * 0.35)) c.capHitsIncoming++;
            }
          }
          if (duelPair && (f.id === duelPair.a || f.id === duelPair.w) && f.by !== duelPair.a && f.by !== duelPair.w) c.duelInterruptions++;
        }
        if (f.k === 'duelEnd') {
          const key = DUEL_END[f.s];
          if (key) {
            if (f.id === me.id || f.by === me.id || duelPair) c[`duel${key[0].toUpperCase()}${key.slice(1)}`]++;
            if (f.id === me.id || f.by === me.id) duelPair = null;
          }
        }
        if (f.k === 'catch' && f.id === me.id) duelPair = null;
      }
      for (const z of snap.z || []) if (z && z.env) c.zoneEnv.add(z.id);
      // Live entity counts against the simulation budgets.
      if (w.proj.length >= BUDGET.proj || w.zones.length >= BUDGET.zone || w.strikes.length >= BUDGET.strike) c.budgetHits++;
      for (const r of snap.p) if (r && Number.isFinite(r.mh)) lastMh.set(r.id, r.mh);
      prevStatus = row.s || null;
      prevRow = row;
    },
    finish(opts) {
      const { ticks, tickCapHit, endRow, endMine, expStart, lvlStart, dt } = opts;
      const n = Math.max(1, c.ticksTracked);
      const entropy = (() => {
        const total = c.slotCounts.reduce((a, b) => a + b, 0);
        if (!total) return 0;
        let h = 0;
        for (const v of c.slotCounts) {
          if (!v) continue;
          const p = v / total;
          h -= p * Math.log2(p);
        }
        return h;
      })();
      const slotsUsed = c.slotCounts.filter(v => v > 0).length;
      const ownHits = Math.max(0, c.hits - c.assistHits);
      const hitRate = c.casts > 0 ? c.hits / c.casts : 0;
      const hitRateWithAssist = c.casts + c.assistShots > 0 ? c.hits / (c.casts + c.assistShots) : 0;
      const hitRateWithoutAssist = c.casts > 0 ? ownHits / c.casts : 0;
      const partnerShare = clamp01(c.assistHits / Math.max(1, c.hits));
      const benchBlastShare = clamp01(c.benchLoss / (c.benchLoss + c.ownLoss + 1e-9));
      const hotShare = clamp01(c.hotRestored / (c.meRestored + 1e-9));
      const expEnd = finite(endMine?.exp);
      const lvlEnd = finite(endRow?.l);
      const seconds = Math.max(1e-9, ticks * dt);
      return {
        scenario: opts.scenario,
        seed: opts.seed,
        dt: round6(dt),
        ticks,
        ttd: round6(c.ttd),
        ttk: round6(c.ttk),
        timeToFirstLevel: round6(c.timeToFirstLevel),
        casts: c.casts,
        assistShots: c.assistShots,
        assistCasts: c.assistCasts,
        hits: c.hits,
        hitsIncoming: c.hitsIncoming,
        assistHits: c.assistHits,
        ownHits,
        hitRate: round6(hitRate),
        hitRateWithAssist: round6(hitRateWithAssist),
        hitRateWithoutAssist: round6(hitRateWithoutAssist),
        capShare: c.hits > 0 ? round6(c.capHits / c.hits) : 0,
        capShareIncoming: c.hitsIncoming > 0 ? round6(c.capHitsIncoming / c.hitsIncoming) : 0,
        slotEntropy: round6(entropy),
        slotsUsed,
        allCdShare: round6(c.allCdTicks / n),
        topSlotShare: round6(c.topSlotTicks / n),
        partnerShare: round6(partnerShare),
        benchBlastShare: round6(benchBlastShare),
        hotShare: round6(hotShare),
        hpLeft: round6(endMine?.mh > 0 ? clamp01(finite(endRow?.hp) / endMine.mh) : 0),
        deaths: c.deaths,
        busyFraction: round6(c.busyTicks / n),
        paralysisTicks: c.paralysisTicks,
        interruptions: c.interruptions,
        statusesApplied: c.statusesApplied,
        statusesCleansed: c.statusesCleansed,
        expStart: round6(expStart),
        expEnd: round6(expEnd),
        lvlStart,
        lvlEnd,
        expRate: round6(expGainTotal / seconds),
        kos: c.kos,
        duels: {
          starts: c.duelStarts,
          wins: c.duelWins,
          timeouts: c.duelTimeouts,
          leash: c.duelLeash,
          lost: c.duelLost,
          gone: c.duelGone,
          interruptions: c.duelInterruptions,
        },
        mechanism: { ...c.mechanism, zonesEnv: c.zoneEnv.size },
        budgetHits: c.budgetHits,
        tickCapHit: !!tickCapHit,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// World setup helpers
// ---------------------------------------------------------------------------

function clearSpot(w, p, x, y, r0, r1) {
  for (let r = r0; r <= r1; r += 32) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const sx = x + Math.cos(a) * r;
      const sy = y + Math.sin(a) * r;
      if (!w.solid(p, sx, sy)) return [Math.round(sx), Math.round(sy)];
    }
  }
  return [x, y];
}

function arena(w, left, right) {
  const [ax, ay] = clearSpot(w, left, 1200, 1200, 0, 1600);
  let bx = ax;
  let by = ay;
  for (let r = 260; r <= 520; r += 32) {
    let found = false;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const sx = ax + Math.cos(a) * r;
      const sy = ay + Math.sin(a) * r;
      if (!w.solid(right, sx, sy)) {
        bx = Math.round(sx);
        by = Math.round(sy);
        found = true;
        break;
      }
    }
    if (found) break;
  }
  return [
    [ax, ay],
    [bx, by],
  ];
}

const pickBench = (starters, sp, k) => {
  const n = starters.length;
  for (let i = 1; i <= n; i++) {
    const cand = starters[(starters.indexOf(sp) + i * 3 + k) % n];
    if (cand && cand !== sp) return cand;
  }
  return sp;
};

// The party scenario prefers an active with a real heal move at L20 so heal-over-time can fire; cached per dataset.
const healStarterCache = new WeakMap();
function partyActive(w, starters, data) {
  if (healStarterCache.has(data)) return healStarterCache.get(data);
  let chosen = starters[0];
  for (const cand of starters) {
    const mon = w.makeMon(cand, 20, { iv: [16, 16, 16, 16, 16, 16], nat: 0 });
    const ms = Array.isArray(mon.moves) ? mon.moves : [];
    if (ms.some(mv => data.moves[mv] && data.moves[mv].k === 'heal')) {
      chosen = cand;
      break;
    }
  }
  healStarterCache.set(data, chosen);
  return chosen;
}

// ---------------------------------------------------------------------------
// Scenario drivers
// ---------------------------------------------------------------------------

function runSingle(data, { seed, dt, ticks, scenario, setup, stopWhen }) {
  // BR-WORLDEVENTS: scripted metrics run with world events off so scenario comparisons stay isolated.
  const w = new World(data, { seed, wilds: 0, events: false, story: false, mapFeatures: false });
  // All feature modules stay inert in scripted baseline scenarios so metrics match the pre-feature baseline.
  w.featureState = {
    inited: new Set(),
    off: new Set([
      'ability-link', 'activity-exchange', 'arena-grammar', 'arena-league', 'assist-link', 'battle-props',
      'biome-native', 'bond-gifts', 'camp-blueprints', 'camp-gauntlet', 'chunk-lairs', 'club-emblems',
      'collection-gallery', 'courier-tales', 'crew-link', 'field-journal', 'fight-rhythm', 'juice-pack',
      'learnset-audit', 'lure-module', 'milestone-titles', 'photo-safari', 'pickup-pulse', 'sky-omens',
      'starter-trial', 'sustain-aura', 'terrain-react', 'tile-motion', 'trade-offers', 'trait-field',
      'type-aptitude', 'wanderer-codex', 'weather-fronts', 'world-goals',
    ]),
  };
  const prepared = setup(w) || {};
  // Setup fx (challenge/feed/boss spawn lines) belong to world construction, not to tick 1 of the scenario.
  w.flush();
  const me = prepared.me;
  // Measure fights from tick 1: the player's spawn shield would otherwise nullify the opening seconds.
  if (me) me.prot = 0;
  const policy = prepared.policy || beatNearest;
  let snap = w.snapshot();
  let mine = w.mine(me);
  const expStart = finite(mine.exp);
  const lvlStart = finite(snap.p.find(r => r.id === me.id)?.l) || finite(me.lvl);
  const tracker = makeTracker(me, expStart, lvlStart);
  let resolved = false;
  let ran = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const input = policy({ w, me, data, snap, mine, tick, ctx: prepared.ctx });
    w.setInput(me, input);
    w.tick(dt);
    ran = tick + 1;
    const rawFx = w.fx.slice();
    snap = w.snapshot();
    mine = w.mine(me);
    const endRow = snap.p.find(r => r.id === me.id);
    tracker.feed(tick, rawFx, snap, mine, w, dt);
    w.flush();
    if (stopWhen) {
      const r = stopWhen({ tick, w, me, snap, mine, row: endRow, rawFx, ran, ctx: prepared.ctx });
      if (r) {
        resolved = true;
        break;
      }
    }
    if (me.dead && scenario !== 'duel' && scenario !== 'multi') break;
  }
  const finalSnap = w.snapshot();
  const finalMine = w.mine(me);
  const endRow = finalSnap.p.find(r => r.id === me.id) || { hp: 0, l: lvlStart };
  const metrics = tracker.finish({
    scenario,
    seed,
    ticks: ran,
    dt,
    tickCapHit: !resolved && ran >= ticks,
    endRow,
    endMine: finalMine,
    expStart,
    lvlStart,
  });
  if (prepared.extra) Object.assign(metrics, prepared.extra);
  return metrics;
}

function runSolo(data, opts) {
  const { seed, dt, ticks } = opts;
  const sp = data.species?.[opts.starter] ? opts.starter : undefined;
  if (!sp) throw new Error(`unknown starter: ${opts.starter}`);
  return runSingle(data, {
    seed: scenarioSeed(seed, 0),
    dt,
    ticks,
    scenario: 'solo',
    setup(w) {
      w.players.clear();
      w.wildTarget = 45;
      const me = w.addPlayer('me', sp, { lvl: 5 });
      const [ax, ay] = clearSpot(w, me, 1200, 1200, 0, 1600);
      w.place(me, sp, sp, 5, ax, ay);
      return { me };
    },
  });
}

function runStarterSample(data, opts) {
  const probeW = new World(data, { seed: opts.seed >>> 0, wilds: 0, events: false, story: false, mapFeatures: false });
  const list = (probeW.starters && probeW.starters.length ? probeW.starters : Object.keys(data.species || {})).slice();
  const max = opts.maxStarters || 24;
  const indexes = [];
  if (opts.allStarters) {
    for (let i = 0; i < list.length; i++) indexes.push(i);
  } else {
    const n = Math.min(max, list.length);
    for (let i = 0; i < n; i++) indexes.push(Math.floor((i * list.length) / n));
  }
  let under4 = 0;
  let oneMove = 0;
  let setTotal = 0;
  let zeroDmg = 0;
  let offType = 0;
  const ttds = [];
  let hits = 0;
  let casts = 0;
  let entropy = 0;
  let expRate = 0;
  let runs = 0;
  for (let k = 0; k < indexes.length; k++) {
    const sp = list[indexes[k]];
    if (!data.species?.[sp] && !data.pokemon?.[sp]) continue;
    const subSeed = scenarioSeed(scenarioSeed(opts.seed, 1), k);
    let rowStats = null;
    const metrics = runSingle(data, {
      seed: subSeed,
      dt: opts.dt,
      ticks: opts.ticks,
      scenario: 'starter',
      setup(w) {
        w.players.clear();
        const me = w.addPlayer('me', sp, { lvl: 5 });
        const [ax, ay] = clearSpot(w, me, 1200, 1200, 0, 1600);
        w.place(me, sp, sp, 5, ax, ay);
        const set = Array.isArray(me.moves) ? me.moves : [];
        const own = rowTypes(data, { sp, f: me.form });
        rowStats = {
          len: set.length,
          zeroDmg: !set.some(mv => data.moves[mv] && data.moves[mv].c !== 'status' && data.moves[mv].p > 0),
          offType: set.some(mv => !data.moves[mv] || !own.includes(data.moves[mv].t)),
        };
        const wildSp = pickBench(list, sp, k);
        const wx = ax + (k % 2 ? -200 : 200);
        const [sx, sy] = clearSpot(w, me, wx, ay, 0, 600);
        const wild = w.addPlayer('', wildSp, { wild: true, lvl: 5, at: [sx, sy] });
        wild.prot = 0;
        return { me };
      },
    });
    runs++;
    if (rowStats) {
      setTotal += rowStats.len;
      if (rowStats.len < 4) under4++;
      if (rowStats.len <= 1) oneMove++;
      if (rowStats.zeroDmg) zeroDmg++;
      if (rowStats.offType) offType++;
    }
    if (metrics.ttd >= 0) ttds.push(metrics.ttd);
    hits += metrics.hits;
    casts += metrics.casts;
    entropy += metrics.slotEntropy;
    expRate += metrics.expRate;
  }
  ttds.sort((a, b) => a - b);
  const medianTtd = ttds.length ? (ttds.length % 2 ? ttds[(ttds.length - 1) / 2] : (ttds[ttds.length / 2 - 1] + ttds[ttds.length / 2]) / 2) : -1;
  return {
    scenario: 'starter',
    seed: opts.seed >>> 0,
    dt: round6(opts.dt),
    sampled: runs,
    totalStarters: list.length,
    allStarters: !!opts.allStarters,
    under4,
    oneMove,
    avgSet: round6(runs ? setTotal / runs : 0),
    zeroDmg,
    offType,
    medianTtd: round6(medianTtd),
    hitRate: round6(casts > 0 ? hits / casts : 0),
    slotEntropy: round6(runs ? entropy / runs : 0),
    expRate: round6(runs ? expRate / runs : 0),
  };
}

function makeBenchMon(w, sp, lvl, k) {
  return w.makeMon(sp, lvl, { iv: [16, 16, 16, 16, 16, 16], nat: k % 25 });
}

function runMulti(data, opts) {
  const { seed, dt, ticks } = opts;
  return runSingle(data, {
    seed: scenarioSeed(seed, 2),
    dt,
    ticks,
    scenario: 'multi',
    setup(w) {
      w.players.clear();
      const starters = w.starters;
      const sp = starters[0];
      const me = w.addPlayer('me', sp, { lvl: 20 });
      const foe = w.addPlayer('foe', starters[Math.min(3, starters.length - 1)], { bot: true, lvl: 20 });
      const [[ax, ay], [bx, by]] = arena(w, me, foe);
      w.place(me, sp, sp, 20, ax, ay);
      w.place(foe, foe.pref, foe.pref, 20, bx, by);
      foe.prot = 0;
      for (let k = 0; k < 2; k++) {
        w.giveMon(me, makeBenchMon(w, pickBench(starters, sp, k), 20, k));
        w.giveMon(foe, makeBenchMon(w, pickBench(starters, foe.pref, k), 20, k));
      }
      return { me, ctx: { foe: foe.id } };
    },
    stopWhen({ snap, me, ctx }) {
      const alive = id => {
        const row = snap.p.find(r => r.id === id);
        if (!row) return false;
        return row.hp > 0 || (row.pf || []).some(p => !p[2]);
      };
      return !alive(me.id) || !alive(ctx.foe);
    },
  });
}

function runParty(data, opts) {
  const { seed, dt, ticks } = opts;
  return runSingle(data, {
    seed: scenarioSeed(seed, 3),
    dt,
    ticks,
    scenario: 'party',
    setup(w) {
      w.players.clear();
      const starters = w.starters;
      const sp = partyActive(w, starters, data);
      const me = w.addPlayer('me', sp, { lvl: 20 });
      const [ax, ay] = clearSpot(w, me, 1200, 1200, 0, 1600);
      w.place(me, sp, sp, 20, ax, ay);
      for (let k = 0; k < 2; k++) w.giveMon(me, makeBenchMon(w, pickBench(starters, sp, k), 20, k));
      const wildSp = starters[Math.min(2, starters.length - 1)];
      for (let k = 0; k < 2; k++) {
        const a = k ? Math.PI : 0;
        const [sx, sy] = clearSpot(w, me, ax + Math.cos(a) * 170, ay + Math.sin(a) * 170, 0, 400);
        const wild = w.addPlayer('', wildSp, { wild: true, lvl: 25, at: [sx, sy] });
        wild.prot = 0;
      }
      return { me, policy: partyCyclerInput };
    },
  });
}

function runLeader(data, opts) {
  const { seed, dt, ticks } = opts;
  return runSingle(data, {
    seed: scenarioSeed(seed, 4),
    dt,
    ticks,
    scenario: 'leader',
    setup(w) {
      const sp = w.starters[0];
      const me = w.addPlayer('me', sp, { lvl: 20 });
      const leaders = [...w.players.values()].filter(p => p.npc?.kind === 'gym' && Array.isArray(p.home));
      if (!leaders.length) return { me, ctx: { noLeader: true } };
      const L = leaders.sort((a, b) => a.npc.region - b.npc.region || a.npc.idx - b.npc.idx)[0];
      const [px, py] = clearSpot(w, me, L.home[0] + 90, L.home[1], 0, 240);
      w.place(me, sp, sp, 20, px, py);
      w.challenge(me, L.id, 0);
      return { me, ctx: { leader: L.id } };
    },
    stopWhen({ snap, me, row, ctx }) {
      if (!row || row.hp <= 0) return true;
      if (!ctx.leader) return true;
      const L = snap.p.find(r => r.id === ctx.leader);
      return !L || L.d === 1 || (Array.isArray(L.np) && L.np[3] === 1) || (L.hp <= 0 && !(L.pf || []).some(p => !p[2]));
    },
  });
}

function runBoss(data, opts) {
  const { seed, dt, ticks } = opts;
  return runSingle(data, {
    seed: scenarioSeed(seed, 5),
    dt,
    ticks,
    scenario: 'boss',
    setup(w) {
      w.players.clear();
      const sp = w.starters[0];
      const me = w.addPlayer('me', sp, { lvl: 20 });
      const [ax, ay] = clearSpot(w, me, 1200, 1200, 0, 1600);
      w.place(me, sp, sp, 20, ax, ay);
      let boss = null;
      if (Array.isArray(w.legends) && w.legends.length) {
        boss = w.spawnWild(true);
        boss.x = boss.hx = ax + 320;
        boss.y = boss.hy = ay;
      }
      // BR-FUN-FS: report boss telemetry alongside the standard metrics (all zero on fixture data without legends).
      const extra = { bossTelegraphs: 0, bossPhase: 0 };
      return { me, ctx: { boss: boss?.id ?? 0, extra }, extra };
    },
    stopWhen({ snap, w, row, rawFx, ctx }) {
      // Count each boss wind-up warning once and the highest phase reached before either side resolves.
      for (const f of rawFx || []) if (f && f.k === 'txt' && typeof f.s === 'string' && f.s.includes('winding up a ')) ctx.extra.bossTelegraphs++;
      const b = ctx.boss ? w.players.get(ctx.boss) : null;
      if (b && Number.isFinite(b.bossPh)) ctx.extra.bossPhase = Math.max(ctx.extra.bossPhase, b.bossPh | 0);
      if (!row || row.hp <= 0) return true;
      if (!ctx.boss) return true;
      const bossRow = snap.p.find(r => r.id === ctx.boss);
      return !bossRow || bossRow.d === 1 || bossRow.hp <= 0;
    },
  });
}

function runDuel(data, opts) {
  const { seed, dt, ticks } = opts;
  return runSingle(data, {
    seed: scenarioSeed(seed, 6),
    dt,
    ticks,
    scenario: 'duel',
    setup(w) {
      w.players.clear();
      const starters = w.starters;
      const sp = starters[0];
      const me = w.addPlayer('me', sp, { lvl: 20 });
      const [ax, ay] = clearSpot(w, me, 1200, 1200, 0, 1600);
      w.place(me, sp, sp, 20, ax, ay);
      const wildSp = pickBench(starters, sp, 2);
      const [sx, sy] = clearSpot(w, me, ax + 140, ay, 0, 400);
      const wild = w.addPlayer('', wildSp, { wild: true, lvl: 20, at: [sx, sy] });
      wild.prot = 0;
      return { me, policy: duelistInput, ctx: { wild: wild.id } };
    },
    stopWhen({ me, snap, row }) {
      if (!row || row.hp <= 0) return true;
      // A catch removes the wild; an ended duel (timeout/leash/lost/gone) clears me.duel after starting.
      if (me.started !== true && me.duel) me.started = true;
      if (me.started && !me.duel) return true;
      return false;
    },
  });
}

const RUNNERS = {
  solo: runSolo,
  starter: runStarterSample,
  multi: runMulti,
  party: runParty,
  leader: runLeader,
  boss: runBoss,
  duel: runDuel,
};

/** Run one scenario by name; returns its metrics object. */
export function runScenario(data, name, opts = {}) {
  if (!Object.hasOwn(RUNNERS, name)) throw new Error(`unknown scenario: ${name}`);
  const seed = Number.isFinite(opts.seed) ? opts.seed >>> 0 : DEFAULT_SEED;
  const dt = Number.isFinite(opts.dt) && opts.dt > 0 ? opts.dt : DT;
  const baseTicks = opts.ticks > 0 ? opts.ticks : SCENARIOS[name].ticks;
  const merged = { seed, dt, ticks: baseTicks, starter: opts.starter || 'charmander', maxStarters: opts.maxStarters || 24, allStarters: !!opts.allStarters };
  return RUNNERS[name](data, merged);
}

/** Run every scenario (fixed order) and return { seed, dt, scenarios, digest }. */
export function runAll(data, opts = {}) {
  const seed = Number.isFinite(opts.seed) ? opts.seed >>> 0 : DEFAULT_SEED;
  const dt = Number.isFinite(opts.dt) && opts.dt > 0 ? opts.dt : DT;
  const scenarios = {};
  for (const name of SCENARIO_NAMES) scenarios[name] = runScenario(data, name, { ...opts, seed, dt });
  return { seed, dt, scenarios, digest: digest({ seed, dt, scenarios }) };
}

// ---------------------------------------------------------------------------
// Markdown report
// ---------------------------------------------------------------------------

const fmt = v => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v));

export function renderMarkdown(report, opts = {}) {
  const lines = [];
  lines.push('# Playtest report');
  lines.push('');
  lines.push(`Generated by \`node tools/playtest.mjs --scenario ${opts.scenario || 'all'} --seed ${report.seed} --dt ${fmt(report.dt)}\` on 2026-12-19.`);
  lines.push('');
  lines.push('Diagnostics only: these metrics describe how the current simulation feels in scripted scenarios. Use them to compare before/after digests at the same seed and dt, not as targets.');
  lines.push('');
  lines.push(`Digest: \`${report.digest}\``);
  lines.push('');
  lines.push('## Scenario results');
  lines.push('');
  for (const name of SCENARIO_NAMES) {
    const m = report.scenarios?.[name];
    if (!m) continue;
    lines.push(`### ${name}`);
    lines.push('');
    lines.push(SCENARIOS[name].blurb);
    lines.push('');
    lines.push('| metric | value |');
    lines.push('| --- | --- |');
    if (name === 'starter') {
      for (const k of ['sampled', 'totalStarters', 'allStarters', 'under4', 'oneMove', 'avgSet', 'zeroDmg', 'offType', 'medianTtd', 'hitRate', 'slotEntropy', 'expRate'])
        lines.push(`| ${k} | ${fmt(m[k])} |`);
    } else {
      const flat = (obj, prefix = '') => {
        for (const [k, v] of Object.entries(obj || {})) {
          if (k === 'scenario' || k === 'seed' || k === 'dt' || k === 'ticks') continue;
          if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, `${prefix}${k}.`);
          else lines.push(`| ${prefix}${k} | ${fmt(v)} |`);
        }
      };
      flat(m);
    }
    lines.push('');
  }
  lines.push('## Scenario dictionary');
  lines.push('');
  for (const name of SCENARIO_NAMES) {
    const s = SCENARIOS[name];
    lines.push(`- **${name}** (${s.ticks} ticks at dt 0.05 = ${(s.ticks * 0.05).toFixed(0)} s): ${s.blurb}`);
  }
  lines.push(
    '- **Policies**: `beat-nearest` closes on the nearest living wild/bot or duel partner and fires the best ready move (dodging predicted shots); `kite` holds 240-420 px; `farm` races orbs; `melee` closes to contact; `duelist` triggers a catch duel on a wild within 240 px and fights the partner; `party-cycler` cycles the best AOE, heal and attack slots.',
  );
  lines.push('- **Seeds**: each scenario uses `(baseSeed ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0`; starter sub-runs use `scenarioSeed(scenarioSeed(seed, 1), k)`.');
  lines.push('- **Data**: `--data` defaults to `data/game.json` and falls back to `test/fixtures/game.fixture.json` only when the default file is absent.');
  lines.push('');
  lines.push('## How to read the numbers');
  lines.push('');
  lines.push('- `ttd` / `ttk` are seconds to first own KO / first catch (`-1` if it never happens).');
  lines.push(
    '- `hitRate` is damage events per own cast (multi-projectile volleys and assist hits included); `hitRateWithoutAssist` drops assist hits (`(hits - assistHits) / casts`); `partnerShare` is `assistHits / hits`.',
  );
  lines.push('- `capShare` / `capShareIncoming` show how often a hit reaches the 35% max-HP per-hit cap (target max HP read from the current or last snapshot for the target).');
  lines.push('- `slotEntropy` (0..2 bits) and `slotsUsed` show move variety; `allCdShare` / `topSlotShare` show dead time (the top slot is scored with the same `moveScore` data the game uses).');
  lines.push(
    '- `partnerShare`, `benchBlastShare` and `hotShare` measure bench partner assists, friendly AOE collateral and heal-over-time share; swap/step-in ticks are excluded from the HP-share baselines.',
  );
  lines.push(
    '- `expRate` accumulates positive EXP deltas on ticks without an active swap, so step-ins across growth curves do not inflate it; `duels.*` splits catch-duel outcomes; `interruptions` counts lost turns (sleep/freeze/paralysis) and `duels.interruptions` watches for third-party duel hits (0 by isolation).',
  );
  lines.push('- `mechanism.*` counts the landed mechanics firing (assist, heals, signature casts, env reactions, bond tier-ups, rolls, zones, etc.).');
  lines.push('- `bossTelegraphs` and `bossPhase` in the boss scenario count wind-up warnings and the highest boss phase reached (0 above 60% HP, 1 at or below 60%, 2 at or below 30%).');
  lines.push('- `tickCapHit` is true when the run stopped at its tick limit without the scenario resolving.');
  lines.push('');
  lines.push('## Commands');
  lines.push('');
  lines.push('```');
  lines.push('node tools/playtest.mjs --scenario all --seed 20261219 --json');
  lines.push('node tools/playtest.mjs --scenario starter --all-starters --seed 20261219 --json');
  lines.push('node tools/playtest.mjs --scenario all --seed 20261219 --md docs/PLAYTEST.md');
  lines.push('node --test test/playtest.test.mjs');
  lines.push('```');
  lines.push('');
  lines.push('`--dt` defaults to 0.05 (the LAN tick rate); pass `--dt 0.03333333333333333` to compare with `tools/tournament.mjs`. Never compare absolute numbers across different dt values.');
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function loadData(dataPath, explicit) {
  const full = path.resolve(dataPath);
  if (fs.existsSync(full)) return JSON.parse(fs.readFileSync(full, 'utf8'));
  if (explicit) throw new Error(`data file not found: ${dataPath}`);
  return JSON.parse(fs.readFileSync(path.resolve('test/fixtures/game.fixture.json'), 'utf8'));
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const explicitData = process.argv.slice(2).some(a => a === '--data' || a.startsWith('--data='));
    const data = loadData(opts.data, explicitData);
    let report;
    if (opts.scenario === 'all') report = runAll(data, opts);
    else {
      const m = runScenario(data, opts.scenario, opts);
      report = { seed: opts.seed, dt: opts.dt, scenarios: { [opts.scenario]: m }, digest: digest({ seed: opts.seed, dt: opts.dt, scenarios: { [opts.scenario]: m } }) };
    }
    if (opts.md) {
      const out = path.resolve(opts.md);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, renderMarkdown(report, opts), 'utf8');
    }
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ...report, digest: report.digest }) + '\n');
    } else {
      console.log(`playtest seed ${report.seed} dt ${fmt(report.dt)} scenario ${opts.scenario}`);
      for (const [name, m] of Object.entries(report.scenarios)) {
        if (name === 'starter')
          console.log(
            `  starter: sampled ${m.sampled}/${m.totalStarters} under4 ${m.under4} oneMove ${m.oneMove} avgSet ${fmt(m.avgSet)} medianTtd ${fmt(m.medianTtd)} hitRate ${fmt(m.hitRate)} expRate ${fmt(m.expRate)}`,
          );
        else
          console.log(
            `  ${name}: ttd ${fmt(m.ttd)} hits ${m.hits}/${m.casts} capShare ${fmt(m.capShare)} slotEntropy ${fmt(m.slotEntropy)} partnerShare ${fmt(m.partnerShare)} expRate ${fmt(m.expRate)} hpLeft ${fmt(m.hpLeft)}`,
          );
      }
      console.log(`digest: ${report.digest}`);
      if (opts.md) console.log(`wrote:  ${opts.md}`);
    }
  } catch (err) {
    console.error(err && err.message ? err.message : String(err));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
