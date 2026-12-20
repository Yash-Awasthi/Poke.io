import { ABIL, pickAbility } from '../../../abilities.js';
import { FIELD_WEATHER, weatherKind } from '../../../fieldWeather.js';
import { LINK, linkFor, applyOverlay } from './rules.js';

const STATES = new WeakMap();
const MAX_SNAPSHOT = 6;

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function worldStates(world) {
  if (!isObject(world)) return null;
  let map = STATES.get(world);
  if (!map) {
    map = new Map();
    STATES.set(world, map);
  }
  return map;
}

function stateKey(p) {
  return p && p.id !== undefined && p.id !== null ? p.id : p;
}

function freshState() {
  return { i: 0, cd: 0, until: 0, kind: null, label: '' };
}

function stateFor(world, p) {
  const map = worldStates(world);
  if (!map) return null;
  const key = stateKey(p);
  let st = map.get(key);
  if (!st) {
    st = freshState();
    map.set(key, st);
  }
  return st;
}

function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function isLivingHuman(p) {
  return isHuman(p) && !p.dead && p.hp > 0;
}

function hasParty(p) {
  return Array.isArray(p.party) && p.party.length > 0;
}

function pushFx(world, item) {
  if (isObject(world) && Array.isArray(world.fx)) world.fx.push(item);
}

function partnerFlags(world, m) {
  const pk = world?.d?.pokemon?.[m?.form || m?.sp];
  return ABIL[pickAbility(pk?.ab || [])] || {};
}

function activeLink(world, p, base, preferred) {
  const party = Array.isArray(p.party) ? p.party : [];
  const len = party.length;
  if (!len) return null;

  const at = i => {
    const m = party[i];
    if (!m) return null;
    const link = linkFor(base, partnerFlags(world, m));
    return link ? { i, link } : null;
  };

  if (Number.isInteger(preferred) && preferred >= 0 && preferred < len) {
    const hit = at(preferred);
    if (hit) return hit;
  }

  for (let i = 0; i < len; i++) {
    const hit = at(i);
    if (hit) return hit;
  }

  return null;
}

function relayField(world, p, type) {
  const kind = weatherKind(type);
  if (!kind || typeof world.setWeather !== 'function') return;
  const current = typeof world.fieldKind === 'function' ? world.fieldKind() : null;
  if (current !== kind) world.setWeather(kind, FIELD_WEATHER.abilityTime, p);
}

function foeWithinRange(world, p) {
  const list = Array.isArray(world.players) ? world.players : [];
  const r2 = LINK.range * LINK.range;
  for (const q of list) {
    if (!q || q === p || q.dead || !q.wild) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}

export function init(world) {
  if (isObject(world)) STATES.set(world, new Map());
}

export function playerTick(world, p, dt) {
  if (!isObject(world) || !isLivingHuman(p) || !hasParty(p)) return;

  const time = Number.isFinite(world.time) ? world.time : 0;
  const base = ABIL[p.ab] || {};
  const st = stateFor(world, p);
  if (!st) return;

  if (time < st.until) {
    const hit = activeLink(world, p, base, st.i);
    applyOverlay(p, base, hit ? hit.link : null);
  } else {
    if (p.A !== base) p.A = base;
    st.kind = null;
  }

  if (time < st.cd) return;

  const hit = activeLink(world, p, base, st.i);
  if (!hit || !foeWithinRange(world, p)) return;

  const link = hit.link;
  if (link.kind === 'field') relayField(world, p, link.w);
  st.until = time + LINK.flare;
  st.cd = time + LINK.cadence;
  st.kind = link.kind;
  st.label = link.label;
  applyOverlay(p, base, link);
  pushFx(world, { k: 'feed', s: 'Link: ' + link.label + '!' });
  pushFx(world, { k: 'txt', id: p.id, s: link.label });
}

export function input(world, p, msg) {
  if (!p || msg?.act !== 'cycle') return;
  if (!isHuman(p) || p.dead || p.hp <= 0 || !hasParty(p)) return;

  const st = stateFor(world, p);
  if (!st) return;

  st.i = (st.i + 1) % p.party.length;
  pushFx(world, { k: 'txt', id: p.id, s: 'Link partner ' + (st.i + 1) });
}

export function snapshot(world, p) {
  const map = isObject(world) ? STATES.get(world) : null;
  if (!map || !map.size) return { v: {} };

  const time = Number.isFinite(world.time) ? world.time : 0;
  const live = new Map();
  if (Array.isArray(world.players)) {
    for (const pl of world.players) {
      if (isObject(pl)) live.set(stateKey(pl), pl);
    }
  } else if (isObject(p)) {
    live.set(stateKey(p), p);
  }

  const v = {};
  let count = 0;
  for (const [key, st] of [...map.entries()]) {
    const pl = live.get(key);
    if (!pl || !isLivingHuman(pl)) {
      map.delete(key);
      continue;
    }
    if (!st.kind && !(st.cd > time)) continue;
    if (count >= MAX_SNAPSHOT) continue;

    const pid = pl.id !== undefined && pl.id !== null ? pl.id : key;
    v[pid] = {
      l: st.label || '',
      k: st.kind || null,
      t: Math.max(0, Math.ceil(st.until - time)),
      c: Math.max(0, Math.ceil(st.cd - time)),
      i: st.i,
    };
    count++;
  }
  return { v };
}
