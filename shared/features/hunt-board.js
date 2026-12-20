// Hunt board feature: seeded wild-species bounties offered by town boards.
// Per-world state lives in a WeakMap; rolls depend only on world seed,
// town id, bounty sequence and player id.

const ID = 'hunt-board';
const DROP_CD = 5;
const COMPLETE_CD = 20;
const ORB_DX = 26;
const HUMANS_MAX = 4;
const NAME_MAX = 14;
const TXT = Object.freeze({
  dropNone: 'No active bounty to drop.',
  drop: 'Dropped the ',
  busy: 'Finish or drop your current bounty first (Shift+BracketRight drops).',
  cool: 'Bounty board cooldown: ',
  noTown: 'Find a town to take a bounty from its board.',
  full: 'No bounty available right now.',
  accept: 'Bounty accepted: ',
  progress: 'Bounty progress: ',
  complete: 'Bounty complete: ',
  feed: ' completed a ',
});

const STATES = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function finite(v) {
  return Number.isFinite(v) ? v : 0;
}

function human(p) {
  return !!p && p.id != null && !p.wild && !p.npc && !p.bot;
}

function positiveId(v) {
  if (v == null) return false;
  try {
    return v > 0;
  } catch {
    return false;
  }
}

function pushTxt(world, id, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s });
}

function pushFeed(world, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s });
}

function spName(world, sp) {
  return String(world?.d?.species?.[sp]?.n || sp || 'Unknown').slice(0, NAME_MAX);
}

function trainerName(p) {
  return String(p?.name || 'Trainer').slice(0, NAME_MAX);
}

function hash32(...parts) {
  let h = 0x811c9dc5;
  const text = parts.map(v => String(v)).join('\x1f');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function speciesKeys(species) {
  let keys = Object.keys(species)
    .filter(sp => {
      const row = species[sp];
      return !!row && row.base === sp && !row.leg;
    })
    .sort();
  if (!keys.length) keys = Object.keys(species).sort();
  return keys;
}

function bountySpecies(world, ...parts) {
  const species = world?.d?.species;
  if (!species || typeof species !== 'object') return null;
  const keys = speciesKeys(species);
  if (!keys.length) return null;
  return keys[hash32(...parts) % keys.length];
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map() };
    STATES.set(world, st);
  }
  return st;
}

export function init(world) {
  stateOf(world);
}

function newRow() {
  return { started: 0, completed: 0 };
}

function rowOf(world, p) {
  const st = stateOf(world);
  if (!st || !p || p.id == null) return newRow();
  let row = st.rows.get(p.id);
  if (!row) {
    row = newRow();
    st.rows.set(p.id, row);
  }
  return row;
}

function compareIds(a, b) {
  const an = Number(a.id);
  const bn = Number(b.id);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  const as = String(a.id);
  const bs = String(b.id);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

function playerIterable(world) {
  if (!isObj(world)) return null;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return null;
  try {
    const it = players.values();
    if (!it || typeof it[Symbol.iterator] !== 'function') return null;
    return it;
  } catch {
    return null;
  }
}

function livingHumans(world) {
  const it = playerIterable(world);
  if (!it) return [];
  const list = [];
  for (const p of it) {
    if (human(p) && !p.dead) list.push(p);
  }
  list.sort(compareIds);
  return list.slice(0, HUMANS_MAX);
}

function nearTownOf(world, p) {
  if (!isObj(world) || typeof world.nearTown !== 'function') return null;
  try {
    return world.nearTown(p.x, p.y);
  } catch {
    return null;
  }
}

function nextSeq(p) {
  return (Number.isFinite(p.bountySeq) ? Math.floor(p.bountySeq) : 0) + 1;
}

function needFor(world, town, seq, p, sp) {
  const h = hash32(world.seed, 'bounty-need', town.id, seq, p.id, sp);
  return 2 + (h % 2);
}

function makeBounty(town, sp, need) {
  return {
    town: Number(town.id),
    tn: String(town.n || 'Town').slice(0, NAME_MAX),
    sp,
    need,
    have: 0,
  };
}

function droppedText(tn) {
  return `${TXT.drop}${tn} bounty.`;
}

function cooldownText(p, now) {
  const left = Math.ceil(p.bountyCdUntil - now);
  return `${TXT.cool}${left}s`;
}

function acceptedText(world, sp, need, tn) {
  return `${TXT.accept}${spName(world, sp)} x${need} (${tn}).`;
}

function progressText(name, have, need) {
  return `${TXT.progress}${name} ${have}/${need}.`;
}

function rewardLabel(kind) {
  return kind === 'rare-candy' ? 'Rare Candy' : 'EXP orb';
}

function completeText(name, need, kind) {
  const reward = rewardLabel(kind);
  return `${TXT.complete}${name} x${need}! ${reward} dropped.`;
}

function feedText(p, name, tn) {
  return `${trainerName(p)}${TXT.feed}${name} bounty in ${tn}!`;
}

function handleDrop(world, p, now) {
  if (!p.bounty) {
    pushTxt(world, p.id, TXT.dropNone);
    return;
  }
  const tn = p.bounty.tn;
  p.bounty = null;
  p.bountyCdUntil = now + DROP_CD;
  pushTxt(world, p.id, droppedText(tn));
}

function handleAccept(world, p, now) {
  if (p.bounty) {
    pushTxt(world, p.id, TXT.busy);
    return;
  }
  if (now < finite(p.bountyCdUntil)) {
    pushTxt(world, p.id, cooldownText(p, now));
    return;
  }
  const town = nearTownOf(world, p);
  if (!town) {
    pushTxt(world, p.id, TXT.noTown);
    return;
  }
  const seq = nextSeq(p);
  const sp = bountySpecies(world, world.seed, 'bounty', town.id, seq, p.id);
  if (!sp) {
    pushTxt(world, p.id, TXT.full);
    return;
  }
  const need = needFor(world, town, seq, p, sp);
  const bounty = makeBounty(town, sp, need);
  p.bountySeq = seq;
  p.bounty = bounty;
  rowOf(world, p).started++;
  pushTxt(world, p.id, acceptedText(world, sp, need, bounty.tn));
}

export function input(world, p, msg) {
  if (!isObj(world) || !human(p)) return;
  if (world.over || world.mode === 'br') return;
  const op = msg?.op;
  const now = finite(world.time);
  if (op === 'drop') {
    handleDrop(world, p, now);
    return;
  }
  if (op !== 'accept') return;
  handleAccept(world, p, now);
}

function creditedWildEvent(world, ev) {
  if (!isObj(world) || !ev || typeof ev !== 'object') return null;
  if (ev.k === 'ko') {
    if (ev.w === 1 && positiveId(ev.by)) return { pid: ev.by, sp: ev.sp };
    return null;
  }
  if (ev.k === 'catch') {
    if (positiveId(ev.id)) return { pid: ev.id, sp: ev.sp };
    return null;
  }
  return null;
}

function progressBounty(b, sp) {
  if (!b || typeof b.sp !== 'string' || b.sp !== sp) return null;
  b.have = (Number.isFinite(b.have) ? Math.floor(b.have) : 0) + 1;
  const need = Number.isFinite(b.need) && b.need > 0 ? Math.floor(b.need) : 2;
  return { have: b.have, need };
}

function completeActiveBounty(world, p, b, name, need) {
  const tn = b.tn;
  p.bounty = null;
  const done = (Number.isFinite(p.bountyDone) ? Math.floor(p.bountyDone) : 0) + 1;
  p.bountyDone = done;
  p.bountyCdUntil = finite(world.time) + COMPLETE_CD;
  const kind = done % 3 === 0 ? 'rare-candy' : 'e';
  if (typeof world.spawnOrb === 'function') {
    try {
      world.spawnOrb(kind, Math.round(finite(p.x)) + ORB_DX, Math.round(finite(p.y)));
    } catch {
      // Orb spawning is best-effort; completion still lands on a broken world.
    }
  }
  rowOf(world, p).completed++;
  pushTxt(world, p.id, completeText(name, need, kind));
  pushFeed(world, feedText(p, name, tn));
}

export function onEvent(world, ev) {
  const credit = creditedWildEvent(world, ev);
  if (!credit) return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const p = players.get(credit.pid);
  if (!human(p) || p.dead) return;
  const b = p.bounty;
  const step = progressBounty(b, credit.sp);
  if (!step) return;
  const name = spName(world, credit.sp);
  if (step.have < step.need) {
    pushTxt(world, p.id, progressText(name, step.have, step.need));
    return;
  }
  completeActiveBounty(world, p, b, name, step.need);
}

function activeBounty(q) {
  const b = q.bounty;
  if (!b || typeof b.sp !== 'string') return null;
  return b;
}

function snapshotRow(world, q, now) {
  const b = activeBounty(q);
  const have = b ? (Number.isFinite(b.have) ? b.have : 0) : 0;
  const need = b ? (Number.isFinite(b.need) ? b.need : 0) : 0;
  const spDisp = b ? spName(world, b.sp) : '';
  const tn = b ? String(b.tn || '').slice(0, NAME_MAX) : '';
  const cd = Math.max(0, Math.ceil(finite(q.bountyCdUntil) - now));
  const done = Number.isFinite(q.bountyDone) ? Math.floor(q.bountyDone) : 0;
  return [q.id, have, need, spDisp, tn, cd, done];
}

export function snapshot(world) {
  const humans = livingHumans(world);
  if (!humans.length) return undefined;
  const now = finite(world.time);
  const rows = [];
  for (let i = 0; i < humans.length; i++) {
    rows.push(snapshotRow(world, humans[i], now));
  }
  return rows.length ? { r: rows } : undefined;
}

export default { id: ID, on: true, init, input, onEvent, snapshot };
