// BR-COOP (user_requirement.md item 26): co-op dungeon expeditions (first slice) with seeded waves and shared rewards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { COOP, COOP_FEED, COOP_RULE, COOP_THEMES, expeditionFoeCount, expeditionFoeLevel, expeditionTheme, hash32 } from '../shared/coop.js';
import { createRoom, encodeSnapshot } from '../server/room.mjs';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const quiet = { log() {}, warn() {} };

const mk = (seed = 20261219, opts = {}) => {
  const w = new World(data, { seed, wilds: 0, events: false, story: false, trainers: false, ...opts });
  w.players.clear();
  return w;
};
const atSite = (w, site, name = 'Hero', lvl = 20) => {
  const sp = w.starters[0];
  const p = w.addPlayer(name, sp, { lvl });
  w.place(p, sp, sp, lvl, site.x, site.y);
  p.prot = 0;
  p.calm = 5;
  return p;
};
const farPoint = (w, site) => {
  for (const [dx, dy] of [
    [420, 0],
    [0, 420],
    [-420, 0],
    [0, -420],
    [700, 700],
    [-700, -700],
  ]) {
    const p = { x: site.x + dx, y: site.y + dy };
    if (!w.expeditionSiteAt(p)) return [p.x, p.y];
  }
  throw new Error('no far point from sites');
};
const killFoes = (w, killer) => {
  const e = w.exp;
  const ids = [...e.foes];
  for (const id of ids) {
    const foe = w.players.get(id);
    assert.ok(foe && foe.wild, 'foe is a live wild');
    w.ko(foe, killer);
  }
  return e.foes.length;
};
const rareCandyCount = w => [...w.orbs.values()].filter(o => o.k === 'rare-candy').length;
const countRand = w => {
  let n = 0;
  const r = w.rand;
  w.rand = () => {
    n++;
    return r();
  };
  return () => {
    w.rand = r;
    return n;
  };
};
const countProgressRolls = w => {
  let n = 0;
  const orig = w.roll;
  w.roll = function (label, source, consumer) {
    if (source === 'progress') n++;
    return orig.call(this, label, source, consumer);
  };
  return () => {
    delete w.roll;
    return n;
  };
};
function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    readyState: 1,
    sent,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    send(s) {
      sent.push(JSON.parse(s));
    },
    close() {
      this.readyState = 3;
    },
    fire(ev, arg) {
      handlers[ev]?.(arg);
    },
    last(type) {
      return sent.filter(m => m.t === type).at(-1);
    },
  };
}

test('coop module: constants, themes, feeds, helpers and sources are pure and frozen', () => {
  assert.ok(Object.isFrozen(COOP) && Object.isFrozen(COOP_THEMES) && Object.isFrozen(COOP_FEED));
  assert.deepEqual({ ...COOP }, { radius: 300, siteRange: 140, waves: 3, time: 150, clearExp: 8, lvlPad: 2, waveStep: 2, crewCandy: 1, maxFoes: 5, joinFeed: true });
  assert.equal(COOP_THEMES.length, 4);
  assert.deepEqual(
    COOP_THEMES.map(t => t.site),
    ['cave', 'ruin', 'underwater', 'island'],
  );
  for (const t of COOP_THEMES) {
    assert.ok(Object.isFrozen(t) && Array.isArray(t.types) && Object.isFrozen(t.types) && t.id && t.n && t.desc);
    assert.equal(t.types.length >= 2, true);
  }
  assert.equal(new Set(COOP_THEMES.map(t => t.id)).size, 4);
  assert.equal(typeof COOP_RULE, 'string');
  assert.match(COOP_FEED.start('Cavern Delve', 'Hidden Cave'), /Cavern Delve expedition started at Hidden Cave/);
  assert.equal(COOP_FEED.join('Ash'), 'Ash joined the expedition!');
  assert.match(COOP_FEED.wave(2, 3, 3), /wave 2\/3: 3 foes/);
  assert.equal(COOP_FEED.clear('Cavern Delve', 'Ash'), 'Expedition cleared! Ash conquered the Cavern Delve.');
  assert.equal(COOP_FEED.clear('Cavern Delve'), 'Expedition cleared: Cavern Delve.');
  assert.match(COOP_FEED.timeout('Ruin Descent'), /ran out of time/);
  assert.match(COOP_FEED.left('Ruin Descent'), /no one left/);
  assert.equal(hash32('exp', 1), hash32('exp', 1));
  assert.notEqual(hash32('exp', 1), hash32('exp', 2));
  for (const rel of ['../shared/coop.js', '../shared/world/coop.js']) {
    const s = src(rel);
    assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), `${rel} is deterministic and DOM-free`);
  }
  // Theme mapping: known site types map directly; unknown types hash-pick deterministically; junk falls back.
  assert.equal(expeditionTheme({ type: 'cave', id: 1 }).id, 'cavern');
  assert.equal(expeditionTheme({ type: 'ruin', id: 2 }).id, 'ruin');
  assert.equal(expeditionTheme({ type: 'underwater', id: 3 }).id, 'grotto');
  assert.equal(expeditionTheme({ type: 'island', id: 4 }).id, 'isle');
  const odd1 = expeditionTheme({ type: 'mystery', id: 9 }, 7);
  const odd2 = expeditionTheme({ type: 'mystery', id: 9 }, 7);
  assert.equal(odd1, odd2);
  assert.ok(COOP_THEMES.includes(odd1));
  assert.equal(expeditionTheme(null, 7), COOP_THEMES[0]);
  // Wave helpers clamp and scale with crew.
  assert.equal(expeditionFoeCount(1, 1), 1);
  assert.equal(expeditionFoeCount(1, 2), 2);
  assert.equal(expeditionFoeCount(2, 3), 3);
  assert.equal(expeditionFoeCount(5, 4), 5, 'capped at maxFoes');
  assert.equal(expeditionFoeLevel(20, 1), 22);
  assert.equal(expeditionFoeLevel(20, 2), 24);
  assert.equal(expeditionFoeLevel(20, 3), 26);
  assert.equal(expeditionFoeLevel(99, 3), 100);
  assert.equal(expeditionFoeLevel(2, 1), 7, 'low reference levels clamp to 5 before the wave pad');
});

test('startExpedition refuses blocked states and needs a nearby site', () => {
  const w = mk();
  const site = w.sites[0];
  const p = atSite(w, site);
  const [fx, fy] = farPoint(w, site);
  p.x = fx;
  p.y = fy;
  w.fx.length = 0;
  assert.equal(w.startExpedition(p), false);
  assert.equal(w.exp, null);
  assert.ok(w.fx.some(f => f.s === COOP_FEED.noSite()));
  p.x = site.x;
  p.y = site.y;
  for (const mutate of [
    q => (q.dead = true),
    q => (q.bot = true),
    q => (q.wild = true),
    q => (q.npc = { kind: 'gym' }),
    q => (q.duel = { id: 1, t: 0 }),
    q => (q.race = { cp: 0, gates: [], t: 0, lim: 60, town: 0 }),
  ]) {
    const q = atSite(w, site, 'Guard');
    mutate(q);
    assert.equal(w.startExpedition(q), false);
    assert.equal(w.exp, null);
    w.players.delete(q.id);
  }
  const br = mk(7, { mode: 'br' });
  const bp = atSite(br, br.sites[0]);
  assert.equal(br.startExpedition(bp), false);
  w.over = 1;
  const over = atSite(w, site, 'Over');
  assert.equal(w.startExpedition(over), false);
  w.over = 0;
});

test('startExpedition builds the seeded first wave from the site theme and level', () => {
  const w = mk(20261219);
  const site = w.sites[0];
  const p = atSite(w, site, 'Hero', 20);
  assert.equal(w.startExpedition(p), true);
  const e = w.exp;
  assert.ok(e);
  assert.equal(e.site, site.id);
  assert.equal(e.x, site.x);
  assert.equal(e.y, site.y);
  assert.equal(e.region, site.region);
  assert.equal(e.theme, expeditionTheme(site, w.seed).id);
  assert.equal(e.wave, 1);
  assert.equal(e.waves, COOP.waves);
  assert.equal(e.t, 0);
  assert.equal(e.lim, COOP.time);
  assert.equal(e.refLvl, 20);
  assert.deepEqual([...e.members], [p.id]);
  assert.equal(e.foes.length, 1, 'solo wave 1 has one foe');
  const foe = w.players.get(e.foes[0]);
  assert.ok(foe && foe.wild && !foe.dead);
  assert.equal(foe.expedition, e.seq);
  assert.equal(foe.expeditionWave, 1);
  assert.equal(foe.lvl, 22);
  assert.ok(Math.hypot(foe.x - site.x, foe.y - site.y) <= 100, 'foe spawns near the site');
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s.includes(COOP_FEED.start(expeditionTheme(site, w.seed).n, site.n || 'site'))));
  // Second player at the site gets the busy refusal while the expedition runs.
  const p2 = atSite(w, site, 'Second');
  w.fx.length = 0;
  assert.equal(w.startExpedition(p2), false);
  assert.ok(w.fx.some(f => f.s === COOP_FEED.busy()));
  assert.equal(w.exp, e, 'the active expedition is unchanged');
});

test('waves advance through all three seeded stages with rising foe counts and levels', () => {
  const w = mk(42);
  const site = w.sites[1];
  const p = atSite(w, site, 'Hero', 20);
  assert.equal(w.startExpedition(p), true);
  const e = w.exp;
  assert.equal(e.foes.length, 1);
  const first = w.players.get(e.foes[0]);
  assert.equal(first.lvl, 22);
  assert.equal(killFoes(w, p), 0, 'KO hook removes the defeated foe');
  assert.equal(e.dmg[p.id], 1, 'killer gets expedition contribution');
  assert.equal(w.stepExpedition(0.1), false);
  assert.equal(e.wave, 2);
  assert.equal(e.foes.length, 2);
  assert.equal(w.players.get(e.foes[0]).lvl, 24);
  assert.equal(killFoes(w, p), 0);
  assert.equal(w.stepExpedition(0.1), false);
  assert.equal(e.wave, 3);
  assert.equal(e.foes.length, 3);
  assert.equal(w.players.get(e.foes[0]).lvl, 26);
  assert.equal(killFoes(w, p), 0);
  assert.equal(e.dmg[p.id], 6, 'every KO is credited');
  assert.equal(w.stepExpedition(0.1), true, 'empty third wave clears the expedition');
  assert.equal(w.exp, null);
});

test('nearby humans auto-join the crew, feed the join line and scale the next wave', () => {
  const w = mk(99);
  const site = w.sites[2];
  const p1 = atSite(w, site, 'Ash', 20);
  assert.equal(w.startExpedition(p1), true);
  const e = w.exp;
  assert.equal(e.foes.length, 1);
  // A human outside the radius does not join; a bot/wild never joins either.
  const [ox, oy] = farPoint(w, site);
  const far = atSite(w, site, 'Far');
  far.x = ox;
  far.y = oy;
  const bot = w.addPlayer('Bot', w.starters[1], { bot: true, lvl: 10, at: [site.x + 40, site.y + 40] });
  w.fx.length = 0;
  w.stepExpedition(0.1);
  assert.deepEqual([...e.members], [p1.id]);
  assert.equal(far.id, far.id);
  // A living human inside the radius joins and emits the join line.
  const p2 = atSite(w, site, 'Misty', 20);
  p2.x = site.x + 60;
  p2.y = site.y;
  w.fx.length = 0;
  w.stepExpedition(0.1);
  assert.ok(e.members.has(p2.id));
  assert.ok(w.fx.some(f => f.k === 'txt' && f.id === p2.id && f.s === COOP_FEED.join('Misty')));
  assert.equal(far && !e.members.has(far.id), true);
  assert.equal(!e.members.has(bot.id), true);
  // Kill the solo-counted first wave and step: wave 2 now gets the crew bonus.
  killFoes(w, p1);
  w.stepExpedition(0.1);
  assert.equal(e.wave, 2);
  assert.equal(e.foes.length, 3, 'wave 2 (2) plus one for a two-member crew');
});

test('clearing pays contributors EXP; crew clears pay a Rare Candy per contributor and skip bystanders', () => {
  // Solo clear: full clear EXP, no Rare Candy.
  const solo = mk(20261219);
  const s1 = solo.sites[0];
  const p = atSite(solo, s1, 'Solo', 20);
  assert.equal(solo.startExpedition(p), true);
  killFoes(solo, p);
  solo.stepExpedition(0.1);
  killFoes(solo, p);
  solo.stepExpedition(0.1);
  killFoes(solo, p);
  const exp0 = p.exp,
    chunk = solo.lvlChunk(p),
    candy0 = rareCandyCount(solo);
  solo.fx.length = 0;
  assert.equal(solo.stepExpedition(0.1), true);
  assert.ok(Math.abs(p.exp - exp0 - chunk * COOP.clearExp) < 1e-6, `solo EXP delta is lvlChunk * ${COOP.clearExp}`);
  assert.equal(rareCandyCount(solo), candy0, 'solo clear pays no crew candy');
  assert.ok(solo.fx.some(f => f.k === 'feed' && f.s.includes(COOP_FEED.clear(expeditionTheme(s1, solo.seed).n, 'Solo')) && Number.isFinite(f.x)));
  assert.ok(solo.fx.some(f => f.k === 'txt' && f.id === p.id && f.s === COOP_FEED.clear(expeditionTheme(s1, solo.seed).n)));
  assert.equal(solo.exp, null);

  // Crew clear: two contributors (plus one bystander member) each get EXP and one Rare Candy; the bystander gets neither.
  const w = mk(20261219);
  const site = w.sites[0];
  const a = atSite(w, site, 'Ash', 20);
  const b = atSite(w, site, 'Misty', 20);
  const c = atSite(w, site, 'Brock', 20);
  assert.equal(w.startExpedition(a), true);
  w.stepExpedition(0.1); // B and C join
  const e = w.exp;
  assert.equal(e.members.size, 3);
  // Wave 1: Ash kills it. Wave 2: Ash and Misty split. Wave 3: Ash and Misty split. Brock never kills.
  killFoes(w, a);
  w.stepExpedition(0.1);
  let ids = [...e.foes];
  w.ko(w.players.get(ids[0]), a);
  w.ko(w.players.get(ids[1]), b);
  w.ko(w.players.get(ids[2]), b);
  w.stepExpedition(0.1);
  ids = [...e.foes];
  for (let i = 0; i < ids.length; i++) w.ko(w.players.get(ids[i]), i % 2 === 0 ? a : b);
  const before = { a: a.exp, b: b.exp, c: c.exp };
  const chunks = { a: w.lvlChunk(a), b: w.lvlChunk(b) };
  const candy1 = rareCandyCount(w);
  assert.equal(w.stepExpedition(0.1), true);
  assert.ok(Math.abs(a.exp - before.a - chunks.a * COOP.clearExp) < 1e-6, 'contributor A paid');
  assert.ok(Math.abs(b.exp - before.b - chunks.b * COOP.clearExp) < 1e-6, 'contributor B paid');
  assert.equal(c.exp, before.c, 'non-contributing bystander not paid');
  assert.equal(rareCandyCount(w), candy1 + 2, 'one Rare Candy per paid contributor');
  assert.deepEqual(Object.keys(e.dmg).sort(), [String(a.id), String(b.id)].sort());
});

test('timeout and empty-crew end clean up waves and pay nothing', () => {
  const w = mk(7);
  const site = w.sites[0];
  const p = atSite(w, site, 'Hero', 20);
  assert.equal(w.startExpedition(p), true);
  const e = w.exp;
  const foeId = e.foes[0];
  assert.ok(w.players.get(foeId));
  const exp0 = p.exp,
    candy0 = rareCandyCount(w);
  w.stepExpedition(COOP.time - 1);
  assert.ok(w.exp, 'still active one second before the limit');
  assert.ok(Math.abs(w.exp.t - (COOP.time - 1)) < 1e-9);
  w.fx.length = 0;
  w.stepExpedition(1.01);
  assert.equal(w.exp, null);
  assert.equal(w.players.get(foeId), undefined, 'living expedition foes are removed on timeout');
  assert.equal(p.exp, exp0);
  assert.equal(rareCandyCount(w), candy0);
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === COOP_FEED.timeout(e.themeName) && Number.isFinite(f.x)));
  // Empty crew: the lone member dies -> expedition ends and cleans up.
  const w2 = mk(8);
  const s2 = w2.sites[0];
  const p2 = atSite(w2, s2);
  w2.startExpedition(p2);
  const e2 = w2.exp;
  const foe2 = e2.foes[0];
  p2.dead = true;
  w2.fx.length = 0;
  w2.stepExpedition(0.1);
  assert.equal(w2.exp, null);
  assert.equal(w2.players.get(foe2), undefined);
  assert.ok(w2.fx.some(f => f.k === 'feed' && f.s === COOP_FEED.left(e2.themeName)));
  assert.equal(w2.expeditionFoeDefeated({}, p2), false, 'no active expedition to report to');
  assert.equal(w2.clearExpedition(), false);
  assert.equal(w2.endExpedition(), false);
});

test('a member dying leaves the expedition running for the other crew member; BR/over cancels', () => {
  const w = mk(11);
  const site = w.sites[0];
  const a = atSite(w, site, 'Ash');
  const b = atSite(w, site, 'Misty');
  w.startExpedition(a);
  w.stepExpedition(0.1);
  const e = w.exp;
  assert.equal(e.members.size, 2);
  a.dead = true;
  w.stepExpedition(0.1);
  assert.equal(w.exp, e, 'crew still has Misty');
  assert.deepEqual(
    w.expeditionMembers().map(q => q.id),
    [b.id],
  );
  w.over = 1;
  w.fx.length = 0;
  w.stepExpedition(0.1);
  assert.equal(w.exp, null, 'finished round cancels');
  assert.ok(w.fx.some(f => f.k === 'feed' && f.s === COOP_FEED.left(e.themeName)));
  // Battle Royale likewise ends an expedition outright (start in ffa, then switch mode).
  const br = mk(12);
  const bp = atSite(br, br.sites[0]);
  assert.equal(br.startExpedition(bp), true);
  br.mode = 'br';
  assert.equal(br.stepExpedition(0.1), true);
  assert.equal(br.exp, null);
});

test('snapshots and mine expose expedition state only while active; room encoding stays clean', () => {
  const w = mk(20261219);
  const site = w.sites[0];
  const p = atSite(w, site, 'Hero');
  const other = atSite(w, site, 'Other');
  other.x = site.x + 800;
  other.y = site.y;
  const rootKeys = Object.keys(w.snapshot()).sort();
  const idleMine = JSON.stringify(w.mine(p));
  const otherRow = JSON.stringify(w.snapshot().p.find(r => r.id === other.id));
  assert.equal(Object.hasOwn(w.snapshot(), 'ex'), false);
  assert.equal(Object.hasOwn(w.mine(p), 'ex'), false);
  const idleWire = JSON.parse(
    encodeSnapshot(w.snapshot()).for(
      w.snapshot().p.find(r => r.id === p.id),
      '',
      w.mine(p),
    ),
  );
  assert.equal(Object.hasOwn(idleWire.c, 'ex'), false);
  assert.equal(Object.hasOwn(idleWire.me, 'ex'), false);
  assert.equal(w.startExpedition(p), true);
  const snap = w.snapshot();
  assert.deepEqual(Object.keys(snap).sort(), [...rootKeys, 'ex'].sort());
  const ex = snap.ex;
  assert.deepEqual(Object.keys(ex).sort(), [
    'boss',
    'bosses',
    'charter',
    'foes',
    'lim',
    'members',
    'r',
    'raid',
    'region',
    'room',
    'rooms',
    'rx',
    'ry',
    'site',
    't',
    'theme',
    'wave',
    'waves',
    'x',
    'y',
  ]);
  assert.equal(ex.x, site.x);
  assert.equal(ex.y, site.y);
  assert.equal(ex.r, COOP.radius);
  assert.equal(ex.wave, 1);
  assert.equal(ex.waves, COOP.waves);
  assert.equal(ex.foes, 1);
  assert.equal(ex.members, 1);
  assert.equal(ex.lim, COOP.time);
  assert.equal(JSON.stringify(snap.p.find(r => r.id === other.id)), otherRow, "other players' rows unchanged");
  const mine = w.mine(p);
  assert.deepEqual(Object.keys(mine.ex).sort(), ['boss', 'charter', 'dmg', 'foes', 'invites', 'kos', 'lim', 'members', 'raid', 'room', 'rooms', 'site', 't', 'theme', 'wave', 'waves']);
  assert.equal(mine.ex.wave, 1);
  assert.equal(Object.hasOwn(w.mine(other), 'ex'), false, 'non-member mine has no exp key');
  const wire = JSON.parse(
    encodeSnapshot(snap).for(
      snap.p.find(r => r.id === p.id),
      '',
      mine,
    ),
  );
  assert.equal(wire.c.ex.wave, 1);
  assert.equal(wire.me.ex.wave, 1);
  assert.ok(!JSON.stringify(wire).includes('undefined'));
  // Once cleared, root and mine return to the idle shape.
  const old = w.exp;
  for (let wave = 1; wave <= COOP.waves; wave++) {
    killFoes(w, p);
    if (wave < COOP.waves) w.stepExpedition(0.1);
  }
  assert.equal(w.stepExpedition(0.1), true);
  assert.equal(w.exp, null);
  assert.equal(Object.hasOwn(w.snapshot(), 'ex'), false);
  assert.equal(Object.hasOwn(w.mine(p), 'ex'), false);
  assert.ok(old);
  assert.equal(JSON.stringify(w.mine(p)).includes('"ex"'), false);
});

test('room coop action starts at a site, rejects malformed ops and ignores spectators', () => {
  const world = mk(9);
  const room = createRoom({ world, bots: 0, log: quiet });
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  const init = ws.last('init');
  const me = world.players.get(init.id);
  const site = world.sites[0];
  const sz = world.expeditionSiteAt(me);
  me.prot = 0;
  const rej0 = room.stats.rejectedMessage;
  ws.fire('message', JSON.stringify({ t: 'coop', op: 'fly' }));
  assert.equal(room.stats.rejectedMessage, rej0 + 1);
  assert.equal(world.exp ?? null, null);
  if (sz) {
    ws.fire('message', JSON.stringify({ t: 'coop', op: 'start' }));
    assert.ok(world.exp, 'coop action starts an expedition when the player stands at a site');
  } else {
    // Move the seated player onto the first site and try again.
    me.x = site.x;
    me.y = site.y;
    ws.fire('message', JSON.stringify({ t: 'coop', op: 'start' }));
    assert.ok(world.exp && world.exp.members.has(me.id), 'coop action started the expedition');
  }
  const view = fakeSocket();
  room.attach(view);
  view.fire('message', JSON.stringify({ t: 'join', name: 'Watcher', sp: 'charmander', spectate: true }));
  assert.equal(room.viewers.has(view), true, 'watcher is a viewer');
  const playersBefore = world.players.size;
  view.fire('message', JSON.stringify({ t: 'coop', op: 'start' }));
  assert.equal(world.players.size, playersBefore, 'spectator creates no player');
  const view2 = fakeSocket();
  room.attach(view2);
  view2.fire('message', JSON.stringify({ t: 'join', name: 'Watcher2', sp: 'charmander', spectate: true }));
  assert.equal(room.viewers.size, 2);
});

test('expeditions are deterministic and only wave spawning draws main RNG', () => {
  const run = seed => {
    const w = mk(seed);
    const site = w.sites[0];
    const p = atSite(w, site, 'Hero', 20);
    const start = countProgressRolls(w);
    w.startExpedition(p);
    const startDraws = start();
    const afterStart = JSON.stringify(w.snapshot());
    // Joining a live wave and stepping without spawning draws nothing.
    const q = atSite(w, site, 'Mate', 20);
    q.x = site.x + 50;
    q.y = site.y;
    const join = countRand(w);
    w.stepExpedition(0.1);
    const joinDraws = join();
    assert.equal(w.exp.members.size, 2);
    killFoes(w, p);
    const afterKill = JSON.stringify(w.snapshot());
    // Spawning the next wave draws 8 per foe (two-person crew: wave 2 = 3 foes).
    const spawn = countProgressRolls(w);
    w.stepExpedition(0.1);
    const spawnDraws = spawn();
    const afterWave2 = JSON.stringify(w.snapshot());
    return { startDraws, joinDraws, spawnDraws, afterStart, afterKill, afterWave2, mine: JSON.stringify(w.mine(p)), wave: w.exp.wave, foes: w.exp.foes.length, theme: w.exp.theme };
  };
  const a = run(20261219);
  const b = run(20261219);
  assert.deepEqual(a, b, 'same seed and actions give identical state');
  assert.equal(a.startDraws, 8, 'wave 1 spawns one foe through addPlayer (8 progress draws)');
  assert.equal(a.joinDraws, 0, 'joining a live wave draws no RNG');
  assert.equal(a.spawnDraws, 24, 'next wave spawns three foes (crew bonus) at 8 progress draws each');
  assert.equal(a.wave, 2);
  assert.equal(a.foes, 3, 'crew bonus applied to wave 2');
  // Final clear and timeout cleanup draw nothing either.
  const w = mk(3);
  const site = w.sites[0];
  const p = atSite(w, site);
  w.startExpedition(p);
  for (let wave = 1; wave <= COOP.waves; wave++) {
    killFoes(w, p);
    if (wave < COOP.waves) w.stepExpedition(0.1);
  }
  const clearDraws = countRand(w);
  w.stepExpedition(0.1);
  assert.equal(clearDraws(), 0, 'clear rewards draw no main RNG');
  const w2 = mk(4);
  const p2 = atSite(w2, w2.sites[0]);
  w2.startExpedition(p2);
  const timeoutDraws = countRand(w2);
  w2.stepExpedition(COOP.time + 1);
  assert.equal(timeoutDraws(), 0, 'timeout cleanup draws no main RNG');
});

test('client and room wiring: KeyE, coop wrappers, schema/action, badges, map line and renderer marker', () => {
  const main = src('../public/js/main.js');
  assert.ok(main.includes("else if (e.code === 'KeyE' && e.shiftKey && !e.repeat) src.coop();"));
  assert.ok(main.includes('EXPEDITION ${me.ex.wave}/${me.ex.waves}'));
  assert.ok(main.includes('Expedition: stand at a hidden exploration site and press Shift+E'));
  assert.ok(main.includes('me.ex ? `E:${me.ex.wave}:${me.ex.foes}:${Math.ceil(me.ex.lim - me.ex.t)}`'));
  const off = src('../public/js/offline.js');
  assert.ok(/coop\(\)\s*\{\s*this\.w\.startExpedition\(this\.me\);\s*\}/.test(off));
  const net = src('../public/js/net.js');
  assert.ok(net.includes("coop() {\n    this.send({ t: 'coop', op: 'start' });\n  }"));
  const room = src('../server/room.mjs');
  assert.ok(room.includes("coop: m => m.op === 'start'"));
  assert.ok(room.includes('coop: (m, p) => world.startExpedition(p)'));
  assert.ok(room.replace(/\s+/g, ' ').includes('ev: snap.ev, ex: snap.ex'));
  const rend = src('../public/js/render.js');
  const basesSrc = src('../public/js/render-world-art-bases.js');
  assert.ok(rend.includes('drawExpeditionMarker(g, snap.ex, now, z)'));
  assert.ok(basesSrc.includes('function drawExpeditionMarker('));
  // Renderer marker uses only FX_TOKENS colours (no raw hex/rgb inside the helper).
  const helper = basesSrc.slice(basesSrc.indexOf('function drawExpeditionMarker('));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(helper), 'drawExpeditionMarker has no raw colours');
  const core = src('../shared/world/core.js');
  assert.ok(core.includes('if (this.exp) this.stepExpedition(dt);'));
  assert.ok(core.includes('this.exp = null;'));
  const snap = src('../shared/world/snapshot.js');
  assert.ok(snap.includes('...(this.exp ? { ex: this.expeditionSnapshot() } : {})'));
  assert.ok(snap.includes('...(this.exp && this.exp.members && this.exp.members.has(p.id) ? { ex: this.expeditionMine(p) } : {})'));
  const html = src('../public/index.html');
  assert.ok(!html.includes('coopBtn') && !html.includes('Expedition'), 'no new HTML buttons/ids');
});
