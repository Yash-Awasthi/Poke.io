// Damage preview intel: slot rows, best-row pick, scan line and snapshot rows.

import {
  MSG,
  BAND_WORDS,
  BAND_TAGS,
  SLOTS,
  MV_MAX,
  TYPE_MAX,
  MV_ROW_MAX,
  TYPE_ROW_MAX,
  STATUS_KIND,
  PHYSICAL_KIND,
  SPECIAL_KIND,
  isHuman,
  alive,
  nearestTarget,
  targetTypes,
  moveOf,
  kindOf,
  powerOf,
  effectiveness,
  bandOf,
  pctInt,
} from './model.js';
import { oddsFor } from '../../odds-card.js';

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

export function busy(world, me) {
  if (world.over) return true;
  if (world.mode === 'br') return true;
  if (me.duel) return true;
  return false;
}

export function fmtCool(left) {
  const sec = left > 0 ? left : 0;
  return sec >= 1 ? sec.toFixed(0) : sec.toFixed(1);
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

export function scanLine(q, rows) {
  const sum = slotSummary(rows);
  const lvl = q.lvl | 0;
  const name = q.name || 'Lv' + (q.lvl || 1) + ' target';
  return MSG.scan(name, lvl, sum.mv, sum.tag, sum.word);
}

function compactRow(row) {
  return [row[0], String(row[1]).slice(0, MV_MAX), String(row[2]).slice(0, TYPE_MAX), row[3], row[4], row[5], row[6], row[7]];
}

function targetRow(q) {
  return [q.id, Math.round(q.hp), Math.round(q.mh), q.lvl | 0];
}

function byId(a, b) {
  const ai = Number.isFinite(a && a.id) ? a.id : 0;
  const bi = Number.isFinite(b && b.id) ? b.id : 0;
  return ai - bi;
}

export function livingHumans(world) {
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

export function snapshotRow(world, p) {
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

function kindInt(kind) {
  if (Number.isFinite(kind)) {
    const k = Math.round(kind);
    if (k === STATUS_KIND) return STATUS_KIND;
    if (k === PHYSICAL_KIND) return PHYSICAL_KIND;
    return SPECIAL_KIND;
  }
  if (kind === 'status') return STATUS_KIND;
  if (kind === 'physical') return PHYSICAL_KIND;
  return SPECIAL_KIND;
}

export function oddsSlotRows(world, p, q) {
  const rows = [];
  try {
    if (!world || !world.players || !p || !q || q.id == null || p.id == null) return rows;
    for (let i = 0; i < SLOTS; i++) {
      let r = null;
      try {
        r = oddsFor(world, p.id, q.id, i);
      } catch (err) {
        r = null;
      }
      if (!r) continue;
      rows.push([
        r.slot,
        String(r.mv).slice(0, MV_MAX),
        String(r.ty).slice(0, TYPE_MAX),
        kindInt(r.kind),
        r.pw,
        pctInt(r.eff * 100),
        pctInt(r.hit),
        pctInt(r.crit),
        Math.max(0, Math.round(r.min)),
        Math.max(0, Math.round(r.max)),
        pctInt(r.ko),
      ]);
      if (rows.length >= SLOTS) break;
    }
  } catch (err) {
    return rows;
  }
  return rows;
}

export function oddsScanLine(q, row) {
  try {
    if (!row || typeof row !== 'object' || typeof row.length !== 'number' || row.length < 11) return '';
    for (let i = 6; i <= 10; i++) {
      if (typeof row[i] !== 'number' || !Number.isFinite(row[i])) return '';
    }
    const lvl = Math.max(1, Math.min(100, (q && q.lvl) | 0));
    let name = '';
    if (q && typeof q.name === 'string') name = q.name.trim();
    name = name.replace(/[\r\n]+/g, ' ');
    const label = name && !/^Lv\d+ target$/.test(name) ? `${name} Lv${lvl}` : name || `Lv${lvl} target`;
    const mv = String(row[1] == null ? '' : row[1])
      .replace(/[\r\n]+/g, ' ')
      .slice(0, MV_MAX);
    const hit = pctInt(row[6]);
    const crit = pctInt(row[7]);
    const min = Math.max(0, Math.round(row[8]));
    const max = Math.max(0, Math.round(row[9]));
    const ko = pctInt(row[10]);
    const text = `Scout exact: ${label} - ${mv} hit ${hit}% crit ${crit}% dmg ${min}-${max} KO ${ko}%.`;
    return text.slice(0, 160);
  } catch (err) {
    return '';
  }
}
