// 49-2a radar-chain: same-species KO/catch chains with milestone orb drops.
// Chain progress lives on p.radarChain so it survives between credited events.
// Narration counters (links, fed) live in per-world state keyed by player id.

const CHAIN_STEP = 5;
const RARE_EVERY = 15;
const FEED_AT = 10;
const ORB_DX = 26;
const HUMANS_MAX = 4;
const NAME_MAX = 14;

const TXT = Object.freeze({
  extended: (name, n, best) => `${name} chain ${n} (best ${best}).`,
  started: (name) => `${name} chain started.`,
  milestone: (name, n, kind) => `Chain milestone x${n} ${name}: ${kind === 'rare-candy' ? 'Rare Candy' : 'EXP orb'} dropped!`,
  broken: (best) => `Chain broken by a knockout — best x${best}.`,
  inspect: (n, name, best) => `Chain x${n} ${name} — best x${best}; reward every ${CHAIN_STEP}, Rare Candy every ${RARE_EVERY}.`,
  inspectEmpty: () => 'No active chain — KO or catch the same species repeatedly.',
  feed: (who, name) => `${who} chained ${FEED_AT} ${name}!`,
});

// Per-world narration state: { rows: Map<playerId, { links, fed }> }.
const states = new WeakMap();

// ---------------------------------------------------------------- primitives

function isObj(v) {
  return !!v && typeof v === 'object';
}

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function whole(v) {
  return Math.floor(finite(v));
}

function nonNeg(v) {
  return Math.max(0, whole(v));
}

function validSpecies(sp) {
  return typeof sp === 'string' && sp.length > 0;
}

// True for trainers only: not wild, not an NPC, not a bot, and with an id.
function human(p) {
  return !!p && p.id != null && !p.wild && !p.npc && !p.bot;
}

function livingHuman(p) {
  return human(p) && !p.dead;
}

// Species display name, trimmed to the shared name budget.
function spName(world, sp) {
  const species = world && world.d && world.d.species;
  const entry = species && sp != null ? species[sp] : null;
  return String((entry && entry.n) || sp || 'Wild').slice(0, NAME_MAX);
}

function trainerName(p) {
  return String((p && p.name) || 'Trainer').slice(0, NAME_MAX);
}

// Personal narration line, guarded against worlds without an fx list.
function pushTxt(world, id, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return false;
  world.fx.push({ k: 'txt', id, s });
  return true;
}

// World-wide feed line, guarded against worlds without an fx list.
function pushFeed(world, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return false;
  world.fx.push({ k: 'feed', s });
  return true;
}

// ------------------------------------------------------------- state + rows

// Lazily obtain (or create) the per-world narration state.
function stateOf(world) {
  if (!isObj(world)) return null;
  let st = states.get(world);
  if (!st) {
    st = { rows: new Map() };
    states.set(world, st);
  }
  return st;
}

function blankRow() {
  return { links: 0, fed: 0 };
}

function rowKey(p) {
  return p.id;
}

// Narration row for a trainer; detached fallback when the world is unusable.
function rowOf(world, p) {
  const st = stateOf(world);
  if (!st || !human(p)) return blankRow();
  const key = rowKey(p);
  let row = st.rows.get(key);
  if (!row) {
    row = blankRow();
    st.rows.set(key, row);
  }
  return row;
}

// --------------------------------------------------------------- chain data

function blankChain() {
  return { sp: null, n: 0, best: 0 };
}

// Sanitize an existing chain record, tolerating missing or malformed fields.
function sanitizeChain(raw) {
  return {
    sp: typeof raw.sp === 'string' ? raw.sp : null,
    n: nonNeg(raw.n),
    best: nonNeg(raw.best),
  };
}

function chainOf(p) {
  const raw = p && p.radarChain;
  if (isObj(raw)) return sanitizeChain(raw);
  return blankChain();
}

function chainAlive(c) {
  return !!c && c.n > 0;
}

function chainName(world, c) {
  return c && c.sp ? spName(world, c.sp) : '';
}

// Extend the current chain when the species matches, otherwise restart at 1.
function extendChain(p, sp) {
  const c = chainOf(p);
  if (c.sp === sp) c.n += 1;
  else {
    c.sp = sp;
    c.n = 1;
  }
  if (c.n > c.best) c.best = c.n;
  p.radarChain = c;
  return c;
}

// ------------------------------------------------------------------ events

// Derive the credited player and species from a KO or catch event.
function creditOf(ev) {
  if (!isObj(ev)) return null;
  if (ev.k === 'ko' && ev.w === 1 && ev.by > 0) {
    return { pid: ev.by, sp: ev.sp };
  }
  if (ev.k === 'catch' && ev.id > 0) {
    return { pid: ev.id, sp: ev.sp };
  }
  return null;
}

function creditedPlayer(world, pid) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players.get(pid) || null;
}

// ------------------------------------------------------------- milestone fx

function isMilestone(n) {
  return n % CHAIN_STEP === 0;
}

function milestoneKind(n) {
  return n % RARE_EVERY === 0 ? 'rare-candy' : 'e';
}

// Drop the milestone orb just to the right of the trainer's tile position.
function dropOrb(world, p, kind) {
  if (!world || typeof world.spawnOrb !== 'function') return false;
  const x = Math.round(finite(p.x)) + ORB_DX;
  const y = Math.round(finite(p.y));
  world.spawnOrb(kind, x, y);
  return true;
}

function shouldFeed(c, row) {
  return c.n === FEED_AT && row.fed === 0;
}

function feedChain(world, p, name, row) {
  row.fed = 1;
  pushFeed(world, TXT.feed(trainerName(p), name));
}

// Pay the every-fifth-link orb, narrate it, and feed the first chain of 10.
function reachMilestone(world, p, c, name) {
  const row = rowOf(world, p);
  const kind = milestoneKind(c.n);
  dropOrb(world, p, kind);
  row.links += 1;
  pushTxt(world, p.id, TXT.milestone(name, c.n, kind));
  if (shouldFeed(c, row)) feedChain(world, p, name, row);
}

// ---------------------------------------------------------------- lifecycle

function init(world) {
  if (!isObj(world)) return;
  stateOf(world);
}

// Credited wild KOs (by === pid, w === 1) and catches (id === pid).
function onEvent(world, ev) {
  if (!isObj(world) || !isObj(ev)) return;
  const credit = creditOf(ev);
  if (!credit) return;
  const pid = credit.pid;
  const sp = credit.sp;
  if (!validSpecies(sp)) return;
  const p = creditedPlayer(world, pid);
  if (!human(p) || p.dead) return;
  const c = extendChain(p, sp);
  const name = spName(world, sp);
  if (!isMilestone(c.n)) {
    pushTxt(world, p.id, TXT.extended(name, c.n, c.best));
    return;
  }
  reachMilestone(world, p, c, name);
}

function deathBlocked(world) {
  return !!world.over || world.mode === 'br';
}

// Dying resets the live link count once, keeping species and best.
function playerTick(world, p, _dt) {
  if (!isObj(world) || !human(p)) return;
  if (deathBlocked(world)) return;
  const c = chainOf(p);
  if (!p.dead || !chainAlive(c)) return;
  c.n = 0;
  p.radarChain = c;
  pushTxt(world, p.id, TXT.broken(c.best));
}

// -------------------------------------------------------------- inspect op

function isInspect(msg) {
  return isObj(msg) && msg.op === 'inspect';
}

function inspectSummary(world, c) {
  if (!c.sp || c.n <= 0) return TXT.inspectEmpty();
  return TXT.inspect(c.n, spName(world, c.sp), c.best);
}

function input(world, p, msg) {
  if (!isObj(world) || !isInspect(msg)) return;
  if (!human(p)) return;
  const c = chainOf(p);
  pushTxt(world, p.id, inspectSummary(world, c));
}

// ---------------------------------------------------------------- snapshot

function compareIds(a, b) {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

function livingHumans(world) {
  const out = [];
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return out;
  for (const q of players.values()) {
    if (livingHuman(q)) out.push(q);
  }
  out.sort(compareIds);
  return out.slice(0, HUMANS_MAX);
}

function snapshotRow(world, q) {
  const c = chainOf(q);
  if (c.n <= 0 && c.best <= 0) return null;
  return [q.id, chainName(world, c), c.n, c.best];
}

function snapshot(world) {
  if (!isObj(world)) return undefined;
  const rows = [];
  for (const q of livingHumans(world)) {
    const row = snapshotRow(world, q);
    if (row) rows.push(row);
  }
  if (rows.length === 0) return undefined;
  return { r: rows };
}

export default { id: 'radar-chain', on: true, init, playerTick, input, onEvent, snapshot };
