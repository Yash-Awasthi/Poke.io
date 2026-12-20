// Client side of staged town scenes: ghost walker marker under entities, soft letterbox bars in the
// HUD and a dock panel button. Reads only the snapshot fragment; sends actions through state.send.
import { COLORS } from '../tokens.js';

const BAR_MAX = 36;
let phase = 0;
let curState = null;
let root = null;
let btnPlay = null;
let btnStop = null;
let lastActive = null;
let lastDisabled = null;

function rowOf(state) {
  return state?.f?.['scene-scripts']?.p?.[String(state?.id)];
}

function onSnapshot(state, f) {
  phase++;
}

function drawUnderWorld(ctx, cam, state) {
  if (!ctx || state?.menu || state?.replay) return;
  const row = rowOf(state);
  if (!row) return;
  const gx = Number(row[6]);
  const gy = Number(row[7]);
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
  const walking = !!row[8];
  const bob = walking ? Math.sin(phase * 0.18) * 2 : 0;
  const cy = gy - 4 + bob;
  ctx.save?.();
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') ctx.ellipse(gx, cy, 12, 6, 0, 0, Math.PI * 2);
  else ctx.arc(gx, cy, 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = COLORS.paper;
  ctx.beginPath();
  ctx.arc(gx, cy - 12 + bob, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore?.();
}

function barHeight(row) {
  const panT10 = Number(row[5]) || 0;
  const locked = !!row[2];
  const base = locked ? 8 : 2;
  const grow = Math.max(0, panT10) * 1.8;
  return Math.max(0, Math.min(BAR_MAX, Math.round(base + grow)));
}

function drawHud(ctx, state) {
  if (!ctx || state?.menu || state?.replay) return;
  const row = rowOf(state);
  if (!row) return;
  const w = Number(ctx.canvas?.width) || 0;
  const h = Number(ctx.canvas?.height) || 0;
  if (w <= 0 || h <= 0) return;
  const bh = barHeight(row);
  if (bh <= 0) return;
  ctx.save?.();
  ctx.fillStyle = COLORS.ink;
  if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(0, 0, w, bh);
    ctx.fillRect(0, h - bh, w, bh);
  }
  ctx.restore?.();
}

function makeButton(doc, label, onClick) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.style.cssText = 'padding:4px 8px;border:2px solid var(--pk-trim);border-radius:4px;' + 'background:var(--pk-surface);color:var(--pk-ink);font:inherit;cursor:pointer;';
  if (typeof b.addEventListener === 'function') b.addEventListener('click', onClick);
  return b;
}

function send(op) {
  if (curState && typeof curState.send === 'function') curState.send({ f: 'scene-scripts', op });
}

function ensureDom() {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || typeof doc.createElement !== 'function') return null;
  if (!root) {
    root = doc.createElement('div');
    root.id = 'feat-scene-scripts';
    root.style.cssText = 'display:flex;gap:4px;align-items:center;padding:4px;border-radius:4px;' + 'background:var(--pk-surface);color:var(--pk-ink);';
    btnPlay = makeButton(doc, 'Play town scene', () => send('start'));
    btnStop = makeButton(doc, 'Stop', () => send('stop'));
    root.appendChild(btnPlay);
    root.appendChild(btnStop);
  }
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (hud && root.parentNode !== hud && typeof hud.appendChild === 'function') hud.appendChild(root);
  return root;
}

function panel(state) {
  curState = state;
  try {
    if (!ensureDom()) return;
    const active = !!rowOf(state);
    const inGame = !!state?.inGame && !state?.menu && !state?.replay;
    const disabled = !active && !inGame;
    if (btnStop) {
      if (btnStop.style) btnStop.style.display = active ? '' : 'none';
      btnStop.disabled = !active;
    }
    if (btnPlay && (lastDisabled !== disabled || lastActive !== active)) {
      btnPlay.disabled = disabled;
      lastDisabled = disabled;
      lastActive = active;
    }
  } catch {}
}

export default { id: 'scene-scripts', on: true, onSnapshot, drawUnderWorld, drawHud, panel };
