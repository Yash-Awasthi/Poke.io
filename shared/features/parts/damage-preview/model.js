// Damage preview model: constants, message wording, effectiveness bands and actor/target helpers.

import { typeMul } from '../../../rules.js';
import { sameTeam } from '../../../rules.js';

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

export function finite(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

function dist(p, q) {
  return Math.hypot(q.x - p.x, q.y - p.y);
}

function inRange(p, q, range = RANGE) {
  return dist(p, q) <= range;
}

export function sendText(world, me, text) {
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

export function moveOf(world, mv) {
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

export const ODDS_LABEL_MAX = 12;

export function pctInt(v) {
  return Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : 0)));
}

export function oddsTag(row) {
  try {
    if (!row || typeof row !== 'object') return '';
    let ko = 0;
    let crit = 0;
    if (Array.isArray(row) || typeof row.length === 'number') {
      ko = Number(row[10]);
      crit = Number(row[7]);
    } else {
      ko = Number(row.ko);
      crit = Number(row.crit);
    }
    if (!Number.isFinite(ko)) ko = 0;
    if (!Number.isFinite(crit)) crit = 0;
    if (ko >= 50) return 'KO';
    if (crit >= 25) return 'CR';
    return '';
  } catch (err) {
    return '';
  }
}
