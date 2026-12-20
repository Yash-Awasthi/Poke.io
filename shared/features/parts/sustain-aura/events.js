import { HOT, OWN_AOE } from '../../../rules.js';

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

export function stateOf(world, p) {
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

export function benchOf(p) {
  return Array.isArray(p?.party)
    ? p.party.filter(m => m && !m.fainted && (m.hp ?? m.mh) > 0 && (m.mh || 0) > 0)
    : [];
}

export function now(world) {
  const t = world?.time;
  return typeof t === 'number' && Number.isFinite(t) ? t : 0;
}

export function isHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot);
}

export function isLiveHuman(p) {
  return isHuman(p) && !p.dead && (p.hp ?? 0) > 0;
}

// Push an event onto the world's outgoing channel. The world exposes either a fx/events array or an emitter.
export function pushEvent(world, ev) {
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

export function init(world) {
  worldState(world);
}

export function onEvent(world, ev) {
  if (!world || !ev) return;
  const a = world.players?.get?.(ev.id);
  if (!a || a.dead || a.wild || a.npc || !a.party) return;
  if (a.bot) return;

  const t = now(world);
  const st = stateOf(world, a);

  if (ev.k === 'heal') {
    if (t < (st.spillAt || 0)) return;
    const bench = benchOf(a);
    if (!bench.length) return;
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
    st.braceAt = t + SUSTAIN.braceCd;
    st.braces++;
    pushEvent(world, { k: 'txt', id: a.id, s: 'Brace and mend!' });
  }
}
