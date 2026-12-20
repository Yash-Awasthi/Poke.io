import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import feature from '../shared/features/wanderer-codex.js';
import { WANDERERS, WANDER } from '../shared/trainers.js';
import { sparScore, sparWinner, hash32 } from '../shared/social.js';
import { clampBond } from '../shared/friendship.js';

const src = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const PARENT = 'shared/features/wanderer-codex.js';
const CODEX = 'shared/features/parts/wanderer-codex/codex.js';
const SPAR = 'shared/features/parts/wanderer-codex/spar.js';
const SNAP = 'shared/features/parts/wanderer-codex/snapshot.js';
const TOTAL = WANDERERS.length;

test('P0-s6d-1a partition: parent imports parts, parts never import parent, acyclic', () => {
  const parent = src(PARENT);
  const codex = src(CODEX);
  const spar = src(SPAR);
  const snap = src(SNAP);
  for (const p of ['codex.js', 'spar.js', 'snapshot.js']) assert.match(parent, new RegExp(`from '\\./parts/wanderer-codex/${p}'`));
  for (const s of [codex, spar, snap]) assert.doesNotMatch(s, /(\.\.\/)*wanderer-codex\.js['"]/);
  assert.match(codex, /from '\.\.\/\.\.\/\.\.\/trainers\.js'/);
  assert.match(spar, /from '\.\.\/\.\.\/\.\.\/trainers\.js'/);
  assert.match(spar, /from '\.\.\/\.\.\/\.\.\/social\.js'/);
  assert.match(spar, /from '\.\.\/\.\.\/\.\.\/friendship\.js'/);
  assert.match(spar, /from '\.\/codex\.js'/);
  assert.match(snap, /from '\.\/codex\.js'/);
  assert.doesNotMatch(codex, /from '\.\/(spar|snapshot)\.js'/);
  assert.doesNotMatch(snap, /from '\.\/spar\.js'/);
  assert.equal((codex.match(/new WeakMap\(/g) || []).length, 1);
  assert.equal((spar.match(/new WeakMap\(/g) || []).length, 0);
  assert.equal((snap.match(/new WeakMap\(/g) || []).length, 0);
  assert.match(codex, /export function init\(/);
  assert.match(codex, /export function stateOf\(/);
  assert.match(codex, /export function nearestWanderer\(/);
  assert.match(codex, /export function markSeen\(/);
  assert.match(codex, /export function markBested\(/);
  assert.doesNotMatch(codex, /function (playerTick|input|tick|snapshot)\b/);
  assert.match(spar, /export function playerTick\(/);
  assert.match(spar, /export function input\(/);
  assert.match(spar, /export function tick\(/);
  assert.doesNotMatch(spar, /function (init|snapshot|rowSnapshot)\b/);
  assert.match(snap, /function rowSnapshot\(/);
  assert.match(snap, /export function snapshot\(/);
  assert.doesNotMatch(snap, /function (init|playerTick|input|tick)\b/);
  assert.doesNotMatch(parent, /function (init|playerTick|input|tick|snapshot|stateOf|markSeen)\b/);
  for (const [name, s] of [
    [CODEX, codex],
    [SPAR, spar],
    [SNAP, snap],
  ]) {
    assert.ok(s.split('\n').length <= 260, `${name} line count`);
  }
});

test('P0-s6d-1a export parity: default-only module with identical hooks', () => {
  assert.deepEqual(Object.keys(feature).sort(), ['id', 'init', 'input', 'on', 'playerTick', 'snapshot', 'tick']);
  assert.equal(feature.id, 'wanderer-codex');
  assert.equal(feature.on, true);
  for (const k of ['init', 'tick', 'playerTick', 'input', 'snapshot']) assert.equal(typeof feature[k], 'function');
  const mod = feature;
  assert.deepEqual(Object.keys({ ...mod }), ['id', 'on', 'init', 'tick', 'playerTick', 'input', 'snapshot']);
});

// Compact legacy oracle mirroring the pre-split 1-385 behaviour for fixtures.
const LS = new WeakMap();
const ltext = {
  seen: (n, t) => `Codex: ${n} the ${t} recorded.`,
  bested: n => `Codex: ${n} bested!`,
  complete: n => `${n || 'A trainer'} has bested all ${TOTAL} wandering trainers!`,
  cooldown: s => `Wanderer spar cooldown: ${s}s.`,
  outOfRange: 'No wandering trainer within sparring range.',
  busy: 'The wanderer is busy.',
  sparWin: (n, a, b) => `You outsparred ${n} (${a} vs ${b})!`,
  sparLoss: (n, a, b) => `${n} outsparred you (${b} vs ${a}).`,
  sparFeed: (n, f, hi, lo) => `Friendly spar: ${n || 'Trainer'} vs ${f} (${hi} to ${lo})!`,
  inspect: (b, s) => `Wanderer codex: ${b}/${TOTAL} bested, ${s}/${TOTAL} seen.`,
  hint: (n, p) => ` Nearest: ${n} (${p} paces).`,
  noHint: ' None nearby.',
};
const lInit = w => LS.set(w, { rows: new Map() });
const lState = w => {
  let s = LS.get(w);
  if (!s) {
    s = { rows: new Map() };
    LS.set(w, s);
  }
  return s;
};
const lRow = (w, id) => {
  const s = lState(w);
  let r = s.rows.get(id);
  if (!r) {
    r = { seen: 0, bested: 0, lastWins: 0, cd: 0, sparW: 0, sparL: 0, done: false };
    s.rows.set(id, r);
  }
  return r;
};
const lActive = (w, p) => (w && w.players && p && w.players.get(p.id) === p && !p.bot && !p.wild && !p.npc && !p.dead ? p : null);
const lIsW = q => !!(q && q.npc && q.npc.kind === 'wanderer');
const lDist = (a, b) => Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0));
const lTell = (w, me, s) => w.fx.push({ k: 'txt', id: me.id, s });
function lNearest(w, me, range, alive) {
  let best = null;
  for (const q of w.players.values()) {
    if (!q || q === me || !lIsW(q) || (alive && q.dead)) continue;
    if (!(Number.isInteger(q.npc.idx) && q.npc.idx >= 0 && q.npc.idx < TOTAL)) continue;
    const d = lDist(me, q);
    if (d > range) continue;
    if (!best || d < best.dist || (d === best.dist && String(q.id) < String(best.q.id))) best = { q, idx: q.npc.idx, dist: d };
  }
  return best;
}
function lPlayerTick(w, p, dt) {
  const me = lActive(w, p);
  if (!me) return;
  const row = lRow(w, me.id);
  if (row.cd > 0 && dt > 0) row.cd = Math.max(0, row.cd - dt);
  const r2 = 180 * 180;
  for (const q of w.players.values()) {
    if (!q || q === me || !lIsW(q) || q.dead) continue;
    const idx = q.npc.idx;
    if (!(Number.isInteger(idx) && idx >= 0 && idx < TOTAL)) continue;
    const bit = 1 << idx;
    if (row.seen & bit || lDist(me, q) ** 2 > r2) continue;
    row.seen |= bit;
    lTell(w, me, ltext.seen(WANDERERS[idx].n, WANDERERS[idx].title));
  }
  const wins = me.wanderWins | 0;
  if (wins > row.lastWins) {
    const count = Math.min(3, wins - row.lastWins);
    const picks = [];
    let used = 0;
    const full = TOTAL > 0 ? (1 << TOTAL) - 1 : 0;
    const near = lNearest(w, me, Math.max(1, Number(WANDER.leash) || 900), false);
    if (near && (row.bested & (1 << near.idx)) === 0) {
      picks.push(near.idx);
      used |= 1 << near.idx;
    }
    while (picks.length < count) {
      let idx = -1;
      for (let i = 0; i < TOTAL; i++)
        if ((row.bested & (1 << i)) === 0 && (used & (1 << i)) === 0) {
          idx = i;
          break;
        }
      if (idx < 0) break;
      picks.push(idx);
      used |= 1 << idx;
    }
    for (const idx of picks) {
      const bit = 1 << idx;
      if (row.bested & bit) continue;
      row.bested |= bit;
      lTell(w, me, ltext.bested(WANDERERS[idx].n));
    }
    if (row.bested === full && !row.done) {
      row.done = true;
      w.fx.push({ k: 'feed', s: ltext.complete(me.name) });
    }
  }
  row.lastWins = wins;
}
function lInput(w, p, msg) {
  if (!msg || msg.f !== 'wanderer-codex') return;
  const me = lActive(w, p);
  if (!me) return;
  if (msg.op === 'inspect') {
    const row = lRow(w, me.id);
    let b = 0,
      s = 0;
    for (let i = 0; i < TOTAL; i++) {
      if (row.bested & (1 << i)) b++;
      if (row.seen & (1 << i)) s++;
    }
    const near = lNearest(w, me, Math.max(1, Number(WANDER.leash) || 900), true);
    const hint = near ? ltext.hint(WANDERERS[near.idx].n, Math.round(near.dist / 32)) : ltext.noHint;
    lTell(w, me, ltext.inspect(b, s) + hint);
    return;
  }
  if (msg.op !== 'spar') return;
  if (typeof w.socialReady !== 'function' || !w.socialReady(me) || !Number.isInteger(msg.id)) return;
  const row = lRow(w, me.id);
  if (row.cd > 0) {
    lTell(w, me, ltext.cooldown(Math.ceil(row.cd)));
    return;
  }
  const q = w.players.get(msg.id);
  if (!q || q === me || !lIsW(q) || q.dead) return;
  const idx = q.npc.idx;
  if (!(Number.isInteger(idx) && idx >= 0 && idx < TOTAL)) return;
  if (lDist(me, q) > 240) {
    lTell(w, me, ltext.outOfRange);
    return;
  }
  if (q.npc.mode === 'challenge' || q.cool > 0 || q.prot) {
    lTell(w, me, ltext.busy);
    return;
  }
  const score = o => {
    const lvl = o.lvl;
    const bench = Array.isArray(o.party) ? o.party.length : 0;
    const bond = clampBond(o.bd ?? 0);
    const hpRatio = o.mh > 0 ? o.hp / o.mh : 1;
    return sparScore({ lvl, bench, bond, hpRatio, kos: o.kills || 0 });
  };
  const ps = score(me),
    ws = score(q);
  const side = sparWinner(hash32(w.seed, 'wanderer-spar', me.id, idx, Math.floor(w.time / 2)), me.id, q.id, ps, ws);
  const won = side === 0;
  me.hp = Math.min(me.mh, me.hp + me.mh * 0.15);
  q.hp = Math.min(q.mh, q.hp + q.mh * 0.15);
  if (typeof w.gainBond === 'function') w.gainBond(me, won ? 2 : 1);
  row.cd = 20;
  if (won) row.sparW = (row.sparW | 0) + 1;
  else row.sparL = (row.sparL | 0) + 1;
  const roster = WANDERERS[idx];
  w.fx.push({ k: 'txt', id: me.id, x: Math.round(me.x), y: Math.round(me.y), s: won ? ltext.sparWin(roster.n, ps, ws) : ltext.sparLoss(roster.n, ps, ws) });
  w.fx.push({ k: 'feed', s: ltext.sparFeed(me.name, roster.n, Math.max(ps, ws), Math.min(ps, ws)), x: Math.round(((me.x || 0) + (q.x || 0)) / 2), y: Math.round(((me.y || 0) + (q.y || 0)) / 2) });
}
function lSnapshot(w) {
  if (!w || !w.players || typeof w.players.values !== 'function') return undefined;
  const s = LS.get(w);
  if (!s || s.rows.size === 0) return undefined;
  const d = [],
    full = TOTAL > 0 ? (1 << TOTAL) - 1 : 0;
  for (const pl of w.players.values()) {
    if (d.length >= 16) break;
    if (!pl) continue;
    const row = s.rows.get(pl.id);
    if (!row) continue;
    const seen = (row.seen | 0) & full,
      bested = (row.bested | 0) & full;
    if (seen === 0 && bested === 0) continue;
    d.push([pl.id, seen, bested]);
  }
  return d.length ? { d } : undefined;
}
const legacy = {
  init: lInit,
  tick: w => {
    const s = LS.get(w);
    if (!s || !w.players || typeof w.players.has !== 'function') return;
    for (const pid of [...s.rows.keys()]) if (!w.players.has(pid)) s.rows.delete(pid);
  },
  playerTick: lPlayerTick,
  input: lInput,
  snapshot: lSnapshot,
};

function makeWorld() {
  const uid = TOTAL > 0 ? 0 : -1;
  const p = { id: 7, name: 'Ash', x: 100, y: 100, lvl: 12, party: [], bd: 5, mh: 100, hp: 40, kills: 3, wanderWins: 1 };
  const q = { id: 99, x: 150, y: 100, lvl: 10, party: [], bd: 2, mh: 90, hp: 30, kills: 1, dead: false, cool: 0, prot: 0, npc: { kind: 'wanderer', idx: uid, mode: 'roam' } };
  const bonds = [];
  const players = new Map([[p.id, p]]);
  if (uid >= 0) players.set(q.id, q);
  const world = { seed: 1234, time: 101, players, fx: [], socialReady: () => true, gainBond: (me, n) => bonds.push([me.id, n]) };
  return { world, p, q, bonds };
}

test('P0-s6d-1a empty/null snapshot parity', () => {
  assert.equal(feature.snapshot(null), undefined);
  assert.equal(feature.snapshot({}), undefined);
  const { world } = makeWorld();
  feature.init(world);
  lInit(world);
  assert.equal(feature.snapshot(world), undefined);
  assert.equal(lSnapshot(world), undefined);
  assert.deepEqual(feature.snapshot(world, {}), lSnapshot(world, {}));
});

test('P0-s6d-1a codex mark, inspect, spar and tick parity vs legacy', () => {
  if (TOTAL === 0) return;
  const a = makeWorld();
  const b = makeWorld();
  feature.init(a.world);
  legacy.init(b.world);
  feature.playerTick(a.world, a.p, 0.5);
  legacy.playerTick(b.world, b.p, 0.5);
  assert.deepEqual(feature.snapshot(a.world), { d: [[7, 1, 1]] });
  assert.deepEqual(feature.snapshot(a.world), legacy.snapshot(b.world));
  assert.deepEqual(a.world.fx, b.world.fx);
  assert.equal(a.world.fx[0].s, `Codex: ${WANDERERS[0].n} the ${WANDERERS[0].title} recorded.`);
  feature.input(a.world, a.p, { f: 'wanderer-codex', op: 'inspect' });
  legacy.input(b.world, b.p, { f: 'wanderer-codex', op: 'inspect' });
  assert.deepEqual(a.world.fx, b.world.fx);
  const inspect = a.world.fx[a.world.fx.length - 1].s;
  assert.ok(inspect.startsWith(`Wanderer codex: 1/${TOTAL} bested, 1/${TOTAL} seen.`));
  assert.match(inspect, / Nearest: /);
  feature.input(a.world, a.p, { f: 'wanderer-codex', op: 'spar', id: 99 });
  legacy.input(b.world, b.p, { f: 'wanderer-codex', op: 'spar', id: 99 });
  assert.deepEqual(a.world.fx, b.world.fx);
  assert.deepEqual(feature.snapshot(a.world), legacy.snapshot(b.world));
  assert.equal(a.p.hp, b.p.hp);
  assert.equal(a.q.hp, b.q.hp);
  assert.deepEqual(a.bonds, b.bonds);
  const n = a.world.fx.length;
  feature.input(a.world, a.p, { f: 'wanderer-codex', op: 'spar', id: 99 });
  legacy.input(b.world, b.p, { f: 'wanderer-codex', op: 'spar', id: 99 });
  assert.equal(a.world.fx.length, n + 1);
  assert.deepEqual(a.world.fx, b.world.fx);
  assert.match(a.world.fx[n].s, /^Wanderer spar cooldown: \d+s\.$/);
  a.world.players.delete(a.p.id);
  b.world.players.delete(b.p.id);
  feature.tick(a.world, 0.5);
  legacy.tick(b.world, 0.5);
  assert.equal(feature.snapshot(a.world), undefined);
  assert.equal(legacy.snapshot(b.world), undefined);
});
