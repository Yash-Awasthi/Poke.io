// aim-template: deterministic ground footprint for the move held in an attack slot.
//
// Pure geometry lives in `footprint(kind, range, style, from, to)`; per-world entries sit in a
// module WeakMap keyed by world and reset in `init`. Never reads world.rand, never writes world
// keys or fx, never touches the DOM.
import { KIND, moveKind } from '../rules-core.js';
import { profileFor } from './move-profiles.js';

export const TEMPLATE = Object.freeze({
  holdMs: 150,
  maxHold: 1.5,
  maxRange: 480,
  laneW: 26,
  wedgeDeg: 50,
  lungeLen: 120,
  discR: 90,
  ringR: 46,
  previewS: 2,
  ranges: Object.freeze({
    melee: 120,
    beam: 420,
    cone: 300,
    zone: 260,
    self: 46,
    aoe: 240,
    heal: 220,
    shield: 80,
    weather: 240,
    quake: 300,
    rush: 180,
    strike: 140,
  }),
});

export const SHAPES = Object.freeze(['lane', 'wedge', 'disc', 'ring', 'arc']);

// Shape index per move kind (shared KIND values and move-profiles archetypes).
export const KIND_SHAPE = Object.freeze({
  proj: 0,
  multi: 0,
  beam: 0,
  strike: 0,
  rush: 4,
  melee: 4,
  cone: 1,
  zone: 2,
  aoe: 2,
  quake: 2,
  weather: 2,
  self: 3,
  heal: 3,
  shield: 3,
});

const STYLES = new Set([...SHAPES, 'melee', 'beam', 'aoe', 'quake', 'rush', 'cone', 'zone', 'self', 'heal', 'shield', 'weather', 'strike']);
const S = new WeakMap();
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const SLOT_MAX = 3;
const ROW_CAP = 4;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function num(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function pt(v) {
  const a = Array.isArray(v) || ArrayBuffer.isView(v) ? v : [];
  const x = clamp(num(a[0], 0), -TEMPLATE.maxRange, TEMPLATE.maxRange);
  const y = clamp(num(a[1], 0), -TEMPLATE.maxRange, TEMPLATE.maxRange);
  return [x, y];
}

function resolveKind(kind) {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(KIND_SHAPE, kind) ? kind : 'strike';
}

function resolveStyle(style) {
  return typeof style === 'string' && STYLES.has(style) ? style : 'lane';
}

function rangeOf(kind, range) {
  if (typeof range === 'number' && Number.isFinite(range)) return clamp(range, 0, TEMPLATE.maxRange);
  const d = TEMPLATE.ranges[kind] ?? TEMPLATE.ranges.strike;
  return clamp(d, 0, TEMPLATE.maxRange);
}

function localPts(shape, len, r, style) {
  const out = [];
  if (shape === 'lane') {
    const w = Math.max(1, TEMPLATE.laneW / 2);
    out.push([0, -w], [len, -w], [len, w], [0, w]);
  } else if (shape === 'wedge') {
    const half = (TEMPLATE.wedgeDeg / 2) * DEG * (style === 'cone' ? 1 : 0.75);
    out.push([0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = -half + (2 * half * i) / 4;
      out.push([Math.cos(a) * len, Math.sin(a) * len]);
    }
  } else if (shape === 'disc' || shape === 'ring') {
    for (let i = 0; i < 8; i++) {
      const a = (TAU * i) / 8;
      out.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  } else {
    const half = 32 * DEG;
    for (let i = 0; i < 5; i++) {
      const a = -half + (2 * half * i) / 4;
      out.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return out;
}

export function footprint(kind, range, style, from, to) {
  const k = resolveKind(kind);
  const st = resolveStyle(style);
  const shape = SHAPES[KIND_SHAPE[k]] || 'lane';
  const [fx, fy] = pt(from);
  const [tx, ty] = pt(to);
  const len = rangeOf(k, range);
  const dx = tx - fx;
  const dy = ty - fy;
  const a = Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : 0;
  let r;
  if (shape === 'lane') r = Math.max(1, TEMPLATE.laneW / 2);
  else if (shape === 'disc') r = clamp(len > 0 ? Math.min(len, TEMPLATE.discR) : TEMPLATE.discR, 0, TEMPLATE.maxRange);
  else if (shape === 'ring') r = clamp(len > 0 ? Math.min(len, TEMPLATE.ringR) : TEMPLATE.ringR, 0, TEMPLATE.maxRange);
  else if (shape === 'arc') r = clamp(Math.min(len, TEMPLATE.lungeLen), 0, TEMPLATE.maxRange);
  else r = len;
  const pts = Object.freeze(localPts(shape, len, r, st).map(p => Object.freeze([p[0], p[1]])));
  return Object.freeze({ shape, kind: k, x: fx, y: fy, a, len, r, pts });
}

function mapFor(world, create) {
  let m = S.get(world);
  if (!m && create) {
    m = new Map();
    S.set(world, m);
  }
  return m || null;
}

function living(p) {
  return !!(p && !p.dead && !p.bot && !p.wild && !p.npc);
}

function busy(p) {
  return !!(p && (p.dead || num(p.stun, 0) > 0));
}

function timeOf(world) {
  return num(world && world.time, 0);
}

function buildFp(world, p, slot, aim) {
  const moves = Array.isArray(p.moves) ? p.moves : [];
  const name = moves[slot];
  const m = name != null && world && world.d && world.d.moves ? world.d.moves[name] : undefined;
  const kind = (m && m.k) || (m ? moveKind(m, name) : 'strike');
  const rawRange = m && num(m.r, NaN) === m.r ? m.r : m ? m.range : undefined;
  const range = num(rawRange, TEMPLATE.ranges[kind] ?? TEMPLATE.ranges.strike);
  let prof = null;
  if (typeof profileFor === 'function') {
    try {
      prof = profileFor(kind, m);
    } catch {
      prof = null;
    }
  }
  const style = (prof && prof.id) || (KIND[kind] && KIND[kind].style) || 'lane';
  const ang = num(aim, 0);
  const px = num(p.x, 0);
  const py = num(p.y, 0);
  return footprint(kind, range, style, [px, py], [px + Math.cos(ang) * range, py + Math.sin(ang) * range]);
}

function validSlot(p) {
  const n = Array.isArray(p.moves) ? p.moves.length : 0;
  return Number.isInteger(p.use) && p.use >= 0 && p.use < n ? p.use : -1;
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  S.set(world, new Map());
}

export function playerTick(world, p, dt) {
  void dt;
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return;
  const m = mapFor(world, true);
  const id = p.id;
  if (!living(p) || busy(p)) {
    m.delete(id);
    return;
  }
  const slot = validSlot(p);
  const time = timeOf(world);
  const cur = m.get(id);
  if (slot >= 0) {
    const same = cur && !cur.until && cur.slot === slot;
    const t0 = same ? cur.t0 : time;
    if (time - t0 > TEMPLATE.maxHold) {
      m.delete(id);
      return;
    }
    const fp = buildFp(world, p, slot, p.aim);
    m.set(id, { slot, t0, fp, until: 0 });
    return;
  }
  if (cur && cur.until > time) return;
  m.delete(id);
}

export function input(world, p, msg) {
  if (!world || typeof world !== 'object' || !p || !msg || typeof msg !== 'object') return;
  const me = world.players && typeof world.players.get === 'function' ? world.players.get(p.id) : undefined;
  if (!me || me !== p) return;
  if (me.dead || me.bot || me.wild || me.npc) return;
  const m = mapFor(world, true);
  const id = me.id;
  const op = msg.op;
  if (op === 'preview') {
    const slot = msg.slot;
    if (!Number.isInteger(slot) || slot < 0 || slot > SLOT_MAX) return;
    const aim = Number.isFinite(msg.aim) ? msg.aim : me.aim;
    const time = timeOf(world);
    const fp = buildFp(world, me, slot, aim);
    m.set(id, { slot, t0: time, fp, until: time + TEMPLATE.previewS });
  } else if (op === 'hide') {
    m.delete(id);
  }
}

export function snapshot(world, p) {
  void p;
  if (!world || typeof world !== 'object') return undefined;
  const m = S.get(world);
  if (!m || m.size === 0) return undefined;
  const time = timeOf(world);
  const ids = [];
  for (const id of m.keys()) {
    const pl = world.players && typeof world.players.get === 'function' ? world.players.get(id) : undefined;
    if (!living(pl)) {
      m.delete(id);
      continue;
    }
    const e = m.get(id);
    if (!e) continue;
    if (e.until > 0 && e.until <= time) {
      m.delete(id);
      continue;
    }
    ids.push(id);
  }
  if (ids.length === 0) return undefined;
  ids.sort((a, b) => Number(a) - Number(b));
  const rows = {};
  let n = 0;
  for (const id of ids) {
    if (n >= ROW_CAP) break;
    const e = m.get(id);
    if (!e || !e.fp) continue;
    const fp = e.fp;
    const sh = clamp(SHAPES.indexOf(fp.shape), 0, SHAPES.length - 1);
    const len = Math.round(clamp(num(fp.len, 0), 0, TEMPLATE.maxRange));
    const rad = Math.round(clamp(num(fp.r, 0), 0, TEMPLATE.maxRange));
    const deg = ((Math.round(num(fp.a, 0) / DEG) % 360) + 360) % 360;
    rows[String(id)] = [e.slot | 0, sh, len, rad, deg];
    n++;
  }
  if (n === 0) return undefined;
  return { p: rows };
}

export default { id: 'aim-template', on: true, init, playerTick, input, snapshot };
