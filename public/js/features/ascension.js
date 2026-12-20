// Ascension client: HUD points chip plus dock panel listing the five ladder tiers with Claim buttons.
// Reads only the per-world snapshot fragment; all actions go through state.send on a real click.
import { COLORS } from '../tokens.js';

const ID = 'ascension';
const PANEL_ID = 'feat-ascension';
export const TIERS = Object.freeze([10, 25, 50, 100, 200]);
const THROTTLE = 0.4;

const UI = {
  row: null,
  sig: '',
  el: null,
  state: null,
  tiers: [],
  clicks: [null, null, null, null, null, null],
};

function validate(r) {
  if (!Array.isArray(r) || r.length < 6) return null;
  for (let i = 0; i < 6; i++) {
    if (!Number.isInteger(r[i]) || !Number.isFinite(r[i])) return null;
  }
  if (r[0] <= 0) return null;
  return [r[0], r[1], r[2], r[3], r[4], r[5]];
}

function rowOf(state) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  const bucket = state.f && typeof state.f === 'object' ? state.f[ID] : null;
  const p = bucket && typeof bucket === 'object' ? bucket.p : null;
  if (!p || typeof p !== 'object') return null;
  return validate(p[String(state.id)]);
}

export function onSnapshot(state, f) {
  let row = null;
  if (f && typeof f === 'object' && f[ID]) {
    const bucket = f[ID];
    const p = bucket && typeof bucket === 'object' ? bucket.p : null;
    if (p && typeof p === 'object' && state && state.id != null) row = validate(p[String(state.id)]);
  } else {
    row = rowOf(state);
  }
  UI.row = row;
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx !== 'object' || !state || typeof state !== 'object') return;
  if (state.id == null || !state.me || state.replay || state.menu) return;
  const row = UI.row;
  if (!row || !(row[0] > 0)) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const W = Number(state.W);
  const H = Number(state.H);
  if (!Number.isFinite(W) || !Number.isFinite(H) || W <= 0 || H <= 0) return;
  const label = 'ASC T' + row[1] + ' ' + row[0] + 'pt';
  const canSave = typeof ctx.save === 'function';
  if (canSave) ctx.save();
  ctx.font = 'bold 12px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let tw = label.length * 8;
  if (typeof ctx.measureText === 'function') {
    const m = ctx.measureText(label);
    if (m && Number.isFinite(m.width)) tw = m.width;
  }
  const bw = Math.ceil(tw) + 12;
  const bh = 18;
  const x = W >= bw + 16 ? 8 : Math.max(0, W - bw - 8);
  let y = Math.max(8, H - 96);
  if (y + bh > H - 8) y = Math.max(8, H - bh - 8);
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(x, y, bw, bh);
  if (typeof ctx.strokeRect === 'function') {
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, bw - 2, bh - 2);
  }
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(label, x + 6, y + Math.round(bh / 2));
  if (canSave && typeof ctx.restore === 'function') ctx.restore();
}

function mk(doc, tag, text) {
  const el = typeof doc.createElement === 'function' ? doc.createElement(tag) : null;
  if (!el) return null;
  if (text !== undefined && el.textContent !== text) el.textContent = text;
  return el;
}

function mount(doc) {
  if (UI.el && UI.el.isConnected !== false) return UI.el;
  if (typeof doc.getElementById !== 'function') return null;
  const hud = doc.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;
  const existing = doc.getElementById(PANEL_ID);
  if (existing && existing.parentNode === hud) {
    UI.el = existing;
    return existing;
  }
  const root = mk(doc, 'div');
  if (!root) return null;
  root.id = PANEL_ID;
  if (typeof root.setAttribute === 'function') {
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Ascension');
  }
  if (root.style) {
    root.style.boxSizing = 'border-box';
    root.style.color = COLORS.ink;
    root.style.background = COLORS.surface;
    root.style.border = '2px solid ' + COLORS.trim;
    root.style.padding = '6px 8px';
    root.style.borderRadius = '4px';
    root.style.font = '12px sans-serif';
    root.style.maxWidth = '320px';
  }
  const head = mk(doc, 'div', 'Ascension');
  if (head && head.style) {
    head.style.color = COLORS.ink;
    head.style.fontWeight = 'bold';
    head.style.marginBottom = '2px';
  }
  if (head) root.appendChild(head);
  const rows = [];
  for (let i = 0; i < TIERS.length; i++) {
    const line = mk(doc, 'div');
    if (!line) continue;
    if (line.style) {
      line.style.display = 'flex';
      line.style.alignItems = 'center';
      line.style.gap = '6px';
      line.style.lineHeight = '1.35';
    }
    const tierNo = i + 1;
    const label = mk(doc, 'span', 'Tier ' + tierNo + ' (' + TIERS[i] + ' pt)');
    const status = mk(doc, 'span', 'locked');
    if (status && status.style) status.style.color = COLORS.muted;
    const btn = mk(doc, 'button', 'Claim');
    if (btn) {
      btn.type = 'button';
      if (typeof btn.setAttribute === 'function') btn.setAttribute('data-tier', String(tierNo));
      if (btn.style) {
        btn.style.background = COLORS.surface;
        btn.style.color = COLORS.ink;
        btn.style.border = '2px solid ' + COLORS.trim;
        btn.style.borderRadius = '4px';
        btn.style.font = '12px sans-serif';
        btn.style.cursor = 'pointer';
      }
      if (typeof btn.addEventListener === 'function') {
        btn.addEventListener('click', ev => {
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          claimTier(tierNo);
        });
      }
    }
    if (label) line.appendChild(label);
    if (status) line.appendChild(status);
    if (btn) line.appendChild(btn);
    root.appendChild(line);
    rows.push({ line, status, btn });
  }
  hud.appendChild(root);
  UI.el = root;
  UI.tiers = rows;
  UI.sig = '';
  return root;
}

function eligible(state, tier) {
  if (!state || !state.inGame || typeof state.send !== 'function' || state.replay || state.menu) return false;
  const row = UI.row;
  if (!row || !(row[0] >= TIERS[tier - 1])) return false;
  return (row[2] & (1 << (tier - 1))) === 0;
}

function claimTier(tier) {
  const state = UI.state;
  if (!eligible(state, tier)) return;
  const row = UI.row;
  const sig = row[0] + '|' + row[1] + '|' + row[2];
  const t = Number.isFinite(state.snap && state.snap.t) ? state.snap.t : 0;
  const last = UI.clicks[tier];
  if (last && last.sig === sig && t - last.t < THROTTLE) return;
  UI.clicks[tier] = { sig, t };
  state.send({ f: ID, op: 'claim', tier });
}

function syncOverlay(root, state) {
  if (!root || typeof root.setAttribute !== 'function') return;
  const ov = state && state.overlay !== false && state.overlay !== 0 && state.overlay !== '0';
  if (ov) root.setAttribute('data-feat-overlay', '1');
  else if (typeof root.removeAttribute === 'function') root.removeAttribute('data-feat-overlay');
}

export function panel(state) {
  if (state && typeof state === 'object') {
    UI.state = state;
    UI.row = rowOf(state);
  } else {
    UI.state = null;
    UI.row = null;
  }
  if (typeof document === 'undefined' || !document) return;
  const row = UI.row;
  const s = UI.state;
  if (!row) {
    if (UI.el) UI.el.hidden = true;
    return;
  }
  const root = mount(document);
  if (!root) return;
  syncOverlay(root, s);
  const inGame = !!(s && s.inGame && typeof s.send === 'function' && !s.replay && !s.menu);
  const sig = row.join(',') + '|' + (inGame ? 1 : 0) + '|' + (s && s.overlay ? 1 : 0);
  if (sig === UI.sig) return;
  UI.sig = sig;
  root.hidden = false;
  const pts = row[0];
  const mask = row[2];
  for (let i = 0; i < TIERS.length; i++) {
    const entry = UI.tiers[i];
    if (!entry) continue;
    const tier = i + 1;
    const claimed = (mask & (1 << i)) !== 0;
    const unlocked = pts >= TIERS[i];
    const text = claimed ? 'claimed' : unlocked ? 'unlocked' : 'locked';
    if (entry.status && entry.status.textContent !== text) entry.status.textContent = text;
    if (entry.btn) {
      const can = inGame && unlocked && !claimed;
      if (entry.btn.disabled !== !can) entry.btn.disabled = !can;
    }
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
