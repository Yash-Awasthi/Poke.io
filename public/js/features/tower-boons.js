// Tower boons client: dock panel showing the current floor, available run coins, owned boon
// stacks and three priced offer rows. Reads only state.f; Buy sends the paired purchase op.
import { COLORS } from '../tokens.js';

const FRAG_KEY = 'tower-boons';
const PURSE_KEY = 'coin-purse';
const PANEL_ID = 'feat-tower-boons';
const THROTTLE_MS = 400;
const OFFERS = 3;
const MAX_STACKS = 5;
const KIND_NAMES = ['EXP', 'Heal', 'Orb'];

const UI = {
  el: null,
  summary: null,
  rows: [],
  labels: [],
  buttons: [],
  state: null,
  sig: '',
  lastIx: -1,
  lastSig: '',
  lastAt: 0,
  styled: false,
};

function int(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : d;
}

function fragOf(state, f) {
  if (f && typeof f === 'object' && f[FRAG_KEY] !== undefined) return f[FRAG_KEY];
  if (state && typeof state === 'object' && state.f && typeof state.f === 'object') {
    return state.f[FRAG_KEY];
  }
  return null;
}

function nowMs() {
  if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
    return performance.now();
  }
  return 0;
}

/** Unpack the stored stack triple into [exp, heal, orb], each 0..5. */
export function unpackStacks(packed) {
  const p = Math.max(0, int(packed));
  return [p % 6, Math.floor(p / 6) % 6, Math.floor(p / 36) % 6];
}

/** Read this player's snapshot row: [floor, reserved, bought, packedStacks]. */
export function readRow(state, f) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  const frag = fragOf(state, f);
  const rows = frag && typeof frag === 'object' ? frag.p : null;
  if (!rows || typeof rows !== 'object') return null;
  const raw = rows[String(state.id)];
  if (!Array.isArray(raw)) return null;
  return [Math.max(1, int(raw[0], 1)), Math.max(0, int(raw[1])), Math.max(0, int(raw[2])), Math.max(0, int(raw[3]))];
}

/** Read the shared market offers, validated and sorted by slot. */
export function readOffers(state, f) {
  const frag = fragOf(state, f);
  const raw = frag && typeof frag === 'object' ? frag.o : null;
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const e of raw) {
    if (!Array.isArray(e) || e.length < 4) continue;
    const slot = int(e[0], -1);
    const kindIdx = int(e[1], -1);
    const cost = int(e[2], 0);
    const tier = int(e[3], 0);
    if (slot < 0 || slot >= OFFERS || kindIdx < 0 || kindIdx >= OFFERS) continue;
    if (cost <= 0 || tier < 1 || tier > 3) continue;
    if (out.some(o => o[0] === slot)) continue;
    out.push([slot, kindIdx, cost, tier]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, OFFERS);
}

/** Read the coin-purse snapshot row [coins, banked, earned, spent], read-only. */
export function readPurse(state) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  const f = state.f;
  const frag = f && typeof f === 'object' ? f[PURSE_KEY] : null;
  const rows = frag && typeof frag === 'object' ? frag.p : null;
  if (!rows || typeof rows !== 'object') return null;
  const raw = rows[String(state.id)];
  if (!Array.isArray(raw)) return null;
  return [Math.max(0, int(raw[0])), Math.max(0, int(raw[1])), Math.max(0, int(raw[2])), Math.max(0, int(raw[3]))];
}

/** Coins in the purse, coins reserved by this market, and what is left to spend. */
export function coinState(state, f) {
  const row = readRow(state, f);
  const purse = readPurse(state);
  const coins = purse ? purse[0] : 0;
  const reserved = row ? row[1] : 0;
  return { coins, reserved, available: Math.max(0, coins - reserved) };
}

/** True when a Buy click for slot ix may be sent from this client state. */
export function canBuy(state, ix, f) {
  if (!state || typeof state !== 'object' || state.inGame !== true) return false;
  if (state.replay || state.menu || state.attract) return false;
  if (typeof state.send !== 'function') return false;
  if (!Number.isInteger(ix) || ix < 0 || ix >= OFFERS) return false;
  const row = readRow(state, f);
  if (!row) return false;
  const offer = readOffers(state, f).find(o => o[0] === ix);
  if (!offer) return false;
  const stacks = unpackStacks(row[3]);
  if (stacks[offer[1]] >= MAX_STACKS) return false;
  return coinState(state, f).available >= offer[2];
}

function buySig(state) {
  const row = readRow(state);
  const offers = readOffers(state);
  const cs = coinState(state);
  return [state.id ?? '', row.join(','), cs.coins, cs.available, offers.map(o => o.join(',')).join(';')].join('|');
}

/** Validate locally and send the paired buy op, throttling a repeat of the same slot. */
export function sendBuy(state, ix) {
  if (!Number.isInteger(ix) || ix < 0 || ix >= OFFERS) return false;
  if (!canBuy(state, ix)) return false;
  const sig = buySig(state);
  const now = nowMs();
  if (ix === UI.lastIx && sig === UI.lastSig && now - UI.lastAt < THROTTLE_MS) return false;
  UI.lastIx = ix;
  UI.lastSig = sig;
  UI.lastAt = now;
  state.send({ f: FRAG_KEY, op: 'buy', ix });
  return true;
}

export function onSnapshot(state, f) {
  UI.state = state && typeof state === 'object' ? state : null;
}

function stylePanel(el) {
  el.style.position = 'fixed';
  el.style.right = '12px';
  el.style.bottom = '206px';
  el.style.display = 'flex';
  el.style.flexDirection = 'column';
  el.style.gap = '4px';
  el.style.padding = '6px 8px';
  el.style.maxWidth = '280px';
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.borderRadius = '4px';
  el.style.font = '12px sans-serif';
  el.style.pointerEvents = 'auto';
}

function styleRow(row) {
  row.style.display = 'flex';
  row.style.alignItems = 'center';
  row.style.gap = '6px';
}

function styleButton(btn) {
  btn.style.minHeight = '32px';
  btn.style.padding = '4px 8px';
  btn.style.background = COLORS.surface;
  btn.style.color = COLORS.ink;
  btn.style.border = `2px solid ${COLORS.trim}`;
  btn.style.borderRadius = '4px';
  btn.style.font = '12px sans-serif';
  btn.style.cursor = 'pointer';
}

function mount(doc, state) {
  let el = UI.el;
  if (el && el.isConnected !== false) return el;
  if (typeof doc.getElementById === 'function') {
    const existing = doc.getElementById(PANEL_ID);
    if (existing) {
      UI.el = existing;
      return existing;
    }
  }
  if (typeof doc.createElement !== 'function') return null;
  el = doc.createElement('div');
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    const overlay = state?.overlay !== false && state?.overlay !== 0 && state?.overlay !== '0';
    if (overlay) el.setAttribute('data-feat-overlay', '1');
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Tower Boons');
  }
  if (!UI.styled) {
    stylePanel(el);
    UI.styled = true;
  }
  const summary = doc.createElement('span');
  summary.id = PANEL_ID + '-summary';
  summary.textContent = 'Floor 1';
  el.appendChild(summary);
  UI.summary = summary;
  UI.rows = [];
  UI.labels = [];
  UI.buttons = [];
  for (let slot = 0; slot < OFFERS; slot++) {
    const row = doc.createElement('div');
    row.id = PANEL_ID + '-row-' + slot;
    styleRow(row);
    const label = doc.createElement('span');
    label.id = PANEL_ID + '-label-' + slot;
    label.textContent = '—';
    row.appendChild(label);
    const btn = doc.createElement('button');
    btn.id = PANEL_ID + '-buy-' + slot;
    btn.type = 'button';
    btn.textContent = 'Buy';
    if (typeof btn.setAttribute === 'function') btn.setAttribute('data-ix', String(slot));
    btn.addEventListener('click', ev => {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      sendBuy(UI.state, slot);
    });
    styleButton(btn);
    row.appendChild(btn);
    el.appendChild(row);
    UI.rows.push(row);
    UI.labels.push(label);
    UI.buttons.push(btn);
  }
  const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
  if (host && typeof host.appendChild === 'function') host.appendChild(el);
  UI.el = el;
  return el;
}

function hide(el) {
  if (UI.sig !== 'hidden') UI.sig = 'hidden';
  if (el && el.style && el.style.display !== 'none') el.style.display = 'none';
}

export function panel(state) {
  UI.state = state && typeof state === 'object' ? state : null;
  if (typeof document === 'undefined' || !document) return;
  const s = UI.state;
  const row = s ? readRow(s) : null;
  const offers = s ? readOffers(s) : [];
  const visible = !!(s && row && offers.length > 0 && s.inGame === true && !s.menu && !s.replay && !s.attract);
  if (!visible) {
    if (UI.el) hide(UI.el);
    else UI.sig = 'hidden';
    return;
  }
  const el = mount(document, s);
  if (!el) return;
  if (el.style && el.style.display === 'none') el.style.display = 'flex';
  const cs = coinState(s);
  const stacks = unpackStacks(row[3]);
  const offerSig = offers.map(o => o.join(',')).join(';');
  const sig = [s.id ?? '', row.join(','), cs.coins, cs.available, offerSig].join('|');
  if (sig === UI.sig) return;
  UI.sig = sig;
  if (UI.summary) {
    UI.summary.textContent = `Floor ${row[0]} · Coins ${cs.available}/${cs.coins} · Reserved ${cs.reserved} · ` + `EXP ${stacks[0]} Heal ${stacks[1]} Orb ${stacks[2]}`;
  }
  for (let slot = 0; slot < OFFERS; slot++) {
    const rowEl = UI.rows[slot];
    const label = UI.labels[slot];
    const btn = UI.buttons[slot];
    const offer = offers.find(o => o[0] === slot);
    if (!rowEl || !label || !btn) continue;
    if (!offer) {
      if (rowEl.style) rowEl.style.display = 'none';
      if (btn.disabled !== true) btn.disabled = true;
      continue;
    }
    if (rowEl.style) rowEl.style.display = 'flex';
    const text = `${KIND_NAMES[offer[1]]} T${offer[3]} · ${offer[2]} coins`;
    if (label.textContent !== text) label.textContent = text;
    const ok = canBuy(s, slot);
    if (btn.disabled !== !ok) btn.disabled = !ok;
  }
}

export default {
  id: FRAG_KEY,
  on: true,
  onSnapshot,
  panel,
};
