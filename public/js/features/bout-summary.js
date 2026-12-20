// Client bout summary: GDI HUD card and docked panel with MVP row and Dismiss.
const ID = 'bout-summary';
const FALLBACK = { text: '#e8eef5', dim: '#93a4b5', panel: '#101821', line: '#3b82c4', gold: '#ffd166' };

let root = null;
let refs = null;
let rendered = '';
let current = null;

function palette() {
  let C = null;
  try {
    const g = typeof globalThis !== 'undefined' ? globalThis : null;
    if (g && g.COLORS && typeof g.COLORS === 'object') C = g.COLORS;
  } catch {}
  const pick = (keys, fb) => {
    if (C) {
      for (const k of keys) {
        const v = C[k];
        if (typeof v === 'string' && v) return v;
      }
    }
    return fb;
  };
  return {
    text: pick(['text', 'fg', 'white', 'light'], FALLBACK.text),
    dim: pick(['dim', 'muted', 'gray', 'sub'], FALLBACK.dim),
    panel: pick(['panel', 'bg', 'card', 'background'], FALLBACK.panel),
    line: pick(['line', 'accent', 'acc', 'border', 'blue'], FALLBACK.line),
    gold: pick(['gold', 'warn', 'yellow', 'mvp'], FALLBACK.gold),
  };
}

function keyOf(f) {
  if (!f || typeof f !== 'object') return '';
  const rows = Array.isArray(f.r) ? f.r : [];
  let s = `${f.d ? 1 : 0}|${Math.max(0, Math.round(Number(f.t) || 0))}|${f.m || 0}`;
  for (const r of rows) s += ';' + (Array.isArray(r) ? r.join(',') : '');
  return s;
}

function rowsOf(f) {
  return f && Array.isArray(f.r) ? f.r.filter(Array.isArray) : [];
}

export function onSnapshot(state, f) {
  try {
    const src = f || state?.f?.[ID];
    if (!src || !src.d) return '';
    return keyOf(src);
  } catch {
    return '';
  }
}

export function drawHud(ctx, state) {
  try {
    const f = state?.f?.[ID];
    if (!f || !f.d) return;
    if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
    const P = palette();
    const rows = rowsOf(f);
    const mvp = rows.find(r => r[0] === f.m);
    const shown = rows.slice(0, 4);
    const W = 224;
    const H = 46 + (mvp ? 16 : 0) + shown.length * 15;
    const cw = Number(ctx.canvas?.width) || 640;
    const x = Math.max(8, Math.round(cw - W - 12));
    const y = 12;
    if (typeof ctx.save === 'function') ctx.save();
    ctx.fillStyle = P.panel;
    ctx.fillRect(x, y, W, H);
    ctx.strokeStyle = P.line;
    if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x, y, W, H);
    ctx.textAlign = 'left';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillStyle = P.gold;
    const dur = Math.max(0, Math.round(Number(f.t) || 0));
    ctx.fillText(`Bout · ${dur}s`, x + 8, y + 16);
    let ly = y + 32;
    if (mvp) {
      ctx.font = '11px sans-serif';
      ctx.fillStyle = P.gold;
      ctx.fillText(`MVP ${mvp[1]} (${mvp[6]})`, x + 8, ly);
      ly += 14;
    }
    ctx.font = '10px sans-serif';
    ctx.fillStyle = P.text;
    for (const r of shown) {
      ctx.fillText(`${r[1]}  ${r[2]} dmg  ${r[3]} KO`, x + 8, ly);
      ly += 15;
    }
    if (typeof ctx.restore === 'function') ctx.restore();
  } catch {}
}

function docOf() {
  try {
    return typeof document !== 'undefined' ? document : null;
  } catch {
    return null;
  }
}

function make(doc, tag, cls, text) {
  if (!doc || typeof doc.createElement !== 'function') return null;
  const el = doc.createElement(tag);
  if (!el) return null;
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function append(parent, child) {
  if (parent && child && typeof parent.appendChild === 'function') parent.appendChild(child);
  return child;
}

function ensureDom(doc) {
  const hud = doc && typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!hud) return false;
  if (!root) {
    root = make(doc, 'div', 'feat-panel');
    if (!root) return false;
    root.id = `feat-${ID}`;
    const title = append(root, make(doc, 'div', 'feat-bout-title', 'Bout summary'));
    const dur = append(root, make(doc, 'span', 'feat-bout-dur', '0s'));
    const mvp = append(root, make(doc, 'div', 'feat-bout-mvp', 'MVP —'));
    const table = append(root, make(doc, 'table', 'feat-bout-table'));
    const tbody = append(table, make(doc, 'tbody'));
    const btn = append(root, make(doc, 'button', 'feat-bout-dismiss', 'Dismiss'));
    if (btn) {
      btn.type = 'button';
      btn.onclick = () => {
        try {
          if (current && typeof current.send === 'function') current.send({ f: ID, op: 'dismiss' });
        } catch {}
      };
    }
    refs = { title, dur, mvp, tbody, btn };
  }
  try {
    if (root.parentNode !== hud) append(hud, root);
  } catch {}
  return true;
}

function renderRows(doc, rows, mvpPid) {
  const tbody = refs && refs.tbody;
  if (!tbody) return;
  try {
    while (tbody.firstChild && typeof tbody.removeChild === 'function') tbody.removeChild(tbody.firstChild);
  } catch {}
  for (const r of rows) {
    const tr = append(tbody, make(doc, 'tr'));
    if (!tr) continue;
    if (r[0] === mvpPid) tr.className = 'mvp';
    const cells = [r[1], r[2], r[3], r[4], r[5], r[6]];
    for (const v of cells) append(tr, make(doc, 'td', null, v == null ? '' : String(v)));
  }
}

export function panel(state) {
  try {
    current = state || null;
    const doc = docOf();
    if (!doc) return;
    if (!ensureDom(doc)) return;
    const f = state?.f?.[ID];
    const on = !!(f && f.d);
    if (!on) {
      if (root) root.hidden = true;
      rendered = '';
      return;
    }
    if (root) root.hidden = false;
    const rows = rowsOf(f);
    const mvp = rows.find(r => r[0] === f.m);
    const key = keyOf(f) + '|' + (state?.me?.id ?? '');
    if (key === rendered) return;
    rendered = key;
    if (refs?.title) refs.title.textContent = 'Bout summary';
    if (refs?.dur) refs.dur.textContent = `${Math.max(0, Math.round(Number(f.t) || 0))}s`;
    if (refs?.mvp) refs.mvp.textContent = mvp ? `MVP ${mvp[1]} · ${mvp[6]}` : 'MVP —';
    renderRows(doc, rows, f.m);
  } catch {}
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
