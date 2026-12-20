// BR-EXPLORE (user_requirement.md item 18): hidden caves, ancient ruins, underwater grottos and secret islands
// are placed deterministically per world seed (50 sites, two per region) and grant rewards with a matching hazard.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World, T } from '../shared/sim.js';
import { SOLID } from '../shared/map.js';
import { SITE_TYPES, SITE_COUNT_PER_REGION, DISCOVER_RADIUS, buildSites, hash32 } from '../shared/sites.js';

const FULL = new URL('../data/game.json', import.meta.url);
const SOURCE = fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(SOURCE));
const STYPE_KEYS = ['cave', 'ruin', 'underwater', 'island'];
const world = (seed = 20261219) => new World(data, { seed, wilds: 0, quiet: false });
const putAt = (w, p, s) => {
  p.x = s.x;
  p.y = s.y;
  p.prot = 0;
};
const siteOf = (w, ty) => {
  const s = (Array.isArray(w.sites) ? w.sites : []).find(x => x.type === ty);
  assert.ok(s, `world has a ${ty} site`);
  return s;
};
const nearOrbs = (w, s, r = 110) => [...w.orbs.values()].filter(o => o && Math.hypot(o.x - s.x, o.y - s.y) <= r);

test('sites module: 50 deterministic sites, all four types, in bounds and off blocked tiles; pure source', () => {
  assert.equal(SITE_COUNT_PER_REGION, 2);
  assert.ok(DISCOVER_RADIUS > 0);
  for (const ty of STYPE_KEYS) {
    const spec = SITE_TYPES[ty];
    assert.ok(spec && spec.n && spec.reward && spec.hazard && spec.d, `${ty} has label, reward, hazard and description`);
  }
  const map = {
    tile: (tx, ty) => ((tx * 7 + ty * 13) % 11 === 0 ? 2 : (tx + ty) % 5 === 0 ? 3 : 0),
    biome: (tx, ty) => (tx + ty) % 12,
    regionAt: (tx, ty) => Math.min(4, Math.floor(ty / 1200)) * 5 + Math.min(4, Math.floor(tx / 1200)),
    regionCenter: i => [((i % 5) + 0.5) * 1200 * 32, (Math.floor(i / 5) + 0.5) * 1200 * 32],
    cellOf: Array.from({ length: 25 }, (_, i) => i),
  };
  const a = buildSites(7, map);
  const b = buildSites(7, map);
  const c = buildSites(8, map);
  assert.equal(a.length, 50);
  assert.deepEqual(a, b, 'same seed gives the same sites');
  assert.notDeepEqual(a, c, 'a different seed moves the sites');
  assert.equal(new Set(a.map(s => s.id)).size, 50);
  assert.deepEqual(
    a.map(s => s.id),
    a.map((_, i) => i),
  );
  for (const s of a) {
    assert.ok(STYPE_KEYS.includes(s.type), `site ${s.id} has a known type`);
    assert.equal(s.radius, DISCOVER_RADIUS);
    assert.ok(s.x >= 128 && s.y >= 128 && s.x <= 6000 * 32 - 128 && s.y <= 6000 * 32 - 128, `site ${s.id} in bounds`);
    assert.ok(![2, 8, 11].includes(map.tile((s.x / 32) | 0, (s.y / 32) | 0)), `site ${s.id} off blocked tile`);
    assert.ok(s.region >= 0 && s.region < 25);
  }
  assert.deepEqual([...new Set(a.map(s => s.type))].sort(), [...STYPE_KEYS].sort());
  const src = fs.readFileSync(new URL('../shared/sites.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(src), 'sites.js is deterministic and DOM-free');
  assert.equal(hash32('a', 1), hash32('a', 1));
  assert.notEqual(hash32('a', 1), hash32('a', 2));
});

test('world builds sites from its seed; every site sits on a non-solid tile and the snapshot lists them', () => {
  const w = world();
  assert.equal(w.sites.length, 50);
  assert.deepEqual(w.sites, buildSites(w.seed, w.world));
  for (const s of w.sites) {
    const t = w.tile(s.x, s.y);
    assert.ok(!SOLID.has(t) && t !== T.LAVA, `site ${s.id} sits on open ground`);
  }
  const snap = w.snapshot();
  assert.equal(snap.sites.length, 50);
  for (const s of snap.sites) {
    assert.equal(typeof s.id, 'number');
    assert.equal(typeof s.x, 'number');
    assert.equal(typeof s.y, 'number');
    assert.ok(STYPE_KEYS.includes(s.t));
    assert.equal(s.r, DISCOVER_RADIUS);
  }
  const round = JSON.parse(JSON.stringify(snap));
  assert.equal(round.sites.length, 50);
});

test('discovery grants each type its reward and hazard once, and shows up in snapshot/mine', () => {
  const w = world();
  const sites = Object.fromEntries(STYPE_KEYS.map(ty => [ty, siteOf(w, ty)]));
  const p = w.addPlayer('explorer', 'charmander', { lvl: 20 });
  p.prot = 0;
  const before = { x: p.x, y: p.y, hp: p.hp, mh: p.mh, exp: p.exp, wilds: [...w.players.values()].filter(q => q.wild).length };

  // Underwater grotto: exp reward, wet + pushed away from the site.
  putAt(w, p, sites.underwater);
  w.fx.length = 0;
  w.tick(1 / 60);
  assert.ok(p.disc.includes(sites.underwater.id), 'underwater site discovered');
  assert.ok(p.exp > before.exp, `underwater rewards exp (${before.exp} -> ${p.exp})`);
  assert.ok(p.wet > 0, 'underwater current wets the explorer');
  assert.ok(Math.hypot(p.x - sites.underwater.x, p.y - sites.underwater.y) > 10, 'underwater current pushes the explorer away');
  assert.ok(w.fx.some(f => f.k === 'disc' && f.id === p.id && f.site === sites.underwater.id && f.ty === 'underwater'));
  assert.ok(
    nearOrbs(w, sites.underwater).some(o => o.k === 'e'),
    'underwater grotto leaves an exp orb',
  );

  // Hidden cave: rare candy + exp orbs, rockfall damage.
  putAt(w, p, sites.cave);
  const hpCave = p.hp;
  w.tick(1 / 60);
  assert.ok(p.disc.includes(sites.cave.id), 'cave discovered');
  assert.ok(p.hp < hpCave, `cave rockfall hurts (${hpCave} -> ${p.hp})`);
  assert.ok(p.hp >= hpCave - Math.ceil(p.mh * SITE_TYPES.cave.dmg) - 1, 'rockfall is about 8% max HP');
  assert.ok(
    nearOrbs(w, sites.cave).some(o => o.k === 'rare-candy'),
    'cave spawns a rare candy',
  );
  assert.ok(nearOrbs(w, sites.cave).filter(o => o.k === 'e').length >= 2, 'cave spawns exp orbs');

  // Ancient ruin: held-item cache + exp orbs, sleep trap.
  putAt(w, p, sites.ruin);
  p.status = null;
  w.tick(1 / 60);
  assert.ok(p.disc.includes(sites.ruin.id), 'ruin discovered');
  assert.equal(p.status, 'sleep', 'ruin trap puts the explorer to sleep');
  const ruinOrbs = nearOrbs(w, sites.ruin);
  assert.ok(
    ruinOrbs.some(o => o.k === 'rare-candy' || !['e', 'rare-candy'].includes(o.k)),
    'ruin leaves a held-item cache or rare candy',
  );
  assert.ok(ruinOrbs.filter(o => o.k === 'e').length >= 2, 'ruin leaves exp orbs');

  // Secret island: rare candy + held-item cache + exp orbs, ambush wilds.
  putAt(w, p, sites.island);
  w.tick(1 / 60);
  assert.ok(p.disc.includes(sites.island.id), 'island discovered');
  const wilds = [...w.players.values()].filter(q => q.wild);
  assert.equal(wilds.length, before.wilds + SITE_TYPES.island.wilds, 'island ambush spawns two wilds');
  for (const q of wilds.filter(q => Math.hypot(q.x - sites.island.x, q.y - sites.island.y) <= 150)) assert.ok(q.aggroT > 0, 'ambush wilds target the explorer');
  const islOrbs = nearOrbs(w, sites.island);
  assert.ok(
    islOrbs.some(o => o.k === 'rare-candy'),
    'island spawns a rare candy',
  );
  assert.ok(islOrbs.filter(o => o.k === 'e').length >= 2, 'island spawns exp orbs');

  assert.equal(p.disc.length, 4);
  const snap = w.snapshot();
  const row = snap.p.find(e => e.id === p.id);
  assert.equal(row.disc, 4);
  assert.deepEqual(
    [...row.ds].sort((a, b) => a - b),
    [...p.disc].sort((a, b) => a - b),
  );
  assert.deepEqual(
    [...w.mine(p).disc].sort((a, b) => a - b),
    [...p.disc].sort((a, b) => a - b),
  );
  assert.equal(w.mine(p).sites, 50);
});

test('a site pays out once, only to human trainers, and never while protected', () => {
  const w = world();
  const s = siteOf(w, 'cave');
  const p = w.addPlayer('once', 'charmander', { lvl: 20 });
  p.prot = 0;
  putAt(w, p, s);
  w.tick(1 / 60);
  const disc0 = [...p.disc];
  const orb0 = nearOrbs(w, s, 110).length;
  const hp1 = p.hp;
  w.fx.length = 0;
  w.tick(1 / 60);
  assert.deepEqual(p.disc, disc0, 'no second discovery');
  assert.equal(w.fx.filter(f => f.k === 'disc').length, 0, 'no second discovery fx');
  assert.ok(nearOrbs(w, s, 110).length <= orb0 + 0, 'no extra site reward orbs on revisit');
  assert.ok(p.hp >= hp1 - 1, 'no second rockfall hit');

  // A protected explorer waits: discovery (and its hazard) only fires once the shield drops.
  const q = w.addPlayer('shielded', 'squirtle', { lvl: 20 });
  putAt(w, q, s);
  q.prot = 30;
  const hpQ = q.hp;
  w.tick(1 / 60);
  assert.ok(!q.disc.includes(s.id), 'spawn protection delays discovery');
  assert.equal(q.hp, hpQ, 'protected explorer takes no rockfall');
  q.prot = 0;
  w.tick(1 / 60);
  assert.ok(q.disc.includes(s.id), 'the site is discovered once the shield drops');
  assert.ok(q.hp < hpQ, 'rockfall lands once the shield drops');

  // Wilds, bots and NPCs never discover sites.
  for (const opts of [{ wild: true }, { bot: true }]) {
    const m = w.addPlayer('x', 'pidgey', { lvl: 10, ...opts });
    putAt(w, m, s);
    w.tick(1 / 60);
    assert.deepEqual(m.disc || [], [], 'non-human trainer does not discover sites');
  }
});

test('discoveries survive respawn and the same seed reproduces the same sites and discovery results', () => {
  const w1 = world(77);
  const w2 = world(77);
  assert.deepEqual(w1.sites, w2.sites);
  const s = siteOf(w1, 'ruin');
  const p1 = w1.addPlayer('a', 'charmander', { lvl: 20 });
  const p2 = w2.addPlayer('a', 'charmander', { lvl: 20 });
  putAt(w1, p1, s);
  putAt(w2, p2, s);
  w1.tick(1 / 60);
  w2.tick(1 / 60);
  assert.deepEqual(p1.disc, p2.disc);
  assert.deepEqual(w1.snapshot().sites, w2.snapshot().sites);
  assert.deepEqual(
    w1.fx.filter(f => f.k === 'disc'),
    w2.fx.filter(f => f.k === 'disc'),
  );
  const disc = [...p1.disc];
  let progressDraws = 0;
  const origRoll = w1.roll;
  w1.roll = function (label, source, consumer) {
    if (source === 'progress') progressDraws++;
    return origRoll.call(this, label, source, consumer);
  };
  w1.reset(p1, 'charmander', 5, [p1.x, p1.y]);
  delete w1.roll;
  assert.deepEqual(p1.disc, disc, 'reset (respawn) keeps discovered sites');
  assert.equal(progressDraws, 8, 'reset still draws the same 8 progress-stream values');
  assert.notDeepEqual(world(78).sites, w1.sites, 'another seed builds another site layout');
});
