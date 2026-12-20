import {
  ATTUNE_CD,
  FONT_DONE,
  FONT_R,
  HUMANS_MAX,
  ORB_DX,
  SHOW_CAP,
  SHOW_R,
  TXT,
  attunedCount,
  buildFonts,
  compareFontRegion,
  compareIds,
  finite,
  hasFontBit,
  human,
  maskOf,
  nearestFont,
  playerCoords,
  pushFeed,
  pushTxt,
  trainerName,
  validFont,
  withFontBit,
  withinRadius,
} from './geom.js';

const STATE = new WeakMap();

export function stateOf(world) {
  if (!world || typeof world !== 'object') return null;
  return STATE.get(world) || null;
}

export function init(world) {
  if (!world || typeof world !== 'object') return undefined;
  const existing = STATE.get(world);
  if (existing) return existing;
  const state = {
    fonts: buildFonts(world),
    rows: new Map(),
    lit: new Set(),
  };
  STATE.set(world, state);
  return state;
}

function ensureState(world) {
  return stateOf(world) || init(world) || null;
}

export function rowOf(state, p) {
  if (!state || !state.rows) return { cdUntil: 0, attuned: 0 };
  const pid = p && p.id;
  let row = state.rows.get(pid);
  if (!row) {
    row = { cdUntil: 0, attuned: 0 };
    state.rows.set(pid, row);
  }
  return row;
}

function partnerTypes(p) {
  return p && Array.isArray(p.types) ? p.types : null;
}

function blockedWorld(world) {
  return !!world.over || world.mode === 'br';
}

function isOffer(msg) {
  return !!msg && msg.op === 'offer';
}

function coolingDown(row, now) {
  return now < finite(row && row.cdUntil);
}

function cooldownLeft(row, now) {
  return Math.ceil(finite(row && row.cdUntil) - now);
}

function attune(world, state, p, row, fx, mask, x, y, now) {
  const nextMask = withFontBit(mask, fx.r);
  p.fonts = nextMask;
  row.cdUntil = now + ATTUNE_CD;
  row.attuned += 1;
  if (typeof world.gainBond === 'function') world.gainBond(p, 1);
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('e', Math.round(x) + ORB_DX, Math.round(y));
  }
  pushTxt(world, p, TXT.attuned(fx.type, attunedCount(nextMask)));
  if (!state.lit.has(fx.r)) {
    state.lit.add(fx.r);
    pushFeed(world, TXT.worldFirst(trainerName(p), fx.type));
  }
}

export function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!human(p)) return;
  if (blockedWorld(world)) return;
  if (!isOffer(msg)) return;
  const state = ensureState(world);
  if (!state) return;
  if (!state.fonts.length) {
    pushTxt(world, p, TXT.noFont);
    return;
  }
  const { x, y } = playerCoords(p);
  const near = nearestFont(state.fonts, x, y, FONT_R);
  if (!near) {
    pushTxt(world, p, TXT.noNear);
    return;
  }
  const now = finite(world.time);
  const row = rowOf(state, p);
  if (coolingDown(row, now)) {
    pushTxt(world, p, TXT.cooldown(cooldownLeft(row, now)));
    return;
  }
  const fx = near.font;
  const mask = maskOf(p);
  if (hasFontBit(mask, fx.r)) {
    pushTxt(world, p, TXT.already(fx.type));
    return;
  }
  const types = partnerTypes(p);
  if (!types || !types.length) {
    pushTxt(world, p, TXT.noTypes);
    return;
  }
  if (!types.includes(fx.type)) {
    pushTxt(world, p, TXT.mismatch(fx.type));
    return;
  }
  attune(world, state, p, row, fx, mask, x, y, now);
}

function livingHumans(world) {
  const map = world && world.players;
  if (!map || typeof map.values !== 'function') return [];
  const list = [];
  for (const q of map.values()) {
    if (!human(q) || q.dead) continue;
    list.push(q);
  }
  list.sort(compareIds);
  return list.slice(0, HUMANS_MAX);
}

function addNearFonts(nearSet, fonts, x, y) {
  for (let i = 0; i < fonts.length; i++) {
    const f = fonts[i];
    if (!validFont(f)) continue;
    if (withinRadius(f.x, f.y, x, y, SHOW_R)) nearSet.set(f.r, f);
  }
}

function nearSummary(state, q) {
  const mask = maskOf(q);
  const { x, y } = playerCoords(q);
  const near = nearestFont(state.fonts, x, y, FONT_R);
  const nearIdx = near ? near.font.r : -1;
  const nearDist = near ? Math.round(near.dist) : 0;
  const nearDone = near && hasFontBit(mask, near.font.r) ? FONT_DONE : 0;
  const row = [q.id, mask, nearIdx, nearDist, nearDone];
  return { mask, x, y, near, row };
}

function snapshotRows(state, humans) {
  const rows = [];
  const nearSet = new Map();
  for (let i = 0; i < humans.length; i++) {
    const q = humans[i];
    const info = nearSummary(state, q);
    rows.push(info.row);
    addNearFonts(nearSet, state.fonts, info.x, info.y);
  }
  return { rows, nearSet };
}

function snapshotFonts(nearSet) {
  return [...nearSet.values()]
    .sort(compareFontRegion)
    .slice(0, SHOW_CAP)
    .map(f => [f.r, f.type, f.x, f.y]);
}

export function snapshot(world) {
  const state = stateOf(world);
  if (!state) return undefined;
  if (!world || !world.players || typeof world.players.values !== 'function') {
    return undefined;
  }
  const humans = livingHumans(world);
  const { rows, nearSet } = snapshotRows(state, humans);
  const fonts = snapshotFonts(nearSet);
  if (!fonts.length && !rows.length) return undefined;
  return { f: fonts, r: rows };
}
