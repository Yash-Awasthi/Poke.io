export const S = new WeakMap();
export const PAIR_MAX = 24;

export const RIVAL = Object.freeze({
  pairCap: 6,
  nameMax: 12,
  rematchBond: 1,
  rematchExpMul: 0.5,
  feedEvery: 3,
});

export const MSG = Object.freeze({
  bad: () => 'Not now.',
  first: (other, wins, losses) => `Rivalry started with ${other}: ${wins}W/${losses}L.`,
  rematch: (other, wins, losses, bond, exp) => `Rivalry rematch vs ${other}: ${wins}W/${losses}L (+${bond} bond, +${exp} EXP).`,
  none: () => 'No rivalries yet.',
  head: (other, wins, losses) => `Rival vs ${other}: ${wins}W/${losses}L.`,
});

export const feed = (nameA, nameB, winsA, winsB) => `Rivalry rematch: ${nameA} ${winsA}-${winsB} ${nameB}.`;

export function isObject(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

export function stateOf(world) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { wrapped: false, pairs: new Map() };
    S.set(world, st);
  }
  return st;
}

export function getPlayer(world, id) {
  const map = world && world.players;
  if (!map || typeof map.get !== 'function') return null;
  return map.get(id) || null;
}

export function human(p) {
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot && Number.isFinite(p.id) && Number.isFinite(p.x) && Number.isFinite(p.y);
}

export function clipName(name, id) {
  const raw = String(name || `Trainer ${id}`);
  if (raw.length <= RIVAL.nameMax) return raw;
  return raw.slice(0, RIVAL.nameMax);
}

export function pushFx(world, fx) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push(fx);
}

export function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

/**
 * Build the canonical map key for a pair of player ids.
 * Ids are coerced to signed 32-bit integers and ordered low to high.
 */
export function rivalKey(idA, idB) {
  const a = idA | 0;
  const b = idB | 0;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return `${lo}-${hi}`;
}

/**
 * Fold one more duel result into a rivalry row without mutating the input.
 * The lower id is always `a`, so winsA belongs to a and winsB belongs to b.
 */
export function rivalRecord(pair, winnerId) {
  const src = pair || {};
  return {
    ...src,
    meets: (src.meets || 0) + 1,
    winsA: (src.winsA || 0) + (winnerId === src.a ? 1 : 0),
    winsB: (src.winsB || 0) + (winnerId === src.b ? 1 : 0),
  };
}

export function winsFor(pair, id) {
  return id === pair.a ? pair.winsA : pair.winsB;
}

export function lossesFor(pair, id) {
  return pair.meets - winsFor(pair, id);
}

export function otherIdFor(pair, id) {
  return id === pair.a ? pair.b : pair.a;
}
