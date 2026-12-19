import { COLORS } from '../tokens.js';

const ID = 'rival-pact';

export const RIVAL_UI = Object.freeze({ maxRows: 6, flashMs: 1500, nameMax: 12, stripW: 208, stripH: 22 });

const STRIP_X = 8;
const STRIP_Y = 174;
const BANNER_W = 210;
const BANNER_H = 28;
const BANNER_Y = 76;
const FADE_MS = 400;

const UI = {
  t: -1,
  id: null,
  r: [],
  my: null,
  prevMeets: -1,
  prevWins: -1,
  flashAt: -1e9,
  dom: null,
  statusEl: null,
  listEl: null,
  headBtn: null,
  lastSig: '',
  lastState: null,
};

function nowOf(state) {
  const n = Number(state && state.now);
  return Number.isFinite(n) ? n : 0;
}

function posInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  return i > 0 ? i : null;
}

function intIn(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  return i >= lo && i <= hi ? i : null;
}

function snapTime(state) {
  const s = state && state.snap;
  if (!s || typeof s !== 'object') return null;
  const t = Number(s.t);
  return Number.isFinite(t) ? t : null;
}

function findLocal(id, rows) {
  if (id == null || !Array.isArray(rows)) return null;
  for (const row of rows) {
    const isA = row.a === id;
    const isB = row.b === id;
    if (!isA && !isB) continue;
    const wins = isA ? row.winsA : row.winsB;
    return {
      other: isA ? row.b : row.a,
      wins,
      losses: row.meets - wins,
      meets: row.meets,
      a: row.a,
      b: row.b,
    };
  }
  return null;
}

function parseFragment(state) {
  const frag = state && state.f && typeof state.f === 'object' ? state.f[ID] : null;
  const raw = frag && Array.isArray(frag.r) ? frag.r : [];
  const best = new Map();
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const idA = posInt(row[0]);
    const idB = posInt(row[1]);
    if (idA == null || idB == null || idA === idB) continue;
    const meets = intIn(row[2], 0, 9999);
    if (meets == null) continue;
    const rawA = intIn(row[3], 0, meets);
    const rawB = intIn(row[4], 0, meets);
    if (rawA == null || rawB == null) continue;
    const a = idA < idB ? idA : idB;
    const b = idA < idB ? idB : idA;
    const winsA = idA === a ? rawA : rawB;
    const winsB = idA === a ? rawB : rawA;
    const key = a + '-' + b;
    const prev = best.get(key);
    if (!prev || meets > prev.meets) best.set(key, { a, b, meets, winsA, winsB });
  }
  const rows = Array.from(best.values());
  rows.sort((x, y) => (y.meets - x.meets) || (x.a - y.a) || (x.b - y.b));
  UI.r = rows.slice(0, RIVAL_UI.maxRows);
  UI.my = findLocal(state && state.id != null ? state.id : null, UI.r);
  const now = nowOf(state);
  if (UI.my) {
    if (UI.prevMeets >= 0 && (UI.my.meets > UI.prevMeets || UI.my.wins > UI.prevWins)) {
      UI.flashAt = now;
    }
    UI.prevMeets = UI.my.meets;
    UI.prevWins = UI.my.wins;
  } else {
    UI.prevMeets = -1;
    UI.prevWins = -1;
  }
}

function allowed(state) {
  return !!(state && state.id != null && state.me && !state.me.dead && typeof state.send === 'function');
}

function head(state) {
  if (!allowed(state)) return false;
  try {
    state.send({ f: ID, op: 'head' });
    return true;
  } catch (_) {
    return false;
  }
}

function nameOf(state, id) {
  const fallback = 'Trainer ' + id;
  try {
    const rows = state && state.snap && typeof state.snap === 'object' && Array.isArray(state.snap.p)
      ? state.snap.p
      : null;
    if (!rows) return fallback;
    for (const row of rows) {
      if (!row || typeof row !== 'object' || row.id !== id) continue;
      const n = typeof row.n === 'string' ? row.n.trim() : '';
      if (!n) return fallback;
      return n.length > RIVAL_UI.nameMax ? n.slice(0, RIVAL_UI.nameMax) : n;
    }
  } catch (_) {
    return fallback;
  }
  return fallback;
}

function prefersReduced() {
  try {
    return typeof window !== 'undefined'
      && window
      && typeof window.matchMedia === 'function'
      && !!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) {
    return false;
  }
}

export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    const id = state.id != null ? state.id : null;
    const t = snapTime(state);
    if (id !== UI.id || (t != null && t < UI.t)) {
      UI.r = [];
      UI.my = null;
      UI.prevMeets = -1;
      UI.prevWins = -1;
    }
    UI.id = id;
    if (t != null) UI.t = t;
    parseFragment(state);
  } catch (_) {
    // tolerates malformed snapshots
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.my) return;
  const W = Number(state.W) || Number(ctx.canvas && ctx.canvas.width) || 0;
  const H = Number(state.H) || Number(ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 260) || !(H >= 180)) return;
  const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    const now = nowOf(state);
    const age = now - UI.flashAt;
    const flashing = age >= 0 && age < RIVAL_UI.flashMs;
    const reduced = prefersReduced();
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(STRIP_X, STRIP_Y, RIVAL_UI.stripW, RIVAL_UI.stripH);
    ctx.lineWidth = 2;
    ctx.strokeStyle = flashing ? COLORS.gold : COLORS.trim;
    ctx.strokeRect(STRIP_X + 1, STRIP_Y + 1, RIVAL_UI.stripW - 2, RIVAL_UI.stripH - 2);
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    const other = nameOf(state, UI.my.other).slice(0, 10);
    const line = `RIVAL vs ${other} ${UI.my.wins}-${UI.my.losses}`;
    ctx.fillText(line, STRIP_X + 6, STRIP_Y + RIVAL_UI.stripH / 2);
    if (flashing) {
      const left = RIVAL_UI.flashMs - age;
      let alpha = 1;
      if (!reduced && left < FADE_MS) alpha = Math.max(0, left / FADE_MS);
      let scale = 1;
      if (!reduced) scale = 1 + 0.05 * Math.sin(Math.min(1, Math.max(0, age) / 300) * Math.PI);
      const cx = W / 2;
      const cy = BANNER_Y;
      const canTransform = canSave
        && typeof ctx.translate === 'function'
        && typeof ctx.scale === 'function';
      if (canTransform) {
        ctx.translate(cx, cy);
        if (scale !== 1) ctx.scale(scale, scale);
      }
      const bx = canTransform ? -BANNER_W / 2 : Math.round(cx - BANNER_W / 2);
      const by = canTransform ? -BANNER_H / 2 : Math.round(cy - BANNER_H / 2);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(bx, by, BANNER_W, BANNER_H);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.gold;
      ctx.strokeRect(bx + 1, by + 1, BANNER_W - 2, BANNER_H - 2);
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.gold;
      ctx.fillText('REMATCH +1 BOND', bx + BANNER_W / 2, by + BANNER_H / 2);
    }
  } catch (_) {
    // never throw from a render hook
  } finally {
    if (canSave) {
      try {
        ctx.restore();
      } catch (_) {
        // ignore restore failure
      }
    }
  }
}

function setStyle(node, props) {
  if (!node || !node.style) return;
  for (const key of Object.keys(props)) {
    try {
      node.style[key] = props[key];
    } catch (_) {
      // ignore style assignment failure
    }
  }
}

function ensurePanel() {
  if (UI.dom) return UI.dom;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  try {
    let host = null;
    if (typeof document.getElementById === 'function') host = document.getElementById('hud');
    if (!host) host = document.body || null;
    if (!host || typeof host.appendChild !== 'function') return null;
    const box = document.createElement('div');
    if (!box) return null;
    box.id = 'feat-rival-pact';
    if (typeof box.setAttribute === 'function') box.setAttribute('aria-live', 'polite');
    setStyle(box, {
      background: COLORS.scrim,
      color: COLORS.paper,
      border: '2px solid ' + COLORS.trim,
      borderRadius: '6px',
      padding: '6px 8px',
      margin: '6px',
      maxWidth: '360px',
      font: 'bold 11px sans-serif',
      lineHeight: '1.35',
      boxSizing: 'border-box',
    });
    const header = document.createElement('div');
    if (header) {
      header.textContent = 'Rival Pact';
      setStyle(header, { color: COLORS.gold, fontSize: '12px', marginBottom: '2px' });
    }
    const rule = document.createElement('div');
    if (rule) {
      rule.textContent = 'Rematches pay +1 bond and 0.5x level-chunk EXP to the winner.';
      setStyle(rule, { color: COLORS.paper, marginBottom: '4px' });
    }
    const status = document.createElement('div');
    if (status) setStyle(status, { color: COLORS.info, marginBottom: '4px' });
    const list = document.createElement('div');
    if (list) setStyle(list, { display: 'flex', flexDirection: 'column', gap: '2px', marginBottom: '6px' });
    const btn = document.createElement('button');
    if (btn) {
      btn.id = 'featRivalHeadBtn';
      btn.type = 'button';
      btn.textContent = 'Head';
      setStyle(btn, {
        background: COLORS.gold,
        color: COLORS.ink,
        border: '2px solid ' + COLORS.trim,
        borderRadius: '4px',
        padding: '2px 10px',
        font: 'bold 11px sans-serif',
        cursor: 'pointer',
      });
      const onClick = () => {
        head(UI.lastState);
      };
      if (typeof btn.addEventListener === 'function') btn.addEventListener('click', onClick);
      else btn.onclick = onClick;
    }
    const parts = [header, rule, status, list, btn];
    for (const node of parts) {
      if (!node || typeof box.appendChild !== 'function') continue;
      box.appendChild(node);
    }
    host.appendChild(box);
    UI.dom = box;
    UI.statusEl = status || null;
    UI.listEl = list || null;
    UI.headBtn = btn || null;
    UI.lastSig = '';
    return box;
  } catch (_) {
    UI.dom = null;
    UI.statusEl = null;
    UI.listEl = null;
    UI.headBtn = null;
    return null;
  }
}

export function panel(state) {
  try {
    UI.lastState = state && typeof state === 'object' ? state : null;
    if (!ensurePanel()) return;
    const st = UI.lastState;
    const canHead = allowed(st);
    const rows = UI.r;
    const names = [];
    for (const row of rows) names.push(nameOf(st, row.a) + '|' + nameOf(st, row.b));
    let summary = 'Rival pact: spectating';
    if (st && st.me) {
      if (UI.my) {
        summary = `Top rival: ${nameOf(st, UI.my.other)} - ${UI.my.wins}W/${UI.my.losses}L in ${UI.my.meets} meet(s).`;
      } else {
        summary = 'No rivalries yet - duel a nearby trainer twice.';
      }
    }
    const parts = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      parts.push(row.a + ',' + row.b + ',' + row.meets + ',' + row.winsA + ',' + row.winsB + ',' + names[i]);
    }
    const localId = st && st.id != null ? st.id : '';
    const sig = parts.join(';') + '#' + localId + '#' + (canHead ? 1 : 0) + '#' + summary;
    if (sig === UI.lastSig) return;
    UI.lastSig = sig;
    if (UI.statusEl) UI.statusEl.textContent = summary;
    if (UI.listEl) {
      UI.listEl.textContent = '';
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const line = `${nameOf(st, row.a)} ${row.winsA}-${row.winsB} ${nameOf(st, row.b)} - ${row.meets} meet(s)`;
        if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') break;
        const item = document.createElement('div');
        if (!item) continue;
        item.textContent = line;
        const local = st && st.id != null && (row.a === st.id || row.b === st.id);
        setStyle(item, {
          color: local ? COLORS.gold : COLORS.paper,
          fontWeight: local ? 'bold' : 'normal',
        });
        if (typeof UI.listEl.appendChild === 'function') UI.listEl.appendChild(item);
      }
    }
    if (UI.headBtn) {
      UI.headBtn.disabled = !canHead;
      setStyle(UI.headBtn, canHead
        ? { background: COLORS.gold, color: COLORS.ink, cursor: 'pointer' }
        : { background: COLORS.sunken, color: COLORS.muted, cursor: 'default' });
    }
  } catch (_) {
    // never throw from a panel hook
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
