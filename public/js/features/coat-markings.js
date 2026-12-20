import { hash32 } from '/shared/trainers.js';
import { COLORS, rgba } from '../tokens.js';

export const MARK = Object.freeze({
  kinds: 4,
  min: 3,
  max: 5,
  far: 2,
  farZ: 0.55,
  farH: 34,
  cacheCap: 256,
  storeKey: 'pk_coat_markings_v1',
  spanX: 0.42,
  spanY: 0.4,
  topY: 0.24,
  sizeMin: 0.5,
  sizeMax: 1.25,
});

export const SHAPE_NAMES = Object.freeze(['block', 'band', 'notch', 'speck']);

const TAU = Math.PI * 2;
const ROOT_ID = 'feat-coat-markings';
const PALETTE = [COLORS.ink, COLORS.inkSoft, COLORS.muted, COLORS.trim];

function finiteOr0(v) {
  return Number.isFinite(v) ? v : 0;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function markingsFor(seed, id, sp, form) {
  const sd = finiteOr0(seed);
  const pi = finiteOr0(id);
  const ps = finiteOr0(sp);
  const pf = finiteOr0(form);
  const count = MARK.min + ((hash32(sd, 'coat-n', pi, ps, pf) >>> 0) % (MARK.max - MARK.min + 1));
  const marks = [];
  for (let i = 0; i < count; i++) {
    const u = hash32(sd, 'coat-m', pi, ps, pf, i) >>> 0;
    const k = u % MARK.kinds;
    const xf = ((u >>> 2) % 1000) / 1000;
    const x = clamp(xf, 0.5 - MARK.spanX / 2, 0.5 + MARK.spanX / 2);
    const yf = ((u >>> 12) % 1000) / 1000;
    const y = 0.16 + yf * (0.84 - 0.16);
    const size = MARK.sizeMin + (((u >>> 23) & 0x1ff) / 0x1ff) * (MARK.sizeMax - MARK.sizeMin);
    const bx = 0.07 + (((u >>> 8) & 0xff) / 0xff) * 0.09;
    const by = 0.07 + (((u >>> 16) & 0xff) / 0xff) * 0.09;
    marks.push(
      Object.freeze({
        k,
        x,
        y,
        rx: bx * size,
        ry: by * size,
        rot: ((u >>> 6) % 628) / 100,
        t: (u >>> 22) & 1,
      }),
    );
  }
  return Object.freeze(marks);
}

export function visibleMarks(plan, far) {
  if (!plan || typeof plan.slice !== 'function') return [];
  return far === true ? plan.slice(0, MARK.far) : plan;
}

export function markSignature(plan) {
  if (!plan || typeof plan.length !== 'number' || plan.length === 0) return 'none';
  let out = '';
  for (let i = 0; i < plan.length; i++) {
    const m = plan[i];
    const k = m && Number.isFinite(m.k) ? ((m.k % MARK.kinds) + MARK.kinds) % MARK.kinds : 0;
    out += (i ? ',' : '') + SHAPE_NAMES[k];
  }
  return out;
}

let enabledMem = true;

function store() {
  try {
    return typeof globalThis !== 'undefined' && globalThis.localStorage ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function readEnabled() {
  const ls = store();
  if (ls) {
    try {
      const direct = ls[MARK.storeKey];
      if (direct === 'off' || direct === 'on') {
        enabledMem = direct === 'on';
        return enabledMem;
      }
    } catch {}
    try {
      if (typeof ls.getItem === 'function') {
        const v = ls.getItem(MARK.storeKey);
        if (v === 'off' || v === 'on') {
          enabledMem = v === 'on';
          return enabledMem;
        }
      }
    } catch {}
  }
  return enabledMem;
}

function writeEnabled(value) {
  const on = !!value;
  enabledMem = on;
  const ls = store();
  if (!ls) return;
  const v = on ? 'on' : 'off';
  try {
    ls[MARK.storeKey] = v;
  } catch {}
  try {
    if (typeof ls.setItem === 'function') ls.setItem(MARK.storeKey, v);
  } catch {}
}

const cache = new Map();

export function entityTint(state, p) {
  if (!state || typeof state !== 'object' || !p || typeof p !== 'object') return null;
  if (state.menu || state.replay || !state.inGame) return null;
  if (!readEnabled()) return null;
  if (!Number.isFinite(p.sp) || !Number.isFinite(p.id)) return null;
  const seed = finiteOr0(state.seed);
  const form = finiteOr0(p.f);
  const key = `${seed}|${p.id}|${p.sp}|${form}`;
  let entry = cache.get(key);
  if (!entry) {
    const plan = markingsFor(seed, p.id, p.sp, form);
    entry = { plan, draw: (g, pp, info) => drawMarks(g, plan, pp, info) };
    cache.set(key, entry);
    while (cache.size > MARK.cacheCap) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  return entry.draw;
}

function trySet(g, key, value) {
  try {
    g[key] = value;
  } catch {}
}

function ellipsePath(g, cx, cy, rx, ry, rot) {
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, rot, 0, TAU);
}

function rotatedPoints(cx, cy, rot, pts) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0];
    const y = pts[i][1];
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

function polyPath(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.lineTo(pts[0][0], pts[0][1]);
}

function ringOrFill(g, style) {
  if (typeof g.stroke === 'function') {
    g.strokeStyle = style;
    g.stroke();
  } else {
    g.fillStyle = style;
    g.fill();
  }
}

function drawMark(g, m, info, alpha) {
  const unit = Math.min(info.w, info.h);
  const sizeFactor = clamp(Math.sqrt(Math.max(0.0001, m.rx * m.ry)) / 0.115, MARK.sizeMin, MARK.sizeMax);
  const R = unit * 0.14 * sizeFactor;
  const cx = (m.x - 0.5) * info.w * 0.9;
  const cy = -info.h * (MARK.topY + m.y * MARK.spanY);
  const color = PALETTE[m.k] || COLORS.ink;
  const fillStyle = rgba(color, alpha);
  const outlineStyle = rgba(COLORS.paper, alpha);
  const lw = Math.max(1, R * 0.16);
  trySet(g, 'globalAlpha', 1);
  trySet(g, 'lineWidth', lw);
  const canPoly = typeof g.moveTo === 'function' && typeof g.lineTo === 'function';

  if (m.k === 0) {
    // Tilted block with clipped corners.
    if (canPoly) {
      const hw = R * 1.05;
      const hh = R * 0.72;
      const c = Math.min(hw, hh) * 0.35;
      const pts = rotatedPoints(cx, cy, m.rot, [
        [-hw + c, -hh],
        [hw - c, -hh],
        [hw, -hh + c],
        [hw, hh - c],
        [hw - c, hh],
        [-hw + c, hh],
        [-hw, hh - c],
        [-hw, -hh + c],
      ]);
      polyPath(g, pts);
    } else {
      ellipsePath(g, cx, cy, R, R * 0.72, m.rot);
    }
    g.fillStyle = fillStyle;
    g.fill();
    if (m.t && typeof g.stroke === 'function') {
      g.strokeStyle = outlineStyle;
      g.stroke();
    }
  } else if (m.k === 1) {
    // Short horizontal band with round ends.
    const tilt = (m.rot % 0.5) - 0.25;
    ellipsePath(g, cx, cy, R * 1.25, R * 0.32, tilt);
    if (m.t) ringOrFill(g, fillStyle);
    else {
      g.fillStyle = fillStyle;
      g.fill();
    }
  } else if (m.k === 2) {
    // Two leaf-cut wedges sharing a base.
    if (canPoly) {
      const a = rotatedPoints(cx, cy, m.rot, [
        [0, R * 0.18],
        [-R * 0.95, -R * 0.55],
        [-R * 0.28, -R * 0.85],
      ]);
      const b = rotatedPoints(cx, cy, m.rot, [
        [0, R * 0.18],
        [R * 0.95, -R * 0.62],
        [R * 0.28, -R * 0.82],
      ]);
      g.beginPath();
      g.moveTo(a[0][0], a[0][1]);
      g.lineTo(a[1][0], a[1][1]);
      g.lineTo(a[2][0], a[2][1]);
      g.lineTo(a[0][0], a[0][1]);
      g.moveTo(b[0][0], b[0][1]);
      g.lineTo(b[1][0], b[1][1]);
      g.lineTo(b[2][0], b[2][1]);
      g.lineTo(b[0][0], b[0][1]);
      if (m.t) ringOrFill(g, fillStyle);
      else {
        g.fillStyle = fillStyle;
        g.fill();
      }
    } else {
      ellipsePath(g, cx - R * 0.3, cy - R * 0.2, R * 0.5, R * 0.28, m.rot);
      g.fillStyle = fillStyle;
      g.fill();
      ellipsePath(g, cx + R * 0.3, cy - R * 0.25, R * 0.45, R * 0.26, m.rot);
      g.fillStyle = fillStyle;
      g.fill();
    }
  } else {
    // Speck: filled dot or ring.
    ellipsePath(g, cx, cy, R * 0.42, R * 0.36, m.rot);
    if (m.t) {
      trySet(g, 'lineWidth', Math.max(1, R * 0.24));
      ringOrFill(g, fillStyle);
    } else {
      g.fillStyle = fillStyle;
      g.fill();
    }
  }
}

function drawMarks(g, plan, p, info) {
  if (
    !g ||
    typeof g.beginPath !== 'function' ||
    typeof g.ellipse !== 'function' ||
    typeof g.fill !== 'function' ||
    !info ||
    !Number.isFinite(info.w) ||
    !Number.isFinite(info.h) ||
    info.w <= 0 ||
    info.h <= 0
  ) {
    return;
  }
  const far = !(info.z >= MARK.farZ) || info.h < MARK.farH || info.w < MARK.farH;
  const marks = visibleMarks(plan, far);
  const alpha = 0.72 * (Number.isFinite(info.alpha) ? clamp01(info.alpha) : 1);
  let saved = false;
  try {
    if (typeof g.save === 'function') {
      g.save();
      saved = true;
    }
  } catch {}
  try {
    for (let i = 0; i < marks.length; i++) {
      try {
        drawMark(g, marks[i], info, alpha);
      } catch {}
    }
  } finally {
    if (saved) {
      try {
        if (typeof g.restore === 'function') g.restore();
      } catch {}
    }
  }
}

let rootEl = null;
let rootDoc = null;
let boxEl = null;
let ownEl = null;
let countEl = null;
let lastSig = '';

function hidePanel() {
  if (rootEl) {
    try {
      rootEl.hidden = true;
    } catch {}
  }
  lastSig = '';
}

export function panel(state) {
  if (!state || typeof state !== 'object' || state.menu || state.replay) {
    hidePanel();
    return null;
  }
  const doc = typeof globalThis !== 'undefined' ? globalThis.document : null;
  if (!doc || typeof doc.createElement !== 'function') return null;
  if (rootDoc !== doc) {
    rootEl = null;
    rootDoc = null;
    boxEl = null;
    ownEl = null;
    countEl = null;
    lastSig = '';
  }
  const enabled = readEnabled();
  const seed = finiteOr0(state.seed);
  const snap = state.snap && typeof state.snap === 'object' ? state.snap : null;
  const rows = snap && Array.isArray(snap.p) ? snap.p : [];
  let own = null;
  if (state.id !== null && state.id !== undefined) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r && typeof r === 'object' && r.id === state.id) {
        own = r;
        break;
      }
    }
  }
  if (!own && state.me && typeof state.me === 'object' && !Array.isArray(state.me)) own = state.me;

  let ownId = finiteOr0(state.id);
  let ownSp = 'none';
  let ownF = 0;
  let rowId = 'none';
  let ownText = 'No partner marking seen yet.';
  if (own) {
    if (Number.isFinite(own.id)) ownId = own.id;
    if (own.id !== undefined && own.id !== null) rowId = String(own.id);
    if (Number.isFinite(own.sp)) {
      ownSp = own.sp;
      ownF = finiteOr0(own.f);
      const plan = markingsFor(seed, ownId, own.sp, ownF);
      ownText = `Species #${own.sp}: ${plan.length} shapes — ${markSignature(plan)}`;
    }
  }

  const seen = new Set();
  const patterns = new Set();
  let used = 0;
  for (let i = 0; i < rows.length && used < 24; i++) {
    const row = rows[i];
    if (!row || typeof row !== 'object' || row.d) continue;
    if (!Number.isFinite(row.id) || !Number.isFinite(row.sp)) continue;
    const f = finiteOr0(row.f);
    const ident = `${row.id}|${row.sp}|${f}`;
    if (seen.has(ident)) continue;
    seen.add(ident);
    used++;
    patterns.add(markSignature(markingsFor(seed, row.id, row.sp, f)));
  }
  const visibleCount = patterns.size;
  const sig = `${state.id ?? 'none'}|${seed}|${ownSp}|${ownF}|${enabled ? 1 : 0}|${rowId}|${visibleCount}|${state.menu ? 1 : 0}|${state.replay ? 1 : 0}`;

  if (rootEl && rootDoc === doc && lastSig === sig) {
    try {
      rootEl.hidden = false;
    } catch {}
    return rootEl;
  }

  if (!rootEl) {
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    if (!hud || typeof hud.appendChild !== 'function') return null;
    rootEl = doc.createElement('section');
    rootEl.id = ROOT_ID;
    const header = doc.createElement('div');
    header.textContent = 'Coat Markings';
    const label = doc.createElement('label');
    boxEl = doc.createElement('input');
    boxEl.type = 'checkbox';
    try {
      if (typeof boxEl.setAttribute === 'function') boxEl.setAttribute('aria-label', 'Show coat markings');
    } catch {}
    const onChange = () => {
      const on = !!boxEl.checked;
      writeEnabled(on);
      lastSig = '';
    };
    if (typeof boxEl.addEventListener === 'function') boxEl.addEventListener('change', onChange);
    else boxEl.onchange = onChange;
    const caption = doc.createElement('span');
    caption.textContent = 'Show coat markings';
    if (typeof label.appendChild === 'function') {
      label.appendChild(boxEl);
      label.appendChild(caption);
    }
    ownEl = doc.createElement('div');
    const keyEl = doc.createElement('div');
    keyEl.textContent = `Shape key: ${SHAPE_NAMES.join(', ')} — marks differ by shape and position, not colour alone.`;
    countEl = doc.createElement('div');
    if (typeof rootEl.appendChild === 'function') {
      rootEl.appendChild(header);
      rootEl.appendChild(label);
      rootEl.appendChild(ownEl);
      rootEl.appendChild(keyEl);
      rootEl.appendChild(countEl);
    }
    hud.appendChild(rootEl);
    rootDoc = doc;
  }

  try {
    rootEl.hidden = false;
  } catch {}
  if (boxEl) boxEl.checked = enabled;
  if (ownEl) ownEl.textContent = ownText;
  if (countEl) countEl.textContent = `Distinct patterns among nearby creatures: ${visibleCount}`;
  lastSig = sig;
  return rootEl;
}

const coatMarkings = { id: 'coat-markings', on: true, entityTint, panel };
export default coatMarkings;
