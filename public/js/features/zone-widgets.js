// Client zone-widgets feature: world tint rings with timer arcs, HUD hint and place panel.
import { COLORS } from '../tokens.js';

const ID = 'zone-widgets';
const ROOT_ID = 'feat-zone-widgets';
const KINDS = Object.freeze(['smoke', 'screen', 'sub', 'protect']);
const LABELS = Object.freeze({ smoke: 'Smoke', screen: 'Screen', sub: 'Sub', protect: 'Protect' });
const TTL10 = Object.freeze([60, 80, 100, 20]);
const MAX_ROWS = 12;
const MAX_CD = 60;
const FONT = "'Press Start 2P', 'Courier New', monospace";

function colorOf(keys, fallback) {
  for (const key of keys) {
    const value = COLORS && COLORS[key];
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
}

const TINTS = Object.freeze([
  Object.freeze({ fill: colorOf(['smoke', 'muted', 'inkSoft', 'ink'], '#6b6478'), stroke: colorOf(['ink', 'text'], '#e9e2f4'), arc: colorOf(['accent', 'ink'], '#f6d36b') }),
  Object.freeze({ fill: colorOf(['screen', 'sky', 'water', 'info', 'accent'], '#4b7fa8'), stroke: colorOf(['sky', 'accent', 'ink'], '#a9d4f5'), arc: colorOf(['accent', 'ink'], '#f6d36b') }),
  Object.freeze({ fill: colorOf(['sub', 'gold', 'warn', 'accent'], '#c59a3a'), stroke: colorOf(['warn', 'gold', 'accent'], '#f3d37a'), arc: colorOf(['accent', 'ink'], '#f6d36b') }),
  Object.freeze({ fill: colorOf(['protect', 'good', 'heal', 'grass', 'accent'], '#4f9a68'), stroke: colorOf(['good', 'heal', 'accent'], '#9fe0b0'), arc: colorOf(['accent', 'ink'], '#f6d36b') }),
]);

const ROOT_CSS = [
  'position:fixed',
  'left:8px',
  'bottom:196px',
  'z-index:45',
  'max-width:300px',
  'padding:6px',
  'background:var(--pk-surface,#1d1830)',
  'color:var(--pk-ink,#f4effa)',
  'border:2px solid var(--pk-trim,#6d6288)',
  'border-radius:6px',
  'font:10px ' + FONT,
  'pointer-events:auto',
  'box-sizing:border-box',
].join(';');

const BTN_CSS = [
  'cursor:pointer',
  'font:inherit',
  'padding:4px 6px',
  'background:var(--pk-paper,#2c2545)',
  'color:var(--pk-ink,#f4effa)',
  'border:2px solid var(--pk-trim,#6d6288)',
  'border-radius:4px',
].join(';');

const ui = {
  snap: null,
  state: null,
  root: null,
  buttons: null,
  status: null,
};

function isObj(v) {
  return v != null && typeof v === 'object';
}

function finite(v, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function hasOwn(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function fragmentOf(state) {
  const f = state && state.f;
  if (isObj(f)) {
    const frag = hasOwn(f, ID) ? f[ID] : null;
    ui.snap = isObj(frag) ? frag : null;
    return ui.snap;
  }
  return ui.snap;
}

function parseRows(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const row of raw) {
    if (rows.length >= MAX_ROWS) break;
    if (!Array.isArray(row) || row.length < 6) continue;
    const id = finite(row[0], 0);
    const kind = finite(row[1], -1);
    const x = finite(row[2], NaN);
    const y = finite(row[3], NaN);
    const r = finite(row[4], NaN);
    const t10 = finite(row[5], 0);
    if (!Number.isInteger(kind) || kind < 0 || kind >= KINDS.length) continue;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || !(r > 0)) continue;
    rows.push([Math.max(0, Math.floor(id)), kind, x, y, Math.min(400, Math.max(1, r)), Math.min(600, Math.max(0, t10))]);
  }
  return rows;
}

function cooldownOf(frag, state) {
  if (!isObj(frag) || !isObj(frag.p) || !isObj(state)) return 0;
  const key = String(state.id);
  if (!hasOwn(frag.p, key)) return 0;
  const raw = frag.p[key];
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_CD, Math.round(n)));
}

function parseFrag(state) {
  const frag = fragmentOf(state);
  return { rows: parseRows(frag && frag.z), cd: cooldownOf(frag, state) };
}

function onSnapshot(state, f) {
  if (isObj(f)) {
    ui.snap = f;
    return;
  }
  const frag = isObj(state) && isObj(state.f) && hasOwn(state.f, ID) ? state.f[ID] : null;
  ui.snap = isObj(frag) ? frag : null;
}

function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.beginPath !== 'function' || typeof ctx.arc !== 'function') return;
  const { rows } = parseFrag(state);
  if (!rows.length) return;
  const zoom = Math.max(0.01, finite(cam && cam.z, 1));
  const camX = finite(cam && cam.x, 0);
  const camY = finite(cam && cam.y, 0);
  const offX = finite(cam && cam.sx, 0);
  const offY = finite(cam && cam.sy, 0);
  const canSave = typeof ctx.save === 'function';
  if (canSave) ctx.save();
  for (const row of rows) {
    const kind = row[1];
    const sx = (row[2] - camX) * zoom + offX;
    const sy = (row[3] - camY) * zoom + offY;
    const rad = Math.max(2, row[4] * zoom);
    const tint = TINTS[kind] || TINTS[0];
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = tint.fill;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    if (typeof ctx.fill === 'function') ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = tint.stroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    if (typeof ctx.stroke === 'function') ctx.stroke();
    const ttl = TTL10[kind] || 60;
    const frac = Math.max(0, Math.min(1, row[5] / ttl));
    if (frac > 0) {
      ctx.beginPath();
      ctx.arc(sx, sy, rad + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.strokeStyle = tint.arc;
      ctx.lineWidth = 2;
      if (typeof ctx.stroke === 'function') ctx.stroke();
    }
    if (typeof ctx.fillText === 'function') {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = tint.stroke;
      ctx.font = `9px ${FONT}`;
      ctx.fillText(`${(row[5] / 10).toFixed(1)}s`, sx, sy + 2);
    }
  }
  ctx.globalAlpha = 1;
  if (canSave && typeof ctx.restore === 'function') ctx.restore();
}

const drawUnderWorld = drawWorld;

function drawHud(ctx, state) {
  if (!ctx || !isObj(state) || typeof ctx.fillText !== 'function') return;
  const { cd } = parseFrag(state);
  const h = finite(state.H, finite(state.h, 0));
  const x = 8;
  const y = Math.max(16, h - 10);
  const text = cd > 0 ? `Zone widgets ${(cd / 10).toFixed(1)}s` : 'Zone widgets ready';
  const canSave = typeof ctx.save === 'function';
  if (canSave) ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = colorOf(['ink', 'text'], '#f4effa');
  ctx.font = `9px ${FONT}`;
  ctx.fillText(text, x, y);
  ctx.globalAlpha = 1;
  if (canSave && typeof ctx.restore === 'function') ctx.restore();
}

function setAttr(el, name, value) {
  if (el && typeof el.setAttribute === 'function') el.setAttribute(name, value);
}

function setStyle(el, css) {
  if (el && el.style) el.style.cssText = css;
}

function isChildOf(el, parent) {
  return !!el && (el.parentNode === parent || el.parentElement === parent);
}

function detach(el) {
  if (!el) return;
  if (typeof el.remove === 'function') {
    el.remove();
    return;
  }
  const parent = el.parentNode || el.parentElement;
  if (parent && typeof parent.removeChild === 'function') parent.removeChild(el);
}

function clearEl(el) {
  if (!el) return;
  if (typeof el.removeChild === 'function') {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
  if ('textContent' in el) el.textContent = '';
}

function buildPanel(root, doc) {
  clearEl(root);
  const title = doc.createElement('div');
  if (title) {
    title.textContent = 'Zone Widgets';
    setStyle(title, 'font-weight:700;margin-bottom:3px');
    root.appendChild(title);
  }
  const status = doc.createElement('div');
  if (status) {
    status.textContent = 'Pick a zone around you.';
    setStyle(status, 'margin-bottom:4px;opacity:0.85');
    root.appendChild(status);
  }
  const row = doc.createElement('div');
  if (row) {
    setStyle(row, 'display:flex;gap:4px;flex-wrap:wrap');
    root.appendChild(row);
  }
  const buttons = [];
  for (const kind of KINDS) {
    const btn = doc.createElement('button');
    if (!btn) continue;
    btn.type = 'button';
    btn.id = `${ROOT_ID}-${kind}`;
    btn.textContent = LABELS[kind];
    setAttr(btn, 'data-kind', kind);
    setStyle(btn, BTN_CSS);
    const onClick = () => {
      const st = ui.state;
      if (!st || typeof st.send !== 'function' || !st.inGame) return;
      st.send({ f: ID, op: 'place', kind });
    };
    if (typeof btn.addEventListener === 'function') btn.addEventListener('click', onClick);
    else btn.onclick = onClick;
    if (row) row.appendChild(btn);
    else root.appendChild(btn);
    buttons.push(btn);
  }
  ui.root = root;
  ui.buttons = buttons;
  ui.status = status;
}

function panel(state) {
  if (!isObj(state)) return null;
  ui.state = state;
  if (typeof document === 'undefined' || !document || typeof document.getElementById !== 'function' || typeof document.createElement !== 'function') return null;
  const doc = document;
  const hud = doc.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;
  let root = doc.getElementById(ROOT_ID);
  if (root && !isChildOf(root, hud)) {
    detach(root);
    root = null;
  }
  if (!root) {
    root = doc.createElement('div');
    if (!root) return null;
    root.id = ROOT_ID;
    hud.appendChild(root);
  }
  setAttr(root, 'data-feat-overlay', '1');
  setStyle(root, ROOT_CSS);
  if (ui.root !== root || !ui.buttons || !ui.status) buildPanel(root, doc);
  const { cd } = parseFrag(state);
  const inGame = state.inGame === true;
  if (ui.buttons) for (const btn of ui.buttons) btn.disabled = !inGame;
  if (ui.status) {
    ui.status.textContent = !inGame ? 'Available in a fight.' : cd > 0 ? `Cooldown ${(cd / 10).toFixed(1)}s` : 'Pick a zone around you.';
  }
  return root;
}

export { onSnapshot, drawWorld, drawUnderWorld, drawHud, panel };
export default { id: ID, on: true, onSnapshot, drawWorld, drawUnderWorld, drawHud, panel };
