// Client half of action-oracle: disables illegal move/dodge controls with plain reasons and
// sends only the existing slot-cast cast and emerald-controls dodge ops. Reads snapshot state only.
import { sanitizeInput, actionKinds } from '../../../shared/features/action-oracle.js';
import { COLORS } from '../tokens.js';

const ID = 'action-oracle';
const PANEL_ID = 'feat-action-oracle';
const SLOTS = 4;
const TRANSPORT_KEYS = ['q', 'n', 'e'];

function probeLimits() {
  try {
    const lo = sanitizeInput({ ix: 0, iy: 0, aim: -1e9 });
    const hi = sanitizeInput({ ix: 0, iy: 0, aim: 1e9 });
    if (lo && lo.ok !== false && hi && hi.ok !== false && Number.isFinite(lo.aim) && Number.isFinite(hi.aim)) {
      return { aimMin: lo.aim, aimMax: hi.aim };
    }
  } catch (_) {}
  return { aimMin: -7, aimMax: 7 };
}

const LIMITS = probeLimits();

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function localId(state) {
  if (!isObj(state)) return null;
  const id = state.id;
  if (id === null || id === undefined || id === '') return null;
  return String(id);
}

function fragmentRaw(state, feature) {
  if (!isObj(state) || !isObj(state.f)) return null;
  const src = state.f[feature];
  if (!isObj(src) || !isObj(src.p)) return null;
  const id = localId(state);
  return id === null ? null : src.p[id];
}

function validSlotRow(raw) {
  if (!isObj(raw) || !Array.isArray(raw.cd) || !Array.isArray(raw.mv)) return null;
  if (raw.cd.length !== SLOTS || raw.mv.length !== SLOTS) return null;
  for (let i = 0; i < SLOTS; i++) {
    if (typeof raw.cd[i] !== 'number' || !Number.isFinite(raw.cd[i])) return null;
    if (typeof raw.mv[i] !== 'string') return null;
  }
  return raw;
}

function validEmeraldRow(raw) {
  if (!Array.isArray(raw) || raw.length !== SLOTS) return null;
  for (let i = 0; i < SLOTS; i++) {
    if (typeof raw[i] !== 'number' || !Number.isFinite(raw[i])) return null;
  }
  return raw;
}

function snapshotRow(state) {
  if (!isObj(state) || !isObj(state.snap) || !isObj(state.snap.p)) return null;
  const id = localId(state);
  if (id === null) return null;
  const row = state.snap.p[id];
  return isObj(row) ? row : null;
}

function makeResult(ok, slots, dodge, aim, why) {
  return Object.freeze({
    ok,
    slots: Object.freeze(slots.map(s => Object.freeze(s))),
    dodge: Object.freeze(dodge),
    aim: Object.freeze(aim),
    why,
  });
}

function allIllegal(reason, mvAt) {
  const list = [];
  for (let i = 0; i < SLOTS; i++) list.push({ slot: i, mv: mvAt(i), legal: false, reason });
  return { list, dodge: { legal: false, reason }, aim: { legal: false, reason } };
}

export function slotReason(row, nm, cd) {
  if (typeof nm !== 'string' || nm.trim() === '') return 'No move in this slot.';
  if (typeof cd === 'number' && Number.isFinite(cd) && cd > 0) return 'Cooling down (' + Math.ceil(cd) + 's).';
  if (isObj(row) && row.rl === 1) return 'Rolling.';
  return '';
}

function dodgeReasonFrom(row, emerald) {
  if (!emerald) return 'Waiting for dodge data.';
  const [dodgeReady, charge, holding, cooldown] = emerald;
  if (dodgeReady === 0 || cooldown > 0) {
    return 'Dodge cooling down (' + Math.max(1, Math.ceil(cooldown)) + 's).';
  }
  if (isObj(row) && row.rl === 1) return 'Already rolling.';
  if (holding === 1 || charge > 0) return 'Busy aiming.';
  return '';
}

export function dodgeReason(state) {
  if (!isObj(state)) return 'Not playing.';
  if (state.replay || state.spectating) return 'Watching only.';
  if (state.menu || !state.inGame) return 'Not playing.';
  const row = localId(state) === null ? null : snapshotRow(state);
  if (!row) return 'Eliminated.';
  if (row.d === 1 || state.inDeath) return 'Respawning.';
  return dodgeReasonFrom(row, validEmeraldRow(fragmentRaw(state, 'emerald-controls')));
}

export function oracleState(state) {
  const slotRow = validSlotRow(fragmentRaw(state, 'slot-cast'));
  const mvAt = i => (slotRow ? slotRow.mv[i] : '');
  let blocked = '';
  if (!isObj(state)) blocked = 'Not playing.';
  else if (state.replay || state.spectating) blocked = 'Watching only.';
  else if (state.menu || !state.inGame) blocked = 'Not playing.';
  else {
    const row = localId(state) === null ? null : snapshotRow(state);
    if (!row) blocked = 'Eliminated.';
    else if (row.d === 1 || state.inDeath) blocked = 'Respawning.';
  }
  if (blocked) {
    const all = allIllegal(blocked, mvAt);
    return makeResult(false, all.list, all.dodge, all.aim, blocked);
  }
  const row = snapshotRow(state);
  const slots = [];
  for (let i = 0; i < SLOTS; i++) {
    let reason;
    if (!slotRow) reason = 'Waiting for move data.';
    else reason = slotReason(row, slotRow.mv[i], slotRow.cd[i]);
    slots.push({ slot: i, mv: mvAt(i), legal: reason === '', reason });
  }
  const dr = dodgeReasonFrom(row, validEmeraldRow(fragmentRaw(state, 'emerald-controls')));
  const dodge = { legal: dr === '', reason: dr };
  const aim = { legal: true, reason: '' };
  let why = '';
  for (const s of slots)
    if (!s.legal) {
      why = s.reason;
      break;
    }
  if (!why && !dodge.legal) why = dodge.reason;
  if (!why && !aim.legal) why = aim.reason;
  return makeResult(true, slots, dodge, aim, why);
}

export function oracleSummary(state) {
  const res = oracleState(state);
  let ready = 0;
  for (const s of res.slots) if (s.legal) ready++;
  let first = '';
  for (const s of res.slots)
    if (!s.legal) {
      first = s.reason;
      break;
    }
  if (!first && !res.dodge.legal) first = res.dodge.reason;
  return Object.freeze({ ready, total: SLOTS, first, label: 'Slots ready ' + ready + '/' + SLOTS });
}

function reject(reason) {
  return { ok: false, reason };
}

export function canSendOracle(state, msg) {
  try {
    if (!isObj(msg)) return reject('Invalid action.');
    if (typeof msg.t === 'string' && actionKinds.includes(msg.t)) return reject('Raw input is not an oracle action.');
    const probeIn = { ix: 0, iy: 0, aim: 0 };
    for (const k of TRANSPORT_KEYS) if (msg[k] !== undefined) probeIn[k] = msg[k];
    const playerId = isObj(state) ? state.id : undefined;
    const probe = sanitizeInput(probeIn, { playerId });
    if (!probe || probe.ok === false) return reject('Invalid action transport.');
    const raw = oracleState(state);
    if (msg.f === 'slot-cast' && msg.op === 'cast') {
      if (!Number.isInteger(msg.slot) || msg.slot < 0 || msg.slot >= SLOTS) return reject('Bad move slot.');
      if (!Number.isFinite(msg.aim) || msg.aim < LIMITS.aimMin || msg.aim > LIMITS.aimMax) return reject('Bad aim.');
      if (!raw.ok) return reject(raw.why || 'Not available.');
      const slot = raw.slots[msg.slot];
      if (!slot || !slot.legal) return reject(slot ? slot.reason : 'Bad move slot.');
      const out = { f: 'slot-cast', op: 'cast', slot: msg.slot, aim: msg.aim };
      for (const k of TRANSPORT_KEYS) if (probe[k] !== undefined) out[k] = probe[k];
      return { ok: true, msg: out };
    }
    if (msg.f === 'emerald-controls' && msg.op === 'dodge') {
      if (!raw.ok) return reject(raw.why || 'Not available.');
      if (!raw.dodge.legal) return reject(raw.dodge.reason || 'Dodge unavailable.');
      const out = { f: 'emerald-controls', op: 'dodge' };
      for (const k of TRANSPORT_KEYS) if (probe[k] !== undefined) out[k] = probe[k];
      return { ok: true, msg: out };
    }
    return reject('Unknown oracle action.');
  } catch (_) {
    return reject('Invalid action.');
  }
}

export function sendOracle(state, msg) {
  const check = canSendOracle(state, msg);
  if (!check.ok) return check;
  if (!isObj(state) || typeof state.send !== 'function') return reject('Cannot send right now.');
  try {
    state.send(check.msg);
  } catch (_) {
    return reject('Send failed.');
  }
  return check;
}

const UI = { last: null, state: null, doc: null, root: null, nodes: null, sig: '' };

export function onSnapshot(state, f) {
  void f;
  UI.last = oracleState(state);
}

function firstDisabled(res) {
  for (const s of res.slots) if (!s.legal) return s.reason;
  if (!res.dodge.legal) return res.dodge.reason;
  return '';
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx !== 'object') return;
  if (!isObj(state) || state.menu || state.replay || !state.inGame) return;
  const res = UI.last;
  if (!res || !res.ok) return;
  const reason = firstDisabled(res);
  if (!reason) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  let ready = 0;
  for (const s of res.slots) if (s.legal) ready++;
  const c = ctx.canvas || {};
  const w = Number.isFinite(c.width) ? c.width : 640;
  const h = Number.isFinite(c.height) ? c.height : 360;
  const cw = Math.max(96, Math.min(148, Math.floor(w / 2)));
  const ch = 26;
  const x = Math.max(0, Math.min(Math.max(0, w - cw - 4), 6));
  const y = Math.max(0, Math.min(Math.max(0, h - ch - 4), 6));
  if (typeof ctx.save === 'function') ctx.save();
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, cw, ch);
  ctx.fillStyle = COLORS.onDark;
  ctx.font = '8px monospace';
  ctx.fillText('Slots ready ' + ready + '/' + SLOTS, x + 4, y + 10);
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(reason, x + 4, y + 22);
  if (typeof ctx.restore === 'function') ctx.restore();
}

function setButtonLook(btn, legal, reason) {
  btn.disabled = !legal;
  btn.title = legal ? '' : reason;
  if (btn.style && typeof btn.style === 'object') {
    btn.style.color = legal ? COLORS.ink : COLORS.disabledFg;
    btn.style.opacity = legal ? '1' : '0.55';
  }
  if (typeof btn.setAttribute === 'function') {
    btn.setAttribute('aria-disabled', legal ? 'false' : 'true');
    if (!legal && reason) btn.setAttribute('title', reason);
  }
}

function addClick(btn, buildMsg) {
  if (typeof btn.addEventListener !== 'function') return;
  btn.addEventListener('click', () => {
    const state = UI.state;
    sendOracle(state, buildMsg(state));
  });
}

function makePanelDoc(doc, root) {
  const title = doc.createElement('div');
  title.className = 'feat-oracle-title';
  title.textContent = 'Action Oracle';
  root.appendChild(title);
  const row = doc.createElement('div');
  row.className = 'feat-oracle-row';
  root.appendChild(row);
  const btns = [];
  for (let i = 0; i < SLOTS; i++) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    addClick(btn, st => ({
      f: 'slot-cast',
      op: 'cast',
      slot: i,
      aim: st && st.me && Number.isFinite(st.me.a) ? st.me.a : 0,
    }));
    row.appendChild(btn);
    btns.push(btn);
  }
  const dodge = doc.createElement('button');
  dodge.type = 'button';
  dodge.textContent = 'Dodge';
  addClick(dodge, () => ({ f: 'emerald-controls', op: 'dodge' }));
  row.appendChild(dodge);
  btns.push(dodge);
  const why = doc.createElement('div');
  why.className = 'feat-oracle-why';
  root.appendChild(why);
  return { title, row, btns, dodge, why };
}

function ensurePanel(doc, hud) {
  let root = doc.getElementById(PANEL_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = PANEL_ID;
    root.className = 'feat-panel feat-oracle';
    hud.appendChild(root);
  }
  if (root !== UI.root || !UI.nodes || UI.doc !== doc) {
    UI.root = root;
    UI.doc = doc;
    UI.nodes = makePanelDoc(doc, root);
    UI.sig = '';
  }
  return root;
}

function panelSig(state, res) {
  const bits = res.slots.map(s => (s.legal ? '1' : '0')).join('');
  const reasons = res.slots.map(s => s.reason).join(',');
  const dodge = (res.dodge.legal ? '1' : '0') + ':' + res.dodge.reason;
  return [String(state.id), bits, reasons, dodge, state.menu ? '1' : '0', state.replay ? '1' : '0'].join('|');
}

function applyPanel(res) {
  const n = UI.nodes;
  for (let i = 0; i < SLOTS; i++) {
    const s = res.slots[i];
    const btn = n.btns[i];
    btn.textContent = i + 1 + ' ' + (s.mv || '-');
    setButtonLook(btn, s.legal, s.reason);
  }
  setButtonLook(n.dodge, res.dodge.legal, res.dodge.reason);
  n.why.textContent = res.why ? 'Why: ' + res.why : '';
}

export function panel(state) {
  if (!isObj(state) || state.menu || state.replay) return null;
  const doc = typeof globalThis !== 'undefined' ? globalThis.document : undefined;
  if (!doc || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  const hud = doc.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;
  UI.state = state;
  const res = oracleState(state);
  const root = ensurePanel(doc, hud);
  const sig = panelSig(state, res);
  if (sig !== UI.sig) {
    applyPanel(res);
    UI.sig = sig;
  }
  return root;
}

export const id = ID;
export const on = true;
export default { id: ID, on: true, onSnapshot, drawHud, panel };
