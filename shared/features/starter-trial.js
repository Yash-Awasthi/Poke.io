// Starter Trial and Rally (requirement 6): a fresh human trainer (no KOs, level <= 6) is greeted by
// a level 5 rival wild of a type their starter beats, spawned nearby with a short protection window.
// When two or more humans fight within 360 px, both enter Rally and their bench partner assist
// cooldowns tick down 35% faster so partners join the group fight more often.
import { typeMul } from '../rules.js';
import { hash32 } from '../chunkgen.js';

export const TRIAL = Object.freeze({
  lvl: 5,
  spawnMin: 260,
  spawnMax: 420,
  radius: 360,
  prot: 1.6,
  aggroT: 30,
  rallyDebt: 0.35,
  startAfter: 45,
  announceFor: 8,
});

const worldStates = new WeakMap();

function init(world) {
  if (!world || typeof world !== 'object') return;
  worldStates.set(world, { players: new Map() });
}

function worldState(world) {
  if (!world || typeof world !== 'object') return null;
  let ws = worldStates.get(world);
  if (!ws) {
    ws = { players: new Map() };
    worldStates.set(world, ws);
  }
  return ws;
}

function isInactive(world) {
  return world.mode === 'br' || !!world.quiet || world.over > 0;
}

function isHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead && p.hp > 0 && Number.isFinite(p.x) && Number.isFinite(p.y));
}

function playerList(world) {
  return world && world.players && typeof world.players.values === 'function' ? [...world.players.values()] : [];
}

function getPlayer(world, id) {
  return world && world.players && typeof world.players.get === 'function' ? world.players.get(id) : null;
}

function pushFx(world, fx) {
  if (world && Array.isArray(world.fx)) world.fx.push(fx);
}

function spName(world, p) {
  return typeof world.spName === 'function' ? world.spName(p) : String(p?.sp ?? '');
}

function formFor(world, sp, p) {
  return typeof world.formFor === 'function' ? world.formFor(sp, p.rf) : sp;
}

function playerState(world, p) {
  const ws = worldState(world);
  if (!ws) return null;
  let st = ws.players.get(p.id);
  if (!st) {
    st = { done: false, rivalId: 0, tries: 0, rally: false, doneT: -99 };
    ws.players.set(p.id, st);
  }
  return st;
}

function pickRival(world, p, tries) {
  const d = world.d;
  if (!d || typeof d !== 'object' || !Array.isArray(world.starters)) return null;
  const ownType = Array.isArray(p.types) ? p.types[0] : d.pokemon?.[p.form || p.sp]?.t?.[0];
  const candidates = world.starters.filter(sp => {
    if (sp === p.sp) return false;
    const pk = d.pokemon?.[formFor(world, sp, p)];
    return Array.isArray(pk?.t);
  });
  if (!candidates.length) return null;
  let preferred = [];
  if (d.types) {
    preferred = candidates.filter(sp => {
      const pk = d.pokemon[formFor(world, sp, p)];
      return typeMul(d.types, ownType, pk.t) >= 1.5;
    });
  }
  const pool = preferred.length ? preferred : candidates;
  const h = hash32(world.seed, 'trial', p.id, tries) >>> 0;
  return pool[h % pool.length];
}

function spawnRival(world, p, st) {
  if (st.done || st.rivalId) return;
  if (!(world.time >= TRIAL.startAfter)) return;
  if ((p.kills || 0) !== 0 || (p.lvl || 1) > 6 || p.duel) return;
  if (typeof world.addPlayer !== 'function' || typeof world.nearSpot !== 'function' || !Array.isArray(world.starters)) return;
  const sp = pickRival(world, p, st.tries);
  if (sp == null) return;
  const spot = world.nearSpot(p, p.x, p.y, TRIAL.spawnMin, TRIAL.spawnMax);
  if (!Array.isArray(spot) || !Number.isFinite(spot[0]) || !Number.isFinite(spot[1])) return;
  const w = world.addPlayer('', sp, { wild: true, lvl: TRIAL.lvl, at: spot });
  if (!w) return;
  w.aggro = p.id;
  w.aggroT = TRIAL.aggroT;
  st.rivalId = w.id;
  st.tries++;
  p.prot = Math.max(p.prot || 0, TRIAL.prot);
  pushFx(world, { k: 'feed', s: 'A rival ' + spName(world, w) + ' wants to test your ' + spName(world, p) + '!' });
  pushFx(world, { k: 'txt', id: p.id, s: 'Starter Trial' });
}

function updateRally(world, p, st, dt) {
  let nearHumans = 0;
  for (const q of playerList(world)) {
    if (!q || q === p || q.dead || q.wild || q.npc || q.bot) continue;
    if (Math.hypot(q.x - p.x, q.y - p.y) <= TRIAL.radius) nearHumans++;
  }
  st.rally = nearHumans >= 1 && !p.duel;
  if (st.rally && Array.isArray(p.supCds) && Array.isArray(p.party)) {
    const step = TRIAL.rallyDebt * (Number.isFinite(dt) ? dt : 0);
    for (let i = 0; i < p.supCds.length; i++) {
      if (p.supCds[i] > 0) p.supCds[i] = Math.max(0, p.supCds[i] - step);
    }
  }
}

function playerTick(world, p, dt) {
  if (!world || !isHuman(p)) return;
  if (isInactive(world)) return;
  const st = playerState(world, p);
  if (!st) return;
  spawnRival(world, p, st);
  if (st.rivalId && !getPlayer(world, st.rivalId)) st.rivalId = 0;
  updateRally(world, p, st, dt);
}

function complete(world, pid, st) {
  st.done = true;
  st.rivalId = 0;
  st.doneT = world.time;
  const p = getPlayer(world, pid);
  if (!p) return;
  const amt = Math.max(5, 2 * (typeof world.lvlChunk === 'function' ? world.lvlChunk(p) : 5));
  if (typeof world.gain === 'function') world.gain(p, amt);
  pushFx(world, { k: 'feed', s: 'Starter Trial cleared! ' + spName(world, p) + ' is ready for the wilds. (+' + amt + ' exp)' });
  pushFx(world, { k: 'txt', id: p.id, s: 'Trial cleared!' });
}

function onEvent(world, ev) {
  if (!world || isInactive(world)) return;
  if (ev?.k !== 'ko' || ev.w !== 1) return;
  const ws = worldStates.get(world);
  if (!ws) return;
  if (ev.by == null) return;
  let pid = ev.by;
  let st = ws.players.get(ev.by);
  if (!st || st.rivalId !== ev.id) {
    st = null;
    for (const [id, s] of ws.players) {
      if (s.rivalId === ev.id && id === ev.by) {
        pid = id;
        st = s;
        break;
      }
    }
  }
  if (!st || st.rivalId !== ev.id) return;
  complete(world, pid, st);
}

function input(world, p, msg) {
  if (!world || !p) return;
  if (msg?.act !== 'dismiss') return;
  const ws = worldState(world);
  if (!ws) return;
  const st = ws.players.get(p.id) || { done: false, rivalId: 0, tries: 0, rally: false, doneT: -99 };
  const s = 'Trial: ' + (st.done ? 'cleared' : st.rivalId ? 'rival incoming' : 'waiting');
  pushFx(world, { k: 'txt', id: p.id, s });
}

function snapshot(world, p) {
  if (!world || isInactive(world)) return null;
  const ws = worldStates.get(world);
  if (!ws) return { v: {} };
  const out = {};
  let count = 0;
  const add = q => {
    if (count >= 6 || !isHuman(q)) return;
    const st = ws.players.get(q.id);
    if (!st) return;
    const key = q.id;
    if (Object.prototype.hasOwnProperty.call(out, key)) return;
    const rival = st.rivalId ? getPlayer(world, st.rivalId) : null;
    const alive = !!(st.rivalId && rival && !rival.dead);
    const pending = !st.done;
    const recent = st.done && world.time - st.doneT <= TRIAL.announceFor;
    if (!pending && !alive && !recent) return;
    const row = { s: st.done ? 2 : st.rivalId ? 1 : 0, r: st.rally ? 1 : 0 };
    if (st.rivalId && rival && Number.isFinite(rival.x) && Number.isFinite(rival.y)) {
      row.x = Math.round(rival.x);
      row.y = Math.round(rival.y);
    }
    out[key] = row;
    count++;
  };
  if (isHuman(p)) add(p);
  for (const q of playerList(world)) add(q);
  return { v: out };
}

export default { id: 'starter-trial', on: true, init, playerTick, input, snapshot, onEvent };
