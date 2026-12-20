// Compact reversible loadout codes (PK1.): pure, deterministic, non-throwing, no RNG or clocks.
export const CODE_PREFIX = 'PK1.';
export const CODE_MAX = 240;
export const SLOTS = 4;
export const TEAM_MAX = 6;

const ID_RE = /^[a-z0-9-]{1,24}$/;
const LEVEL_RE = /^\d{1,3}$/;

function clip(s, n = 64) {
  const t = String(s == null ? '' : s);
  return t.length > n ? t.slice(0, n) : t;
}

// Tables may be plain objects keyed by id, Maps/Sets, arrays of ids/rows, or lookup functions.
function hasEntry(box, id) {
  if (box == null) return true;
  try {
    if (box instanceof Map || box instanceof Set) return box.has(id);
    if (Array.isArray(box)) {
      for (const it of box) {
        if (typeof it === 'string') {
          if (it === id) return true;
        } else if (it && typeof it === 'object') {
          if (it.id === id || it.sp === id || it.name === id || it.key === id) return true;
        }
      }
      return false;
    }
    if (typeof box === 'function') return !!box(id);
    if (typeof box === 'object') return Object.prototype.hasOwnProperty.call(box, id);
  } catch {
    return false;
  }
  return false;
}

function rsAllow(rs, fnName, id) {
  try {
    const fn = rs && rs[fnName];
    if (typeof fn === 'function') return !!fn.call(rs, id);
    if (fn && typeof fn.has === 'function') return fn.has(id);
    if (fn && typeof fn === 'object') return Object.prototype.hasOwnProperty.call(fn, id);
    return true;
  } catch {
    return false;
  }
}

function levelCapOf(rs) {
  try {
    if (!rs) return 0;
    let cap = rs.levelCap;
    if (typeof cap === 'function') cap = cap.call(rs);
    if (typeof cap === 'number' && Number.isFinite(cap) && cap > 0) return Math.floor(cap);
  } catch {
    return 0;
  }
  return 0;
}

function isMissing(v) {
  return v == null || v === '' || v === '-';
}

// Pack 1..TEAM_MAX rows `{ sp, lvl, ab, item, moves }` into a PK1. code, or '' if invalid.
export function packLoadout(team, data, opts = {}) {
  try {
    if (!Array.isArray(team) || team.length < 1 || team.length > TEAM_MAX) return '';
    const o = /** @type {Record<string, any>} */ (opts);
    const rs = o && typeof o === 'object' ? o.ruleset : null;
    const cap = levelCapOf(rs);
    const parts = [];
    for (const row of team) {
      if (!row || typeof row !== 'object') return '';
      const sp = row.sp;
      if (typeof sp !== 'string' || !ID_RE.test(sp)) return '';
      if (!hasEntry(data && data.species, sp)) return '';
      if (!rsAllow(rs, 'allowSpecies', sp)) return '';
      const lvl = row.lvl;
      if (!Number.isInteger(lvl) || lvl < 1 || lvl > 100) return '';
      if (cap && lvl > cap) return '';
      const ab = isMissing(row.ab) ? '' : row.ab;
      if (typeof ab !== 'string' || (ab && !ID_RE.test(ab))) return '';
      const item = isMissing(row.item) ? '' : row.item;
      if (typeof item !== 'string' || (item && !ID_RE.test(item))) return '';
      const movesIn = row.moves == null ? [] : row.moves;
      if (!Array.isArray(movesIn) || movesIn.length > SLOTS) return '';
      const moves = [];
      for (const mv of movesIn) {
        if (mv == null || mv === '') continue;
        if (typeof mv !== 'string' || !ID_RE.test(mv)) return '';
        if (!hasEntry(data && data.moves, mv)) return '';
        if (!rsAllow(rs, 'allowMove', mv)) return '';
        moves.push(mv);
      }
      if (moves.length > SLOTS) return '';
      parts.push([sp, String(lvl), ab || '-', item || '-', moves.join('+')].join(','));
    }
    const out = CODE_PREFIX + parts.join('.');
    return out.length <= CODE_MAX ? out : '';
  } catch {
    return '';
  }
}

// Unpack and validate a PK1. code against optional data tables and optional ruleset limits.
export function unpackLoadout(code, data, opts = {}) {
  const fail = msg => ({ ok: false, team: [], error: clip(msg, 64) });
  try {
    if (typeof code !== 'string') return fail('code must be text');
    const text = code.trim();
    if (!text) return fail('empty code');
    if (text.length > CODE_MAX) return fail('code too long');
    if (!text.startsWith(CODE_PREFIX)) return fail('missing PK1. prefix');
    const body = text.slice(CODE_PREFIX.length);
    if (!body) return fail('empty code');
    const segs = body.split('.');
    if (segs.length > TEAM_MAX) return fail('too many builds');
    const o = /** @type {Record<string, any>} */ (opts);
    const rs = o && typeof o === 'object' ? o.ruleset : null;
    const cap = levelCapOf(rs);
    const team = [];
    for (const seg of segs) {
      if (!seg) return fail('empty build');
      const f = seg.split(',');
      if (f.length !== 5) return fail('bad build fields');
      const sp = f[0];
      if (!ID_RE.test(sp)) return fail('bad species id');
      if (!hasEntry(data && data.species, sp)) return fail('unknown species: ' + sp);
      if (!rsAllow(rs, 'allowSpecies', sp)) return fail('species not allowed: ' + sp);
      const lvlText = f[1];
      if (!LEVEL_RE.test(lvlText)) return fail('bad level');
      const lvl = Number(lvlText);
      if (!Number.isInteger(lvl) || lvl < 1 || lvl > 100) return fail('level must be 1-100');
      if (cap && lvl > cap) return fail('level above cap');
      const ab = f[2] === '-' ? '' : f[2];
      if (ab && !ID_RE.test(ab)) return fail('bad ability id');
      const item = f[3] === '-' ? '' : f[3];
      if (item && !ID_RE.test(item)) return fail('bad item id');
      const rawMoves = f[4] === '' ? [] : f[4].split('+');
      if (rawMoves.length > SLOTS) return fail('too many moves');
      const moves = [];
      for (const mv of rawMoves) {
        if (mv === '') continue;
        if (!ID_RE.test(mv)) return fail('bad move id');
        if (!hasEntry(data && data.moves, mv)) return fail('unknown move: ' + mv);
        if (!rsAllow(rs, 'allowMove', mv)) return fail('move not allowed: ' + mv);
        moves.push(mv);
      }
      team.push({ sp, lvl, ab, item, moves });
    }
    if (!team.length) return fail('empty code');
    return { ok: true, team, error: '' };
  } catch {
    return fail('bad code');
  }
}

// Short human summary: `sp Lx item moves...`, capped at 80 chars.
export function loadoutSummary(team) {
  try {
    if (!Array.isArray(team)) return '';
    const parts = [];
    for (const row of team) {
      if (!row || typeof row !== 'object') continue;
      const sp = typeof row.sp === 'string' ? row.sp : '';
      if (!sp) continue;
      const lvl = Number.isInteger(row.lvl) ? row.lvl : 1;
      const item = typeof row.item === 'string' && row.item ? row.item : '-';
      const moves = Array.isArray(row.moves) ? row.moves.filter(m => typeof m === 'string' && m) : [];
      parts.push(sp + ' L' + lvl + ' ' + item + ' ' + (moves.length ? moves.join('+') : '-'));
      if (parts.length >= TEAM_MAX) break;
    }
    const s = parts.join('; ');
    return s.length > 80 ? s.slice(0, 80) : s;
  } catch {
    return '';
  }
}
