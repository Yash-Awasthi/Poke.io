// Named rule profiles: declarative rulesets resolved once into a frozen lookup table.
// Pure module: no DOM, no Node APIs, no randomness or clocks; iteration is sorted.
import { ARENA, STALEMATE } from './rules-arena.js';
import { CRIT } from './rules-core.js';

export const DEFAULT_RULESET = 'standard';

const MAX_PROBLEMS = 64;
const MAX_TEAM = 6;
const CATS = ['moves', 'items', 'species'];
const PREFIX_TO_CAT = { move: 'moves', item: 'items', species: 'species' };

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

function normId(value) {
  return String(value).trim().toLowerCase();
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

// Current ARENA / STALEMATE / CRIT constants flattened into finite value rules (keys sorted).
export const BASE_TABLE = deepFreeze({
  crit1: CRIT[0],
  crit2: CRIT[1],
  crit3: CRIT[2],
  crit4: CRIT[3],
  dashCharges: ARENA.dashCharges,
  dashRecharge: ARENA.dashRecharge,
  healMul: STALEMATE.healMul,
  iframe: ARENA.iframe,
  maxStacks: STALEMATE.maxStacks,
  softImmune: ARENA.soft.immune,
  softResist2: ARENA.soft.resist2,
  softStab: ARENA.soft.stab,
  softSuper: ARENA.soft.super,
  stalemateRamp: STALEMATE.ramp,
  stalemateStart: STALEMATE.start,
  stalemateStep: STALEMATE.step,
  suddenDeath: ARENA.suddenDeath,
  swapCd: ARENA.swapCd,
});

// Frozen profiles. All inherit BASE_TABLE values; clause profiles add level cap, bans and restrictions.
export const RULESETS = deepFreeze({
  standard: { values: {} },
  arena: { extends: 'standard' },
  daily: { extends: 'standard' },
  'clause-friendly': {
    extends: 'standard',
    values: { levelCap: 50 },
    ban: { moves: ['double-team', 'minimize'], species: ['mewtwo'] },
    restrict: { species: ['mew', 'celebi', 'jirachi', 'lugia', 'ho-oh', 'rayquaza', 'arceus'] },
  },
  'clause-strict': {
    extends: 'clause-friendly',
    values: { levelCap: 50 },
    ban: { moves: ['baton-pass', 'swagger'], items: ['bright-powder'] },
    restrict: { items: ['leftovers'] },
  },
});

export const RULESET_IDS = Object.freeze(Object.keys(RULESETS));

function ruleProblem(code, rule, message, id, path) {
  return Object.freeze({
    code,
    rule,
    message,
    id: String(id ?? ''),
    path: String(path ?? ''),
  });
}

function normalizeSection(section, field, id) {
  const bag = { moves: new Set(), items: new Set(), species: new Set() };
  if (section == null) return { bag };
  const addEntry = (entry, cat, at) => {
    if (typeof entry !== 'string' || !entry.trim()) {
      return ruleProblem('RULE_BAD_VALUE', field, `${field} entries must be non-empty strings`, id, at);
    }
    let text = normId(entry);
    let category = cat;
    const m = /^(move|item|species):(.*)$/.exec(text);
    if (m) {
      category = PREFIX_TO_CAT[m[1]];
      text = m[2].trim();
    }
    if (!text) return ruleProblem('RULE_BAD_VALUE', field, `${field} entry has an empty id`, id, at);
    if (!category) category = 'species';
    bag[category].add(text);
    return null;
  };
  if (Array.isArray(section)) {
    for (let i = 0; i < section.length; i++) {
      const err = addEntry(section[i], null, `${id}.${field}[${i}]`);
      if (err) return { error: err };
    }
    return { bag };
  }
  if (typeof section !== 'object') {
    return { error: ruleProblem('RULE_BAD_VALUE', field, `${field} must be an array or category object`, id, `${id}.${field}`) };
  }
  for (const key of Object.keys(section)) {
    if (!CATS.includes(key)) {
      return { error: ruleProblem('RULE_BAD_VALUE', field, `unknown ${field} category "${key}"`, id, `${id}.${field}.${key}`) };
    }
    const list = section[key];
    if (!Array.isArray(list)) {
      return { error: ruleProblem('RULE_BAD_VALUE', field, `${field}.${key} must be an array`, id, `${id}.${field}.${key}`) };
    }
    for (let i = 0; i < list.length; i++) {
      const err = addEntry(list[i], key, `${id}.${field}.${key}[${i}]`);
      if (err) return { error: err };
    }
  }
  return { bag };
}

function sortedTriple(sets) {
  return {
    moves: [...sets.moves].sort(),
    items: [...sets.items].sort(),
    species: [...sets.species].sort(),
  };
}

// Recursively resolves a profile name or declaration. Returns a resolved profile
// { id, extends, values, banned, restricted, rules } or a coded problem (has .code).
export function resolveRuleset(nameOrObject, registry = RULESETS) {
  return resolveAt(nameOrObject, registry || RULESETS, [], 'ruleset');
}

function resolveAt(spec, registry, stack, via) {
  let id;
  let prof;
  if (typeof spec === 'string') {
    id = spec;
    if (stack.includes(id)) {
      return ruleProblem('RULE_CYCLE', via, `ruleset cycle: ${stack.concat(id).join(' -> ')}`, id, stack.concat(id).join('>'));
    }
    if (!registry || !Object.prototype.hasOwnProperty.call(registry, id)) {
      return ruleProblem('RULE_UNKNOWN', via, `unknown ruleset "${id}"`, id, stack.concat(id).join('>'));
    }
    prof = registry[id];
  } else if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
    id = typeof spec.id === 'string' && spec.id.trim() ? spec.id.trim() : 'custom';
    prof = spec;
    if (stack.includes(id)) {
      return ruleProblem('RULE_CYCLE', via, `ruleset cycle: ${stack.concat(id).join(' -> ')}`, id, stack.concat(id).join('>'));
    }
  } else {
    return ruleProblem('RULE_BAD_VALUE', via, 'ruleset must be a profile name or object', '', stack.join('>') || 'ruleset');
  }
  if (!prof || typeof prof !== 'object' || Array.isArray(prof)) {
    return ruleProblem('RULE_BAD_VALUE', 'ruleset', `profile "${id}" must be an object`, id, stack.concat(id).join('>'));
  }
  const chain = stack.concat(id);

  const refs = [];
  for (const key of ['extends', 'ruleset']) {
    const raw = prof[key];
    if (raw == null) continue;
    const list = Array.isArray(raw) ? raw : [raw];
    for (let i = 0; i < list.length; i++) {
      const ref = list[i];
      if (typeof ref !== 'string' || !ref.trim()) {
        return ruleProblem('RULE_BAD_VALUE', key, `${key} entries must be ruleset names`, id, `${id}.${key}[${i}]`);
      }
      refs.push({ name: ref, key });
    }
  }

  const values = { ...BASE_TABLE };
  const banned = { moves: new Set(), items: new Set(), species: new Set() };
  const restricted = { moves: new Set(), items: new Set(), species: new Set() };
  const rules = [];
  const extendsNames = [];
  for (const ref of refs) {
    const sub = resolveAt(ref.name, registry, chain, ref.key);
    if (sub && typeof sub.code === 'string') return sub;
    for (const key of Object.keys(sub.values)) values[key] = sub.values[key];
    for (const cat of CATS) {
      for (const entry of sub.banned[cat]) banned[cat].add(entry);
      for (const entry of sub.restricted[cat]) restricted[cat].add(entry);
    }
    for (const name of sub.rules) if (!rules.includes(name)) rules.push(name);
    extendsNames.push(ref.name);
  }

  if (prof.values != null) {
    if (typeof prof.values !== 'object' || Array.isArray(prof.values)) {
      return ruleProblem('RULE_BAD_VALUE', 'values', 'values must be an object of finite numbers', id, `${id}.values`);
    }
    for (const key of Object.keys(prof.values)) {
      const value = prof.values[key];
      if (!isFiniteNumber(value)) {
        return ruleProblem('RULE_BAD_VALUE', 'values', `value "${key}" must be a finite number`, id, `${id}.values.${key}`);
      }
      values[key] = value;
    }
  }

  const banBag = normalizeSection(prof.ban, 'ban', id);
  if (banBag.error) return banBag.error;
  const unbanBag = normalizeSection(prof.unban, 'unban', id);
  if (unbanBag.error) return unbanBag.error;
  const restrictBag = normalizeSection(prof.restrict, 'restrict', id);
  if (restrictBag.error) return restrictBag.error;

  // Merge order: ban, then unban, then restrict (child layer over inherited sets).
  for (const cat of CATS) {
    for (const entry of banBag.bag[cat]) banned[cat].add(entry);
    for (const entry of unbanBag.bag[cat]) {
      banned[cat].delete(entry);
      restricted[cat].delete(entry);
    }
    for (const entry of restrictBag.bag[cat]) restricted[cat].add(entry);
  }

  if (!rules.includes(id)) rules.push(id);
  const sortedValues = {};
  for (const key of Object.keys(values).sort()) sortedValues[key] = values[key];

  return Object.freeze({
    id,
    extends: Object.freeze(extendsNames),
    values: Object.freeze(sortedValues),
    banned: deepFreeze(sortedTriple(banned)),
    restricted: deepFreeze(sortedTriple(restricted)),
    rules: Object.freeze(rules),
  });
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

function fnv1a(text, basis) {
  let h = basis >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function canonicalTriple(triple) {
  const src = triple && typeof triple === 'object' ? triple : {};
  const out = {};
  for (const cat of CATS) {
    const list = Array.isArray(src[cat]) ? src[cat].map(String) : [];
    out[cat] = [...list].sort();
  }
  return out;
}

// 16-hex FNV-1a digest over canonical sorted JSON of values, bans, restricts and rules.
export function ruleDigest(table) {
  const t = table && typeof table === 'object' ? table : {};
  const values = t.values && typeof t.values === 'object' && !Array.isArray(t.values) ? t.values : {};
  const rules = Array.isArray(t.rules) ? t.rules.map(String) : [];
  const payload = {
    values,
    banned: canonicalTriple(t.banned),
    restricted: canonicalTriple(t.restricted),
    rules,
  };
  const text = stableStringify(payload);
  const a = fnv1a(text, 0x811c9dc5);
  const b = fnv1a(`${text}#ruleset`, 0x01000193);
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

// Resolves a profile into a frozen table { id, extends, values, banned, restricted, rules, digest }.
// Resolution failures return the frozen coded problem instead.
export function buildRuleTable(profile = DEFAULT_RULESET, registry = RULESETS) {
  const resolved = resolveRuleset(profile, registry);
  if (resolved && typeof resolved.code === 'string') return deepFreeze({ ...resolved });
  const table = {
    id: resolved.id,
    extends: resolved.extends,
    values: resolved.values,
    banned: resolved.banned,
    restricted: resolved.restricted,
    rules: resolved.rules,
  };
  table.digest = ruleDigest(table);
  return deepFreeze(table);
}

function extractTeam(input) {
  if (Array.isArray(input)) return input;
  if (input && typeof input === 'object') {
    if (Array.isArray(input.party)) return input.party;
    if (Array.isArray(input.team)) return input.team;
  }
  return null;
}

function lookupSets(triple) {
  const src = triple && typeof triple === 'object' ? triple : {};
  const out = {};
  for (const cat of CATS) {
    const list = Array.isArray(src[cat]) ? src[cat] : [];
    out[cat] = new Set(list.map(normId));
  }
  return out;
}

// Validates a team (mon view array or player with party/team) against a rule table.
// Returns { ok, problems } where each problem is { code, rule, message, id, path }.
export function validateTeam(team, table = DEFAULT_RULESET, data = {}) {
  /** @type {any} */
  const cfg = data && typeof data === 'object' ? data : {};
  const resolved = typeof table === 'string' ? buildRuleTable(table) : table;
  const valid = resolved && typeof resolved === 'object' && typeof resolved.code !== 'string';
  const tableId = valid && typeof resolved.id === 'string' ? resolved.id : DEFAULT_RULESET;
  /** @type {any} */
  const values = valid && resolved.values && typeof resolved.values === 'object' ? resolved.values : BASE_TABLE;
  const banned = lookupSets(valid ? resolved.banned : null);
  const restricted = lookupSets(valid ? resolved.restricted : null);

  const problems = [];
  const add = (code, kind, message, id, path) => {
    if (problems.length >= MAX_PROBLEMS) return;
    problems.push(Object.freeze({ code, rule: `${tableId}.${kind}`, message, id: String(id), path }));
  };
  const finish = () => Object.freeze({ ok: problems.length === 0, problems: Object.freeze(problems) });

  const list = extractTeam(team);
  const maxTeam = isFiniteNumber(cfg.maxTeamSize) ? cfg.maxTeamSize : MAX_TEAM;
  if (!list || list.length === 0) {
    add('TEAM_SIZE', 'team', `team must have at least 1 Pokemon (maximum ${maxTeam})`, 'team', 'team');
    return finish();
  }
  if (list.length > maxTeam) {
    add('TEAM_SIZE', 'team', `team has ${list.length} Pokemon; maximum is ${maxTeam}`, 'team', 'team');
  }

  const levelCap = isFiniteNumber(values.levelCap) ? values.levelCap : isFiniteNumber(cfg.levelCap) ? cfg.levelCap : null;
  const seenSpecies = new Set();
  const seenItems = new Set();
  let restrictedSpecies = 0;
  let restrictedItems = 0;
  let restrictedMoves = 0;

  for (let i = 0; i < list.length && problems.length < MAX_PROBLEMS; i++) {
    const mon = list[i];
    if (!mon || typeof mon !== 'object') continue;

    const sp = typeof mon.sp === 'string' && mon.sp.trim() ? normId(mon.sp) : '';
    if (sp) {
      if (banned.species.has(sp)) add('SPECIES_BANNED', 'species', `species "${sp}" is banned`, sp, `team[${i}].sp`);
      if (restricted.species.has(sp)) {
        restrictedSpecies++;
        if (restrictedSpecies > 1) {
          add('SPECIES_RESTRICTED', 'species', `species "${sp}" is restricted; only 1 allowed`, sp, `team[${i}].sp`);
        }
      }
      if (seenSpecies.has(sp)) add('SPECIES_DUP', 'species', `species "${sp}" appears more than once`, sp, `team[${i}].sp`);
      seenSpecies.add(sp);
    }

    const item = typeof mon.item === 'string' && mon.item.trim() ? normId(mon.item) : '';
    if (item) {
      if (banned.items.has(item)) add('ITEM_BANNED', 'item', `item "${item}" is banned`, item, `team[${i}].item`);
      if (restricted.items.has(item)) {
        restrictedItems++;
        if (restrictedItems > 1) {
          add('ITEM_RESTRICTED', 'item', `item "${item}" is restricted; only 1 allowed`, item, `team[${i}].item`);
        }
      }
      if (seenItems.has(item)) add('ITEM_DUP', 'item', `item "${item}" appears more than once`, item, `team[${i}].item`);
      seenItems.add(item);
    }

    const lvl = typeof mon.lvl === 'number' ? mon.lvl : Number(mon.lvl);
    if (levelCap != null && Number.isFinite(lvl) && lvl > levelCap) {
      add('LEVEL_CAP', 'level', `level ${lvl} exceeds cap ${levelCap}`, sp || String(lvl), `team[${i}].lvl`);
    }

    if (Array.isArray(mon.moves)) {
      for (let j = 0; j < mon.moves.length && problems.length < MAX_PROBLEMS; j++) {
        const raw = mon.moves[j];
        if (typeof raw !== 'string' || !raw.trim()) continue;
        const move = normId(raw);
        if (banned.moves.has(move)) add('MOVE_BANNED', 'move', `move "${move}" is banned`, move, `team[${i}].moves[${j}]`);
        if (restricted.moves.has(move)) {
          restrictedMoves++;
          if (restrictedMoves > 1) {
            add('MOVE_RESTRICTED', 'move', `move "${move}" is restricted; only 1 allowed`, move, `team[${i}].moves[${j}]`);
          }
        }
      }
    }
  }
  return finish();
}

export function formatRuleProblem(p) {
  if (!p || typeof p !== 'object') return 'RULE_BAD_VALUE: rule: unknown rule problem';
  return `${p.code}: ${p.rule}: ${p.message}`;
}
