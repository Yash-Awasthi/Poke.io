// BR-BASES-S3: Camp Gauntlet, a player-chosen 4- or 5-wave Grand Siege at the owner's camp.
// It reuses the existing three-wave camp defense by extending the active record's waves and
// timer, then pays bonus EXP/bond, a Rare Candy orb on the 5-wave tier, and keeps a medal board.
import { baseRadius } from '../bases.js';

const TIERS = Object.freeze([4, 5]);
const TIME_4 = 150;
const TIME_5 = 180;
const BONUS_MUL = 2;
const BONUS_BOND = 2;
const MAX_BOARD = 8;
const MAX_ACTIVE = 6;
const ORB_REWARD = 'rare-candy';

const TXT = Object.freeze({
  notNow: 'You cannot start a Grand Siege right now.',
  noCamp: 'Pitch a camp before calling a Grand Siege.',
  far: 'Stand inside your camp to start a Grand Siege.',
  cool(s) {
    return `Camp defense ready in ${Math.max(0, Math.ceil(s))}s.`;
  },
  busy: 'A camp defense is already underway!',
  start(waves, lim) {
    return `Grand Siege ${waves} waves: hold the camp for ${Math.ceil(lim)}s!`;
  },
  clear(waves, bonusExp) {
    if (bonusExp > 0) return `Grand Siege cleared (${waves} waves)! +${bonusExp} bonus EXP, +${BONUS_BOND} bond.`;
    return `Grand Siege cleared (${waves} waves)!`;
  },
  fail: 'Grand Siege failed: no bonus awarded.',
  cancel: 'Grand Siege called off: no bonus awarded.',
  feedStart(name, waves) {
    return `${name} began a ${waves}-wave Grand Siege at camp!`;
  },
  feedClear(name, waves) {
    return `${name} conquered the ${waves}-wave Grand Siege at camp!`;
  },
  unknownTier: 'Unknown siege tier; defaulting to 4 waves.',
});

// Per-world gauntlet state: sequence counter, the single live siege run, and the persistent
// medal ledger keyed by player id. Never stored on the world itself.
const S = new WeakMap();

function isObject(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function intOr(v, fallback) {
  return Number.isFinite(v) ? v | 0 : fallback | 0;
}

function numOr(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

function freshState() {
  return { seq: 0, run: null, board: new Map() };
}

function stateOf(world, create) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st && create) {
    st = freshState();
    S.set(world, st);
  }
  return st || null;
}

function playersOf(world) {
  if (!world || !world.players) return null;
  if (typeof world.players.get !== 'function') return null;
  return world.players;
}

function startRequest(msg) {
  if (!msg || typeof msg !== 'object') return false;
  return msg.op === 'start';
}

function siegeLimit(waves) {
  return waves === 5 ? TIME_5 : TIME_4;
}

function tierMedals(waves) {
  return waves >= 5 ? 2 : 1;
}

function coordsOf(p) {
  const x = p && Number.isFinite(p.x) ? p.x : NaN;
  const y = p && Number.isFinite(p.y) ? p.y : NaN;
  return [x, y];
}

function boardRow(st, pid) {
  let row = st.board.get(pid);
  if (!row) {
    row = { wins: 0, best: 0, medals: 0 };
    st.board.set(pid, row);
  }
  return row;
}

function hasFx(world) {
  return !!(world && world.fx && typeof world.fx.push === 'function');
}

function pushTxt(world, p, s, x, y) {
  if (!p || !hasFx(world)) return;
  const fx = { k: 'txt', id: p.id, s };
  if (Number.isFinite(x)) fx.x = Math.round(x);
  if (Number.isFinite(y)) fx.y = Math.round(y);
  world.fx.push(fx);
}

function pushFeed(world, s, x, y) {
  if (!hasFx(world)) return;
  const fx = { k: 'feed', s };
  if (Number.isFinite(x)) fx.x = Math.round(x);
  if (Number.isFinite(y)) fx.y = Math.round(y);
  world.fx.push(fx);
}

function ready(world, p) {
  if (!world || !p) return false;
  if (p.dead || p.wild || p.npc || p.bot) return false;
  if (world.mode === 'br' || world.over) return false;
  if (p.duel || p.race) return false;
  return true;
}

function inCamp(world, p) {
  if (!world || !p || !p.camp) return false;
  if (typeof world.inBase === 'function') return !!world.inBase(p, p.camp);
  const cx = numOr(Number(p.camp.x), NaN);
  const cy = numOr(Number(p.camp.y), NaN);
  const px = numOr(Number(p.x), NaN);
  const py = numOr(Number(p.y), NaN);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return false;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
  const radius = baseRadius(p.camp.decor);
  if (!Number.isFinite(radius)) return false;
  return Math.hypot(px - cx, py - cy) <= radius;
}

function tierFor(msg) {
  const waves = msg && typeof msg === 'object' ? msg.waves : undefined;
  return TIERS.includes(waves) ? waves : TIERS[0];
}

function matchingDefense(world, run) {
  const def = world ? world.defense : null;
  if (!def || !run) return null;
  return def.seq === run.seq ? def : null;
}

function startBlock(world, me) {
  if (!ready(world, me)) return TXT.notNow;
  if (!me.camp) return TXT.noCamp;
  if (!inCamp(world, me)) return TXT.far;
  if ((me.campDefCd ?? 0) > 0) return TXT.cool(me.campDefCd);
  if (world.defense) return TXT.busy;
  return '';
}

function attachRun(st, def, me, waves, lim) {
  st.seq++;
  st.run = {
    seq: def.seq,
    owner: me.id,
    waves,
    lim,
    baseDefends: me.campDefends | 0,
    startSeq: def.seq,
  };
  return st.run;
}

function announceStart(world, me, def, waves, lim) {
  pushTxt(world, me, TXT.start(waves, lim), me.x, me.y);
  pushFeed(world, TXT.feedStart(me.name || 'A trainer', waves), def.x, def.y);
}

function begin(world, me, msg) {
  const st = stateOf(world, true);
  if (!st) return;
  if (typeof world.startDefense !== 'function') return;
  const waves = tierFor(msg);
  const ok = world.startDefense(me);
  if (!ok) return;
  const def = world.defense;
  if (!def || def.owner !== me.id) return;
  const lim = siegeLimit(waves);
  def.waves = waves;
  def.lim = lim;
  attachRun(st, def, me, waves, lim);
  announceStart(world, me, def, waves, lim);
}

function input(world, p, msg) {
  const players = p && world ? playersOf(world) : null;
  const me = players ? players.get(p.id) : null;
  if (!me || me !== p) return;
  if (!startRequest(msg)) return;
  const blocked = startBlock(world, me);
  if (blocked) {
    pushTxt(world, me, blocked, me.x, me.y);
    return;
  }
  begin(world, me, msg);
}

function ownerOf(world, run) {
  if (!run) return null;
  const players = playersOf(world);
  if (!players) return null;
  return players.get(run.owner) || null;
}

function runCleared(owner, run) {
  if (!owner || !run) return false;
  const now = intOr(owner.campDefends, 0);
  const before = intOr(run.baseDefends, 0);
  return now > before;
}

function bonusExpFor(world, owner, waves) {
  if (!world || !owner || typeof world.lvlChunk !== 'function') return 0;
  const chunk = world.lvlChunk(owner);
  if (!Number.isFinite(chunk) || chunk <= 0) return 0;
  return chunk * BONUS_MUL * intOr(waves, 0);
}

function payBonus(world, owner, waves) {
  const bonusExp = bonusExpFor(world, owner, waves);
  if (bonusExp > 0 && typeof world.gain === 'function') world.gain(owner, bonusExp);
  if (typeof world.gainBond === 'function') world.gainBond(owner, BONUS_BOND);
  return bonusExp;
}

function orbDrop(world, owner, waves) {
  if (waves < 5 || typeof world.spawnOrb !== 'function') return false;
  const [baseX, baseY] = coordsOf(owner);
  const ox = Math.round(Number.isFinite(baseX) ? baseX : 0) + 24;
  const oy = Math.round(Number.isFinite(baseY) ? baseY : 0);
  world.spawnOrb(ORB_REWARD, ox, oy);
  return true;
}

function recordWin(world, st, owner, waves) {
  const waveCount = intOr(waves, 0);
  owner.gauntletWins = intOr(owner.gauntletWins, 0) + 1;
  owner.gauntletBest = Math.max(intOr(owner.gauntletBest, 0), waveCount);
  const row = boardRow(st, owner.id);
  row.wins = intOr(row.wins, 0) + 1;
  row.best = Math.max(intOr(row.best, 0), waveCount);
  row.medals = intOr(row.medals, 0) + tierMedals(waveCount);
  return row;
}

function announceClear(world, owner, waves, bonusExp) {
  pushTxt(world, owner, TXT.clear(waves, bonusExp), owner.x, owner.y);
  const line = TXT.feedClear(owner.name || 'Trainer', waves);
  pushFeed(world, line, owner.x, owner.y);
}

function payClear(world, st, run, owner) {
  const waves = intOr(run.waves, TIERS[0]);
  const bonusExp = payBonus(world, owner, waves);
  orbDrop(world, owner, waves);
  recordWin(world, st, owner, waves);
  announceClear(world, owner, waves, bonusExp);
}

function payFail(world, owner) {
  if (!owner) return;
  const alive = !owner.dead && !owner.wild && !owner.npc;
  const liveWorld = world.mode !== 'br' && !world.over;
  const line = alive && liveWorld ? TXT.fail : TXT.cancel;
  pushTxt(world, owner, line, owner.x, owner.y);
}

function resolveEnded(world, st, run) {
  run.done = true;
  const owner = ownerOf(world, run);
  if (runCleared(owner, run)) payClear(world, st, run, owner);
  else payFail(world, owner);
  st.run = null;
}

function tick(world, dt) {
  const st = stateOf(world, false);
  if (!st) return;
  const run = st.run;
  if (!run || run.done) return;
  if (matchingDefense(world, run)) return;
  resolveEnded(world, st, run);
}

function playerTick(world, p, dt) {
  if (!world || !p) return;
  if (!stateOf(world, false)) return;
  tick(world, dt);
}

function activeEntry(world, st, a) {
  const run = st ? st.run : null;
  const def = matchingDefense(world, run);
  if (!def) return;
  if (Object.keys(a).length >= MAX_ACTIVE) return;
  const wave = intOr(def.wave, 0);
  const foes = Array.isArray(def.foes) ? def.foes.length : 0;
  const t = Number.isFinite(def.t) ? Math.round(def.t * 10) / 10 : 0;
  const lim = Number.isFinite(run.lim) ? run.lim : TIME_4;
  a[run.owner] = [wave, run.waves, foes, t, lim];
}

function compareBoard(x, y) {
  const dm = intOr(y[3], 0) - intOr(x[3], 0);
  if (dm) return dm;
  const db = intOr(y[2], 0) - intOr(x[2], 0);
  if (db) return db;
  const dw = intOr(y[1], 0) - intOr(x[1], 0);
  if (dw) return dw;
  if (x[0] === y[0]) return 0;
  return x[0] < y[0] ? -1 : 1;
}

function playerPresent(players, pid) {
  if (!players) return false;
  if (typeof players.has === 'function') return !!players.has(pid);
  if (typeof players.get === 'function') return !!players.get(pid);
  return false;
}

function pruneBoard(st, players) {
  if (!st.board || !st.board.size) return;
  if (!players) return;
  const pids = [...st.board.keys()];
  for (let i = 0; i < pids.length; i++) {
    const pid = pids[i];
    if (!playerPresent(players, pid)) st.board.delete(pid);
  }
}

function boardEntry(pid, row) {
  return [pid, intOr(row.wins, 0), intOr(row.best, 0), intOr(row.medals, 0)];
}

function sortedBoard(rows) {
  rows.sort(compareBoard);
  if (rows.length > MAX_BOARD) rows.length = MAX_BOARD;
  return rows;
}

function boardRows(world, st) {
  const out = [];
  if (!st.board || !st.board.size) return out;
  const players = world.players;
  if (!players) return out;
  pruneBoard(st, players);
  for (const [pid, row] of st.board) {
    if (!row) continue;
    out.push(boardEntry(pid, row));
  }
  return sortedBoard(out);
}

function snapshotPayload(a, b) {
  if (!Object.keys(a).length && !b.length) return undefined;
  return { a, b };
}

function snapshot(world, p) {
  if (!isObject(world)) return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  const a = {};
  activeEntry(world, st, a);
  const b = boardRows(world, st);
  return snapshotPayload(a, b);
}

function init(world) {
  if (!isObject(world)) return;
  stateOf(world, true);
}

export default { id: 'camp-gauntlet', on: true, init, tick, playerTick, input, snapshot };
