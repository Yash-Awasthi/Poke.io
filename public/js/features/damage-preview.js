import { COLORS } from '../tokens.js';

const TITLE = 'Damage Preview';
const RULE = 'Shows type effectiveness and power for your four slots against the nearest target.';
const EMPTY = 'No target within 520 px.';
const MAX_SLOTS = 4;
const MAX_PLAYERS = 6;
const MAX_RAW_SLOTS = 24;
const MAX_TEXT = 24;
const CHIP_W = 210;
const CHIP_H = 24;
const BAR_W = 70;

const BANDS = Object.freeze({
  '2': Object.freeze({ tag: 'x2+', word: 'super effective', tint: 'green' }),
  '1': Object.freeze({ tag: 'x1.5+', word: 'effective', tint: 'green' }),
  '0': Object.freeze({ tag: 'x1', word: 'neutral', tint: 'paper' }),
  '-1': Object.freeze({ tag: 'x0.5', word: 'resisted', tint: 'amber' }),
  '-2': Object.freeze({ tag: 'x0', word: 'no effect', tint: 'muted' }),
});

const UI = {
  t: -1,
  id: null,
  rows: new Map(),
  built: false,
  el: null,
  html: '',
};

function tintOf(key) {
  if (key === 'green') return COLORS.green;
  if (key === 'amber') return COLORS.amber;
  if (key === 'info') return COLORS.info;
  if (key === 'gold') return COLORS.gold;
  if (key === 'paper') return COLORS.paper;
  if (key === 'muted') return COLORS.muted;
  return COLORS.paper;
}

function bandOf(v) {
  if (!Number.isInteger(v) || v < -2 || v > 2) return null;
  return BANDS[String(v)] || null;
}

function finiteQ(q) {
  if (!Array.isArray(q) || q.length < 4) return null;
  for (let i = 0; i < 4; i++) {
    if (typeof q[i] !== 'number' || !Number.isFinite(q[i])) return null;
  }
  return { id: q[0], hp: q[1], mh: q[2], lvl: q[3] };
}

function parseSlot(row) {
  if (!Array.isArray(row) || row.length < 8) return null;
  const slot = row[0];
  if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_SLOTS) return null;
  const kind = row[3];
  if (!Number.isInteger(kind) || kind < 0 || kind > 2) return null;
  const pw = row[4];
  const eff = row[5];
  const band = row[6];
  const score = row[7];
  if (typeof pw !== 'number' || !Number.isFinite(pw)) return null;
  if (typeof eff !== 'number' || !Number.isFinite(eff)) return null;
  if (!Number.isInteger(band) || band < -2 || band > 2) return null;
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return {
    slot,
    mv: String(row[1] == null ? '' : row[1]).slice(0, MAX_TEXT),
    type: String(row[2] == null ? '' : row[2]).slice(0, 10),
    kind,
    pw,
    eff,
    band,
    score,
  };
}

function parseSlots(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  const cap = Math.min(raw.length, MAX_RAW_SLOTS);
  for (let i = 0; i < cap; i++) {
    const parsed = parseSlot(raw[i]);
    if (parsed) out.push(parsed);
  }
  return out;
}

function resetUI(state) {
  UI.rows = new Map();
  UI.html = '';
  UI.t = Number.isFinite(state?.snap?.t) ? state.snap.t : -1;
  UI.id = state && state.id !== undefined ? state.id : null;
}

function syncCache(state) {
  const st = state && typeof state === 'object' ? state : null;
  const id = st && st.id !== undefined ? st.id : null;
  const t = st && st.snap && typeof st.snap.t === 'number' && Number.isFinite(st.snap.t)
    ? st.snap.t
    : null;
  const idChanged = UI.id !== id;
  const rewound = t !== null && UI.t >= 0 && t < UI.t;
  if (idChanged || rewound) {
    resetUI(st);
  } else if (t !== null) {
    UI.t = t;
  }
  if (!st) {
    UI.rows = new Map();
  }
}

export function onSnapshot(state, f) {
  syncCache(state);
  UI.rows = new Map();
  const src = f ? f['damage-preview'] : null;
  const list = src && Array.isArray(src.P) ? src.P : null;
  if (!list) return;

  for (let i = 0; i < list.length; i++) {
    if (UI.rows.size >= MAX_PLAYERS) break;
    const entry = list[i];
    if (!entry || typeof entry !== 'object') continue;
    if (typeof entry.pid !== 'number' || !Number.isFinite(entry.pid)) continue;
    const q = finiteQ(entry.q);
    if (!q) continue;
    if (!UI.rows.has(entry.pid) && UI.rows.size >= MAX_PLAYERS) continue;
    const slots = parseSlots(entry.m);
    UI.rows.set(entry.pid, { q, slots });
  }
}

function bestOf(slots) {
  if (!Array.isArray(slots)) return null;
  let best = null;
  for (let i = 0; i < slots.length; i++) {
    const row = slots[i];
    if (!row || typeof row !== 'object') continue;
    if (typeof row.band !== 'number' || !Number.isFinite(row.band) || row.band <= -2) continue;
    if (typeof row.score !== 'number' || !Number.isFinite(row.score)) continue;
    if (!best || row.score > best.score) best = row;
  }
  return best;
}

function nameOf(state, id) {
  const ps = state && state.snap ? state.snap.p : null;
  if (Array.isArray(ps)) {
    for (let i = 0; i < ps.length; i++) {
      const row = ps[i];
      if (row && row.id === id && typeof row.n === 'string' && row.n.length > 0) {
        return row.n;
      }
    }
  }
  return 'Target ' + id;
}

function canvasSize(ctx, state) {
  let W = state && typeof state.W === 'number' && state.W > 0 ? state.W : 0;
  let H = state && typeof state.H === 'number' && state.H > 0 ? state.H : 0;
  if (!W) W = ctx && ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
  if (!H) H = ctx && ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
  return { W, H };
}

function drawChip(ctx, row, W, H) {
  const q = row.q;
  const x = 12;
  const y = Math.min(H - 34, 118);
  const ratio = Math.max(0, Math.min(1, q.hp / Math.max(1, q.mh)));

  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, CHIP_W, CHIP_H);
  ctx.strokeStyle = COLORS.trim;
  ctx.lineWidth = 1;
  if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x + 0.5, y + 0.5, CHIP_W - 1, CHIP_H - 1);

  const bx = x + 96;
  const by = y + 8;
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(bx, by, BAR_W, 8);
  ctx.fillStyle = ratio < 0.35 ? COLORS.amber : COLORS.green;
  ctx.fillRect(bx, by, BAR_W * ratio, 8);

  ctx.fillStyle = COLORS.onDark;
  ctx.textAlign = 'left';
  ctx.font = '10px sans-serif';
  ctx.fillText('L' + q.lvl + ' HP ' + q.hp + '/' + q.mh, x + 6, y + 15);

  const best = bestOf(row.slots);
  const band = best ? bandOf(best.band) : null;
  if (band) {
    ctx.fillStyle = tintOf(band.tint);
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(band.tag, x + CHIP_W - 6, y + 16);
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me) return;
  if (!UI.rows || typeof UI.rows.get !== 'function') return;
  const row = UI.rows.get(state.id);
  if (!row || !row.q) return;
  const { W, H } = canvasSize(ctx, state);
  if (!(W >= 280)) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;

  let saved = false;
  try {
    if (typeof ctx.save === 'function') {
      ctx.save();
      saved = true;
    }
    drawChip(ctx, row, W, H);
  } catch {
    /* never throw from HUD drawing */
  } finally {
    if (saved && typeof ctx.restore === 'function') {
      try {
        ctx.restore();
      } catch {
        /* ignore restore failure */
      }
    }
  }
}

function panelLines(state) {
  const lines = [TITLE, RULE];
  const me = state && state.me;
  const id = state && state.id != null ? state.id : null;
  let hasButton = false;
  let body = [];

  if (!me) {
    body = ['Damage Preview: spectating'];
  } else {
    hasButton = true;
    const row = id != null && UI.rows && typeof UI.rows.get === 'function'
      ? UI.rows.get(id)
      : null;
    if (!row || !row.q) {
      body = [EMPTY];
    } else {
      const q = row.q;
      body = ['Target: ' + nameOf(state, q.id) + ' Lv' + q.lvl + ' \u2014 ' + q.hp + '/' + q.mh + ' HP'];
      const slots = Array.isArray(row.slots) ? row.slots : [];
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (!s) continue;
        const band = bandOf(s.band);
        if (!band) continue;
        const line = '[' + (s.slot + 1) + '] ' + s.mv + ' (' + s.type + ') ' +
          band.tag + ' ' + band.word + ' pw ' + s.pw + ' score ' + s.score;
        body.push(line);
      }
    }
  }
  return { lines, body, hasButton };
}

function sendScan(state) {
  if (!state || typeof state.send !== 'function') return false;
  try {
    state.send({ f: 'damage-preview', op: 'scan' });
    return true;
  } catch {
    return false;
  }
}

function ensurePanelEl() {
  if (UI.el && UI.built) return UI.el;
  let el = null;
  try {
    el = document.getElementById('feat-damage-preview');
  } catch {
    el = null;
  }
  if (!el) {
    try {
      el = document.createElement('div');
    } catch {
      return null;
    }
    if (!el) return null;
    el.id = 'feat-damage-preview';
    try {
      el.setAttribute('aria-live', 'polite');
    } catch {
      /* ignore */
    }
    try {
      if (el.style) {
        el.style.background = COLORS.ink;
        el.style.color = COLORS.paper;
        el.style.border = '1px solid ' + COLORS.trim;
        el.style.borderRadius = '4px';
        el.style.padding = '8px';
        el.style.maxWidth = '300px';
        el.style.font = '12px sans-serif';
        el.style.margin = '6px 0';
      }
    } catch {
      /* ignore style failures */
    }
    let host = null;
    try {
      host = document.getElementById('hud') || document.body || null;
    } catch {
      host = null;
    }
    if (!host || typeof host.appendChild !== 'function') return null;
    try {
      host.appendChild(el);
    } catch {
      return null;
    }
  }
  UI.el = el;
  UI.built = true;
  return el;
}

function renderPanel(el, data, state) {
  const { lines, body, hasButton } = data;
  const keyParts = lines.concat(hasButton ? ['[Scan]'] : [], body);
  const key = keyParts.join('\n');
  if (key === UI.html && el.childNodes && el.childNodes.length > 0) return;
  UI.html = key;

  try {
    el.textContent = '';
  } catch {
    return;
  }
  try {
    const head = document.createTextNode(lines.join('\n'));
    el.appendChild(head);
    el.appendChild(document.createTextNode('\n'));
    if (hasButton) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Scan';
      if (btn.style) {
        btn.style.background = COLORS.gold;
        btn.style.color = COLORS.ink;
        btn.style.border = '1px solid ' + COLORS.trim;
        btn.style.borderRadius = '3px';
        btn.style.padding = '2px 8px';
        btn.style.font = 'bold 12px sans-serif';
        btn.style.cursor = 'pointer';
      }
      if (typeof btn.addEventListener === 'function') {
        btn.addEventListener('click', () => {
          sendScan(state);
        });
      } else {
        btn.onclick = () => {
          sendScan(state);
        };
      }
      el.appendChild(btn);
      el.appendChild(document.createTextNode('\n'));
    }
    el.appendChild(document.createTextNode(body.join('\n')));
  } catch {
    /* never throw from panel rendering */
  }
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return null;
  const st = state && typeof state === 'object' ? state : {};
  const el = ensurePanelEl();
  if (!el) return null;
  let data = null;
  try {
    data = panelLines(st);
  } catch {
    data = { lines: [TITLE, RULE], body: [EMPTY], hasButton: false };
  }
  renderPanel(el, data, st);
  return el;
}

export default { id: 'damage-preview', on: true, onSnapshot, drawHud, panel };
