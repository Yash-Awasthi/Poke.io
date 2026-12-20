// Boss momentum: consecutive hits on a boss build stacks through three tiers.
// Each tier grants a small deterministic boon; a boss KO, a knockout or a
// four-second gap resets the active streak while keeping the best mark.
const S = new WeakMap();
const ID = 'boss-momentum';

export const THRESHOLDS = Object.freeze([2, 4, 6]);
export const WINDOW = 4;
const MAX_STACKS = THRESHOLDS[2];
const CAP = 8;

function isObj(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

function nowOf(world) {
  const t = world?.time;
  return Number.isFinite(t) ? t : 0;
}

function mapOf(world, create) {
  if (!isObj(world)) return null;
  let m = S.get(world);
  if (!m && create) {
    m = new Map();
    S.set(world, m);
  }
  return m || null;
}

function human(world, pid) {
  if (!Number.isFinite(pid) || pid <= 0 || !isObj(world)) return null;
  const ps = world.players;
  if (!ps || typeof ps.get !== 'function') return null;
  const p = ps.get(pid);
  if (!p || typeof p !== 'object' || p.bot || p.wild || p.npc || p.dead) return null;
  return p;
}

function isBoss(p) {
  return !!(p && typeof p === 'object' && (p.boss === true || p.b));
}

function tierFor(n) {
  if (n >= THRESHOLDS[2]) return 3;
  if (n >= THRESHOLDS[1]) return 2;
  if (n >= THRESHOLDS[0]) return 1;
  return 0;
}

function freshEntry(now) {
  return { n: 0, tier: 0, t: now, max: 0 };
}

function applyBoon(attacker, tier) {
  if (tier === 1) attacker.shield = Math.max(attacker.shield || 0, 1);
  else if (tier === 2) attacker.calm = Math.min(100, Math.max(0, (attacker.calm || 0) + 10));
  else if (tier === 3) attacker.shield = Math.max(attacker.shield || 0, 2);
}

function resetPlayer(m, pid) {
  if (!m || !Number.isFinite(pid)) return;
  const e = m.get(pid);
  if (!e) return;
  e.n = 0;
  e.tier = 0;
}

function resetAny(m, pid) {
  if (!m || pid == null || !Number.isFinite(pid)) return;
  resetPlayer(m, pid);
}

export function momentumOf(world, pid) {
  try {
    if (!isObj(world) || !Number.isFinite(pid)) return undefined;
    const m = mapOf(world, false);
    return m ? m.get(pid) : undefined;
  } catch {
    return undefined;
  }
}

export function init(world) {
  if (!isObj(world)) return;
  S.set(world, new Map());
}

export function onEvent(world, ev) {
  try {
    if (!isObj(world) || !isObj(ev)) return;
    const k = ev.k;
    if (k === 'dmg') {
      const targetId = ev.id;
      const by = ev.by;
      if (!Number.isFinite(by) || by <= 0) return;
      if (!isObj(world.players) || typeof world.players.get !== 'function') return;
      const target = world.players.get(targetId);
      if (!target || target === undefined) return;
      if (!isBoss(target)) return;
      const attacker = human(world, by);
      if (!attacker || attacker === target || attacker.id === targetId) return;
      const m = mapOf(world, true);
      if (!m) return;
      const now = nowOf(world);
      let e = m.get(attacker.id);
      if (!e) {
        e = freshEntry(now);
        m.set(attacker.id, e);
      } else if (e.n > 0 && now - e.t > WINDOW) {
        e.n = 0;
        e.tier = 0;
      }
      e.n = Math.min(MAX_STACKS, e.n + 1);
      e.t = now;
      if (e.n > e.max) e.max = e.n;
      const nextTier = tierFor(e.n);
      if (nextTier > e.tier) {
        e.tier = nextTier;
        applyBoon(attacker, nextTier);
        if (Array.isArray(world.fx)) {
          world.fx.push({ k: 'txt', id: attacker.id, s: 'Momentum tier ' + nextTier + '!' });
        }
      }
      return;
    }
    if (k === 'ko') {
      const m = mapOf(world, false);
      if (!m) return;
      const victim = isObj(world.players) && typeof world.players.get === 'function' ? world.players.get(ev.id) : null;
      const bossKo = ev.b === 1 || isBoss(victim);
      if (bossKo) resetAny(m, ev.by);
      resetAny(m, ev.id);
      return;
    }
    if (k === 'duelEnd') {
      const m = mapOf(world, false);
      if (!m) return;
      resetAny(m, ev.id);
      resetAny(m, ev.by);
    }
  } catch {}
}

export function playerTick(world, p, dt) {
  try {
    if (!isObj(world) || !isObj(p)) return;
    const m = mapOf(world, false);
    if (!m) return;
    const e = m.get(p.id);
    if (!e) return;
    if (nowOf(world) - e.t > WINDOW) {
      e.n = 0;
      e.tier = 0;
    }
  } catch {}
}

export function snapshot(world, p) {
  try {
    if (!isObj(world)) return undefined;
    const m = mapOf(world, false);
    if (!m || !m.size) return undefined;
    const ps = world.players;
    if (!ps || typeof ps.get !== 'function') return undefined;
    const now = nowOf(world);
    const rows = [];
    for (const [pid, e] of m) {
      if (!Number.isFinite(pid) || !e) continue;
      if (!(e.n > 0 || e.max > 0)) continue;
      const pl = ps.get(pid);
      if (!pl || pl.dead) continue;
      const left = Math.max(0, Math.ceil(WINDOW - (now - e.t)));
      rows.push([pid, e.n, e.tier, e.max, left]);
    }
    if (!rows.length) return undefined;
    rows.sort((a, b) => a[0] - b[0]);
    return { p: rows.slice(0, CAP) };
  } catch {
    return undefined;
  }
}

export default { id: ID, on: true, init, onEvent, playerTick, snapshot };
