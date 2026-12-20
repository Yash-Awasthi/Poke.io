// Contract DAG definitions and pure helpers. Deterministic, no world/RNG/DOM access.
import { hash32 } from './social.js';

const KINDS = new Set(['region', 'site', 'relic', 'town', 'ko', 'catch']);
const LOC = new Set(['region', 'town']);

function step(id, kind, target, need, after, optional) {
  return { id, kind, target, need, after, optional };
}

function freezeDef(def) {
  for (const s of def.steps) {
    Object.freeze(s.after);
    Object.freeze(s);
  }
  Object.freeze(def.steps);
  return Object.freeze(def);
}

export const CONTRACTS = Object.freeze(
  [
    {
      id: 'first-steps',
      title: 'First Steps',
      steps: [
        step('greet', 'region', 0, 1, [], false),
        step('scout', 'site', 0, 1, ['greet'], false),
        step('checkin', 'town', 1, 1, ['scout'], false),
        step('bonus-catch', 'catch', 0, 1, ['scout'], true),
      ],
    },
    {
      id: 'relic-seek',
      title: 'Relic Seek',
      steps: [
        step('enter', 'region', 1, 1, [], false),
        step('collect', 'relic', 0, 2, ['enter'], false),
        step('report', 'town', 2, 1, ['collect'], false),
        step('side-ko', 'ko', 0, 1, ['enter'], true),
      ],
    },
    {
      id: 'town-watch',
      title: 'Town Watch',
      steps: [step('arrive', 'town', 2, 1, [], false), step('spar', 'ko', 0, 2, ['arrive'], false), step('scout', 'site', 0, 2, ['spar'], false), step('side-round', 'region', 0, 1, ['spar'], true)],
    },
    {
      id: 'harbor-run',
      title: 'Harbor Run',
      steps: [
        step('reach', 'region', 2, 1, [], false),
        step('gather', 'relic', 0, 1, ['reach'], false),
        step('catch-two', 'catch', 0, 2, ['gather'], false),
        step('side-town', 'town', 1, 1, ['reach'], true),
      ],
    },
    {
      id: 'field-survey',
      title: 'Field Survey',
      steps: [
        step('start', 'region', 3, 1, [], false),
        step('sites', 'site', 0, 3, ['start'], false),
        step('town-stop', 'town', 1, 1, ['sites'], false),
        step('side-relic', 'relic', 0, 1, ['start'], true),
      ],
    },
    {
      id: 'battle-circuit',
      title: 'Battle Circuit',
      steps: [step('open', 'town', 1, 1, [], false), step('kos', 'ko', 0, 3, ['open'], false), step('region-end', 'region', 3, 1, ['kos'], false), step('side-catch', 'catch', 0, 1, ['open'], true)],
    },
  ].map(freezeDef),
);

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Deterministic pick for a player position in a region; idx breaks ties locally.
export function contractFor(seed, region, idx = 0) {
  const i = hash32(seed ?? 0, region ?? 0, idx ?? 0) % CONTRACTS.length;
  return CONTRACTS[i] || CONTRACTS[0];
}

// Shape check: unique ids, known kinds, existing `after` refs and an acyclic graph.
export function validateContract(def) {
  try {
    if (!def || typeof def !== 'object') return false;
    if (typeof def.id !== 'string' || !def.id) return false;
    if (!Array.isArray(def.steps) || def.steps.length === 0) return false;
    const ids = new Set();
    for (const s of def.steps) {
      if (!s || typeof s !== 'object') return false;
      if (typeof s.id !== 'string' || !s.id || ids.has(s.id)) return false;
      ids.add(s.id);
      if (!KINDS.has(s.kind)) return false;
      if (!Number.isFinite(s.target) || !Number.isFinite(s.need) || s.need < 1) return false;
      if (typeof s.optional !== 'boolean') return false;
      if (!Array.isArray(s.after)) return false;
    }
    for (const s of def.steps) {
      for (const a of s.after) {
        if (typeof a !== 'string' || !ids.has(a) || a === s.id) return false;
      }
    }
    return topoOrder(def) !== null;
  } catch {
    return false;
  }
}

// Dependency order (Kahn); ties resolve by definition order so the output is stable. Null on cycle.
export function topoOrder(def) {
  const steps = def?.steps;
  if (!Array.isArray(steps)) return null;
  const ids = [];
  const index = new Map();
  for (const s of steps) {
    if (!s || typeof s.id !== 'string' || !s.id || index.has(s.id)) return null;
    index.set(s.id, ids.length);
    ids.push(s.id);
  }
  const indeg = new Array(steps.length).fill(0);
  const next = steps.map(() => []);
  for (let i = 0; i < steps.length; i++) {
    const after = Array.isArray(steps[i].after) ? steps[i].after : [];
    for (const a of after) {
      const j = index.get(a);
      if (j === undefined) return null;
      next[j].push(i);
      indeg[i]++;
    }
  }
  const out = [];
  const used = new Array(steps.length).fill(false);
  for (let k = 0; k < steps.length; k++) {
    let pick = -1;
    for (let i = 0; i < steps.length; i++) {
      if (!used[i] && indeg[i] === 0) {
        pick = i;
        break;
      }
    }
    if (pick < 0) return null;
    used[pick] = true;
    out.push(ids[pick]);
    for (const n of next[pick]) indeg[n]--;
  }
  return out;
}

// True when the current signals satisfy this step. Location kinds match target ids; the rest count need.
export function stepDone(def, step, signals) {
  if (!step || typeof step !== 'object' || !signals || typeof signals !== 'object') return false;
  const kind = step.kind;
  if (LOC.has(kind)) return signals[kind] != null && num(signals[kind]) === num(step.target);
  if (!KINDS.has(kind)) return false;
  const need = Math.max(1, Math.floor(num(step.need) || 1), Math.floor(num(step.target)));
  return num(signals[kind]) >= need;
}
