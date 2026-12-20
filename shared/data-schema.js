// Pure typed data-schema validator and manifest digest for game tables.
// No DOM/Node APIs, no Date, no Math.random, no world RNG. Never throws on malformed input.
// Codes: DATA_MISSING_TABLE, DATA_BAD_ROW, DATA_BAD_TYPE, DATA_BAD_RANGE, DATA_BAD_REF,
//   DATA_BAD_LEARN, DATA_BAD_ABILITY, DATA_BAD_EVOLUTION, DATA_BAD_GROWTH, DATA_BAD_SHAPE.
// Rules: moves.shape, moves.type-ref, moves.range, moves.class, moves.mh, moves.sc,
//   pokemon.shape, pokemon.type-ref, pokemon.stats, pokemon.learnset, pokemon.sprite, pokemon.size,
//   species.shape, species.growth-ref, species.base-ref, species.evo-ref, species.evo,
//   species.mega, species.gmax, types.row, types.ref, growth.shape, growth.range,
//   abilities.shape, abilities.ref, data.shape, schema.table.

export const SCHEMA_VERSION = 1;
export const TABLE_NAMES = Object.freeze(['pokemon', 'species', 'moves', 'types', 'growth', 'abilities']);

const MAX_PROBLEMS = 100;
const MOVE_CLASSES = new Set(['physical', 'special', 'status']);
const OPTIONAL_MOVE_FIELDS = ['ac', 'dr', 'hl', 'cr', 'fl', 'sp'];

const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isInt = v => isNum(v) && Number.isInteger(v);
const text = v => {
  try {
    return typeof v === 'string' ? v : String(v);
  } catch {
    return '?';
  }
};
const nonEmpty = v => typeof v === 'string' && v.length > 0;

export function problem(code, message, rule, id, path) {
  return { code: text(code), message: text(message), rule: text(rule), id: text(id), path: text(path) };
}

function compareProblems(a, b) {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  if (a.message !== b.message) return a.message < b.message ? -1 : 1;
  return 0;
}

function pushSorted(out) {
  out.sort(compareProblems);
  return out;
}

function checkMoves(table, root, out) {
  const typesTable = root && isRecord(root.types) ? root.types : null;
  for (const id of Object.keys(table)) {
    const row = table[id];
    const base = 'moves.' + id;
    if (!isRecord(row)) {
      out.push(problem('DATA_BAD_ROW', 'move row is not an object', 'moves.shape', id, base));
      continue;
    }
    if (!nonEmpty(row.n)) {
      out.push(problem('DATA_BAD_TYPE', 'move name must be a non-empty string', 'moves.shape', id, base + '.n'));
    }
    if (!nonEmpty(row.t)) {
      out.push(problem('DATA_BAD_TYPE', 'move type must be a non-empty string', 'moves.type-ref', id, base + '.t'));
    } else if (typesTable && !hasOwn(typesTable, row.t)) {
      out.push(problem('DATA_BAD_REF', 'unknown move type ' + text(row.t), 'moves.type-ref', id, base + '.t'));
    }
    if (row.p === null || row.p === undefined) {
      // variable-power and status moves carry null power in game data
    } else if (!isNum(row.p)) {
      out.push(problem('DATA_BAD_TYPE', 'power must be a finite number or null', 'moves.range', id, base + '.p'));
    } else if (row.p < 0) {
      out.push(problem('DATA_BAD_RANGE', 'power must be >= 0', 'moves.range', id, base + '.p'));
    }
    if (!isNum(row.pp)) {
      out.push(problem('DATA_BAD_TYPE', 'pp must be a finite number', 'moves.range', id, base + '.pp'));
    } else if (!isInt(row.pp) || row.pp <= 0) {
      out.push(problem('DATA_BAD_RANGE', 'pp must be an integer > 0', 'moves.range', id, base + '.pp'));
    }
    if (typeof row.c !== 'string') {
      out.push(problem('DATA_BAD_TYPE', 'move class must be a string', 'moves.class', id, base + '.c'));
    } else if (!MOVE_CLASSES.has(row.c)) {
      out.push(problem('DATA_BAD_TYPE', 'unknown move class ' + row.c, 'moves.class', id, base + '.c'));
    }
    for (const field of OPTIONAL_MOVE_FIELDS) {
      if (row[field] === undefined) continue;
      if (!isNum(row[field])) {
        out.push(problem('DATA_BAD_TYPE', field + ' must be a finite number', 'moves.range', id, base + '.' + field));
      } else if (field !== 'dr' && field !== 'hl' && row[field] < 0) {
        out.push(problem('DATA_BAD_RANGE', field + ' must be >= 0', 'moves.range', id, base + '.' + field));
      }
    }
    if (row.mh === undefined) {
      out.push(problem('DATA_BAD_SHAPE', 'missing mh pair', 'moves.mh', id, base + '.mh'));
    } else if (!Array.isArray(row.mh)) {
      out.push(problem('DATA_BAD_TYPE', 'mh must be an array', 'moves.mh', id, base + '.mh'));
    } else {
      if (row.mh.length !== 2) {
        out.push(problem('DATA_BAD_SHAPE', 'mh must have length 2', 'moves.mh', id, base + '.mh'));
      }
      for (let j = 0; j < row.mh.length; j++) {
        if (!isNum(row.mh[j])) {
          out.push(problem('DATA_BAD_TYPE', 'mh entry must be a finite number', 'moves.mh', id, base + '.mh[' + j + ']'));
        }
      }
    }
    if (row.sc === undefined) {
      out.push(problem('DATA_BAD_SHAPE', 'missing sc array', 'moves.sc', id, base + '.sc'));
    } else if (!Array.isArray(row.sc)) {
      out.push(problem('DATA_BAD_TYPE', 'sc must be an array', 'moves.sc', id, base + '.sc'));
    } else {
      for (let j = 0; j < row.sc.length; j++) {
        const entry = row.sc[j];
        const okString = typeof entry === 'string' && entry.length > 0;
        const okPair = Array.isArray(entry) && entry.length === 2 && nonEmpty(entry[0]) && isNum(entry[1]);
        if (!okString && !okPair) {
          out.push(problem('DATA_BAD_TYPE', 'sc entry must be a string or [stat, stage] pair', 'moves.sc', id, base + '.sc[' + j + ']'));
        }
      }
    }
  }
}

function checkPokemon(table, root, out) {
  const movesTable = root && isRecord(root.moves) ? root.moves : null;
  const typesTable = root && isRecord(root.types) ? root.types : null;
  const abilitiesTable = root && isRecord(root.abilities) ? root.abilities : null;
  for (const id of Object.keys(table)) {
    const row = table[id];
    const base = 'pokemon.' + id;
    if (!isRecord(row)) {
      out.push(problem('DATA_BAD_ROW', 'pokemon row is not an object', 'pokemon.shape', id, base));
      continue;
    }
    if (typeof row.id !== 'number') {
      out.push(problem('DATA_BAD_TYPE', 'id must be a number', 'pokemon.shape', id, base + '.id'));
    } else if (!isInt(row.id)) {
      out.push(problem('DATA_BAD_RANGE', 'id must be an integer', 'pokemon.shape', id, base + '.id'));
    }
    if (!nonEmpty(row.sp)) {
      out.push(problem('DATA_BAD_TYPE', 'sp must be a non-empty string', 'pokemon.shape', id, base + '.sp'));
    }
    if (!Array.isArray(row.t)) {
      out.push(problem('DATA_BAD_TYPE', 't must be an array of types', 'pokemon.type-ref', id, base + '.t'));
    } else {
      for (let j = 0; j < row.t.length; j++) {
        const ty = row.t[j];
        if (!nonEmpty(ty)) {
          out.push(problem('DATA_BAD_TYPE', 'type entry must be a non-empty string', 'pokemon.type-ref', id, base + '.t[' + j + ']'));
        } else if (typesTable && !hasOwn(typesTable, ty)) {
          out.push(problem('DATA_BAD_REF', 'unknown type ' + ty, 'pokemon.type-ref', id, base + '.t[' + j + ']'));
        }
      }
    }
    if (!Array.isArray(row.s)) {
      out.push(problem('DATA_BAD_TYPE', 'stats must be an array of six numbers', 'pokemon.stats', id, base + '.s'));
    } else {
      if (row.s.length !== 6) {
        out.push(problem('DATA_BAD_SHAPE', 'stats must have length 6', 'pokemon.stats', id, base + '.s'));
      }
      for (let j = 0; j < row.s.length; j++) {
        if (!isNum(row.s[j])) {
          out.push(problem('DATA_BAD_TYPE', 'stat must be a finite number', 'pokemon.stats', id, base + '.s[' + j + ']'));
        }
      }
    }
    if (!Array.isArray(row.m)) {
      out.push(problem('DATA_BAD_LEARN', 'learnset m must be an array', 'pokemon.learnset', id, base + '.m'));
    } else {
      for (let i = 0; i < row.m.length; i++) {
        const entry = row.m[i];
        if (!Array.isArray(entry) || entry.length !== 2) {
          out.push(problem('DATA_BAD_LEARN', 'learnset row must be [level, moveId]', 'pokemon.learnset', id, base + '.m[' + i + ']'));
          continue;
        }
        const lvl = entry[0],
          mv = entry[1];
        if (typeof lvl !== 'number') {
          out.push(problem('DATA_BAD_TYPE', 'learn level must be a number', 'pokemon.learnset', id, base + '.m[' + i + '][0]'));
        } else if (!isInt(lvl)) {
          out.push(problem('DATA_BAD_RANGE', 'learn level must be an integer', 'pokemon.learnset', id, base + '.m[' + i + '][0]'));
        } else if (lvl < 0 || lvl > 100) {
          out.push(problem('DATA_BAD_RANGE', 'learn level must be 0..100', 'pokemon.learnset', id, base + '.m[' + i + '][0]'));
        }
        if (!nonEmpty(mv)) {
          out.push(problem('DATA_BAD_TYPE', 'learn move id must be a non-empty string', 'pokemon.learnset', id, base + '.m[' + i + '][1]'));
        } else if (movesTable && !hasOwn(movesTable, mv)) {
          out.push(problem('DATA_BAD_REF', 'unknown move ' + mv, 'pokemon.learnset', id, base + '.m[' + i + '][1]'));
        }
      }
    }
    for (const field of ['img', 'shiny', 'bk', 'bks']) {
      if (!isNum(row[field])) {
        out.push(problem('DATA_BAD_TYPE', field + ' must be a finite number', 'pokemon.sprite', id, base + '.' + field));
      } else if (row[field] < 0) {
        out.push(problem('DATA_BAD_RANGE', field + ' must be >= 0', 'pokemon.sprite', id, base + '.' + field));
      }
    }
    for (const field of ['h', 'w']) {
      if (!isNum(row[field])) {
        out.push(problem('DATA_BAD_TYPE', field + ' must be a finite number', 'pokemon.size', id, base + '.' + field));
      } else if (field === 'h' ? row[field] <= 0 : row[field] < 0) {
        out.push(problem('DATA_BAD_RANGE', field + (field === 'h' ? ' must be > 0' : ' must be >= 0'), 'pokemon.size', id, base + '.' + field));
      }
    }
    if (!Array.isArray(row.ab)) {
      out.push(problem('DATA_BAD_ABILITY', 'abilities ab must be an array', 'abilities.ref', id, base + '.ab'));
    } else {
      for (let i = 0; i < row.ab.length; i++) {
        const entry = row.ab[i];
        if (!Array.isArray(entry) || entry.length !== 2) {
          out.push(problem('DATA_BAD_ABILITY', 'ability row must be [abilityId, slot]', 'abilities.ref', id, base + '.ab[' + i + ']'));
          continue;
        }
        const aid = entry[0],
          slot = entry[1];
        if (!nonEmpty(aid)) {
          out.push(problem('DATA_BAD_TYPE', 'ability id must be a non-empty string', 'abilities.ref', id, base + '.ab[' + i + '][0]'));
        } else if (abilitiesTable && !hasOwn(abilitiesTable, aid)) {
          out.push(problem('DATA_BAD_REF', 'unknown ability ' + aid, 'abilities.ref', id, base + '.ab[' + i + '][0]'));
        }
        if (!isInt(slot) || slot < 0) {
          out.push(problem('DATA_BAD_ABILITY', 'ability slot must be an integer >= 0', 'abilities.ref', id, base + '.ab[' + i + '][1]'));
        }
      }
    }
  }
}

function checkSpecies(table, root, out) {
  const growthTable = root && isRecord(root.growth) ? root.growth : null;
  const pokemonTable = root && isRecord(root.pokemon) ? root.pokemon : null;
  for (const id of Object.keys(table)) {
    const row = table[id];
    const base = 'species.' + id;
    if (!isRecord(row)) {
      out.push(problem('DATA_BAD_ROW', 'species row is not an object', 'species.shape', id, base));
      continue;
    }
    if (!nonEmpty(row.n)) {
      out.push(problem('DATA_BAD_TYPE', 'species name must be a non-empty string', 'species.shape', id, base + '.n'));
    }
    if (typeof row.g !== 'string' || !row.g) {
      out.push(problem('DATA_BAD_TYPE', 'growth key must be a non-empty string', 'species.growth-ref', id, base + '.g'));
    } else if (growthTable && !hasOwn(growthTable, row.g)) {
      out.push(problem('DATA_BAD_REF', 'unknown growth ' + row.g, 'species.growth-ref', id, base + '.g'));
    }
    if (typeof row.base !== 'string' || !row.base) {
      out.push(problem('DATA_BAD_TYPE', 'base must be a non-empty string', 'species.base-ref', id, base + '.base'));
    } else {
      const target = pokemonTable || table;
      if (!hasOwn(target, row.base)) {
        out.push(problem('DATA_BAD_REF', 'unknown base pokemon ' + row.base, 'species.base-ref', id, base + '.base'));
      }
    }
    if (row.from === undefined) {
      out.push(problem('DATA_BAD_TYPE', 'from must be null or a species key', 'species.evo-ref', id, base + '.from'));
    } else if (row.from !== null) {
      if (!nonEmpty(row.from)) {
        out.push(problem('DATA_BAD_TYPE', 'from must be null or a species key', 'species.evo-ref', id, base + '.from'));
      } else if (!hasOwn(table, row.from)) {
        out.push(problem('DATA_BAD_REF', 'unknown species ' + row.from, 'species.evo-ref', id, base + '.from'));
      }
    }
    if (typeof row.leg !== 'boolean') {
      out.push(problem('DATA_BAD_TYPE', 'leg must be a boolean', 'species.shape', id, base + '.leg'));
    }
    if (row.evo !== undefined) {
      if (!Array.isArray(row.evo)) {
        out.push(problem('DATA_BAD_EVOLUTION', 'evo must be an array', 'species.evo', id, base + '.evo'));
      } else {
        for (let i = 0; i < row.evo.length; i++) {
          const evo = row.evo[i];
          const ep = base + '.evo[' + i + ']';
          if (!isRecord(evo)) {
            out.push(problem('DATA_BAD_EVOLUTION', 'evolution row is not an object', 'species.evo', id, ep));
            continue;
          }
          if (!nonEmpty(evo.to)) {
            out.push(problem('DATA_BAD_TYPE', 'evolution target must be a species key', 'species.evo-ref', id, ep + '.to'));
          } else if (!hasOwn(table, evo.to)) {
            out.push(problem('DATA_BAD_REF', 'unknown species ' + evo.to, 'species.evo-ref', id, ep + '.to'));
          }
          if (evo.lvl !== undefined) {
            if (typeof evo.lvl !== 'number') {
              out.push(problem('DATA_BAD_TYPE', 'evolution level must be a number', 'species.evo', id, ep + '.lvl'));
            } else if (!isInt(evo.lvl)) {
              out.push(problem('DATA_BAD_RANGE', 'evolution level must be an integer', 'species.evo', id, ep + '.lvl'));
            } else if (evo.lvl < 0 || evo.lvl > 100) {
              out.push(problem('DATA_BAD_RANGE', 'evolution level must be 0..100', 'species.evo', id, ep + '.lvl'));
            }
          }
        }
      }
    }
    if (!Array.isArray(row.mega)) {
      out.push(problem('DATA_BAD_TYPE', 'mega must be an array of strings', 'species.mega', id, base + '.mega'));
    } else {
      for (let j = 0; j < row.mega.length; j++) {
        if (!nonEmpty(row.mega[j])) {
          out.push(problem('DATA_BAD_TYPE', 'mega entry must be a non-empty string', 'species.mega', id, base + '.mega[' + j + ']'));
        }
      }
    }
    if (row.gmax === undefined) {
      out.push(problem('DATA_BAD_TYPE', 'gmax must be null or a string', 'species.gmax', id, base + '.gmax'));
    } else if (row.gmax !== null && !nonEmpty(row.gmax)) {
      out.push(problem('DATA_BAD_TYPE', 'gmax must be null or a non-empty string', 'species.gmax', id, base + '.gmax'));
    }
  }
}

function checkTypes(table, out) {
  for (const atk of Object.keys(table)) {
    const row = table[atk];
    const base = 'types.' + atk;
    if (!isRecord(row)) {
      out.push(problem('DATA_BAD_ROW', 'type row is not an object', 'types.row', atk, base));
      continue;
    }
    for (const def of Object.keys(row)) {
      const mult = row[def];
      if (!hasOwn(table, def)) {
        out.push(problem('DATA_BAD_REF', 'unknown defender type ' + def, 'types.ref', atk, base + '.' + def));
      }
      if (!isNum(mult)) {
        out.push(problem('DATA_BAD_TYPE', 'type multiplier must be a finite number', 'types.row', atk, base + '.' + def));
      } else if (mult < 0) {
        out.push(problem('DATA_BAD_RANGE', 'type multiplier must be >= 0', 'types.row', atk, base + '.' + def));
      }
    }
  }
}

function checkGrowth(table, out) {
  for (const key of Object.keys(table)) {
    const row = table[key];
    const base = 'growth.' + key;
    if (Array.isArray(row)) {
      for (let i = 0; i < row.length; i++) {
        const v = row[i];
        if (!isNum(v)) {
          out.push(problem('DATA_BAD_GROWTH', 'growth value must be a finite number', 'growth.shape', key, base + '[' + i + ']'));
        } else if (v < 0) {
          out.push(problem('DATA_BAD_RANGE', 'growth value must be >= 0', 'growth.range', key, base + '[' + i + ']'));
        }
      }
    } else if (isRecord(row)) {
      for (const field of Object.keys(row)) {
        const v = row[field];
        if (!isNum(v)) {
          out.push(problem('DATA_BAD_GROWTH', 'growth value must be a finite number', 'growth.shape', key, base + '.' + field));
        } else if (v < 0) {
          out.push(problem('DATA_BAD_RANGE', 'growth value must be >= 0', 'growth.range', key, base + '.' + field));
        }
      }
    } else {
      out.push(problem('DATA_BAD_GROWTH', 'growth row must be an array or object', 'growth.shape', key, base));
    }
  }
}

function checkAbilities(table, out) {
  for (const id of Object.keys(table)) {
    const row = table[id];
    const base = 'abilities.' + id;
    if (!isRecord(row)) {
      out.push(problem('DATA_BAD_ROW', 'ability row is not an object', 'abilities.shape', id, base));
      continue;
    }
    if (!nonEmpty(row.n)) {
      out.push(problem('DATA_BAD_TYPE', 'ability name must be a non-empty string', 'abilities.shape', id, base + '.n'));
    }
    if (typeof row.e !== 'string') {
      out.push(problem('DATA_BAD_TYPE', 'ability effect must be a string', 'abilities.shape', id, base + '.e'));
    }
  }
}

export function validateTable(name, table, ctx) {
  const out = [];
  try {
    if (!TABLE_NAMES.includes(name)) {
      out.push(problem('DATA_BAD_SHAPE', 'unknown table ' + text(name), 'schema.table', text(name), text(name)));
      return out;
    }
    if (!isRecord(table)) {
      out.push(problem('DATA_BAD_SHAPE', 'table is not an object', name + '.shape', name, name));
      return out;
    }
    const root = isRecord(ctx) ? ctx : null;
    if (name === 'moves') checkMoves(table, root, out);
    else if (name === 'pokemon') checkPokemon(table, root, out);
    else if (name === 'species') checkSpecies(table, root, out);
    else if (name === 'types') checkTypes(table, out);
    else if (name === 'growth') checkGrowth(table, out);
    else if (name === 'abilities') checkAbilities(table, out);
  } catch {
    out.push(problem('DATA_BAD_SHAPE', 'malformed table could not be fully validated', 'schema.table', text(name), text(name)));
  }
  return pushSorted(out);
}

function emptyCounts() {
  const counts = {};
  for (const name of TABLE_NAMES) counts[name] = 0;
  return counts;
}

export function validateData(data) {
  const counts = emptyCounts();
  const all = [];
  try {
    if (!isRecord(data)) {
      all.push(problem('DATA_BAD_SHAPE', 'data root is not an object', 'data.shape', 'data', ''));
      return { ok: false, problems: all, counts, truncated: false };
    }
    for (const name of TABLE_NAMES) {
      if (!hasOwn(data, name) || data[name] === undefined) {
        all.push(problem('DATA_MISSING_TABLE', 'missing table ' + name, name + '.shape', name, name));
        continue;
      }
      const table = data[name];
      if (!isRecord(table)) {
        all.push(problem('DATA_BAD_SHAPE', 'table ' + name + ' is not an object', name + '.shape', name, name));
        continue;
      }
      counts[name] = Object.keys(table).length;
      const probs = validateTable(name, table, data);
      for (let i = 0; i < probs.length; i++) all.push(probs[i]);
    }
  } catch {
    all.push(problem('DATA_BAD_SHAPE', 'malformed data could not be fully validated', 'data.shape', 'data', ''));
  }
  all.sort(compareProblems);
  const truncated = all.length > MAX_PROBLEMS;
  const problems = truncated ? all.slice(0, MAX_PROBLEMS) : all;
  return { ok: all.length === 0, problems, counts, truncated };
}

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function fnv1a(str, seed) {
  let h = (seed === undefined ? FNV_OFFSET : seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME) >>> 0;
  }
  return h >>> 0;
}

function hex8(n) {
  return ('00000000' + (n >>> 0).toString(16)).slice(-8);
}

function hex12(str) {
  const a = hex8(fnv1a(str));
  const b = hex8(fnv1a(str, (FNV_OFFSET ^ 0x9e3779b9) >>> 0));
  return a + b.slice(0, 4);
}

function canonical(v) {
  if (v === null) return 'null';
  const t = typeof v;
  if (t === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (t === 'boolean') return v ? 'true' : 'false';
  if (t === 'string') return JSON.stringify(v);
  if (t === 'undefined') return 'undefined';
  if (Array.isArray(v)) {
    const parts = [];
    for (let i = 0; i < v.length; i++) parts.push(canonical(v[i]));
    return '[' + parts.join(',') + ']';
  }
  if (t === 'object') {
    const keys = Object.keys(v).sort();
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      parts.push(JSON.stringify(k) + ':' + canonical(v[k]));
    }
    return '{' + parts.join(',') + '}';
  }
  return JSON.stringify(String(v));
}

function digestCountsTables(counts, tables) {
  let s;
  try {
    s = canonical({ counts, tables });
  } catch {
    s = '';
  }
  return hex12(s);
}

export function manifestOf(data) {
  const counts = emptyCounts();
  const tables = {};
  try {
    const root = isRecord(data) ? data : {};
    for (const name of TABLE_NAMES) {
      const raw = hasOwn(root, name) ? root[name] : null;
      if (isRecord(raw)) counts[name] = Object.keys(raw).length;
      let canon;
      try {
        canon = canonical(raw === undefined ? null : raw);
      } catch {
        canon = 'unhashable';
      }
      tables[name] = hex8(fnv1a(canon));
    }
    return { v: digestCountsTables(counts, tables), counts, tables };
  } catch {
    return { v: digestCountsTables(counts, tables), counts, tables };
  }
}

export function schemaDigest(manifest) {
  try {
    const m = isRecord(manifest) ? manifest : {};
    const counts = emptyCounts();
    const tables = {};
    for (const name of TABLE_NAMES) {
      const c = isRecord(m.counts) ? m.counts[name] : 0;
      counts[name] = isNum(c) ? c : 0;
      const t = isRecord(m.tables) ? m.tables[name] : '';
      tables[name] = typeof t === 'string' ? t : '';
    }
    return digestCountsTables(counts, tables);
  } catch {
    return digestCountsTables(emptyCounts(), {});
  }
}

export function formatProblem(p) {
  try {
    if (!isRecord(p)) return 'DATA_BAD_SHAPE: : malformed problem [schema.problem]';
    return text(p.code) + ': ' + text(p.path) + ': ' + text(p.message) + ' [' + text(p.rule) + ']';
  } catch {
    return 'DATA_BAD_SHAPE: : malformed problem [schema.problem]';
  }
}
