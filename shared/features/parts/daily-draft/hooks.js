// Daily draft hooks: per-player row actions (open/close/pick/inspect), init and input dispatch.
import { DRAFT, MSG, hash32, isSpecies, offersFor, speciesName, stateOf, ensureDay, ensureRow, ready } from './offers.js';

// Push a personal text line to the world fx queue when available.
function pushTxt(world, id, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: id ?? 0, s: String(s) });
}

/**
 * Push a public feed line announcing a successful draft, positioned at the player.
 * @param {any} world World object.
 * @param {any} me Player object.
 * @param {string} spName Drafted species display name.
 */
function pushFeed(world, me, spName) {
  if (!world || !Array.isArray(world.fx)) return;
  const x = me && Number.isFinite(Number(me.x)) ? Math.round(Number(me.x)) : 0;
  const y = me && Number.isFinite(Number(me.y)) ? Math.round(Number(me.y)) : 0;
  const who = me && me.name ? String(me.name) : 'A trainer';
  world.fx.push({ k: 'feed', s: MSG.feed(who, spName), x, y });
}

// Deterministic level-5 partner stats for a player and species on a day: six IVs 0..31 and nature 0..24.
// Supplying both to world.makeMon avoids every world RNG draw inside mon creation.
function draftExtras(day, pid, sp) {
  const iv = [];
  for (let k = 0; k < 6; k++) iv.push(hash32(day, 'iv', pid, sp, k) % 32);
  const nat = hash32(day, 'nat', pid, sp) % 25;
  return { iv, nat };
}

// Open op: refuse after a claim, otherwise open the panel row and narrate the three cards.
function doOpen(world, me, st, row) {
  if (row.claimed) {
    pushTxt(world, me.id, MSG.already(speciesName(world, row.sp)));
    return;
  }
  row.open = true;
  const info = offersFor(world, st);
  const n = i => (info.offers[i] && info.offers[i].n) || '-';
  pushTxt(world, me.id, MSG.open(n(0), n(1), n(2)));
}

// Close op: close the panel row and acknowledge only when it was open.
function doClose(world, me, row) {
  const was = row.open === true;
  row.open = false;
  if (was) pushTxt(world, me.id, MSG.closed());
}

// Pick op: validate, build the partner deterministically, deliver via world.giveMon, and record the
// claimed row. Any failure before delivery leaves the row untouched.
function doPick(world, me, st, row, msg) {
  if (row.claimed) {
    pushTxt(world, me.id, MSG.already(speciesName(world, row.sp)));
    return;
  }
  if (!row.open) {
    pushTxt(world, me.id, MSG.badPick());
    return;
  }
  const i = msg ? msg.i : undefined;
  if (!Number.isInteger(i) || i < 0 || i >= DRAFT.offers || i >= st.offers.length) {
    pushTxt(world, me.id, MSG.badPick());
    return;
  }
  const sp = st.offers[i];
  if (!isSpecies(world, sp)) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  if (typeof world.makeMon !== 'function' || typeof world.giveMon !== 'function') {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  const extras = draftExtras(st.day, me.id, sp);
  const mon = world.makeMon(sp, DRAFT.lvl, { iv: extras.iv, nat: extras.nat });
  if (!mon || typeof mon !== 'object') {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  const to = world.giveMon(me, mon);
  if (!to || typeof to !== 'object' || !to.to) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  row.claimed = true;
  row.open = false;
  row.pick = i;
  row.sp = sp;
  const spName = speciesName(world, sp);
  pushTxt(world, me.id, MSG.pick(spName, to.to));
  pushFeed(world, me, spName);
}

// Inspect op: narrate today's cards and the player's claimed species or pending status.
function doInspect(world, me, st, row) {
  const info = offersFor(world, st);
  const n = i => (info.offers[i] && info.offers[i].n) || '-';
  const status = row.claimed ? speciesName(world, row.sp) : 'not yet picked';
  pushTxt(world, me.id, `Daily draft ${info.day}: 1) ${n(0)} 2) ${n(1)} 3) ${n(2)} - ${status}.`);
}

// Dispatch a draft op message. Unknown ops are ignored silently.
function handleOp(world, me, st, row, msg) {
  const op = msg ? msg.op : undefined;
  if (op === 'open') doOpen(world, me, st, row);
  else if (op === 'close') doClose(world, me, row);
  else if (op === 'pick') doPick(world, me, st, row, msg);
  else if (op === 'inspect') doInspect(world, me, st, row);
}

/**
 * Registry init hook: reserve the per-world state and compute today's offers once the world exists.
 * @param {any} world World object.
 */
export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const st = stateOf(world);
  ensureDay(world, st);
}

// Registry input hook for messages with f === 'daily-draft'. Only living human players already in
// world.players are served; mutations happen solely through world.giveMon and world.fx pushes.
export function input(world, p, msg) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const players = world.players;
  const me = players && typeof players.get === 'function' ? players.get(p ? p.id : undefined) || null : null;
  if (!me || !ready(world, me)) {
    if (me) pushTxt(world, me.id, MSG.bad());
    return;
  }
  const st = stateOf(world);
  ensureDay(world, st);
  if (!Array.isArray(st.offers) || !st.offers.length) {
    pushTxt(world, me.id, MSG.noSpecies());
    return;
  }
  const row = ensureRow(st, me.id);
  handleOp(world, me, st, row, msg);
}
// Compact snapshot rows for human players, sorted by pid ascending and capped at DRAFT.rowCap.
// Each row is [pid|0, flags, pick] with bit0 open, bit1 claimed, pick -1..2. Reads only; no mutation.
