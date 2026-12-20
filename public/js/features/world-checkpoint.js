// world-checkpoint client: World Checkpoint dock panel with three slot rows.
import { COLORS } from '../tokens.js';

const SLOTS = 3;
const THROTTLE_MS = 400;
let live = null;
let root = null;
let rootSig = '';
let last = { key: '', sig: '', t: -1e9 };
let rows = [];

const okInt = v => typeof v === 'number' && Number.isFinite(v) && Math.floor(v) === v;
const canSend = state => !!(state && state.inGame && typeof state.send === 'function' && !state.replay && !state.menu);

function clock() {
  try {
    return typeof performance !== 'undefined' && performance && typeof performance.now === 'function' ? performance.now() : 0;
  } catch {
    return 0;
  }
}

function read(state) {
  const slots = [];
  for (let i = 0; i < SLOTS; i++) slots.push({ present: false, time10: 0, n: 0, sig: 0 });
  const f = state && typeof state === 'object' && state.f && typeof state.f === 'object' ? state.f['world-checkpoint'] : null;
  if (!f || typeof f !== 'object') return { slots, sig: '' };
  let mask = 0;
  const times = [0, 0, 0];
  const id = state?.id;
  const prow = f.p && typeof f.p === 'object' && id !== undefined ? f.p[String(id)] : null;
  if (Array.isArray(prow) && prow.length === 4 && okInt(prow[0])) {
    mask = prow[0] & 7;
    for (let i = 0; i < SLOTS; i++) if (okInt(prow[i + 1]) && prow[i + 1] >= 0) times[i] = prow[i + 1];
  }
  const rowsIn = Array.isArray(f.s) ? f.s : [];
  for (const row of rowsIn) {
    if (!Array.isArray(row) || row.length !== 4) continue;
    const slot = row[0];
    const time10 = row[1];
    const n = row[2];
    const sig = row[3];
    if (!okInt(slot) || slot < 0 || slot >= SLOTS) continue;
    if (!okInt(time10) || time10 < 0 || !okInt(n) || n < 0 || !okInt(sig)) continue;
    slots[slot] = { present: true, time10, n, sig };
  }
  for (let i = 0; i < SLOTS; i++) if (mask & (1 << i) && !slots[i].present) slots[i] = { present: true, time10: times[i], n: 0, sig: 0 };
  return { slots, sig: JSON.stringify(slots.map(s => [s.present ? 1 : 0, s.time10, s.n, s.sig])) };
}

function sendOp(op, slot) {
  try {
    const state = live;
    if (!canSend(state) || !okInt(slot) || slot < 0 || slot >= SLOTS) return false;
    if (op !== 'save' && op !== 'load' && op !== 'clear') return false;
    const view = read(state);
    if ((op === 'load' || op === 'clear') && !view.slots[slot].present) return false;
    const key = op + ':' + slot;
    const t = clock();
    if (last.key === key && last.sig === view.sig && t - last.t < THROTTLE_MS) return false;
    last = { key, sig: view.sig, t };
    state.send({ f: 'world-checkpoint', op, slot });
    return true;
  } catch {
    return false;
  }
}

function ensureRoot() {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const find = typeof document.getElementById === 'function' ? id => document.getElementById(id) : () => null;
  if (root && find('feat-world-checkpoint') === root) return root;
  const hud = find('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;
  const el = document.createElement('div');
  if (!el) return null;
  el.id = 'feat-world-checkpoint';
  if (el.style) Object.assign(el.style, { color: COLORS.ink, background: COLORS.paper, border: '1px solid ' + COLORS.rule, padding: '6px', font: 'inherit' });
  const title = document.createElement('div');
  title.textContent = 'World Checkpoint';
  if (title.style) Object.assign(title.style, { color: COLORS.ink, fontWeight: 'bold', marginBottom: '4px' });
  el.appendChild(title);
  rows = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    const row = document.createElement('div');
    if (row.style) Object.assign(row.style, { display: 'flex', gap: '4px', alignItems: 'center', color: COLORS.inkSoft });
    const text = document.createElement('span');
    text.textContent = `Slot ${slot + 1}: Empty`;
    if (text.style) Object.assign(text.style, { flex: '1', color: COLORS.inkSoft });
    row.appendChild(text);
    const buttons = {};
    for (const op of ['save', 'load', 'clear']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = op === 'save' ? 'Save' : op === 'load' ? 'Load' : 'Clear';
      if (b.style) Object.assign(b.style, { color: COLORS.ink, background: COLORS.surface, border: '1px solid ' + COLORS.rule, cursor: 'pointer' });
      b.onclick = () => sendOp(op, slot);
      row.appendChild(b);
      buttons[op] = b;
    }
    el.appendChild(row);
    rows.push({ text, buttons });
  }
  hud.appendChild(el);
  root = el;
  rootSig = '';
  return root;
}

function update(view, state) {
  const can = canSend(state);
  const sig = (can ? '1' : '0') + '|' + view.sig;
  if (sig === rootSig) return;
  rootSig = sig;
  for (let slot = 0; slot < SLOTS; slot++) {
    const ref = rows[slot];
    const row = view.slots[slot];
    if (!ref) continue;
    if (ref.text) ref.text.textContent = row.present ? `Slot ${slot + 1}: ${(row.time10 / 10).toFixed(1)}s / ${row.n} players / ${row.sig}` : `Slot ${slot + 1}: Empty`;
    if (ref.buttons) {
      if (ref.buttons.save) ref.buttons.save.disabled = !can;
      if (ref.buttons.load) ref.buttons.load.disabled = !can || !row.present;
      if (ref.buttons.clear) ref.buttons.clear.disabled = !can || !row.present;
    }
  }
}

function onSnapshot(state) {
  try {
    if (state) live = state;
  } catch {}
}

function panel(state) {
  try {
    if (state) live = state;
    const s = state || live;
    const el = ensureRoot();
    if (!el) return null;
    update(read(s || {}), s || {});
    return el;
  } catch {
    return null;
  }
}

export default { id: 'world-checkpoint', on: true, onSnapshot, panel };
