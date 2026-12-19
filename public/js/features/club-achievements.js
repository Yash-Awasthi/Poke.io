import { COLORS } from '../tokens.js';

const ID = 'club-achievements';
const TITLE = 'Club Showcase';
const EMPTY = 'No club data yet.';
const MAX_ROSTER = 8;
const ROSTER_CAP = 16;
const ROW_CAP = 4;
const CLUB_IDS = Object.freeze(['trailblazers', 'collectors', 'iron-league', 'horizon']);
const CLUB_META = Object.freeze([
  Object.freeze({ n: 'Trailblazers', motto: 'Every road is a promise.', label: 'Trail Scouts', tint: 'green' }),
  Object.freeze({ n: "Collectors' Circle", motto: 'Nothing lost, everything kept.', label: 'Treat Savers', tint: 'amber' }),
  Object.freeze({ n: 'Iron League', motto: 'Stronger every round.', label: 'Wild Busters', tint: 'info' }),
  Object.freeze({ n: 'Horizon Club', motto: 'One more ridge.', label: 'Relic Keepers', tint: 'gold' }),
]);
const TINTS = Object.freeze({ green: COLORS.green, amber: COLORS.amber, info: COLORS.info, gold: COLORS.gold });

const UI = { t: -1, id: null, rows: [], roster: [], html: '', built: false, el: null, open: true };
let dom = null;
let panelState = null;

function syncUi(state) {
  const id = state && state.id !== undefined ? state.id : null;
  const snap = state && state.snap ? state.snap : null;
  const t = snap && Number.isFinite(snap.t) ? snap.t : null;
  const back = t !== null && UI.t >= 0 && t < UI.t;
  if (UI.id !== id || back) {
    UI.rows = [];
    UI.roster = [];
    UI.html = '';
    UI.t = -1;
  }
  UI.id = id;
  if (t !== null) UI.t = t;
}

function parseRow(row) {
  if (!Array.isArray(row) || row.length < 6) return null;
  for (let i = 0; i < 6; i++) if (!Number.isFinite(row[i])) return null;
  const ci = row[0];
  if (!Number.isInteger(ci) || ci < 0 || ci > 3) return null;
  return { ci, count: row[1], mask: row[2], tier: row[3], members: row[4], nextNeed: row[5] };
}

function parseMember(row) {
  if (!Array.isArray(row) || row.length < 2) return null;
  if (!Number.isFinite(row[0]) || !Number.isFinite(row[1])) return null;
  return { pid: row[0], ci: row[1] };
}

function onSnapshot(state, f) {
  syncUi(state);
  const rows = [];
  const roster = [];
  const src = f && typeof f === 'object' ? f[ID] : null;
  if (src && typeof src === 'object') {
    if (Array.isArray(src.c)) {
      for (let i = 0; i < src.c.length && rows.length < ROW_CAP; i++) {
        const row = parseRow(src.c[i]);
        if (row) rows.push(row);
      }
    }
    if (Array.isArray(src.r)) {
      for (let i = 0; i < src.r.length && roster.length < ROSTER_CAP; i++) {
        const row = parseMember(src.r[i]);
        if (row) roster.push(row);
      }
    }
  }
  UI.rows = rows;
  UI.roster = roster;
}

function tintOf(key) {
  return TINTS[key] || COLORS.trim;
}

function myClub(state) {
  if (!state || state.id == null) return null;
  for (let i = 0; i < UI.roster.length; i++) {
    const row = UI.roster[i];
    if (row && row.pid === state.id) return { ci: row.ci, row };
  }
  return null;
}

function rowFor(ci) {
  for (let i = 0; i < UI.rows.length; i++) {
    if (UI.rows[i] && UI.rows[i].ci === ci) return UI.rows[i];
  }
  return null;
}

function saveCtx(ctx) {
  return {
    a: ctx.globalAlpha,
    f: ctx.fillStyle,
    s: ctx.strokeStyle,
    lw: ctx.lineWidth,
    ft: ctx.font,
    ta: ctx.textAlign,
    tb: ctx.textBaseline,
  };
}

function restoreCtx(ctx, p) {
  ctx.globalAlpha = p.a;
  ctx.fillStyle = p.f;
  ctx.strokeStyle = p.s;
  ctx.lineWidth = p.lw;
  ctx.font = p.ft;
  ctx.textAlign = p.ta;
  ctx.textBaseline = p.tb;
}

function fillBox(ctx, x, y, w, h, fill, border) {
  ctx.fillStyle = fill;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x, y, w, h);
}

function textAt(ctx, text, x, y, color, font, align) {
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (typeof ctx.fillText === 'function') ctx.fillText(text, x, y);
}

function drawHud(ctx, state) {
  if (!state || state.id == null || !state.me || !UI.rows.length) return;
  if (!ctx || typeof ctx !== 'object') return;
  const canvas = ctx.canvas || null;
  const rawW = state.W || (canvas && canvas.width);
  const rawH = state.H || (canvas && canvas.height);
  const W = Number.isFinite(rawW) ? rawW : 0;
  const H = Number.isFinite(rawH) ? rawH : 0;
  if (W < 260) return;
  const x = 12;
  const y = Math.min(H - 56, 74);
  const club = myClub(state);
  const meta = club ? CLUB_META[club.ci] : null;
  const prev = saveCtx(ctx);
  try {
    if (!club || !meta) {
      fillBox(ctx, x, y, 132, 20, COLORS.scrim, COLORS.trim);
      textAt(ctx, 'CLUB —', x + 6, y + 10, COLORS.onDark, 'bold 10px sans-serif', 'left');
      return;
    }
    const row = club.row || {};
    const tier = Number.isFinite(row.tier) ? row.tier : 0;
    const count = Number.isFinite(row.count) ? row.count : 0;
    const nextNeed = Number.isFinite(row.nextNeed) ? row.nextNeed : 0;
    const border = tier >= 4 ? COLORS.gold : COLORS.trim;
    fillBox(ctx, x, y, 190, 22, COLORS.scrim, border);
    textAt(ctx, 'CLUB ' + meta.n + ' ' + tier + '/4', x + 7, y + 11, COLORS.onDark, 'bold 10px sans-serif', 'left');
    const have = Math.min(count, nextNeed || count);
    textAt(ctx, have + '/' + (nextNeed || 'MAX'), x + 183, y + 11, COLORS.onDark, 'bold 10px sans-serif', 'right');
  } finally {
    restoreCtx(ctx, prev);
  }
}

function sendOp(op, club) {
  try {
    const st = panelState;
    if (!st || typeof st.send !== 'function') return;
    const msg = { f: ID, op };
    if (club !== undefined) msg.club = club;
    st.send(msg);
  } catch (e) {
    return;
  }
}

function elem(tag, text, styles) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (styles && node.style) {
    for (const key in styles) node.style[key] = styles[key];
  }
  return node;
}

function makeButton(label, aria, handler) {
  const css = {
    font: '11px sans-serif',
    color: COLORS.ink,
    background: COLORS.goldTint,
    border: '1px solid ' + COLORS.trim,
    borderRadius: '3px',
    padding: '2px 6px',
    marginRight: '4px',
    marginTop: '4px',
    cursor: 'pointer',
  };
  const b = elem('button', label, css);
  b.type = 'button';
  if (aria && typeof b.setAttribute === 'function') b.setAttribute('aria-label', aria);
  if (typeof b.addEventListener === 'function') b.addEventListener('click', handler);
  return b;
}

function playerName(state, pid) {
  const list = state && state.snap && state.snap.p;
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p) continue;
      const id = p.id !== undefined ? p.id : p.i;
      if (id === pid && typeof p.n === 'string' && p.n) return p.n;
    }
  }
  return 'Trainer ' + pid;
}

function buildPanel() {
  if (UI.built || typeof document === 'undefined') return;
  const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
  if (!host || typeof document.createElement !== 'function') return;
  const el = elem('div', null, {
    color: COLORS.ink,
    background: COLORS.paper,
    border: '2px solid ' + COLORS.trim,
    padding: '8px',
    font: '12px sans-serif',
    borderRadius: '4px',
    maxWidth: '330px',
    marginTop: '6px',
  });
  if (!el) return;
  el.id = 'feat-club-achievements';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  const header = elem('div', TITLE, { fontWeight: 'bold', fontSize: '13px' });
  const status = elem('div', '', { color: COLORS.amber });
  const empty = elem('div', '', { color: COLORS.muted });
  const cardsBox = elem('div', null, null);
  el.appendChild(header);
  el.appendChild(status);
  el.appendChild(empty);
  el.appendChild(cardsBox);
  const cards = [];
  for (let i = 0; i < CLUB_META.length; i++) {
    const meta = CLUB_META[i];
    const clubId = CLUB_IDS[i];
    const card = elem('div', null, { marginTop: '6px', paddingTop: '4px', borderTop: '1px solid ' + COLORS.trim });
    const name = elem('div', meta.n, { fontWeight: 'bold' });
    const motto = elem('div', meta.motto, { color: COLORS.muted });
    const members = elem('div', '', null);
    const lifetime = elem('div', '', null);
    const next = elem('div', '', null);
    const pipRow = elem('div', null, { marginTop: '2px' });
    const pips = [];
    for (let j = 0; j < 4; j++) {
      const pip = elem('span', null, {
        display: 'inline-block',
        width: '9px',
        height: '9px',
        borderRadius: '50%',
        border: '1px solid ' + COLORS.trim,
        marginRight: '3px',
        verticalAlign: 'middle',
      });
      pipRow.appendChild(pip);
      pips.push(pip);
    }
    const tierText = elem('span', '', { color: COLORS.muted, marginLeft: '4px' });
    pipRow.appendChild(tierText);
    const join = makeButton('Join', 'Join ' + meta.n, () => sendOp('join', clubId));
    card.appendChild(name);
    card.appendChild(motto);
    card.appendChild(members);
    card.appendChild(lifetime);
    card.appendChild(next);
    card.appendChild(pipRow);
    card.appendChild(join);
    cardsBox.appendChild(card);
    cards.push({ name, motto, members, lifetime, next, pips, tierText, join });
  }
  const toolbar = elem('div', null, { marginTop: '6px' });
  const leave = makeButton('Leave', 'Leave club', () => sendOp('leave'));
  const inspect = makeButton('Inspect', 'Inspect club', () => sendOp('inspect'));
  toolbar.appendChild(leave);
  toolbar.appendChild(inspect);
  el.appendChild(toolbar);
  const rosterTitle = elem('div', 'Roster', { fontWeight: 'bold', marginTop: '6px' });
  const rosterBody = elem('div', '', { color: COLORS.muted, whiteSpace: 'pre-line' });
  el.appendChild(rosterTitle);
  el.appendChild(rosterBody);
  host.appendChild(el);
  UI.el = el;
  UI.built = true;
  dom = { header, status, empty, cardsBox, cards, leave, inspect, rosterBody };
}

function renderPanel(state) {
  if (!dom) return;
  const st = state || {};
  const me = st.me || null;
  const hasRows = UI.rows.length > 0;
  const parts = [me ? 'active' : 'spectating', hasRows ? 'rows' : 'empty'];
  const cardData = [];
  for (let i = 0; i < CLUB_META.length; i++) {
    const meta = CLUB_META[i];
    const row = rowFor(i);
    const r = row || { ci: i, count: 0, mask: 0, tier: 0, members: 0, nextNeed: 0 };
    const mask = Math.floor(Number.isFinite(r.mask) ? r.mask : 0);
    const cells = [];
    for (let j = 0; j < 4; j++) cells.push((mask & (1 << j)) !== 0 ? '1' : '0');
    const nextText = r.nextNeed > 0 ? 'Next: ' + meta.label + ' ' + r.nextNeed : 'Tiers complete';
    cardData.push({ r, cells, nextText });
    parts.push([meta.n, meta.motto, r.members, r.count, nextText, cells.join(''), r.tier].join('|'));
  }
  const rosterLines = [];
  const roster = Array.isArray(UI.roster) ? UI.roster : [];
  const cap = Math.min(roster.length, MAX_ROSTER);
  for (let i = 0; i < cap; i++) {
    const r = roster[i];
    if (!r) continue;
    const name = playerName(st, r.pid);
    const meta = CLUB_META[r.ci];
    let line = name;
    if (meta) line += ' — ' + meta.n;
    if (r.pid === st.id) line += ' you';
    rosterLines.push(line);
  }
  parts.push(rosterLines.join('\n'));
  const sig = parts.join('\u0002');
  if (sig === UI.html) return;
  dom.status.textContent = me ? '' : TITLE + ': spectating';
  dom.empty.textContent = hasRows ? '' : EMPTY;
  dom.cardsBox.style.display = hasRows ? 'block' : 'none';
  dom.rosterBody.textContent = rosterLines.join('\n');
  for (let i = 0; i < dom.cards.length; i++) {
    const refs = dom.cards[i];
    const meta = CLUB_META[i];
    const data = cardData[i];
    const r = data.r;
    refs.name.textContent = meta.n;
    refs.motto.textContent = meta.motto;
    refs.members.textContent = 'Members: ' + r.members;
    refs.lifetime.textContent = 'Lifetime: ' + r.count;
    refs.next.textContent = data.nextText;
    const tint = tintOf(meta.tint);
    for (let j = 0; j < refs.pips.length; j++) {
      const on = data.cells[j] === '1';
      refs.pips[j].style.backgroundColor = on ? tint : COLORS.trim;
      refs.pips[j].title = on ? 'Tier ' + (j + 1) + ' earned' : 'Tier ' + (j + 1) + ' locked';
    }
    refs.tierText.textContent = r.tier + '/4';
  }
  UI.html = sig;
}

function panel(state) {
  panelState = state || null;
  if (typeof document === 'undefined') return;
  try {
    if (!UI.built) buildPanel();
    if (!dom) return;
    renderPanel(state);
  } catch (e) {
    return;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
