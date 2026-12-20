// Shared arena-radio feature: deterministic region bulletins and emote actor rows.

import { bulletinFor, emoteFor } from '../radio.js';

const S = new WeakMap();

function fresh() {
  return { tuned: new Map(), heard: new Map(), muted: new Map(), latest: new Map() };
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = fresh();
    S.set(world, st);
  }
  return st;
}

function* allPlayers(world) {
  const ps = world?.players;
  if (!ps) return;
  if (typeof ps.values === 'function') {
    for (const q of ps.values()) yield q;
  } else if (typeof ps === 'object') {
    for (const q of Object.values(ps)) yield q;
  }
}

function alive(q) {
  return !!q && !q.dead && !q.d;
}

function human(q) {
  return alive(q) && !q.bot && !q.wild && !q.npc && !q.boss;
}

function bossNear(world, p) {
  for (const q of allPlayers(world)) {
    if (q === p || !alive(q) || !(q.boss || q.b)) continue;
    const dx = (q.x || 0) - (p.x || 0);
    const dy = (q.y || 0) - (p.y || 0);
    if (dx * dx + dy * dy <= 360 * 360) return true;
  }
  return false;
}

function discSet(p) {
  const d = p?.disc ?? p?.sites;
  if (!d) return null;
  if (d instanceof Set) return d;
  if (Array.isArray(d)) return new Set(d.map(v => (v && typeof v === 'object' ? (v.id ?? v.i) : v)));
  if (typeof d === 'object') return new Set(Object.keys(d).filter(k => d[k]));
  return null;
}

function siteNear(world, p) {
  const disc = discSet(p);
  const src = world?.sites;
  if (!disc || !disc.size || !src) return false;
  const rows = [];
  if (src instanceof Map) {
    for (const [id, v] of src) rows.push(Array.isArray(v) ? [id, v[0], v[1]] : { id, ...(v && typeof v === 'object' ? v : {}) });
  } else if (Array.isArray(src)) {
    rows.push(...src);
  } else if (typeof src === 'object') {
    for (const [id, v] of Object.entries(src)) {
      if (Array.isArray(v)) rows.push([id, v[0], v[1]]);
      else if (v && typeof v === 'object') rows.push({ id, ...v });
    }
  } else {
    return false;
  }
  for (const row of rows) {
    if (!row) continue;
    let id, x, y;
    if (Array.isArray(row)) [id, x, y] = row;
    else ({ id, x, y } = row);
    if (!disc.has(id)) continue;
    const dx = Number(x) - Number(p.x);
    const dy = Number(y) - Number(p.y);
    if (Number.isFinite(dx) && Number.isFinite(dy) && dx * dx + dy * dy <= 140 * 140) return true;
  }
  return false;
}

function pushFx(world, ev) {
  if (Array.isArray(world?.fx)) world.fx.push(ev);
}

function heardOf(st, pid) {
  let h = st.heard.get(pid);
  if (!h) {
    h = new Map();
    st.heard.set(pid, h);
  }
  return h;
}

function remember(st, pid, key, period) {
  const h = heardOf(st, pid);
  h.set(key, period);
  while (h.size > 64) h.delete(h.keys().next().value);
}

function resetStation(st, pid, station) {
  st.latest.delete(pid);
  const h = st.heard.get(pid);
  if (!h) return;
  const prefix = station + ':';
  for (const key of [...h.keys()]) if (key.startsWith(prefix)) h.delete(key);
  if (h.size === 0) st.heard.delete(pid);
}

function cmpId(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function entityRow(q) {
  let np = q.np;
  if (!np && q.npc) {
    const w = q.npc.kind === 'wanderer';
    np = [
      w ? 3 : q.npc.kind === 'gym' ? 1 : 2,
      q.npc.region,
      q.npc.idx,
      q.dormant ? 1 : 0,
      q.cool > 0 || (w && (q.npc.mode ?? 'travel') !== 'travel') ? 1 : 0,
      w ? (q.npc.won ? 1 : 0) : q.npc.stage || 0,
    ];
  }
  return {
    id: q.id,
    x: q.x,
    y: q.y,
    d: q.dead ? 1 : q.d,
    np,
    dl: q.dl ?? q.duel ?? null,
    b: q.b ?? (q.boss ? 1 : 0),
    challenge: q.challenge ?? q.challenger ?? q.ch,
  };
}

export function init(world) {
  if (world && typeof world === 'object') S.set(world, fresh());
}

export function playerTick(world, p, dt) {
  if (!world || typeof world !== 'object' || !human(p)) return;
  const st = stateOf(world);
  const pid = p.id;
  const region = (typeof world.regionOf === 'function' ? world.regionOf(p.x, p.y) : undefined) ?? p.region;
  const field = typeof world.fieldKind === 'function' ? world.fieldKind() : null;
  const ctx = {
    region,
    boss: bossNear(world, p),
    duel: !!p.duel,
    weather: !!(field || world.zone),
    streak: (p.streak || 0) >= 3,
    site: siteNear(world, p),
    raid: !!(world.exp || world.spawn),
    calm: (p.calm ?? 0) >= 50,
  };
  const period = Number.isInteger(world.day) ? world.day : Math.floor((world.time || 0) / 600);
  const station = st.tuned.get(pid) ?? 0;
  const b = bulletinFor(world.seed ?? 0, station, ctx, period);
  if (!b) return;
  st.latest.set(pid, { station, text: b.text, region, key: b.key });
  if (st.muted.get(pid)) return;
  const heard = heardOf(st, pid);
  if (heard.has(b.key)) return;
  remember(st, pid, b.key, period);
  pushFx(world, { k: 'txt', id: pid, s: 'Radio: ' + b.text });
  pushFx(world, { k: 'feature-cue', cue: 'orb', ty: 'radio', id: pid });
}

export function input(world, p, msg) {
  try {
    const me = world?.players?.get?.(p?.id);
    if (!me || me !== p) return;
    if (!msg || typeof msg !== 'object') return;
    const st = stateOf(world);
    const pid = p.id;
    if (msg.op === 'tune') {
      if (msg.st !== 0 && msg.st !== 1) return;
      st.tuned.set(pid, msg.st);
      resetStation(st, pid, msg.st);
    } else if (msg.op === 'next') {
      const cur = st.tuned.get(pid) ?? 0;
      const next = cur === 1 ? 0 : 1;
      st.tuned.set(pid, next);
      resetStation(st, pid, next);
    } else if (msg.op === 'mute') {
      const muted = !st.muted.get(pid);
      st.muted.set(pid, muted);
      if (muted) {
        pushFx(world, { k: 'txt', id: pid, s: '' });
      } else {
        const last = st.latest.get(pid);
        if (last) {
          pushFx(world, { k: 'txt', id: pid, s: 'Radio: ' + last.text });
          const bits = String(last.key).split(':');
          remember(st, pid, last.key, Number(bits[2]) || 0);
        } else {
          resetStation(st, pid, st.tuned.get(pid) ?? 0);
        }
      }
    }
  } catch {
    // Malformed radio messages are ignored.
  }
}

export function snapshot(world, p) {
  if (!world || typeof world !== 'object') return undefined;
  const st = stateOf(world);
  const outP = {};
  const humans = [];
  for (const q of allPlayers(world)) {
    if (!human(q)) continue;
    const last = st.latest.get(q.id);
    if (last) humans.push([q.id, last]);
  }
  humans.sort((a, b) => cmpId(a[0], b[0]));
  for (const [id, last] of humans.slice(0, 2)) {
    outP[String(id)] = [last.station, String(last.text ?? '').slice(0, 84)];
  }
  const self = p?.id;
  const e = [];
  for (const q of allPlayers(world)) {
    if (!q || !alive(q) || (self != null && q.id === self)) continue;
    const code = emoteFor(entityRow(q), self);
    if (code != null) e.push([q.id, code]);
  }
  e.sort((a, b) => cmpId(a[0], b[0]));
  const actors = e.slice(0, 10);
  if (Object.keys(outP).length === 0 && actors.length === 0) return undefined;
  return { p: outP, e: actors };
}

export default { id: 'arena-radio', on: true, init, playerTick, input, snapshot };
