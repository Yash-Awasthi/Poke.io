import { COLORS } from '../tokens.js';

const ID = 'relic-mystery';
const RING_R = 28;
const PULSE_MS = 1400;
const TITLE = 'Mystery Echoes';
const RULE = 'Finish a region mystery, then return to its relic in the matching season or after beating a travelling trainer.';
const MAX_ROWS = 8;
const FAR_PX = 700;
const NEAR_PX = 420;

export const UI = {
  t: -1,
  id: null,
  e: [],
  done: 0,
  total: 25,
  built: false,
  el: null,
  html: '',
};

const VIEW = {
  el: null,
  nodes: null,
  state: null,
};

function clearPanelNodes() {
  if (UI.el && UI.el.parentNode && typeof UI.el.parentNode.removeChild === 'function') {
    UI.el.parentNode.removeChild(UI.el);
  }
  VIEW.el = null;
  VIEW.nodes = null;
  VIEW.state = null;
}

function resetUI(state) {
  const id = state && state.id != null ? state.id : null;
  const rawT = state && state.snap ? state.snap.t : null;
  const t = Number.isFinite(rawT) ? rawT : null;
  const idChanged = UI.id !== id;
  const wentBack = t != null && UI.t >= 0 && t < UI.t;
  if (!idChanged && !wentBack) {
    if (t != null) UI.t = t;
    return false;
  }
  clearPanelNodes();
  UI.t = t == null ? -1 : t;
  UI.id = id;
  UI.e = [];
  UI.done = 0;
  UI.total = 25;
  UI.built = false;
  UI.el = null;
  UI.html = '';
  return true;
}

function playerRow(state) {
  if (!state || state.id == null || !state.snap || !Array.isArray(state.snap.p)) return null;
  const rows = state.snap.p;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row && row.id === state.id && Number.isFinite(row.x) && Number.isFinite(row.y)) {
      return row;
    }
  }
  return null;
}

export function onSnapshot(state, f) {
  const st = state || {};
  resetUI(st);
  const src = f && typeof f === 'object' ? f[ID] : null;
  const rows = [];
  if (src && Array.isArray(src.e)) {
    for (let i = 0; i < src.e.length && rows.length < MAX_ROWS; i++) {
      const entry = src.e[i];
      if (!Array.isArray(entry) || entry.length < 6) continue;
      const r = entry[0];
      const x = entry[1];
      const y = entry[2];
      const ready = entry[3];
      const seasonIdx = entry[4];
      const title = entry[5];
      if (!Number.isFinite(r) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (!Number.isFinite(ready) || !Number.isFinite(seasonIdx)) continue;
      if (typeof title !== 'string') continue;
      rows.push({
        r,
        x,
        y,
        ready: ready ? 1 : 0,
        s: seasonIdx | 0,
        title: title.slice(0, 32),
      });
    }
  }
  UI.e = rows;
  let done = 0;
  let total = 25;
  if (src && Array.isArray(src.p) && st.id != null) {
    for (let i = 0; i < src.p.length; i++) {
      const row = src.p[i];
      if (!Array.isArray(row) || row[0] !== st.id) continue;
      done = Number.isFinite(row[1]) ? Math.round(row[1]) : 0;
      total = Number.isFinite(row[2]) && row[2] > 0 ? Math.round(row[2]) : 25;
      break;
    }
  }
  UI.done = done;
  UI.total = total;
}

export function nearest(state) {
  if (!state || state.id == null) return null;
  const me = playerRow(state);
  if (!me) return null;
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < UI.e.length; i++) {
    const row = UI.e[i];
    if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const dist = Math.hypot(row.x - me.x, row.y - me.y);
    if (Number.isFinite(dist) && dist < bestDist) {
      bestDist = dist;
      best = row;
    }
  }
  return best ? { row: best, dist: bestDist } : null;
}

function drawRing(ctx, row, pulse, z) {
  const radius = (RING_R + 4 * pulse) / z;
  ctx.save();
  try {
    ctx.globalAlpha = row.ready ? 0.75 : 0.25;
    ctx.strokeStyle = row.ready ? COLORS.gold : COLORS.muted;
    ctx.lineWidth = 2 / z;
    ctx.beginPath();
    ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawDiamond(ctx, row, z) {
  const d = 6 / z;
  const x = row.x;
  const y = row.y;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.goldTint;
    ctx.beginPath();
    ctx.moveTo(x, y - d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x, y + d);
    ctx.lineTo(x - d, y);
    ctx.closePath();
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

function drawTitle(ctx, row, z) {
  const x = row.x;
  const y = row.y - 40 / z;
  ctx.save();
  try {
    ctx.globalAlpha = 0.9;
    ctx.font = `bold ${10 / z}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    if (typeof ctx.strokeText === 'function') ctx.strokeText(row.title, x, y);
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(row.title, x, y);
  } finally {
    ctx.restore();
  }
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  const st = state || {};
  resetUI(st);
  if (st.id == null || !st.snap || !UI.e.length) return;
  const z = Math.max(0.6, (cam && cam.z) || 1);
  const now = Number.isFinite(st.now) ? st.now : 0;
  const me = playerRow(st);
  ctx.save();
  try {
    for (let i = 0; i < UI.e.length; i++) {
      const row = UI.e[i];
      if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      const dist = me ? Math.hypot(row.x - me.x, row.y - me.y) : Infinity;
      if (!row.ready && dist > FAR_PX) continue;
      const pulse = 0.5 + 0.5 * Math.sin(now / (PULSE_MS / (2 * Math.PI)) + row.r);
      drawRing(ctx, row, pulse, z);
      if (row.ready) drawDiamond(ctx, row, z);
      if (dist <= NEAR_PX) drawTitle(ctx, row, z);
    }
  } catch (err) {
    void err;
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  const st = state || {};
  resetUI(st);
  if (st.id == null || !st.me || !UI.e.length) return;
  const W = st.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = st.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W > 0) || !(H > 0)) return;
  const x = 12;
  const y = Math.min(H - 34, 96);
  const w = 150;
  const h = 22;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.gold;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = COLORS.onDark;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`ECHOES ${UI.done}/${UI.total}`, x + 8, y + h / 2);
  } catch (err) {
    void err;
  } finally {
    ctx.restore();
  }
}

function styleNode(node, styles) {
  if (!node || !node.style) return;
  const keys = Object.keys(styles);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    node.style[key] = styles[key];
  }
}

function panelText(state) {
  if (!state.me) return { text: 'Mystery Echoes: spectating', color: COLORS.ink, showButton: false };
  if (!UI.e.length) return { text: 'No echo-ready regions yet.', color: COLORS.ink, showButton: false };
  const near = nearest(state);
  if (!near) return { text: 'No echo-ready regions yet.', color: COLORS.ink, showButton: false };
  const row = near.row;
  const paces = Math.max(1, Math.round(near.dist / 4));
  const tail = row.ready ? 'echo ready' : `season ${row.s + 1} or trainer win needed`;
  return {
    text: `Nearest: ${row.title} â€” ${paces} paces â€” ${tail}`,
    color: row.ready ? COLORS.green : COLORS.ink,
    showButton: true,
  };
}

function sendEcho() {
  const cur = VIEW.state;
  if (cur && typeof cur.send === 'function') cur.send({ f: ID, op: 'echo' });
}

function buildPanelBody(doc, el) {
  el.textContent = '';
  const header = doc.createElement('div');
  styleNode(header, {
    fontWeight: 'bold',
    color: COLORS.ink,
    marginBottom: '2px',
  });
  const rule = doc.createElement('div');
  styleNode(rule, {
    color: COLORS.muted,
    fontSize: '11px',
    marginBottom: '4px',
  });
  rule.textContent = RULE;
  const status = doc.createElement('div');
  styleNode(status, {
    color: COLORS.ink,
    fontSize: '12px',
    marginBottom: '4px',
  });
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = 'Echo';
  styleNode(button, {
    background: COLORS.gold,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    borderRadius: '4px',
    padding: '2px 10px',
    font: 'bold 11px sans-serif',
    cursor: 'pointer',
  });
  if (typeof button.addEventListener === 'function') {
    button.addEventListener('click', sendEcho);
  } else {
    button.onclick = sendEcho;
  }
  el.appendChild(header);
  el.appendChild(rule);
  el.appendChild(status);
  el.appendChild(button);
  return { el, header, rule, status, button };
}

function ensurePanel() {
  let doc = document;
  if (!doc) return false;
  let el = UI.el;
  if (!el) {
    if (typeof doc.getElementById === 'function') el = doc.getElementById('feat-relic-mystery');
    if (!el) {
      if (typeof doc.createElement !== 'function') return false;
      el = doc.createElement('div');
      if (!el) return false;
      el.id = 'feat-relic-mystery';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
      if (!host || typeof host.appendChild !== 'function') return false;
      host.appendChild(el);
    }
    UI.el = el;
  }
  styleNode(el, {
    display: 'block',
    padding: '8px',
    margin: '4px 0',
    background: COLORS.paper,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    borderRadius: '4px',
    maxWidth: '300px',
    font: '12px sans-serif',
  });
  if (!UI.built || !VIEW.nodes || VIEW.nodes.el !== el) {
    if (typeof doc.createElement !== 'function' || typeof el.appendChild !== 'function') return false;
    VIEW.nodes = buildPanelBody(doc, el);
    VIEW.el = el;
    UI.built = true;
    UI.html = '';
  }
  return true;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const st = state || {};
  resetUI(st);
  VIEW.state = st;
  if (!ensurePanel()) return;
  const nodes = VIEW.nodes;
  if (!nodes) return;
  const info = panelText(st);
  const headerText = `${TITLE} â€” ${UI.done}/${UI.total}`;
  const joined = [headerText, RULE, info.text].join('\n');
  if (joined !== UI.html) {
    UI.html = joined;
    nodes.header.textContent = headerText;
    nodes.rule.textContent = RULE;
    nodes.status.textContent = info.text;
    styleNode(nodes.status, { color: info.color });
  }
  styleNode(nodes.button, { display: info.showButton ? 'inline-block' : 'none' });
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
