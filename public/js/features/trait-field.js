// Client feature: trait field (BR-PERSONALITY, user_requirement.md item 14).
// Shows the local mon's personality trait and spark progress in the world, HUD and DOM panel on top of
// the shared feature fragment `snap.f['trait-field']`. Every hook tolerates attract/spectator state
// (null snap, me or id) and never sends input outside the Semicolon key handler.
import { TRAITS, traitInfo } from '/shared/personality.js';
import { COLORS } from '../tokens.js';

const MAX_SPARK = 30;
const SEGMENT_SPARK = 10;
const SEGMENTS = 3;
const SEG_DEG = 100;
const GAP_DEG = 20;
const RING_OFFSET = 14;
const HALO_OFFSET = 20;
const KINDRED_RANGE = 260;
const KINDRED_CAP = 12;
const KINDRED_GAP = 10;
const DASH_ON = 6;
const DASH_OFF = 6;
const PANEL_ID = 'feat-trait-field';
const SPECTATE_TEXT = 'Trait field: spectating';
const HUD_X = 12;
const HUD_W = 220;
const HUD_H = 22;
const HUD_BOTTOM = 72;
const HUD_RADIUS = 4;
const HUD_PAD = 8;
const BAR_OFFSET_X = 6;
const BAR_OFFSET_Y = 4;
const BAR_W = 208;
const BAR_H = 6;
const BAR_RADIUS = 3;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const START_DEG = -90;

// Module-level cache shared by the hooks: onSnapshot owns derived values, draw/panel only read them.
const UI = { world: null, t: -Infinity, id: null, row: null, spark: 0, mastered: false, trait: null, html: '', el: null };

/** Coerce a value to a finite number without ever throwing. */
function finite(v, fallback = 0) {
  let n;
  try {
    n = Number(v);
  } catch {
    return fallback;
  }
  return Number.isFinite(n) ? n : fallback;
}

/** Clamp a spark count to the 0..30 display range. */
function clampSpark(v) {
  const n = Math.floor(finite(v, MAX_SPARK));
  if (n < 0) return 0;
  if (n > MAX_SPARK) return MAX_SPARK;
  return n;
}

/** Validate a trait id against the shared TRAITS list; unknown or non-string values become null. */
function validTraitId(tr) {
  return typeof tr === 'string' && TRAITS.includes(tr) ? tr : null;
}

/** Map a fragment trait index to its TRAITS entry; negative or out-of-range indexes become null. */
function traitFromIndex(idx) {
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 0 || i >= TRAITS.length) return null;
  return TRAITS[i] || null;
}

/** Resolve the active trait id from the cached row, falling back to the local mon's own trait. */
function activeTrait(state) {
  if (UI.trait) return UI.trait;
  return validTraitId(state?.me?.tr);
}

/** Spark value that belongs to the given local id; zero when the cache is for another id. */
function sparkFor(state) {
  return UI.id === state?.id ? UI.spark : 0;
}

/** Mastered flag that belongs to the given local id; false when the cache is for another id. */
function masteredFor(state) {
  return UI.id === state?.id && UI.mastered === true;
}

/** Clear every derived value when the world resets or the local player id changes. */
function resetDerived(id, t) {
  UI.id = id ?? null;
  UI.t = t;
  UI.row = null;
  UI.spark = 0;
  UI.mastered = false;
  UI.trait = null;
  UI.html = '';
}

/**
 * Find the local player's row in the shared feature fragment.
 * Returns `{ spark, mastered, trait }`; missing fragments yield zeros and the local mon's trait.
 */
function readFragment(state, f) {
  const id = state?.id ?? null;
  const meTrait = validTraitId(state?.me?.tr);
  const source = f && typeof f === 'object' ? f : state?.f;
  const frag = source && typeof source === 'object' ? source['trait-field'] : null;
  const rows = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!rows) return { row: null, spark: 0, mastered: false, trait: meTrait };
  let row = null;
  if (id != null) {
    for (let i = 0; i < rows.length; i++) {
      const entry = rows[i];
      if (Array.isArray(entry) && entry[0] === id) {
        row = entry;
        break;
      }
    }
  }
  if (!row) return { row: null, spark: 0, mastered: false, trait: meTrait };
  const trait = traitFromIndex(row[3]);
  return {
    row,
    spark: clampSpark(row[1]),
    mastered: row[2] === true || row[2] === 1,
    trait,
  };
}

/** Snapshot hook: reset on a new world or id, then cache the local row's spark, mastery and trait. */
function onSnapshot(state, f) {
  const snap = state?.snap;
  const id = state?.id ?? null;
  const rawT = snap?.t;
  const t = Number.isFinite(rawT) ? rawT : UI.id === id ? UI.t : 0;
  if (UI.id !== id || t < UI.t) resetDerived(id, t);
  UI.id = id;
  UI.t = t;
  const next = readFragment(state, f);
  UI.row = next.row;
  UI.spark = next.spark;
  UI.mastered = next.mastered;
  UI.trait = next.trait;
}

/** Trace a rounded rectangle path on the given 2D context. */
function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(finite(r, 0), w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/** Draw the three 100-degree spark segments around a player, 20-degree gaps between them. */
function drawSparkRing(ctx, x, y, radius, spark) {
  for (let i = 0; i < SEGMENTS; i++) {
    const start = (START_DEG + i * (SEG_DEG + GAP_DEG) + GAP_DEG / 2) * DEG;
    const end = start + SEG_DEG * DEG;
    const lit = spark >= (i + 1) * SEGMENT_SPARK;
    ctx.beginPath();
    if (lit) {
      ctx.moveTo(x, y);
      ctx.arc(x, y, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = COLORS.gold;
      ctx.fill();
    } else {
      ctx.arc(x, y, radius, start, end);
      ctx.strokeStyle = COLORS.muted;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
}

/** Draw a thin dashed info ring around matching-trait wilds within 260 px of the local player. */
function drawKindred(ctx, rows, meRow, active) {
  if (!active) return;
  let drawn = 0;
  const mx = finite(meRow.x);
  const my = finite(meRow.y);
  ctx.setLineDash([DASH_ON, DASH_OFF]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.info;
  for (let i = 0; i < rows.length && drawn < KINDRED_CAP; i++) {
    const r = rows[i];
    if (!r || r === meRow) continue;
    if (r.w !== 1 || r.b === 1 || r.d === 1) continue;
    if (r.tr !== active) continue;
    const rx = finite(r.x);
    const ry = finite(r.y);
    if (Math.hypot(rx - mx, ry - my) > KINDRED_RANGE) continue;
    const rad = Math.max(4, finite(r.r, 10)) + KINDRED_GAP;
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, TAU);
    ctx.stroke();
    drawn++;
  }
  ctx.setLineDash([]);
}

/** World hook: spark ring, mastery halo and kindred wild rings around the local player. */
function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  if (state?.id == null || !Array.isArray(state?.snap?.p)) return;
  const rows = state.snap.p;
  let meRow = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r && r.id === state.id) {
      meRow = r;
      break;
    }
  }
  if (!meRow || meRow.d === 1) return;
  const x = finite(meRow.x);
  const y = finite(meRow.y);
  const bodyR = Math.max(2, finite(meRow.r, 10));
  const active = activeTrait(state);
  const spark = sparkFor(state);
  const mastered = masteredFor(state);
  ctx.save();
  try {
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.9;
    drawSparkRing(ctx, x, y, bodyR + RING_OFFSET, spark);
    if (mastered) {
      ctx.beginPath();
      ctx.arc(x, y, bodyR + HALO_OFFSET, 0, TAU);
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    drawKindred(ctx, rows, meRow, active);
  } finally {
    ctx.restore();
  }
}

/** HUD hook: bottom-left trait badge, gold progress bar and mastered star. */
function drawHud(ctx, state) {
  if (!ctx) return;
  if (state?.id == null || !state?.me) return;
  const W = finite(state.W, 0) || finite(ctx.canvas?.width, 0);
  const H = finite(state.H, 0) || finite(ctx.canvas?.height, 0);
  if (W < 200 || H <= 0) return;
  const spark = sparkFor(state);
  const mastered = masteredFor(state);
  const info = traitInfo(activeTrait(state));
  const x = HUD_X;
  const y = H - HUD_BOTTOM;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    roundRect(ctx, x, y, HUD_W, HUD_H, HUD_RADIUS);
    ctx.fill();
    ctx.font = '12px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(`TRAIT ${info.n} ${spark}/${MAX_SPARK}`, x + HUD_PAD, y + HUD_H / 2);
    if (mastered) {
      ctx.fillStyle = COLORS.gold;
      ctx.textAlign = 'right';
      ctx.fillText('★', x + HUD_W - HUD_PAD, y + HUD_H / 2);
      ctx.textAlign = 'left';
    }
    const barX = x + BAR_OFFSET_X;
    const barY = y + HUD_H + BAR_OFFSET_Y;
    ctx.fillStyle = COLORS.scrim;
    roundRect(ctx, barX, barY, BAR_W, BAR_H, BAR_RADIUS);
    ctx.fill();
    const fillW = BAR_W * (spark / MAX_SPARK);
    if (fillW > 0) {
      ctx.fillStyle = COLORS.gold;
      roundRect(ctx, barX, barY, fillW, BAR_H, Math.min(BAR_RADIUS, fillW / 2));
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

/** Lazily create and style the DOM panel once; returns the element or null without a DOM. */
function ensurePanel() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined') return null;
  let el = null;
  try {
    if (typeof document.getElementById === 'function') el = document.getElementById(PANEL_ID);
    if (!el && typeof document.createElement === 'function') el = document.createElement('div');
  } catch {
    return null;
  }
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style) {
    el.style.color = COLORS.ink;
    el.style.background = COLORS.paper;
    el.style.border = `2px solid ${COLORS.trim}`;
    el.style.padding = '4px 8px';
    el.style.font = '12px sans-serif';
    el.style.borderRadius = '4px';
    el.style.pointerEvents = 'none';
    el.style.whiteSpace = 'pre-line';
  }
  if (!el.parentNode) {
    let host = null;
    try {
      host = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    } catch {
      host = null;
    }
    if (!host) host = document.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

/** Build the panel text block from the cache and the local mine object. */
function panelText(state) {
  const me = state?.me;
  if (!me) return SPECTATE_TEXT;
  const active = activeTrait(state);
  const info = traitInfo(active);
  const spark = sparkFor(state);
  const mastered = masteredFor(state);
  const lines = [];
  if (active) lines.push(`Trait: ${info.n} — ${info.d}`);
  else lines.push('Trait: none');
  lines.push(mastered ? `Spark ${spark}/${MAX_SPARK} (Mastered)` : `Spark ${spark}/${MAX_SPARK}`);
  const party = Array.isArray(me.party) ? me.party : [];
  for (let i = 0; i < party.length; i++) {
    const m = party[i];
    if (!m || typeof m !== 'object') continue;
    const mi = traitInfo(m.tr);
    const bond = Math.max(0, Math.floor(finite(m.bd, 0)));
    lines.push(`${mi.n} · bond ${bond}`);
  }
  return lines.join('\n');
}

/** Panel hook: update the DOM panel text only when the computed block changed. */
function panel(state) {
  if (typeof document === 'undefined') return;
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  if (text === UI.html) return;
  UI.html = text;
  el.textContent = text;
}

/** Key handlers: Semicolon asks the shared feature to narrate the active trait. */
const keys = {
  Semicolon(state, ev) {
    if (!state?.send || !state?.me) return false;
    state.send({ f: 'trait-field', op: 'inspect' });
    return true;
  },
};

export default {
  id: 'trait-field',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
