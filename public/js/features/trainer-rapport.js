// Client tier pips and dock panel for trainer rapport.
import { COLORS, rgba } from '../tokens.js';
import { WANDERERS } from '/shared/trainers.js';

const TIER_NAMES = ['Wary', 'Curious', 'Friendly', 'Trusted', 'Sworn'];
const PIP_N = 5;
const PIP_SIZE = 4;
const PIP_GAP = 2;
const RANGE = 240;
const OP_GAP = 300;
const MAX_ENT = 8;
const MAX_ROWS = 6;
const EMPTY_PIP = rgba(COLORS.ink, 0.35);

const UI = { rows: [], ents: new Map(), root: null, hud: null, sig: '' };
const THROTTLE = new WeakMap();
const keyOf = (region, idx) => `${region}|${idx}`;
const nameFor = idx => WANDERERS[idx]?.n || 'Wanderer';
const stepName = tier => TIER_NAMES[Math.max(0, Math.min(4, tier | 0))] || 'Wary';

export function parseRows(state) {
  const frag = state?.f?.['trainer-rapport'];
  const raw = frag?.p?.[String(state?.id)];
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const r of raw) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const [region, idx, score, tier, wins] = r;
    if (!Number.isInteger(region) || region < 0) continue;
    if (!Number.isInteger(idx) || idx < 0 || idx >= WANDERERS.length) continue;
    if (!Number.isInteger(score) || score < 0 || score > 100) continue;
    if (!Number.isInteger(tier) || tier < 0 || tier > 4) continue;
    if (!Number.isInteger(wins) || wins < 0 || wins > 99) continue;
    rows.push({ region, idx, score, tier, wins, name: nameFor(idx) });
  }
  rows.sort((a, b) => b.score - a.score || a.region - b.region || a.idx - b.idx);
  return rows.slice(0, MAX_ROWS);
}

export function nearestWanderer(state, region, idx) {
  const p = state?.snap?.p;
  if (!Array.isArray(p)) return null;
  for (const e of p) {
    const np = e?.np;
    if (!Array.isArray(np) || np[0] !== 3 || np[1] !== region || np[2] !== idx) continue;
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.id)) continue;
    return { id: e.id, x: e.x, y: e.y, name: nameFor(idx) };
  }
  return null;
}

function localPos(state) {
  const m = state?.me;
  if (m && Number.isFinite(m.x) && Number.isFinite(m.y)) return { x: m.x, y: m.y };
  const p = state?.snap?.p;
  if (Array.isArray(p)) {
    for (const e of p) {
      if (e && e.id === state?.id && Number.isFinite(e.x) && Number.isFinite(e.y)) return { x: e.x, y: e.y };
    }
  }
  return null;
}

export function onSnapshot(state, f) {
  let rows = parseRows(state);
  if (!rows.length && f && typeof f === 'object' && f !== state?.f && f['trainer-rapport']) {
    rows = parseRows({ id: state?.id, f });
  }
  UI.rows = rows;
  UI.ents = new Map();
  for (const r of rows) {
    const near = nearestWanderer(state, r.region, r.idx);
    if (near) UI.ents.set(keyOf(r.region, r.idx), near);
  }
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || !state || state.menu || state.replay || !state.inGame) return;
  const P = state.snap?.p;
  if (!Array.isArray(P)) return;
  let drawn = 0;
  for (const r of UI.rows) {
    if (drawn >= MAX_ENT) break;
    try {
      let e = null;
      for (const en of P) {
        if (!en || en.d || !Array.isArray(en.np)) continue;
        if (en.np[0] !== 3 || en.np[1] !== r.region || en.np[2] !== r.idx) continue;
        if (!Number.isFinite(en.x) || !Number.isFinite(en.y)) continue;
        e = en;
        break;
      }
      if (!e) continue;
      drawn++;
      const x0 = e.x - 14;
      const y0 = e.y - 34;
      const filled = Math.max(0, Math.min(PIP_N, r.tier | 0));
      for (let i = 0; i < PIP_N; i++) {
        const px = x0 + i * (PIP_SIZE + PIP_GAP);
        ctx.fillStyle = COLORS.trim;
        ctx.fillRect(px - 1, y0 - 1, PIP_SIZE + 2, PIP_SIZE + 2);
        ctx.fillStyle = i < filled ? COLORS.gold : EMPTY_PIP;
        ctx.fillRect(px, y0, PIP_SIZE, PIP_SIZE);
      }
    } catch {}
  }
}

function nearestInfo(state) {
  const pos = localPos(state);
  if (!pos || !UI.rows.length) return null;
  let best = null;
  let bd = Infinity;
  for (const r of UI.rows) {
    const ent = UI.ents.get(keyOf(r.region, r.idx));
    if (!ent || !Number.isFinite(ent.x) || !Number.isFinite(ent.y)) continue;
    const d = Math.hypot(ent.x - pos.x, ent.y - pos.y);
    if (d < bd) {
      bd = d;
      best = ent;
    }
  }
  return best ? { ent: best, inRange: bd <= RANGE } : null;
}

function effectHint(tier) {
  const out = [];
  if (tier >= 1) out.push('hint line');
  if (tier >= 2) out.push('gift x1.5');
  if (tier >= 3) out.push('+4 EXP on rematch');
  if (tier >= 4) out.push('spar bond');
  return out.length ? out.join(' · ') : 'no bonus yet';
}

function clearEl(el) {
  if (typeof el.replaceChildren === 'function') {
    el.replaceChildren();
    return;
  }
  if (Array.isArray(el.children)) el.children.length = 0;
  else if (typeof el.removeChild === 'function') {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
  el.textContent = '';
}

function make(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls !== undefined) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function append(parent, child) {
  if (child && typeof parent.appendChild === 'function') parent.appendChild(child);
  return child;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  if (typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  if (!state || typeof state !== 'object') return null;
  if (state.menu || state.replay) {
    if (UI.root && typeof UI.root === 'object') {
      UI.root.hidden = true;
      if (UI.root.style) UI.root.style.display = 'none';
    }
    UI.sig = '';
    return null;
  }
  const hud = doc.getElementById('hud');
  if (!hud) return null;
  let root = UI.root;
  if (!root || UI.hud !== hud) {
    root = doc.getElementById('feat-trainer-rapport');
    if (!root) {
      root = doc.createElement('div');
      root.id = 'feat-trainer-rapport';
      root.className = 'feat-panel';
      if (typeof hud.appendChild === 'function') hud.appendChild(root);
    }
    UI.root = root;
    UI.hud = hud;
    UI.sig = '';
  }
  root.hidden = false;
  if (root.style) root.style.display = '';
  const nearInfo = nearestInfo(state);
  const near = nearInfo?.ent || null;
  const inRange = !!nearInfo?.inRange;
  const rowsSig = UI.rows.map(r => `${r.region},${r.idx},${r.score},${r.tier},${r.wins}`).join(';');
  const nearSig = near ? `${near.id}:${inRange ? 1 : 0}` : '-';
  const sig = `${state.id}|${rowsSig}|${nearSig}|${state.inGame}|${!!state.menu}|${!!state.replay}`;
  if (UI.sig === sig) return root;
  UI.sig = sig;
  clearEl(root);
  append(root, make(doc, 'div', 'feat-trainer-rapport-head', 'Trainer Rapport'));
  if (!UI.rows.length) {
    append(root, make(doc, 'div', 'feat-trainer-rapport-hint', 'Win rematches, gift or step back near wandering trainers to build rapport.'));
    return root;
  }
  for (const r of UI.rows) {
    const tier = Math.max(0, Math.min(4, r.tier | 0));
    const rowEl = make(doc, 'div', 'feat-trainer-rapport-row');
    append(rowEl, make(doc, 'span', 'feat-trainer-rapport-name', `${r.name} — ${stepName(tier)} (${r.score}/100)`));
    const pips = make(doc, 'span', 'feat-trainer-rapport-pips');
    for (let i = 0; i < PIP_N; i++) {
      append(pips, make(doc, 'span', i < tier ? 'tr-pip tr-pip-on' : 'tr-pip tr-pip-off', i < tier ? '●' : '○'));
    }
    append(rowEl, pips);
    append(rowEl, make(doc, 'span', 'feat-trainer-rapport-effect', effectHint(tier)));
    append(root, rowEl);
  }
  append(root, make(doc, 'div', 'feat-trainer-rapport-legend', 'Curious+ hint line · Friendly+ gift x1.5 · Trusted+ +4 EXP on rematch · Sworn spar bond'));
  if (!inRange || !near) {
    append(root, make(doc, 'div', 'feat-trainer-rapport-out', 'Out of range'));
    return root;
  }
  const canSend = state.inGame !== false && !state.replay && !state.menu && typeof state.send === 'function' && Number.isFinite(near.id);
  const actions = make(doc, 'div', 'feat-trainer-rapport-actions');
  for (const [op, label] of [
    ['gift', 'Gift'],
    ['decline', 'Decline'],
    ['hail', 'Hail'],
    ['spar', 'Spar'],
  ]) {
    const btn = make(doc, 'button', 'feat-trainer-rapport-btn', label);
    btn.type = 'button';
    btn.disabled = !canSend;
    const fire = () => {
      if (!(state.inGame !== false && !state.replay && !state.menu && typeof state.send === 'function' && Number.isFinite(near.id))) return;
      const now = Number.isFinite(state.now) ? state.now : 0;
      let seen = THROTTLE.get(state);
      if (!seen) {
        seen = new Map();
        THROTTLE.set(state, seen);
      }
      const last = seen.get(op);
      if (last !== undefined && now - last < OP_GAP) return;
      seen.set(op, now);
      state.send({ f: 'trainer-rapport', op, id: near.id });
    };
    btn.onclick = fire;
    if (typeof btn.addEventListener === 'function') btn.addEventListener('click', fire);
    append(actions, btn);
  }
  append(root, actions);
  return root;
}

export default { id: 'trainer-rapport', on: true, onSnapshot, drawWorld, panel };
