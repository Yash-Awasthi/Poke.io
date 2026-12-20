import { COLORS } from '../tokens.js';

const BOUND_R = 160;
const SIG_R = 26;
const TITLE = 'Site Trials';
const RULE = 'Stand at a discovered site and press Enter Trial: touch the three sigils in 45 s.';
const MAX_SHOW = 8;

const UI = { t: -1, id: null, rows: [], built: false, el: null, html: '' };

let liveState = null;

function resetIfNeeded(state) {
  const id = state && state.id != null ? state.id : null;
  const snap = state && state.snap ? state.snap : null;
  const t = snap && Number.isFinite(snap.t) ? snap.t : -1;
  if (id !== UI.id || (UI.t >= 0 && t >= 0 && t < UI.t)) {
    UI.rows = [];
    UI.html = '';
  }
  UI.id = id;
  UI.t = t;
}

function validRow(row) {
  if (!Array.isArray(row) || row.length < 13) return null;
  for (let i = 0; i < 13; i++) {
    if (!Number.isFinite(row[i])) return null;
  }
  return row;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  resetIfNeeded(state);
  const src = f && typeof f === 'object' ? f['site-trial'] : null;
  const raw = src && Array.isArray(src.r) ? src.r : [];
  const rows = [];
  for (let i = 0; i < raw.length && rows.length < MAX_SHOW; i++) {
    const row = validRow(raw[i]);
    if (!row) continue;
    const pid = row[0];
    const siteId = row[1];
    const cx = row[2];
    const cy = row[3];
    const step = row[4];
    const leftSec = row[5];
    const mask = row[6];
    const x0 = row[7];
    const y0 = row[8];
    const x1 = row[9];
    const y1 = row[10];
    const x2 = row[11];
    const y2 = row[12];
    rows.push({
      pid,
      siteId,
      cx,
      cy,
      step: step | 0,
      left: Math.max(0, leftSec),
      mask: mask | 0,
      sig: [
        [x0, y0],
        [x1, y1],
        [x2, y2],
      ],
    });
  }
  UI.rows = rows;
}

export function myTrial(state) {
  if (!state || state.id == null) return null;
  for (let i = 0; i < UI.rows.length; i++) {
    if (UI.rows[i].pid === state.id) return UI.rows[i];
  }
  return null;
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap || !UI.rows.length) return;
  const z = Math.max(0.6, (cam && cam.z) || 1);
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    for (let k = 0; k < UI.rows.length; k++) {
      const row = UI.rows[k];
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1.5 / z;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([8 / z, 6 / z]);
      ctx.beginPath();
      ctx.arc(row.cx, row.cy, BOUND_R / z, 0, Math.PI * 2);
      ctx.stroke();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      for (let i = 0; i < 3; i++) {
        const s = row.sig[i];
        if (!s) continue;
        const sx = s[0];
        const sy = s[1];
        const taken = (row.mask & (1 << i)) !== 0;
        const pulse = taken ? 0.5 : 0.55 + 0.35 * Math.sin(now / 220 + i);
        const color = taken ? COLORS.green : COLORS.gold;
        const ringR = (SIG_R / z) * (taken ? 0.7 : 1);
        ctx.globalAlpha = taken ? 0.85 : pulse;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2 / z;
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = taken ? COLORS.green : COLORS.goldTint;
        ctx.beginPath();
        ctx.arc(sx, sy, 6 / z, 0, Math.PI * 2);
        ctx.fill();
        if (taken) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = COLORS.ink;
          ctx.lineWidth = 2 / z;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sx - 4.5 / z, sy + 0.5 / z);
          ctx.lineTo(sx - 1 / z, sy + 3.5 / z);
          ctx.lineTo(sx + 5 / z, sy - 4 / z);
          ctx.stroke();
        }
        if (i === row.step) {
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = COLORS.goldTint;
          ctx.lineWidth = 2 / z;
          ctx.beginPath();
          ctx.arc(sx, sy, (SIG_R + 6) / z, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  const t = myTrial(state);
  if (!ctx || !state || state.id == null || !state.me || !t) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W > 0) || !(H > 0)) return;
  const x = 12;
  const y = Math.min(H - 34, 74);
  const w = 160;
  const h = 22;
  const step = Math.min(3, Math.max(0, t.step));
  const text = `TRIAL ${step}/3 ${Math.ceil(t.left)}s`;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = COLORS.onDark;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 8, y + h / 2);
  } finally {
    ctx.restore();
  }
}

function ensurePanel() {
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    if (UI.el && UI.el.parentNode) return UI.el;
    let el = UI.el;
    if (!el) {
      el = typeof document.getElementById === 'function' ? document.getElementById('feat-site-trial') : null;
      if (!el) {
        el = document.createElement('div');
        el.id = 'feat-site-trial';
      }
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      UI.el = el;
    }
    if (!el.parentNode) {
      const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
      if (!host || typeof host.appendChild !== 'function') return null;
      host.appendChild(el);
    }
    return el;
  } catch {
    return null;
  }
}

function stylePanel(el) {
  if (!el || !el.style) return;
  el.style.background = COLORS.paper;
  el.style.color = COLORS.ink;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '300px';
  el.style.boxSizing = 'border-box';
}

function sendEnter() {
  const st = liveState;
  if (st && typeof st.send === 'function') st.send({ f: 'site-trial', op: 'enter' });
}

function buildPanel(el) {
  if (UI.built && el.firstChild && el.lastChild) return;
  while (el.firstChild) el.removeChild(el.firstChild);
  stylePanel(el);
  const txt = document.createElement('div');
  txt.id = 'feat-site-trial-text';
  if (txt.style) {
    txt.style.whiteSpace = 'pre-line';
    txt.style.color = COLORS.ink;
    txt.style.margin = '0 0 6px 0';
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'feat-site-trial-enter';
  btn.textContent = 'Enter Trial';
  if (btn.style) {
    btn.style.background = COLORS.gold;
    btn.style.color = COLORS.ink;
    btn.style.border = '2px solid ' + COLORS.ink;
    btn.style.borderRadius = '4px';
    btn.style.padding = '4px 8px';
    btn.style.font = 'bold 12px sans-serif';
    btn.style.cursor = 'pointer';
  }
  if (typeof btn.addEventListener === 'function') btn.addEventListener('click', sendEnter);
  else btn.onclick = sendEnter;
  el.appendChild(txt);
  el.appendChild(btn);
  UI.built = true;
}

function ownPos(state, me) {
  if (Number.isFinite(me && me.x) && Number.isFinite(me && me.y)) return { x: me.x, y: me.y };
  const rows = state && state.snap && Array.isArray(state.snap.p) ? state.snap.p : [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    if (r.i !== state.id && r.id !== state.id) continue;
    if (Number.isFinite(r.x) && Number.isFinite(r.y)) return { x: r.x, y: r.y };
  }
  return null;
}

function nearestDiscovered(state, me, sites, disc) {
  const pos = ownPos(state, me);
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || !disc.includes(s.id)) continue;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
    const d = pos ? Math.hypot(s.x - pos.x, s.y - pos.y) : 0;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (!best) return null;
  return {
    n: best.n != null ? String(best.n) : '#' + best.id,
    paces: Math.max(0, Math.round(bestD / 4)),
  };
}

export function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  buildPanel(el);
  liveState = state || null;
  const st = state || {};
  const me = st.me && typeof st.me === 'object' ? st.me : null;
  const snap = st.snap && typeof st.snap === 'object' ? st.snap : null;
  const sites = snap && Array.isArray(snap.sites) ? snap.sites : [];
  const t = me ? myTrial(st) : null;
  const lines = [TITLE, RULE];
  if (!me) {
    lines.push('Site Trials: spectating');
  } else {
    const disc = Array.isArray(me.disc) ? me.disc : [];
    lines.push(`Discovered sites: ${disc.length} / ${sites.length}`);
    if (t) {
      const step = Math.min(3, Math.max(0, t.step) + 1);
      lines.push(`Trial at site #${t.siteId}: sigil ${step}/3, ${Math.ceil(t.left)}s left`);
    } else {
      const near = nearestDiscovered(st, me, sites, disc);
      if (near) lines.push(`Nearest discovered site: ${near.n} (${near.paces} paces)`);
      else lines.push('Find a hidden site first.');
    }
  }
  const html = lines.join('\n');
  if (html !== UI.html) {
    const txt = el.firstChild;
    if (txt) txt.textContent = html;
    else el.textContent = html;
    UI.html = html;
  }
}

export default { id: 'site-trial', on: true, onSnapshot, drawWorld, drawHud, panel };
