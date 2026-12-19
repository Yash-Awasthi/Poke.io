// Trait field sparks (BR-PERSONALITY S2): traits the player actively raises in the field.
//
// Feature state lives in a module-level WeakMap keyed by `world`; nothing is stored on `world`.
// Every hook tolerates the registry smoke fake (`{ id: 9999, x: 0, y: 0, dead: false, bot: true }`) and
// never throws: player hooks resolve the real player and bail when the passed object is not that player,
// a bot, a wild, an NPC or dead. Deterministic: zero RNG draws, no clock, no DOM, no I/O.
import { TRAITS, traitInfo } from '../personality.js';

const SPARK_MAX = 30;
const BOND_CROSS = 10;
const MASTER_CROSS = 30;
const BOND_GIFT = 2;
const MASTER_BOND = 3;
const TIMID_HURT = 0.4;
const TIMID_STEP = 160;
const MOVE_MAX = 300;
const CALM_SPEED = 25;
const CALM_CLEAR = 400;
const CALM_STEP = 8;
const KIND_RADIUS = 260;
const EVENT_CD = 2;
const CLEAN_EVERY = 4;
const SNAP_CAP = 16;
const ORB_DX = 30;

const TF_TXT = Object.freeze({
  spark: n => `${n} spark: 10/30, bond +2!`,
  master: n => `${n} trait mastered!`,
  inspect: (n, v, m) => `Active trait: ${n} sparks ${v}/30, mastered: ${m}.`,
  none: 'No active trait.',
});

const DEED_TRAIT = Object.freeze({
  pick: 'curious',
  ko: 'aggressive',
  disc: 'protective',
  relic: 'protective',
  lvl: 'bold',
});

const S = new WeakMap();

// Per-world state: `rows` maps player id -> progress row, `cleanT` paces the seen-set sweep.
// Returns null for a non-object argument instead of initialising anything.
function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map(), cleanT: 0 };
    S.set(world, st);
  }
  return st;
}

function zeroSparks() {
  const o = {};
  for (const t of TRAITS) o[t] = 0;
  return o;
}

function zeroMastered() {
  const o = {};
  for (const t of TRAITS) o[t] = false;
  return o;
}

// Build a fresh per-player row seeded from the player's current position so the first move delta is small.
function freshRow(p) {
  const x = Number.isFinite(p.x) ? p.x : 0;
  const y = Number.isFinite(p.y) ? p.y : 0;
  return {
    sparks: zeroSparks(),
    mastered: zeroMastered(),
    seen: new Set(),
    lx: x,
    ly: y,
    timidDist: 0,
    calmT: 0,
    pickT: -EVENT_CD,
    relicT: -EVENT_CD,
    bondAt10: false,
    bondAt30: false,
  };
}

function rowOf(st, p) {
  let row = st.rows.get(p.id);
  if (!row) {
    row = freshRow(p);
    st.rows.set(p.id, row);
  }
  return row;
}

// Validate the active trait string against the frozen TRAITS order; anything else counts as no trait.
function traitOf(p) {
  const t = p && p.tr;
  return typeof t === 'string' && TRAITS.includes(t) ? t : null;
}

// Resolve an event target to a real human player still registered under its own id.
function livePlayer(world, p) {
  if (!p || typeof p !== 'object') return null;
  if (p.wild || p.npc || p.bot || p.dead) return null;
  if (!world || !world.players || world.players.get(p.id) !== p) return null;
  return p;
}

function pushFx(world, fx) {
  if (world && Array.isArray(world.fx)) world.fx.push(fx);
}

// Shared threshold helper: add up to n sparks (clamped at 30) and fire the 10 / 30 milestones.
// At 10 sparks the bond rises by 2 once per player row; at 30 the trait is marked mastered, the bond
// rises by 3 and a Rare Candy orb is dropped 30 px to the right of the player.
function credit(world, p, row, trait, n) {
  if (!trait || !row || !Number.isFinite(n) || n <= 0) return;
  const before = row.sparks[trait] || 0;
  const after = Math.min(SPARK_MAX, before + Math.floor(n));
  if (after <= before) return;
  row.sparks[trait] = after;
  const info = traitInfo(trait);
  if (after >= BOND_CROSS && !row.bondAt10) {
    row.bondAt10 = true;
    if (typeof world.gainBond === 'function') world.gainBond(p, BOND_GIFT);
    pushFx(world, { k: 'txt', id: p.id, s: TF_TXT.spark(info.n) });
  }
  if (after >= MASTER_CROSS && !row.mastered[trait]) {
    row.mastered[trait] = true;
    row.bondAt30 = true;
    if (typeof world.gainBond === 'function') world.gainBond(p, MASTER_BOND);
    pushFx(world, { k: 'txt', id: p.id, s: TF_TXT.master(info.n) });
    if (typeof world.spawnOrb === 'function') {
      const px = Number.isFinite(p.x) ? Math.round(p.x) : 0;
      const py = Number.isFinite(p.y) ? Math.round(p.y) : 0;
      world.spawnOrb('rare-candy', px + ORB_DX, py);
    }
  }
}

// Relic fx text counts as a find when it announces an uncovered relic or starts with find/found.
function isFindText(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim().toLowerCase();
  return t.startsWith('found') || t.startsWith('find') || t.includes('uncovered') || t.includes('was found');
}

function init(world) {}

// Clear `seen` ids (and rows of departed players) every few seconds so the kindred set never grows unbounded.
function tick(world, dt) {
  const st = stateOf(world);
  if (!st || !world.players) return;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  st.cleanT += step;
  if (st.cleanT < CLEAN_EVERY) return;
  st.cleanT = 0;
  for (const [pid, row] of st.rows) {
    if (!world.players.has(pid)) {
      st.rows.delete(pid);
      continue;
    }
    for (const id of row.seen) if (!world.players.has(id)) row.seen.delete(id);
  }
}

// A hurt Timid mon earns one spark per 160 px travelled in short steps; long jumps (> 300 px) are ignored.
// Also advances the last-position anchor for every active player each tick.
function trackTimid(world, me, row, trait, x, y) {
  const d = Math.hypot(x - row.lx, y - row.ly);
  if (d <= MOVE_MAX && trait === 'timid' && me.mh > 0 && me.hp < me.mh * TIMID_HURT) {
    row.timidDist += d;
    while (row.timidDist >= TIMID_STEP) {
      row.timidDist -= TIMID_STEP;
      credit(world, me, row, 'timid', 1);
    }
  }
  row.lx = x;
  row.ly = y;
}

// True when any living wild lies strictly within `radius` of (x, y).
function wildNear(world, x, y, radius) {
  for (const q of world.players.values()) {
    if (!q || !q.wild || q.dead) continue;
    const qx = Number.isFinite(q.x) ? q.x : 0;
    const qy = Number.isFinite(q.y) ? q.y : 0;
    if (Math.hypot(qx - x, qy - y) < radius) return true;
  }
  return false;
}

// A Calm mon earns one spark per 8 s spent nearly still with no living wild within 400 px.
function trackCalm(world, me, row, trait, step, x, y) {
  if (!(step > 0) || trait !== 'calm') return;
  const vx = Number.isFinite(me.vx) ? me.vx : 0;
  const vy = Number.isFinite(me.vy) ? me.vy : 0;
  if (Math.hypot(vx, vy) >= CALM_SPEED) return;
  if (wildNear(world, x, y, CALM_CLEAR)) return;
  row.calmT += step;
  while (row.calmT >= CALM_STEP) {
    row.calmT -= CALM_STEP;
    credit(world, me, row, 'calm', 1);
  }
}

// Meeting the first nearby non-boss wild that shares the active trait greets it once: one spark plus
// the wild's trait tell quip (via world.traitTell when the world provides it).
function greetKindred(world, me, row, trait, x, y) {
  if (!trait) return;
  for (const w of world.players.values()) {
    if (!w || !w.wild || w.boss || w.dead || w.tr !== trait) continue;
    if (row.seen.has(w.id)) continue;
    const wx = Number.isFinite(w.x) ? w.x : 0;
    const wy = Number.isFinite(w.y) ? w.y : 0;
    if (Math.hypot(wx - x, wy - y) > KIND_RADIUS) continue;
    row.seen.add(w.id);
    credit(world, me, row, trait, 1);
    if (typeof world.traitTell === 'function') {
      let tell = null;
      try {
        tell = world.traitTell(w);
      } catch {
        tell = null;
      }
      if (tell && typeof tell.quip === 'string' && tell.quip) pushFx(world, { k: 'txt', id: me.id, s: tell.quip });
    }
    break;
  }
}

// Per-player tick: timid travel, calm resting and kindred-wild greetings. Guarded for the smoke fake.
function playerTick(world, p, dt) {
  const me = p && world && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p || p.bot || p.wild || p.npc || p.dead) return;
  const st = stateOf(world);
  if (!st) return;
  const row = rowOf(st, me);
  const trait = traitOf(me);
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const x = Number.isFinite(me.x) ? me.x : row.lx;
  const y = Number.isFinite(me.y) ? me.y : row.ly;
  trackTimid(world, me, row, trait, x, y);
  trackCalm(world, me, row, trait, step, x, y);
  greetKindred(world, me, row, trait, x, y);
}

// Input op `inspect`: narrate the active trait's spark count and mastery; unknown ops are ignored silently.
function input(world, p, msg) {
  if (!msg || typeof msg !== 'object' || msg.op !== 'inspect') return;
  const me = p && world && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p || p.bot || p.wild || p.npc || p.dead) return;
  const trait = traitOf(me);
  let text;
  if (!trait) {
    text = TF_TXT.none;
  } else {
    const info = traitInfo(trait);
    const st = S.get(world);
    const row = st ? st.rows.get(me.id) : null;
    const n = row ? row.sparks[trait] || 0 : 0;
    const mastered = !!(row && row.mastered[trait]);
    text = TF_TXT.inspect(info.n, n, mastered ? 'yes' : 'no');
  }
  pushFx(world, { k: 'txt', id: me.id, s: text });
}

// Compact snapshot rows `[pid, sparkActive, masteredActive, traitIndexOrMinus1]` for present players
// with at least one spark, capped at 16 rows; omitted entirely when there is nothing to report.
function snapshot(world, p) {
  if (!world || !world.players) return undefined;
  const st = S.get(world);
  if (!st || !st.rows.size) return undefined;
  const rows = [];
  for (const [pid, row] of st.rows) {
    const q = world.players.get(pid);
    if (!q) continue;
    let any = false;
    for (const t of TRAITS) {
      if (row.sparks[t] > 0) {
        any = true;
        break;
      }
    }
    if (!any) continue;
    const active = traitOf(q);
    const idx = active ? TRAITS.indexOf(active) : -1;
    rows.push([pid, active ? row.sparks[active] : 0, active ? !!row.mastered[active] : false, idx]);
    if (rows.length >= SNAP_CAP) break;
  }
  return rows.length ? { r: rows } : undefined;
}

// Fx deeds, credited to the resolved player only when their active trait matches the deed kind:
// curious picks orbs, aggressive knocks out wilds, protective discovers sites/relics, bold levels up.
function onEvent(world, ev) {
  if (!world || !world.players || !ev || typeof ev !== 'object') return;
  const k = ev.k;
  if (!Object.prototype.hasOwnProperty.call(DEED_TRAIT, k)) return;
  if (k === 'ko' && ev.w !== 1) return;
  const pid = k === 'ko' ? ev.by : ev.id;
  const p = world.players.get(pid);
  if (!livePlayer(world, p)) return;
  if (k === 'relic' && !isFindText(ev.s)) return;
  const trait = traitOf(p);
  if (!trait || trait !== DEED_TRAIT[k]) return;
  const st = stateOf(world);
  if (!st) return;
  const row = rowOf(st, p);
  const now = Number.isFinite(world.time) ? world.time : 0;
  if (k === 'pick') {
    if (now - row.pickT < EVENT_CD) return;
    row.pickT = now;
  } else if (k === 'relic') {
    if (now - row.relicT < EVENT_CD) return;
    row.relicT = now;
  }
  credit(world, p, row, trait, 1);
}

export default { id: 'trait-field', on: true, init, tick, playerTick, input, snapshot, onEvent };
