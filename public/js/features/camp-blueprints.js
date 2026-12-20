import { COLORS } from '../tokens.js';

const BLUEPRINTS = Object.freeze([
  Object.freeze({ id: 'greenhouse', n: 'Greenhouse', cost: 2 }),
  Object.freeze({ id: 'observatory', n: 'Observatory', cost: 1 }),
  Object.freeze({ id: 'smithy', n: 'Smithy', cost: 1 }),
  Object.freeze({ id: 'stage', n: 'Stage', cost: 1 }),
]);

const COLORS_BY_ID = Object.freeze({
  greenhouse: COLORS.green,
  observatory: COLORS.info,
  smithy: COLORS.amber,
  stage: COLORS.gold,
});

const SCAN_MS = 4000,
  FLASH_MS = 4000,
  PULSE_MS = 400,
  PULSE_AMP = 1.5;

const UI = {
  t: -1,
  id: null,
  b: [],
  scan: null,
  scanAt: -1e9,
  open: true,
  flash: '',
  flashAt: -1e9,
  html: '',
  el: null,
  lastKey: '',
};

function resetData() {
  UI.b = [];
  UI.scan = null;
  UI.scanAt = -1e9;
  UI.flash = '';
  UI.flashAt = -1e9;
  UI.html = '';
  UI.lastKey = '';
}

function nowOf(state) {
  return state && typeof state.now === 'number' && Number.isFinite(state.now) ? state.now : 0;
}

function isBlueprintId(id) {
  return typeof id === 'string' && BLUEPRINTS.some(bp => bp.id === id);
}

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validScan(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return false;
  for (let i = 0; i < 3; i++) {
    if (typeof raw[i] !== 'number' || !Number.isFinite(raw[i])) return false;
  }
  return typeof raw[3] === 'string' || (typeof raw[3] === 'number' && Number.isFinite(raw[3]));
}

function scanActive(state) {
  if (!UI.scan) return false;
  const age = nowOf(state) - UI.scanAt;
  return age >= 0 && age < SCAN_MS;
}

function storeOf(state) {
  const src = state?.me?.camp2?.store;
  return Array.isArray(src) ? src.filter(x => typeof x === 'string') : [];
}

function built(id) {
  return UI.b.includes(id);
}

function nextBuildable(state) {
  const store = storeOf(state);
  for (const bp of BLUEPRINTS) {
    if (!built(bp.id) && store.length >= bp.cost) return bp;
  }
  return null;
}

function rowOf(state, id) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows)) return null;
  return rows.find(row => row && row.id === id) || null;
}

function copyBlueprints(frag, pid) {
  const out = [];
  if (!isRecord(frag) || pid == null || !isRecord(frag.b)) return out;
  const raw = frag.b[pid];
  if (!Array.isArray(raw)) return out;
  for (const id of raw) {
    if (isBlueprintId(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

function copyScan(frag, pid, state) {
  if (!isRecord(frag) || pid == null || !isRecord(frag.s)) return;
  const raw = frag.s[pid];
  if (!validScan(raw)) return;
  const key = raw.join('|');
  if (key === UI.lastKey) return;
  UI.lastKey = key;
  UI.scan = [raw[0], raw[1], raw[2], raw[3]];
  UI.scanAt = nowOf(state);
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snap = state.snap;
  const snapT = snap && typeof snap.t === 'number' && Number.isFinite(snap.t) ? snap.t : null;
  const nextId = state.id == null ? null : state.id;
  if (nextId !== UI.id || (snapT != null && snapT < UI.t)) {
    resetData();
    UI.id = nextId;
    UI.t = snapT != null ? snapT : -1;
  }
  if (snapT != null) UI.t = snapT;
  const frag = isRecord(f) ? f['camp-blueprints'] : null;
  UI.b = copyBlueprints(frag, nextId);
  copyScan(frag, nextId, state);
}

function drawGlyph(ctx, id, x, y, color, now) {
  const pulse = Math.sin(now / PULSE_MS) * PULSE_AMP;
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    if (id === 'greenhouse') {
      const h = 6 + pulse * 0.5;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.rect(x - h, y - h, h * 2, h * 2);
      ctx.fill();
      ctx.stroke();
    } else if (id === 'observatory') {
      const r = 7 + pulse;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (id === 'smithy') {
      const r = 7 + pulse;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (id === 'stage') {
      const h = 6 + pulse * 0.5;
      const w = h * 0.6;
      ctx.beginPath();
      ctx.moveTo(x - w - 2, y - h);
      ctx.lineTo(x + w - 2, y);
      ctx.lineTo(x - w - 2, y + h);
      ctx.moveTo(x + 2, y - h);
      ctx.lineTo(x + w + 2, y);
      ctx.lineTo(x + 2, y + h);
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - w - 2, y - h);
      ctx.lineTo(x + w - 2, y);
      ctx.lineTo(x - w - 2, y + h);
      ctx.moveTo(x + 2, y - h);
      ctx.lineTo(x + w + 2, y);
      ctx.lineTo(x + 2, y + h);
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

function drawScanMarker(ctx, state) {
  if (!UI.scan || !scanActive(state)) return;
  const age = nowOf(state) - UI.scanAt;
  const alpha = Math.max(0, Math.min(1, 1 - age / SCAN_MS));
  const sx = UI.scan[0];
  const sy = UI.scan[1];
  const label = `${UI.scan[2]} px ${UI.scan[3]}`;
  ctx.save();
  try {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (typeof ctx.strokeText === 'function') {
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.ink;
      ctx.strokeText(label, sx, sy - 22);
    }
    if (typeof ctx.fillText === 'function') {
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(label, sx, sy - 22);
    }
  } finally {
    ctx.restore();
  }
}

function drawWorld(ctx, cam, state) {
  if (!state || state.id == null || !Array.isArray(state.snap?.p)) return;
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  ctx.save();
  try {
    const row = rowOf(state, state.id);
    const camp = row?.camp || state.me?.camp;
    if (camp && UI.b.length) {
      const cx = camp.x;
      const cy = camp.y;
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        const rad = Math.max(40, (camp.r || 150) * 0.55);
        for (let i = 0; i < UI.b.length; i++) {
          const id = UI.b[i];
          const color = COLORS_BY_ID[id];
          if (!color) continue;
          const angle = -Math.PI / 2 + i * (Math.PI / 2);
          const x = cx + Math.cos(angle) * rad;
          const y = cy + Math.sin(angle) * rad;
          drawGlyph(ctx, id, x, y, color, nowOf(state));
        }
      }
    }
    drawScanMarker(ctx, state);
  } finally {
    ctx.restore();
  }
}

function measureText(ctx, text, fallback) {
  try {
    if (typeof ctx.measureText === 'function') {
      const size = ctx.measureText(text);
      if (size && typeof size.width === 'number' && Number.isFinite(size.width)) return size.width;
    }
  } catch (err) {
    return fallback;
  }
  return fallback;
}

function drawStrip(ctx, x, y, w, h, text, color) {
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.trim;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
  ctx.fillStyle = color;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (typeof ctx.fillText === 'function') ctx.fillText(text, x + 8, y + h / 2);
}

function drawHud(ctx, state) {
  if (!state || state.id == null || !state.me) return;
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  ctx.save();
  try {
    const top = H > 48 ? 10 : 4;
    const boxH = 22,
      gap = 4,
      padX = 8;
    let y = top;
    ctx.font = 'bold 12px sans-serif';
    if (state.me.camp) {
      const line = `CAMP+ ${UI.b.length}/4 · store ${storeOf(state).length}`;
      const boxW = Math.ceil(measureText(ctx, line, 148)) + padX * 2;
      const x = Math.max(4, W - 10 - boxW);
      drawStrip(ctx, x, y, boxW, boxH, line, COLORS.paper);
      y += boxH + gap;
    }
    if (UI.scan && scanActive(state)) {
      const line = `SCAN ${UI.scan[2]} px ${UI.scan[3]}`;
      const boxW = Math.ceil(measureText(ctx, line, 108)) + padX * 2;
      const x = Math.max(4, W - 10 - boxW);
      drawStrip(ctx, x, y, boxW, boxH, line, COLORS.gold);
    }
  } finally {
    ctx.restore();
  }
}

function safeSend(state, msg) {
  if (!state || typeof state.send !== 'function') return false;
  try {
    state.send(msg);
    return true;
  } catch (err) {
    return false;
  }
}

const keys = {
  Comma(state, ev) {
    if (ev?.ctrlKey || ev?.metaKey || ev?.altKey || !state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
  Period(state, ev) {
    if (ev?.ctrlKey || ev?.metaKey || ev?.altKey || !state?.me || state.me.dead || !state.me.camp) return false;
    if (typeof state.send !== 'function') return false;
    const bp = nextBuildable(state);
    if (!bp) {
      UI.flash = 'No buildable blueprint: store more items or finish all four.';
      UI.flashAt = nowOf(state);
      return false;
    }
    if (!safeSend(state, { f: 'camp-blueprints', op: 'build', id: bp.id })) return false;
    UI.flash = 'Building ' + bp.n + '...';
    UI.flashAt = nowOf(state);
    return true;
  },
  Slash(state, ev) {
    if (ev?.shiftKey || ev?.ctrlKey || ev?.metaKey || ev?.altKey) return false;
    if (!state?.me || state.me.dead || !state.me.camp) return false;
    if (typeof state.send !== 'function') return false;
    if (!built('observatory')) return false;
    return safeSend(state, { f: 'camp-blueprints', op: 'scan' });
  },
};

function stylePanel(el) {
  if (!el || !el.style) return;
  const s = el.style;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = '2px solid ' + COLORS.trim;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '330px';
  s.whiteSpace = 'pre-line';
}

function panelElement() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  let el = null;
  if (typeof document.getElementById === 'function') el = document.getElementById('feat-camp-blueprints');
  if (!el && typeof document.createElement === 'function') {
    el = document.createElement('div');
    if (el) {
      el.id = 'feat-camp-blueprints';
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      const host = (typeof document.getElementById === 'function' ? document.getElementById('hud') : null) || document.body || null;
      if (host && typeof host.appendChild === 'function') host.appendChild(el);
    }
  }
  if (!el) return null;
  UI.el = el;
  stylePanel(el);
  return el;
}

function panelText(state) {
  const lines = ['Camp Blueprints — Comma panel, Period build, Slash scan'];
  for (const bp of BLUEPRINTS) {
    lines.push(`${built(bp.id) ? '[x]' : '[ ]'} ${bp.n} (${bp.cost} stored item${bp.cost === 1 ? '' : 's'})`);
  }
  lines.push(`Store: ${storeOf(state).join(', ') || 'empty'}`);
  lines.push(`Buildable: ${nextBuildable(state)?.n || 'none'}`);
  if (UI.scan && scanActive(state)) lines.push(`Scan: nearest site ${UI.scan[2]} px ${UI.scan[3]}`);
  const now = nowOf(state);
  if (UI.flash && now - UI.flashAt >= 0 && now - UI.flashAt < FLASH_MS) lines.push(UI.flash);
  lines.push(state?.me ? 'Stand inside your own camp to build or scan.' : 'Camp Blueprints: spectating');
  return lines.join('\n');
}

function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const el = panelElement();
  if (!el || !el.style) return;
  if (!UI.open) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'block';
  const text = panelText(state);
  if (text === UI.html) return;
  UI.html = text;
  el.textContent = text;
}

export default { id: 'camp-blueprints', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
