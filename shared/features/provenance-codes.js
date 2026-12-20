// Provenance Codes: compact per-slot source labels for each living human's active moves.
import { moveSources } from '../learnset-source.js';

const S = new WeakMap();

const isHuman = p => !!p && p.id != null && !p.dead && !p.bot && !p.wild && !p.npc;

function stateOf(world) {
  if (!world || typeof world !== 'object') return null;
  let st = S.get(world);
  if (!st) {
    st = { sel: new Map(), cache: new Map() };
    S.set(world, st);
  }
  return st;
}

function movesOf(p) {
  let list = Array.isArray(p.moves) ? p.moves : null;
  if (!list) {
    const first = Array.isArray(p.party) ? p.party[0] : p.party?.[0];
    if (Array.isArray(first?.moves)) list = first.moves;
    else if (Array.isArray(first)) list = first;
  }
  return (list || []).filter(m => typeof m === 'string' && m).slice(0, 4);
}

function speciesOf(p) {
  return p.form || p.sp;
}

function baseOf(world, p) {
  const sp = speciesOf(p);
  const row = world?.d?.species?.[sp];
  return row?.base || sp;
}

function init(world) {
  if (world && typeof world === 'object') S.set(world, { sel: new Map(), cache: new Map() });
}

function playerTick(world, p, dt) {
  try {
    const st = stateOf(world);
    if (!st || !isHuman(p)) return;
    const pid = p.id;
    const moves = movesOf(p);
    const key = speciesOf(p) + '|' + moves.join(',');
    const prev = st.cache.get(pid);
    if (!prev || prev.key !== key) st.cache.set(pid, { key, rows: moveSources(world.d, baseOf(world, p), moves) });
    if (!st.sel.has(pid)) st.sel.set(pid, 0);
    const present = new Set();
    for (const pl of world.players?.values?.() || []) if (isHuman(pl)) present.add(pl.id);
    present.add(pid);
    for (const k of [...st.sel.keys()]) if (!present.has(k)) st.sel.delete(k);
    for (const k of [...st.cache.keys()]) if (!present.has(k)) st.cache.delete(k);
    while (st.sel.size > 8) st.sel.delete(st.sel.keys().next().value);
    while (st.cache.size > 8) st.cache.delete(st.cache.keys().next().value);
  } catch {}
}

function input(world, p, msg) {
  try {
    const me = world?.players?.get?.(p?.id);
    if (!me || me !== p) return;
    if (!msg || typeof msg !== 'object' || msg.op !== 'slot') return;
    if (!Number.isInteger(msg.slot) || msg.slot < 0 || msg.slot > 3) return;
    const st = stateOf(world);
    if (!st) return;
    st.sel.set(p.id, msg.slot);
  } catch {}
}

function snapshot(world, p) {
  try {
    const st = stateOf(world);
    if (!st) return undefined;
    const out = {};
    const consider = pl => {
      if (!isHuman(pl)) return;
      const ent = st.cache.get(pl.id);
      if (!ent) return;
      const rows = Array.isArray(ent.rows) ? ent.rows : [];
      const rawSel = st.sel.get(pl.id);
      const sel = Number.isInteger(rawSel) && rawSel >= 0 && rawSel <= 3 ? rawSel : 0;
      const pairs = [];
      for (let i = 0; i < rows.length && i < 4; i++) pairs.push([i, typeof rows[i] === 'string' ? rows[i] : '']);
      out[String(pl.id)] = [sel, pairs];
    };
    if (p && typeof p === 'object' && p.id != null) {
      if (isHuman(p)) consider(p);
    } else {
      if (Array.isArray(world?.players)) for (const pl of world.players) consider(pl);
      else for (const pl of world?.players?.values?.() || []) consider(pl);
    }
    const keys = Object.keys(out).sort();
    if (!keys.length) return undefined;
    const frag = {};
    for (const k of keys.slice(0, 4)) frag[k] = out[k];
    return frag;
  } catch {
    return undefined;
  }
}

export default { id: 'provenance-codes', on: true, init, playerTick, input, snapshot };
