import { COLORS } from '../tokens.js';

const RADIUS = 60;
const FLASH_MS = 4000;
const TAU = Math.PI * 2;

const LBL = Object.freeze({
  title: 'Stop Circuit — End claim · PageUp toggle',
  rule: 'Three seeded towns per 12-minute cycle; claim each stop within 60 px for an e orb and all three for 2x EXP, +2 bond and a rare-candy orb.',
  spectating: 'Stop Circuit: spectating',
  none: 'No circuit towns available.',
  complete: 'CIRCUIT COMPLETE +2x EXP +2 bond',
});

const UI = {
  t: -1,
  id: null,
  c: -1,
  tLeft: 0,
  r: [],
  mask: 0,
  flashAt: -1e9,
  lastCycle: -1,
  ownMask: undefined,
  open: true,
  html: '',
  el: null,
};

function resetUI(state) {
  UI.t = -1;
  UI.id = state && state.id != null ? state.id : null;
  UI.c = -1;
  UI.tLeft = 0;
  UI.r = [];
  UI.mask = 0;
  UI.flashAt = -1e9;
  UI.lastCycle = -1;
  UI.ownMask = undefined;
  UI.html = '';
}

function snapTime(snap) {
  if (!snap || typeof snap !== 'object') return -1;
  return Number.isFinite(snap.t) ? snap.t : -1;
}

function popcount(mask) {
  const m = Number(mask) | 0;
  let n = 0;
  for (let i = 0; i < 3; i++) if (m & (1 << i)) n++;
  return n;
}

function fmtTime(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m${String(s).padStart(2, '0')}s`;
}

function parseRows(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (out.length >= 3) break;
    if (!Array.isArray(row) || row.length < 5) continue;
    const slot = Number(row[0]);
    const town = Number(row[1]);
    const x = Number(row[2]);
    const y = Number(row[3]);
    if (!Number.isInteger(slot) || slot < 0 || slot > 2) continue;
    if (!Number.isFinite(town) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const name =
      String(row[4] ?? '')
        .trim()
        .slice(0, 20) || 'Town';
    out.push([slot, town | 0, x, y, name]);
  }
  return out;
}

function ownMaskOf(raw, me) {
  const pid = me && me.id != null ? me.id : null;
  if (pid == null || !Array.isArray(raw)) return 0;
  let seen = 0;
  for (const row of raw) {
    if (seen >= 8) break;
    seen++;
    if (!Array.isArray(row) || row.length < 2) continue;
    if (row[0] !== pid) continue;
    const m = Number(row[1]);
    return Number.isFinite(m) ? (m | 0) & 7 : 0;
  }
  return 0;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const id = state.id != null ? state.id : null;
  const st = snapTime(state.snap);
  if (id !== UI.id || (st >= 0 && UI.t >= 0 && st < UI.t)) resetUI(state);
  if (st >= 0) UI.t = st;

  const src = f && typeof f === 'object' ? f['stop-circuit'] : null;
  const frag = src && typeof src === 'object' ? src : null;
  const c = Number.isFinite(frag?.c) ? frag.c | 0 : -1;
  const tLeft = Math.max(0, Number(frag?.t) || 0);
  const rows = parseRows(frag?.r);
  const mask = ownMaskOf(frag?.p, state.me);
  const now = Number.isFinite(state.now) ? state.now : 0;

  if (c !== UI.c) {
    UI.ownMask = undefined;
    UI.lastCycle = c;
  } else if (UI.c === c && UI.lastCycle === c && UI.ownMask !== undefined && UI.ownMask !== 7 && mask === 7) {
    UI.flashAt = now;
  }

  UI.ownMask = mask;
  UI.lastCycle = c;
  UI.c = c;
  UI.tLeft = tLeft;
  UI.r = rows;
  UI.mask = mask;
}

function playerPos(state) {
  const me = state && state.me;
  if (!me || !Number.isFinite(me.x) || !Number.isFinite(me.y)) return null;
  return me;
}

function nearStop(state) {
  const me = playerPos(state);
  if (!me) return null;
  for (const row of UI.r) {
    if (UI.mask & (1 << row[0])) continue;
    if (Math.hypot(me.x - row[2], me.y - row[3]) <= RADIUS) return row;
  }
  return null;
}

function claimable(state) {
  const me = playerPos(state);
  if (!me) return false;
  for (const row of UI.r) {
    if (UI.mask & (1 << row[0])) continue;
    if (Math.hypot(me.x - row[2], me.y - row[3]) <= RADIUS + 4) return true;
  }
  return false;
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  if (!state || state.id == null || !state.snap || !UI.r.length) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    const near = nearStop(state);
    for (const row of UI.r) {
      const slot = row[0];
      const x = row[2];
      const y = row[3];
      const name = row[4];
      const done = !!(UI.mask & (1 << slot));
      const isNear = near === row;

      const rad = done ? 14 : 18 + (isNear ? Math.sin(now / 180) * 3 : 0);
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, TAU);
      ctx.lineWidth = 3;
      ctx.strokeStyle = done ? COLORS.green : isNear ? COLORS.gold : COLORS.amber;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y - 28, 10, 0, TAU);
      ctx.fillStyle = done ? COLORS.green : COLORS.paper;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = COLORS.ink;
      ctx.stroke();

      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = done ? COLORS.paper : COLORS.ink;
      ctx.fillText(done ? '✓' : String(slot + 1), x, y - 28);

      const label = String(name || '').slice(0, 14);
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.ink;
      ctx.strokeText(label, x, y + 24);
      ctx.fillStyle = COLORS.paper;
      ctx.fillText(label, x, y + 24);
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.r.length) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    const near = nearStop(state);
    const w = Math.min(400, W - 24);
    const x = Math.round((W - w) / 2);
    const y = Math.max(10, H - 66);
    const h = near ? 46 : 26;

    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.trim;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(`CIRCUIT ${popcount(UI.mask)}/3 · ${fmtTime(UI.tLeft)}`, x + 10, y + 13);

    for (let i = 2; i >= 0; i--) {
      const cx = x + w - 16 - (2 - i) * 13;
      const cy = y + 13;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, TAU);
      if (UI.mask & (1 << i)) {
        ctx.fillStyle = COLORS.green;
        ctx.fill();
      } else {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = COLORS.muted;
        ctx.stroke();
      }
    }

    if (near) {
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.gold;
      ctx.fillText(`END to claim ${near[4]}`, x + 10, y + 33);
    }

    const elapsed = now - UI.flashAt;
    if (elapsed >= 0 && elapsed < FLASH_MS) {
      const msg = LBL.complete;
      ctx.font = 'bold 12px sans-serif';
      const tw = typeof ctx.measureText === 'function' ? ctx.measureText(msg)?.width || 0 : 0;
      const fw = Math.min(W - 16, Math.max(240, Math.ceil(tw) + 28));
      const fx = Math.round((W - fw) / 2);
      const fy = 10;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(fx, fy, fw, 28);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.strokeRect(fx + 1, fy + 1, fw - 2, 26);
      ctx.fillStyle = COLORS.gold;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, W / 2, fy + 14);
    }
  } finally {
    ctx.restore();
  }
}

export const keys = {
  End(state, ev) {
    if (!state?.me || !claimable(state) || typeof state.send !== 'function') return false;
    if (ev?.repeat) return true;
    state.send({ f: 'stop-circuit', op: 'claim' });
    return true;
  },
  PageUp(state) {
    if (!state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

export function panel(state) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return;
  let el = UI.el;
  if (!el || !el.isConnected) {
    el = doc.getElementById('feat-stop-circuit');
    if (!el) {
      el = doc.createElement('div');
      el.id = 'feat-stop-circuit';
      el.setAttribute('aria-live', 'polite');
      el.style.color = COLORS.ink;
      el.style.background = COLORS.paper;
      el.style.border = `2px solid ${COLORS.trim}`;
      el.style.padding = '6px 8px';
      el.style.font = '12px sans-serif';
      el.style.borderRadius = '4px';
      el.style.maxWidth = '320px';
      el.style.whiteSpace = 'pre-line';
      const host = doc.getElementById('hud') || doc.body;
      if (host && typeof host.appendChild === 'function') host.appendChild(el);
    }
    UI.el = el;
  }
  if (!el) return;

  if (!UI.open) {
    if (el.style.display !== 'none') el.style.display = 'none';
    return;
  }
  if (el.style.display !== 'block') el.style.display = 'block';

  const st = state && typeof state === 'object' ? state : {};
  const lines = [LBL.title, LBL.rule];
  if (!st.me) {
    lines.push(LBL.spectating);
  } else if (!UI.r.length) {
    lines.push(LBL.none);
  } else {
    lines.push(`Cycle ${UI.c + 1} · resets in ${fmtTime(UI.tLeft)}`);
    lines.push(`Progress: ${popcount(UI.mask)}/3`);
    for (const row of UI.r) {
      const claimed = !!(UI.mask & (1 << row[0]));
      lines.push(`${row[0] + 1}. ${row[4]} — ${claimed ? 'claimed' : 'pending'}`);
    }
  }

  const text = lines.join('\n');
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: 'stop-circuit', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
