// Training vigour: a rare, private-hash "spark" after a credited wild KO gives the active partner a
// temporary exerting strain. While active, KO rewards pay an extra EXP chunk and +1 bond; the strain can
// pass once to party neighbours and nearby allies; walking decays its band window, leaving a cured mark.
// Never reads or advances the world RNG, never writes onto world or player objects (only world.fx txt).
export const VIGOUR = Object.freeze({
  odds: 1024,
  spreadOdds: 3,
  spreadR: 120,
  bandPx: 300,
  jumpMax: 800,
  expBonus: 0.5,
  bondBonus: 1,
  capBands: 4,
  maskCap: 4095,
});

export const STRAINS = Object.freeze([
  Object.freeze({ id: 1, n: 'Spark', bands: 2 }),
  Object.freeze({ id: 2, n: 'Ember', bands: 3 }),
  Object.freeze({ id: 3, n: 'Gale', bands: 4 }),
  Object.freeze({ id: 4, n: 'Grove', bands: 1 }),
]);

const MAX_TARGETS = 4;
const MAX_PIDS = 8;
const MAX_HUMANS = 4;

const S = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && p.id != null && !p.bot && !p.wild && !p.npc;
}

function isLivingHuman(p) {
  return isHuman(p) && !p.dead;
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { mons: new Map(), rolls: new Map(), seq: 0 };
    S.set(world, st);
  }
  return st;
}

export function hash32(...parts) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < parts.length; i++) {
    const s = String(parts[i] ?? '');
    for (let j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= 124;
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function bandsFor(strain) {
  return Math.min(VIGOUR.capBands, (strain % 4) + 1);
}

function makeEntry(strain, x, y) {
  return { strain, left: bandsFor(strain), cured: false, x, y, walk: 0 };
}

function activeOf(st, pid) {
  const e = st.mons.get(pid + ':a');
  return e && !e.cured && e.left > 0 ? e : null;
}

function castTxt(world, id, s) {
  if (Array.isArray(world.fx)) world.fx.push({ k: 'txt', id, s });
}

function spread(world, p, st, seed, ev, strain) {
  const h = hash32(seed, 'spread', ev.by, st.seq++);
  if (h % VIGOUR.spreadOdds !== 0) return;
  const targets = [];
  const party = Array.isArray(p.party) ? p.party : [];
  for (let i = 0; i < 6 && i < party.length; i++) {
    if (!party[i]) continue;
    targets.push({ key: p.id + ':' + i, x: p.x, y: p.y });
  }
  const near = [];
  if (world.players && typeof world.players.values === 'function') {
    for (const q of world.players.values()) {
      if (!isLivingHuman(q) || q.id === p.id) continue;
      const d = Math.hypot((q.x ?? 0) - (p.x ?? 0), (q.y ?? 0) - (p.y ?? 0));
      if (d <= VIGOUR.spreadR) near.push(q);
    }
  }
  near.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0) || String(a.id).localeCompare(String(b.id)));
  for (const q of near) targets.push({ key: q.id + ':a', x: q.x, y: q.y });
  let given = 0;
  for (const t of targets) {
    if (given >= MAX_TARGETS) break;
    if (t.key === p.id + ':a') continue;
    if (st.mons.has(t.key)) continue;
    st.mons.set(t.key, makeEntry(strain, t.x, t.y));
    given++;
    castTxt(world, p.id, `Vigour ${strain} passes on.`);
  }
}

export function init(world) {
  if (!isObj(world)) return;
  S.set(world, { mons: new Map(), rolls: new Map(), seq: 0 });
}

export function onEvent(world, ev) {
  if (!isObj(world) || !isObj(ev)) return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const st = stateOf(world);
  if (ev.k === 'bondGain') {
    if (ev.id == null) return;
    const p = players.get(ev.id);
    if (!isLivingHuman(p) || !activeOf(st, String(p.id))) return;
    if (typeof world.gainBond === 'function') world.gainBond(p, VIGOUR.bondBonus);
    return;
  }
  if (!(ev.k === 'ko' && ev.wild && ev.by > 0)) return;
  const p = players.get(ev.by);
  if (!isLivingHuman(p)) return;
  const pid = String(p.id);
  const akey = pid + ':a';
  const seed = world.seed ?? 0;
  if (!st.mons.has(akey)) {
    const seq = st.seq++;
    st.rolls.set(pid, (st.rolls.get(pid) || 0) + 1);
    const h = hash32(seed, 'vigour', ev.by, ev.sp ?? '', seq);
    if (h % VIGOUR.odds === 0) {
      const strain = ((h >>> 12) % STRAINS.length) + 1;
      st.mons.set(akey, makeEntry(strain, p.x, p.y));
      const row = STRAINS[strain - 1];
      castTxt(world, p.id, `Vigour spark! ${row.n} ${strain} lifts ${p.name || 'partner'}.`);
      spread(world, p, st, seed, ev, strain);
    }
  }
  if (activeOf(st, pid)) {
    let base = 4;
    if (typeof world.lvlChunk === 'function') {
      const v = world.lvlChunk(p);
      if (Number.isFinite(v) && v >= 1) base = v;
    }
    const bonus = Math.max(1, Math.round(base * VIGOUR.expBonus));
    if (typeof world.gain === 'function') world.gain(p, bonus);
    if (typeof world.gainBond === 'function') world.gainBond(p, VIGOUR.bondBonus);
  }
}

function prune(world, st) {
  const players = world.players;
  if (!players || typeof players.has !== 'function') return;
  const seen = new Set();
  for (const key of st.mons.keys()) {
    const raw = key.slice(0, key.lastIndexOf(':'));
    const num = Number(raw);
    if (!players.has(raw) && !(Number.isFinite(num) && players.has(num))) st.mons.delete(key);
    else seen.add(raw);
  }
  if (seen.size > MAX_PIDS) {
    const keep = new Set([...seen].slice(0, MAX_PIDS));
    for (const key of st.mons.keys()) {
      const raw = key.slice(0, key.lastIndexOf(':'));
      if (!keep.has(raw)) st.mons.delete(key);
    }
  }
}

export function playerTick(world, p, _dt) {
  if (!isObj(world) || !isLivingHuman(p)) return;
  const st = S.get(world);
  if (!st) return;
  const prefix = String(p.id) + ':';
  for (const [key, e] of st.mons) {
    if (!key.startsWith(prefix) || !e || e.cured || !(e.left > 0)) continue;
    const x = Number.isFinite(p.x) ? p.x : e.x;
    const y = Number.isFinite(p.y) ? p.y : e.y;
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) {
      e.x = x;
      e.y = y;
      continue;
    }
    const d = Math.hypot(x - e.x, y - e.y);
    e.x = x;
    e.y = y;
    if (d > VIGOUR.jumpMax) continue;
    if (d > 0) e.walk = (e.walk || 0) + d;
    while (e.walk >= VIGOUR.bandPx && e.left > 0) {
      e.walk -= VIGOUR.bandPx;
      e.left -= 1;
    }
    if (e.left <= 0 && !e.cured) {
      e.left = 0;
      e.cured = true;
      castTxt(world, p.id, 'Vigour window closed; strain remembered.');
    }
  }
  prune(world, st);
}

export function input(_world, _p, _msg) {
  return false;
}

export function snapshot(world, p) {
  if (!isObj(world)) return undefined;
  const st = S.get(world);
  if (!st || st.mons.size === 0) return undefined;
  let list;
  if (isObj(p)) {
    if (!isLivingHuman(p)) return undefined;
    list = [p];
  } else {
    list = [];
    if (world.players && typeof world.players.values === 'function') {
      for (const q of world.players.values()) if (isLivingHuman(q)) list.push(q);
    }
    list.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0) || String(a.id).localeCompare(String(b.id)));
    if (list.length > MAX_HUMANS) list = list.slice(0, MAX_HUMANS);
  }
  const out = {};
  for (const q of list) {
    const prefix = String(q.id) + ':';
    const a = st.mons.get(prefix + 'a');
    const aAct = a && !a.cured && a.left > 0 ? a : null;
    const rows = [];
    for (let i = 0; i < 4; i++) {
      const e = st.mons.get(prefix + i);
      if (e) rows.push([i, e.strain, e.left, e.cured ? 1 : 0]);
    }
    if (a) rows.push([4, a.strain, a.left, a.cured ? 1 : 0]);
    if (rows.length === 0) continue;
    rows.sort((x, y) => x[0] - y[0]);
    out[String(q.id)] = [aAct ? aAct.strain : 0, aAct ? aAct.left : 0, rows.slice(0, 6)];
  }
  return Object.keys(out).length ? { p: out } : undefined;
}

export default { id: 'training-vigour', on: true, init, playerTick, onEvent, input, snapshot };
