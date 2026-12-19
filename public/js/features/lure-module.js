// Lure module client: incense-style scent ring in the world, HUD burn-down badge and DOM panel.
// Reads the shared lure-module fragment and sends light/inspect messages; never mutates shared state.
import { COLORS } from '../tokens.js';

const ID = 'lure-module';
const TAU = Math.PI * 2;

const KIND_IDS = Object.freeze(['normal', 'mossy', 'magnetic', 'frost']);
const KIND_NAMES = Object.freeze(['Incense', 'Mossy Lure', 'Magnetic Lure', 'Frost Lure']);
const KIND_COLORS = Object.freeze([COLORS.gold, COLORS.green, COLORS.amber, COLORS.info]);

const RING_RADIUS = 140;
const RING_FLASH_MS = 1000;
const COIL_HEIGHT = 28;
const BURN_SECONDS = 90;
const HUD_W = 250;
const HUD_H = 22;
const HUD_BAR_W = 238;

const UI = {
  t: -1,
  id: null,
  row: null,
  selected: 0,
  lastSpawned: 0,
  spawnFlashAt: -1e9,
  built: false,
  el: null,
  dom: null,
  lastHtml: '',
  lastState: null,
};

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const nowOf = state => (Number.isFinite(state?.now) ? state.now : 0);

function kindColor(ki) {
  return KIND_COLORS[(Number(ki) | 0) & 3];
}

function pips(charges) {
  const c = clamp(Math.round(num(charges)), 0, 3);
  return '●'.repeat(c) + '○'.repeat(3 - c);
}

function rowCharges(row) {
  return clamp(Math.round(num(row?.[3], 1)), 0, 3);
}

function resetCache(nextId) {
  UI.row = null;
  UI.lastSpawned = 0;
  UI.spawnFlashAt = -1e9;
  if (nextId !== undefined) UI.id = nextId;
}

function ownRowInSnap(state) {
  const list = state?.snap?.p;
  if (!Array.isArray(list)) return null;
  for (const r of list) {
    if (r && r.id === state.id) return r;
  }
  return null;
}

function readFragmentRow(f, state) {
  const frag = (f && f[ID]) || (state?.f && state.f[ID]) || (state?.snap?.f && state.snap.f[ID]);
  const rows = frag && Array.isArray(frag.a) ? frag.a : null;
  if (!rows || state?.id == null) return null;
  for (const r of rows) {
    if (Array.isArray(r) && r[0] === state.id) return r;
  }
  return null;
}

function drawRing(ctx, x, y, col, phase, tLeft) {
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  let alpha = 0.25 + 0.15 * Math.sin(phase * 2);
  if (tLeft <= 10) alpha *= Math.sin(phase * 10) > 0 ? 1 : 0.3;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, RING_RADIUS, 0, TAU);
  ctx.stroke();
}

function drawMotes(ctx, x, y, col, phase) {
  ctx.fillStyle = col;
  for (let i = 0; i < 7; i++) {
    const angle = i * (TAU / 7) + phase * 0.4;
    const radius = 60 + (40 * ((i * 37) % 5)) / 4;
    const mx = x + Math.cos(angle) * radius;
    const my = y + Math.sin(angle) * radius;
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(phase * 3 + i);
    ctx.beginPath();
    ctx.arc(mx, my, 3, 0, TAU);
    ctx.fill();
  }
}

function drawCoil(ctx, x, y, col, phase) {
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.75 + 0.2 * Math.sin(phase * 4);
  const top = y - COIL_HEIGHT;
  for (let i = 0; i < 3; i++) {
    const cy = top + i * 5;
    ctx.beginPath();
    ctx.arc(x, cy, 9, Math.PI * 0.12, Math.PI * 0.88);
    ctx.stroke();
  }
}

function drawSpawnFlash(ctx, x, y, col, stateNow) {
  const age = stateNow - UI.spawnFlashAt;
  if (age < 0 || age >= RING_FLASH_MS) return;
  const frac = age / RING_FLASH_MS;
  const radius = 24 + 16 * frac;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.globalAlpha = clamp(1 - frac * 0.6, 0.2, 1);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.stroke();
}

function drawHudText(ctx, text, x, y, stateNow) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, x, y);
  const age = stateNow - UI.spawnFlashAt;
  if (age < 0 || age >= RING_FLASH_MS) return;
  const w = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : 0;
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(' · drawn!', x + w, y);
}

function buttonStyle() {
  return {
    background: COLORS.surface || COLORS.paper,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    padding: '2px 6px',
    margin: '2px 3px 0 0',
    cursor: 'pointer',
  };
}

function sendLight(kind, kindIdx) {
  const st = UI.lastState;
  if (kindIdx != null) UI.selected = ((kindIdx % 4) + 4) % 4;
  if (!st || typeof st.send !== 'function' || !st.me || st.me.dead) return;
  st.send({ f: ID, op: 'light', kind });
}

function sendInspect() {
  const st = UI.lastState;
  if (!st || typeof st.send !== 'function' || !st.me) return;
  st.send({ f: ID, op: 'inspect' });
}

function buildPanel() {
  const doc = document;
  const host = doc.getElementById('hud') || doc.body;
  if (!host) return false;
  let el = UI.el;
  if (!el || !el.isConnected) {
    el = doc.createElement('div');
    el.id = 'feat-lure-module';
    el.setAttribute('aria-live', 'polite');
    Object.assign(el.style, {
      color: COLORS.ink,
      background: COLORS.paper,
      border: `2px solid ${COLORS.trim}`,
      padding: '6px 8px',
      font: '12px sans-serif',
      borderRadius: '4px',
      maxWidth: '300px',
    });

    const title = doc.createElement('div');
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '2px';
    el.appendChild(title);

    const status = doc.createElement('div');
    status.style.whiteSpace = 'pre-line';
    el.appendChild(status);

    const row = doc.createElement('div');
    const buttons = [];
    for (let i = 0; i < KIND_IDS.length; i++) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', 'Light ' + KIND_NAMES[i]);
      b.dataset.kind = String(i);
      b.textContent = KIND_NAMES[i];
      Object.assign(b.style, buttonStyle());
      b.addEventListener('click', () => sendLight(KIND_IDS[i], i));
      row.appendChild(b);
      buttons.push(b);
    }
    const check = doc.createElement('button');
    check.type = 'button';
    check.setAttribute('aria-label', 'Check lure status');
    check.textContent = 'Check';
    Object.assign(check.style, buttonStyle());
    check.addEventListener('click', () => sendInspect());
    row.appendChild(check);
    el.appendChild(row);

    UI.el = el;
    UI.dom = { title, status, buttons, check };
    UI.built = true;
    UI.lastHtml = '';
    host.appendChild(el);
  }
  return true;
}

function panelTexts(state) {
  const selected = ((UI.selected % 4) + 4) % 4;
  const spectating = !state?.me;
  const title = spectating
    ? 'Lure module: spectating'
    : `Lure module — \\ light ${KIND_IDS[selected]} (Shift+\\ cycles)`;

  const row = UI.row;
  let status;
  if (row) {
    const kindIdx = num(row[1], -1);
    const tLeft = Math.max(0, Math.round(num(row[2], 0)));
    const charges = rowCharges(row);
    const spawned = Math.max(0, Math.round(num(row[4], 0)));
    const head = `Charges ${charges}/3\n`;
    if (kindIdx >= 0) {
      status = head + `${KIND_NAMES[kindIdx & 3]} burning · ${tLeft}s left · ${spawned} drawn`;
    } else {
      status = head + 'No lure burning · press \\ or a button';
    }
  } else {
    status = 'Charges 1/3\nNo lure burning';
  }
  return { title, status, spectating };
}

export default {
  id: ID,
  on: true,

  onSnapshot(state, f) {
    if (!state) return;
    const snap = state.snap;
    if (snap && Number.isFinite(snap.t)) {
      if (snap.t < UI.t) resetCache();
      UI.t = snap.t;
    }
    if (state.id !== UI.id) resetCache(state.id);
    if (state.id == null) {
      UI.row = null;
      UI.lastSpawned = 0;
      return;
    }
    const next = readFragmentRow(f, state);
    UI.row = next || null;
    const burning = next != null && num(next[1], -1) >= 0;
    const spawned = burning ? Math.max(0, Math.round(num(next[4], 0))) : 0;
    if (burning && spawned > UI.lastSpawned) UI.spawnFlashAt = nowOf(state);
    UI.lastSpawned = spawned;
  },

  drawWorld(ctx, cam, state) {
    if (!ctx) return;
    if (state?.id == null || !state?.snap?.p) return;
    const meRow = ownRowInSnap(state);
    if (!meRow || meRow.d === 1) return;
    if (!UI.row || num(UI.row[1], -1) < 0) return;
    const k = num(UI.row[1], 0);
    const tLeft = num(UI.row[2], 0);
    const col = kindColor(k);
    const stateNow = nowOf(state);
    const phase = ((stateNow % 100000) + 100000) % 100000 / 1000;
    const x = num(meRow.x, NaN);
    const y = num(meRow.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    ctx.save();
    try {
      drawRing(ctx, x, y, col, phase, tLeft);
      drawMotes(ctx, x, y, col, phase);
      drawCoil(ctx, x, y, col, phase);
      drawSpawnFlash(ctx, x, y, col, stateNow);
    } finally {
      ctx.restore();
    }
  },

  drawHud(ctx, state) {
    if (!ctx) return;
    if (state?.id == null || !state?.me) return;
    if (!UI.row) return;
    const W = state.W || ctx.canvas?.width || 0;
    const H = state.H || ctx.canvas?.height || 0;
    if (!(W >= 200)) return;

    const k = num(UI.row[1], -1);
    const tLeft = Math.max(0, num(UI.row[2], 0));
    const charges = rowCharges(UI.row);
    const stateNow = nowOf(state);
    const x = 12;
    const y = H - 256;
    const selected = ((UI.selected % 4) + 4) % 4;

    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, HUD_W, HUD_H);
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      if (k >= 0) {
        const secs = String(Math.max(0, Math.floor(tLeft))).padStart(2, '0');
        const text = `LURE ${KIND_NAMES[k & 3]} 0:${secs} · ${pips(charges)}`;
        drawHudText(ctx, text, x + 6, y + 11, stateNow);
        const frac = clamp((BURN_SECONDS - tLeft) / BURN_SECONDS, 0, 1);
        ctx.globalAlpha = 1;
        ctx.fillStyle = kindColor(k);
        ctx.fillRect(x + 6, y + 17, HUD_BAR_W * frac, 3);
      } else {
        ctx.globalAlpha = 1;
        ctx.fillStyle = kindColor(selected);
        ctx.fillRect(x + 6, y + 7, 8, 8);
        const text = `LURES ${pips(charges)} · \\ light ${KIND_NAMES[selected]}`;
        drawHudText(ctx, text, x + 18, y + 11, stateNow);
      }
    } finally {
      ctx.restore();
    }
  },

  keys: {
    Backslash(state, ev) {
      if (!state?.send || !state?.me || state.me.dead) return false;
      if (ev?.shiftKey) {
        UI.selected = (UI.selected + 1) % 4;
        return true;
      }
      UI.lastState = state;
      state.send({ f: ID, op: 'light', kind: KIND_IDS[UI.selected] });
      return true;
    },
  },

  panel(state) {
    if (typeof document === 'undefined') return;
    const st = state || {};
    UI.lastState = st;
    if (!buildPanel()) return;
    const dom = UI.dom;
    if (!dom) return;

    const texts = panelTexts(st);
    const sig = texts.title + '\n' + texts.status;
    if (sig !== UI.lastHtml) {
      UI.lastHtml = sig;
      dom.title.textContent = texts.title;
      dom.status.textContent = texts.status;
    }

    const row = UI.row;
    const burning = row != null && num(row[1], -1) >= 0;
    const charges = row ? rowCharges(row) : 1;
    const disableLight = !!texts.spectating || burning || charges < 1;
    for (const b of dom.buttons) {
      if (b.disabled !== disableLight) b.disabled = disableLight;
    }
    const disableCheck = !!texts.spectating;
    if (dom.check.disabled !== disableCheck) dom.check.disabled = disableCheck;
  },
};
