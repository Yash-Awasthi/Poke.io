import { COLORS } from '../../../tokens.js';

const DEFAULT_CFG = Object.freeze({ hs: true, kb: true, mg: true, lv: true });
const CAP_BASE = 10;
const CAP_WARM = 6;
const CAP_TIGHT = 4;
const FX_DEDUPE_CAP = 64;
const LVL_TICKS = 8;
const HIT_TICKS = 6;
const KO_TICKS = 10;
const TAU = Math.PI * 2;

const S = {
  seenT: -1,
  lvl: new Map(),
  seenFx: new Set(),
  fxCap: FX_DEDUPE_CAP,
  burstCap: CAP_BASE,
  bursts: [],
  frameMs: 0,
  lastNow: 0,
  reduced: null,
  lastId: null,
  slowFrames: 0,
};

let cfg = null;

function onJuiceEvent(ev) {
  const d = ev && ev.detail;
  if (Array.isArray(d)) {
    cfg = { hs: !!d[0], kb: !!d[1], mg: !!d[2], lv: !!d[3] };
    return;
  }
  if (!d || typeof d !== 'object') {
    cfg = null;
    return;
  }
  const base = cfg || DEFAULT_CFG;
  cfg = {
    hs: d.hs === undefined ? base.hs : !!d.hs,
    kb: d.kb === undefined ? base.kb : !!d.kb,
    mg: d.mg === undefined ? base.mg : !!d.mg,
    lv: d.lv === undefined ? base.lv : !!d.lv,
  };
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  try {
    window.addEventListener('pk-juice', onJuiceEvent);
  } catch {}
}

function readLocalCfg() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage || typeof localStorage.getItem !== 'function') return null;
    const raw = localStorage.getItem('juice');
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object') return null;
    return {
      hs: j.hs !== false,
      kb: j.kb !== false,
      mg: j.mg !== false,
      lv: j.lv !== false,
    };
  } catch {
    return null;
  }
}

function resolveCfg(f) {
  const frag = f && typeof f === 'object' ? f['juice-pack'] : null;
  const arr = frag && Array.isArray(frag.s) ? frag.s : null;
  if (arr) {
    cfg = { hs: !!arr[0], kb: !!arr[1], mg: !!arr[2], lv: !!arr[3] };
    return cfg;
  }
  const local = readLocalCfg();
  if (local) {
    cfg = local;
    return local;
  }
  if (!cfg) cfg = { ...DEFAULT_CFG };
  return cfg;
}

function readReduced() {
  try {
    if (typeof document !== 'undefined' && document && document.documentElement && document.documentElement.dataset && document.documentElement.dataset.motion === 'reduce') {
      return true;
    }
  } catch {}
  try {
    const mm = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia : typeof matchMedia === 'function' ? matchMedia : null;
    if (mm) {
      const mq = mm('(prefers-reduced-motion: reduce)');
      return !!(mq && mq.matches);
    }
  } catch {}
  return false;
}

function clearRound() {
  S.lvl.clear();
  S.seenFx.clear();
  S.bursts.length = 0;
  S.lastNow = 0;
  S.frameMs = 0;
  S.slowFrames = 0;
}

function pushBurst(b, cap) {
  while (S.bursts.length >= cap) S.bursts.shift();
  S.bursts.push(b);
  while (S.bursts.length > cap) S.bursts.shift();
}

function nearLocal(ev, row, localId, maxD) {
  if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) return true;
  if (localId !== null && localId !== undefined && ev.id === localId) return true;
  return Math.hypot(ev.x - row.x, ev.y - row.y) <= maxD;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snap = state.snap;
  if (!snap || typeof snap !== 'object') return;
  const nowMs = Number.isFinite(state.now) ? state.now : 0;
  S.reduced = readReduced();
  if (S.lastId !== state.id) {
    clearRound();
    S.lastId = state.id;
    S.seenT = -1;
  }
  if (Number.isFinite(snap.t)) {
    if (snap.t < S.seenT) clearRound();
    S.seenT = snap.t;
  }
  if (nowMs > 0 && S.lastNow > 0 && nowMs > S.lastNow) {
    const dt = nowMs - S.lastNow;
    S.frameMs = S.frameMs > 0 ? S.frameMs * 0.85 + dt * 0.15 : dt;
    if (S.frameMs > 16) S.slowFrames += 1;
    else S.slowFrames = 0;
  }
  if (nowMs > 0) S.lastNow = nowMs;
  const cap = S.slowFrames >= 4 ? CAP_TIGHT : S.frameMs > 16 ? CAP_WARM : CAP_BASE;
  if (S.bursts.length > cap) S.bursts.splice(0, S.bursts.length - cap);
  const c = resolveCfg(f && typeof f === 'object' ? f : state.f);
  const nowSec = nowMs / 1000;
  const rows = Array.isArray(snap.p) ? snap.p : [];
  let localRow = null;
  if (state.id !== null && state.id !== undefined) {
    for (const p of rows) {
      if (p && p.id === state.id && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        localRow = p;
        break;
      }
    }
  }
  for (const p of rows) {
    if (!p || typeof p !== 'object' || p.d) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (!Number.isFinite(p.l)) continue;
    const prev = S.lvl.get(p.id);
    if (typeof prev === 'number' && p.l > prev && c.lv && S.bursts.length < cap) {
      pushBurst(
        {
          kind: 'lvl',
          x: p.x,
          y: p.y,
          r: Math.max(18, Number.isFinite(p.r) ? p.r : 16),
          t0: nowSec,
          life: 0.55,
          col: COLORS.gold,
          strong: p.id === state.id,
          seed: Number.isFinite(p.id) ? p.id : 0,
        },
        cap,
      );
    }
    S.lvl.set(p.id, p.l);
  }
  if (S.lvl.size > 48) {
    const alive = new Set();
    for (const p of rows) {
      if (p && p.id !== undefined) alive.add(p.id);
    }
    for (const id of S.lvl.keys()) {
      if (!alive.has(id)) S.lvl.delete(id);
    }
  }
  const fx = Array.isArray(snap.fx) ? snap.fx : [];
  for (const ev of fx) {
    if (!ev || typeof ev !== 'object') continue;
    const sig = `${ev.k}:${ev.id}:${ev.by}:${ev.x},${ev.y}:${ev.v}`;
    if (S.seenFx.has(sig)) continue;
    S.seenFx.add(sig);
    if (S.seenFx.size > S.fxCap) {
      const first = S.seenFx.values().next().value;
      S.seenFx.delete(first);
    }
    if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) continue;
    if (ev.k === 'dmg' && Number.isFinite(ev.v) && ev.v > 0 && (ev.c === 1 || ev.e > 1)) {
      if (!(c.hs || c.kb)) continue;
      if (!nearLocal(ev, localRow, state.id, 560)) continue;
      pushBurst(
        {
          kind: 'hit',
          x: ev.x,
          y: ev.y,
          r: 22,
          t0: nowSec,
          life: 0.24,
          col: ev.c === 1 ? COLORS.gold : COLORS.amber,
        },
        cap,
      );
      continue;
    }
    if (ev.k === 'ko') {
      if (!c.lv) continue;
      if (!nearLocal(ev, localRow, state.id, 620)) continue;
      pushBurst(
        {
          kind: 'ko',
          x: ev.x,
          y: ev.y,
          r: ev.b ? 46 : 32,
          t0: nowSec,
          life: 0.36,
          col: COLORS.red,
        },
        cap,
      );
    }
  }
}

export { S, readReduced, LVL_TICKS, HIT_TICKS, KO_TICKS, TAU, onSnapshot };
