// Persistent wanderer stables: a human beating a wandering trainer grows that rival's next party.
// Deterministic features only: no RNG draws, no Date, no DOM, no profile or storage writes.
import { STABLE, stableKey, stableRoster, stableStep, hash32 } from '../trainers.js';

export const STAB = Object.freeze({
  rowCap: 6,
  winsCap: 99,
  levelCap: 60,
  growEvery: 2,
  maxTier: 3,
  feedEvery: 2,
});

const TIERS = Object.freeze(['easy', 'normal', 'hard', 'ace']);
const LEVEL_ADD = 6;

const STATES = new WeakMap();
const WORLDS = new Set();

function optsOff(world) {
  return !!(world && world.opts && world.opts.trainerStables === false);
}

function baseTierOf(tier) {
  if (typeof tier === 'string') {
    const i = TIERS.indexOf(tier);
    return i >= 0 ? i : 1;
  }
  return 1;
}

function clampInt(v, lo, hi) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function newRow(region, idx, baseTier) {
  return {
    region,
    idx,
    wins: 0,
    tier: clampInt(baseTier, 0, STAB.maxTier),
    levels: 0,
    roster: 1,
  };
}

function passFor(world, tag, payload) {
  if (tag !== 'team') return undefined;
  if (!world || typeof world !== 'object' || optsOff(world)) return undefined;
  const st = STATES.get(world);
  if (!st || st.on !== true) return undefined;
  const t = payload && payload.t;
  const npc = t && t.npc;
  if (!npc || npc.kind !== 'wanderer') return undefined;
  if (!Number.isFinite(Number(npc.region)) || !Number.isFinite(Number(npc.idx))) return undefined;
  const region = Math.trunc(Number(npc.region));
  const idx = Math.trunc(Number(npc.idx));
  const key = stableKey(region, idx);
  let row = st.rows.get(key);
  if (!row) {
    row = newRow(region, idx, baseTierOf(npc.tier !== undefined ? npc.tier : payload.tier));
    st.rows.set(key, row);
  }
  if (row.wins <= 0) return undefined;
  const baseTeam = Array.isArray(payload.team) ? payload.team : [];
  const baseCopy = baseTeam.map(m => (m && typeof m === 'object' ? { ...m } : m));
  const species = world.d && world.d.species ? world.d.species : null;
  const seed = world.seed ?? 0;
  const grown = stableRoster(row, baseCopy, species, (...parts) => hash32(seed, region, idx, ...parts));
  for (let i = 0; i < grown.length; i++) {
    const orig = baseCopy[i];
    const m = grown[i];
    if (!orig || !m || typeof m !== 'object') continue;
    let changed = false;
    if (m.sp !== orig.sp) {
      if (typeof world.maxDepth !== 'function' || !(world.maxDepth(m.sp) >= 0)) {
        m.sp = orig.sp;
      } else {
        changed = true;
      }
    }
    if (changed) {
      let form = m.form;
      if (typeof world.formFor === 'function') {
        try {
          const f = world.formFor(m.sp, m.rf);
          if (f !== undefined) form = f;
        } catch {
          form = m.form;
        }
      }
      if (Object.hasOwn(m, 'form') && form !== undefined) m.form = form;
      if (typeof world.startMoves === 'function') {
        try {
          const mv = world.startMoves(form, m.lvl);
          if (Array.isArray(mv)) m.moves = mv;
          else if (Array.isArray(m.moves)) m.moves = m.moves.slice();
        } catch {
          if (Array.isArray(m.moves)) m.moves = m.moves.slice();
        }
      } else if (Array.isArray(m.moves)) {
        m.moves = m.moves.slice();
      }
    } else if (Array.isArray(m.moves)) {
      m.moves = m.moves.slice();
    }
  }
  const tierName = TIERS[clampInt(row.tier, 0, STAB.maxTier)];
  return { team: grown, tier: tierName };
}

export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  STATES.set(world, { on: true, rows: new Map() });
  WORLDS.add(world);
  if (typeof world.featurePass !== 'function') {
    try {
      Object.defineProperty(world, 'featurePass', {
        configurable: true,
        writable: true,
        enumerable: false,
        value: function (id, tag, payload) {
          if (id !== 'trainer-stables') return undefined;
          const host = this && typeof this === 'object' && STATES.has(this) ? this : world;
          return passFor(host, tag, payload);
        },
      });
    } catch {
      // Frozen host: the registry may still call the exported pass directly.
    }
  } else if (!world.featurePass.p2cStables) {
    try {
      const prev = world.featurePass;
      const forward = function (id, tag, payload) {
        const host = this && typeof this === 'object' && STATES.has(this) ? this : world;
        if (id === 'trainer-stables') return passFor(host, tag, payload);
        return prev.call(host, id, tag, payload);
      };
      forward.p2cStables = true;
      Object.defineProperty(world, 'featurePass', { configurable: true, writable: true, enumerable: false, value: forward });
    } catch {
      // Host refuses the wrap: passFor stays reachable through the exported pass.
    }
  }
}

function resolveWorld(payload) {
  if (payload && payload.world && STATES.has(payload.world)) return payload.world;
  const t = payload && payload.t;
  if (t && typeof t === 'object') {
    for (const w of WORLDS) {
      const ps = w && w.players;
      if (!ps) continue;
      if (typeof ps.get === 'function' && t.id !== undefined && ps.get(t.id) === t) return w;
      if (typeof ps.values === 'function') {
        for (const q of ps.values()) if (q === t) return w;
      }
    }
  }
  if (WORLDS.size === 1) {
    for (const w of WORLDS) return w;
  }
  return null;
}

export function pass(tag, payload, world) {
  const w = world && typeof world === 'object' ? world : resolveWorld(payload);
  return passFor(w, tag, payload);
}

export function onEvent(world, ev) {
  if (!world || typeof world !== 'object' || !ev || ev.k !== 'ko') return;
  if (optsOff(world)) return;
  const st = STATES.get(world);
  if (!st || st.on !== true) return;
  if (ev.by === undefined || ev.by === null || ev.by === 0) return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const victim = players.get(ev.id);
  const npc = victim && victim.npc;
  if (!npc || npc.kind !== 'wanderer') return;
  const killer = players.get(ev.by);
  if (!killer || killer.bot || killer.wild || killer.npc || killer.dead) return;
  if (!Number.isFinite(Number(npc.region)) || !Number.isFinite(Number(npc.idx))) return;
  const region = Math.trunc(Number(npc.region));
  const idx = Math.trunc(Number(npc.idx));
  const key = stableKey(region, idx);
  let row = st.rows.get(key);
  if (!row) {
    row = newRow(region, idx, baseTierOf(npc.tier));
    st.rows.set(key, row);
  }
  const next = stableStep(row);
  row.wins = Math.min(STAB.winsCap, next.wins);
  row.tier = Math.min(STAB.maxTier, Math.max(0, next.tier));
  row.roster = Math.min(STABLE.size, Math.max(1, next.roster));
  row.levels = Math.min(LEVEL_ADD, row.wins);
  if (row.wins % STAB.feedEvery === 0 && Array.isArray(world.fx)) {
    const raw = typeof npc.name === 'string' && npc.name ? npc.name : victim.name || 'Wanderer';
    let s = `${raw} is training harder after ${row.wins} wins.`;
    if (s.length > 120) s = s.slice(0, 120);
    world.fx.push({ k: 'feed', s });
  }
}

export function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = STATES.get(world);
  if (!st || !st.rows || st.rows.size === 0) return undefined;
  const rows = [];
  for (const row of st.rows.values()) {
    if (!row || row.wins <= 0) continue;
    rows.push(row);
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => a.region - b.region || a.idx - b.idx);
  const s = [];
  for (let i = 0; i < rows.length && i < STAB.rowCap; i++) {
    const row = rows[i];
    s.push([clampInt(row.region, 0, 9999), clampInt(row.idx, 0, 99), clampInt(row.wins, 1, STAB.winsCap), clampInt(row.tier, 0, STAB.maxTier), clampInt(row.roster, 1, STABLE.size)]);
  }
  return s.length ? { s } : undefined;
}

export function stableOf(world, region, idx) {
  if (!world || typeof world !== 'object') return null;
  const st = STATES.get(world);
  if (!st || !st.rows) return null;
  const key = stableKey(region, idx);
  const row = st.rows.get(key);
  if (!row) return null;
  return Object.freeze({
    wins: clampInt(row.wins, 0, STAB.winsCap),
    tier: clampInt(row.tier, 0, STAB.maxTier),
    roster: clampInt(row.roster, 1, STABLE.size),
  });
}

export default { id: 'trainer-stables', on: true, init, pass, onEvent, snapshot, stableOf, STAB };
