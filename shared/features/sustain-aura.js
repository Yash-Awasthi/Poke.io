import { HOT, OWN_AOE } from '../rules.js';

export const SUSTAIN = Object.freeze({
  spillHl: 4,
  spillCd: 6,
  braceHl: 3,
  braceCd: 8,
  windShield: 1.2,
  windCd: 10,
  stackCap: HOT.maxStacks,
  announceCd: 3,
});

// Per-world, per-player state. WeakMap keyed by the world so each match gets fresh cooldown timers.
const WORLDS = new WeakMap();

function freshState() {
  return { spillAt: 0, braceAt: 0, windAt: 0, said: 0, spills: 0, braces: 0, winds: 0 };
}

function worldState(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let map = WORLDS.get(world);
  if (!map) {
    map = new Map();
    WORLDS.set(world, map);
  }
  return map;
}

function stateOf(world, p) {
  const map = worldState(world);
  if (!map) return freshState();
  const key = p && typeof p === 'object' ? (p.id ?? p) : p;
  let st = map.get(key);
  if (!st) {
    st = freshState();
    map.set(key, st);
  }
  return st;
}

function benchOf(p) {
  return Array.isArray(p?.party)
    ? p.party.filter(m => m && !m.fainted && (m.hp ?? m.mh) > 0 && (m.mh || 0) > 0)
    : [];
}

function now(world) {
  const t = world?.time;
  return typeof t === 'number' && Number.isFinite(t) ? t : 0;
}

function isHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot);
}

function isLiveHuman(p) {
  return isHuman(p) && !p.dead && (p.hp ?? 0) > 0;
}

// Push an event onto the world's outgoing channel. The world exposes either a fx/events array or an emitter.
function pushEvent(world, ev) {
  if (!world || !ev) return;
  if (Array.isArray(world.fx)) {
    world.fx.push(ev);
    return;
  }
  if (typeof world.emit === 'function') {
    world.emit(ev);
    return;
  }
  if (typeof world.pushEvent === 'function') {
    world.pushEvent(ev);
    return;
  }
  if (Array.isArray(world.events)) {
    world.events.push(ev);
    return;
  }
  if (Array.isArray(world.ev)) world.ev.push(ev);
}

function init(world) {
  worldState(world);
}

function onEvent(world, ev) {
  if (!world || !ev) return;
  const a = world.players?.get?.(ev.id);
  if (!a || a.dead || a.wild || a.npc || !a.party) return;
  if (typeof world.applyHot !== 'function') return;
  if (a.bot) return;

  const t = now(world);
  const st = stateOf(world, a);

  if (ev.k === 'heal') {
    if (t < (st.spillAt || 0)) return;
    const bench = benchOf(a);
    if (!bench.length) return;
    for (const m of bench) world.applyHot(m, 'spillover', SUSTAIN.spillHl, a);
    st.spillAt = t + SUSTAIN.spillCd;
    st.spills++;
    if (t >= (st.said || 0)) {
      const n = bench.length;
      pushEvent(world, {
        k: 'feed',
        s: n + ' partner' + (n > 1 ? 's share' : ' shares') + ' the healing (Spillover)',
      });
      st.said = t + SUSTAIN.announceCd;
    }
    return;
  }

  if (ev.k === 'aoe' || ev.k === 'quake') {
    const dm = world.d?.moves?.[ev.mv];
    if (!dm || dm.c === 'status') return;
    if (t < (st.braceAt || 0)) return;
    const bench = benchOf(a);
    if (!bench.length) return;
    for (const m of bench) world.applyHot(m, 'brace', SUSTAIN.braceHl, a);
    st.braceAt = t + SUSTAIN.braceCd;
    st.braces++;
    pushEvent(world, { k: 'txt', id: a.id, s: 'Brace and mend!' });
  }
}

function playerTick(world, p, dt) {
  if (!world || !isLiveHuman(p)) return;
  if (!Array.isArray(p.hots) || p.hots.length < SUSTAIN.stackCap) return;

  const t = now(world);
  const st = stateOf(world, p);
  if (t < (st.windAt || 0)) return;

  p.hots.shift();
  p.shield = Math.max(p.shield || 0, SUSTAIN.windShield);
  st.windAt = t + SUSTAIN.windCd;
  st.winds++;
  pushEvent(world, { k: 'txt', id: p.id, s: 'Second Wind!' });
  const who = typeof world.label === 'function' ? world.label(p) : p.name;
  pushEvent(world, { k: 'feed', s: who + ' gains Second Wind!' });
}

function input(world, p, msg) {
  if (!msg || msg.act !== 'info') return;
  if (!world || !isLiveHuman(p)) return;

  const t = now(world);
  const st = stateOf(world, p);
  const n = Array.isArray(p.hots) ? p.hots.length : 0;
  const left = at => Math.ceil(Math.max(0, (at || 0) - t));
  pushEvent(world, {
    k: 'txt',
    id: p.id,
    s:
      'Sustain: HoT ' + n + '/' + SUSTAIN.stackCap +
      ', Spillover in ' + left(st.spillAt) + 's' +
      ', Brace in ' + left(st.braceAt) + 's',
  });
}

function snapshot(world, p) {
  const v = {};
  if (!world) return { v };
  const t = now(world);
  const seen = new Set();
  const rows = [];

  const collect = q => {
    if (!q || typeof q !== 'object' || seen.has(q)) return;
    seen.add(q);
    rows.push(q);
  };

  const players = world.players;
  if (players) {
    if (typeof players.values === 'function') {
      for (const q of players.values()) collect(q);
    } else if (Array.isArray(players)) {
      for (const q of players) collect(q);
    }
  }
  collect(p);

  let count = 0;
  for (const q of rows) {
    if (count >= 6) break;
    if (!isHuman(q) || q.id == null) continue;
    const hots = Array.isArray(q.hots) ? q.hots : [];
    const bench = benchOf(q);
    const hasParty = Array.isArray(q.party) && q.party.length > 0;
    if (!hots.length && !hasParty) continue;
    const st = stateOf(world, q);
    const h = Math.max(0, Math.min(3, hots.length));
    let b = 0;
    for (const m of bench) {
      if (m && Array.isArray(m.hots) && m.hots.length > 0) b++;
    }
    const w = Math.ceil(Math.max(0, (st.windAt || 0) - t));
    const s = Math.min(999, (st.spills || 0) + (st.braces || 0) + (st.winds || 0));
    v[q.id] = { h, b, w, s };
    count++;
  }
  return { v };
}

export default {
  id: 'sustain-aura',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
