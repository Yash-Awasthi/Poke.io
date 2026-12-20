// Client half of arena-radio: emote bubbles above actors and a docked station tuner.

import { COLORS } from '../tokens.js';
import { FX_TOKENS } from '../fx-theme.js';
import { EMOTES, STATIONS } from '../../../shared/radio.js';

function firstString(v, depth = 0) {
  if (typeof v === 'string') return v;
  if (!v || typeof v !== 'object' || depth > 2) return null;
  for (const x of Object.values(v)) {
    const s = firstString(x, depth + 1);
    if (s) return s;
  }
  return null;
}

function findToken(names) {
  for (const set of [COLORS, FX_TOKENS]) {
    if (!set || typeof set !== 'object') continue;
    for (const name of names) {
      if (!Object.hasOwn(set, name)) continue;
      const s = firstString(set[name]);
      if (s) return s;
    }
  }
  return null;
}

const ALL_COLORS = [];
for (const set of [COLORS, FX_TOKENS]) {
  if (!set || typeof set !== 'object') continue;
  for (const v of Object.values(set)) {
    const s = firstString(v);
    if (s) ALL_COLORS.push(s);
  }
}

const C = {
  fill: findToken(['paper', 'surface', 'cream', 'bg', 'card']) || ALL_COLORS[0] || '',
  ink: findToken(['ink', 'inkSoft', 'text', 'fg', 'outline']) || ALL_COLORS[1] || ALL_COLORS[0] || '',
  glyph: findToken(['gold', 'accent', 'sun', 'amber', 'warn', 'ember', 'orb', 'coral']) || ALL_COLORS[2] || ALL_COLORS[0] || '',
};

let root = null;
let refs = null;
let hudRef = null;
let liveState = null;

function fragOf(state) {
  return state?.f?.['arena-radio'] || null;
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.menu || state.replay) return;
  const f = fragOf(state);
  if (!f || !Array.isArray(f.e) || f.e.length === 0) return;
  const pRows = Array.isArray(state.snap?.p) ? state.snap.p : [];
  const byId = new Map();
  for (const row of pRows) if (row && row.id != null) byId.set(String(row.id), row);
  const now = Number.isFinite(Number(state.now)) ? Number(state.now) : 0;
  let n = 0;
  for (const item of f.e) {
    if (!Array.isArray(item)) continue;
    const [id, code] = item;
    const row = byId.get(String(id));
    if (!row || !Number.isInteger(code) || code < 0 || code >= EMOTES.length) continue;
    const x = Number(row.x);
    const y = Number(row.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const rad = Number(row.r) > 0 ? Number(row.r) : 12;
    const bob = Math.sin(now / 240 + n) * 2;
    const bx = x;
    const by = y - rad - 15 + bob;
    n++;
    if (typeof ctx.save === 'function') ctx.save();
    if (typeof ctx.beginPath === 'function') ctx.beginPath();
    if (typeof ctx.arc === 'function') ctx.arc(bx, by, 9, 0, Math.PI * 2);
    ctx.fillStyle = C.fill;
    if (typeof ctx.fill === 'function') ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.ink;
    if (typeof ctx.stroke === 'function') ctx.stroke();
    ctx.fillStyle = C.glyph;
    ctx.font = '11px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (typeof ctx.fillText === 'function') ctx.fillText(EMOTES[code], bx, by + 0.5);
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}

function send(state, msg) {
  if (state && typeof state.send === 'function') {
    try {
      state.send(msg);
    } catch {
      // Ignore transport failures from a stale panel click.
    }
  }
}

function make(tag, css, text) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (css) {
    if (!el.style || typeof el.style !== 'object') el.style = {};
    el.style.cssText = css;
  }
  return el;
}

function on(el, fn) {
  if (typeof el.addEventListener === 'function') el.addEventListener('click', fn);
  else el.onclick = fn;
}

function syncPanel(state, frag) {
  liveState = state;
  const id = state?.id != null ? String(state.id) : null;
  const map = frag && frag.p && typeof frag.p === 'object' ? frag.p : null;
  let entry = map && id != null ? map[id] : null;
  if (!Array.isArray(entry) && map) {
    const keys = Object.keys(map).sort();
    if (keys.length) entry = map[keys[0]];
  }
  const station = Array.isArray(entry) && (entry[0] === 1 || entry[0] === 'arena') ? 1 : 0;
  const raw = Array.isArray(entry) && typeof entry[1] === 'string' ? entry[1] : '';
  refs.stationIndex = station;
  refs.stationEl.textContent = STATIONS[station].n;
  refs.line.textContent = raw ? raw.slice(0, 84) : 'No bulletin yet.';
}

function buildPanel(hud) {
  root = make(
    'div',
    'display:flex;flex-direction:column;gap:4px;padding:6px 8px;background:var(--pk-surface);color:var(--pk-ink);border:1px solid var(--pk-ink-soft);border-radius:6px;font:11px "Press Start 2P",monospace;max-width:260px;',
  );
  root.id = 'feat-arena-radio';
  const head = make('div', 'color:var(--pk-muted);', 'Arena Radio');
  const stationEl = make('div', 'color:var(--pk-ink);font-weight:bold;', '');
  const line = make('div', 'color:var(--pk-ink-soft);line-height:1.4;', '');
  const row = make('div', 'display:flex;gap:4px;flex-wrap:wrap;');
  const css = 'background:var(--pk-paper);color:var(--pk-ink);border:1px solid var(--pk-ink-soft);border-radius:4px;padding:2px 6px;cursor:pointer;font:inherit;';
  const tune = make('button', css, 'Tune');
  const next = make('button', css, 'Next');
  const mute = make('button', css, 'Mute');
  for (const btn of [tune, next, mute]) {
    btn.type = 'button';
    row.appendChild(btn);
  }
  on(tune, () => send(liveState, { f: 'arena-radio', op: 'tune', st: refs && refs.stationIndex === 1 ? 0 : 1 }));
  on(next, () => send(liveState, { f: 'arena-radio', op: 'next' }));
  on(mute, () => send(liveState, { f: 'arena-radio', op: 'mute' }));
  root.appendChild(head);
  root.appendChild(stationEl);
  root.appendChild(line);
  root.appendChild(row);
  hud.appendChild(root);
  refs = { stationEl, line, stationIndex: 0 };
  hudRef = hud;
}

function panel(state) {
  if (!state || state.menu || state.replay || typeof document === 'undefined') return null;
  const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  if (!hud || typeof hud.appendChild !== 'function') return null;
  if (!root || hudRef !== hud) buildPanel(hud);
  syncPanel(state, fragOf(state));
  return root;
}

function onSnapshot(state) {
  if (!state || state.menu || state.replay) return;
  if (root && refs) syncPanel(state, fragOf(state));
}

export default { id: 'arena-radio', on: true, onSnapshot, drawWorld, panel };
