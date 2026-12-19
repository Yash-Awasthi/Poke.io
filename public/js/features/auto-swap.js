// Auto-swap client feature: world ring, top-centre HUD strip and control panel for the shared auto-swap fragment.
import { COLORS } from '../tokens.js';

const ID = 'auto-swap';
const TITLE = 'Auto Swap';
const RULE = 'At under 35% HP your healthiest living bench partner steps in automatically (existing 1.5 s swap cooldown).';
const IDLE = 'Auto Swap: play with a 2+ partner party to watch your active HP.';
const BTN_ON = 'Disable auto-swap';
const BTN_OFF = 'Enable auto-swap';
const BTN_OFF_DEAD = 'Auto-swap';
const BADGE_ON = 'AUTO ON';
const BADGE_OFF = 'AUTO OFF';
const FLASH = 'AUTO SWAP';
const NO_ROW = 'No auto-swap data yet (play with a 2+ partner party).';
const LOW_PCT = 35;
const FLASH_MS = 1200;
const MAX_ROWS = 16;
const MAX_BOTS = 9999;
const HUD_Y = 166;
const HUD_H = 24;
const CSS_ID = 'feat-auto-swap-css';
const ROOT_ID = 'feat-auto-swap';
const FONT = "'Press Start 2P', 'Courier New', monospace";
const FONT_HUD = `10px ${FONT}`;
const FONT_HUD_SM = `8px ${FONT}`;
const FONT_WORLD = `11px ${FONT}`;
const CSS = [
  `#${ROOT_ID} { position: fixed; left: 8px; bottom: 240px; max-width: 280px; pointer-events: auto; z-index: 45; box-sizing: border-box; padding: var(--pk-sp-4); background: var(--pk-surface); color: var(--pk-ink); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); box-shadow: var(--pk-shadow-lip); }`,
  `#${ROOT_ID} .as-head { display: flex; align-items: center; justify-content: space-between; gap: var(--pk-sp-3); margin: 0 0 var(--pk-sp-3) 0; }`,
  `#${ROOT_ID} .as-title { font-weight: 700; color: var(--pk-ink); }`,
  `#${ROOT_ID} .as-mini { cursor: pointer; font: inherit; padding: var(--pk-sp-1) var(--pk-sp-3); background: var(--pk-paper); color: var(--pk-ink); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); }`,
  `#${ROOT_ID} .as-line { margin: 0 0 var(--pk-sp-2) 0; color: var(--pk-ink); }`,
  `#${ROOT_ID} .as-rule { margin: 0 0 var(--pk-sp-3) 0; color: var(--pk-ink); opacity: 0.8; }`,
  `#${ROOT_ID} #feat-autoswap-toggle { width: 100%; cursor: pointer; }`,
  `#${ROOT_ID} #feat-autoswap-toggle[disabled] { opacity: 0.55; cursor: not-allowed; }`,
].join('\n');

// UI singleton: fragment-derived display state, flash timestamp, cached DOM refs and last signature.
const UI = {
  open: true, has: false, my: null, bots: 0,
  lastId: null, lastSwaps: 0, flashAt: -Infinity,
  dom: null, sig: '', lastState: null,
};

function clampPct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

function clampBots(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_BOTS, Math.floor(n))) : 0;
}

function nowOf(state) {
  return state && Number.isFinite(state.now) ? state.now : 0;
}

function reducedMotion() {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      const ds = document.documentElement.dataset;
      if (ds && ds.motion === 'reduce') return true;
    }
  } catch {}
  try {
    if (typeof globalThis.matchMedia === 'function') {
      const mq = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq && mq.matches) return true;
    }
  } catch {}
  return false;
}

function inDuel(state) {
  const me = state && state.me;
  return !!me && (!!me.duel || me.mode === 'duel');
}

function localRow(state, id) {
  const P = state && state.snap && state.snap.p;
  if (!P || typeof P[Symbol.iterator] !== 'function') return null;
  for (const r of P) if (r && r.id === id) return r;
  return null;
}

function fallbackPct(state, id) {
  const row = localRow(state, id);
  if (row && Number.isFinite(row.mh) && row.mh > 0 && Number.isFinite(row.hp)) return clampPct((row.hp / row.mh) * 100);
  const party = state && state.me && Array.isArray(state.me.party) ? state.me.party : null;
  if (party) {
    for (const m of party) {
      if (m && !m.fainted && Number.isFinite(m.mh) && m.mh > 0 && Number.isFinite(m.hp)) return clampPct((m.hp / m.mh) * 100);
    }
  }
  return 0;
}

function flashActive(state) {
  const t = nowOf(state) - UI.flashAt;
  return t >= 0 && t < FLASH_MS;
}

function flashFade(state, motion) {
  if (!flashActive(state)) return 0;
  if (!motion) return 1;
  return Math.max(0, 1 - (nowOf(state) - UI.flashAt) / FLASH_MS);
}

export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    const id = state.id == null ? null : state.id;
    const now = nowOf(state);
    if (id !== UI.lastId) {
      UI.lastId = id;
      UI.lastSwaps = 0;
      UI.flashAt = -Infinity;
    }
    const map = state.f && typeof state.f === 'object' ? state.f : (f && typeof f === 'object' ? f : null);
    const frag = map ? map[ID] : null;
    const ok = !!(frag && typeof frag === 'object');
    UI.has = ok;
    if (!ok) {
      UI.my = null;
      UI.bots = 0;
      UI.lastSwaps = 0;
      UI.flashAt = -Infinity;
      return;
    }
    UI.bots = clampBots(frag.b);
    let my = null;
    const rows = Array.isArray(frag.r) ? frag.r : null;
    if (rows && id != null) {
      const limit = Math.min(rows.length, MAX_ROWS);
      for (let i = 0; i < limit; i++) {
        const row = rows[i];
        if (!Array.isArray(row) || row.length < 4) continue;
        if (row[0] !== id) continue;
        const swapsRaw = Number(row[2]);
        const swaps = Number.isFinite(swapsRaw) ? Math.max(0, swapsRaw | 0) : 0;
        const pctRaw = Number(row[3]);
        const pct = Number.isFinite(pctRaw) ? clampPct(pctRaw) : fallbackPct(state, id);
        my = { on: row[1] === 1 || row[1] === true, swaps, pct };
        break;
      }
    }
    UI.my = my;
    if (my) {
      if (my.swaps > UI.lastSwaps) UI.flashAt = now;
      UI.lastSwaps = my.swaps;
    } else {
      UI.lastSwaps = 0;
    }
  } catch {}
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap?.p || !UI.my || !UI.my.on || !state.me || state.me.dead) return;
  if (inDuel(state)) return;
  try {
    const row = localRow(state, state.id);
    if (!row || row.d === 1 || !Number.isFinite(row.x) || !Number.isFinite(row.y)) return;
    const baseR = (Number.isFinite(row.r) && row.r > 0 ? row.r : 20) + 10;
    const low = UI.my.pct < LOW_PCT;
    const now = nowOf(state);
    const motion = !reducedMotion();
    const pulse = motion ? 0.5 + 0.5 * Math.sin(now / 260) : 0;
    const rad = baseR + (motion ? pulse * 2 : 0);
    const alpha = motion ? 0.62 + pulse * 0.26 : 0.75;
    ctx.save();
    try {
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 5]);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = low ? COLORS.amber : COLORS.green;
      ctx.lineWidth = 2;
      if (typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function') {
        ctx.beginPath();
        ctx.arc(row.x, row.y, rad, 0, Math.PI * 2);
        if (typeof ctx.stroke === 'function') ctx.stroke();
      }
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

      // Two small swap chevrons floating above the ring.
      if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
        const gy = row.y - rad - 10;
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = COLORS.paper;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(row.x - 5, gy + 4);
        ctx.lineTo(row.x, gy);
        ctx.lineTo(row.x + 5, gy + 4);
        ctx.moveTo(row.x - 5, gy + 10);
        ctx.lineTo(row.x, gy + 6);
        ctx.lineTo(row.x + 5, gy + 10);
        if (typeof ctx.stroke === 'function') ctx.stroke();
      }

      const fade = flashFade(state, motion);
      if (fade > 0 && typeof ctx.fillText === 'function') {
        ctx.globalAlpha = fade;
        ctx.fillStyle = COLORS.gold;
        ctx.font = FONT_WORLD;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(FLASH, row.x, row.y - rad - 16);
      }
    } finally {
      ctx.restore();
    }
  } catch {}
}

function measure(ctx, text) {
  try {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width) && m.width > 0) return m.width;
    }
  } catch {}
  return String(text).length * 6;
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.my) return;
  if (state.me.dead || inDuel(state)) return;
  try {
    const cw = ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
    const ch = ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
    const W = Number.isFinite(state.W) ? state.W : cw;
    const H = Number.isFinite(state.H) ? state.H : ch;
    if (W < 260 || H < 160) return;

    const on = !!UI.my.on;
    const tag = on ? BADGE_ON : BADGE_OFF;
    const main = on ? `${tag} ${UI.my.swaps} swap(s) - HP ${UI.my.pct}%` : `${tag} - HP ${UI.my.pct}%`;
    const dim = UI.bots > 0 ? ` - bots ${UI.bots}` : '';
    const w = Math.min(300, W - 28);
    const h = HUD_H;
    const x = Math.round((W - w) / 2);
    const y = HUD_Y;
    const motion = !reducedMotion();

    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.toastBg;
      if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = COLORS.trim;
      ctx.lineWidth = 1;
      if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x, y, w, h);

      ctx.textBaseline = 'middle';
      let font = FONT_HUD;
      ctx.font = font;
      let mw = measure(ctx, main);
      let dw = dim ? measure(ctx, dim) : 0;
      if (mw + dw > w - 10) {
        font = FONT_HUD_SM;
        ctx.font = font;
        mw = measure(ctx, main);
        dw = dim ? measure(ctx, dim) : 0;
      }
      const total = mw + dw;
      const startX = Math.round(W / 2 - total / 2);
      const ty = y + Math.round(h / 2) + 1;
      ctx.textAlign = 'left';
      ctx.fillStyle = on ? (UI.my.pct < LOW_PCT ? COLORS.gold : COLORS.green) : COLORS.paper;
      if (typeof ctx.fillText === 'function') {
        ctx.fillText(main, startX, ty);
        if (dim) {
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = COLORS.muted;
          ctx.fillText(dim, startX + mw, ty);
          ctx.globalAlpha = 1;
        }
      }

      const fade = flashFade(state, motion);
      if (fade > 0 && typeof ctx.fillText === 'function') {
        ctx.globalAlpha = fade;
        ctx.fillStyle = COLORS.gold;
        ctx.font = FONT_HUD;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(FLASH, Math.round(W / 2), y + h + 6);
      }
    } finally {
      ctx.restore();
    }
  } catch {}
}

function makeEl(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function buildDom() {
  if (typeof document === 'undefined') return null;
  try {
    if (!document.getElementById(CSS_ID)) {
      const style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = CSS;
      const head = document.head || document.body || document.documentElement;
      if (head) head.appendChild(style);
    }
    const host = document.getElementById('hud') || document.body || document.documentElement;
    if (!host) return null;

    const root = makeEl('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-live', 'polite');

    const head = makeEl('div', 'as-head');
    const title = makeEl('span', 'as-title', TITLE);
    const hide = makeEl('button', 'as-mini', 'Hide');
    hide.type = 'button';
    hide.id = 'feat-autoswap-hide';
    hide.setAttribute('aria-expanded', 'true');
    head.appendChild(title);
    head.appendChild(hide);

    const body = makeEl('div', 'as-body');
    const status = makeEl('p', 'as-line', IDLE);
    const bots = makeEl('p', 'as-line as-bots', 'Bots swapped: 0');
    const rule = makeEl('p', 'as-rule', RULE);
    const toggle = makeEl('button', 'btn small', BTN_OFF);
    toggle.type = 'button';
    toggle.id = 'feat-autoswap-toggle';
    body.appendChild(status);
    body.appendChild(bots);
    body.appendChild(rule);
    body.appendChild(toggle);

    root.appendChild(head);
    root.appendChild(body);
    host.appendChild(root);

    hide.addEventListener('click', () => {
      UI.open = !UI.open;
      UI.sig = '';
      panel(UI.lastState);
    });
    toggle.addEventListener('click', () => {
      const st = UI.lastState;
      if (!canToggle(st)) return;
      try {
        st.send({ f: ID, op: 'toggle' });
      } catch {}
    });

    UI.dom = { root, head, title, hide, body, status, bots, rule, toggle };
    UI.sig = '';
    return UI.dom;
  } catch {
    return null;
  }
}

function canToggle(state) {
  if (!state || typeof state !== 'object') return false;
  if (typeof state.send !== 'function') return false;
  if (state.id == null) return false;
  const me = state.me;
  if (!me || me.dead) return false;
  if (me.mode === 'br') return false;
  if (inDuel(state)) return false;
  return true;
}

function statusText(state) {
  const spectating = !state || state.id == null;
  if (spectating || !UI.has) return IDLE;
  if (UI.my) return `Active HP ${UI.my.pct}% - ${UI.my.swaps} swap(s) this session${UI.my.on ? ' - ON' : ' - OFF'}`;
  return NO_ROW;
}

function signature(state, enabled) {
  const my = UI.my;
  return [
    UI.has ? 1 : 0,
    state && state.id != null ? String(state.id) : '',
    my ? `${my.on ? 1 : 0},${my.swaps},${my.pct}` : '-',
    UI.bots,
    UI.open ? 1 : 0,
    enabled ? 1 : 0,
  ].join('|');
}

export function panel(state) {
  try {
    UI.lastState = state && typeof state === 'object' ? state : null;
    const dom = UI.dom || buildDom();
    if (!dom) return;
    const enabled = canToggle(UI.lastState);
    const sig = signature(UI.lastState, enabled);
    if (sig === UI.sig) return;
    UI.sig = sig;

    const on = !!(UI.my && UI.my.on);
    const gone = !UI.lastState || UI.lastState.id == null || !UI.lastState.me || !!UI.lastState.me.dead;
    const label = on ? BTN_ON : (gone ? BTN_OFF_DEAD : BTN_OFF);
    const status = statusText(UI.lastState);

    if (dom.status.textContent !== status) dom.status.textContent = status;
    const botsText = `Bots swapped: ${UI.bots}`;
    if (dom.bots.textContent !== botsText) dom.bots.textContent = botsText;
    if (dom.toggle.textContent !== label) dom.toggle.textContent = label;
    dom.toggle.disabled = !enabled;
    dom.toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    dom.body.style.display = UI.open ? '' : 'none';
    const hideLabel = UI.open ? 'Hide' : 'Show';
    if (dom.hide.textContent !== hideLabel) dom.hide.textContent = hideLabel;
    dom.hide.setAttribute('aria-expanded', UI.open ? 'true' : 'false');
  } catch {}
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
