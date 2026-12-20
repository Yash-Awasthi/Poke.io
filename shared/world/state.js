// World checkpoint codec: captures and restores the deterministic slice of a world.
// Pure module: no DOM, clocks, localStorage, network, or RNG draws.
import { hash32 } from '../chunkgen.js';

export const CHECKPOINT_VERSION = Object.freeze(1);

const MAX_PLAYERS = 8;
const MAX_ORBS = 64;

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : d;
};
const int = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : d;
};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const prim = v => (typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null) : typeof v === 'string' ? v.slice(0, 32) : typeof v === 'boolean' ? v : null);

function cleanRng(raw) {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.main)) return null;
  const streams = {};
  const src = raw.streams;
  if (src && typeof src === 'object') {
    for (const key of Object.keys(src).sort()) {
      if (Number.isInteger(src[key])) streams[String(key).slice(0, 24)] = src[key];
    }
  }
  return { main: raw.main, streams };
}

/** Capture the world's checkpoint slice as a plain JSON-safe object. Never draws RNG. */
export function captureState(world) {
  const w = world && typeof world === 'object' ? world : {};
  const players = [];
  try {
    if (w.players && typeof w.players.values === 'function') {
      for (const p of w.players.values()) {
        if (!p || typeof p !== 'object') continue;
        const id = int(p.id, NaN);
        if (!Number.isFinite(id)) continue;
        players.push([
          id,
          String(p.name ?? '').slice(0, 24),
          prim(p.sp),
          prim(p.form),
          int(p.lvl, 1),
          num(p.hp, 0),
          num(p.mh, 1),
          num(p.exp, 0),
          num(p.x, 0),
          num(p.y, 0),
          num(p.aim, 0),
          num(p.face, 0),
          prim(p.item),
          int(p.balls, 0),
          p.dead ? 1 : 0,
        ]);
      }
    }
  } catch {}
  players.sort((a, b) => a[0] - b[0]);
  const orbs = [];
  try {
    if (w.orbs && typeof w.orbs.values === 'function') {
      for (const o of w.orbs.values()) {
        if (!o || typeof o !== 'object') continue;
        const id = int(o.id, NaN);
        if (!Number.isFinite(id)) continue;
        const kind = num(o.kind !== undefined ? o.kind : o.ty, 0);
        const row = [id, kind, num(o.x, 0), num(o.y, 0)];
        if (o.ttl !== undefined && Number.isFinite(Number(o.ttl))) row.push(num(o.ttl, 0));
        orbs.push(row);
      }
    }
  } catch {}
  orbs.sort((a, b) => a[0] - b[0]);
  let rng = null;
  try {
    if (typeof w.rngState === 'function') rng = cleanRng(w.rngState());
  } catch {}
  return {
    v: CHECKPOINT_VERSION,
    seed: Number.isInteger(w.seed) ? w.seed : 0,
    time: Math.max(0, num(w.time, 0)),
    round: Math.max(0, num(w.round, 0)),
    mode: prim(w.mode),
    rng,
    players: players.slice(0, MAX_PLAYERS),
    orbs: orbs.slice(0, MAX_ORBS),
  };
}

function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

/** Deterministic 32-bit hash of a checkpoint's stable JSON form. */
export function stateHash(cp) {
  try {
    return hash32(stable(cp ?? null)) >>> 0;
  } catch {
    return 0;
  }
}

/** Validate and apply a checkpoint to existing players/orbs and world time/round/RNG. */
export function applyState(world, cp) {
  if (!world || typeof world !== 'object' || !cp || typeof cp !== 'object') return false;
  if (cp.v !== CHECKPOINT_VERSION || !Number.isInteger(cp.seed)) return false;
  const pl = world.players;
  const ob = world.orbs;
  if (!pl || typeof pl.get !== 'function' || !ob || typeof ob.get !== 'function') return false;
  try {
    if (Number.isFinite(Number(cp.time))) world.time = Math.max(0, Math.round(Number(cp.time) * 1000) / 1000);
    if (Number.isFinite(Number(cp.round))) world.round = Math.max(0, Number(cp.round));
    if (cp.mode !== undefined && world.mode !== undefined) world.mode = cp.mode;
    if (typeof world.restoreRngState === 'function' && cp.rng && typeof cp.rng === 'object' && Number.isInteger(cp.rng.main)) {
      const st = cp.rng.streams;
      const ok = st === undefined || (st && typeof st === 'object' && Object.keys(st).every(k => Number.isInteger(st[k])));
      if (ok) {
        try {
          world.restoreRngState(cp.rng);
        } catch {}
      }
    }
    if (Array.isArray(cp.players)) {
      for (const row of cp.players) {
        if (!Array.isArray(row)) continue;
        const id = row[0];
        if (!Number.isFinite(id)) continue;
        const p = pl.get(id);
        if (!p || typeof p !== 'object') continue;
        if (typeof row[2] === 'string' || Number.isFinite(row[2])) p.sp = row[2];
        if (typeof row[3] === 'string' || Number.isFinite(row[3])) p.form = row[3];
        if (Number.isFinite(row[4])) p.lvl = Math.max(1, Math.round(row[4]));
        const mh = Number.isFinite(row[6]) ? Math.max(1, Math.round(row[6] * 1000) / 1000) : Number.isFinite(p.mh) ? p.mh : 1;
        if (Number.isFinite(row[6])) p.mh = mh;
        if (Number.isFinite(row[5])) p.hp = clamp(Math.round(row[5] * 1000) / 1000, 0, mh);
        if (Number.isFinite(row[7])) p.exp = Math.max(0, Math.round(row[7] * 1000) / 1000);
        if (Number.isFinite(row[8])) p.x = Math.round(row[8] * 1000) / 1000;
        if (Number.isFinite(row[9])) p.y = Math.round(row[9] * 1000) / 1000;
        if (Number.isFinite(row[10])) p.aim = Math.round(row[10] * 1000) / 1000;
        if (Number.isFinite(row[11])) p.face = Math.round(row[11] * 1000) / 1000;
        if (row[12] === null || typeof row[12] === 'number' || typeof row[12] === 'string' || typeof row[12] === 'boolean') p.item = row[12];
        if (Number.isFinite(row[13])) p.balls = Math.max(0, Math.round(row[13]));
        p.dead = !!row[14];
        p.stun = 0;
        p.kx = 0;
        p.ky = 0;
        p.vx = 0;
        p.vy = 0;
      }
    }
    if (Array.isArray(cp.orbs)) {
      for (const row of cp.orbs) {
        if (!Array.isArray(row) || row.length < 4) continue;
        const id = row[0];
        if (!Number.isFinite(id)) continue;
        const o = ob.get(id);
        if (!o || typeof o !== 'object') continue;
        const cur = o.kind !== undefined && Number.isFinite(Number(o.kind)) ? Number(o.kind) : o.ty !== undefined && Number.isFinite(Number(o.ty)) ? Number(o.ty) : undefined;
        if (cur !== undefined && Number.isFinite(row[1]) && cur !== Math.round(row[1] * 1000) / 1000) continue;
        if (Number.isFinite(row[2])) o.x = Math.round(row[2] * 1000) / 1000;
        if (Number.isFinite(row[3])) o.y = Math.round(row[3] * 1000) / 1000;
        if (row.length > 4 && Number.isFinite(row[4])) o.ttl = Math.round(row[4] * 1000) / 1000;
      }
    }
    return true;
  } catch {
    return false;
  }
}
