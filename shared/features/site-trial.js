// 43-1a Site trials (shared): deterministic interior trial started at a discovered site.
// Walk three hash-placed sigils around the site before the timer expires for a bonus reward.
// No world.rand(), Math.random, Date or DOM; state lives in a per-world WeakMap.

import { hash32 } from '../sites.js';

export const TIME = 45;
export const NEED = 3;
export const RING_MIN = 42;
export const RING_MAX = 74;
export const PICK_R = 26;
export const LEAVE_R = 160;
export const CD = 60;
export const EXP_MUL = 2;
export const ORB = 'rare-candy';
export const SALT = 'site-trial';
export const MAX_ROWS = 8;
export const DEFAULT_RADIUS = 70;
export const ENTER_PAD = 40;
export const ORB_DX = 30;

export const MSG = Object.freeze({
  bad: () => 'Site trial unavailable.',
  far: () => 'No hidden site is close enough to start a trial.',
  locked: () => 'Discover this site before starting its trial.',
  busy: () => 'You cannot start a site trial right now.',
  cool: sec => `This site trial is ready again in ${sec}s.`,
  start: n => `Site trial started at ${n}: touch the 3 sigils in order.`,
  step: (k, need) => `Sigil ${k}/${need} touched.`,
  done: exp => `Site trial complete! Bonus ${exp}x EXP, a Rare Candy and +1 bond.`,
  timeout: () => 'Site trial failed: the timer ran out.',
  left: () => 'Site trial failed: you left the site.',
  feed: (name, n) => `${name} completed the trial at ${n}.`,
  busyTrial: () => 'You are already in a site trial.',
  coolTrial: sec => `This site trial is ready again in ${sec}s.`,
});

const T = new WeakMap();

export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

export function alive(world, p) {
  return !!p && !p.dead;
}

export function actor(world, p) {
  const players = world && world.players;
  if (players && typeof players.get === 'function' && p && p.id != null) {
    const real = players.get(p.id);
    if (real) return real;
  }
  return p || null;
}

export function siteOf(world, id) {
  if (!world || !Array.isArray(world.sites)) return null;
  for (const row of world.sites) {
    if (row && row.id === id) return row;
  }
  return null;
}

export function busy(world, me) {
  if (!me) return true;
  return !!(world && (world.over || world.mode === 'br') || me.duel || me.race);
}

export function sigils(world, site) {
  const out = [];
  const seed = world && Number.isFinite(world.seed) ? world.seed | 0 : 0;
  const sid = site && Number.isFinite(site.id) ? site.id | 0 : 0;
  const sx = site && Number.isFinite(site.x) ? site.x : 0;
  const sy = site && Number.isFinite(site.y) ? site.y : 0;
  for (let i = 0; i < NEED; i++) {
    const h = hash32(SALT, seed, sid, i);
    const ang = ((h % 360) * Math.PI) / 180;
    const rad = RING_MIN + ((h >>> 9) % (RING_MAX - RING_MIN + 1));
    out.push({
      x: Math.round(sx + Math.cos(ang) * rad),
      y: Math.round(sy + Math.sin(ang) * rad),
      taken: 0,
    });
  }
  return out;
}

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

function finitePos(me) {
  return !!me && Number.isFinite(me.x) && Number.isFinite(me.y);
}

function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = T.get(world);
  if (!st) {
    st = { R: new Map(), cd: new Map() };
    T.set(world, st);
  }
  return st;
}

function pushTxt(world, id, s) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push({ k: 'txt', id, s });
}

function pushFeed(world, s, x, y) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  const row = { k: 'feed', s };
  if (Number.isFinite(x)) row.x = x;
  if (Number.isFinite(y)) row.y = y;
  world.fx.push(row);
}

function radiusOf(site) {
  return Number.isFinite(site.radius) ? site.radius : DEFAULT_RADIUS;
}

function nearestSite(world, me) {
  let found = null;
  let best = Infinity;
  for (const row of world.sites) {
    if (!row || row.id == null) continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const d = Math.hypot(me.x - row.x, me.y - row.y);
    const lim = radiusOf(row) + ENTER_PAD;
    if (d <= lim && d < best) {
      best = d;
      found = row;
    }
  }
  return found;
}

function cooldownKey(pid, siteId) {
  return pid + ':' + siteId;
}

function pidFromKey(key) {
  const sep = key.indexOf(':');
  return sep < 0 ? key : key.slice(0, sep);
}

function playerFor(world, pid) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return null;
  const direct = players.get(pid);
  if (direct) return direct;
  const num = Number(pid);
  if (Number.isFinite(num) && String(num) === String(pid)) {
    const byNum = players.get(num);
    if (byNum) return byNum;
  }
  return null;
}

function hasPlayer(world, pid) {
  const players = world && world.players;
  if (!players || typeof players.has !== 'function') return false;
  if (players.has(pid)) return true;
  const num = Number(pid);
  return Number.isFinite(num) && String(num) === String(pid) && players.has(num);
}

function startRun(world, me, site, now) {
  const run = {
    site: site.id,
    x: Math.round(site.x),
    y: Math.round(site.y),
    end: now + TIME,
    step: 0,
    taken: [0, 0, 0],
    sig: sigils(world, site),
  };
  return run;
}

function failRun(world, st, pid, line) {
  st.R.delete(pid);
  pushTxt(world, pid, line);
}

function completeRun(world, st, pid, pl, run, now) {
  st.R.delete(pid);
  st.cd.set(cooldownKey(pid, run.site), now + CD);
  const rawLvl = typeof world.lvlChunk === 'function' ? world.lvlChunk(pl) : 1;
  const lvl = Number.isFinite(rawLvl) ? rawLvl : 1;
  const exp = lvl * EXP_MUL;
  if (typeof world.gain === 'function') world.gain(pl, exp);
  if (typeof world.spawnOrb === 'function') world.spawnOrb(ORB, run.x + ORB_DX, run.y);
  if (typeof world.gainBond === 'function') world.gainBond(pl, 1);
  pushTxt(world, pid, MSG.done(EXP_MUL));
  pushFeed(world, MSG.feed(pl.name || 'A trainer', 'site trial'), run.x, run.y);
}

function pruneCooldowns(world, st, now) {
  const players = world && world.players;
  const canCheck = !!(players && typeof players.has === 'function');
  for (const [key, exp] of st.cd) {
    if (!Number.isFinite(exp) || exp <= now) {
      st.cd.delete(key);
      continue;
    }
    if (canCheck && !hasPlayer(world, pidFromKey(key))) {
      st.cd.delete(key);
    }
  }
}

function activePlayerTrial(world, pid) {
  const pl = playerFor(world, pid);
  if (!pl) return null;
  if (!isHuman(pl) || pl.dead || busy(world, pl)) return null;
  if (!finitePos(pl)) return null;
  return pl;
}

function checkSigil(world, st, pid, pl, run, now) {
  const s = run.sig[run.step];
  if (!s) return;
  if (Math.hypot(pl.x - s.x, pl.y - s.y) > PICK_R) return;
  s.taken = 1;
  run.taken[run.step] = 1;
  run.step++;
  if (run.step < NEED) {
    pushTxt(world, pid, MSG.step(run.step, NEED));
    return;
  }
  completeRun(world, st, pid, pl, run, now);
}

function tickRun(world, st, pid, run, now) {
  const pl = playerFor(world, pid);
  if (!pl || !isHuman(pl) || pl.dead || busy(world, pl)) {
    if (pl && isHuman(pl)) failRun(world, st, pid, MSG.left());
    else st.R.delete(pid);
    return;
  }
  if (now >= run.end) {
    failRun(world, st, pid, MSG.timeout());
    return;
  }
  if (!finitePos(pl)) return;
  if (Math.hypot(pl.x - run.x, pl.y - run.y) > LEAVE_R) {
    failRun(world, st, pid, MSG.left());
    return;
  }
  checkSigil(world, st, pid, pl, run, now);
}

export function init(world) {
  stateOf(world);
}

export function input(world, p, msg) {
  if (!msg || msg.op !== 'enter') return;
  const me = actor(world, p);
  if (!isHuman(me) || me.dead || me.id == null) return;
  if (!finitePos(me)) return;
  if (!world || !Array.isArray(world.sites) || !world.fx || typeof world.fx.push !== 'function') return;
  const st = stateOf(world);
  if (!st) return;
  const now = nowOf(world);
  if (busy(world, me)) {
    pushTxt(world, me.id, MSG.busy());
    return;
  }
  if (st.R.has(me.id)) {
    pushTxt(world, me.id, MSG.busyTrial());
    return;
  }
  const site = nearestSite(world, me);
  if (!site) {
    pushTxt(world, me.id, MSG.far());
    return;
  }
  if (!Array.isArray(me.disc) || !me.disc.includes(site.id)) {
    pushTxt(world, me.id, MSG.locked());
    return;
  }
  const key = cooldownKey(me.id, site.id);
  const exp = st.cd.get(key);
  if (exp != null && exp > now) {
    pushTxt(world, me.id, MSG.cool(Math.ceil(exp - now)));
    return;
  }
  const run = startRun(world, me, site, now);
  st.R.set(me.id, run);
  pushTxt(world, me.id, MSG.start(site.n || 'Site'));
  pushFeed(world, MSG.feed(me.name || 'A trainer', site.n || 'site'), run.x, run.y);
}

export function tick(world, dt) {
  if (!world) return;
  const st = T.get(world);
  if (!st) return;
  const now = nowOf(world);
  for (const [pid, run] of st.R) {
    tickRun(world, st, pid, run, now);
  }
  pruneCooldowns(world, st, now);
}

export function snapshot(world) {
  const st = world && (typeof world === 'object' || typeof world === 'function') ? T.get(world) : null;
  if (!st) return { r: [] };
  const now = nowOf(world);
  const rows = [];
  for (const [pid, run] of st.R) {
    if (rows.length >= MAX_ROWS) break;
    if (!playerFor(world, pid)) continue;
    const takenMask = run.sig.reduce((m, s, i) => m | (s.taken ? 1 << i : 0), 0);
    const s0 = run.sig[0] || { x: 0, y: 0 };
    const s1 = run.sig[1] || { x: 0, y: 0 };
    const s2 = run.sig[2] || { x: 0, y: 0 };
    const pidNum = Number.isFinite(Number(pid)) ? Number(pid) : 0;
    const siteNum = Number.isFinite(Number(run.site)) ? Number(run.site) : 0;
    rows.push([
      pidNum,
      siteNum,
      run.x,
      run.y,
      run.step,
      Math.max(0, Math.ceil(run.end - now)),
      takenMask,
      s0.x,
      s0.y,
      s1.x,
      s1.y,
      s2.x,
      s2.y,
    ]);
  }
  return { r: rows };
}

export default { id: 'site-trial', on: true, init, tick, input, snapshot };
