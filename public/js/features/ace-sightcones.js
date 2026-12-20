// Client feature (id 'ace-sightcones'): draws ace-tier trainer vision cones and the local spotting alert.
// Constants mirror shared/features/ace-sightcones.js SIGHT.range and SIGHT.half. Read-only snapshot view;
// no keys, no state.send, no state mutation and no DOM outside panel().
import { COLORS } from '../tokens.js';

export const ID = 'ace-sightcones';

// Must match SIGHT.range / SIGHT.half in shared/features/ace-sightcones.js.
export const SIGHT_RANGE = 300;
export const SIGHT_HALF = 0.55;

const MAX_CONES = 8;
const MAX_SEEN = 6;
const ID_MAX = 32;
const TITLE = 'Ace Sight Cones';
const RULE = 'Ace-tier trainers and elite bots watch a forward cone. Stay out of it or get spotted.';
const EMPTY = 'No ace sight cones.';
const HUD_TEXT = 'ACE TRAINER SPOTTED YOU';

const UI = {
  id: null,
  rawKey: '',
  cones: [],
  seen: [],
  built: false,
  el: null,
  info: null,
  html: '',
};

function num(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function ctxOk(ctx) {
  return !!ctx && typeof ctx.save === 'function' && typeof ctx.restore === 'function';
}

function localId(state) {
  if (!state || typeof state !== 'object') return null;
  const id = state.id != null ? state.id : state.me?.id;
  return id == null ? null : id;
}

function sameId(a, b) {
  return a != null && b != null && String(a) === String(b);
}

function cmpId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function validCone(r) {
  if (!Array.isArray(r) || r.length < 5) return null;
  const bid = r[0];
  if (num(bid)) {
    if (!Number.isFinite(bid)) return null;
  } else if (typeof bid === 'string') {
    if (!bid.length) return null;
  } else {
    return null;
  }
  const x = r[1];
  const y = r[2];
  const a100 = r[3];
  if (!num(x) || !num(y) || !num(a100)) return null;
  const sid = r[4];
  let seenId = 0;
  if (num(sid)) seenId = Math.trunc(sid);
  else if (typeof sid === 'string') seenId = sid.slice(0, ID_MAX);
  else if (sid !== 0 && sid != null) return null;
  const a = Math.max(-Math.PI, Math.min(Math.PI, a100 / 100));
  const bot = typeof bid === 'string' ? bid.slice(0, ID_MAX) : bid;
  return { bot, x, y, a, seenId };
}

function parseSeen(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return [];
  const out = [];
  const keys = Object.keys(p).sort(cmpId);
  for (const key of keys) {
    if (out.length >= MAX_SEEN) break;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const row = p[key];
    if (!Array.isArray(row) || row.length < 2) continue;
    const cnt = row[0];
    const alerted = row[1];
    if (!num(cnt) || cnt < 0) continue;
    if (alerted !== 0 && alerted !== 1 && alerted !== true && alerted !== false) continue;
    out.push({
      id: key.slice(0, ID_MAX),
      count: Math.trunc(cnt),
      alerted: alerted === 1 || alerted === true ? 1 : 0,
    });
  }
  return out;
}

function rowKey(v) {
  return Array.isArray(v) ? v.join('\u0001') : String(v);
}

function rawKeyOf(src, local) {
  const parts = ['i' + (local == null ? '' : String(local))];
  const c = Array.isArray(src.c) ? src.c : [];
  const cn = Math.min(c.length, MAX_CONES * 4);
  for (let i = 0; i < cn; i++) parts.push('c' + rowKey(c[i]));
  const p = src.p && typeof src.p === 'object' && !Array.isArray(src.p) ? src.p : null;
  if (p) {
    const keys = Object.keys(p).sort();
    const pn = Math.min(keys.length, MAX_SEEN * 2);
    for (let i = 0; i < pn; i++) parts.push('p' + keys[i] + ':' + rowKey(p[keys[i]]));
  }
  return parts.join('\u0002');
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const local = localId(state);
  const sameLocal = local == null ? UI.id == null : sameId(local, UI.id);
  if (!sameLocal) {
    UI.id = local;
    UI.rawKey = '';
    UI.cones = [];
    UI.seen = [];
  }
  const src = f && typeof f === 'object' ? f[ID] : null;
  if (!src || typeof src !== 'object') {
    UI.rawKey = '';
    UI.cones = [];
    UI.seen = [];
    return;
  }
  const key = rawKeyOf(src, local);
  if (key === UI.rawKey) return;
  UI.rawKey = key;

  const cones = [];
  const usedBots = new Set();
  const list = Array.isArray(src.c) ? src.c : [];
  for (let i = 0; i < list.length && cones.length < MAX_CONES; i++) {
    const cone = validCone(list[i]);
    if (!cone) continue;
    const bk = String(cone.bot);
    if (usedBots.has(bk)) continue;
    usedBots.add(bk);
    cones.push(cone);
  }
  UI.cones = cones;
  UI.seen = parseSeen(src.p);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !state || !UI.cones.length) return;
  if (!ctxOk(ctx)) return;
  const local = localId(state);
  try {
    ctx.save();
    try {
      const z = Math.max(0.6, (cam && cam.z) || 1);
      for (const cone of UI.cones) {
        if (!num(cone.x) || !num(cone.y) || !num(cone.a)) continue;
        const alert = cone.seenId !== 0 && cone.seenId !== '' && sameId(cone.seenId, local);
        const tint = alert ? COLORS.red : COLORS.info;
        const from = cone.a - SIGHT_HALF;
        const to = cone.a + SIGHT_HALF;
        ctx.beginPath();
        if (typeof ctx.moveTo === 'function') ctx.moveTo(cone.x, cone.y);
        ctx.arc(cone.x, cone.y, SIGHT_RANGE, from, to);
        if (typeof ctx.closePath === 'function') ctx.closePath();
        ctx.globalAlpha = alert ? 0.24 : 0.11;
        ctx.fillStyle = tint;
        ctx.fill();
        ctx.globalAlpha = alert ? 0.85 : 0.5;
        ctx.strokeStyle = tint;
        ctx.lineWidth = (alert ? 2.5 : 1.5) / z;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } finally {
      ctx.restore();
    }
  } catch {
    /* drawing must not break the frame */
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || !ctxOk(ctx)) return;
  const local = localId(state);
  if (local == null) return;
  let alerted = false;
  for (const row of UI.seen) {
    if (sameId(row.id, local) && row.alerted === 1) {
      alerted = true;
      break;
    }
  }
  if (!alerted) return;
  try {
    const W = state.W || ctx.canvas?.width || 0;
    const H = state.H || ctx.canvas?.height || 0;
    if (!(W > 0) || !(H > 0)) return;
    ctx.save();
    try {
      const x = 12;
      const y = Math.min(H - 34, 168);
      const w = 192;
      const h = 22;
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = COLORS.onDark;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(HUD_TEXT, x + 8, y + h / 2 + 0.5);
    } finally {
      ctx.restore();
    }
  } catch {
    /* drawing must not break the frame */
  }
}

function ensurePanel() {
  if (UI.built && UI.el) return true;
  if (typeof document === 'undefined' || !document) return false;
  try {
    const host = document.getElementById('hud') || document.body;
    if (!host || typeof document.createElement !== 'function') return false;
    const el = document.createElement('div');
    el.id = 'feat-ace-sightcones';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('data-feat-overlay', '1');
      el.setAttribute('aria-live', 'polite');
    }
    el.style.cssText = [
      'padding: 8px 10px',
      'border-radius: 4px',
      `border: 1px solid ${COLORS.trim}`,
      `background: ${COLORS.paper}`,
      `color: ${COLORS.ink}`,
      'font: 12px sans-serif',
      'max-width: 300px',
      'box-sizing: border-box',
    ].join(';');

    const head = document.createElement('div');
    head.textContent = TITLE;
    head.style.cssText = `font: bold 13px sans-serif; color: ${COLORS.ink};`;

    const rule = document.createElement('div');
    rule.textContent = RULE;
    rule.style.cssText = `margin-top: 4px; font-size: 11px; color: ${COLORS.muted};`;

    const info = document.createElement('div');
    info.style.cssText = `margin-top: 6px; white-space: pre-line; font-size: 12px; color: ${COLORS.ink};`;

    el.appendChild(head);
    el.appendChild(rule);
    el.appendChild(info);
    host.appendChild(el);

    UI.el = el;
    UI.info = info;
    UI.built = true;
    UI.html = '';
    return true;
  } catch {
    return false;
  }
}

function panelLines(state) {
  const local = localId(state);
  const lines = [];
  if (!UI.cones.length) lines.push(EMPTY);
  for (const c of UI.cones) {
    const sees = c.seenId !== 0 && c.seenId !== '';
    const tag = sees && sameId(c.seenId, local) ? 'alert' : sees ? 'watching' : 'clear';
    lines.push(`Cone #${c.bot} x${Math.round(c.x)} y${Math.round(c.y)} ${tag}`);
  }
  if (local != null) {
    for (const row of UI.seen) {
      if (sameId(row.id, local)) {
        lines.push(`Seen: ${row.count}${row.alerted ? ' (alert)' : ''}`);
        break;
      }
    }
  }
  return lines;
}

export function panel(state) {
  const st = state && typeof state === 'object' ? state : {};
  if (!ensurePanel()) return;
  try {
    const lines = panelLines(st);
    const joined = [TITLE, RULE, ...lines].join('\n');
    if (joined !== UI.html) {
      UI.html = joined;
      UI.info.textContent = lines.join('\n');
    }
  } catch {
    /* keep panel failures from breaking the frame */
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
