import { KEEP, MSG, S, stateOf, parseLedger, findPlayer } from './store.js';
import { ready, say, mergeLedger, rowFor } from './apply.js';

/**
 * Handle a `{ f: 'discovery-keep', op: 'restore', disc, relics, myst }` message.
 * Only server-known site/relic ids are accepted; client coordinates and seed
 * fields are ignored entirely.
 */
export function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'restore') return;
  const me = findPlayer(world, p);
  if (!ready(world, me)) {
    if (me) say(world, me, MSG.bad());
    return;
  }
  const st = stateOf(world);
  if (st.applied.has(me.id)) {
    say(world, me, MSG.already());
    return;
  }

  const ledger = parseLedger(world, msg);
  const gained = mergeLedger(me, ledger);

  // Mark after the first well-formed restore, even when nothing was new, so
  // repeated sends are answered with the already-restored message.
  st.applied.add(me.id);

  const total = gained.disc + gained.relic + gained.myst;
  if (total > 0) say(world, me, MSG.restored(gained.disc, gained.relic, gained.myst));
  else say(world, me, MSG.none());
}

/**
 * World-level fragment merged at snap.f['discovery-keep']. Reports the world
 * seed and compact per-player restored counts, sorted by player id and capped.
 * Never mutates players and never relies on the p argument.
 */
export function snapshot(world) {
  const sd = Number.isFinite(world?.seed) ? world.seed >>> 0 : 0;
  const st = world && typeof world === 'object' ? S.get(world) : null;
  const appliedSet = st?.applied || null;
  const rows = [];
  const players = world?.players;
  if (players && typeof players.values === 'function') {
    for (const p of players.values()) {
      if (!p || typeof p !== 'object') continue;
      if (p.wild || p.npc || p.bot) continue;
      rows.push(rowFor(p, appliedSet));
    }
  }
  rows.sort((a, b) => a[0] - b[0]);
  if (rows.length > KEEP.rowCap) rows.length = KEEP.rowCap;
  return { sd, r: rows };
}
