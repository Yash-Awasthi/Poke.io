// Juice pack impact: hit-stop and heavy-hit knockback accent (old lines 52-73).
import { impactStopActive, impactStopRequest } from '../../impact-stop.js';

const TARGET_STUN = 0.065;
const ATTACKER_STUN = 0.05;

export function impactDurationFor(ev) {
  if (!ev || ev.k !== 'dmg' || !(ev.v > 0)) return 0;
  if (!(ev.c === 1 || ev.e > 1)) return 0;
  return TARGET_STUN;
}

export function impactOnEvent(world, ev, stateOf, isObject) {
  if (!ev || ev.k !== 'dmg' || !(ev.v > 0)) return;
  if (!(ev.c === 1 || ev.e > 1)) return;
  if (!isObject(world) || !world.players || typeof world.players.get !== 'function') return;

  const q = world.players.get(ev.id);
  if (!q || q.dead) return;
  const a = world.players.get(ev.by);
  const st = stateOf(world);
  const composed = st.hs && impactStopActive(world);

  if (st.hs) {
    if (composed) {
      impactStopRequest(world, impactDurationFor(ev), ev, 'juice');
    } else {
      if (!(q.stun > 0.1)) q.stun = Math.max(q.stun || 0, TARGET_STUN);
      if (a && !a.dead && !(a.stun > 0.1)) a.stun = Math.max(a.stun || 0, ATTACKER_STUN);
    }
  }

  if (st.kb && a && !a.dead && q.A?.anchor !== true) {
    const angle = Math.atan2(q.y - a.y, q.x - a.x);
    const mag = 70 * Math.max(0.2, Math.min(1.4, 4 / Math.sqrt(q.kg || 4)));
    q.kx = (q.kx || 0) + Math.cos(angle) * mag;
    q.ky = (q.ky || 0) + Math.sin(angle) * mag;
  }
}
