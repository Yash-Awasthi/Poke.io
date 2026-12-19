// T7 R2 data-layer audit and in-game moveset validation.
// Pure helpers inspect the loaded game data; the feature reports one compact summary per human player.

const CANON_TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const MOVE_CLASSES = new Set(['physical', 'special', 'status']);
const VALID_MULT = new Set([0, 0.5, 1, 2]);
const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const isRecord = v => v !== null && typeof v === 'object';
const tableOf = v => (isRecord(v) ? v : {});
const safeText = v => { try { return typeof v === 'string' ? v : String(v); } catch { return '?'; } };
const addSample = (list, text) => { if (list.length < 8) list.push(safeText(text)); };

function emptyAudit() {
  return {
    ok: false, pokemon: 0, species: 0, moves: 0, abilities: 0,
    types: { rows: 0, cells: 0 },
    badMoves: 0, badLevels: 0, badAbilities: 0, badLearnsets: 0, duplicateMoves: 0, missingMoves: 0,
    gaps: { megas: 0, gmax: 0, forms: 0 },
    samples: { badMoves: [], badLevels: [], badAbilities: [], missingMoves: [] },
  };
}

/**
 * Audit moves, learnsets, abilities, type chart rows and species gaps in a loaded data object.
 * @param {any} d
 */
export function auditData(d) {
  if (!isRecord(d)) return emptyAudit();
  const moveTable = tableOf(d.moves), typeTable = tableOf(d.types), abilityTable = tableOf(d.abilities);
  const pokemonTable = tableOf(d.pokemon), speciesTable = tableOf(d.species), out = emptyAudit();
  out.pokemon = Object.keys(pokemonTable).length;
  out.species = Object.keys(speciesTable).length;
  out.moves = Object.keys(moveTable).length;
  out.abilities = Object.keys(abilityTable).length;

  for (const mv of Object.keys(moveTable)) {
    const move = moveTable[mv];
    const bad = !isRecord(move) || typeof move.n !== 'string' || !move.n || !hasOwn(typeTable, move.t) ||
      typeof move.pp !== 'number' || !Number.isFinite(move.pp) || move.pp <= 0 || !MOVE_CLASSES.has(move.c);
    if (bad) {
      out.badMoves++;
      addSample(out.samples.badMoves, safeText(mv) + ': bad move');
    }
  }

  for (const type of CANON_TYPES) {
    if (!hasOwn(typeTable, type)) continue;
    out.types.rows++;
    const row = typeTable[type];
    if (!isRecord(row)) continue;
    for (const def of Object.keys(row)) {
      const mult = row[def];
      if (typeof mult === 'number' && Number.isFinite(mult) && VALID_MULT.has(mult)) out.types.cells++;
    }
  }

  for (const sp of Object.keys(pokemonTable)) {
    const pk = pokemonTable[sp], mon = isRecord(pk) ? pk : null;
    const learn = mon && Array.isArray(mon.m) ? mon.m : null;
    if (!learn) {
      out.badLearnsets++;
    } else {
      const seen = new Set();
      for (const entry of learn) {
        if (!Array.isArray(entry)) { out.badLearnsets++; continue; }
        const level = entry[0], mv = entry[1];
        if (entry.length !== 2 || !Number.isInteger(level) || level < 1 || level > 100) {
          out.badLevels++;
          addSample(out.samples.badLevels, safeText(sp) + ': ' + safeText(level));
        }
        if (!hasOwn(moveTable, mv)) {
          out.missingMoves++;
          addSample(out.samples.missingMoves, safeText(sp) + ': ' + safeText(mv));
        }
        if (typeof mv === 'string' && mv) {
          if (seen.has(mv)) out.duplicateMoves++;
          else seen.add(mv);
        }
      }
    }
    const ab = mon && Array.isArray(mon.ab) ? mon.ab : null;
    if (!ab) {
      out.badAbilities++;
      addSample(out.samples.badAbilities, safeText(sp) + ': abilities not array');
    } else {
      for (const row of ab) {
        if (!Array.isArray(row)) {
          out.badAbilities++;
          addSample(out.samples.badAbilities, safeText(sp) + ': bad ability row');
          continue;
        }
        const id = row[0];
        if (!hasOwn(abilityTable, id)) {
          out.badAbilities++;
          addSample(out.samples.badAbilities, safeText(sp) + ': ' + safeText(id));
        }
      }
    }
  }

  for (const sp of Object.keys(speciesTable)) {
    const spRow = speciesTable[sp], s = isRecord(spRow) ? spRow : null;
    if (s && Array.isArray(s.mega) && s.mega.length > 0) out.gaps.megas++;
    if (s && s.gmax) out.gaps.gmax++;
    if (sp.includes('-')) out.gaps.forms++;
  }

  out.ok = out.types.rows === 18 &&
    out.badMoves + out.badLevels + out.badAbilities + out.badLearnsets + out.duplicateMoves + out.missingMoves === 0;
  return out;
}

/**
 * Validate up to four move slots on a monster against the loaded move table.
 * @param {any} d
 * @param {any} mon
 */
export function validateMoves(d, mon) {
  if (!mon || !Array.isArray(mon.moves)) return [];
  const moves = mon.moves, table = d && isRecord(d.moves) ? d.moves : null, issues = [];
  const n = Math.min(moves.length, 4);
  for (let i = 0; i < n; i++) {
    const mv = moves[i];
    if (typeof mv !== 'string' || mv.length === 0) issues.push('slot ' + i + ' empty');
    else if (!table || !hasOwn(table, mv) || !table[mv]) issues.push('slot ' + i + ' unknown ' + mv);
  }
  return issues;
}

const STATE = new WeakMap();
function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = STATE.get(world);
  if (!st) {
    st = { audit: null, seen: new Map() };
    STATE.set(world, st);
  }
  return st;
}
function ensureAudit(world, st) {
  if (!st.audit) st.audit = auditData(world ? world.d : null);
  return st.audit;
}
function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}
function playerKey(p) {
  return p.sp + '|' + (p.form || '') + '|' + (Array.isArray(p.moves) ? p.moves.join(',') : '');
}
function playerIssues(d, p) {
  const issues = validateMoves(d, { sp: p.sp, moves: p.moves });
  if (Array.isArray(p.party)) {
    for (const row of p.party) {
      if (!row || !Array.isArray(row.moves)) continue;
      for (const issue of validateMoves(d, { sp: row.sp, moves: row.moves })) issues.push(issue);
    }
  }
  return issues;
}
function lineFor(audit, issues) {
  if (issues.length) return 'Data audit: ' + issues.length + ' illegal move(s) - ' + issues[0];
  const gaps = audit && isRecord(audit.gaps) ? audit.gaps : {};
  return 'Data audit: ' + ((audit && audit.moves) | 0) + ' moves, ' + ((audit && audit.pokemon) | 0) +
    ' learnsets, 0 bad refs; megas ' + (gaps.megas | 0) + ', gmax ' + (gaps.gmax | 0) + ', forms ' + (gaps.forms | 0);
}
function pushFx(world, row) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push(row);
}
function sendLine(world, p, audit, issues) {
  pushFx(world, { k: 'txt', id: p.id, x: Math.round(p.x), y: Math.round(p.y), s: lineFor(audit, issues) });
}
function warnOnce(world, p, key, fed) {
  if (!(fed instanceof Set) || fed.has(key)) return;
  fed.add(key);
  pushFx(world, { k: 'feed', s: (p.name || 'A trainer') + ' has an illegal moveset!' });
}
export function init(world) {
  const st = stateOf(world);
  if (st) ensureAudit(world, st);
}
function playerTick(world, p, dt) {
  if (!isHuman(p)) return;
  const st = stateOf(world);
  if (!st) return;
  const audit = ensureAudit(world, st), key = playerKey(p), prev = st.seen.get(p.id);
  if (prev && prev.key === key) return;
  const issues = playerIssues(world.d, p);
  const fed = prev && prev.fed instanceof Set ? prev.fed : new Set();
  st.seen.set(p.id, { key, issues, fed });
  sendLine(world, p, audit, issues);
  if (issues.length) warnOnce(world, p, key, fed);
}
function input(world, p, msg) {
  try {
    if (!world || !msg || msg.f !== 'learnset-audit') return;
    const me = p && world.players && typeof world.players.get === 'function' ? world.players.get(p.id) : null;
    if (!me || me !== p) return;
    if (!isHuman(me) || me.dead || msg.op !== 'audit') return;
    const st = stateOf(world);
    if (!st) return;
    const audit = ensureAudit(world, st), key = playerKey(me), issues = playerIssues(world.d, me);
    const prev = st.seen.get(me.id);
    const fed = prev && prev.fed instanceof Set ? prev.fed : new Set();
    st.seen.set(me.id, { key, issues, fed });
    sendLine(world, me, audit, issues);
    if (issues.length) warnOnce(world, me, key, fed);
  } catch {
    return;
  }
}
function snapshot(world, p) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return undefined;
  const st = STATE.get(world);
  if (!st || !st.audit) return undefined;
  const a = st.audit, gaps = isRecord(a.gaps) ? a.gaps : {};
  let totalIssues = 0;
  for (const entry of st.seen.values()) {
    totalIssues += entry && Array.isArray(entry.issues) ? entry.issues.length : 0;
    if (totalIssues >= 99) { totalIssues = 99; break; }
  }
  return {
    ok: a.ok ? 1 : 0,
    m: a.moves | 0,
    p: a.pokemon | 0,
    b: (a.badMoves | 0) + (a.badLevels | 0) + (a.badAbilities | 0) + (a.badLearnsets | 0) + (a.missingMoves | 0) + (a.duplicateMoves | 0),
    g: [gaps.megas | 0, gaps.gmax | 0, gaps.forms | 0],
    i: totalIssues,
  };
}

export default { id: 'learnset-audit', on: true, init, playerTick, input, snapshot };
