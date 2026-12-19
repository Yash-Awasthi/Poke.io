// Client side of the club-emblems feature (card 9-2b): map emblems, HUD badge, DOM club page.
import { CLUBS } from '/shared/clubs.js';
import { COLORS } from '../tokens.js';

const WEEKLY_LABEL = Object.freeze([
  'Discover 6 sites or relics',
  'Collect 10 treat orbs',
  'Knock out 20 wild Pokemon',
  'Pick up 40 orbs',
]);
const WEEKLY_NEED = Object.freeze([6, 10, 20, 40]);

const UI = {
  t: -1, id: null, c: [], m: new Map(), cl: new Map(),
  wk: -1, own: -1, mask: 0, html: '', el: null,
  built: false, buttons: [], dom: null, lastState: null,
};

function resetData() {
  UI.c = []; UI.m = new Map(); UI.cl = new Map();
  UI.wk = -1; UI.own = -1; UI.mask = 0; UI.html = '';
}

function copyRows(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < 4; i++) {
    const row = raw[i];
    if (!Array.isArray(row)) continue;
    const ci = Math.trunc(Number(row[0]));
    if (!Number.isInteger(ci) || ci < 0 || ci >= CLUBS.length) continue;
    const have = Math.max(0, Number(row[1]) || 0), need = Math.max(0, Number(row[2]) || 0);
    const members = Math.max(0, Number(row[3]) || 0);
    const done = row[4] === 1 || row[4] === true ? 1 : 0;
    out.push([ci, have, need, members, done]);
  }
  return out;
}

function copyMap(raw) {
  const map = new Map();
  if (!Array.isArray(raw)) return map;
  for (let i = 0; i < raw.length; i++) {
    const pair = raw[i];
    if (!Array.isArray(pair) || pair.length < 2 || pair[0] == null) continue;
    const value = Number(pair[1]);
    if (!Number.isFinite(value)) continue;
    map.set(pair[0], Math.trunc(value));
  }
  return map;
}

function findClubRow(ci) {
  for (let i = 0; i < UI.c.length; i++) {
    if (UI.c[i] && UI.c[i][0] === ci) return UI.c[i];
  }
  return null;
}

function clubRow(ci) {
  const row = findClubRow(ci);
  if (row) return row;
  return [ci, 0, WEEKLY_NEED[ci] || 1, 0, 0];
}

function memberIds(ci) {
  const ids = [];
  if (!(UI.m instanceof Map)) return ids;
  for (const [pid, club] of UI.m) {
    if (club !== ci) continue;
    ids.push(pid);
    if (ids.length >= 16) break;
  }
  return ids;
}

function memberNames(state, ci) {
  const rows = Array.isArray(state?.snap?.p) ? state.snap.p : [];
  return memberIds(ci).map(pid => {
    const row = rows.find(p => p && p.id === pid);
    return row && row.n ? String(row.n) : 'Trainer ' + pid;
  });
}

function progressBarText(have, need) {
  const ratio = need > 0 ? have / need : (have > 0 ? 1 : 0);
  const n = Math.max(0, Math.min(16, Math.round(ratio * 16)));
  return '█'.repeat(n) + '░'.repeat(16 - n);
}

function onSnapshot(state, f) {
  const st = state || {};
  const t = st.snap?.t;
  if (Number.isFinite(t) && t < UI.t) resetData();
  if (Number.isFinite(t)) UI.t = t;
  if (st.id !== UI.id) UI.id = st.id ?? null;
  const source = f !== undefined ? f : st.f;
  const frag = source && typeof source === 'object' ? source['club-emblems'] : null;
  if (frag && typeof frag === 'object') {
    UI.wk = typeof frag.wk === 'number' && Number.isFinite(frag.wk) ? frag.wk : -1;
    UI.c = copyRows(frag.c);
    UI.m = copyMap(frag.m);
    UI.cl = copyMap(frag.cl);
  } else {
    UI.wk = -1;
    UI.c = [];
    UI.m = new Map();
    UI.cl = new Map();
  }
  const own = UI.m.get(st.id);
  UI.own = Number.isInteger(own) && own >= 0 && own < CLUBS.length ? own : -1;
  const mask = UI.cl.get(st.id);
  UI.mask = Number.isFinite(mask) ? mask : 0;
}

function paintShape(ctx, color, filled) {
  if (filled) {
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    return;
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = COLORS.ink;
  ctx.stroke();
}

function drawEmblem(ctx, x, y, ci, size, filled) {
  const kind = ((ci % 4) + 4) % 4;
  const color = [COLORS.gold, COLORS.green, COLORS.red, COLORS.info][kind];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  if (kind === 0) {
    ctx.save();
    ctx.rotate(Math.PI / 4);
    const half = size * 0.72;
    ctx.beginPath();
    ctx.rect(-half, -half, half * 2, half * 2);
    paintShape(ctx, color, filled);
    ctx.restore();
  } else if (kind === 1) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.78, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.66, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
  } else if (kind === 2) {
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.92, size * 0.8);
    ctx.lineTo(-size * 0.92, size * 0.8);
    ctx.closePath();
    paintShape(ctx, color, filled);
  } else {
    ctx.beginPath();
    ctx.arc(0, size * 0.15, size * 0.82, Math.PI, 0);
    ctx.closePath();
    paintShape(ctx, color, filled);
  }
  ctx.restore();
}

function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !Array.isArray(state.snap.p)) return;
  const rows = state.snap.p;
  ctx.save();
  try {
    if (UI.m instanceof Map) {
      let seen = 0;
      for (const [pid, ci] of UI.m) {
        if (seen >= 24) break;
        seen++;
        const r = rows.find(p => p && p.id === pid);
        if (!r || r.d === 1) continue;
        if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.r)) continue;
        drawEmblem(ctx, r.x + r.r + 12, r.y - r.r - 6, ci, 6, true);
      }
    }
    if (UI.own >= 0) {
      const meRow = rows.find(p => p && p.id === state.id);
      if (meRow && Number.isFinite(meRow.x) && Number.isFinite(meRow.y) && Number.isFinite(meRow.r)) {
        const ex = meRow.x;
        const ey = meRow.y - meRow.r - 24;
        const now = Number.isFinite(state.now) ? state.now : 0;
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.15 * Math.sin(now / 400);
        ctx.fillStyle = COLORS.gold;
        ctx.beginPath();
        ctx.arc(ex, ey, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawEmblem(ctx, ex, ey, UI.own, 9, true);
      }
    }
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 200) return;
  if (UI.own < 0) return;
  const row = findClubRow(UI.own);
  if (!row) return;
  const [ci, have, need, members, done] = row;
  const club = CLUBS[ci] || CLUBS[UI.own];
  if (!club) return;
  const bx = 12;
  const by = H - 228;
  const ratio = need > 0 ? Math.max(0, Math.min(1, have / need)) : (have > 0 ? 1 : 0);
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(bx, by, 260, 22);
    ctx.fillStyle = COLORS.paper;
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(`CLUB ${club.n} ${have}/${need} · ${members} members`, bx + 6, by + 11);
    ctx.fillStyle = done ? COLORS.green : COLORS.gold;
    ctx.fillRect(bx + 6, by + 24, 248 * ratio, 4);
    if (done && (UI.mask & (1 << ci)) === 0) {
      const px = bx + 266;
      const py = by + 2;
      ctx.save();
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now / 180);
      ctx.fillStyle = COLORS.green;
      ctx.fillRect(px, py, 64, 18);
      ctx.fillStyle = COLORS.ink;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CLAIM · =', px + 32, py + 9);
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}

const keys = {
  Equal(state, ev) {
    if (!state?.send || !state?.me || state.me.dead) return false;
    if (ev?.shiftKey) {
      state.send({ f: 'club-emblems', op: 'inspect' });
      return true;
    }
    state.send({ f: 'club-emblems', op: 'claim' });
    return true;
  },
};

function makeButton(label, ariaLabel) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.setAttribute('aria-label', ariaLabel);
  button.style.background = COLORS.surface || COLORS.paper;
  button.style.color = COLORS.ink;
  button.style.border = '1px solid ' + COLORS.trim;
  button.style.padding = '2px 6px';
  button.style.marginLeft = '4px';
  button.style.cursor = 'pointer';
  return button;
}

function buildPanel() {
  if (UI.built) return;
  const host = document.getElementById('hud') || document.body;
  if (!host) return;
  const el = document.createElement('div');
  el.id = 'feat-club-emblems';
  el.setAttribute('aria-live', 'polite');
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '320px';
  const title = document.createElement('div');
  title.style.fontWeight = 'bold';
  el.appendChild(title);
  const cards = [];
  for (let i = 0; i < CLUBS.length && i < 4; i++) {
    const block = document.createElement('div');
    const name = document.createElement('div');
    name.style.fontWeight = 'bold';
    const motto = document.createElement('div');
    motto.style.color = COLORS.muted;
    const week = document.createElement('div');
    const prog = document.createElement('div');
    prog.style.fontFamily = 'monospace';
    const mem = document.createElement('div');
    mem.style.color = COLORS.muted;
    const join = makeButton('Join', 'Join ' + CLUBS[i].n);
    join.addEventListener('click', () => {
      const st = UI.lastState;
      if (st?.send) st.send({ f: 'club-emblems', op: 'join', club: CLUBS[i].id });
    });
    block.appendChild(name);
    block.appendChild(motto);
    block.appendChild(week);
    block.appendChild(prog);
    block.appendChild(mem);
    block.appendChild(join);
    el.appendChild(block);
    cards.push({ name, motto, week, prog, mem, join });
    UI.buttons.push(join);
  }
  const footer = document.createElement('div');
  footer.style.marginTop = '6px';
  const leave = makeButton('Leave', 'Leave club');
  leave.addEventListener('click', () => {
    const st = UI.lastState;
    if (st?.send) st.send({ f: 'club-emblems', op: 'leave' });
  });
  const claim = makeButton('Claim', 'Claim weekly club reward');
  claim.addEventListener('click', () => {
    const st = UI.lastState;
    if (st?.send) st.send({ f: 'club-emblems', op: 'claim' });
  });
  footer.appendChild(leave);
  footer.appendChild(claim);
  el.appendChild(footer);
  UI.buttons.push(leave, claim);
  host.appendChild(el);
  UI.el = el;
  UI.dom = { title, cards, leave, claim };
  UI.built = true;
}

function panel(state) {
  UI.lastState = state;
  if (typeof document === 'undefined') return;
  if (!UI.built) buildPanel();
  if (!UI.dom) return;
  const st = state || {};
  const me = st.me || null;
  const cardData = [];
  for (let i = 0; i < CLUBS.length && i < 4; i++) {
    const row = clubRow(i);
    const have = row[1];
    const need = row[2];
    const members = row[3];
    const done = row[4] ? 1 : 0;
    const names = memberNames(st, i);
    const joinDisabled = UI.own === i || !me;
    const joinText = UI.own === i ? 'Current' : 'Join';
    const weekText = WEEKLY_LABEL[i] + ' ' + have + '/' + need + (done ? ' ✓' : '');
    const progText = progressBarText(have, need);
    const memText = members + ' members' + (names.length ? ': ' + names.join(', ') : '');
    cardData.push([CLUBS[i].n, CLUBS[i].motto, weekText, progText, memText, joinDisabled, joinText]);
  }
  const ownRow = UI.own >= 0 ? clubRow(UI.own) : null;
  const ownDone = !!(ownRow && ownRow[4]);
  const leaveDisabled = UI.own < 0 || !me;
  const claimDisabled = !(UI.own >= 0 && ownDone && (UI.mask & (1 << UI.own)) === 0) || !me;
  const titleText = me ? `LAN Club page — week ${UI.wk + 1}` : 'Club emblems: spectating';
  const signature = JSON.stringify([titleText, cardData, leaveDisabled, claimDisabled]);
  if (signature === UI.html) return;
  UI.html = signature;
  const dom = UI.dom;
  dom.title.textContent = titleText;
  for (let i = 0; i < dom.cards.length; i++) {
    const card = dom.cards[i];
    const data = cardData[i];
    card.name.textContent = data[0];
    card.motto.textContent = data[1];
    card.week.textContent = data[2];
    card.prog.textContent = data[3];
    card.mem.textContent = data[4];
    card.join.disabled = data[5];
    card.join.textContent = data[6];
  }
  dom.leave.disabled = leaveDisabled;
  dom.claim.disabled = claimDisabled;
}

export default {
  id: 'club-emblems',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
