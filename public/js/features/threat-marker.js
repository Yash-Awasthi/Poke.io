import { COLORS } from '../tokens.js';

const MARK_R = 22;
const PULSE_MS = 900;
const TITLE = 'Threat Marker';
const RULE = 'Marks the nearest hostile target with level, type and your best multiplier.';
const EMPTY = 'No threat within 600 px.';
const MAX_SHOW = 8;
const ID = 'threat-marker';
const TYPE_MAX = 10;

const UI = {
  t: -1,
  id: null,
  rows: new Map(),
  built: false,
  el: null,
  html: '',
  info: null,
  btn: null,
  cur: null,
};

function resetUI(id, t) {
  UI.id = id;
  UI.t = t;
  UI.rows.clear();
  UI.html = '';
}

function syncUI(state) {
  const id = state && state.id != null ? state.id : null;
  const t = Number.isFinite(state?.snap?.t) ? state.snap.t : 0;
  if (id !== UI.id || t < UI.t) resetUI(id, t);
  else UI.t = t;
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function extraTenths(v) {
  if (!isNum(v)) return 0;
  return Math.max(0, Math.min(99, Math.round(v)));
}

function validRow(r) {
  if (!Array.isArray(r) || r.length < 10) return null;
  const pid = r[0];
  const tid = r[1];
  const x = r[2];
  const y = r[3];
  const lvl = r[4];
  const hp = r[5];
  const mh = r[6];
  const boss = r[7];
  const eff = r[8];
  const type = r[9];
  if (!isNum(pid) || !isNum(tid)) return null;
  if (!isNum(x) || !isNum(y)) return null;
  if (!isNum(lvl) || !isNum(hp) || !isNum(mh)) return null;
  if (boss !== 0 && boss !== 1) return null;
  if (!isNum(eff)) return null;
  if (typeof type !== 'string') return null;
  const lock10 = extraTenths(r[10]);
  const wind10 = extraTenths(r[11]);
  return {
    pid,
    row: {
      tid,
      x,
      y,
      lvl,
      hp,
      mh,
      boss: !!boss,
      eff,
      type: type.slice(0, TYPE_MAX),
      lock10,
      wind10,
      lock: lock10 / 10,
      wind: wind10 / 10,
    },
  };
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  syncUI(state);
  UI.rows.clear();
  const src = f && typeof f === 'object' ? f[ID] : null;
  const list = src && Array.isArray(src.t) ? src.t : null;
  if (!list) return;
  for (let i = 0; i < list.length && UI.rows.size < MAX_SHOW; i++) {
    const parsed = validRow(list[i]);
    if (!parsed) continue;
    if (UI.rows.has(parsed.pid)) continue;
    UI.rows.set(parsed.pid, parsed.row);
  }
}

export function nameOf(state, tid) {
  const rows = state?.snap?.p;
  if (Array.isArray(rows)) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row && row.id === tid) return row.n || 'Target ' + tid;
    }
  }
  return 'Target ' + tid;
}

export function ctxOk(ctx) {
  return !!ctx && typeof ctx.save === 'function' && typeof ctx.restore === 'function';
}

function tagText(row) {
  return `L${row.lvl} ${row.type} x${row.eff}`;
}

function chipText(row) {
  return `THREAT L${row.lvl} ${row.type} x${row.eff}`;
}

function effTint(eff, boss) {
  if (boss) return COLORS.gold;
  if (eff >= 2) return COLORS.green;
  if (eff >= 1) return COLORS.paper;
  return COLORS.amber;
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.snap || !UI.rows.size) return;
  const row = UI.rows.get(state.id);
  if (!row || !ctxOk(ctx)) return;
  try {
    ctx.save();
    try {
      const z = Math.max(0.6, (cam && cam.z) || 1);
      const now = Number.isFinite(state.now) ? state.now : 0;
      const pulse = 0.5 + 0.5 * Math.sin(now / (PULSE_MS / (2 * Math.PI)));
      const radius = (MARK_R + 3 * pulse) / z;
      const tint = effTint(row.eff, row.boss);

      ctx.beginPath();
      ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = row.boss ? COLORS.gold : COLORS.info;
      ctx.lineWidth = 2 / z;
      ctx.stroke();

      if (row.lock > 0) {
        const span = Math.max(0, Math.min(1, row.lock / 2));
        const arcR = radius + 6 / z;
        ctx.beginPath();
        ctx.arc(row.x, row.y, arcR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * span);
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = COLORS.amber;
        ctx.lineWidth = 3 / z;
        ctx.stroke();
        if (row.wind > 0) {
          ctx.beginPath();
          ctx.arc(row.x, row.y, radius + 10 / z, 0, Math.PI * 2);
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = COLORS.amber;
          ctx.lineWidth = 1.5 / z;
          ctx.stroke();
        }
      }

      const d = 5 / z;
      ctx.beginPath();
      ctx.moveTo(row.x, row.y - d);
      ctx.lineTo(row.x + d, row.y);
      ctx.lineTo(row.x, row.y + d);
      ctx.lineTo(row.x - d, row.y);
      ctx.closePath();
      ctx.globalAlpha = 1;
      ctx.fillStyle = tint;
      ctx.fill();

      const label = tagText(row);
      const lx = row.x;
      const ly = row.y - (MARK_R + 14) / z;
      ctx.font = `bold ${10 / z}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 2 / z;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = COLORS.ink;
      ctx.fillStyle = COLORS.paper;
      ctx.strokeText(label, lx, ly);
      ctx.fillText(label, lx, ly);
    } finally {
      ctx.restore();
    }
  } catch {
    /* drawing must not break the frame */
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me || !UI.rows.size) return;
  const row = UI.rows.get(state.id);
  if (!row || !ctxOk(ctx)) return;
  try {
    const W = state.W || ctx.canvas?.width || 0;
    const H = state.H || ctx.canvas?.height || 0;
    if (!(W > 0) || !(H > 0)) return;
    ctx.save();
    try {
      const x = 12;
      const y = Math.min(H - 34, 142);
      const w = 188;
      const h = 22;
      const tint = effTint(row.eff, row.boss);
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = tint;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = COLORS.onDark;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(chipText(row), x + 8, y + h / 2 + 0.5);
    } finally {
      ctx.restore();
    }
  } catch {
    /* drawing must not break the frame */
  }
}

function ensurePanel() {
  if (UI.built && UI.el) return true;
  if (typeof document === 'undefined' || !document) return false;
  try {
    const host = document.getElementById('hud') || document.body;
    if (!host || typeof document.createElement !== 'function') return false;
    const el = document.createElement('div');
    el.id = 'feat-threat-marker';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    el.style.cssText = [
      'padding: 8px 10px',
      'border-radius: 4px',
      `border: 1px solid ${COLORS.trim}`,
      `background: ${COLORS.paper}`,
      `color: ${COLORS.ink}`,
      'font: 12px sans-serif',
      'max-width: 300px',
      'box-sizing: border-box',
    ].join(';');

    const head = document.createElement('div');
    head.textContent = TITLE;
    head.style.cssText = `font: bold 13px sans-serif; color: ${COLORS.ink};`;

    const rule = document.createElement('div');
    rule.textContent = RULE;
    rule.style.cssText = `margin-top: 4px; font-size: 11px; color: ${COLORS.muted};`;

    const info = document.createElement('div');
    info.style.cssText = `margin-top: 6px; white-space: pre-line; font-size: 12px; color: ${COLORS.ink};`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Scan';
    btn.style.cssText = [
      'margin-top: 6px',
      'padding: 4px 10px',
      'border: none',
      'border-radius: 4px',
      `background: ${COLORS.trim}`,
      `color: ${COLORS.onDark}`,
      'font: bold 12px sans-serif',
      'cursor: pointer',
    ].join(';');
    if (typeof btn.addEventListener === 'function') {
      btn.addEventListener('click', () => {
        const st = UI.cur;
        if (!st || typeof st.send !== 'function') return;
        try {
          st.send({ f: ID, op: 'scan' });
        } catch {
          /* ignore send failure */
        }
      });
    }

    el.appendChild(head);
    el.appendChild(rule);
    el.appendChild(info);
    el.appendChild(btn);
    host.appendChild(el);

    UI.el = el;
    UI.info = info;
    UI.btn = btn;
    UI.built = true;
    UI.html = '';
    return true;
  } catch {
    return false;
  }
}

function panelLines(state) {
  if (!state.me) return ['Threat Marker: spectating'];
  const row = UI.rows.get(state.id);
  if (!row) return [EMPTY];
  return [`Target: ${nameOf(state, row.tid)} Lv${row.lvl}${row.boss ? ' (boss)' : ''}`, `Type: ${row.type} — best x${row.eff}`, `HP: ${row.hp}/${row.mh}`];
}

export function panel(state) {
  const st = state && typeof state === 'object' ? state : {};
  if (!ensurePanel()) return;
  try {
    UI.cur = st;
    const lines = panelLines(st);
    const joined = [TITLE, RULE, ...lines].join('\n');
    if (joined !== UI.html) {
      UI.html = joined;
      UI.info.textContent = lines.join('\n');
    }
    const showBtn = !!st.me;
    if (UI.btn) {
      UI.btn.style.display = showBtn ? '' : 'none';
      UI.btn.disabled = !(showBtn && typeof st.send === 'function');
    }
  } catch {
    /* keep panel failures from breaking the frame */
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
