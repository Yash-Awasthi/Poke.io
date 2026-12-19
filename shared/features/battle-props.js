// Battle correctness proofs (T7 R3): RNG-correct damage roll helper, accuracy
// bounds, deterministic action ordering and live validation of combat damage
// fx events. Pure helpers mirror shared/rules.js calcDamage and
// shared/world/combat.js hit() without editing either file. The registry
// feature never draws RNG and only reads player state; on a malformed damage
// event it pushes a txt warning to the attacker and one feed warning per reason.
import { calcDamage } from '../rules.js';

const MAX_N = 1e9;
const DMG_FX = 'dmg';

export function clamp01(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

export function num(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

// Damage roll using the combat 0.85..1.0 factor: mul is scaled by
// (0.85 + 0.15 * roll) before calcDamage so the result matches a real hit at
// roll 1. Inputs are sanitized (level 1..100, power/atk/def/mul non-negative
// defaults, roll clamped to [0, 1]). Always returns an integer >= 1.
export function damageRoll(lvl, power, atk, def, mul = 1, roll = 0.85) {
  const L = Math.max(1, Math.min(100, Math.floor(num(lvl, 5))));
  const pw = Math.max(0, num(power, 50));
  const a = Math.max(1, num(atk, 50));
  const d = Math.max(1, num(def, 50));
  const m = Math.max(0, num(mul, 1));
  const factor = 0.85 + 0.15 * clamp01(roll);
  return calcDamage(L, pw, a, d, m * factor);
}

// Accuracy check: acc <= 0 always hits (matches combat data where ac: 0 means
// always hits); otherwise compares clamp01(roll) * 100 < acc. With roll uniform
// on [0, 1) the hit probability for acc in (0, 100] equals acc / 100. Strict
// '<' means acc 100 still misses at roll = 1 (outside the [0, 1) roll range).
export function accuracyHit(acc, roll = 0.5) {
  const ac = num(acc, 0);
  if (ac <= 0) return true;
  return clamp01(roll) * 100 < ac;
}

// Returns a new array ordered by prio desc, speed desc, seq asc, id asc.
// Missing keys default to 0; ties are fully broken by seq then id, and the
// underlying sort is stable for rows with identical keys. Input is not mutated.
export function orderActions(actions) {
  const rows = Array.isArray(actions) ? actions : [];
  return rows
    .map(row => {
      const o = row && typeof row === 'object' ? row : {};
      const rawId = o.id === undefined || o.id === null ? 0 : o.id;
      return {
        row,
        prio: num(o.prio, 0),
        speed: num(o.speed, 0),
        seq: num(o.seq, 0),
        id: String(rawId),
      };
    })
    .sort((a, b) => b.prio - a.prio || b.speed - a.speed || a.seq - b.seq || a.id.localeCompare(b.id))
    .map(x => x.row);
}

// Validates a combat damage fx { k: 'dmg', id, by, v, e, c }. Returns null when
// valid, else a short reason string: 'ev' (not a damage event), 'v' (damage not
// a finite non-negative integer), 'e' (effectiveness outside 0..8), 'c' (crit
// flag not 0/1/undefined) or 'cap' (damage exceeds ceil(targetMh * 1.5), which
// tolerates the per-hit overkill/cap used by combat).
export function checkDamageEvent(ev, targetMh = Infinity) {
  if (!ev || typeof ev !== 'object' || ev.k !== DMG_FX) return 'ev';
  if (!Number.isFinite(ev.v) || ev.v < 0 || Math.floor(ev.v) !== ev.v) return 'v';
  if (!Number.isFinite(ev.e) || ev.e < 0 || ev.e > 8) return 'e';
  if (!(ev.c === 0 || ev.c === 1 || ev.c === undefined)) return 'c';
  if (Number.isFinite(targetMh) && targetMh > 0 && ev.v > Math.ceil(targetMh * 1.5)) return 'cap';
  return null;
}

const S = new WeakMap();

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { n: 0, bad: 0, last: null, warned: new Set() };
    S.set(world, st);
  }
  return st;
}

function playerOf(world, id) {
  const players = world && world.players;
  if (!players) return null;
  if (typeof players.get === 'function') {
    const p = players.get(id);
    return p === undefined ? null : p;
  }
  if (typeof id === 'number' || typeof id === 'string') {
    const p = players[id];
    return p === undefined ? null : p;
  }
  return null;
}

function warnText(reason) {
  return 'Battle proof warning: damage event failed ' + reason + ' check.';
}

function onEvent(world, ev) {
  if (!world || typeof world !== 'object') return;
  if (!ev || ev.k !== DMG_FX) return;
  const st = stateOf(world);
  const q = playerOf(world, ev.id);
  const targetMh = q && Number.isFinite(q.mh) ? q.mh : Infinity;
  const reason = checkDamageEvent(ev, targetMh);
  st.n = Math.min(MAX_N, st.n + 1);
  if (reason) {
    st.bad = Math.min(MAX_N, st.bad + 1);
    const text = warnText(reason);
    const attacker = playerOf(world, ev.by);
    const fx = Array.isArray(world.fx) ? world.fx : null;
    if (fx) {
      if (attacker) {
        fx.push({
          k: 'txt',
          id: ev.by,
          x: Math.round(ev.x || 0),
          y: Math.round(ev.y || 0),
          s: text,
        });
      }
      if (!st.warned.has(reason)) {
        st.warned.add(reason);
        fx.push({ k: 'feed', s: text });
      }
    }
  } else {
    st.last = [ev.v | 0, Number(ev.e) || 0, ev.c ? 1 : 0];
  }
}

function snapshot(world) {
  const st = world && typeof world === 'object' ? S.get(world) : null;
  if (!st || st.n === 0) return undefined;
  return { n: st.n, bad: st.bad, last: st.last ? st.last.slice() : null };
}

export default { id: 'battle-props', on: true, onEvent, snapshot };
