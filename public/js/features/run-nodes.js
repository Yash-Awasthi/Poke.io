import { COLORS } from '../tokens.js';

const ID = 'run-nodes';
const ROOM_NAMES = Object.freeze(['Skirmish', 'Harvest', 'Explore', 'Duel', 'Boss Rush']);
const ROOM_DESC = Object.freeze(['KO 2 wild Pokemon', 'Pick up 4 orbs', 'Discover 1 exploration site', 'Win 1 catch duel', 'KO 3 wild Pokemon (finale)']);
let ROOM_COLORS = null;
function roomColors() {
  if (!ROOM_COLORS) {
    const c = COLORS || {};
    ROOM_COLORS = [c.amber, c.green, c.info, c.purple, c.red];
  }
  return ROOM_COLORS;
}

const CSS = `
#feat-run-nodes { position: fixed; right: 8px; bottom: 96px; max-width: 280px; min-width: 190px; pointer-events: auto; z-index: 45; box-sizing: border-box; padding: var(--pk-sp-3) var(--pk-sp-4); background: var(--pk-surface); color: var(--pk-paper); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); box-shadow: var(--pk-shadow-lip); font: 600 12px/1.35 system-ui, sans-serif; }
#feat-run-nodes .rn-head { display: flex; align-items: center; justify-content: space-between; gap: var(--pk-sp-3); margin-bottom: var(--pk-sp-2); }
#feat-run-nodes .rn-title { margin: 0; font-size: 13px; color: var(--pk-paper); }
#feat-run-nodes .rn-list { list-style: none; margin: 0 0 var(--pk-sp-2); padding: 0; }
#feat-run-nodes .rn-row { padding: var(--pk-sp-1) 0; border-bottom: 1px solid var(--pk-trim); }
#feat-run-nodes .rn-row:last-child { border-bottom: 0; }
#feat-run-nodes .rn-name { color: var(--pk-paper); font-weight: 700; }
#feat-run-nodes .rn-desc { color: var(--pk-paper); opacity: 0.78; font-weight: 500; }
#feat-run-nodes .rn-status { margin: var(--pk-sp-2) 0; color: var(--pk-paper); }
#feat-run-nodes .rn-btns { display: flex; flex-wrap: wrap; gap: var(--pk-sp-2); }
#feat-run-nodes .rn-btn { pointer-events: auto; min-height: 28px; padding: var(--pk-sp-1) var(--pk-sp-3); font: 700 11px/1.2 system-ui, sans-serif; color: var(--pk-ink); background: var(--pk-paper); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); box-shadow: var(--pk-shadow-lip); cursor: pointer; }
#feat-run-nodes .rn-btn:disabled { opacity: 0.45; cursor: default; }
#feat-run-nodes .rn-toggle { font-size: 11px; }
`.trim();

const UI = {
  my: null,
  last: null,
  lastWins: 0,
  lastFails: 0,
  flash: null,
  flashAt: 0,
  open: true,
  sig: null,
  lastState: null,
  dom: null,
};

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function clampInt(v, lo, hi) {
  if (!finite(v)) return lo;
  const n = Math.trunc(v);
  return n < lo ? lo : n > hi ? hi : n;
}
function clampRoom(v) {
  return finite(v) && v >= 0 && v <= 4 ? Math.trunc(v) : -1;
}

function parseRow(row, id) {
  if (!Array.isArray(row) || row.length < 10) return null;
  for (let i = 0; i < 10; i++) if (!finite(row[i])) return null;
  if (row[0] !== id) return null;
  return {
    flags: Math.max(0, Math.trunc(row[1])),
    depth: clampInt(row[2], 0, 5),
    room: clampInt(row[3], -1, 4),
    offerA: clampInt(row[4], -1, 3),
    offerB: clampInt(row[5], -1, 3),
    have: Math.max(0, Math.trunc(row[6])),
    need: Math.max(0, Math.trunc(row[7])),
    wins: Math.max(0, Math.trunc(row[8])),
    fails: Math.max(0, Math.trunc(row[9])),
  };
}

function signature(m) {
  if (!m) return null;
  return [m.flags, m.depth, m.room, m.offerA, m.offerB, m.have, m.need, m.wins, m.fails].join('|');
}

function reducedMotion() {
  let ds = null;
  try {
    ds = typeof document !== 'undefined' && document && document.documentElement ? document.documentElement.dataset : null;
  } catch (_) {}
  if (ds && ds.motion === 'reduce') return true;
  try {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
  } catch (_) {}
  return false;
}

function onSnapshot(state, f) {
  if (!state) return;
  try {
    const src = f && typeof f === 'object' ? f : state.f && typeof state.f === 'object' ? state.f : null;
    const frag = src ? src[ID] : null;
    const rows = frag && Array.isArray(frag.r) ? frag.r : null;
    let my = null;
    if (rows && state.id != null) {
      for (let i = 0; i < rows.length; i++) {
        const parsed = parseRow(rows[i], state.id);
        if (parsed) {
          my = parsed;
          break;
        }
      }
    }
    const prev = UI.my;
    const now = finite(state.now) ? state.now : 0;
    if (my) {
      if (prev && (prev.depth !== my.depth || prev.room !== my.room || !(prev.flags & 1))) UI.flash = null;
      if (my.wins > UI.lastWins) {
        UI.flash = 'clear';
        UI.flashAt = now;
      }
      if (my.fails > UI.lastFails) {
        UI.flash = 'fail';
        UI.flashAt = now;
      }
      UI.lastWins = my.wins;
      UI.lastFails = my.fails;
    }
    UI.my = my;
    UI.last = my ? signature(my) : null;
  } catch (_) {
    UI.my = null;
    UI.last = null;
  }
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || state.id == null || !state.snap || !state.snap.p || !UI.my || !(UI.my.flags & 1)) return;
  const ps = state.snap.p;
  if (!Array.isArray(ps)) return;
  let row = null;
  for (let i = 0; i < ps.length; i++)
    if (ps[i] && ps[i].id === state.id) {
      row = ps[i];
      break;
    }
  if (!row || row.d === 1 || !finite(row.x) || !finite(row.y)) return;
  const c = COLORS || {};
  const now = finite(state.now) ? state.now : 0;
  try {
    ctx.save();
    try {
      const room = clampRoom(UI.my.room);
      const colors = roomColors();
      const color = (room >= 0 ? colors[room] : c.gold) || c.gold || c.paper;
      const base = (finite(row.r) && row.r > 0 ? row.r : 20) + 12;
      const reduced = reducedMotion();
      const radius = base * (reduced ? 1 : 1 + 0.04 * Math.sin(now / 180));
      const hasDash = typeof ctx.setLineDash === 'function';
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      if (hasDash) ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      if (hasDash) ctx.setLineDash([]);

      const depth = clampInt(UI.my.depth, 0, 5);
      const pipR = 3;
      const pipPulse = reduced ? 1 : 1.15 + 0.25 * Math.sin(now / 160);
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * 0.82 + Math.PI * 0.64 * (i / 4);
        const px = row.x + Math.cos(a) * radius;
        const py = row.y + Math.sin(a) * radius;
        ctx.beginPath();
        if (i < depth) {
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = c.gold || c.paper || color;
          ctx.arc(px, py, pipR, 0, Math.PI * 2);
          ctx.fill();
        } else if (i === depth) {
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = color;
          ctx.arc(px, py, pipR * pipPulse, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.globalAlpha = 0.4;
          ctx.strokeStyle = c.paper || c.gold || color;
          ctx.lineWidth = 1.5;
          ctx.arc(px, py, pipR, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    } finally {
      try {
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
      } catch (_) {}
      ctx.restore();
    }
  } catch (_) {}
}

function hudLeft(my, active, room) {
  if (active && room >= 0) {
    const name = ROOM_NAMES[room] || 'Room';
    return my.flags & 4 ? `FINALE ${my.have}/${my.need}` : `${name} ${my.have}/${my.need}`;
  }
  if (active) {
    const a = clampRoom(my.offerA);
    const b = clampRoom(my.offerB);
    const va = my.offerA >= 0 && my.offerA <= 3;
    const vb = my.offerB >= 0 && my.offerB <= 3;
    if (va && vb) return `RUN Choose: 1 ${ROOM_NAMES[a]} | 2 ${ROOM_NAMES[b]}`;
    if (va) return `RUN Choose: 1 ${ROOM_NAMES[a]}`;
    if (vb) return `RUN Choose: 2 ${ROOM_NAMES[b]}`;
    return 'RUN Choose in the run panel';
  }
  return my.wins || my.fails ? `RUN READY - wins ${my.wins} - fails ${my.fails}` : 'RUN READY';
}

function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.my) return;
  const W = finite(state.W) ? state.W : ctx.canvas && finite(ctx.canvas.width) ? ctx.canvas.width : 0;
  const H = finite(state.H) ? state.H : ctx.canvas && finite(ctx.canvas.height) ? ctx.canvas.height : 0;
  if (W < 260 || H < 180) return;
  const c = COLORS || {};
  const now = finite(state.now) ? state.now : 0;
  try {
    const my = UI.my;
    const active = !!(my.flags & 1);
    const room = clampRoom(my.room);
    const colors = roomColors();
    const roomColor = (room >= 0 ? colors[room] : c.gold) || c.gold || c.paper;
    const reduced = reducedMotion();
    const w = Math.min(440, W - 28),
      h = 34;
    const x = Math.round((W - w) / 2),
      y = 86;

    ctx.save();
    try {
      ctx.fillStyle = c.toastBg || c.trim || c.paper;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = c.trim || c.paper;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.textBaseline = 'middle';
      ctx.fillStyle = c.paper || c.trim;

      const hasBar = active && room >= 0;
      const ty = hasBar ? y + 12 : y + h / 2;
      const left = hudLeft(my, active, room);
      ctx.textAlign = 'left';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.fillText(left, x + 10, ty, Math.max(40, w - (hasBar ? 110 : 20)));
      if (hasBar) {
        ctx.textAlign = 'right';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.fillText(`Depth ${Math.min(my.depth + 1, 5)}/5`, x + w - 10, ty);
        const bx = x + 10,
          by = y + h - 10,
          bw = Math.max(0, w - 20);
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = c.trim || c.paper;
        ctx.fillRect(bx, by, bw, 4);
        ctx.globalAlpha = 1;
        const frac = my.need > 0 ? Math.max(0, Math.min(1, my.have / my.need)) : 0;
        if (frac > 0) {
          ctx.fillStyle = roomColor;
          ctx.fillRect(bx, by, bw * frac, 4);
        }
      }

      ctx.textAlign = 'center';
      ctx.font = '800 14px system-ui, sans-serif';
      if (UI.flash === 'clear' && now - UI.flashAt >= 0 && now - UI.flashAt < 1800) {
        ctx.globalAlpha = reduced ? 1 : 0.75 + 0.25 * Math.sin(now / 140);
        ctx.fillStyle = c.gold || c.green || c.paper;
        ctx.fillText('RUN CLEARED', W / 2, y + h + 18);
      } else if (UI.flash === 'fail') {
        ctx.globalAlpha = reduced ? 1 : 0.75 + 0.25 * Math.sin(now / 140);
        ctx.fillStyle = c.red || c.paper;
        ctx.fillText('RUN FAILED', W / 2, y + h + 18);
      }
    } finally {
      ctx.restore();
    }
  } catch (_) {}
}

function makeEl(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function ensureDom() {
  if (UI.dom) return true;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return false;
  try {
    const doc = document;
    if (!doc.getElementById('feat-run-nodes-css')) {
      const style = doc.createElement('style');
      style.id = 'feat-run-nodes-css';
      style.textContent = CSS;
      const head = doc.head || doc.documentElement || doc.body;
      if (!head) return false;
      head.appendChild(style);
    }
    let root = doc.getElementById('feat-run-nodes');
    if (!root) {
      root = doc.createElement('div');
      root.id = 'feat-run-nodes';
      root.setAttribute('aria-live', 'polite');
      const parent = doc.getElementById('hud') || doc.body;
      if (!parent) return false;
      parent.appendChild(root);
    } else {
      root.textContent = '';
    }

    const head = makeEl(doc, 'div', 'rn-head');
    const toggle = makeEl(doc, 'button', 'rn-btn rn-toggle', 'Hide');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'true');
    head.appendChild(makeEl(doc, 'h3', 'rn-title', 'Roguelike Run'));
    head.appendChild(toggle);
    root.appendChild(head);

    const body = makeEl(doc, 'div', 'rn-body');
    const list = makeEl(doc, 'ol', 'rn-list');
    const rows = [];
    for (let i = 0; i < 5; i++) {
      const li = makeEl(doc, 'li', 'rn-row');
      const name = makeEl(doc, 'div', 'rn-name', '???');
      const desc = makeEl(doc, 'div', 'rn-desc', 'Locked');
      li.appendChild(name);
      li.appendChild(desc);
      list.appendChild(li);
      rows.push({ name, desc });
    }
    body.appendChild(list);
    const status = makeEl(doc, 'div', 'rn-status', 'No run data yet');
    body.appendChild(status);

    const bar = makeEl(doc, 'div', 'rn-btns');
    const btns = {};
    const specs = [
      ['start', 'Start run'],
      ['chooseA', 'Choose 1'],
      ['chooseB', 'Choose 2'],
      ['abandon', 'Abandon'],
    ];
    for (let i = 0; i < specs.length; i++) {
      const b = makeEl(doc, 'button', 'rn-btn', specs[i][1]);
      b.type = 'button';
      bar.appendChild(b);
      btns[specs[i][0]] = b;
    }
    body.appendChild(bar);
    root.appendChild(body);

    const dom = {
      root,
      toggle,
      body,
      rows,
      status,
      start: btns.start,
      chooseA: btns.chooseA,
      chooseB: btns.chooseB,
      abandon: btns.abandon,
    };
    UI.dom = dom;
    toggle.addEventListener('click', () => {
      UI.open = !UI.open;
      UI.sig = null;
      if (UI.lastState) panel(UI.lastState);
    });
    dom.start.addEventListener('click', () => {
      if (!dom.start.disabled) clickSend('start', 0);
    });
    dom.chooseA.addEventListener('click', () => {
      if (!dom.chooseA.disabled) clickSend('choose', 0);
    });
    dom.chooseB.addEventListener('click', () => {
      if (!dom.chooseB.disabled) clickSend('choose', 1);
    });
    dom.abandon.addEventListener('click', () => {
      if (!dom.abandon.disabled) clickSend('abandon', 0);
    });
    return true;
  } catch (_) {
    return false;
  }
}

function clickSend(op, i) {
  const st = UI.lastState;
  if (!st || typeof st.send !== 'function') return;
  try {
    if (op === 'choose') st.send({ f: ID, op: 'choose', i: i === 1 ? 1 : 0 });
    else if (op === 'start' || op === 'abandon') st.send({ f: ID, op });
  } catch (_) {}
}

function pathRows(my) {
  const out = [];
  const active = !!(my && my.flags & 1);
  for (let i = 0; i < 5; i++) {
    let name = '???';
    let desc = 'Locked';
    if (my && i < my.depth) {
      name = 'Cleared';
      desc = `Depth ${i + 1} complete`;
    } else if (my && i === my.depth && active) {
      if (my.room >= 0 && my.room <= 4) {
        name = ROOM_NAMES[my.room];
        desc = ROOM_DESC[my.room];
      } else {
        const a = my.offerA;
        const b = my.offerB;
        const va = a >= 0 && a <= 3;
        const vb = b >= 0 && b <= 3;
        if (va && vb) {
          name = `1 ${ROOM_NAMES[a]} / 2 ${ROOM_NAMES[b]}`;
          desc = `${ROOM_DESC[a]} | ${ROOM_DESC[b]}`;
        } else if (va) {
          name = `1 ${ROOM_NAMES[a]}`;
          desc = ROOM_DESC[a];
        } else if (vb) {
          name = `2 ${ROOM_NAMES[b]}`;
          desc = ROOM_DESC[b];
        } else {
          name = '???';
          desc = 'Choose in the run panel';
        }
      }
    }
    out.push({ name, desc });
  }
  return out;
}

function statusText(my) {
  if (!my) return 'No run data yet';
  const base = `Wins ${my.wins} - Fails ${my.fails}`;
  if (!(my.flags & 1)) return `Idle - ${base}`;
  if (my.room < 0) return `Waiting: choose room 1 or 2 - ${base}`;
  const name = ROOM_NAMES[clampRoom(my.room)] || 'Room';
  const prog = `${my.have}/${my.need}`;
  if (my.flags & 4) return `Finale: ${name} ${prog} - ${base}`;
  return `Active: ${name} ${prog} - Depth ${Math.min(my.depth + 1, 5)}/5 - ${base}`;
}

function panel(state) {
  UI.lastState = state || null;
  try {
    if (!ensureDom()) return;
    const dom = UI.dom;
    const my = UI.my;
    const active = !!(my && my.flags & 1);
    const waiting = active && my.room < 0;
    const can = !!(state && typeof state.send === 'function' && state.me && !state.me.dead && state.id != null);
    const startOn = can && !active;
    const chooseAOn = can && waiting && my.offerA >= 0 && my.offerA <= 3;
    const chooseBOn = can && waiting && my.offerB >= 0 && my.offerB <= 3;
    const abandonOn = can && active;
    const dead = !!(state && state.me && state.me.dead);
    const sig = [UI.open ? 1 : 0, my ? UI.last || '' : 'none', can ? 1 : 0, dead ? 1 : 0].join('|');
    if (sig === UI.sig) return;
    UI.sig = sig;

    dom.toggle.textContent = UI.open ? 'Hide' : 'Show';
    dom.toggle.setAttribute('aria-expanded', UI.open ? 'true' : 'false');
    dom.body.hidden = !UI.open;
    const rows = pathRows(my);
    for (let i = 0; i < 5; i++) {
      dom.rows[i].name.textContent = rows[i].name;
      dom.rows[i].desc.textContent = rows[i].desc;
    }
    dom.status.textContent = statusText(my);
    dom.start.disabled = !startOn;
    dom.chooseA.disabled = !chooseAOn;
    dom.chooseB.disabled = !chooseBOn;
    dom.abandon.disabled = !abandonOn;
  } catch (_) {}
}

export { onSnapshot, drawWorld, drawHud, panel };
export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
