import { KEEP, cleanMyst, clampInt, clampStep, regionOfSite } from './store.js';

/**
 * A trainer may restore only while alive, human, in a non-BR world that is not
 * over, and only when the player object is the one registered in world.players.
 */
export function ready(world, p) {
  if (!world || typeof world !== 'object' || !p) return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return false;
  if (players.get(p.id) !== p) return false;
  if (p.dead || p.wild || p.npc || p.bot) return false;
  if (world.over) return false;
  if (world.mode === 'br') return false;
  return true;
}

/** Push a personal text cue to the world fx queue when it exists. */
export function say(world, me, text) {
  if (!Array.isArray(world?.fx)) return;
  const id = me?.id ?? 0;
  world.fx.push({ k: 'txt', id, s: text });
}

/**
 * Union validated ids into me[key] without disturbing existing entries or
 * order. Returns the number of newly added ids. Only writes the array field.
 */
function applyIds(me, key, incoming) {
  const cur = me[key];
  const had = Array.isArray(cur);
  const list = had ? cur.filter(Number.isInteger) : [];
  const have = new Set(list);
  let added = 0;
  for (const id of incoming) {
    if (have.has(id)) continue;
    have.add(id);
    list.push(id);
    added++;
  }
  if (!had || added > 0 || list.length !== cur.length) me[key] = list;
  return added;
}

/**
 * Merge mystery steps element-wise with max, preserving existing progress.
 * Returns the number of entries that increased.
 */
function applyMyst(me, mystIn) {
  const cur = me.myst;
  if (!Array.isArray(cur) || cur.length !== KEEP.mystLen) {
    me.myst = cleanMyst(cur);
  }
  let added = 0;
  for (let i = 0; i < KEEP.mystLen; i++) {
    const prev = me.myst[i];
    const old = clampStep(prev | 0);
    const want = clampStep(mystIn[i] | 0);
    const v = Math.max(old, want);
    if (v !== old) {
      me.myst[i] = v;
      added++;
    } else if (prev !== v) {
      me.myst[i] = v;
    }
  }
  return added;
}

/**
 * Advance any step-2 mystery to the final step when a site in that region is
 * already discovered, matching stepMysteries so it will not pay again.
 */
function settleMysteries(me) {
  if (!Array.isArray(me.disc) || !me.disc.length) return 0;
  if (!Array.isArray(me.myst) || me.myst.length !== KEEP.mystLen) return 0;
  const regions = new Set();
  for (const id of me.disc) {
    const r = regionOfSite(id);
    if (r >= 0) regions.add(r);
  }
  let promoted = 0;
  for (const r of regions) {
    if (me.myst[r] === 2) {
      me.myst[r] = KEEP.mystMax;
      promoted++;
    }
  }
  return promoted;
}

/**
 * Merge a validated ledger into a player record. Writes only the disc, relics
 * and myst fields and returns how many items were newly restored.
 */
export function mergeLedger(me, ledger) {
  const disc = Array.isArray(ledger?.disc) ? ledger.disc : [];
  const relics = Array.isArray(ledger?.relics) ? ledger.relics : [];
  const myst = cleanMyst(ledger?.myst);
  const newDisc = applyIds(me, 'disc', disc);
  const newRelic = applyIds(me, 'relics', relics);
  const newMyst = applyMyst(me, myst);
  settleMysteries(me);
  return { disc: newDisc, relic: newRelic, myst: newMyst };
}

/** Count integer entries in an array, clamped to [0, max]. */
function countIds(list, max) {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const v of list) {
    if (Number.isInteger(v)) n++;
  }
  return clampInt(n, 0, max);
}

/** Count positive mystery-step entries, clamped to [0, KEEP.mystLen]. */
function countMyst(list) {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const v of list) {
    if (Number.isFinite(v) && v > 0) n++;
  }
  return clampInt(n, 0, KEEP.mystLen);
}

/** Build the compact snapshot row for one human player. */
export function rowFor(p, appliedSet) {
  const pid = p.id | 0;
  const flag = appliedSet && appliedSet.has(p.id) ? 1 : 0;
  return [pid, flag, countIds(p.disc, KEEP.maxDisc), countIds(p.relics, KEEP.maxRelic), countMyst(p.myst)];
}
