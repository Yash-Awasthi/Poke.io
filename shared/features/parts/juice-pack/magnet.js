// Juice pack magnet: orb pickup attraction scan/move (old lines 75-119).
export function magnetPlayerTick(world, p, dt, ctx) {
  const { stateOf, isObject, MAGNET_R, MAGNET_HOLD, MAGNET_SPEED, SCAN_CAP, cellKey, round2 } = ctx;
  if (!isObject(world) || !p) return;
  const st = stateOf(world);
  if (!st.mg || p.dead || p.bot || p.wild || p.npc) return;
  if (typeof world.orbsNear !== 'function') return;
  if (!world.orbs || typeof world.orbs.has !== 'function') return;
  if (!world.og || typeof world.og.get !== 'function' || typeof world.og.set !== 'function') return;

  const hold = (Number.isFinite(p.r) ? p.r : 4) + MAGNET_HOLD;
  const maxStep = MAGNET_SPEED * Math.max(0, Number.isFinite(dt) ? dt : 0);
  const near = world.orbsNear(p.x, p.y, MAGNET_R);
  if (!near || typeof near[Symbol.iterator] !== 'function') return;

  const done = new Set();
  let scanned = 0;
  for (const o of near) {
    if (++scanned > SCAN_CAP) break;
    if (!o || done.has(o) || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
    if (!world.orbs.has(o.id)) continue;
    done.add(o);
    if (world.handsFull?.(p, o)) continue;

    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (!(d > hold && d <= MAGNET_R)) continue;
    const step = Math.min(d - hold, maxStep);
    if (!(step > 0)) continue;

    const ux = (p.x - o.x) / d;
    const uy = (p.y - o.y) / d;
    o.x = round2(o.x + ux * step);
    o.y = round2(o.y + uy * step);

    const nk = cellKey(o.x, o.y);
    if (nk !== o.ck) {
      const old = world.og.get(o.ck);
      if (old && typeof old.delete === 'function') old.delete(o);
      let next = world.og.get(nk);
      if (!next) {
        next = new Set();
        world.og.set(nk, next);
      }
      next.add(o);
      o.ck = nk;
    }
  }
}
