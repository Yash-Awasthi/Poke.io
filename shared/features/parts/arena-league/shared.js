// @source arena-league.js 12-171
import { HOSTED } from '../../../hosted.js';
import { sparScore } from '../../../social.js';

export const CFG = Object.freeze({
  RANGE: 420,
  REG_TIME: 30,
  CLOSE_CD: HOSTED.tourneyCooldown,
  SIZES: Object.freeze([4, 8]),
  FEES: Object.freeze([0, 1]),
  CHAMP_EXP: 8,
  CHAMP_BOND: 4,
  RUNNER_BOND: 2,
  MAX_BOARD: 32,
  MAX_HIST: 4,
  PTS_CHAMP: 3,
  PTS_RUNNER: 1,
});

export const TXT = Object.freeze({
  notNow: 'Not now.',
  busy: 'A hosted event is already running.',
  cool: s => 'Hosting cooldown: ' + Math.ceil(s) + 's.',
  noItemOpen: 'Entry fee: hold a held item to open a prize tournament.',
  open: (size, fee) => 'Arena open: ' + size + ' seats, ' + (fee ? 'item entry fee' : 'free entry') + ', registration 30s.',
  openFeed: (name, size) => (name || 'A trainer') + ' opened a ' + size + '-seat arena tournament! Join within 420 px.',
  closed: 'Registration is closed.',
  already: 'You are already registered.',
  noTarget: 'Move within 420 px of the host to join.',
  noItemJoin: 'Entry fee: hold a held item to join.',
  joined: (n, size) => 'Registered for the arena (' + n + '/' + size + ').',
  joinedFeed: (name, n, size) => (name || 'A trainer') + ' joined the arena (' + n + '/' + size + ')!',
  notReg: 'Not registered.',
  left: 'Left the arena; entry item returned.',
  needTwo: 'Arena cancelled: not enough entrants.',
  cancel: 'Arena cancelled.',
  cancelHost: 'Arena cancelled: the host left.',
  resChamp: 'Arena champion: you won the arena! (+8x EXP, +4 bond)',
  resRunner: 'Arena runner-up: +2 bond.',
  resOut: 'Arena: eliminated.',
  winFeed: (champ, size, runner) => (champ || 'Trainer') + ' won the ' + size + '-seat arena, beating ' + (runner || 'the field') + '!',
});

/** Per-world arena state: sequence, active registration, leaderboard and history. */
export const S = new WeakMap();

export function ensure(world) {
  if (!world || typeof world !== 'object') return null;
  let st = S.get(world);
  if (!st) {
    st = { seq: 1, cur: null, board: new Map(), hist: [] };
    S.set(world, st);
  }
  return st;
}

export function playerAt(world, id) {
  if (!world || !world.players || typeof world.players.get !== 'function') return null;
  return world.players.get(id) || null;
}

export function ready(world, p) {
  if (typeof world.hostedReady === 'function') return world.hostedReady(p);
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot && !world.over && world.mode !== 'br' && !p.duel && !p.race;
}

export function score(p) {
  return sparScore({
    lvl: p.lvl,
    bench: Array.isArray(p.party) ? p.party.length : 0,
    bond: p.bd ?? 0,
    hpRatio: p.mh > 0 ? p.hp / p.mh : 1,
    kos: p.kills || 0,
  });
}

export function boardRow(st, pid) {
  let r = st.board.get(pid);
  if (!r) {
    r = { events: 0, wins: 0, pts: 0 };
    st.board.set(pid, r);
  }
  return r;
}

export function pushTxt(world, p, s) {
  if (!p || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

export function pushFx(world, ev) {
  if (Array.isArray(world.fx)) world.fx.push(ev);
}

export function pushFeed(world, s, at) {
  const feed = { k: 'feed', s };
  if (at) {
    feed.x = at.x;
    feed.y = at.y;
  }
  pushFx(world, feed);
}

export function hostPos(world, cur) {
  const h = playerAt(world, cur.host);
  if (h && Number.isFinite(h.x) && Number.isFinite(h.y)) {
    return { x: Math.round(h.x), y: Math.round(h.y) };
  }
  return null;
}

export function posFor(world, ownerId, hostId) {
  const owner = playerAt(world, ownerId);
  if (owner && Number.isFinite(owner.x) && Number.isFinite(owner.y)) {
    return { x: owner.x, y: owner.y };
  }
  const host = playerAt(world, hostId);
  if (host && Number.isFinite(host.x) && Number.isFinite(host.y)) {
    return { x: host.x, y: host.y };
  }
  return { x: 0, y: 0 };
}

export function notify(world, cur, s) {
  const seen = new Set();
  const ids = [cur.host, ...cur.ent];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const p = playerAt(world, id);
    if (p) pushTxt(world, p, s);
  }
}

export function refundPool(world, cur) {
  if (!cur || !cur.items || !cur.items.size) return;
  for (const [owner, item] of cur.items) {
    const at = posFor(world, owner, cur.host);
    if (typeof world.spawnOrb === 'function') world.spawnOrb(item, Math.round(at.x), Math.round(at.y));
  }
  cur.items.clear();
}

export function cancel(world, st, why) {
  const cur = st && st.cur;
  if (!cur) return;
  st.cur = null;
  refundPool(world, cur);
  const s = why === 'host' ? TXT.cancelHost : TXT.cancel;
  notify(world, cur, s);
  pushFeed(world, s, hostPos(world, cur));
  world.hostCd = CFG.CLOSE_CD;
}
