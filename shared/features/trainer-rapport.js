// Trainer rapport: per-player 0-100 relationships with wandering trainers.
import { WANDERERS, hash32 } from '../trainers.js';

export const RAPPORT = Object.freeze({
  max: 100,
  start: 20,
  giftGain: 8,
  giftCd: 6,
  winFirst: 6,
  winRematch: 12,
  declineLoss: 6,
  hailCd: 2,
  sparCd: 30,
  sparBond: 1,
  giftRange: 200,
  hintRange: 240,
  farPx: 900,
  decayDelay: 12,
  decayPerSec: 0.5,
  jumpMax: 800,
  rowCap: 6,
  snapshotCap: 4,
  feedEvery: 3,
  lineEvery: 20,
});

export const TIERS = Object.freeze([
  Object.freeze({ id: 0, key: 'wary', n: 'Wary', min: 0, giftMul: 1, hint: false, bonusExp: 0, spar: false }),
  Object.freeze({ id: 1, key: 'curious', n: 'Curious', min: 25, giftMul: 1, hint: true, bonusExp: 0, spar: false }),
  Object.freeze({ id: 2, key: 'friendly', n: 'Friendly', min: 50, giftMul: 1.5, hint: true, bonusExp: 0, spar: false }),
  Object.freeze({ id: 3, key: 'trusted', n: 'Trusted', min: 75, giftMul: 1.5, hint: true, bonusExp: 4, spar: false }),
  Object.freeze({ id: 4, key: 'sworn', n: 'Sworn', min: 90, giftMul: 1.5, hint: true, bonusExp: 4, spar: true }),
]);

export const MSG = Object.freeze({
  gift: (name, score) => `${name} accepts your gift. Rapport ${score}/100.`,
  decline: name => `You step back from ${name}. Rapport lowered.`,
  hail: (name, line) => `${name}: ${line}`,
  win: (name, gain, score) => `You and ${name} grow closer (+${gain} rapport, ${score}/100).`,
  tierUp: (name, tier) => `${name} now regards you as ${tier}.`,
  spar: (name, bond = RAPPORT.sparBond) => `You share a friendly spar with ${name}. Bond +${bond}.`,
  busy: name => `${name} needs a moment before another gift.`,
  none: () => 'No wandering trainer is close enough.',
  tierLocked: () => 'Sparring needs a Sworn rapport.',
});

const LINES = Object.freeze([
  Object.freeze(['A cautious nod is all you get for now.', 'Keep your distance until trust is earned.', 'They watch you from the edge of camp.']),
  Object.freeze(['They watch your steps with quiet interest.', 'A question hangs in the air between you.', 'They seem willing to hear you out.']),
  Object.freeze(['They greet you like an old trail companion.', 'A warm nod says you are welcome here.', 'They share their fire without being asked.']),
  Object.freeze(['They share a careful tip for the road ahead.', 'Their guard is down around you now.', 'They trust you with the tricky shortcuts.']),
  Object.freeze(['They would stand beside you against any storm.', 'A sworn trail bond needs few words.', 'They save you a seat by the lantern.']),
]);

export function clampScore(n) {
  return Number.isFinite(n) ? Math.max(0, Math.min(RAPPORT.max, n)) : RAPPORT.start;
}

export function tierFor(score) {
  const s = Number.isFinite(score) ? score : 0;
  for (let i = TIERS.length - 1; i >= 0; i--) if (s >= TIERS[i].min) return TIERS[i];
  return TIERS[0];
}

function tierIdOf(tier) {
  const raw = typeof tier === 'object' && tier ? tier.id : tier;
  return Number.isFinite(raw) ? Math.max(0, Math.min(TIERS.length - 1, Math.trunc(raw))) : 0;
}

export function effectFor(tier) {
  const t = TIERS[tierIdOf(tier)];
  return { giftMul: t.giftMul, hint: t.hint, bonusExp: t.bonusExp, spar: t.spar };
}

export function lineFor(seed, slot, tier) {
  const id = tierIdOf(tier);
  const lines = LINES[id];
  return lines[hash32(seed, 'rapport-line', slot, id) % lines.length];
}

export function rowKey(pid, region, idx) {
  return `${pid}|${region}|${idx}`;
}

const S = new WeakMap();
const WORLD_ROW_CAP = 32;

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function stateOf(world) {
  if (!isObj(world)) return { rows: new Map() };
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function timeOf(world) {
  return Number.isFinite(world?.time) ? world.time : 0;
}

function fxOf(world) {
  return Array.isArray(world?.fx) ? world.fx : null;
}

function playersGet(world, id) {
  const pl = world?.players;
  return pl && typeof pl.get === 'function' ? pl.get(id) : undefined;
}

function players(world) {
  const pl = world?.players;
  return pl && typeof pl.values === 'function' ? pl.values() : [];
}

function isHuman(p) {
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot;
}

function isWanderer(q) {
  return !!q && q.npc?.kind === 'wanderer' && !q.dead;
}

function fin(q) {
  return !!q && Number.isFinite(q.x) && Number.isFinite(q.y);
}

function nameOf(q) {
  return WANDERERS[q?.npc?.idx]?.n || q?.name || 'Wanderer';
}

function dist(a, b) {
  return fin(a) && fin(b) ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity;
}

function parseKey(key) {
  const a = key.indexOf('|');
  const b = key.indexOf('|', a + 1);
  return { region: Number(key.slice(a + 1, b)), idx: Number(key.slice(b + 1)) };
}

function ensureRow(st, pid, region, idx, t) {
  const key = rowKey(pid, region, idx);
  const have = st.rows.get(key);
  if (have) return have;
  while (st.rows.size >= WORLD_ROW_CAP) {
    let drop = null;
    let low = Infinity;
    for (const [k, r] of st.rows) {
      const last = Number.isFinite(r.last) ? r.last : -Infinity;
      if (last < low) {
        low = last;
        drop = k;
      }
    }
    if (drop === null) break;
    st.rows.delete(drop);
  }
  const row = {
    s: RAPPORT.start,
    last: t,
    cd: 0,
    far: 0,
    wins: 0,
    hintAt: -1e9,
    sparAt: -1e9,
    hailAt: -1e9,
    feedAt: -1e9,
    dPrev: null,
  };
  st.rows.set(key, row);
  return row;
}

function say(world, id, s) {
  const fx = fxOf(world);
  if (fx) fx.push({ k: 'txt', id, s });
}

function nearestWanderer(world, me) {
  let best = null;
  let bd = Infinity;
  for (const q of players(world)) {
    if (!isWanderer(q) || !fin(q)) continue;
    const d = dist(me, q);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best ? { q: best, d: bd } : { q: null, d: Infinity };
}

function targetFor(world, me, msg) {
  const hasId = msg?.id !== undefined && msg?.id !== null;
  if (hasId) {
    const q = playersGet(world, msg.id);
    return isWanderer(q) ? { q, d: dist(me, q) } : { bad: true, q: null, d: Infinity };
  }
  return nearestWanderer(world, me);
}

function declineTarget(world, me, msg) {
  const hasId = msg?.id !== undefined && msg?.id !== null;
  if (hasId) {
    const q = playersGet(world, msg.id);
    return isWanderer(q) ? q : null;
  }
  for (const q of players(world)) {
    if (isWanderer(q) && q.npc.mode === 'challenge' && q.challenger === me.id) return q;
  }
  const near = nearestWanderer(world, me);
  return near.q && near.d <= RAPPORT.hintRange ? near.q : null;
}

export function init(world) {
  if (isObj(world)) S.set(world, { rows: new Map() });
}

export function playerTick(world, p, dt) {
  if (!(dt > 0)) return;
  if (!isHuman(p) || !fin(p)) return;
  const me = playersGet(world, p.id);
  if (me !== p) return;
  const st = S.get(world);
  if (!st || !st.rows.size) return;
  const prefix = `${p.id}|`;
  const t = timeOf(world);
  const seed = world.seed ?? 0;
  let hinted = false;
  for (const [key, row] of st.rows) {
    if (!key.startsWith(prefix)) continue;
    row.cd = Math.max(0, (row.cd || 0) - dt);
    const slot = parseKey(key);
    let q = null;
    for (const e of players(world)) {
      if (isWanderer(e) && fin(e) && e.npc.region === slot.region && e.npc.idx === slot.idx) {
        q = e;
        break;
      }
    }
    if (!q) continue;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    const prev = Number.isFinite(row.dPrev) ? row.dPrev : null;
    const jumped = prev !== null && prev - d > RAPPORT.jumpMax;
    row.dPrev = d;
    if (d > RAPPORT.farPx) {
      row.far = (row.far || 0) + dt;
      if (!jumped && row.far > RAPPORT.decayDelay && row.s > 0) {
        const loss = Math.min(dt * RAPPORT.decayPerSec, dt * 2);
        row.s = clampScore(row.s - loss);
        row.last = t;
      }
    } else {
      row.far = 0;
    }
    if (!hinted && d <= RAPPORT.hintRange) {
      const tierId = tierFor(row.s).id;
      if (effectFor(tierId).hint && t - (row.hintAt ?? -1e9) >= RAPPORT.lineEvery) {
        const fx = fxOf(world);
        if (fx) {
          row.hintAt = t;
          fx.push({ k: 'txt', id: p.id, s: lineFor(seed, slot.idx, tierId) });
          hinted = true;
        }
      }
    }
  }
}

export function input(world, p, msg) {
  try {
    const me = playersGet(world, p?.id);
    if (!me || me !== p || !isHuman(me)) return;
    const op = msg?.op;
    if (op !== 'gift' && op !== 'decline' && op !== 'hail' && op !== 'spar') return;
    const st = stateOf(world);
    const t = timeOf(world);
    if (op === 'gift') {
      const tgt = targetFor(world, me, msg);
      if (tgt.bad || !tgt.q || tgt.d > RAPPORT.giftRange) return;
      const q = tgt.q;
      const row = ensureRow(st, me.id, q.npc.region, q.npc.idx, t);
      if (row.cd > 0) {
        say(world, me.id, MSG.busy(nameOf(q)));
        return;
      }
      row.s = clampScore(row.s + RAPPORT.giftGain * effectFor(tierFor(row.s)).giftMul);
      row.cd = RAPPORT.giftCd;
      row.last = t;
      say(world, me.id, MSG.gift(nameOf(q), Math.round(row.s)));
      return;
    }
    if (op === 'decline') {
      const q = declineTarget(world, me, msg);
      if (!q) return;
      const row = ensureRow(st, me.id, q.npc.region, q.npc.idx, t);
      row.s = clampScore(row.s - RAPPORT.declineLoss);
      row.cd = 0;
      row.last = t;
      say(world, me.id, MSG.decline(nameOf(q)));
      return;
    }
    if (op === 'hail') {
      const tgt = targetFor(world, me, msg);
      if (tgt.bad || !tgt.q || tgt.d > RAPPORT.hintRange) return;
      const q = tgt.q;
      const row = st.rows.get(rowKey(me.id, q.npc.region, q.npc.idx));
      if (!row || t - (row.hailAt ?? -1e9) < RAPPORT.hailCd) return;
      row.hailAt = t;
      say(world, me.id, lineFor(world.seed ?? 0, q.npc.idx, tierFor(row.s).id));
      return;
    }
    const tgt = targetFor(world, me, msg);
    if (tgt.bad) return;
    const q = tgt.q;
    const row = q ? st.rows.get(rowKey(me.id, q.npc.region, q.npc.idx)) : null;
    const ok = !!row && !!q && tgt.d <= RAPPORT.hintRange && effectFor(tierFor(row.s)).spar === true && t - (row.sparAt ?? -1e9) >= RAPPORT.sparCd;
    if (!ok) {
      say(world, me.id, MSG.tierLocked());
      return;
    }
    row.sparAt = t;
    if (typeof world.gainBond === 'function') {
      try {
        world.gainBond(me, RAPPORT.sparBond);
      } catch {}
    }
    say(world, me.id, MSG.spar(nameOf(q), RAPPORT.sparBond));
  } catch {}
}

export function onEvent(world, ev) {
  try {
    if (!ev || typeof ev !== 'object' || ev.k !== 'win' || !Number.isFinite(ev.id)) return;
    const me = playersGet(world, ev.id);
    if (!me || !isHuman(me)) return;
    let q = null;
    const hasPos = Number.isFinite(ev.x) && Number.isFinite(ev.y);
    if (hasPos) {
      for (const e of players(world)) {
        if (!e || e.npc?.kind !== 'wanderer' || !fin(e)) continue;
        if (Math.hypot(e.x - ev.x, e.y - ev.y) <= 80) {
          q = e;
          break;
        }
      }
    }
    if (!q) {
      for (const e of players(world)) {
        if (e && e.npc?.kind === 'wanderer' && e.npc.mode === 'challenge' && e.challenger === me.id) {
          q = e;
          break;
        }
      }
    }
    if (!q) return;
    const st = stateOf(world);
    const t = timeOf(world);
    const row = ensureRow(st, me.id, q.npc.region, q.npc.idx, t);
    const first = !(row.wins > 0);
    const gain = first ? RAPPORT.winFirst : RAPPORT.winRematch;
    row.s = clampScore(row.s + gain);
    row.wins = (row.wins | 0) + 1;
    row.last = t;
    row.cd = 0;
    const bonus = effectFor(tierFor(row.s)).bonusExp;
    if (bonus > 0 && typeof world.gain === 'function') {
      try {
        world.gain(me, bonus);
      } catch {}
    }
    const text = MSG.win(nameOf(q), gain, Math.round(row.s));
    const fx = fxOf(world);
    if (fx) {
      fx.push({ k: 'txt', id: me.id, s: text });
      if (t - (row.feedAt ?? -1e9) >= RAPPORT.feedEvery) {
        row.feedAt = t;
        fx.push({
          k: 'feed',
          s: text,
          x: Number.isFinite(q.x) ? q.x : ev.x,
          y: Number.isFinite(q.y) ? q.y : ev.y,
        });
      }
    }
  } catch {}
}

export function snapshot(world, _p) {
  try {
    const st = S.get(world);
    if (!st || !st.rows.size) return undefined;
    const list = [];
    for (const q of players(world)) {
      if (!isHuman(q)) continue;
      const prefix = `${q.id}|`;
      const rows = [];
      for (const [key, row] of st.rows) {
        if (!key.startsWith(prefix)) continue;
        const slot = parseKey(key);
        if (!Number.isFinite(slot.region) || !Number.isFinite(slot.idx)) continue;
        const score = Math.round(clampScore(row.s));
        rows.push([slot.region, slot.idx, score, tierFor(row.s).id, Math.max(0, Math.min(99, row.wins | 0))]);
      }
      if (!rows.length) continue;
      rows.sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1]);
      list.push({ id: q.id, rows: rows.slice(0, RAPPORT.rowCap) });
    }
    if (!list.length) return undefined;
    list.sort((a, b) => {
      const an = Number(a.id);
      const bn = Number(b.id);
      if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
      const as = String(a.id);
      const bs = String(b.id);
      return as < bs ? -1 : as > bs ? 1 : 0;
    });
    const p = {};
    for (const it of list.slice(0, RAPPORT.snapshotCap)) p[String(it.id)] = it.rows;
    return Object.keys(p).length ? { p } : undefined;
  } catch {
    return undefined;
  }
}

export default { id: 'trainer-rapport', on: true, init, playerTick, input, onEvent, snapshot };
