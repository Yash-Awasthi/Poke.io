import { COLORS } from '../tokens.js';

const ID = 'team-relay';
const TEAM_NAMES = Object.freeze({ red: 'Red', blue: 'Blue' });
const HUD_Y = 44, BAR_H = 16, BAR_GAP = 6, MAX_BAR_W = 460;
const MAX_PIPS = 5, PIP_R = 2.5, PIP_STEP = 10;
const FLASH_MS = 1600, MIN_W = 300, MIN_H = 180, DEFAULT_TH = 12;
const RULE_LINE =
  'Team battle only: KO +2, orb +1, site +2; at 12 points every living human on the team heals 12% HP, gains +1 bond and an EXP orb.';
const IDLE_LINE = 'Team Relay: play a Team battle to fill the relay.';
const CSS = [
  '#feat-team-relay{position:fixed;left:var(--pk-sp-4);bottom:96px;max-width:280px;pointer-events:auto;z-index:45;box-sizing:border-box;display:flex;flex-direction:column;gap:var(--pk-sp-2);padding:var(--pk-sp-3);background:var(--pk-surface);color:var(--pk-paper);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);box-shadow:var(--pk-shadow-lip);font:600 12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif}',
  '#feat-team-relay .feat-relay-head{display:flex;justify-content:flex-end;gap:var(--pk-sp-2)}',
  '#feat-team-relay .feat-relay-body{display:flex;flex-direction:column;gap:var(--pk-sp-1)}',
  '#feat-team-relay .feat-relay-title,#feat-team-relay .feat-relay-line{margin:0;color:var(--pk-paper);overflow-wrap:anywhere}',
  '#feat-team-relay .feat-relay-title{font-weight:700}',
  '#feat-team-relay [hidden]{display:none!important}',
  '#feat-team-relay .feat-relay-toggle,#feat-team-relay #feat-relay-inspect{align-self:flex-start;cursor:pointer;background:var(--pk-paper);color:var(--pk-ink);border:var(--pk-bw-2) solid var(--pk-trim);border-radius:var(--pk-r-md);padding:var(--pk-sp-1) var(--pk-sp-2);font:inherit}',
  '#feat-team-relay .feat-relay-head .feat-relay-toggle{align-self:auto}',
  '#feat-team-relay #feat-relay-inspect:disabled{cursor:default;opacity:.6}',
  '@media (prefers-reduced-motion: reduce){#feat-team-relay,#feat-team-relay *{transition:none!important;animation:none!important}}',
].join('\n');

const UI = {
  has: false,
  r: [0, 0, 0, 0],
  n: [0, 0, 0, 0],
  th: DEFAULT_TH,
  localTeam: null,
  lastRedSurges: 0,
  lastBlueSurges: 0,
  flashTeam: null,
  flashAt: -1e9,
  open: true,
  els: null,
  sig: '',
  lastState: null,
};
function toCount(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}
function toThreshold(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(1, Math.min(999, Math.floor(n))) : DEFAULT_TH;
}
function toQuad(v) {
  const src = Array.isArray(v) ? v : null;
  return [
    toCount(src ? src[0] : 0),
    toCount(src ? src[1] : 0),
    toCount(src ? src[2] : 0),
    toCount(src ? src[3] : 0),
  ];
}
function toTeam(team) {
  return team === 'red' || team === 'blue' ? team : null;
}
function clamp01(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}
function resetFragment() {
  UI.has = false;
  UI.r = [0, 0, 0, 0];
  UI.n = [0, 0, 0, 0];
  UI.th = DEFAULT_TH;
  UI.localTeam = null;
  UI.lastRedSurges = 0;
  UI.lastBlueSurges = 0;
  UI.flashTeam = null;
  UI.flashAt = -1e9;
}
function pickFlashTeam(dRed, dBlue, localTeam) {
  const roseRed = dRed > 0;
  const roseBlue = dBlue > 0;
  if (!roseRed && !roseBlue) return null;
  if (roseRed && roseBlue) {
    if (dRed > dBlue) return 'red';
    if (dBlue > dRed) return 'blue';
    return localTeam || 'red';
  }
  return roseRed ? 'red' : 'blue';
}
export function onSnapshot(state, f) {
  try {
    const bag = f && typeof f === 'object' ? f : state && state.f;
    const src = bag && typeof bag === 'object' ? bag[ID] : null;
    if (!src || typeof src !== 'object') {
      resetFragment();
      return;
    }
    const nowRaw = Number(state && state.now);
    const now = Number.isFinite(nowRaw) ? nowRaw : 0;
    const r = toQuad(src.r);
    const n = toQuad(src.n);
    const th = toThreshold(src.th);
    const localTeam = toTeam(state && state.me ? state.me.team : null);
    const redSurges = r[1];
    const blueSurges = r[3];
    const flash = pickFlashTeam(redSurges - UI.lastRedSurges, blueSurges - UI.lastBlueSurges, localTeam);
    if (flash) {
      UI.flashTeam = flash;
      UI.flashAt = now;
    }
    UI.r = r;
    UI.n = n;
    UI.th = th;
    UI.localTeam = localTeam;
    UI.lastRedSurges = redSurges;
    UI.lastBlueSurges = blueSurges;
    UI.has = true;
  } catch {
    resetFragment();
  }
}
function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}
function textWidth(ctx, text) {
  try {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width)) return m.width;
    }
  } catch {
    /* fall through to estimate */
  }
  return String(text).length * 6.5;
}
function drawBar(ctx, x, y, w, h, frac, fill, label, local, side) {
  roundRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = COLORS.toastBg;
  ctx.fill();
  const border = 2;
  const innerW = Math.max(0, w - border * 2);
  const innerH = Math.max(0, h - border * 2);
  const fw = Math.round(innerW * frac);
  if (fw > 0) {
    ctx.fillStyle = fill;
    const fx = side === 'blue' ? x + border + innerW - fw : x + border;
    ctx.fillRect(fx, y + border, fw, innerH);
  }
  roundRect(ctx, x, y, w, h, 4);
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.trim;
  ctx.stroke();
  if (local) {
    roundRect(ctx, x - 3.5, y - 3.5, w + 7, h + 7, 6);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.gold;
    ctx.stroke();
  }
  ctx.font = 'bold 11px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillStyle = COLORS.paper;
  const tw = textWidth(ctx, label);
  if (tw <= w - 12) {
    ctx.textBaseline = 'middle';
    ctx.textAlign = side === 'blue' ? 'right' : 'left';
    const tx = side === 'blue' ? x + w - 6 : x + 6;
    ctx.fillText(label, tx, y + h / 2 + 0.5);
  } else {
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = side === 'blue' ? 'right' : 'left';
    const tx = side === 'blue' ? x + w - 30 : x + 30;
    ctx.fillText(label, tx, y - 4);
  }
  if (local) {
    ctx.fillStyle = COLORS.gold;
    ctx.font = 'bold 10px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = side === 'blue' ? 'right' : 'left';
    const tx = side === 'blue' ? x + w - 2 : x + 2;
    ctx.fillText('YOU', tx, y - 4);
  }
}
function drawPips(ctx, x, y, surges) {
  const filled = Math.min(surges, MAX_PIPS);
  for (let i = 0; i < MAX_PIPS; i++) {
    ctx.beginPath();
    ctx.arc(x + i * PIP_STEP + PIP_R, y, PIP_R, 0, Math.PI * 2);
    ctx.fillStyle = i < filled ? COLORS.gold : COLORS.muted;
    ctx.fill();
  }
  if (surges > MAX_PIPS) {
    ctx.font = 'bold 10px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillStyle = COLORS.gold;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`+${surges - MAX_PIPS}`, x + MAX_PIPS * PIP_STEP + 2, y);
  }
}
function reducedMotion() {
  try {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      if (root && root.dataset && root.dataset.motion === 'reduce') return true;
    }
    if (typeof matchMedia === 'function') {
      const mq = matchMedia('(prefers-reduced-motion: reduce)');
      if (mq && mq.matches) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}
function drawSurgeBanner(ctx, W, by, state) {
  const nowRaw = Number(state.now);
  const now = Number.isFinite(nowRaw) ? nowRaw : 0;
  const age = now - UI.flashAt;
  if (!UI.flashTeam || age >= FLASH_MS) return;
  const clampedAge = age < 0 ? 0 : age;
  const reduce = reducedMotion();
  const alpha = reduce ? 1 : clamp01(1 - clampedAge / FLASH_MS);
  if (alpha <= 0) return;
  const team = UI.flashTeam === 'red' ? 'red' : 'blue';
  const text = team === 'red' ? 'RED SURGE!' : 'BLUE SURGE!';
  const y = by + BAR_H / 2 + 1;
  ctx.globalAlpha = alpha;
  ctx.font = 'bold 16px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(text, W / 2, y);
  ctx.fillStyle = team === 'red' ? COLORS.red : COLORS.blue;
  ctx.fillText(text, W / 2, y);
  ctx.globalAlpha = 1;
}
export function drawHud(ctx, state) {
  if (!ctx || !state || !UI.has || state.id == null || !state.snap) return;
  const cw = ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
  const ch = ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
  const W = Number.isFinite(state.W) ? state.W : cw;
  const H = Number.isFinite(state.H) ? state.H : ch;
  if (W < MIN_W || H < MIN_H) return;
  if (typeof ctx.save !== 'function') return;
  ctx.save();
  try {
    const bw = Math.min(MAX_BAR_W, W - 32);
    const half = (bw - BAR_GAP) / 2;
    const bx = Math.round((W - bw) / 2);
    const by = HUD_Y;
    const redX = bx;
    const blueX = bx + half + BAR_GAP;
    const th = UI.th > 0 ? UI.th : DEFAULT_TH;
    const redFrac = clamp01(UI.r[0] / th);
    const blueFrac = clamp01(UI.r[2] / th);
    const redLabel = `RED ${UI.r[0]}/${th}`;
    const blueLabel = `BLUE ${UI.r[2]}/${th}`;
    drawBar(ctx, redX, by, half, BAR_H, redFrac, COLORS.red, redLabel, UI.localTeam === 'red', 'red');
    drawBar(ctx, blueX, by, half, BAR_H, blueFrac, COLORS.blue, blueLabel, UI.localTeam === 'blue', 'blue');
    const pipY = by + BAR_H + 11;
    drawPips(ctx, redX + 2, pipY, UI.r[1]);
    drawPips(ctx, blueX + 2, pipY, UI.r[3]);
    drawSurgeBanner(ctx, W, by, state);
  } finally {
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}
function canInspect(state) {
  return !!(state && typeof state.send === 'function' && state.me && !state.me.dead && state.id != null);
}
function makeLine(doc, cls, text) {
  const el = doc.createElement('div');
  el.className = cls;
  el.textContent = text;
  return el;
}
function ensureDom() {
  if (typeof document === 'undefined') return null;
  const doc = document;
  if (!doc || typeof doc.createElement !== 'function') return null;
  if (UI.els && UI.els.root && UI.els.root.isConnected !== false) return UI.els;
  let style = typeof doc.getElementById === 'function' ? doc.getElementById('feat-team-relay-css') : null;
  if (!style) {
    style = doc.createElement('style');
    style.id = 'feat-team-relay-css';
    style.textContent = CSS;
    const styleHost = doc.head || doc.documentElement || doc.body;
    if (styleHost && typeof styleHost.appendChild === 'function') styleHost.appendChild(style);
  }
  let root = typeof doc.getElementById === 'function' ? doc.getElementById('feat-team-relay') : null;
  if (!root) {
    root = doc.createElement('div');
    root.id = 'feat-team-relay';
    root.setAttribute('aria-live', 'polite');
    const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(root);
  }
  root.textContent = '';
  const head = doc.createElement('div');
  head.className = 'feat-relay-head';
  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = 'btn small feat-relay-toggle';
  toggle.textContent = UI.open ? 'Hide' : 'Show';
  toggle.addEventListener('click', () => {
    UI.open = !UI.open;
    UI.sig = '';
    panel(UI.lastState);
  });
  head.appendChild(toggle);
  const body = doc.createElement('div');
  body.className = 'feat-relay-body';
  const title = makeLine(doc, 'feat-relay-title', 'Team Relay');
  const red = makeLine(doc, 'feat-relay-line feat-relay-red', '');
  const blue = makeLine(doc, 'feat-relay-line feat-relay-blue', '');
  const team = makeLine(doc, 'feat-relay-line feat-relay-team', '');
  const rule = makeLine(doc, 'feat-relay-line feat-relay-rule', RULE_LINE);
  const idle = makeLine(doc, 'feat-relay-line feat-relay-idle', IDLE_LINE);
  const inspect = doc.createElement('button');
  inspect.type = 'button';
  inspect.id = 'feat-relay-inspect';
  inspect.className = 'btn small';
  inspect.textContent = 'Inspect';
  inspect.addEventListener('click', () => {
    const st = UI.lastState;
    if (!canInspect(st)) return;
    try {
      st.send({ f: ID, op: 'inspect' });
    } catch {
      /* ignore */
    }
  });
  body.appendChild(title);
  body.appendChild(red);
  body.appendChild(blue);
  body.appendChild(team);
  body.appendChild(rule);
  body.appendChild(idle);
  body.appendChild(inspect);
  root.appendChild(head);
  root.appendChild(body);
  UI.els = { root, toggle, body, title, red, blue, team, rule, idle, inspect };
  UI.sig = '';
  return UI.els;
}
export function panel(state) {
  UI.lastState = state;
  try {
    if (typeof document === 'undefined') return;
    const els = ensureDom();
    if (!els) return;
    const enabled = canInspect(state);
    const open = UI.open;
    const sig = `${UI.has ? 1 : 0}|${UI.r.join(',')}|${UI.n.join(',')}|${UI.th}|${UI.localTeam || ''}|${open ? 1 : 0}|${enabled ? 1 : 0}`;
    if (sig === UI.sig) return;
    UI.sig = sig;
    els.toggle.textContent = open ? 'Hide' : 'Show';
    if (typeof els.toggle.setAttribute === 'function') els.toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    els.body.hidden = !open;
    const th = UI.th;
    const r = UI.r;
    const n = UI.n;
    els.red.textContent = `Red ${r[0]}/${th} - ${r[1]} surges - ${n[0]} members (${n[1]} alive)`;
    els.blue.textContent = `Blue ${r[2]}/${th} - ${r[3]} surges - ${n[2]} members (${n[3]} alive)`;
    els.team.textContent = `Your team: ${UI.localTeam ? TEAM_NAMES[UI.localTeam] : 'none'}`;
    els.rule.textContent = RULE_LINE;
    els.idle.textContent = IDLE_LINE;
    els.red.hidden = !UI.has;
    els.blue.hidden = !UI.has;
    els.team.hidden = !UI.has;
    els.rule.hidden = !UI.has;
    els.idle.hidden = UI.has;
    els.inspect.disabled = !enabled;
  } catch {
    /* tolerate missing DOM or state */
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
