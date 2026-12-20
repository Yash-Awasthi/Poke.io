// Type aptitude HUD: gold signature frame and crown on the move bar, tier pips,
// a ready ring around the focused partner, and an optional aptitude ledger panel.
// Fragment shape (shared feature `type-aptitude`): { v: { [pid]: { g: { i, n, t }, a: { [type]: count }, f } } }.

const GOLD = '#f2c14e';
const COOL = '#9a7b3a';
const SLOT = 54;
const SLOT_GAP = 6;
const HUD_X = 12;
const HUD_BOTTOM = 16;
const SLOT_COUNT = 4;
const PIP_Y = 80;
const PIP_R = 5;
const PIP_GAP = 16;
const PIP_MAX = 3;
const MAX_LEDGER = 6;
const FOCUS_MAX = 4;
const PANEL_ID = 'ta-panel';
const PANEL_CSS = [
  'position:fixed',
  'right:12px',
  'top:84px',
  'z-index:30',
  'pointer-events:none',
  'min-width:176px',
  'max-width:248px',
  'padding:8px 10px',
  'border-radius:8px',
  'background:rgba(18,20,28,0.82)',
  'border:1px solid #f2c14e',
  'color:#f5efe0',
  'font:12px/1.35 ui-monospace,Menlo,Consolas,monospace',
  'box-shadow:0 4px 14px rgba(0,0,0,0.35)',
  'box-sizing:border-box',
].join(';');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

function tierOf(v) {
  const t = v?.g?.t | 0;
  return Math.max(0, Math.min(PIP_MAX, t));
}

function ledgerRows(v) {
  const a = v?.a && typeof v.a === 'object' ? v.a : {};
  return Object.entries(a)
    .filter(([, n]) => Number(n) > 0)
    .slice(0, MAX_LEDGER);
}

function viewSize(ctx) {
  const cv = ctx?.canvas;
  if (!cv) return { w: 960, h: 600 };
  let k = 1;
  if (typeof ctx.getTransform === 'function') {
    const m = ctx.getTransform();
    if (m && m.d) k = m.d;
  }
  return { w: (cv.width || 960) / k, h: (cv.height || 600) / k };
}

function drawCrown(ctx, cx, baseY, w, h) {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  ctx.beginPath();
  ctx.moveTo(x0, baseY);
  ctx.lineTo(x0, baseY - h);
  ctx.lineTo(cx - w * 0.22, baseY - h * 0.42);
  ctx.lineTo(cx, baseY - h * 1.08);
  ctx.lineTo(cx + w * 0.22, baseY - h * 0.42);
  ctx.lineTo(x1, baseY - h);
  ctx.lineTo(x1, baseY);
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.fill();
}

function pipHtml(t) {
  let out = '';
  for (let k = 0; k < PIP_MAX; k++) {
    const lit = k < t;
    out +=
      `<span style="display:inline-block;width:7px;height:7px;margin-left:3px;border-radius:50%;` +
      `background:${lit ? GOLD : 'transparent'};border:1px solid ${lit ? GOLD : COOL};vertical-align:middle"></span>`;
  }
  return out;
}

function panelHtml(state, v) {
  const t = tierOf(v);
  const fi = Math.max(0, Math.min(FOCUS_MAX - 1, v.f | 0));
  const partner = state?.me?.party?.[fi]?.sp ?? '—';
  const rows = ledgerRows(v);
  const ledger = rows.length
    ? rows
        .map(([type, count]) => {
          const n = count | 0;
          const w = Math.max(0, Math.min(100, n * 12));
          return (
            `<div style="display:flex;align-items:center;gap:6px;margin-top:3px">` +
            `<span style="flex:none;width:54px;text-transform:capitalize">${esc(type)}</span>` +
            `<span style="flex:1;height:6px;border-radius:3px;background:rgba(255,255,255,0.1);overflow:hidden">` +
            `<span style="display:block;height:6px;width:${w}%;background:${GOLD}"></span></span>` +
            `<span style="flex:none;width:16px;text-align:right">${n}</span>` +
            `</div>`
          );
        })
        .join('')
    : `<div style="margin-top:4px;color:${COOL}">No aptitude yet</div>`;
  return (
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;color:${GOLD};font-weight:700">` +
    `<span>Aptitude</span><span>${pipHtml(t)}</span></div>` +
    `<div style="display:flex;justify-content:space-between;gap:8px;margin-top:4px">` +
    `<span style="color:${COOL}">Partner</span><span>${esc(partner)}</span></div>` +
    `<div style="display:flex;justify-content:space-between;gap:8px">` +
    `<span style="color:${COOL}">Signature</span><span>${esc(v?.g?.n || '—')}</span></div>` +
    `<div style="margin-top:5px;padding-top:5px;border-top:1px solid rgba(242,193,78,0.25)">${ledger}</div>` +
    `<div style="margin-top:5px;color:${COOL}">[ panel &#183; ] focus</div>`
  );
}

const mod = {
  id: 'type-aptitude',
  on: true,
  open: false,
  v: null,
  _el: null,
  _key: '',

  onSnapshot(state, f) {
    const frag = f?.['type-aptitude'];
    const v = frag?.v?.[state?.id] || null;
    mod.v = v;
  },

  drawWorld(ctx, cam, state) {
    const v = mod.v;
    if (!v || !v.g || !(v.g.i >= 0)) return;
    const snap = state?.snap;
    const row = snap && Array.isArray(snap.p) ? snap.p.find(r => r && r.id === state.id) : null;
    if (!row) return;
    const radius = (row.r || 20) + 10;
    const cd = state.me?.cd?.[v.g.i] ?? 1;
    const ready = cd <= 0;
    ctx.save();
    ctx.translate(row.x || 0, row.y || 0);
    if (ready) {
      const spin = ((((state.now || 0) * 0.0014) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      ctx.rotate(spin);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      const base = Math.max(2, radius - 4);
      const tip = radius + 5;
      const half = 0.2;
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a - half) * base, Math.sin(a - half) * base);
        ctx.lineTo(Math.cos(a) * tip, Math.sin(a) * tip);
        ctx.lineTo(Math.cos(a + half) * base, Math.sin(a + half) * base);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, base, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = COOL;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  },

  drawHud(ctx, state) {
    const v = mod.v;
    if (!v || !v.g || !(v.g.t > 0)) return;
    const t = tierOf(v);
    const h = viewSize(ctx).h;
    ctx.save();
    // Tier pips below the top-left HUD text strip.
    for (let k = 0; k < PIP_MAX; k++) {
      const x = HUD_X + PIP_R + k * PIP_GAP;
      const lit = k < t;
      ctx.beginPath();
      ctx.arc(x, PIP_Y, PIP_R, 0, Math.PI * 2);
      if (lit) {
        ctx.fillStyle = GOLD;
        ctx.fill();
        ctx.strokeStyle = GOLD;
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(242,193,78,0.4)';
      }
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Gold frame and crown around the signature move slot.
    const slot = v.g.i | 0;
    if (slot >= 0 && slot < SLOT_COUNT) {
      const sx = HUD_X + slot * (SLOT + SLOT_GAP);
      const sy = h - SLOT - HUD_BOTTOM;
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(sx - 3, sy - 3, SLOT + 6, SLOT + 6);
      ctx.shadowBlur = 0;
      drawCrown(ctx, sx + SLOT / 2, sy - 6, 22, 11);
    }
    ctx.restore();
  },

  keys: {
    BracketLeft(state, ev) {
      mod.open = !mod.open;
      return true;
    },
    BracketRight(state, ev) {
      const i = ((mod.v?.f ?? 0) + 1) % FOCUS_MAX;
      if (state && typeof state.send === 'function') {
        state.send({ f: 'type-aptitude', act: 'focus', i });
      }
      return true;
    },
  },

  panel(state) {
    if (!mod.open) {
      if (mod._el) mod._el.style.display = 'none';
      return;
    }
    const doc = globalThis.document;
    if (!doc || typeof doc.createElement !== 'function') return;
    if (!mod._el) {
      const el = doc.createElement('div');
      el.id = PANEL_ID;
      el.style.cssText = PANEL_CSS;
      mod._el = el;
    }
    const el = mod._el;
    if (doc.body && !el.parentNode) doc.body.appendChild(el);
    const v = mod.v;
    if (!v || !v.g) {
      el.style.display = 'none';
      mod._key = '';
      return;
    }
    const key = `${state?.id}|${v.g?.n}|${v.g?.t}|${v?.f}|${Object.entries(v?.a || {}).join(',')}`;
    if (key !== mod._key) {
      el.innerHTML = panelHtml(state || {}, v);
      mod._key = key;
    }
    if (el.style.display !== 'block') el.style.display = 'block';
  },
};

export default mod;
