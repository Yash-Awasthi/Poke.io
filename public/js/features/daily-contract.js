// Daily contract client (#42): compact HUD chip and dock panel for rotating contracts.
import { COLORS } from '../tokens.js';

const F = 'daily-contract';
const MAX_ROWS = 6;
const TEXT_MAX = 28;
const KEY_MAX = 32;
const CLAIM_COOLDOWN_MS = 500;
const STATUS_CODES = Object.freeze(['active', 'done', 'claimed', 'expired']);
const STATUS_ALIAS = Object.freeze({
  active: 'active',
  open: 'active',
  'in-progress': 'active',
  in_progress: 'active',
  done: 'done',
  complete: 'done',
  completed: 'done',
  ready: 'done',
  claimed: 'claimed',
  redeemed: 'claimed',
  collected: 'claimed',
  expired: 'expired',
  missed: 'expired',
  failed: 'expired',
});
const STATUS_LABEL = Object.freeze({
  active: 'active',
  done: 'complete',
  claimed: 'claimed',
  expired: 'expired',
});
const STATUS_COLOR = Object.freeze({
  active: COLORS.inkSoft,
  done: COLORS.greenInk,
  claimed: COLORS.muted,
  expired: COLORS.red,
});

const UI = {
  day: '',
  rows: [],
  t: null,
  el: null,
  lastSig: '',
  sentAt: -Infinity,
  sentUid: '',
  sentSig: '',
  state: null,
};

function finiteNumber(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function textOf(v) {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function shortKey(v) {
  const s = textOf(v);
  return s && s.length <= KEY_MAX ? s : '';
}

function clip(v, max) {
  return textOf(v).slice(0, max);
}

function statusOf(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return STATUS_CODES[Math.trunc(v)] || '';
  const s = textOf(v).toLowerCase();
  if (!s) return '';
  if (Object.prototype.hasOwnProperty.call(STATUS_ALIAS, s)) return STATUS_ALIAS[s];
  return /^[0-3]$/.test(s) ? STATUS_CODES[Number(s)] : '';
}

function normalizeRow(r) {
  if (!r || typeof r !== 'object') return null;
  let uidV, targetV, needV, progV, statusV, rewardV;
  if (Array.isArray(r)) {
    uidV = r[0];
    targetV = r[1];
    needV = r[2];
    progV = r[3];
    statusV = r[4];
    rewardV = r[5];
  } else {
    uidV = r.uid ?? r.id ?? r.k ?? r.key;
    targetV = r.target ?? r.name ?? r.title ?? r.t;
    needV = r.need ?? r.goal ?? r.n;
    progV = r.prog ?? r.progress ?? r.v ?? r.p;
    statusV = r.status ?? r.st ?? r.s;
    rewardV = r.rewardText ?? r.reward ?? r.rw ?? r.rt ?? r.r;
  }
  const uid = shortKey(uidV);
  if (!uid) return null;
  const target = clip(targetV, TEXT_MAX);
  if (!target) return null;
  const needRaw = finiteNumber(needV);
  if (needRaw == null || !Number.isInteger(needRaw) || !(needRaw > 0)) return null;
  const need = needRaw;
  const progRaw = finiteNumber(progV);
  const prog = progRaw == null ? 0 : Math.max(0, Math.min(need, Math.trunc(progRaw)));
  const status = statusOf(statusV);
  if (!status) return null;
  return { uid, target, need, prog, status, rewardText: clip(rewardV, TEXT_MAX) };
}

// Adapter: supports the frozen global shape { d, c: [[uid, target, need, prog, status, rewardText]] }
// and a per-player { d, p: { [playerId]: row | rows | { d, c } } } shape. Numeric status codes
// 0..3 map to active/done/claimed/expired; alternate string names map through STATUS_ALIAS.
function readContract(state, f) {
  const raw = f && typeof f === 'object' ? f[F] : null;
  if (!raw || typeof raw !== 'object') return { day: '', rows: [] };
  // Merged P2-F daily-contract half currently publishes the server contract shape
  // { day, title, rules: [{id, kind, value}] } rather than snapshot rows; project rules
  // defensively into read-only active rows if that shape is ever supplied as a fragment.
  if (!Array.isArray(raw.c) && !Array.isArray(raw.p) && Array.isArray(raw.rules)) {
    const day = shortKey(raw.day);
    const rows = [];
    for (const rule of raw.rules) {
      if (rows.length >= MAX_ROWS) break;
      if (!rule || typeof rule !== 'object') continue;
      const uid = shortKey(rule.id);
      if (!uid) continue;
      const target = clip(rule.kind + ' ' + (rule.value == null ? '' : rule.value), TEXT_MAX);
      if (!target) continue;
      rows.push({ uid, target, need: 1, prog: 0, status: 'active', rewardText: clip(raw.title || 'Daily contract', TEXT_MAX) });
    }
    return day && rows.length ? { day, rows } : { day: '', rows: [] };
  }
  const id = state && state.id != null ? String(state.id) : '';
  let dayV = raw.d ?? raw.day ?? raw.dayKey;
  let listV = raw.c ?? raw.rows ?? raw.contracts;
  if (Array.isArray(raw.p)) {
    if (listV == null) listV = raw.p;
  } else if (raw.p && typeof raw.p === 'object') {
    const mine = id && Object.prototype.hasOwnProperty.call(raw.p, id) ? raw.p[id] : null;
    if (mine != null) {
      if (Array.isArray(mine)) {
        listV = mine.length && typeof mine[0] === 'object' ? mine : [mine];
      } else if (typeof mine === 'object') {
        dayV = dayV ?? mine.d ?? mine.day;
        if (mine.c != null || mine.rows != null) listV = mine.c ?? mine.rows;
        else listV = [mine];
      }
    } else if (listV == null && (raw.p.c != null || raw.p.rows != null)) {
      listV = raw.p.c ?? raw.p.rows;
    }
  }
  const day = shortKey(dayV);
  if (!day || !Array.isArray(listV)) return { day: '', rows: [] };
  const rows = [];
  for (const item of listV) {
    if (rows.length >= MAX_ROWS) break;
    const row = normalizeRow(item);
    if (row) rows.push(row);
  }
  return { day, rows };
}

function resetClaim() {
  UI.sentAt = -Infinity;
  UI.sentUid = '';
  UI.sentSig = '';
}

export function onSnapshot(state, f) {
  const parsed = readContract(state, f);
  const t = finiteNumber(state?.snap?.t);
  const prevDay = UI.day;
  const prevT = UI.t;
  if (parsed.day !== prevDay || (t != null && prevT != null && t < prevT)) resetClaim();
  UI.day = parsed.day;
  UI.rows = parsed.rows;
  UI.t = t;
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || state.replay === true || state.menu === true || state.attract === true || !UI.rows.length) return;
  if (typeof ctx.fillText !== 'function') return;
  const row = UI.rows.find(r => r.status === 'done') || UI.rows.find(r => r.status === 'active');
  if (!row) return;
  const ready = row.status === 'done';
  const label = row.target + ' ' + row.prog + '/' + row.need + (ready ? ' READY' : '');
  const W = finiteNumber(state.W) || finiteNumber(ctx.canvas?.width) || 0;
  const H = finiteNumber(state.H) || finiteNumber(ctx.canvas?.height) || 0;
  const margin = 10;
  const x = margin;
  const y = H > 0 ? Math.max(margin + 6, H - margin - 8) : 24;
  const textW = label.length * 7 + 10;
  const w = W > margin * 2 ? Math.min(textW, W - margin * 2) : textW;
  try {
    if (typeof ctx.save === 'function') ctx.save();
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.scrim;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(x - 4, y - 9, Math.max(0, w + 8), 18);
    ctx.strokeStyle = ready ? COLORS.gold : COLORS.trim;
    ctx.lineWidth = 1;
    if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x - 4, y - 9, Math.max(0, w + 8), 18);
    ctx.fillStyle = ready ? COLORS.gold : COLORS.paper;
    ctx.fillText(label, x + 2, y);
  } finally {
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}

function nowMs(state) {
  const n = finiteNumber(state?.now);
  if (n != null) return n;
  const t = finiteNumber(UI.t);
  return t != null ? t : 0;
}

function canSend(state) {
  if (!state || state.inGame !== true || typeof state.send !== 'function') return false;
  if (state.menu === true || state.replay === true || state.attract === true) return false;
  if (state.spectating === true || state.spectate === true || state.spec === true || state.spectator === true) return false;
  return true;
}

function rowsSig(day, rows) {
  let sig = day;
  for (const r of rows) {
    sig += '\u001f' + r.uid + '\u001e' + r.target + '\u001e' + r.need + '\u001e' + r.prog + '\u001e' + r.status + '\u001e' + r.rewardText;
  }
  return sig;
}

function isCooling(state, uid) {
  if (!UI.sentUid || UI.sentUid !== uid) return false;
  if (UI.sentSig !== rowsSig(UI.day, UI.rows)) return false;
  const now = nowMs(state);
  if (Number.isFinite(UI.sentAt) && now - UI.sentAt >= CLAIM_COOLDOWN_MS) return false;
  return true;
}

function tryClaim(state, uid) {
  if (!canSend(state)) return false;
  let row = null;
  for (const r of UI.rows) {
    if (r.uid === uid) {
      row = r;
      break;
    }
  }
  if (!row || row.status !== 'done') return false;
  if (isCooling(state, uid)) return false;
  const prevUid = UI.sentUid;
  const prevAt = UI.sentAt;
  const prevSig = UI.sentSig;
  UI.sentUid = uid;
  UI.sentAt = nowMs(state);
  UI.sentSig = rowsSig(UI.day, UI.rows);
  try {
    state.send({ f: F, op: 'claim', uid });
    return true;
  } catch {
    UI.sentUid = prevUid;
    UI.sentAt = prevAt;
    UI.sentSig = prevSig;
    return false;
  }
}

function detach(el) {
  if (!el) return;
  try {
    if (el.parentNode && typeof el.parentNode.removeChild === 'function') el.parentNode.removeChild(el);
    else if (typeof el.remove === 'function') el.remove();
  } catch {}
}

function clearPanel(doc) {
  const el = UI.el;
  UI.el = null;
  UI.lastSig = '';
  if (el) {
    detach(el);
    return;
  }
  if (!doc) return;
  try {
    if (typeof doc.getElementById === 'function') detach(doc.getElementById('feat-daily-contract'));
  } catch {}
}

function setStyle(el, css) {
  if (el && el.style) {
    try {
      el.style.cssText = css;
    } catch {}
  }
}

function setAttr(el, name, value) {
  if (!el) return;
  try {
    if (typeof el.setAttribute === 'function') el.setAttribute(name, value);
    else el[name] = value;
  } catch {}
}

function makeSpan(doc, text, css) {
  const el = doc.createElement('span');
  el.textContent = text;
  setStyle(el, css);
  return el;
}

export function panel(state) {
  const doc = typeof document !== 'undefined' && document ? document : null;
  if (!doc || !state) return null;
  UI.state = state;
  if (state.menu === true || state.replay === true || state.attract === true || !UI.rows.length) {
    clearPanel(doc);
    return null;
  }
  let hud = null;
  try {
    hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  } catch {}
  if (!hud || typeof doc.createElement !== 'function') return null;

  let el = UI.el;
  if (!el) {
    try {
      el = typeof doc.getElementById === 'function' ? doc.getElementById('feat-daily-contract') : null;
    } catch {}
    if (!el) el = doc.createElement('div');
  }
  if (!el) return null;
  if (typeof el.appendChild !== 'function') return null;

  const base = rowsSig(UI.day, UI.rows);
  let pending = '';
  for (const r of UI.rows) {
    if (r.status === 'done' && isCooling(state, r.uid)) pending += r.uid + ';';
  }
  const sig = base + '\u001d' + (canSend(state) ? '1' : '0') + '\u001d' + pending;
  if (UI.el === el && UI.lastSig === sig && el.parentNode === hud) return el;

  el.id = 'feat-daily-contract';
  el.className = 'feat-daily-contract';
  setAttr(el, 'data-feat', F);
  setStyle(
    el,
    'display:flex;flex-direction:column;gap:4px;padding:6px;background:' +
      COLORS.surface +
      ';color:' +
      COLORS.ink +
      ';border:1px solid ' +
      COLORS.trim +
      ';font-size:11px;line-height:1.35;max-height:220px;overflow:auto;',
  );
  el.textContent = '';

  const header = doc.createElement('div');
  header.textContent = 'Daily Contract' + (UI.day ? ' \u00b7 ' + UI.day : '');
  setStyle(header, 'font-weight:bold;color:' + COLORS.ink + ';');
  el.appendChild(header);

  for (const r of UI.rows) {
    const rowEl = doc.createElement('div');
    rowEl.className = 'feat-daily-contract-row';
    setAttr(rowEl, 'data-uid', r.uid);
    setStyle(rowEl, 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:2px 0;border-top:1px solid ' + COLORS.sunken + ';');
    rowEl.appendChild(makeSpan(doc, r.target, 'font-weight:bold;color:' + COLORS.ink + ';'));
    rowEl.appendChild(makeSpan(doc, r.prog + '/' + r.need, 'color:' + COLORS.muted + ';'));
    rowEl.appendChild(makeSpan(doc, STATUS_LABEL[r.status] || r.status, 'color:' + (STATUS_COLOR[r.status] || COLORS.inkSoft) + ';'));
    rowEl.appendChild(makeSpan(doc, r.rewardText, 'color:' + COLORS.amberInk + ';'));

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Claim';
    btn.className = 'feat-daily-contract-claim';
    setAttr(btn, 'data-uid', r.uid);
    const enabled = r.status === 'done' && canSend(state);
    btn.disabled = !enabled;
    setStyle(
      btn,
      'padding:1px 6px;font:inherit;font-size:11px;background:' +
        COLORS.gold +
        ';color:' +
        COLORS.ink +
        ';border:1px solid ' +
        COLORS.trim +
        ';cursor:' +
        (enabled ? 'pointer' : 'not-allowed') +
        ';opacity:' +
        (enabled ? '1' : '0.55') +
        ';',
    );
    btn.onclick = () => {
      tryClaim(UI.state, r.uid);
    };
    rowEl.appendChild(btn);
    el.appendChild(rowEl);
  }

  if (el.parentNode !== hud) {
    try {
      hud.appendChild(el);
    } catch {
      return null;
    }
  }
  UI.el = el;
  UI.lastSig = sig;
  return el;
}

export default { id: F, on: true, onSnapshot, drawHud, panel };
