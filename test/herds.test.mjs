// BR-HERDS (user_requirement.md item 17): seeded migrating wild herds with alpha leaders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { HERD, HERD_FEED, HERD_RULE, herdFor, herdSpecies, hash32 } from '../shared/herds.js';
import { encodeSnapshot } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));

// A seed whose cycle-0 slot actually spawns a herd.
const SEED = Array.from({ length: 60 }, (_, i) => i + 1).find(s => herdFor(s, 0));

const world = (seed = SEED, opts = {}) => {
  const w = new World(data, { seed, wilds: 60, events: false, story: false, trainers: false, ...opts });
  w.players.clear();
  return w;
};
const anchor = (w, x = 6000, y = 6000, lvl = 20) => {
  const sp = w.starters[0];
  const p = w.addPlayer('me', sp, { lvl });
  w.place(p, sp, sp, lvl, x, y);
  p.prot = 0;
  return p;
};
const spawn = (w, human) => {
  w.time = HERD.first;
  w.stepHerds(0.05);
  const h = [...w.herds.values()][0];
  assert.ok(h, 'herd spawned at first cycle');
  return h;
};
const members = (w, h) => h.members.map(id => w.players.get(id)).filter(Boolean);

test('herds module: frozen constants, pure schedule in the chance band, deterministic species walk', () => {
  assert.ok(Object.isFrozen(HERD) && Object.isFrozen(HERD_FEED));
  assert.equal(typeof HERD_RULE, 'string');
  assert.deepEqual(herdFor(SEED, 0), herdFor(SEED, 0));
  assert.notDeepEqual(herdFor(SEED, 0), herdFor(SEED + 1, 0));
  let hits = 0;
  for (let seed = 1; seed <= 30; seed++)
    for (let c = 0; c < 40; c++) {
      const s = herdFor(seed, c);
      if (!s) continue;
      hits++;
      assert.ok(s.size >= HERD.sizeMin && s.size <= HERD.sizeMax, `size in band (${s.size})`);
      assert.equal(s.cycle, c);
    }
  const rate = hits / 1200;
  assert.ok(rate > HERD.chance - 0.09 && rate < HERD.chance + 0.09, `spawn rate near ${HERD.chance} (${rate})`);
  assert.equal(hash32('a', 1), hash32('a', 1));
  assert.notEqual(hash32('a', 1), hash32('a', 2));
  // Species walk: same base, at most one evolution step at stage 1, and a leaf stays put.
  const species = data.species;
  const branching = Object.keys(species).find(k => (species[k].evo?.length || 0) > 1);
  const chain = Object.keys(species).find(k => species[k].evo?.length && species[species[k].evo[0].to]?.evo?.length);
  for (const base of w0Bases()) {
    assert.equal(herdSpecies(species, base, 0, 7), base);
    const one = herdSpecies(species, base, 1, 7);
    assert.ok(one === base || (species[base].evo || []).some(e => e.to === one), `${base} stage-1 walk`);
  }
  if (branching) assert.ok((species[branching].evo || []).some(e => e.to === herdSpecies(species, branching, 1, 3)));
  if (chain) {
    // Overshooting the line length stops at a leaf descendant, never past it or off the line.
    const leaf = herdSpecies(species, chain, 9, 3);
    let cur = chain;
    const seen = new Set([chain]);
    while (species[cur].evo?.length) {
      cur = species[cur].evo[0].to;
      seen.add(cur);
    }
    assert.ok(seen.has(leaf), 'long walk stays on the line');
  }
  assert.match(HERD_FEED.spawn('Pidgey', 'Kanto', 5), /herd of 5 wild Pidgey/);
  assert.match(HERD_FEED.succession('Pidgey'), /takes the lead/);
  const src = fs.readFileSync(new URL('../shared/herds.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(src), 'pure module stays clock/RNG free');
});
function w0Bases() {
  return Object.keys(data.species)
    .filter(k => !data.species[k].from && data.pokemon[data.species[k].base])
    .slice(0, 12);
}

test('spawn: one herd, same species line, exactly one alpha HELD levels above the pack base', () => {
  const w = world();
  const human = anchor(w);
  const h = spawn(w, human);
  const ms = members(w, h);
  assert.equal(ms.length, h.members.length);
  assert.ok(ms.length >= HERD.sizeMin && ms.length <= HERD.sizeMax);
  assert.ok(ms.every(p => p.wild && p.herd === h.id && !p.dead));
  const roots = new Set(ms.map(p => w.rootOf(p.sp)));
  assert.equal(roots.size, 1, 'whole herd is one species line');
  const alphas = ms.filter(p => p.alpha);
  assert.equal(alphas.length, 1);
  assert.equal(w.players.get(h.alphaId), alphas[0]);
  const mates = ms.filter(p => !p.alpha);
  assert.ok(alphas[0].lvl >= Math.max(...mates.map(p => p.lvl)) + 3, `alpha outlevels pack (${alphas[0].lvl} vs ${mates.map(p => p.lvl)})`);
  assert.ok(
    w.fx.some(f => f.k === 'feed' && /herd of \d+ wild .* is migrating/.test(f.s)),
    'spawn feed emitted',
  );
  // A second slot cannot stack another herd while one is live.
  w.time = HERD.first + HERD.cycle;
  w.herdC = -1;
  w.stepHerds(0.05);
  assert.equal(w.herds.size, 1, 'still one herd');
});

test('migration: alpha waypoint is picked on expiry/reach and members steer to their alpha slot', () => {
  const w = world();
  const human = anchor(w);
  const h = spawn(w, human);
  const alpha = w.players.get(h.alphaId);
  assert.ok(Math.hypot(alpha.hx - h.wx, alpha.hy - h.wy) < 1e-9, 'alpha home is the waypoint');
  const [wx0, wy0] = [h.wx, h.wy];
  h.t = HERD.dur; // keep the herd alive across the extra steps below
  h.migT = 0;
  w.stepHerd(h, 0.01);
  assert.notDeepEqual([h.wx, h.wy], [wx0, wy0], 'expired leg picks a new waypoint');
  assert.ok(Math.hypot(alpha.hx - h.wx, alpha.hy - h.wy) < 1e-9, 'alpha home follows the new waypoint');
  assert.ok(h.wx > 0 && h.wy > 0 && Math.hypot(h.wx - alpha.x, h.wy - alpha.y) < HERD.migrateR1 + 400, 'waypoint in migration range');
  // Member follow: park a mate away from its slot; thinkWild steers it toward the alpha side.
  const mate = members(w, h).find(p => !p.alpha);
  mate.x = alpha.x + 900;
  mate.y = alpha.y + 900;
  mate.aggro = 0;
  mate.aggroT = 0;
  mate.duel = null;
  w.thinkWild(mate);
  const dot = mate.ix * (alpha.x - mate.x) + mate.iy * (alpha.y - mate.y);
  assert.ok(dot > 0, `mate steers back toward the alpha (ix=${mate.ix} iy=${mate.iy})`);
  // Parked on its slot, the mate stops instead of wandering off.
  const idx = h.members.indexOf(mate.id),
    ang = idx * 2.399963,
    rad = HERD.slot0 + (idx % 3) * HERD.slotStep;
  mate.x = alpha.x + Math.cos(ang) * rad;
  mate.y = alpha.y + Math.sin(ang) * rad;
  w.thinkWild(mate);
  assert.equal(mate.ix, 0);
  assert.equal(mate.iy, 0);
});

test('ecosystem: pack mates join a mate fight, the alpha claims nearby trainers, quiet herds stay passive', () => {
  const w = world();
  const human = anchor(w);
  const h = spawn(w, human);
  const alpha = w.players.get(h.alphaId);
  const ms = members(w, h);
  const [a, b] = ms.filter(p => !p.alpha);
  // Mate a is fighting the human; b is beyond aggro sight of the human but within pack-join range of a... place all close.
  a.x = human.x + 150;
  a.y = human.y;
  a.aggro = human.id;
  a.aggroT = 6;
  a.dead = false;
  b.x = a.x + 120;
  b.y = a.y;
  b.aggro = 0;
  b.aggroT = 0;
  b.duel = null;
  w.thinkWild(b);
  assert.equal(b.aggro, human.id, 'mate answers the pack call');
  assert.ok(b.aggroT >= 6);
  // Alpha stakes its ground when a trainer steps inside alpha range.
  alpha.x = human.x + 200;
  alpha.y = human.y;
  alpha.aggro = 0;
  alpha.aggroT = 0;
  alpha.duel = null;
  w.thinkWild(alpha);
  assert.equal(alpha.aggro, human.id, 'alpha engages the intruder');
  // Quiet mode: the alpha walks past the same trainer.
  const qw = world(SEED, { quiet: true });
  const qh = anchor(qw);
  const qherd = spawn(qw, qh);
  const qalpha = qw.players.get(qherd.alphaId);
  qalpha.x = qh.x + 200;
  qalpha.y = qh.y;
  qalpha.aggro = 0;
  qalpha.aggroT = 0;
  qw.thinkWild(qalpha);
  assert.equal(qalpha.aggro || 0, 0, 'quiet alpha never initiates');
});

test('succession and dispersal: strongest survivor leads, expiry scatters the pack with a feed', () => {
  const w = world();
  const human = anchor(w);
  const h = spawn(w, human);
  const alpha = w.players.get(h.alphaId);
  const ms = members(w, h);
  alpha.dead = true;
  const feed0 = w.fx.length;
  w.stepHerd(h, 0.01);
  const heir = w.players.get(h.alphaId);
  assert.ok(heir && heir !== alpha && heir.alpha, 'a survivor was promoted');
  assert.equal(heir.lvl, Math.max(...ms.filter(p => p.id !== alpha.id && !p.dead).map(p => p.lvl)), 'heir is the strongest survivor');
  assert.ok(
    w.fx.slice(feed0).some(f => f.k === 'feed' && /takes the lead/.test(f.s)),
    'succession feed',
  );
  assert.equal(ms.filter(p => p.alpha && !p.dead).length, 1, 'exactly one living alpha');
  // Disperse on expiry.
  h.t = 0.001;
  const feed1 = w.fx.length;
  w.stepHerd(h, 0.05);
  assert.equal(w.herds.size, 0, 'herd record removed');
  assert.ok(
    ms.every(p => !p.herd),
    'survivors untagged',
  );
  assert.ok(
    w.fx.slice(feed1).some(f => f.k === 'feed' && /has scattered/.test(f.s)),
    'disperse feed',
  );
  assert.ok(human);
});

test('snapshot and wire: herds row only while active, member hd/al flags, forwarded by encodeSnapshot', () => {
  const w = world();
  const human = anchor(w);
  assert.equal('herds' in w.snapshot(), false, 'idle snapshot has no herds key');
  assert.ok(!('hd' in w.snapshot().p.find(r => r.id === human.id)), 'idle rows carry no hd');
  const h = spawn(w, human);
  const snap = w.snapshot();
  assert.equal(snap.herds.length, 1);
  const row = snap.herds[0];
  assert.deepEqual(Object.keys(row).sort(), ['id', 'n', 'r', 'sp', 't', 'x', 'y']);
  assert.equal(row.id, h.id);
  assert.equal(row.n, h.members.length);
  assert.equal(row.sp, w.players.get(h.alphaId).sp);
  assert.ok(row.t > 0);
  const arow = snap.p.find(r => r.id === h.alphaId);
  assert.equal(arow.hd, h.id);
  assert.equal(arow.al, 1);
  const mrow = snap.p.find(r => r.w && r.id !== h.alphaId && r.hd === h.id);
  assert.ok(mrow && mrow.al === 0, 'mates flagged hd without al');
  const wire = JSON.parse(
    encodeSnapshot(snap).for(
      snap.p.find(r => r.id === human.id),
      '',
      w.mine(human),
    ),
  );
  assert.deepEqual(wire.c.herds, snap.herds, 'room meta forwards herds');
});

test('opt-out and determinism: herds:false never spawns; same seed replays the same herd', () => {
  const off = world(SEED, { herds: false });
  anchor(off);
  off.time = HERD.first;
  off.stepHerds(0.05);
  assert.equal(off.herds.size, 0);
  assert.equal('herds' in off.snapshot(), false);
  const run = () => {
    const w = world();
    anchor(w);
    const h = spawn(w);
    return {
      members: members(w, h).map(p => [p.sp, p.lvl, Math.round(p.x), Math.round(p.y), p.alpha ? 1 : 0]),
      snap: w.snapshot().herds,
    };
  };
  assert.deepEqual(run(), run(), 'same seed, same herd');
});

test('client HUD: main.js reads snap.herds and badges a nearby herd without touching idle keys', () => {
  const src = fs.readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  assert.match(src, /herdNear\(snap\?\.herds, p\.x, p\.y\)/, 'hud computes the nearby herd');
  assert.match(src, /`HERD ×\$\{herd\.n\}`/, 'herd badge rendered');
  assert.match(src, /hd:\$\{herd\.id\}:\$\{herd\.n\}/, 'herd state keyed into setOnce st');
  assert.match(src, /from '\/shared\/herds\.js'/, 'HERD imported');
});
