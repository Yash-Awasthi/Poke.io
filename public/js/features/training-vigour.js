// Training vigour client: pulsing aura ring around the player while a strain is active, plus a docked
// HUD panel with strain dot, band pips, cured tick list and a short hint. Read-only over state.
import { COLORS } from '../tokens.js';

const ID = 'training-vigour';
export const STRAIN_COLORS = Object.freeze([COLORS.gold, COLORS.info, COLORS.purple, COLORS.green]);

let current = null;
let dom = null;

function fragOf(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.f && typeof state.f === 'object' && ID in state.f) return state.f[ID] || null;
  return current;
}

function rowOf(state) {
  const frag = fragOf(state);
  if (!frag || !frag.p || typeof frag.p !== 'object') return null;
  const row = frag.p[String(state.id)];
  return Array.isArray(row) ? row : null;
}

function onSnapshot(state, f) {
  if (f && typeof f === 'object') current = f[ID] || null;
  else if (state && state.f && typeof state.f === 'object') current = state.f[ID] || null;
}

function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.arc !== 'function' || !state || state.menu || state.replay) return;
  const row = rowOf(state);
  if (!row) return;
  const strain = row[0] | 0;
  const left = row[1] | 0;
  if (strain <= 0 || left <= 0) return;
  const rows = state.snap && state.snap.p;
  let me = null;
  if (Array.isArray(rows)) {
    for (const r of rows) {
      if (r && (r.id === state.id || r.i === state.id)) {
        me = r;
        break;
      }
    }
  } else if (rows && typeof rows === 'object') {
    me = rows[String(state.id)] || null;
  }
  if (!me || !Number.isFinite(me.x) || !Number.isFinite(me.y)) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
  const color = STRAIN_COLORS[strain % STRAIN_COLORS.length];
  if (typeof ctx.save === 'function') ctx.save();
  ctx.globalAlpha = 0.45 + pulse * 0.35;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  ctx.arc(me.x, me.y, 18 + pulse * 6, 0, Math.PI * 2);
  if (typeof ctx.stroke === 'function') ctx.stroke();
  if (typeof ctx.restore === 'function') ctx.restore();
}

function makeDom(doc) {
  const root = doc.createElement('div');
  root.id = 'feat-training-vigour';
  root.className = 'feat-panel feat-training-vigour';
  root.style.background = COLORS.surface;
  root.style.color = COLORS.ink;
  root.style.border = '2px solid ' + COLORS.ink;
  root.style.borderRadius = '4px';
  root.style.padding = '6px 8px';
  root.style.display = 'flex';
  root.style.flexDirection = 'column';
  root.style.gap = '4px';
  const title = doc.createElement('div');
  title.className = 'tv-title';
  title.textContent = 'Training Vigour';
  title.style.fontWeight = 'bold';
  const body = doc.createElement('div');
  body.className = 'tv-body';
  const hint = doc.createElement('div');
  hint.className = 'tv-hint';
  hint.textContent = 'Walk to spend vigour bands; KO wild partners to spark it.';
  hint.style.color = COLORS.muted;
  root.appendChild(title);
  root.appendChild(body);
  root.appendChild(hint);
  return { root, body, hint };
}

function panel(state) {
  if (!state || typeof document === 'undefined' || !document) return null;
  if (typeof document.getElementById !== 'function' || typeof document.createElement !== 'function') return null;
  const hud = document.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;
  if (!dom || !dom.root) dom = makeDom(document);
  if (dom.root.parentNode !== hud) hud.appendChild(dom.root);
  const frag = fragOf(state);
  const p = frag && frag.p && typeof frag.p === 'object' ? frag.p : null;
  const ids = p ? Object.keys(p) : [];
  while (dom.body.firstChild) dom.body.removeChild(dom.body.firstChild);
  if (ids.length === 0) {
    dom.root.style.display = 'none';
    return dom.root;
  }
  dom.root.style.display = 'flex';
  ids.sort((a, b) => (Number(a) || 0) - (Number(b) || 0));
  for (const id of ids) {
    const row = p[id];
    if (!Array.isArray(row)) continue;
    const strain = row[0] | 0;
    const left = row[1] | 0;
    const entries = Array.isArray(row[2]) ? row[2] : [];
    const line = document.createElement('div');
    line.className = 'tv-row';
    if (line.dataset) line.dataset.pid = String(id);
    const dot = document.createElement('span');
    dot.className = 'tv-dot';
    dot.style.display = 'inline-block';
    dot.style.width = '8px';
    dot.style.height = '8px';
    dot.style.borderRadius = '50%';
    dot.style.background = strain > 0 ? STRAIN_COLORS[strain % STRAIN_COLORS.length] : COLORS.stampLow;
    dot.style.border = '1px solid ' + COLORS.ink;
    line.appendChild(dot);
    const pips = document.createElement('span');
    pips.className = 'tv-pips';
    let marks = '';
    for (let i = 0; i < 4; i++) marks += i < left ? '\u25cf' : '\u25cb';
    const who = String(id) === String(state.id) ? 'you ' : 'P' + id + ' ';
    pips.textContent = ' ' + who + marks + ' ' + left + '/4';
    line.appendChild(pips);
    dom.body.appendChild(line);
    const cured = entries.filter(e => Array.isArray(e) && e[3] === 1);
    if (cured.length > 0) {
      const tick = document.createElement('div');
      tick.className = 'tv-cured';
      tick.style.color = COLORS.greenInk;
      tick.textContent = '\u2713 cured ' + cured.map(e => 'S' + e[1]).join(' ');
      dom.body.appendChild(tick);
    }
  }
  return dom.root;
}

export default { id: 'training-vigour', on: true, onSnapshot, drawWorld, panel };
