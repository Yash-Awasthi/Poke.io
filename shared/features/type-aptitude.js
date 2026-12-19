// Type aptitude awakening feature (shared feature module, card 1-1a).
//
// At levels 20 / 36 / 50 a human partner's species-line signature move (resolved by
// shared/signatures.js) is written into the weakest damaging own-type slot of the live
// four-move bar and announced in the feed. Each signature awakening also adds one pip per
// active-form type to a per-type aptitude ledger. Dual-type species additionally receive a
// secondary-type tutor move at level 28 in place of their weakest damaging own-type slot
// (never the signature slot). A focus index, cycled from the HUD via the 'focus' input
// action, selects which partner the HUD presents.
//
// Pure per-world state lives in a module-level WeakMap keyed by the world object. No RNG is
// drawn here; all hooks tolerate missing world.d fields and non-human entities.

import { signatureMoveId } from '../signatures.js';
import { tutorEntries } from '../typedMoves.js';

const LEVELS = [20, 36, 50];
const DUAL_LEVEL = 28;

/** @type {WeakMap<object, { players: Map<any, any> }>} */
const STATE = new WeakMap();

function getState(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = STATE.get(world);
  if (!st) {
    st = { players: new Map() };
    STATE.set(world, st);
  }
  return st;
}

function recFor(st, pid) {
  let rec = st.players.get(pid);
  if (!rec) {
    rec = {
      seen: null,
      apt: {},
      focus: 0,
      g: { i: -1, n: '', t: 0 },
    };
    st.players.set(pid, rec);
  }
  return rec;
}

function isHumanPlayer(p) {
  return !!p && p.id != null && !p.bot && !p.wild && !p.npc;
}

function partnerName(world, p) {
  if (world && typeof world.spName === 'function') {
    try {
      const n = world.spName(p);
      if (typeof n === 'string' && n) return n;
    } catch {
      // fall through to a local name
    }
  }
  if (p && typeof p.name === 'string' && p.name) return p.name;
  const sp = p ? p.form || p.sp : '';
  const sn = world?.d?.species?.[sp]?.n;
  if (typeof sn === 'string' && sn) return sn;
  return typeof sp === 'string' && sp ? sp : 'Partner';
}

function pushFx(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

function isDamaging(m) {
  return !!m && !!m.c && m.c !== 'status';
}

function movePower(m) {
  const pw = m?.p;
  return typeof pw === 'number' && Number.isFinite(pw) ? pw : 0;
}

function weakestSlot(moves, list, accept, skipId) {
  let slot = -1;
  let best = Infinity;
  for (let i = 0; i < list.length; i++) {
    const id = list[i];
    if (skipId != null && id === skipId) continue;
    const m = moves[id];
    if (!accept(m, id)) continue;
    const pw = movePower(m);
    if (pw < best) {
      best = pw;
      slot = i;
    }
  }
  return slot;
}

export default {
  id: 'type-aptitude',
  on: true,

  init(world) {
    getState(world);
  },

  playerTick(world, p, dt) {
    if (!world || !p || p.id == null) return;
    if (p.wild || p.npc || p.bot || p.dead) return;
    if (!Array.isArray(p.moves) || p.moves.length !== 4) return;
    if (!Array.isArray(p.types) || p.types.length === 0) return;
    if (!world.d || !world.d.moves) return;

    const st = getState(world);
    if (!st) return;
    const rec = recFor(st, p.id);

    const lvl = typeof p.lvl === 'number' && Number.isFinite(p.lvl) ? p.lvl : 0;
    const form = p.form || p.sp;
    if (rec.seen && rec.seen.lvl === lvl && rec.seen.form === form) return;
    rec.seen = { lvl, form };

    const moves = world.d.moves;
    const name = partnerName(world, p);

    // --- Signature awakening: levels 20, 36, 50 ---
    const sid = form != null ? signatureMoveId(world.d, form) : null;
    const dm = sid ? moves[sid] : null;

    if (isDamaging(dm) && lvl >= LEVELS[0] && typeof sid === 'string' && !p.moves.includes(sid)) {
      // Weakest damaging own-type slot, else the weakest slot outright.
      let slot = weakestSlot(
        moves,
        p.moves,
        (m) => isDamaging(m) && p.types.includes(m.t),
        null,
      );
      if (slot < 0) {
        slot = weakestSlot(moves, p.moves, () => true, null);
      }
      if (slot >= 0) {
        p.moves[slot] = sid;
        if (Array.isArray(p.cd)) p.cd[slot] = 0;

        pushFx(world, { k: 'feed', s: `${name} awakened its signature move ${dm.n}!` });
        pushFx(world, { k: 'txt', id: p.id, s: 'Signature move!' });

        // Aptitude ledger: one pip per type of the active form.
        const apt = rec.apt;
        const ft = world.d.pokemon?.[form]?.t;
        if (Array.isArray(ft)) {
          for (const t of ft) {
            if (typeof t === 'string' && t) apt[t] = (apt[t] || 0) + 1;
          }
        }
      }
    }

    // --- Dual-type tutor slot: level 28 ---
    if (lvl >= DUAL_LEVEL && p.types.length > 1) {
      const sec = p.types[1];
      if (typeof sec === 'string' && sec) {
        const hasSec = p.moves.some(n => moves[n]?.t === sec);
        if (!hasSec) {
          const list = tutorEntries([sec], lvl);
          const last = Array.isArray(list) && list.length ? list[list.length - 1] : null;
          const mid = last && typeof last[1] === 'string' ? last[1] : null;
          if (mid && !p.moves.includes(mid)) {
            // Weakest damaging own-type slot that is not the signature slot.
            const slot = weakestSlot(
              moves,
              p.moves,
              (m) => isDamaging(m) && p.types.includes(m.t),
              sid,
            );
            if (slot >= 0) {
              p.moves[slot] = mid;
              if (Array.isArray(p.cd)) p.cd[slot] = 0;
              pushFx(world, { k: 'feed', s: `${name} trained its ${sec} side!` });
            }
          }
        }
      }
    }

    // --- HUD summary for this player ---
    const tier = LEVELS.filter(l => lvl >= l).length;
    const idx = typeof sid === 'string' && sid ? p.moves.indexOf(sid) : -1;
    const dn = dm && typeof dm.n === 'string' ? dm.n : '';
    rec.g = { i: idx, n: dn, t: tier };
  },

  input(world, p, msg) {
    if (!world || !p || p.id == null) return;
    if (!msg || msg.act !== 'focus') return;
    const st = getState(world);
    if (!st) return;
    const rec = recFor(st, p.id);
    const raw = msg.i | 0;
    const i = Math.max(0, Math.min(3, raw));
    rec.focus = i;
    pushFx(world, { k: 'txt', id: p.id, s: 'Focus partner ' + (i + 1) });
  },

  snapshot(world, p) {
    const v = {};
    if (!world) return { v };
    const st = STATE.get(world);
    if (!st) return { v };

    const humans = [];
    const seen = new Set();
    const add = (q) => {
      if (!isHumanPlayer(q)) return;
      if (seen.has(q.id)) return;
      seen.add(q.id);
      humans.push(q);
    };
    if (p) add(p);
    const list = world.players;
    if (list) {
      if (typeof list.values === 'function') {
        for (const q of list.values()) add(q);
      } else if (Array.isArray(list)) {
        for (const q of list) add(q);
      }
    }

    for (const q of humans) {
      if (Object.keys(v).length >= 8) break;
      const rec = st.players.get(q.id);
      if (!rec) continue;
      const g = rec.g || { i: -1, n: '', t: 0 };
      const entries = Object.entries(rec.apt || {})
        .filter(([, c]) => typeof c === 'number' && c > 0)
        .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
        .slice(0, 6);
      if (entries.length === 0 && !(g.t > 0)) continue;
      const a = {};
      for (const [t, c] of entries) a[t] = c;
      v[q.id] = {
        g: { i: g.i | 0, n: typeof g.n === 'string' ? g.n : '', t: g.t | 0 },
        a,
        f: typeof rec.focus === 'number' ? rec.focus : 0,
      };
    }
    return { v };
  },
};
