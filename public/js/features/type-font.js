// Type fonts client (50-1b): world shrine markers, HUD attune prompt, Numpad6 offer key and status panel.
import { COLORS } from '../tokens.js';

const TITLE = 'Type Fonts';
const RULE = 'Walk within 120 px of a regional type font and press Numpad6 with a partner of that type to attune it (25 fonts, one per region). Each attuned font adds +1 bond and an EXP orb once.';
const KEY_LABEL = 'Numpad6';
const FONT_CAP = 6;
const ROW_CAP = 4;
const MARK_R = 10;
const MINIMAP_MAX_X = 99999;

const TYPE_MAX = 12;
const REGION_MAX = 24;
const DIST_MAX = 120;
const DOT_R = 3;
const RING_GAP = 4;
const PULSE_MS = 320;
const STRIP_W = 260;
const STRIP_H = 22;
const STRIP_BOTTOM = 104;
const LABEL_GAP = 6;
const LABEL_H = 11;
const LABEL_PAD = 3;
const FONT_9 = 'bold 9px sans-serif';
const FONT_10 = '10px sans-serif';
const FONT_10_BOLD = 'bold 10px sans-serif';
const PANEL_ID = 'feat-type-font';

// Per-session cache: reset on a new world (snapshot time moves backwards) or a new local id.
const UI = {
  t: -1,
  id: null,
  fonts: [],
  row: null,
  nearType: '',
  html: '',
  el: null,
};

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.fonts = [];
  UI.row = null;
  UI.nearType = '';
  UI.html = '';
  UI.el = null;
}

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function intIn(v, lo, hi) {
  return Number.isInteger(v) && v >= lo && v <= hi;
}

function parseFont(row) {
  if (!Array.isArray(row) || row.length < 4) return null;
  const r = row[0];
  if (!intIn(r, 0, REGION_MAX)) return null;
  if (typeof row[1] !== 'string') return null;
  const type = row[1].trim().slice(0, TYPE_MAX);
  if (!type) return null;
  const x = row[2];
  const y = row[3];
  if (!finite(x) || !finite(y)) return null;
  if (Math.abs(x) > MINIMAP_MAX_X || Math.abs(y) > MINIMAP_MAX_X) return null;
  return { r, type, x, y };
}

function fontsFrom(f) {
  const frag = f && typeof f === 'object' ? f['type-font'] : null;
  const raw = frag && Array.isArray(frag.f) ? frag.f : null;
  if (!raw) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < FONT_CAP; i++) {
    const font = parseFont(raw[i]);
    if (font) out.push(font);
  }
  return out;
}

function parseRow(row, id) {
  if (!Array.isArray(row) || row.length < 5) return null;
  if (row[0] !== id) return null;
  const mask = finite(row[1]) ? (row[1] >>> 0) : 0;
  const nearIdx = intIn(row[2], 0, REGION_MAX) ? row[2] : -1;
  let nearDist = 0;
  if (finite(row[3])) nearDist = Math.round(Math.min(DIST_MAX, Math.max(0, row[3])));
  const nearDone = row[4] ? 1 : 0;
  return { mask, nearIdx, nearDist, nearDone };
}

function rowFrom(f, id) {
  if (id == null) return null;
  const frag = f && typeof f === 'object' ? f['type-font'] : null;
  const raw = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!raw) return null;
  const cap = Math.min(raw.length, ROW_CAP);
  for (let i = 0; i < cap; i++) {
    const row = parseRow(raw[i], id);
    if (row) return row;
  }
  return null;
}

function countBits(mask) {
  const m = mask >>> 0;
  let n = 0;
  for (let i = 0; i <= REGION_MAX; i++) {
    if ((m & (1 << i)) !== 0) n++;
  }
  return n;
}

function nearTypeFor(row, fonts) {
  if (!row || row.nearIdx < 0) return '';
  let hit = null;
  for (let i = 0; i < fonts.length; i++) {
    if (fonts[i].r === row.nearIdx) {
      hit = fonts[i];
      break;
    }
  }
  return hit ? hit.type : '';
}

function nowOf(state) {
  return state && finite(state.now) ? state.now : 0;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snapT = state.snap && finite(state.snap.t) ? state.snap.t : null;
  const id = state.id ?? null;
  if ((snapT != null && snapT < UI.t) || id !== UI.id) resetUI();
  if (snapT != null) UI.t = snapT;
  UI.id = id;
  const frag = f && typeof f === 'object' ? f : state.f;
  UI.fonts = fontsFrom(frag);
  UI.row = rowFrom(frag, id);
  UI.nearType = nearTypeFor(UI.row, UI.fonts);
}

function diamondPath(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

function labelWidth(ctx, text) {
  if (typeof ctx.measureText !== 'function') return text.length * 5;
  const m = ctx.measureText(text);
  if (m && finite(m.width)) return m.width;
  return text.length * 5;
}

function drawLabel(ctx, x, y, text) {
  const w = labelWidth(ctx, text);
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x - w / 2 - LABEL_PAD, y - LABEL_H / 2, w + LABEL_PAD * 2, LABEL_H);
  ctx.fillStyle = COLORS.onDark;
  ctx.font = FONT_9;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function drawFont(ctx, font, now) {
  const pulse = 0.75 + 0.25 * Math.sin((now / PULSE_MS) + font.r);
  ctx.save();
  try {
    ctx.globalAlpha = pulse;
    diamondPath(ctx, font.x, font.y, MARK_R);
    ctx.fillStyle = COLORS.surface;
    ctx.fill();
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(font.x, font.y, DOT_R, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.info;
    ctx.fill();

    if (UI.row && UI.row.nearIdx === font.r) {
      ctx.beginPath();
      ctx.arc(font.x, font.y, MARK_R + RING_GAP, 0, Math.PI * 2);
      ctx.strokeStyle = UI.row.nearDone ? COLORS.green : COLORS.gold;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    drawLabel(ctx, font.x, font.y - MARK_R - LABEL_GAP, font.type.toUpperCase());
  } finally {
    ctx.restore();
  }
}

function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function' || !UI.fonts.length) return;
  if (!state || !state.me) return;
  const now = nowOf(state);
  for (let i = 0; i < UI.fonts.length; i++) drawFont(ctx, UI.fonts[i], now);
}

function hudPrompt(state, attuned) {
  const row = UI.row;
  const dead = !!(state.me && state.me.dead);
  if (UI.nearType && !row.nearDone) {
    if (dead) return { text: 'DOWN', color: COLORS.red, font: FONT_10_BOLD };
    return {
      text: `${KEY_LABEL}: ATTUNE ${UI.nearType.toUpperCase()} FONT (${row.nearDist}px)`,
      color: COLORS.gold,
      font: FONT_10_BOLD,
    };
  }
  if (UI.nearType) {
    return {
      text: `${UI.nearType.toUpperCase()} FONT ATTUNED`,
      color: COLORS.green,
      font: FONT_10_BOLD,
    };
  }
  return { text: `FONTS ${attuned}/25`, color: COLORS.paper, font: FONT_10 };
}

function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!finite(W) || !finite(H) || W < STRIP_W) return;
  const attuned = countBits(UI.row.mask);
  if (!UI.nearType && attuned <= 0) return;
  const x = (W - STRIP_W) / 2;
  const y = H - STRIP_BOTTOM;
  const prompt = hudPrompt(state, attuned);
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, STRIP_W, STRIP_H);
    ctx.fillStyle = prompt.color;
    ctx.font = prompt.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prompt.text, x + STRIP_W / 2, y + STRIP_H / 2);
  } finally {
    ctx.restore();
  }
}

const keys = {
  Numpad6(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: 'type-font', op: 'offer' });
    return true;
  },
};

function panelLines(state) {
  const lines = [`${TITLE} — regional elemental shrines`, RULE];
  if (!state || !state.me) {
    lines.push('Type Fonts: spectating');
  } else if (!UI.row) {
    lines.push('No font data yet.');
  } else {
    lines.push(`Attuned: ${countBits(UI.row.mask)}/25`);
    let nearest = 'none within 120px';
    if (UI.nearType) {
      nearest = `${UI.nearType} (${UI.row.nearDist}px)${UI.row.nearDone ? ' — attuned' : ''}`;
    }
    lines.push(`Nearest: ${nearest}`);
  }
  lines.push('Nearby fonts:');
  if (!UI.fonts.length) {
    lines.push('none');
  } else {
    for (let i = 0; i < UI.fonts.length; i++) {
      const x = UI.fonts[i];
      lines.push(`F${x.r} ${x.type} @ ${Math.round(x.x)},${Math.round(x.y)}`);
    }
  }
  return lines;
}

function stylePanel(el) {
  const s = el && el.style;
  if (!s) return;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '330px';
  s.whiteSpace = 'pre-line';
}

function findById(id) {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  try {
    return document.getElementById(id);
  } catch {
    return null;
  }
}

function ensurePanel() {
  if (typeof document === 'undefined') return null;
  if (UI.el) return UI.el;
  let el = findById(PANEL_ID);
  if (el) {
    stylePanel(el);
  } else {
    if (typeof document.createElement !== 'function') return null;
    try {
      el = document.createElement('div');
    } catch {
      el = null;
    }
    if (!el) return null;
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    stylePanel(el);
    let host = findById('hud');
    if (!host) {
      try {
        host = document.body || null;
      } catch {
        host = null;
      }
    }
    if (!host || typeof host.appendChild !== 'function') return null;
    try {
      host.appendChild(el);
    } catch {
      return null;
    }
  }
  UI.el = el;
  return el;
}

function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const text = panelLines(state).join('\n');
  if (text === UI.html) return;
  UI.html = text;
  try {
    el.textContent = text;
  } catch {
    UI.html = '';
  }
}

export default { id: 'type-font', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
