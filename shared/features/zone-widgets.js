// Shared zone-widgets feature: one temporary smoke/screen/substitute/protect zone per player.
// Damage relay only modifies payloads for targets standing inside a matching zone; no world keys.
import { busOn, PRIORITY } from '../event-bus.js';

const ID = 'zone-widgets';
const KINDS = Object.freeze(['smoke', 'screen', 'sub', 'protect']);
const LABEL = Object.freeze({ smoke: 'Smoke', screen: 'Screen', sub: 'Sub', protect: 'Protect' });
const WIDGETS = Object.freeze({
  smoke: Object.freeze({ r: 90, t: 6, mul: 0.65 }),
  screen: Object.freeze({ r: 100, t: 8, mul: 0.5 }),
  sub: Object.freeze({ r: 70, t: 10, hits: 1 }),
  protect: Object.freeze({ r: 80, t: 2, hits: 1 }),
  max: 12,
  cd: 6,
  rowCap: 6,
});

const STATES = new WeakMap();
const EMPTY = Object.freeze([]);
const RANGE = 220;

function hasOwn(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function finite(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function stateOf(world, create = false) {
  if (!world || typeof world !== 'object') return null;
  let st = STATES.get(world);
  if (!st && create) {
    st = { widgets: [], nextId: 1, cd: new Map(), off: null };
    STATES.set(world, st);
  }
  return st || null;
}

function nowOf(world) {
  return finite(world && world.time, 0);
}

function isHuman(p) {
  return !!p && typeof p === 'object' && p.id != null && !p.bot && !p.npc && !p.dead;
}

function specOf(kind) {
  if (typeof kind !== 'string' || !hasOwn(LABEL, kind) || !hasOwn(WIDGETS, kind)) return null;
  return WIDGETS[kind];
}

function active(w) {
  if (!w || !(w.t > 0)) return false;
  const spec = specOf(w.kind);
  if (!spec) return false;
  return spec.hits ? w.hits > 0 : true;
}

function contains(w, x, y) {
  const dx = x - w.x;
  const dy = y - w.y;
  return dx * dx + dy * dy <= w.r * w.r;
}

function pushTxt(world, p, s) {
  const fx = world && world.fx;
  if (!Array.isArray(fx) || !p) return;
  fx.push({ k: 'txt', id: p.id, s: String(s).slice(0, 40) });
}

function prune(world) {
  const st = stateOf(world);
  if (!st) return null;
  if (st.widgets.length && st.widgets.some(w => !active(w))) {
    st.widgets = st.widgets.filter(active);
  }
  return st;
}

function clampRange(px, py, x, y) {
  const dx = x - px;
  const dy = y - py;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist <= RANGE || dist === 0) return { x, y };
  const s = RANGE / dist;
  return { x: px + dx * s, y: py + dy * s };
}

function clampCircle(cx, cy, r, x, y) {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !(r > 0)) return null;
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist <= r) return { x, y };
  if (dist === 0) return { x: cx, y: cy };
  const s = r / dist;
  return { x: cx + dx * s, y: cy + dy * s };
}

function clampRect(x0, y0, x1, y1, x, y) {
  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(y0) || !Number.isFinite(y1)) return null;
  const lx = Math.min(x0, x1);
  const hx = Math.max(x0, x1);
  const ly = Math.min(y0, y1);
  const hy = Math.max(y0, y1);
  return { x: Math.min(hx, Math.max(lx, x)), y: Math.min(hy, Math.max(ly, y)) };
}

function clampPredicate(fn, world, x, y, px, py) {
  let inside = false;
  let playerInside = false;
  try {
    inside = !!fn.call(world, x, y);
    playerInside = !!fn.call(world, px, py);
  } catch {
    return null;
  }
  if (inside) return { x, y };
  if (!playerInside) return null;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    const tx = px + (x - px) * mid;
    const ty = py + (y - py) * mid;
    let ok = false;
    try {
      ok = !!fn.call(world, tx, ty);
    } catch {
      ok = false;
    }
    if (ok) lo = mid;
    else hi = mid;
  }
  return { x: px + (x - px) * lo, y: py + (y - py) * lo };
}

function clampToZone(world, x, y, px, py) {
  const z = world && world.inZone;
  if (!z) return { x, y };
  if (typeof z === 'function') {
    const circle = clampCircle(finite(z.cx, finite(z.x, NaN)), finite(z.cy, finite(z.y, NaN)), finite(z.r, finite(z.radius, NaN)), x, y);
    if (circle) return circle;
    return clampPredicate(z, world, x, y, px, py) || { x, y };
  }
  if (Array.isArray(z)) {
    return clampCircle(finite(z[0], NaN), finite(z[1], NaN), finite(z[2], NaN), x, y) || { x, y };
  }
  if (typeof z !== 'object') return { x, y };
  if (typeof z.contains === 'function') {
    const viaFn = clampPredicate(z.contains.bind(z), world, x, y, px, py);
    if (viaFn) return viaFn;
  }
  const r = finite(z.r, finite(z.radius, finite(z.rad, NaN)));
  const cx = finite(z.x, finite(z.cx, finite(z.ox, NaN)));
  const cy = finite(z.y, finite(z.cy, finite(z.oy, NaN)));
  if (r > 0 && Number.isFinite(cx) && Number.isFinite(cy)) {
    return clampCircle(cx, cy, r, x, y) || { x, y };
  }
  let x0 = finite(z.x0, finite(z.minX, finite(z.left, NaN)));
  let x1 = finite(z.x1, finite(z.maxX, finite(z.right, NaN)));
  let y0 = finite(z.y0, finite(z.minY, finite(z.top, NaN)));
  let y1 = finite(z.y1, finite(z.maxY, finite(z.bottom, NaN)));
  const w = finite(z.w, finite(z.width, NaN));
  const h = finite(z.h, finite(z.height, NaN));
  if (Number.isFinite(z.x) && Number.isFinite(w)) {
    x0 = z.x;
    x1 = z.x + w;
  }
  if (Number.isFinite(z.y) && Number.isFinite(h)) {
    y0 = z.y;
    y1 = z.y + h;
  }
  return clampRect(x0, y0, x1, y1, x, y) || { x, y };
}

/**
 * Find active widgets containing a world point. Returns a frozen array of frozen copies.
 * @param {object} world
 * @param {number} x
 * @param {number} y
 * @returns {ReadonlyArray<object>}
 */
export function widgetsAt(world, x, y) {
  const st = stateOf(world);
  if (!st || st.widgets.length === 0 || !Number.isFinite(x) || !Number.isFinite(y)) return EMPTY;
  const out = [];
  for (const w of st.widgets) {
    if (!active(w) || !contains(w, x, y)) continue;
    out.push(
      Object.freeze({
        id: w.id,
        kind: w.kind,
        x: w.x,
        y: w.y,
        r: w.r,
        t: w.t,
        hits: w.hits,
        owner: w.owner,
        team: w.team,
      }),
    );
  }
  return out.length ? Object.freeze(out) : EMPTY;
}

function onDmg(payload, world) {
  if (!payload || typeof payload !== 'object') return undefined;
  const st = stateOf(world);
  if (!st || st.widgets.length === 0) return undefined;
  const players = world.players;
  const target = players && typeof players.get === 'function' ? players.get(payload.q) : null;
  if (!target || typeof target !== 'object') return undefined;
  const tx = target.x;
  const ty = target.y;
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return undefined;
  const q = payload.q;
  for (let i = 0; i < st.widgets.length; i++) {
    const w = st.widgets[i];
    if (!active(w) || !contains(w, tx, ty)) continue;
    const owned = w.owner === q || (world.teamsOn && w.team !== undefined && target.team !== undefined && w.team === target.team);
    if (!owned) continue;
    const spec = specOf(w.kind);
    if (!spec) continue;
    if (spec.hits) {
      if (!(w.hits > 0)) continue;
      w.hits -= 1;
      if (w.hits <= 0) st.widgets.splice(i, 1);
      return { ...payload, v: 0 };
    }
    const dx = tx - w.x;
    const dy = ty - w.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const ratio = w.r > 0 ? dist / w.r : 0;
    const factor = Math.min(1, Math.max(0, spec.mul + 0.15 * ratio));
    const base = Number.isFinite(payload.v) ? payload.v : Number(payload.v);
    const v = Math.max(0, Math.floor((Number.isFinite(base) ? base : 0) * factor));
    return { ...payload, v };
  }
  return undefined;
}

export function init(world) {
  const st = stateOf(world, true);
  if (!st || st.off) return;
  st.off = busOn(world, 'dmg', onDmg, { priority: PRIORITY.early });
}

export function tick(world, dt) {
  const st = stateOf(world);
  if (!st) return;
  const dec = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (st.widgets.length) {
    if (dec > 0) for (const w of st.widgets) w.t -= dec;
    if (st.widgets.some(w => !active(w))) st.widgets = st.widgets.filter(active);
  }
  const now = nowOf(world);
  for (const [id, until] of st.cd) {
    if (!(until > now)) st.cd.delete(id);
  }
}

export function input(world, p, msg) {
  if (!msg || typeof msg !== 'object' || msg.f !== ID) return;
  if (msg.op !== 'place') return;
  if (!isHuman(p)) return;
  const st = prune(world) || stateOf(world, true);
  if (!st) return;
  const kind = msg.kind;
  const spec = specOf(kind);
  if (!spec) {
    pushTxt(world, p, 'Unknown widget.');
    return;
  }
  if (p.busy || st.widgets.some(w => w.owner === p.id && active(w))) {
    pushTxt(world, p, 'Busy.');
    return;
  }
  const now = nowOf(world);
  const until = st.cd.get(p.id);
  if (Number.isFinite(until) && now < until) {
    pushTxt(world, p, 'Widget cooling down.');
    return;
  }
  if (st.widgets.length >= WIDGETS.max) {
    pushTxt(world, p, 'Widget cap reached.');
    return;
  }
  const px = finite(p.x, 0);
  const py = finite(p.y, 0);
  let x = Number.isFinite(msg.x) ? msg.x : px;
  let y = Number.isFinite(msg.y) ? msg.y : py;
  const ranged = clampRange(px, py, x, y);
  const zoned = clampToZone(world, ranged.x, ranged.y, px, py);
  x = finite(zoned.x, px);
  y = finite(zoned.y, py);
  st.widgets.push({
    id: st.nextId++,
    kind,
    x,
    y,
    r: spec.r,
    t: spec.t,
    hits: spec.hits || 0,
    owner: p.id,
    team: p.team,
  });
  st.cd.set(p.id, now + WIDGETS.cd);
  pushTxt(world, p, `${LABEL[kind]} ready.`);
}

function compareId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

export function snapshot(world, _p = null) {
  const st = stateOf(world);
  if (!st) return undefined;
  const now = nowOf(world);
  const rows = [];
  for (const w of st.widgets) {
    if (!active(w)) continue;
    const kindIndex = KINDS.indexOf(w.kind);
    if (kindIndex < 0) continue;
    rows.push([w.id, kindIndex, Math.round(w.x), Math.round(w.y), Math.round(w.r), Math.max(0, Math.ceil(w.t * 10))]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  const z = rows.slice(0, WIDGETS.max);
  const cds = [];
  for (const [id, until] of st.cd) {
    const rem = until - now;
    if (!(rem > 0)) continue;
    const t10 = Math.max(0, Math.min(60, Math.ceil(rem * 10)));
    if (t10 > 0) cds.push([id, t10]);
  }
  cds.sort((a, b) => compareId(a[0], b[0]));
  const p = {};
  for (const [id, t10] of cds.slice(0, WIDGETS.rowCap)) p[String(id)] = t10;
  if (z.length === 0 && cds.length === 0) return undefined;
  return { z, p };
}

export { WIDGETS };
export default { id: ID, on: true, init, tick, input, snapshot };
