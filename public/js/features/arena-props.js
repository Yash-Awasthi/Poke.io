// Arena props world drawing: intact crates/pods/pillars and short debris puffs read from
// the `arena-props` snapshot fragment. Read-only, null-safe, no keys or network sends.
import { COLORS } from '../tokens.js';

const ID = 'arena-props';
const PAD = 40;
const MAX_ROWS = 24;
const MAX_DEBRIS = 8;

let frag = null;
let underAt = NaN;

function fragOf(state) {
  const f = state && typeof state === 'object' ? state.f : null;
  const raw = f && typeof f === 'object' ? f[ID] : null;
  if (raw && typeof raw === 'object') return raw;
  return frag;
}

export function onSnapshot(state, f) {
  const sf = state && typeof state === 'object' && state.f && typeof state.f === 'object' ? state.f[ID] : undefined;
  const alt = f && typeof f === 'object' ? f[ID] : null;
  const raw = sf !== undefined ? sf : alt;
  frag = raw && typeof raw === 'object' ? raw : null;
}

function view(ctx, cam, state) {
  const z = cam && Number.isFinite(cam.z) && cam.z > 0 ? cam.z : 1;
  const me = state && state.me && typeof state.me === 'object' ? state.me : null;
  const cx = cam && Number.isFinite(cam.x) ? cam.x : me && Number.isFinite(me.x) ? me.x : 0;
  const cy = cam && Number.isFinite(cam.y) ? cam.y : me && Number.isFinite(me.y) ? me.y : 0;
  const cw = ctx && ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
  const ch = ctx && ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
  const W = state && Number.isFinite(state.W) ? state.W : cw;
  const H = state && Number.isFinite(state.H) ? state.H : ch;
  return {
    cx,
    cy,
    hw: W > 0 ? W / (2 * z) + PAD : Infinity,
    hh: H > 0 ? H / (2 * z) + PAD : Infinity,
  };
}

function visible(v, x, y) {
  return Math.abs(x - v.cx) <= v.hw && Math.abs(y - v.cy) <= v.hh;
}

function fillCircle(ctx, x, y, r) {
  if (typeof ctx.arc !== 'function') return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (typeof ctx.fill === 'function') ctx.fill();
}

function outlineCircle(ctx, x, y, r, color) {
  if (typeof ctx.arc !== 'function' || typeof ctx.stroke !== 'function') return;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

function drawProp(ctx, x, y, ty, hp) {
  if (ty === 0) {
    // Crate: amber box with a pale lid and a crack when damaged.
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = COLORS.amber;
      ctx.fillRect(x - 13, y - 13, 26, 26);
      ctx.fillStyle = COLORS.goldTint;
      ctx.fillRect(x - 10, y - 10, 20, 5);
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 13, y - 13, 26, 26);
      }
    } else {
      ctx.fillStyle = COLORS.amber;
      fillCircle(ctx, x, y, 13);
    }
    if (hp <= 1 && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 8, y - 4);
      ctx.lineTo(x + 8, y + 6);
      ctx.moveTo(x - 8, y + 6);
      ctx.lineTo(x + 4, y - 8);
      ctx.stroke();
    }
  } else if (ty === 1) {
    // Fused pod: green orb with two darker seeds.
    ctx.fillStyle = COLORS.green;
    fillCircle(ctx, x, y, 14);
    ctx.fillStyle = COLORS.greenInk;
    fillCircle(ctx, x - 4, y - 3, 3);
    fillCircle(ctx, x + 5, y + 2, 3);
    outlineCircle(ctx, x, y, 14, COLORS.ink);
  } else {
    // Pillar: slate column with a trim cap.
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = COLORS.slate;
      ctx.fillRect(x - 10, y - 17, 20, 34);
      ctx.fillStyle = COLORS.trim;
      ctx.fillRect(x - 12, y - 19, 24, 6);
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 10, y - 17, 20, 34);
      }
    } else {
      ctx.fillStyle = COLORS.slate;
      fillCircle(ctx, x, y, 15);
    }
  }
}

function drawDebris(ctx, x, y, a) {
  const dx = Math.cos(a) * 6;
  const dy = Math.sin(a) * 6;
  ctx.fillStyle = COLORS.stampMid;
  fillCircle(ctx, x + dx, y + dy, 3);
  fillCircle(ctx, x - dx * 0.5, y - dy * 0.5, 2);
}

function drawScene(ctx, cam, state) {
  if (!ctx || typeof ctx !== 'object') return;
  const data = fragOf(state);
  if (!data) return;
  const c = Array.isArray(data.c) ? data.c : [];
  const d = Array.isArray(data.d) ? data.d : [];
  if (!c.length && !d.length) return;
  const v = view(ctx, cam, state);
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    for (let i = 0; i < c.length && i < MAX_ROWS; i++) {
      const row = c[i];
      if (!Array.isArray(row)) continue;
      const x = row[0];
      const y = row[1];
      const ty = row[2];
      const hp = row[3];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (ty !== 0 && ty !== 1 && ty !== 2) continue;
      if (!Number.isFinite(hp)) continue;
      if (!visible(v, x, y)) continue;
      drawProp(ctx, x, y, ty, hp);
    }
    for (let i = 0; i < d.length && i < MAX_DEBRIS; i++) {
      const row = d[i];
      if (!Array.isArray(row)) continue;
      const x = row[0];
      const y = row[1];
      const a = row[2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(a)) continue;
      if (!visible(v, x, y)) continue;
      drawDebris(ctx, x, y, a);
    }
  } finally {
    if (canSave) ctx.restore();
  }
}

export function drawUnderWorld(ctx, cam, state) {
  drawScene(ctx, cam, state);
  underAt = state && Number.isFinite(state.now) ? state.now : NaN;
}

export function drawWorld(ctx, cam, state) {
  if (Number.isFinite(underAt) && state && state.now === underAt) return;
  drawScene(ctx, cam, state);
}

function panelRoot(doc) {
  let root = typeof doc.getElementById === 'function' ? doc.getElementById('feat-' + ID) : null;
  if (root) return root;
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!hud || typeof doc.createElement !== 'function' || typeof hud.appendChild !== 'function') return null;
  root = doc.createElement('div');
  root.id = 'feat-' + ID;
  if (typeof root.setAttribute === 'function') root.setAttribute('data-feat-overlay', '1');
  hud.appendChild(root);
  return root;
}

export function panel(state) {
  try {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc) return;
    const root = panelRoot(doc);
    if (!root) return;
    const data = fragOf(state);
    const c = data && Array.isArray(data.c) ? data.c.length : 0;
    const d = data && Array.isArray(data.d) ? data.d.length : 0;
    if (!c && !d) {
      root.hidden = true;
      return;
    }
    root.hidden = false;
    const text = 'Props ' + c + ' Debris ' + d;
    if (root.textContent !== text) root.textContent = text;
  } catch {
    // DOM issues stay local; canvas drawing is the primary surface.
  }
}

export default { id: ID, on: true, onSnapshot, drawUnderWorld, drawWorld, panel };
