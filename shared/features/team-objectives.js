// Team objectives: 90-second red/blue challenges for orbs, sites or relics.
// Independent of the KO race in world/social.js. State is per-world in a WeakMap; no world RNG use.
import { hash32 } from '../social.js';

export const MODES = Object.freeze(['orbs', 'sites', 'relics']);
export const TIME = 90;
export const NEED = 10;
export const COOLDOWN = 90;
export const HIST_MAX = 3;
export const ROSTER_MAX = 24;
export const RANGE = 999999;
export const MODE_LABEL = Object.freeze({
  orbs: 'Orb Rush',
  sites: 'Site Hunt',
  relics: 'Relic Run',
});
export const MSG = Object.freeze({
  start(who, mode) {
    return `${who} starts Team ${mode}: Red vs Blue, ${NEED} points in ${TIME} s!`;
  },
  win(team, mode, red, blue) {
    return `${team} wins Team ${mode}, ${red}-${blue}!`;
  },
  draw(red, blue) {
    return `Team challenge drawn ${red}-${blue}.`;
  },
  needTeam() {
    return 'Team challenge needs at least two living trainers.';
  },
  upcoming(cd) {
    return `Team challenge ready in ${cd} s.`;
  },
  active() {
    return 'A team challenge is already running.';
  },
  badMode() {
    return 'Unknown team objective: use orbs, sites or relics.';
  },
  denied() {
    return 'You cannot start a team challenge right now.';
  },
  cancel() {
    return 'Team challenge cancelled.';
  },
});

// Per-world state keyed by the world object.
const S = new WeakMap();

function blankState() {
  return {
    active: null,
    cd: 0,
    hist: [],
    seenSite: new Map(),
    seenRelic: new Map(),
  };
}

function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

function fxList(world) {
  if (!world || !Array.isArray(world.fx)) return null;
  return world.fx;
}

function pushFx(world, ev) {
  const fx = fxList(world);
  if (fx) fx.push(ev);
}

function coordOf(p) {
  if (!p) return null;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return [Math.round(p.x), Math.round(p.y)];
}

function pushTxt(world, p, s) {
  if (!p || typeof s !== 'string') return;
  const ev = { k: 'txt', id: p.id, s };
  const c = coordOf(p);
  if (c) {
    ev.x = c[0];
    ev.y = c[1];
  }
  pushFx(world, ev);
}

function pushFeed(world, s, at) {
  if (typeof s !== 'string') return;
  const ev = { k: 'feed', s };
  if (at) {
    ev.x = at[0];
    ev.y = at[1];
  }
  pushFx(world, ev);
}

function listPlayers(world) {
  if (!world || !world.players) return [];
  if (typeof world.players.values !== 'function') return [];
  const out = [];
  for (const p of world.players.values()) {
    if (p && typeof p === 'object') out.push(p);
  }
  return out;
}

function isHumanish(p) {
  return !!(p && !p.wild && !p.npc && !p.dead);
}

function isDriver(p) {
  return isHumanish(p) && !p.bot;
}

function teamBit(world, p) {
  if (p.team === 'red') return 0;
  if (p.team === 'blue') return 1;
  const seed = world ? world.seed : 0;
  return (hash32(seed, 'team-objectives-team', p.id) >>> 0) % 2;
}

function arrayLen(v) {
  return Array.isArray(v) ? v.length : 0;
}

function growthOf(q, isSites) {
  return arrayLen(isSites ? q.disc : q.relics);
}

function clampScore(v) {
  const n = Number.isFinite(v) ? Math.floor(v) : 0;
  return n < 0 ? 0 : n;
}

function higherWinner(score) {
  const red = score[0] | 0;
  const blue = score[1] | 0;
  if (red === blue) return -1;
  return red > blue ? 0 : 1;
}

function buildRoster(world, members) {
  const roster = new Map();
  let allSame = true;
  let first = null;
  for (const q of members) {
    const bit = teamBit(world, q);
    roster.set(q.id, bit);
    if (first === null) first = bit;
    else if (bit !== first) allSame = false;
  }
  // Guarantee both teams are non-empty: flip odd-indexed members to the other side.
  if (allSame && members.length >= 2) {
    for (let i = 1; i < members.length; i += 2) {
      const q = members[i];
      const bit = roster.get(q.id);
      roster.set(q.id, bit === 0 ? 1 : 0);
    }
  }
  return roster;
}

function baseMapFor(members, isSites) {
  const out = new Map();
  for (const q of members) out.set(q.id, growthOf(q, isSites));
  return out;
}

export function init(world) {
  stateOf(world);
}

export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  if (msg.op !== 'start') return;
  const st = stateOf(world);
  if (!isDriver(p) || world.over || world.mode === 'br' || p.duel || p.race) {
    pushTxt(world, p, MSG.denied());
    return;
  }
  if (st.active) {
    pushTxt(world, p, MSG.active());
    return;
  }
  if (st.cd > 0) {
    pushTxt(world, p, MSG.upcoming(Math.ceil(st.cd)));
    return;
  }
  const mode = msg.mode;
  if (typeof mode !== 'string' || !MODES.includes(mode)) {
    pushTxt(world, p, MSG.badMode());
    return;
  }
  const members = listPlayers(world).filter(isHumanish);
  if (members.length < 2) {
    pushTxt(world, p, MSG.needTeam());
    return;
  }
  const roster = buildRoster(world, members);
  st.active = {
    mode,
    t: TIME,
    need: NEED,
    score: [0, 0],
    roster,
    baseSite: baseMapFor(members, true),
    baseRelic: baseMapFor(members, false),
  };
  const who = typeof p.name === 'string' && p.name.length > 0 ? p.name : 'A trainer';
  pushFeed(world, MSG.start(who, MODE_LABEL[mode] || mode), coordOf(p));
}

export function onEvent(world, ev) {
  if (!world || !ev || typeof ev !== 'object') return;
  const st = stateOf(world);
  const active = st.active;
  if (!active) return;
  if (active.mode !== 'orbs') return;
  if (ev.k !== 'pick' || !Number.isFinite(ev.id)) return;
  const bit = active.roster.get(ev.id);
  if (bit === undefined) return;
  active.score[bit] = (active.score[bit] | 0) + 1;
  if (active.score[bit] >= active.need) finish(world, st, bit);
}

function scanGrowth(world, active) {
  const isSites = active.mode === 'sites';
  const baseMap = isSites ? active.baseSite : active.baseRelic;
  if (!baseMap || typeof baseMap.get !== 'function') return;
  for (const q of listPlayers(world)) {
    const bit = active.roster.get(q.id);
    if (bit === undefined) continue;
    if (!isHumanish(q)) continue;
    const now = growthOf(q, isSites);
    const base = baseMap.has(q.id) ? baseMap.get(q.id) : now;
    if (now > base) {
      const gain = Math.min(now - base, 3);
      active.score[bit] = (active.score[bit] | 0) + gain;
      baseMap.set(q.id, now);
    }
  }
}

function cancelActive(st) {
  st.active = null;
}

export function tick(world, dt) {
  if (!world) return;
  const st = stateOf(world);
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (step > 0 && st.cd > 0) st.cd = Math.max(0, st.cd - step);
  if (!st.active) return;
  if (world.over || world.mode === 'br') {
    cancelActive(st);
    return;
  }
  const active = st.active;
  if (active.mode === 'sites' || active.mode === 'relics') {
    scanGrowth(world, active);
    for (let i = 0; i < 2; i++) {
      if ((active.score[i] | 0) >= active.need) {
        finish(world, st, higherWinner(active.score));
        return;
      }
    }
  }
  active.t -= step;
  if (active.t <= 0) {
    finish(world, st, higherWinner(active.score));
  }
}

function earnBond(world, q, amt) {
  if (world && typeof world.gainBond === 'function') {
    try {
      world.gainBond(q, amt);
    } catch {
      // Ignore reward errors so one player cannot abort the challenge payout.
    }
  }
}

function earnExp(world, q, mul) {
  if (!world || typeof world.gain !== 'function') return;
  let chunk = 0;
  if (typeof world.lvlChunk === 'function') {
    const v = world.lvlChunk(q);
    if (Number.isFinite(v)) chunk = v;
  }
  try {
    world.gain(q, chunk * mul);
  } catch {
    // Ignore reward errors so one player cannot abort the challenge payout.
  }
}

function finish(world, st, winner) {
  const a = st.active;
  if (!a) return;
  st.active = null;
  st.cd = COOLDOWN;
  const red = clampScore(a.score[0]);
  const blue = clampScore(a.score[1]);
  const mode = a.mode;
  const label = MODE_LABEL[mode] || mode;
  const w = winner < 0 ? -1 : winner === 0 ? 0 : 1;
  st.hist.push([mode, red, blue, w]);
  while (st.hist.length > HIST_MAX) st.hist.shift();
  const players = listPlayers(world);
  let feedX = 0;
  let feedY = 0;
  let haveFeedCoord = false;
  const noteCoord = (q) => {
    if (haveFeedCoord) return;
    const c = coordOf(q);
    if (c) {
      feedX = c[0];
      feedY = c[1];
      haveFeedCoord = true;
    }
  };
  if (w < 0) {
    for (const q of players) {
      if (!isHumanish(q)) continue;
      if (!a.roster.has(q.id)) continue;
      earnBond(world, q, 1);
      noteCoord(q);
    }
    pushFeed(world, MSG.draw(red, blue), haveFeedCoord ? [feedX, feedY] : null);
    return;
  }
  const winTeam = w === 0 ? 'Red' : 'Blue';
  const line = MSG.win(winTeam, label, red, blue);
  for (const q of players) {
    if (!isHumanish(q)) continue;
    const bit = a.roster.get(q.id);
    if (bit === undefined) continue;
    if (bit === w) {
      earnExp(world, q, 3);
      earnBond(world, q, 2);
    }
    pushTxt(world, q, line);
    noteCoord(q);
  }
  pushFeed(world, line, [feedX, feedY]);
}

export function snapshot(world) {
  const st = stateOf(world);
  const a = st.active;
  const act = a
    ? [a.mode, Math.ceil(Math.max(0, a.t)), a.score[0] | 0, a.score[1] | 0, a.need | 0]
    : null;
  const r = a
    ? [...a.roster.entries()].slice(0, ROSTER_MAX).map(([id, bit]) => [id | 0, bit | 0])
    : [];
  const h = st.hist.slice(-HIST_MAX).map((row) => [row[0], row[1] | 0, row[2] | 0, row[3] | 0]);
  const cd = Math.ceil(Math.max(0, st.cd));
  return { a: act, cd, r, h };
}

export default { id: 'team-objectives', on: true, init, tick, input, onEvent, snapshot };
