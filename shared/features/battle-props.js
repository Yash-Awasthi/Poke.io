// Battle correctness proofs (T7 R3): RNG-correct damage roll helper, accuracy
// bounds, deterministic action ordering and live validation of combat damage
// fx events. Pure helpers mirror shared/rules.js calcDamage and
// shared/world/combat.js hit() without editing either file. The registry
// feature never draws RNG and only reads player state; on a malformed damage
// event it pushes a txt warning to the attacker and one feed warning per reason.
import { MAX_N, DMG_FX } from './parts/battle-props/math.js';
import { checkDamageEvent } from './parts/battle-props/check.js';
export { clamp01, num, damageRoll, accuracyHit, orderActions } from './parts/battle-props/math.js';
export { checkDamageEvent } from './parts/battle-props/check.js';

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
