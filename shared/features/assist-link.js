import { ASSIST } from '../rules.js';

export const SYNC = Object.freeze({ window: 5, need: 3, cover: 1.2, callCd: 12, cap: 3, checkEvery: 0.25 });

const STATES = new WeakMap();

function stateOf(world) {
  let st = STATES.get(world);
  if (!st) {
    st = { players: new Map() };
    STATES.set(world, st);
  }
  return st;
}

function playerState(st, p) {
  const key = p.id ?? p;
  let row = st.players.get(key);
  if (!row) {
    row = { n: 0, t: 0, sup: -1, pref: 0, readyAt: 0, calls: 0 };
    st.players.set(key, row);
  }
  return row;
}

function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot && Array.isArray(p.party) && p.party.length > 0;
}

function fxPush(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

function pushTxt(world, p, s) {
  fxPush(world, { k: 'txt', id: p.id, s });
}

function snapshotText() {
  return (
    'Partner Sync: ' +
    SYNC.need +
    ' assists in ' +
    SYNC.window +
    's -> ' +
    SYNC.cover +
    's cover; assist roll ' +
    ASSIST.tick +
    's, cooldown ' +
    ASSIST.cooldown +
    's; call cooldown ' +
    SYNC.callCd +
    's'
  );
}

function init(world) {
  if (world && typeof world === 'object') stateOf(world);
}

function onEvent(world, ev) {
  if (!world || !ev || ev.k !== 'assist') return;
  if (!Number.isFinite(ev.id) || !Number.isFinite(ev.sup)) return;
  const p = world.players?.get?.(ev.id);
  if (!p || p.wild || p.npc) return;
  const st = stateOf(world);
  const row = playerState(st, p);
  const cont = row.t > 0 && world.time - row.t <= SYNC.window;
  row.n = Math.min(SYNC.cap, (cont ? row.n : 0) + 1);
  row.t = world.time;
  row.sup = ev.sup;
  if (row.n >= SYNC.need) {
    row.n = 0;
    row.t = 0;
    if (!p.duel) p.shield = Math.max(p.shield || 0, SYNC.cover);
    pushTxt(world, p, 'Partner cover!');
    if (!p.bot) {
      const partnerName = world.d?.species?.[p.party?.[ev.sup]?.sp]?.n || 'Partner';
      const who = world.label ? world.label(p) : p.name;
      fxPush(world, { k: 'feed', s: partnerName + ' covers ' + who + '! (Partner Sync)' });
    }
  }
}

function playerTick(world, p, dt) {
  if (!world || !p || p.wild || p.npc || p.bot || p.dead) return;
  if (!Array.isArray(p.party) || !p.party.length) return;
  const st = stateOf(world);
  const row = playerState(st, p);
  if (row.n > 0 && (world.time - row.t > SYNC.window || p.duel)) {
    row.n = 0;
    row.t = 0;
  }
  row.pref = Math.max(0, Math.min(p.party.length - 1, row.pref | 0));
}

function input(world, p, msg) {
  if (!world || !p || !msg) return;
  if (!isHuman(p) || p.dead) return;
  const st = stateOf(world);
  const row = playerState(st, p);
  if (msg.act === 'cycle') {
    const len = p.party.length;
    row.pref = Number.isInteger(msg.i) ? ((msg.i % len) + len) % len : (row.pref + 1) % len;
    pushTxt(world, p, 'Assist call: partner ' + (row.pref + 1));
    return;
  }
  if (msg.act === 'call') {
    const left = Math.max(0, (row.readyAt || 0) - world.time);
    if (left > 0) return pushTxt(world, p, 'Call recharging (' + Math.ceil(left) + 's)');
    const i = Math.max(0, Math.min(p.party.length - 1, row.pref | 0));
    const m = p.party[i];
    if (!m || m.fainted || (m.hp ?? m.mh) <= 0) return pushTxt(world, p, 'That partner is out');
    if (Array.isArray(p.supCds)) p.supCds[i] = 0;
    row.readyAt = world.time + SYNC.callCd;
    row.calls++;
    pushTxt(world, p, (world.d?.species?.[m.sp]?.n || 'Partner') + ' is on call!');
  }
}

function snapshot(world, p) {
  const v = {};
  if (!world) return { v, txt: snapshotText() };
  const st = stateOf(world);
  const seen = new Set();
  let count = 0;
  const now = Number.isFinite(world.time) ? world.time : 0;
  const add = q => {
    if (count >= 6 || !isHuman(q) || seen.has(q.id)) return;
    seen.add(q.id);
    const row = playerState(st, q);
    const len = q.party.length;
    v[String(q.id)] = {
      n: Math.max(0, Math.min(SYNC.need - 1, row.n | 0)),
      p: Math.max(0, Math.min(len - 1, row.pref | 0)),
      c: Math.ceil(Math.max(0, (row.readyAt || 0) - now)),
      s: Number.isInteger(row.sup) ? row.sup : -1,
      k: Math.min(99, Math.max(0, Math.floor(row.calls || 0))),
    };
    count++;
  };
  const list = world.players;
  if (list && typeof list.values === 'function') {
    for (const q of list.values()) {
      add(q);
      if (count >= 6) break;
    }
  }
  if (p && count < 6) add(p);
  return { v, txt: snapshotText() };
}

export default { id: 'assist-link', on: true, init, playerTick, input, snapshot, onEvent };
