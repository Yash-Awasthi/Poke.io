import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mod from '../shared/features/spar-circuit.js';
import { sparScore, sparWinner } from '../shared/social.js';
import { clampBond } from '../shared/friendship.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const src = {
  parent: read('../shared/features/spar-circuit.js'),
  state: read('../shared/features/parts/spar-circuit/state.js'),
  invites: read('../shared/features/parts/spar-circuit/invites.js'),
  duel: read('../shared/features/parts/spar-circuit/duel.js'),
  hooks: read('../shared/features/parts/spar-circuit/hooks.js'),
};

const NAMES = ['stateOf', 'isHuman', 'ready', 'init', 'input', 'tick', 'snapshot'];
const markers = {
  state: [
    'const S = new WeakMap()',
    'export const MSG',
    'export function stateOf(',
    'export function isHuman(',
    'export function ready(',
    'export function init(',
    'export function scoreOf(',
    'export function heal(',
    'export function dropInvites(',
    'export function findInvite(',
    'export function capInvites(',
    'export function capPending(',
    'export function pushTxt(',
    'export function pushTxtId(',
    'export function pushFeed(',
  ],
  invites: ['export function doInvite('],
  duel: ['export function doAccept(', 'export function doDecline(', 'export function doCancel('],
  hooks: ['export function input(', 'export function tick(', 'export function snapshot(', 'function expireInvites(', 'function pruneRecords(', 'function pruneCooldowns('],
};

test('P0-s6d-2b partition: parent shell, parts import direction, single WeakMap', () => {
  const parts = { state: src.state, invites: src.invites, duel: src.duel, hooks: src.hooks };
  for (const [owner, list] of Object.entries(markers)) {
    for (const m of list) {
      for (const [name, text] of Object.entries(parts)) {
        const hits = text.split(m).length - 1;
        assert.equal(hits, name === owner ? 1 : 0, `${m} belongs only to ${owner}, found ${hits} in ${name}`);
      }
      assert.equal(src.parent.split(m).length - 1, 0, `${m} leaked into parent`);
    }
  }
  assert.equal(
    (
      Object.values(parts)
        .join('\n')
        .match(/new WeakMap\(/g) || []
    ).length,
    1,
    'single WeakMap owner',
  );
  assert.equal((src.parent.match(/new WeakMap\(/g) || []).length, 0, 'parent must not own a WeakMap');
  for (const text of [...Object.values(parts), src.parent]) {
    assert.doesNotMatch(text.replace(/\/\/.*$/gm, ''), /Math\.random|\bDate\b|\bdocument\b|\bwindow\b/);
  }
  for (const [name, text] of Object.entries(parts)) {
    assert.doesNotMatch(text, /from '[^']*spar-circuit\.js'/, `${name} imports parent`);
  }
  assert.match(src.parent, /from '\.\/parts\/spar-circuit\/state\.js'/);
  assert.match(src.parent, /from '\.\/parts\/spar-circuit\/hooks\.js'/);
  assert.doesNotMatch(src.parent.replace(/\/\/.*$/gm, ''), /\bfunction\s+\w+\s*\(/, 'parent shell has no logic');
  assert.match(src.state, /from '\.\.\/\.\.\/\.\.\/social\.js'/);
  assert.doesNotMatch(src.state, /friendship\.js|from '\.\/(invites|duel|hooks)\.js'/);
  assert.match(src.invites, /from '\.\/state\.js'/);
  assert.doesNotMatch(src.invites, /from '\.\/(duel|hooks)\.js'/);
  assert.match(src.duel, /from '\.\.\/\.\.\/\.\.\/social\.js'/);
  assert.match(src.duel, /from '\.\.\/\.\.\/\.\.\/friendship\.js'/);
  assert.match(src.duel, /from '\.\/state\.js'/);
  assert.doesNotMatch(src.duel, /from '\.\/(invites|hooks)\.js'/);
  assert.match(src.hooks, /from '\.\/state\.js'/);
  assert.match(src.hooks, /from '\.\/invites\.js'/);
  assert.match(src.hooks, /from '\.\/duel\.js'/);
});

test('P0-s6d-2b export parity: 7 named exports and default hooks', () => {
  assert.deepEqual(Object.keys(mod).sort(), [...NAMES, 'default'].sort());
  for (const n of NAMES) assert.equal(typeof mod[n], 'function', n);
  assert.deepEqual(Object.keys(mod.default), ['id', 'on', 'init', 'tick', 'input', 'snapshot']);
  assert.equal(mod.default.id, 'spar-circuit');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.init, mod.init);
  assert.equal(mod.default.tick, mod.tick);
  assert.equal(mod.default.input, mod.input);
  assert.equal(mod.default.snapshot, mod.snapshot);
});

// Compact legacy oracle mirroring the pre-split invite/duel/tick/snapshot behaviour for fixtures.
const LS = new WeakMap();
const lm = {
  sent: (n, s) => `Spar invite sent to ${n} (stake ${s} bond).`,
  got: (n, s) => `Spar invite from ${n} (stake ${s}).`,
  declined: n => `${n} declined the spar.`,
  expired: () => 'Spar invite expired.',
  cool: l => `Spar cooldown: ${Math.max(0, Math.ceil(l))}s left.`,
  far: () => 'No trainer in range.',
  busy: () => 'Not now.',
  noStake: () => 'Both fighters need at least that much bond.',
  win: (l, s) => `You won the spar against ${l} (+${s} bond).`,
  lose: (w, s) => `You lost the spar against ${w} (-${s} bond).`,
  feed: (w, l, s, ws, ls) => `Spar circuit: ${w} beat ${l} for ${s} bond (${ws}W-${ls}L).`,
  inviteFeed: (h, t, s) => `${h} challenged ${t} to a ${s}-bond spar.`,
};
const linit = w => LS.set(w, { invites: [], cds: new Map(), rec: new Map(), hist: [], seq: 0 });
const lstate = w => {
  let s = LS.get(w);
  if (!s) LS.set(w, (s = { invites: [], cds: new Map(), rec: new Map(), hist: [], seq: 0 }));
  return s;
};
const lhuman = p => !!(p && !p.wild && !p.npc && !p.bot && !p.dead);
const lready = (w, p) => lhuman(p) && !w.over && w.mode !== 'br' && !p.duel && !p.race;
const lname = p => (p && p.name) || 'Trainer';
const ltxt = (w, t, s) => {
  if (!w || !Array.isArray(w.fx) || !t) return;
  w.fx.push({ k: 'txt', id: t.id, s, x: Math.round(Number.isFinite(t.x) ? t.x : 0), y: Math.round(Number.isFinite(t.y) ? t.y : 0) });
};
const lfeed = (w, s, x, y) => {
  if (!w || !Array.isArray(w.fx)) return;
  w.fx.push({ k: 'feed', s, x: Math.round(x || 0), y: Math.round(y || 0) });
};
const ldist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const lscore = p => sparScore({ lvl: p.lvl, bench: Array.isArray(p.party) ? p.party.length : 0, bond: p.bd ?? 0, hpRatio: p.mh > 0 ? p.hp / p.mh : 1, kos: p.kills || 0 });
const lrec = (st, id) => {
  let r = st.rec.get(id);
  if (!r) st.rec.set(id, (r = { w: 0, l: 0, s: 0 }));
  return r;
};
function linput(w, p, msg) {
  if (!w || !msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op !== 'invite' && op !== 'accept' && op !== 'decline' && op !== 'cancel') return;
  const me = (p && w.players.get(p.id)) || p;
  if (!me) return;
  const st = lstate(w);
  if (!lready(w, me)) return ltxt(w, me, lm.busy());
  if (op === 'cancel') {
    st.invites = st.invites.filter(r => r.from !== me.id);
    return;
  }
  if (op === 'invite') {
    const to = msg.to | 0,
      q = w.players.get(to);
    if (!q || q === me || q.id === me.id || !lready(w, q)) return ltxt(w, me, lm.busy());
    if (!(ldist(me, q) <= 240)) return ltxt(w, me, lm.far());
    const stake = msg.stake === 2 ? 2 : msg.stake === 1 ? 1 : 0;
    if (stake !== 1 && stake !== 2) return ltxt(w, me, lm.noStake());
    if ([1, 2].indexOf(stake) < 0 || (me.bd ?? 0) < stake || (q.bd ?? 0) < stake) return ltxt(w, me, lm.noStake());
    const left = (st.cds.get(me.id) ?? 0) - w.time;
    if (left > 0) return ltxt(w, me, lm.cool(left));
    st.invites = st.invites.filter(r => r.from !== me.id);
    st.invites.push({ from: me.id, to: q.id, stake, t: 15, expiresAt: w.time + 15 });
    ltxt(w, me, lm.sent(lname(q), stake));
    ltxt(w, q, lm.got(lname(me), stake));
    lfeed(w, lm.inviteFeed(lname(me), lname(q), stake), Number.isFinite(me.x) ? me.x : 0, Number.isFinite(me.y) ? me.y : 0);
    return;
  }
  const from = msg.from | 0,
    idx = st.invites.findIndex(r => r.from === from && r.to === me.id);
  if (idx < 0) return ltxt(w, me, lm.expired());
  const row = st.invites[idx];
  st.invites = st.invites.filter((_, i) => i !== idx);
  const q = w.players.get(from);
  if (op === 'decline') {
    if (q) ltxt(w, q, lm.declined(lname(me)));
    ltxt(w, me, lm.declined(q ? lname(q) : 'Trainer'));
    return;
  }
  if (!q || !lready(w, q) || !(ldist(q, me) <= 300)) return ltxt(w, me, lm.far());
  const stake = row.stake === 2 ? 2 : 1;
  if ((q.bd ?? 0) < stake || (me.bd ?? 0) < stake) return ltxt(w, me, lm.noStake());
  const lq = (st.cds.get(q.id) ?? 0) - w.time,
    lme = (st.cds.get(me.id) ?? 0) - w.time;
  if (lq > 0 || lme > 0) return ltxt(w, me, lm.cool(Math.max(lq, lme)));
  const who = sparWinner(w.seed, q.id, me.id, lscore(q), lscore(me));
  const win = who === 0 ? q : me,
    lose = who === 0 ? me : q;
  win.bd = clampBond((win.bd ?? 0) + stake);
  lose.bd = clampBond((lose.bd ?? 0) - stake);
  for (const f of [q, me]) if (f.mh > 0 && f.hp > 0) f.hp = Math.min(f.mh, f.hp + f.mh * 0.15);
  st.cds.set(q.id, w.time + 15);
  st.cds.set(me.id, w.time + 15);
  const wr = lrec(st, win.id);
  wr.w = (wr.w || 0) + 1;
  wr.s = (wr.s || 0) + 1;
  const lr = lrec(st, lose.id);
  lr.l = (lr.l || 0) + 1;
  lr.s = 0;
  st.hist.push([win.id, lose.id, stake]);
  while (st.hist.length > 4) st.hist.shift();
  st.seq += 1;
  ltxt(w, win, lm.win(lname(lose), stake));
  ltxt(w, lose, lm.lose(lname(win), stake));
  lfeed(w, lm.feed(lname(win), lname(lose), stake, wr.w, wr.l), Number.isFinite(win.x) ? win.x : 0, Number.isFinite(win.y) ? win.y : 0);
  if (typeof w.gainBond === 'function') w.gainBond(win, 1);
}
function ltick(w) {
  if (!w) return;
  const st = lstate(w);
  const expired = st.invites.filter(r => w.time >= r.expiresAt);
  if (expired.length) {
    st.invites = st.invites.filter(r => w.time < r.expiresAt);
    for (const r of expired) {
      const a = w.players.get(r.from),
        b = w.players.get(r.to);
      if (a) ltxt(w, a, lm.expired());
      if (b) ltxt(w, b, lm.expired());
    }
  }
  if (w.over || w.mode === 'br') st.invites = [];
}
const lsnap = w => {
  const st = lstate(w),
    now = Number.isFinite(w.time) ? w.time : 0;
  return {
    i: st.invites.slice(0, 16).map(r => [r.from | 0, r.to | 0, r.stake | 0, Math.ceil(Math.max(0, r.expiresAt - now))]),
    r: [...st.rec.entries()].slice(0, 12).map(([id, v]) => [id | 0, v.w | 0, v.l | 0, v.s | 0]),
    h: st.hist.slice(-4).map(row => [row[0] | 0, row[1] | 0, row[2] | 0]),
  };
};
const legacy = { init: linit, tick: ltick, input: linput, snapshot: lsnap };

const makeWorld = () => {
  const p = { id: 7, name: 'Ash', x: 100, y: 100, lvl: 12, party: [{}, {}], bd: 5, mh: 100, hp: 40, kills: 3 };
  const q = { id: 9, name: 'Misty', x: 150, y: 100, lvl: 10, party: [], bd: 4, mh: 80, hp: 20, kills: 1 };
  const bonds = [];
  const world = {
    seed: 1234,
    time: 101,
    players: new Map([
      [p.id, p],
      [q.id, q],
    ]),
    fx: [],
    gainBond: (who, n) => bonds.push([who.id, n]),
  };
  return { world, p, q, bonds };
};

test('P0-s6d-2b invite/accept wager, heal, records and fx match legacy', () => {
  const a = makeWorld(),
    b = makeWorld();
  mod.init(a.world);
  legacy.init(b.world);
  mod.input(a.world, a.p, { op: 'invite', to: 9, stake: 1 });
  legacy.input(b.world, b.p, { op: 'invite', to: 9, stake: 1 });
  assert.deepEqual(a.world.fx, b.world.fx);
  assert.deepEqual(mod.snapshot(a.world), { i: [[7, 9, 1, 15]], r: [], h: [] });
  assert.deepEqual(mod.snapshot(a.world), legacy.snapshot(b.world));
  mod.input(a.world, a.q, { op: 'accept', from: 7 });
  legacy.input(b.world, b.q, { op: 'accept', from: 7 });
  assert.deepEqual(a.world.fx, b.world.fx);
  assert.deepEqual(a.bonds, b.bonds);
  assert.equal(a.p.bd, b.p.bd);
  assert.equal(a.q.bd, b.q.bd);
  assert.equal(a.p.bd + a.q.bd, 9);
  assert.equal(Math.abs(a.p.bd - 5), 1);
  assert.equal(Math.abs(a.q.bd - 4), 1);
  assert.equal(a.p.hp, 55);
  assert.equal(a.q.hp, 32);
  assert.deepEqual(mod.snapshot(a.world), legacy.snapshot(b.world));
  const snap = mod.snapshot(a.world);
  assert.deepEqual(snap.i, []);
  assert.equal(snap.r.length, 2);
  assert.equal(snap.h.length, 1);
  assert.equal(snap.h[0][2], 1);
  assert.equal(a.bonds.length, 1);
  mod.input(a.world, a.p, { op: 'invite', to: 9, stake: 1 });
  legacy.input(b.world, b.p, { op: 'invite', to: 9, stake: 1 });
  assert.deepEqual(a.world.fx, b.world.fx);
  assert.match(a.world.fx[a.world.fx.length - 1].s, /^Spar cooldown: 15s left\.$/);
});

test('P0-s6d-2b decline, cancel and expiry match legacy', () => {
  const c = makeWorld(),
    d = makeWorld();
  mod.init(c.world);
  legacy.init(d.world);
  mod.input(c.world, c.p, { op: 'invite', to: 9, stake: 2 });
  legacy.input(d.world, d.p, { op: 'invite', to: 9, stake: 2 });
  mod.input(c.world, c.q, { op: 'decline', from: 7 });
  legacy.input(d.world, d.q, { op: 'decline', from: 7 });
  assert.deepEqual(c.world.fx, d.world.fx);
  assert.deepEqual(mod.snapshot(c.world).i, []);
  mod.input(c.world, c.p, { op: 'invite', to: 9, stake: 2 });
  legacy.input(d.world, d.p, { op: 'invite', to: 9, stake: 2 });
  mod.input(c.world, c.p, { op: 'cancel' });
  legacy.input(d.world, d.p, { op: 'cancel' });
  assert.deepEqual(c.world.fx, d.world.fx);
  assert.deepEqual(mod.snapshot(c.world).i, []);
  const e = makeWorld(),
    f = makeWorld();
  mod.init(e.world);
  legacy.init(f.world);
  mod.input(e.world, e.p, { op: 'invite', to: 9, stake: 1 });
  legacy.input(f.world, f.p, { op: 'invite', to: 9, stake: 1 });
  e.world.time = 116;
  f.world.time = 116;
  mod.tick(e.world, 0.5);
  legacy.tick(f.world, 0.5);
  assert.deepEqual(e.world.fx, f.world.fx);
  assert.deepEqual(mod.snapshot(e.world).i, []);
  assert.equal(e.world.fx[e.world.fx.length - 1].s, 'Spar invite expired.');
});
