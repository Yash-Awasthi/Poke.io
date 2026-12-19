import { CLIMATES, CLIMATE_BY_ID, climateCodexDefaults, climateCodexSee, climateSurveyProgress, climateRegionsSurveyed, CLIMATE_CODEX_RULE, CLIMATE_FEED, CLIMATE_STORY, seasonIndex, seasonName } from '../climates.js';
import { REGIONS } from '../regions.js';

export const CS = Object.freeze({
  probe: 0.5,
  expFirst: 2,
  expSurvey: 4,
  bondSurvey: 1,
  orbSurvey: 'e',
  orbDx: 28,
  rowCap: 8,
  nameMax: 20,
});

const TXT_GAP = 2;
const SEASON_BITS = 15;
const CLIMATE_BITS = 1023;

export const MSG = Object.freeze({
  bad: () => 'Not now.',
  noWorld: () => 'No climate data here.',
  inspect: (climateName, season, regionName, have, need, surveyed, seen) =>
    `Climate ${climateName} (${season}) - ${regionName} survey ${have}/${need} - regions surveyed ${surveyed} - climates seen ${seen}/${CLIMATES.length}`,
  reward: regionName => `Climate survey complete in ${regionName}! +4x EXP, +1 bond, EXP orb.`,
  feed: (who, regionName) => `${who} completed the ${regionName} climate survey!`,
});

const S = new WeakMap();

function isRecord(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isWorldKey(world) {
  return !!world && (typeof world === 'object' || typeof world === 'function');
}

function stateOf(world) {
  if (!isWorldKey(world)) return null;
  let st = S.get(world);
  if (!st || !(st.rows instanceof Map)) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

export function init(world) {
  stateOf(world);
}

function freshRow() {
  return {
    ledger: climateCodexDefaults(null),
    doneRegions: new Set(),
    acc: 0,
    lastTxtAt: -1e9,
  };
}

export function rowOf(st, p) {
  if (!st || !(st.rows instanceof Map) || !p) return null;
  const pid = p.id;
  const have = st.rows.get(pid);
  if (have) return have;
  const row = freshRow();
  st.rows.set(pid, row);
  return row;
}

export function isHuman(p) {
  return isRecord(p) && !p.wild && !p.npc && !p.bot;
}

export function livingHuman(p) {
  return isHuman(p) && !p.dead;
}

export function ready(world, p) {
  if (!p || !world) return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return false;
  return players.get(p.id) === p && livingHuman(p) && !world.over && world.mode !== 'br';
}

function finiteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function safeCoord(v) {
  return finiteNumber(v) ? v : 0;
}

export function validRegionIndex(region) {
  return Number.isInteger(region) && region >= 0 && region < REGIONS.length;
}

function nowSec(world) {
  return finiteNumber(world?.time) ? world.time : 0;
}

export function regionName(world, region) {
  if (validRegionIndex(region)) {
    const named = REGIONS[region]?.n;
    if (typeof named === 'string' && named) return named;
  }
  const alt = world?.d?.regions?.[region]?.n;
  if (validRegionIndex(region) && typeof alt === 'string' && alt) return alt;
  return 'Region ' + region;
}

export function seasonLabel(world) {
  return seasonName(nowSec(world));
}

export function seasonIdx(world) {
  const idx = seasonIndex(seasonLabel(world));
  return idx >= 0 && idx <= 3 ? idx : 0;
}

export function popcount(mask) {
  let v = finiteNumber(mask) ? Math.trunc(mask) : 0;
  if (v < 0) v = 0;
  let n = 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
}

function climateSeasons(ledger) {
  if (!isRecord(ledger)) return null;
  const climates = ledger.climates;
  return isRecord(climates) ? climates : null;
}

export function climateMask(ledger) {
  const climates = climateSeasons(ledger);
  if (!climates) return 0;
  let mask = 0;
  for (let i = 0; i < CLIMATES.length; i++) {
    const id = CLIMATES[i].id;
    if (!Object.hasOwn(climates, id)) continue;
    const value = climates[id];
    if (!finiteNumber(value)) continue;
    if ((Math.trunc(value) & SEASON_BITS) === 0) continue;
    mask |= 1 << i;
  }
  return mask & CLIMATE_BITS;
}

export function seasonsSeen(ledger) {
  const climates = climateSeasons(ledger);
  if (!climates) return 0;
  let all = 0;
  for (let i = 0; i < CLIMATES.length; i++) {
    const id = CLIMATES[i].id;
    if (!Object.hasOwn(climates, id)) continue;
    const value = climates[id];
    if (!finiteNumber(value)) continue;
    all |= Math.trunc(value) & SEASON_BITS;
  }
  return popcount(all & SEASON_BITS);
}

function knownClimateId(climateId) {
  return typeof climateId === 'string' && Object.hasOwn(CLIMATE_BY_ID, climateId);
}

function worldClimate(world, x, y) {
  if (!world || typeof world.climateAt !== 'function') return null;
  const id = world.climateAt(safeCoord(x), safeCoord(y));
  return typeof id === 'string' ? id : null;
}

function worldRegion(world, x, y) {
  if (!world || typeof world.regionOf !== 'function') return -1;
  const region = world.regionOf(safeCoord(x), safeCoord(y));
  return validRegionIndex(region) ? region : -1;
}

function climateNameOf(climateId) {
  if (knownClimateId(climateId)) return CLIMATE_BY_ID[climateId].n;
  return typeof climateId === 'string' ? climateId : 'Unknown';
}

function resolvePlayer(world, p) {
  const players = world?.players;
  if (!players || typeof players.get !== 'function') return undefined;
  return players.get(p?.id);
}

function trainerName(p) {
  const raw = p && typeof p.name === 'string' ? p.name.trim() : '';
  const cut = raw.slice(0, CS.nameMax);
  return cut || 'A trainer';
}

function pushFx(world, ev) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push(ev);
}

function pushTxt(world, p, text) {
  if (!p) return;
  pushFx(world, { k: 'txt', id: p.id, s: text });
}

function pushFeed(world, text, x, y) {
  pushFx(world, { k: 'feed', s: text, x, y });
}

function levelChunkOf(world, p) {
  if (!world || typeof world.lvlChunk !== 'function') return 0;
  const chunk = world.lvlChunk(p);
  if (!finiteNumber(chunk) || chunk <= 0) return 0;
  return chunk;
}

function payExp(world, p, multiplier) {
  if (!world || typeof world.gain !== 'function') return false;
  const chunk = levelChunkOf(world, p);
  if (!(chunk > 0)) return false;
  const amount = chunk * multiplier;
  if (!finiteNumber(amount) || amount <= 0) return false;
  world.gain(p, amount);
  return true;
}

function payBond(world, p, amount) {
  if (!world || typeof world.gainBond !== 'function') return false;
  world.gainBond(p, amount);
  return true;
}

function spawnSurveyOrb(world, p) {
  if (!world || typeof world.spawnOrb !== 'function') return false;
  const x = Math.round(safeCoord(p?.x)) + CS.orbDx;
  const y = Math.round(safeCoord(p?.y));
  world.spawnOrb(CS.orbSurvey, x, y, 1);
  return true;
}

function announceFirst(world, p, climateId, res, row) {
  payExp(world, p, CS.expFirst);
  const climate = CLIMATE_BY_ID[climateId];
  const note = CLIMATE_STORY[climateId];
  row.lastTxtAt = nowSec(world);
  pushTxt(world, p, CLIMATE_FEED.first(climate.n, res.seasonName, note));
}

function announceSeason(world, p, climateId, res, row) {
  const now = nowSec(world);
  if (now - row.lastTxtAt < TXT_GAP) return false;
  const climate = CLIMATE_BY_ID[climateId];
  row.lastTxtAt = now;
  pushTxt(world, p, CLIMATE_FEED.season(climate.n, res.seasonName));
  return true;
}

function completeSurvey(world, p, region, row) {
  if (!validRegionIndex(region)) return false;
  if (!(row.doneRegions instanceof Set)) row.doneRegions = new Set();
  if (row.doneRegions.has(region)) return false;
  const sv = climateSurveyProgress(row.ledger, region);
  if (!sv || !sv.complete) return false;
  row.doneRegions.add(region);
  payExp(world, p, CS.expSurvey);
  payBond(world, p, CS.bondSurvey);
  spawnSurveyOrb(world, p);
  pushTxt(world, p, MSG.reward(sv.name));
  const x = Math.round(safeCoord(p?.x));
  const y = Math.round(safeCoord(p?.y));
  pushFeed(world, MSG.feed(trainerName(p), sv.name), x, y);
  return true;
}

export function playerTick(world, p, dt) {
  const me = resolvePlayer(world, p);
  if (me !== p || !livingHuman(me)) return;
  if (!world || world.over || world.mode === 'br') return;
  if (!finiteNumber(dt) || dt <= 0) return;
  const st = stateOf(world);
  if (!st) return;
  const row = rowOf(st, me);
  if (!row) return;
  row.acc += dt;
  if (!(row.acc >= CS.probe)) return;
  row.acc = 0;
  const climateId = worldClimate(world, me.x, me.y);
  if (!knownClimateId(climateId)) return;
  const region = worldRegion(world, me.x, me.y);
  const season = seasonIdx(world);
  const res = climateCodexSee(row.ledger, climateId, season, region);
  if (!res || !res.added) return;
  if (res.first) {
    announceFirst(world, me, climateId, res, row);
  } else if (res.seasonNew || res.regionNew) {
    announceSeason(world, me, climateId, res, row);
  }
  if (region >= 0) completeSurvey(world, me, region, row);
}

export function input(world, p, msg) {
  if (!isRecord(msg) || msg.op !== 'inspect') return;
  const me = resolvePlayer(world, p) || null;
  if (!ready(world, me)) {
    if (me) pushTxt(world, me, MSG.bad());
    return;
  }
  if (typeof world.climateAt !== 'function' || typeof world.regionOf !== 'function') {
    pushTxt(world, me, MSG.noWorld());
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  const row = rowOf(st, me);
  if (!row) return;
  const climateId = worldClimate(world, me.x, me.y);
  const region = worldRegion(world, me.x, me.y);
  const season = seasonLabel(world);
  const seen = popcount(climateMask(row.ledger));
  const surveyed = climateRegionsSurveyed(row.ledger);
  const sv = region >= 0 ? climateSurveyProgress(row.ledger, region) : null;
  const text = MSG.inspect(
    climateNameOf(climateId),
    season,
    regionName(world, region),
    sv ? sv.have : 0,
    sv ? sv.need : 0,
    surveyed,
    seen,
  );
  pushTxt(world, me, text);
}

function collectLivingHumans(world) {
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return [];
  const out = [];
  for (const q of players.values()) {
    if (livingHuman(q)) out.push(q);
  }
  return out;
}

function id32(p) {
  const n = Number(p?.id);
  return Number.isFinite(n) ? Math.trunc(n) | 0 : 0;
}

function sortByPid(rows) {
  return rows.sort((a, b) => id32(a) - id32(b));
}

function snapshotRow(world, st, q, blank) {
  const rawPid = q?.id;
  const row = st && st.rows ? st.rows.get(rawPid) : null;
  const ledger = row && isRecord(row.ledger) ? row.ledger : blank;
  const region = worldRegion(world, q?.x, q?.y);
  const climateId = worldClimate(world, q?.x, q?.y);
  const ci = CLIMATES.findIndex(c => c.id === climateId);
  const regions = isRecord(ledger.regions) ? ledger.regions : null;
  const rmask = region >= 0 && regions && Object.hasOwn(regions, region) ? (regions[region] | 0) & CLIMATE_BITS : 0;
  const cmask = climateMask(ledger);
  const regionsDone = climateRegionsSurveyed(ledger);
  const seasons = seasonsSeen(ledger);
  const sv = region >= 0 ? climateSurveyProgress(ledger, region) : null;
  return [
    id32(q),
    cmask,
    seasons,
    regionsDone,
    region,
    rmask,
    ci,
    sv ? sv.have : 0,
    sv ? sv.need : 0,
  ];
}

export function snapshot(world) {
  const humans = sortByPid(collectLivingHumans(world));
  if (!humans.length) return undefined;
  const st = stateOf(world);
  const blank = climateCodexDefaults(null);
  const rows = [];
  const cap = Math.min(humans.length, CS.rowCap);
  for (let i = 0; i < cap; i++) {
    rows.push(snapshotRow(world, st, humans[i], blank));
  }
  return {
    s: seasonIdx(world),
    sn: seasonLabel(world),
    r: rows,
  };
}

export default { id: 'climate-survey', on: true, init, playerTick, input, snapshot };
