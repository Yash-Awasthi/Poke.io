// Damage preview: read-only battle intel shared by the HUD card and the scan action.
// Derives type effectiveness, power and a coarse damage band for each active move slot
// against the nearest hostile target. Never casts, draws RNG or mutates combat state.

import { typeMul } from '../rules.js';
import { sameTeam } from '../rules.js';

export const RANGE = 520;
export const SLOTS = 4;
export const SCAN_CD = 1;
export const MAX_PLAYERS = 6;
export const MV_MAX = 20;
export const TYPE_MAX = 8;
export const MV_ROW_MAX = 24;
export const TYPE_ROW_MAX = 10;
export const STATUS_KIND = 0;
export const PHYSICAL_KIND = 1;
export const SPECIAL_KIND = 2;

export const BAND_WORDS = {
  2: 'super effective',
  1: 'effective',
  0: 'neutral',
  '-1': 'resisted',
  '-2': 'no effect',
};

export const BAND_TAGS = {
  2: 'x2+',
  1: 'x1.5+',
  0: 'x1',
  '-1': 'x0.5',
  '-2': 'x0',
};

export const MSG = {
  none: () => 'Scout: no threat in range.',
  cool: sec => `Scout: scanner cooling down (${sec}s).`,
  scan: (name, lvl, mv, tag, word) => {
    const lv = lvl | 0;
    const label = name && !/^Lv\d+ target$/.test(name) ? `${name} Lv${lv}` : name || `Lv${lv} target`;
    return `Scout: ${label} — ${mv} ${tag} ${word}.`;
  },
  busy: () => 'Scout: scanner busy right now.',
};

// WeakMap<world, Map<playerId, lastScanTime>>; scan cooldowns only.
const D = new WeakMap();

function finite(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

function dist(p, q) {
  return Math.hypot(q.x - p.x, q.y - p.y);
}

function inRange(p, q, range = RANGE) {
  return dist(p, q) <= range;
}

function cooldownMap(world, create) {
  let cd = D.get(world);
  if (!cd && create) {
    cd = new Map();
    D.set(world, cd);
  }
  return cd || null;
}

function sendText(world, me, text) {
  world.fx.push({ k: 'txt', id: me.id, s: text });
}

export function isHuman(p) {
  if (!p) return false;
  if (p.bot) return false;
  if (p.wild) return false;
  if (p.boss) return false;
  if (p.npc) return false;
  return true;
}

export function alive(p) {
  if (!p) return false;
  if (p.dead) return false;
  if (!Number.isFinite(p.x)) return false;
  if (!Number.isFinite(p.y)) return false;
  if (!(p.hp > 0)) return false;
  return true;
}

export function actor(world, p) {
  if (!p) return null;
  if (p.id == null) return p;
  const players = world && world.players;
  if (!players) return p;
  if (typeof players.get === 'function') {
    const live = players.get(p.id);
    if (live) return live;
  }
  if (typeof players.values === 'function') {
    for (const q of players.values()) {
      if (q && q.id === p.id) return q;
    }
  }
  return p;
}

function onSameTeam(p, q) {
  try {
    if (typeof sameTeam !== 'function') return false;
    return !!sameTeam(p, q);
  } catch (err) {
    return false;
  }
}

export function hostile(world, p, q) {
  if (!p || !q || q === p) return false;
  if (!alive(q)) return false;
  if (!inRange(p, q)) return false;
  if (onSameTeam(p, q)) return false;
  if (q.wild || q.boss || q.npc) return true;
  return q.team != null && q.team !== p.team;
}

export function nearestTarget(world, p) {
  const players = world && world.players;
  if (!p || !players || typeof players.values !== 'function') return null;
  let best = null;
  let bestD = Infinity;
  for (const q of players.values()) {
    if (!hostile(world, p, q)) continue;
    const d = dist(p, q);
    if (!best) {
      best = q;
      bestD = d;
      continue;
    }
    if (d < bestD) {
      best = q;
      bestD = d;
      continue;
    }
    if (d === bestD && q.id < best.id) {
      best = q;
      bestD = d;
    }
  }
  return best;
}

export function targetTypes(world, q) {
  if (!q) return [];
  const dex = world && world.d && world.d.pokemon;
  if (!dex) return [];
  const form = q.form || q.sp;
  const pk = (form != null ? dex[form] : null) || dex[q.sp];
  return Array.isArray(pk && pk.t) ? pk.t : [];
}

function moveOf(world, mv) {
  if (!mv) return null;
  const moves = world && world.d && world.d.moves;
  if (!moves) return null;
  return moves[mv] || null;
}

export function kindOf(m) {
  if (m.c === 'status') return STATUS_KIND;
  if (m.c === 'physical') return PHYSICAL_KIND;
  return SPECIAL_KIND;
}

export function powerOf(m) {
  if (Number.isFinite(m.pw)) return m.pw;
  if (Number.isFinite(m.p)) return m.p;
  return 0;
}

export function effectiveness(world, m, kind, defTypes) {
  if (kind === STATUS_KIND) return 1;
  const chart = (world && world.d && world.d.types) || {};
  const atkType = m.t || 'normal';
  const eff = typeMul(chart, atkType, defTypes);
  return Number.isFinite(eff) ? eff : 1;
}

export function bandOf(eff) {
  if (eff >= 2) return 2;
  if (eff > 1) return 1;
  if (eff === 1) return 0;
  if (eff === 0) return -2;
  return -1;
}

function slotRow(world, p, index, defTypes) {
  const list = p && Array.isArray(p.moves) ? p.moves : null;
  const mv = list ? list[index] : null;
  const m = moveOf(world, mv);
  if (!m) return null;
  const kind = kindOf(m);
  const eff = effectiveness(world, m, kind, defTypes);
  const band = bandOf(eff);
  const pw = powerOf(m);
  const score = kind === STATUS_KIND ? 0 : Math.round(pw * eff);
  const id = String(mv).slice(0, MV_ROW_MAX);
  const type = String(m.t || 'normal').slice(0, TYPE_ROW_MAX);
  const mult = +eff.toFixed(2);
  return [index, id, type, kind, pw, mult, band, score];
}

export function slotRows(world, p, q) {
  const rows = [];
  if (!p) return rows;
  const defTypes = targetTypes(world, q);
  for (let i = 0; i < SLOTS; i++) {
    const row = slotRow(world, p, i, defTypes);
    if (row) rows.push(row);
    if (rows.length >= SLOTS) break;
  }
  return rows;
}

export function bestRow(rows) {
  let best = null;
  for (const row of rows) {
    const score = row[7];
    if (!(score > 0)) continue;
    if (!best) {
      best = row;
      continue;
    }
    if (score > best[7]) best = row;
  }
  return best;
}

function busy(world, me) {
  if (world.over) return true;
  if (world.mode === 'br') return true;
  if (me.duel) return true;
  return false;
}

function fmtCool(left) {
  const sec = left > 0 ? left : 0;
  return sec >= 1 ? sec.toFixed(0) : sec.toFixed(1);
}

function cooling(world, me, now) {
  const cd = cooldownMap(world, true);
  const last = cd.get(me.id);
  if (last != null && now - last < SCAN_CD) {
    const left = SCAN_CD - (now - last);
    sendText(world, me, MSG.cool(fmtCool(left)));
    return true;
  }
  cd.set(me.id, now);
  return false;
}

function slotSummary(rows) {
  const best = bestRow(rows);
  const band = best ? best[6] : 0;
  return {
    best,
    tag: best ? BAND_TAGS[band] : 'x1',
    word: best ? BAND_WORDS[band] : 'neutral',
    mv: best ? best[1] : 'no move',
  };
}

function scanLine(q, rows) {
  const sum = slotSummary(rows);
  const lvl = q.lvl | 0;
  const name = q.name || 'Lv' + (q.lvl || 1) + ' target';
  return MSG.scan(name, lvl, sum.mv, sum.tag, sum.word);
}

function compactRow(row) {
  return [
    row[0],
    String(row[1]).slice(0, MV_MAX),
    String(row[2]).slice(0, TYPE_MAX),
    row[3],
    row[4],
    row[5],
    row[6],
    row[7],
  ];
}

function targetRow(q) {
  return [q.id, Math.round(q.hp), Math.round(q.mh), q.lvl | 0];
}

function byId(a, b) {
  const ai = Number.isFinite(a && a.id) ? a.id : 0;
  const bi = Number.isFinite(b && b.id) ? b.id : 0;
  return ai - bi;
}

function livingHumans(world) {
  const out = [];
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return out;
  for (const p of players.values()) {
    if (!isHuman(p)) continue;
    if (!alive(p)) continue;
    out.push(p);
  }
  out.sort(byId);
  return out;
}

function snapshotRow(world, p) {
  const q = nearestTarget(world, p);
  if (!q) return null;
  const rows = slotRows(world, p, q);
  if (!rows.length) return null;
  return {
    pid: p.id,
    q: targetRow(q),
    m: rows.map(compactRow),
  };
}

export function init(world) {
  if (!world) return;
  if (typeof world !== 'object' && typeof world !== 'function') return;
  D.delete(world);
}

export function tick(world, dt) {
  if (!world) return;
  const cd = cooldownMap(world, false);
  if (!cd) return;
  const players = world.players;
  if (!players || typeof players.has !== 'function') {
    cd.clear();
    return;
  }
  for (const id of cd.keys()) {
    if (!players.has(id)) cd.delete(id);
  }
}

export function input(world, p, msg) {
  if (!msg || msg.op !== 'scan') return;
  const me = actor(world, p);
  if (!isHuman(me) || !alive(me) || me.id == null) return;
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  if (busy(world, me)) {
    sendText(world, me, MSG.busy());
    return;
  }
  const now = finite(world.time, 0);
  if (cooling(world, me, now)) return;
  const q = nearestTarget(world, me);
  if (!q) {
    sendText(world, me, MSG.none());
    return;
  }
  const rows = slotRows(world, me, q);
  sendText(world, me, scanLine(q, rows));
}

export function snapshot(world) {
  const P = [];
  const humans = livingHumans(world);
  for (const p of humans) {
    if (P.length >= MAX_PLAYERS) break;
    const row = snapshotRow(world, p);
    if (!row) continue;
    P.push(row);
  }
  return { P };
}

export default { id: 'damage-preview', on: true, init, tick, input, snapshot };
