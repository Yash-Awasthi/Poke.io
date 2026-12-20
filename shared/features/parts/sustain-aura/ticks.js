import { SUSTAIN, stateOf, benchOf, now, isHuman, isLiveHuman, pushEvent } from './events.js';

export function playerTick(world, p, dt) {
  if (!world || !isLiveHuman(p)) return;
  if (!Array.isArray(p.hots) || p.hots.length < SUSTAIN.stackCap) return;

  const t = now(world);
  const st = stateOf(world, p);
  if (t < (st.windAt || 0)) return;

  p.shield = Math.max(p.shield || 0, SUSTAIN.windShield);
  st.windAt = t + SUSTAIN.windCd;
  st.winds++;
  pushEvent(world, { k: 'txt', id: p.id, s: 'Second Wind!' });
  const who = typeof world.label === 'function' ? world.label(p) : p.name;
  pushEvent(world, { k: 'feed', s: who + ' gains Second Wind!' });
}

export function input(world, p, msg) {
  if (!msg || msg.act !== 'info') return;
  if (!world || !isLiveHuman(p)) return;

  const t = now(world);
  const st = stateOf(world, p);
  const n = Array.isArray(p.hots) ? p.hots.length : 0;
  const left = at => Math.ceil(Math.max(0, (at || 0) - t));
  pushEvent(world, {
    k: 'txt',
    id: p.id,
    s:
      'Sustain: HoT ' + n + '/' + SUSTAIN.stackCap +
      ', Spillover in ' + left(st.spillAt) + 's' +
      ', Brace in ' + left(st.braceAt) + 's',
  });
}

export function snapshot(world, p) {
  const v = {};
  if (!world) return { v };
  const t = now(world);
  const seen = new Set();
  const rows = [];

  const collect = q => {
    if (!q || typeof q !== 'object' || seen.has(q)) return;
    seen.add(q);
    rows.push(q);
  };

  const players = world.players;
  if (players) {
    if (typeof players.values === 'function') {
      for (const q of players.values()) collect(q);
    } else if (Array.isArray(players)) {
      for (const q of players) collect(q);
    }
  }
  collect(p);

  let count = 0;
  for (const q of rows) {
    if (count >= 6) break;
    if (!isHuman(q) || q.id == null) continue;
    const hots = Array.isArray(q.hots) ? q.hots : [];
    const bench = benchOf(q);
    const hasParty = Array.isArray(q.party) && q.party.length > 0;
    if (!hots.length && !hasParty) continue;
    const st = stateOf(world, q);
    const h = Math.max(0, Math.min(3, hots.length));
    let b = 0;
    for (const m of bench) {
      if (m && Array.isArray(m.hots) && m.hots.length > 0) b++;
    }
    const w = Math.ceil(Math.max(0, (st.windAt || 0) - t));
    const s = Math.min(999, (st.spills || 0) + (st.braces || 0) + (st.winds || 0));
    v[q.id] = { h, b, w, s };
    count++;
  }
  return { v };
}
