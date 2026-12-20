// Bond gifts client (6-2b): aura rings, HUD badge, keepsake sparkle, quote-key gift and status panel.
import { bondInfo } from '/shared/friendship.js';
import { COLORS } from '../tokens.js';

const BOND_MAX = 255;
const FLASH_MS = 1500;
const HEART_RADIUS = 5;
const SPARKLE_RADIUS = 3;

const TIERS = Object.freeze([
  Object.freeze({ id: 'new', n: 'New', min: 0, next: 100 }),
  Object.freeze({ id: 'friendly', n: 'Friendly', min: 100, next: 180 }),
  Object.freeze({ id: 'bonded', n: 'Bonded', min: 180, next: null }),
]);
const TIER_IDS = Object.freeze(TIERS.map(t => t.id));

const LAYOUT = Object.freeze({
  gap: 98,
  badgeX: 12,
  badgeW: 220,
  badgeH: 22,
  textX: 18,
  textY: 4,
  barY: 15,
  barW: 208,
  barH: 4,
  flashX: 240,
});

// Per-session cache: reset on a new world (snapshot time moves backwards) or a new local id.
const UI = {
  t: -1,
  id: null,
  row: null,
  html: '',
  el: null,
  lastGiftAt: -1e9,
};

function resetUi() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.html = '';
  UI.el = null;
  UI.lastGiftAt = -1e9;
}

function safeNow(now) {
  const n = Number(now);
  return Number.isFinite(n) ? n : 0;
}

function ownRowFromFragment(f, id) {
  if (id == null || !f || typeof f !== 'object') return null;
  const frag = f['bond-gifts'];
  const rows = frag && Array.isArray(frag.g) ? frag.g : null;
  if (!rows) return null;
  for (const row of rows) if (Array.isArray(row) && row[0] === id) return row;
  return null;
}

function currentRow(state) {
  if (!state) return null;
  if (state.id != null && UI.id === state.id) return UI.row;
  return ownRowFromFragment(state.f, state.id);
}

function tierIndex(info) {
  const byId = TIER_IDS.indexOf(info && info.id);
  if (byId >= 0) return byId;
  const bd = Number(info && info.bd) || 0;
  let idx = 0;
  for (let i = 0; i < TIERS.length; i++) if (bd >= TIERS[i].min) idx = i;
  return idx;
}

function fallbackInfo(bd) {
  const v = Math.max(0, Math.min(BOND_MAX, bd));
  const tier = TIERS[tierIndex({ bd: v })];
  return { bd: v, id: tier.id, n: tier.n, d: '', next: tier.next == null ? undefined : tier.next, perks: {} };
}

function safeBondInfo(value) {
  const n = Number(value);
  const bd = Number.isFinite(n) ? n : 0;
  let info = null;
  try {
    info = bondInfo(bd);
  } catch {
    info = null;
  }
  if (!info || typeof info !== 'object') return fallbackInfo(Math.max(0, Math.min(BOND_MAX, bd)));
  const rawBd = Number(info.bd);
  const normBd = Math.max(0, Math.min(BOND_MAX, Number.isFinite(rawBd) ? rawBd : bd));
  const idx = tierIndex({ id: info.id, bd: normBd });
  const rawNext = info.next;
  const next = rawNext != null && Number.isFinite(Number(rawNext)) ? Number(rawNext) : undefined;
  const perks = info.perks && typeof info.perks === 'object' ? info.perks : {};
  return { ...info, bd: normBd, id: info.id || TIERS[idx].id, n: info.n || TIERS[idx].n, next, perks };
}

function currentInfo(state) {
  const row = currentRow(state);
  const bd = row && row[1] != null ? row[1] : state && state.me ? state.me.bd : 0;
  return safeBondInfo(bd ?? 0);
}

function perksSummary(perks) {
  const p = perks || {};
  const hp = Number(p.hpMul);
  const dmg = Number(p.dmgMul);
  const crit = Number(p.critStage);
  const parts = [];
  if (Number.isFinite(hp) && hp > 1) parts.push(`+${Math.round((hp - 1) * 100)}% HP`);
  if (Number.isFinite(dmg) && dmg > 1) parts.push(`+${Math.round((dmg - 1) * 100)}% dmg`);
  if (Number.isFinite(crit) && crit > 0) parts.push(`+${crit} crit`);
  return parts.length ? parts.join(', ') : 'No perk yet';
}

function countAt(row, index) {
  if (!Array.isArray(row)) return 0;
  const n = Number(row[index]);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

function strokeRing(ctx, x, y, radius, color, alpha, width, dash) {
  ctx.save();
  try {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash(dash || []);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawHeart(ctx, cx, cy, r) {
  const lobeY = cy - r * 0.25;
  const lobeR = r * 0.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy + r);
  ctx.lineTo(cx - r, lobeY);
  ctx.arc(cx - lobeR, lobeY, lobeR, Math.PI, Math.PI * 2);
  ctx.arc(cx + lobeR, lobeY, lobeR, Math.PI, Math.PI * 2);
  ctx.lineTo(cx, cy + r);
  ctx.closePath();
  ctx.fill();
}

function drawSparkles(ctx, x, y, radius, now) {
  const spin = now / 900;
  ctx.save();
  try {
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) {
      const a = spin + i * (Math.PI / 2);
      const px = x + Math.cos(a) * radius;
      const py = y + Math.sin(a) * radius;
      ctx.beginPath();
      ctx.moveTo(px - SPARKLE_RADIUS, py);
      ctx.lineTo(px + SPARKLE_RADIUS, py);
      ctx.moveTo(px, py - SPARKLE_RADIUS);
      ctx.lineTo(px, py + SPARKLE_RADIUS);
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

function stylePanel(el) {
  const s = el && el.style;
  if (!s) return;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '4px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.pointerEvents = 'none';
  s.maxWidth = '260px';
  s.whiteSpace = 'pre-line';
}

function ensurePanel() {
  if (typeof document === 'undefined') return null;
  if (UI.el) return UI.el;
  let el = null;
  try {
    el = typeof document.getElementById === 'function' ? document.getElementById('feat-bond-gifts') : null;
  } catch {
    el = null;
  }
  if (el) {
    stylePanel(el);
  } else {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    if (!el) return null;
    el.id = 'feat-bond-gifts';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    stylePanel(el);
    let host = null;
    try {
      host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    } catch {
      host = document.body || null;
    }
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

function onSnapshot(state, f) {
  if (!state) return;
  const snapT = state.snap && state.snap.t;
  const id = state.id ?? null;
  if ((Number.isFinite(snapT) && snapT < UI.t) || id !== UI.id) resetUi();
  if (Number.isFinite(snapT)) UI.t = snapT;
  UI.id = id;
  const found = ownRowFromFragment(f || state.f, id);
  const nextRow = found ? found.slice(0, 5) : null;
  const prevRow = UI.row;
  const prevGifts = prevRow ? countAt(prevRow, 3) : 0;
  const nextGifts = nextRow ? countAt(nextRow, 3) : 0;
  if (nextRow && prevRow && nextGifts > prevGifts) UI.lastGiftAt = safeNow(state.now);
  UI.row = nextRow;
}

function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (typeof ctx.beginPath !== 'function' || typeof ctx.arc !== 'function' || typeof ctx.stroke !== 'function') return;
  if (typeof ctx.fill !== 'function' || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') return;
  if (typeof ctx.closePath !== 'function') return;
  if (!state || state.id == null || !state.snap || !Array.isArray(state.snap.p)) return;
  const meRow = state.snap.p.find(r => r && r.id === state.id);
  if (!meRow || meRow.d === 1) return;
  const x = Number(meRow.x);
  const y = Number(meRow.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const baseR = Number.isFinite(Number(meRow.r)) ? Math.max(0, Number(meRow.r)) : 0;
  const now = safeNow(state.now);
  const tier = tierIndex(currentInfo(state));
  ctx.save();
  try {
    ctx.lineCap = 'round';
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    if (tier <= 0) {
      strokeRing(ctx, x, y, baseR + 10, COLORS.muted, 0.75, 2, [4, 4]);
    } else if (tier === 1) {
      strokeRing(ctx, x, y, baseR + 10, COLORS.muted, 0.55, 2, [4, 4]);
      strokeRing(ctx, x, y, baseR + 16, COLORS.gold, 1, 2.5, null);
    } else {
      strokeRing(ctx, x, y, baseR + 10, COLORS.gold, 0.7, 2, null);
      strokeRing(ctx, x, y, baseR + 16, COLORS.gold, 0.9, 2.5, null);
      const pulse = 0.775 + 0.225 * Math.sin(now / 260);
      strokeRing(ctx, x, y, baseR + 22, COLORS.red, pulse, 3, null);
    }
    if (tier > 0) {
      const outerR = baseR + (tier === 2 ? 22 : 16);
      ctx.fillStyle = COLORS.red;
      ctx.globalAlpha = 1;
      const spread = 0.55;
      for (let i = 0; i < tier; i++) {
        const angle = tier === 1 ? -Math.PI / 2 : -Math.PI / 2 + (i === 0 ? -spread : spread);
        drawHeart(ctx, x + Math.cos(angle) * outerR, y + Math.sin(angle) * outerR, HEART_RADIUS);
      }
    }
    if (state.me && state.me.item) drawSparkles(ctx, x, y, baseR + 28, now);
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!ctx.save || !ctx.restore || !state || state.id == null || !state.me) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < 200) return;
  const info = currentInfo(state);
  const tier = tierIndex(info);
  const now = safeNow(state.now);
  const by = H - LAYOUT.gap;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(LAYOUT.badgeX, by, LAYOUT.badgeW, LAYOUT.badgeH);
    ctx.fillStyle = COLORS.paper;
    ctx.font = 'bold 10px sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`BOND ${info.n} ${info.bd}/${info.next ?? BOND_MAX}`, LAYOUT.textX, by + LAYOUT.textY);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = COLORS.ink;
    ctx.fillRect(LAYOUT.textX, by + LAYOUT.barY, LAYOUT.barW, LAYOUT.barH);
    ctx.globalAlpha = 1;
    const rawRatio = info.next ? info.bd / info.next : 1;
    const ratio = Math.max(0, Math.min(1, Number.isFinite(rawRatio) ? rawRatio : 0));
    ctx.fillStyle = tier >= 2 ? COLORS.gold : COLORS.red;
    ctx.fillRect(LAYOUT.textX, by + LAYOUT.barY, LAYOUT.barW * ratio, LAYOUT.barH);
    const age = now - UI.lastGiftAt;
    if (age >= 0 && age < FLASH_MS) {
      ctx.fillStyle = COLORS.gold;
      ctx.font = 'bold 11px sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('Gift! +12 bond', LAYOUT.flashX, by + LAYOUT.badgeH / 2);
    }
  } finally {
    ctx.restore();
  }
}

const keys = {
  Quote(state, ev) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    const op = ev && ev.shiftKey ? 'inspect' : 'gift';
    state.send({ f: 'bond-gifts', op });
    return true;
  },
};

function panelText(state) {
  const me = state && state.me;
  if (!me) return 'Bond panel: spectating';
  const info = safeBondInfo(me.bd ?? 0);
  const row = currentRow(state);
  const ribbon = row && row[4] ? 'yes' : 'no';
  return [`Bond: ${info.n} ${info.bd}/${BOND_MAX}`, perksSummary(info.perks), `Gifts ${countAt(row, 3)} · Keepsakes ${countAt(row, 2)} · Ribbon ${ribbon}`, "Hold an item and press ' to gift."].join(
    '\n',
  );
}

function panel(state) {
  if (typeof document === 'undefined') return;
  const text = panelText(state);
  const el = ensurePanel();
  if (!el) return;
  if (UI.html !== text || el.textContent !== text) {
    el.textContent = text;
    UI.html = text;
  }
}

export default {
  id: 'bond-gifts',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
