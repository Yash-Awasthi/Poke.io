// Client HUD for the Starter Trial: top banner, rival ring/arrow, cleared notice and Rally chip.
const FEATURE = 'starter-trial';
const BANNER_W = 260;
const BANNER_H = 30;
const BANNER_Y = 54;
const BANNER_BG = 'rgba(20,20,28,0.72)';
const BANNER_BORDER = '#ffd166';
const BANNER_TEXT = '#f2f2f6';
const CHIP_W = 70;
const CHIP_H = 18;
const CHIP_GAP = 8;
const CHIP_COLOR = '#7bd88f';
const CLEAR_FOR = 6000;
const CLEAR_FADE = 1500;
const RING_COLOR = '#ff4d4d';
const RING_ALPHA = 0.8;
const RING_BASE = 46;
const RING_PULSE = 6;
const RING_PULSE_MS = 140;
const ARROW_DIST = 70;
const ARROW_MIN = 240;

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function viewWidth(ctx, state) {
  const c = ctx && ctx.canvas;
  let scale = 1;
  if (ctx && typeof ctx.getTransform === 'function') {
    const m = ctx.getTransform();
    if (m && Number.isFinite(m.a) && m.a > 0) scale = m.a;
  }
  const w = c && Number.isFinite(c.width) ? c.width / scale : 0;
  if (w > 0) return w;
  return state && Number.isFinite(state.W) ? state.W : 960;
}

const mod = {
  id: FEATURE,
  on: true,
  hidden: false,
  v: null,
  vAt: 0,
  clearedAt: null,
  prevS: -1,

  onSnapshot(state, f) {
    const id = state ? state.id : null;
    const bag = f && f[FEATURE] && f[FEATURE].v;
    const v = id != null && bag && bag[id] ? bag[id] : null;
    this.v = v;
    this.vAt = state && Number.isFinite(state.now) ? state.now : 0;
    const s = v && (v.s === 0 || v.s === 1 || v.s === 2) ? v.s : -1;
    if (s === 2 && this.prevS !== 2) this.clearedAt = this.vAt;
    if (s !== 2) this.clearedAt = null;
    this.prevS = s;
  },

  drawWorld(ctx, cam, state) {
    const v = this.v;
    if (!ctx || !v || v.s !== 1) return;
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return;
    const now = state && Number.isFinite(state.now) ? state.now : 0;
    ctx.save();
    ctx.globalAlpha = RING_ALPHA;
    ctx.strokeStyle = RING_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(v.x, v.y, RING_BASE + RING_PULSE * Math.sin(now / RING_PULSE_MS), 0, Math.PI * 2);
    ctx.stroke();

    const rows = state && state.snap && Array.isArray(state.snap.p) ? state.snap.p : null;
    const row = rows ? rows.find(r => r && r.id === state.id) : null;
    if (row && Number.isFinite(row.x) && Number.isFinite(row.y)) {
      const dx = v.x - row.x;
      const dy = v.y - row.y;
      const dist = Math.hypot(dx, dy);
      if (dist > ARROW_MIN) {
        const ang = Math.atan2(dy, dx);
        const ax = row.x + Math.cos(ang) * ARROW_DIST;
        const ay = row.y + Math.sin(ang) * ARROW_DIST;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.globalAlpha = RING_ALPHA;
        ctx.fillStyle = RING_COLOR;
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-6, -6);
        ctx.lineTo(-6, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  },

  drawHud(ctx, state) {
    if (!ctx || !state || this.hidden) return;
    const v = this.v;
    if (!v) return;
    const now = Number.isFinite(state.now) ? state.now : 0;
    const W = viewWidth(ctx, state);
    const bx = Math.round(W / 2 - BANNER_W / 2);
    const by = BANNER_Y;

    let alpha = 1;
    let cleared = false;
    let line1 = '';
    let line2 = '';
    if (v.s === 0 || v.s === 1) {
      line1 = 'STARTER TRIAL';
      line2 = v.s === 1 ? 'Defeat the rival!' : 'A rival is approaching...';
    } else if (v.s === 2) {
      const since = Number.isFinite(this.clearedAt) ? now - this.clearedAt : Infinity;
      if (since < 0 || since > CLEAR_FOR) return;
      alpha = Math.max(0, Math.min(1, (CLEAR_FOR - since) / CLEAR_FADE));
      if (alpha <= 0) return;
      cleared = true;
      line1 = 'Starter Trial cleared!';
    } else {
      return;
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    roundRect(ctx, bx, by, BANNER_W, BANNER_H, 6);
    ctx.fillStyle = BANNER_BG;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = BANNER_BORDER;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (cleared) {
      ctx.fillStyle = BANNER_BORDER;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText(line1, bx + BANNER_W / 2, by + BANNER_H / 2 + 0.5);
    } else {
      ctx.fillStyle = BANNER_BORDER;
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.fillText(line1, bx + BANNER_W / 2, by + 10);
      ctx.fillStyle = BANNER_TEXT;
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(line2, bx + BANNER_W / 2, by + 22);
    }
    if (v.r === 1) {
      const cx = bx + BANNER_W + CHIP_GAP;
      const cy = by + Math.round((BANNER_H - CHIP_H) / 2);
      roundRect(ctx, cx, cy, CHIP_W, CHIP_H, 5);
      ctx.fillStyle = BANNER_BG;
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = CHIP_COLOR;
      ctx.stroke();
      ctx.fillStyle = CHIP_COLOR;
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.fillText('RALLY', cx + CHIP_W / 2, cy + CHIP_H / 2 + 0.5);
    }
    ctx.restore();
  },

  keys: null,
};

mod.keys = {
  Comma(state, ev) {
    mod.hidden = !mod.hidden;
    if (this && this !== mod) this.hidden = mod.hidden;
    return true;
  },
};

export default mod;
