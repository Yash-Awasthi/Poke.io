import { COLORS } from '../tokens.js';

const TIERS = Object.freeze([
  Object.freeze([4, 'Insert', '4 waves · 150s · +8x EXP bonus']),
  Object.freeze([5, 'Delete', '5 waves · 180s · +10x EXP bonus + Rare Candy']),
]);

const PANEL_ID = 'feat-camp-gauntlet';
const PANEL_TITLE = 'Camp Gauntlet — Insert 4 waves, Delete 5 waves';
const PANEL_RULE =
  'Stand in your own camp with defense ready. Clear bonus +2x/2 bond per wave, +1 Rare Candy on 5 waves.';
const BOARD_HEAD = 'Siege board:';
const BOARD_EMPTY = 'No siege clears yet.';
const SPECTATE_LINE = 'Camp Gauntlet: spectating';
const NO_CAMP_LINE = 'Pitch a camp (B) first.';
const READY_LINE = 'Camp ready — press Insert or Delete';

const UI = {
  t: -1,
  id: null,
  a: {},
  b: [],
  active: false,
  lastKey: '',
  html: '',
  el: null,
  lastDef: null,
};

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function resetUI() {
  UI.a = {};
  UI.b = [];
  UI.active = false;
  UI.lastKey = '';
  UI.html = '';
  UI.lastDef = null;
}

function touch(state) {
  const snap = state && state.snap;
  const t = snap && isNum(snap.t) ? snap.t : -1;
  const id = state && state.id != null ? state.id : null;
  if (t < UI.t || id !== UI.id) {
    resetUI();
    UI.id = id;
  }
  UI.t = t;
}

function validA(v) {
  return Array.isArray(v) && v.length === 5 && v.every(isNum);
}

function validB(row) {
  if (!Array.isArray(row) || row.length !== 4) return false;
  const pid = row[0];
  if (typeof pid !== 'number' && typeof pid !== 'string') return false;
  return isNum(row[1]) && isNum(row[2]) && isNum(row[3]);
}

function copyA(src) {
  const out = {};
  if (!src || typeof src !== 'object') return out;
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (validA(v)) out[k] = v.slice(0, 5);
  }
  return out;
}

function copyB(src) {
  const out = [];
  if (!Array.isArray(src)) return out;
  for (const row of src) {
    if (!validB(row)) continue;
    out.push([row[0], row[1], row[2], row[3]]);
    if (out.length >= 64) break;
  }
  return out;
}

function rowOf(state, id) {
  const p = state && state.snap && state.snap.p;
  if (!p || typeof p !== 'object') return null;
  const row = p[id];
  return row && typeof row === 'object' ? row : null;
}

function nameOf(state, id) {
  const row = rowOf(state, id);
  const n = row && typeof row.n === 'string' && row.n ? row.n : '';
  return n || 'Trainer ' + id;
}

function defLeft(d) {
  const lim = isNum(d.lim) ? d.lim : 0;
  const t = isNum(d.t) ? d.t : 0;
  return Math.max(0, Math.ceil(lim - t));
}

function onSnapshot(state, f) {
  if (!state) return;
  touch(state);
  const frags = f && typeof f === 'object' ? f : (state.f && typeof state.f === 'object' ? state.f : null);
  const frag = frags ? frags['camp-gauntlet'] : null;
  UI.a = copyA(frag && frag.a);
  UI.b = copyB(frag && frag.b);
  UI.lastDef = state.snap && state.snap.def ? state.snap.def : null;
  UI.active = !!UI.lastDef || Object.keys(UI.a).length > 0;
  UI.lastKey = UI.b.length + ':' + Object.keys(UI.a).join(',');
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.snap || !state.snap.p) return;
  ctx.save();
  try {
    const d = state.snap.def;
    if (!d || typeof d !== 'object') return;
    if (!isNum(d.x) || !isNum(d.y)) return;
    const r = isNum(d.r) && d.r > 0 ? d.r : 190;
    const isMine = d.owner === state.id;

    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = isMine ? COLORS.gold : COLORS.muted;
    ctx.lineWidth = 2;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.arc(d.x, d.y, r, 0, Math.PI * 2);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    const wavesRaw = Math.max(0, Math.floor(Number(d.waves) || 0));
    const waves = Math.min(16, wavesRaw);
    const wave = Math.max(0, Math.floor(Number(d.wave) || 0));
    const foes = isNum(d.foes) ? d.foes : 0;
    const left = defLeft(d);
    const now = isNum(state.now) ? state.now : 0;
    const py = d.y - r - 18;
    const span = Math.max(0, waves - 1) * 24;
    const x0 = d.x - span / 2;

    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.paper;
    for (let i = 0; i < waves; i++) {
      const px = x0 + i * 24;
      const current = i === wave - 1;
      const s = current ? 6 + 2 * Math.abs(Math.sin(now / 160)) : 6;
      ctx.beginPath();
      ctx.moveTo(px, py - s);
      ctx.lineTo(px + s, py);
      ctx.lineTo(px, py + s);
      ctx.lineTo(px - s, py);
      ctx.closePath();
      ctx.fillStyle = i < wave ? COLORS.green : COLORS.scrim;
      ctx.fill();
      ctx.stroke();
    }

    const label = 'SIEGE ' + wave + '/' + wavesRaw + ' · ' + foes + ' left · ' + left + 's';
    const ly = py - 20;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(label, d.x, ly);
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(label, d.x, ly);
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < 240) return;
  ctx.save();
  try {
    const d = state.snap && state.snap.def;
    if (d && d.owner === state.id) {
      const wave = isNum(d.wave) ? d.wave : 0;
      const waves = isNum(d.waves) ? d.waves : 0;
      const foes = isNum(d.foes) ? d.foes : 0;
      const lim = isNum(d.lim) ? d.lim : 0;
      const t = isNum(d.t) ? d.t : 0;
      const left = Math.max(0, Math.ceil(lim - t));
      const w = Math.min(320, W - 24);
      const x = Math.round((W - w) / 2);
      const y = 10;
      const h = 32;

      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.strokeRect(x, y, w, h);

      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.paper;
      ctx.fillText('SIEGE ' + wave + '/' + waves + ' · ' + foes + ' left · ' + left + 's', x + w / 2, y + 13);

      const k = lim > 0 ? Math.max(0, Math.min(1, (lim - t) / lim)) : 0;
      ctx.fillStyle = COLORS.green;
      ctx.fillRect(x + 4, y + h - 7, Math.max(0, (w - 8) * k), 3);
    } else if (!d && state.me.camp) {
      const cd = Number(state.me.camp2 && state.me.camp2.defCd) || 0;
      if (cd > 0) {
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = COLORS.muted;
        ctx.fillText('Siege ready in ' + Math.ceil(cd) + 's', W - 12, 10);
      }
    }
  } finally {
    ctx.restore();
  }
}

function onKey(state, ev) {
  if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
  if (!state.me.camp) return false;
  if (state.snap && state.snap.def) return false;
  if ((Number(state.me.camp2 && state.me.camp2.defCd) || 0) > 0) return false;
  const waves = ev && (ev.code === 'Delete' || ev.key === 'Delete') ? 5 : 4;
  state.send({ f: 'camp-gauntlet', op: 'start', waves });
  return true;
}

const keys = { Insert: onKey, Delete: onKey };

function createPanelEl() {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const el = document.createElement('div');
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  const s = el.style;
  if (s) {
    s.color = COLORS.ink;
    s.background = COLORS.paper;
    s.border = '2px solid ' + COLORS.trim;
    s.padding = '6px 8px';
    s.font = '12px sans-serif';
    s.borderRadius = '4px';
    s.maxWidth = '320px';
    s.whiteSpace = 'pre-line';
  }
  const host =
    (typeof document.getElementById === 'function' && document.getElementById('hud')) ||
    document.body ||
    null;
  if (!host || typeof host.appendChild !== 'function') return null;
  host.appendChild(el);
  return el;
}

function tierLines(lines) {
  for (let i = 0; i < TIERS.length; i++) {
    const tier = TIERS[i];
    lines.push(tier[1] + ' — ' + tier[2]);
  }
}

function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  touch(state);
  let el = UI.el;
  if (!el) {
    el = createPanelEl();
    if (!el) return;
    UI.el = el;
  }

  const lines = [];
  lines.push(PANEL_TITLE);
  lines.push(PANEL_RULE);
  tierLines(lines);

  const me = state && state.me;
  const d = state && state.snap && state.snap.def;
  if (!me) {
    lines.push(SPECTATE_LINE);
  } else if (d && typeof d === 'object') {
    const wave = isNum(d.wave) ? d.wave : 0;
    const waves = isNum(d.waves) ? d.waves : 0;
    const foes = isNum(d.foes) ? d.foes : 0;
    lines.push('Active: wave ' + wave + '/' + waves + ' · ' + foes + ' foes · ' + defLeft(d) + 's');
  } else if (me.camp) {
    const cd = Number(me.camp2 && me.camp2.defCd) || 0;
    lines.push(cd > 0 ? 'Camp ready in ' + Math.ceil(cd) + 's' : READY_LINE);
  } else {
    lines.push(NO_CAMP_LINE);
  }

  let rows = UI.b;
  if (!rows.length && state && state.f && state.f['camp-gauntlet']) {
    rows = copyB(state.f['camp-gauntlet'].b);
  }
  lines.push(BOARD_HEAD);
  if (!rows.length) {
    lines.push(BOARD_EMPTY);
  } else {
    const n = Math.min(8, rows.length);
    for (let i = 0; i < n; i++) {
      const r = rows[i];
      lines.push(
        (i + 1) + '. ' + nameOf(state, r[0]) + ' — ' +
        r[1] + ' wins, best ' + r[2] + ' waves, ' + r[3] + ' medals'
      );
    }
  }

  const text = lines.join('\n');
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export { onSnapshot, drawWorld, drawHud, keys, panel };

export default {
  id: 'camp-gauntlet',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
