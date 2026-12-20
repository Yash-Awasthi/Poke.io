// Pure data-layer audit and moveset validation helpers (no world state).
import { TABLE_NAMES, validateData } from '../../../data-schema.js';
const SCHEMA_PROBLEM_CAP = 12;
const CANON_TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
const MOVE_CLASSES = new Set(['physical', 'special', 'status']);
const VALID_MULT = new Set([0, 0.5, 1, 2]);

const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const isRecord = v => v !== null && typeof v === 'object';
const tableOf = v => (isRecord(v) ? v : {});
const safeText = v => {
  try {
    return typeof v === 'string' ? v : String(v);
  } catch {
    return '?';
  }
};
const addSample = (list, text) => {
  if (list.length < 8) list.push(safeText(text));
};

function emptyAudit() {
  return {
    ok: false,
    pokemon: 0,
    species: 0,
    moves: 0,
    abilities: 0,
    types: { rows: 0, cells: 0 },
    badMoves: 0,
    badLevels: 0,
    badAbilities: 0,
    badLearnsets: 0,
    duplicateMoves: 0,
    missingMoves: 0,
    gaps: { megas: 0, gmax: 0, forms: 0 },
    samples: { badMoves: [], badLevels: [], badAbilities: [], missingMoves: [] },
    problems: [],
    schemaOk: false,
  };
}
function schemaProblems(report) {
  const list = report && Array.isArray(report.problems) ? report.problems : [],
    out = [];
  for (let i = 0; i < list.length && out.length < SCHEMA_PROBLEM_CAP; i++) {
    const p = isRecord(list[i]) ? list[i] : {};
    out.push({ c: safeText(p.code), rule: safeText(p.rule), id: safeText(p.id), path: safeText(p.path) });
  }
  return out;
}

/**
 * Audit moves, learnsets, abilities, type chart rows and species gaps in a loaded data object.
 * @param {any} d
 */
export function auditData(d) {
  let report = null;
  const partial = isRecord(d) && TABLE_NAMES.some(name => !isRecord(d[name]));
  if (!partial) {
    try {
      report = validateData(d);
    } catch {
      report = null;
    }
  }
  const schemaOk = partial ? true : !!(report && report.ok === true);
  if (!isRecord(d)) {
    const empty = emptyAudit();
    empty.schemaOk = schemaOk;
    empty.problems = schemaProblems(report);
    return empty;
  }
  const moveTable = tableOf(d.moves),
    typeTable = tableOf(d.types),
    abilityTable = tableOf(d.abilities);
  const pokemonTable = tableOf(d.pokemon),
    speciesTable = tableOf(d.species),
    out = emptyAudit();
  out.pokemon = Object.keys(pokemonTable).length;
  out.species = Object.keys(speciesTable).length;
  out.moves = Object.keys(moveTable).length;
  out.abilities = Object.keys(abilityTable).length;

  for (const mv of Object.keys(moveTable)) {
    const move = moveTable[mv];
    const bad =
      !isRecord(move) || typeof move.n !== 'string' || !move.n || !hasOwn(typeTable, move.t) || typeof move.pp !== 'number' || !Number.isFinite(move.pp) || move.pp <= 0 || !MOVE_CLASSES.has(move.c);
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
    const pk = pokemonTable[sp],
      mon = isRecord(pk) ? pk : null;
    const learn = mon && Array.isArray(mon.m) ? mon.m : null;
    if (!learn) {
      out.badLearnsets++;
    } else {
      const seen = new Set();
      for (const entry of learn) {
        if (!Array.isArray(entry)) {
          out.badLearnsets++;
          continue;
        }
        const level = entry[0],
          mv = entry[1];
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
    const spRow = speciesTable[sp],
      s = isRecord(spRow) ? spRow : null;
    if (s && Array.isArray(s.mega) && s.mega.length > 0) out.gaps.megas++;
    if (s && s.gmax) out.gaps.gmax++;
    if (sp.includes('-')) out.gaps.forms++;
  }

  out.schemaOk = schemaOk;
  out.problems = schemaProblems(report);
  out.ok = out.types.rows === 18 && out.badMoves + out.badLevels + out.badAbilities + out.badLearnsets + out.duplicateMoves + out.missingMoves === 0 && out.schemaOk;
  return out;
}

/**
 * Validate up to four move slots on a monster against the loaded move table.
 * @param {any} d
 * @param {any} mon
 */
export function validateMoves(d, mon) {
  if (!mon || !Array.isArray(mon.moves)) return [];
  const moves = mon.moves,
    table = d && isRecord(d.moves) ? d.moves : null,
    issues = [];
  const n = Math.min(moves.length, 4);
  for (let i = 0; i < n; i++) {
    const mv = moves[i];
    if (typeof mv !== 'string' || mv.length === 0) issues.push('slot ' + i + ' empty');
    else if (!table || !hasOwn(table, mv) || !table[mv]) issues.push('slot ' + i + ' unknown ' + mv);
  }
  return issues;
}
