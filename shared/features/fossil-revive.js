// Fossil revival: turn a dug fossil into a real party or PC Pokemon in town.
// Shared by client and server: zero world.rand(), zero Math.random, zero Date,
// no DOM and no Node APIs. Per-world state lives in a WeakMap keyed by the world
// so feature snapshots never touch world.featureState. Consumes p.fossils written
// by fossil-dig and creates Pokemon only through world.makeMon / world.giveMon.

import { BOND } from '../friendship.js';

const REVIVE_CD = 10;
const REVIVE_LVL = 10;
const HUMANS_MAX = 4;
const NAME_MAX = 14;
const DEFAULT_NAME = 'Fossil';

const TXT = Object.freeze({
  noTown: 'Take your fossils to a town to revive them.',
  noFossil: 'No fossils in your pouch — dig on rock, cave, sand or ash first.',
  cool: (s) => `Revive cooldown: ${s}s`,
  started: (name) => `Revived ${name}! Joined your party.`,
  toPc: (name, box) => `Revived ${name}! Sent to PC box ${box}.`,
  bad: (which) => (which === 'fail'
    ? 'That fossil cannot be revived.'
    : 'That fossil is unrecognisable.'),
});

// WeakMap world -> { rows: Map<pid, { cdUntil, revived }> }.
const STATES = new WeakMap();

// Object-like guard for WeakMap keys and world field access.
function isWorld(world) {
  return !!world && (typeof world === 'object' || typeof world === 'function');
}

// Finite world clock in seconds; missing or non-finite time reads as zero.
function nowOf(world) {
  return Number.isFinite(world?.time) ? world.time : 0;
}

// Real trainer predicate: has an id and is not a wild mon, NPC or bot.
function human(p) {
  return !!p && p.id != null && !p.wild && !p.npc && !p.bot;
}

// Living human predicate used by the shared snapshot rows.
function livingHuman(p) {
  return human(p) && !p.dead;
}

// Look up or create the WeakMap state bucket for a world.
function stateOf(world) {
  if (!isWorld(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map() };
    STATES.set(world, st);
  }
  return st;
}

// Read the WeakMap state bucket without creating one.
function peekState(world) {
  if (!isWorld(world)) return null;
  return STATES.get(world) || null;
}

// Fresh per-player revive row.
function makeRow() {
  return { cdUntil: 0, revived: 0 };
}

// Look up or create a player's revive row inside a state bucket.
function rowOf(st, pid) {
  if (!st || !st.rows) return null;
  let row = st.rows.get(pid);
  if (!row) {
    row = makeRow();
    st.rows.set(pid, row);
  }
  return row;
}

// Read a player's revive row without creating one.
function peekRow(st, pid) {
  if (!st || !st.rows) return null;
  return st.rows.get(pid) || null;
}

// Read the world's players map without assuming its shape.
function playersOf(world) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return null;
  return players;
}

// Own species table from the world data, tolerating fake worlds without one.
function speciesTable(world) {
  const d = world && world.d;
  if (!d || typeof d !== 'object') return null;
  const species = d.species;
  if (!species || typeof species !== 'object') return null;
  return species;
}

// Resolve a species record by own key from world.d.species.
function speciesRecord(world, sp) {
  if (typeof sp !== 'string' || !sp) return null;
  const table = speciesTable(world);
  if (!table) return null;
  if (!Object.prototype.hasOwnProperty.call(table, sp)) return null;
  const rec = table[sp];
  return rec && typeof rec === 'object' ? rec : null;
}

// Species existence check before makeMon is allowed to fall back to a starter.
function hasSpecies(world, sp) {
  return !!speciesRecord(world, sp);
}

// Display name for a revived fossil's species, capped to NAME_MAX characters.
function speciesName(world, sp) {
  const rec = typeof sp === 'string' && sp ? speciesRecord(world, sp) : null;
  const raw = rec && rec.n ? rec.n : sp || DEFAULT_NAME;
  return String(raw).slice(0, NAME_MAX);
}

// Read the player's fossil pouch while tolerating a missing or malformed value.
function pouchOf(p) {
  if (!p || !Array.isArray(p.fossils)) return [];
  return p.fossils;
}

// Oldest fossil in the pouch is the first entry; non-string entries are invalid.
function oldestFossil(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const head = list[0];
  if (typeof head !== 'string' || !head) return null;
  return head;
}

// Resolve the oldest fossil into a known species id, or null when unusable.
function resolveFossil(world, list) {
  const sp = oldestFossil(list);
  if (!sp) return null;
  if (!hasSpecies(world, sp)) return null;
  return sp;
}

// Check whether the trainer stands within a town's revival range.
function townAt(world, p) {
  if (!world || typeof world.nearTown !== 'function') return null;
  const town = world.nearTown(p.x, p.y);
  return town || null;
}

// Whole seconds of revive cooldown remaining, never negative.
function leftSeconds(row, now) {
  const until = row && Number.isFinite(row.cdUntil) ? row.cdUntil : 0;
  const raw = Math.ceil(until - now);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return raw;
}

// Build the makeMon extra object with deterministic salt and starting bond.
function monExtra(p) {
  return { id: p.id, bd: BOND.start };
}

// Create the revived Pokemon through the world's public makeMon method.
function buildMon(world, p, sp) {
  if (!world || typeof world.makeMon !== 'function') return null;
  const mon = world.makeMon(sp, REVIVE_LVL, monExtra(p));
  return mon || null;
}

// Place the mon in party or PC through the world's public giveMon method.
function placeMon(world, p, mon) {
  if (!mon || !world || typeof world.giveMon !== 'function') return null;
  const give = world.giveMon(p, mon);
  return give || null;
}

// Compose the success narration from the placement result.
function reviveLine(name, give) {
  if (give && give.to === 'pc') return TXT.toPc(name, give.box);
  return TXT.started(name);
}

// Stored revive counter for a row, tolerating missing state.
function revivedOf(row) {
  if (!row || !Number.isFinite(row.revived)) return 0;
  return row.revived;
}

// Pouch length for snapshot rows, tolerating missing or malformed pouches.
function pouchCount(p) {
  return p && Array.isArray(p.fossils) ? p.fossils.length : 0;
}

// Start the revive cooldown and count the revival on the player's row.
function markRevived(row, now) {
  row.cdUntil = now + REVIVE_CD;
  const prev = Number.isFinite(row.revived) ? Math.floor(row.revived) : 0;
  const next = prev + 1;
  row.revived = next;
  return next;
}

// Remove the consumed head fossil and advance the personal revive counter.
function consumeFossil(p, list) {
  p.fossils = list.slice(1);
  const prev = Number.isFinite(p.fossilRevived) ? Math.floor(p.fossilRevived) : 0;
  const next = prev + 1;
  p.fossilRevived = next;
  return next;
}

// Push one personal text effect, tolerating worlds without an fx array.
function pushTxt(world, p, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p ? p.id : null, s: String(s) });
}

// Push a refusal line and report failure to the attempt helper.
function refuse(world, p, s) {
  pushTxt(world, p, s);
  return false;
}

// Run the revive checks in contract order and perform the first legal revival.
function attemptRevive(world, p) {
  const town = townAt(world, p);
  if (!town) return refuse(world, p, TXT.noTown);

  const list = pouchOf(p);
  if (!list.length) return refuse(world, p, TXT.noFossil);

  const now = nowOf(world);
  const st = stateOf(world);
  if (!st) return false;
  const row = rowOf(st, p.id);
  if (!row) return false;

  const left = leftSeconds(row, now);
  if (left > 0) return refuse(world, p, TXT.cool(left));

  const sp = resolveFossil(world, list);
  if (!sp) return refuse(world, p, TXT.bad('unknown'));

  const mon = buildMon(world, p, sp);
  if (!mon) return refuse(world, p, TXT.bad('fail'));

  const give = placeMon(world, p, mon);
  if (!give) return false;

  consumeFossil(p, list);
  markRevived(row, now);

  const name = speciesName(world, sp);
  pushTxt(world, p, reviveLine(name, give));
  return true;
}

// Numeric portion of a player id for deterministic snapshot ordering.
function idNumber(id) {
  const n = Number(id);
  return Number.isFinite(n) ? n : 0;
}

// Deterministic human ordering by id, then by string form as a tie-breaker.
function compareHumans(a, b) {
  const diff = idNumber(a.id) - idNumber(b.id);
  if (diff !== 0) return diff;
  const sa = String(a.id);
  const sb = String(b.id);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

// Collect living humans sorted by id and capped at HUMANS_MAX.
function humanList(world) {
  const out = [];
  const players = playersOf(world);
  if (!players) return out;
  for (const q of players.values()) {
    if (!livingHuman(q)) continue;
    out.push(q);
  }
  out.sort(compareHumans);
  if (out.length > HUMANS_MAX) out.length = HUMANS_MAX;
  return out;
}

// Compact snapshot row for one living human: [id, revived, pouchCount, cooldownLeft].
function snapshotRow(st, q, now) {
  const row = peekRow(st, q.id);
  const revived = revivedOf(row);
  const pouch = pouchCount(q);
  const left = leftSeconds(row, now);
  return [q.id, revived, pouch, left];
}

// Create the per-world WeakMap state bucket for object or function worlds.
export function init(world) {
  stateOf(world);
}

// Message predicate: every other op is ignored silently.
function isReviveOp(msg) {
  return !!msg && msg.op === 'revive';
}

// World gate for revive inputs: object-like, running and not battle royale.
function canRevive(world) {
  if (!isWorld(world)) return false;
  if (world.over || world.mode === 'br') return false;
  return true;
}

// Handle a revive input message for a human trainer.
// Unknown ops, non-human rows, finished worlds and battle-royale mode are silent.
export function input(world, p, msg) {
  if (!isReviveOp(msg)) return false;
  if (!human(p)) return false;
  if (!canRevive(world)) return false;
  return attemptRevive(world, p);
}

// Per-world snapshot fragment for the client HUD: one row per living human.
// Returns undefined when the world has no state, no players map, or no humans.
export function snapshot(world) {
  if (!isWorld(world)) return undefined;
  const st = peekState(world);
  if (!st) return undefined;
  if (!playersOf(world)) return undefined;
  const now = nowOf(world);
  const list = humanList(world);
  const rows = [];
  for (const q of list) {
    rows.push(snapshotRow(st, q, now));
  }
  if (!rows.length) return undefined;
  return { r: rows };
}

export default { id: 'fossil-revive', on: true, init, input, snapshot };
