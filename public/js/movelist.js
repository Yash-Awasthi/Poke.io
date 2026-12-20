// The learnset as a plain list, so the dex card can show every move with its type, power and cooldown instead of only
// the four strongest. Pure: data in, rows out, no DOM.
import { cooldown, KIND, moveKind } from '../../shared/rules.js';
import { isOwnType, TYPE_TUTOR } from '../../shared/typedMoves.js';

// A species learns each move once, at the earliest level that appears in its learnset. Each row is marked with
// whether the move matches the current form's own types and whether the type tutor table offers it.
export function moveRows(data, form, { limit = Infinity, ownOnly = false } = {}) {
  const p = data?.pokemon?.[form];
  const types = Array.isArray(p?.t) ? p.t : [];
  const tutorIds = new Set();
  for (const t of types) {
    if (!Object.hasOwn(TYPE_TUTOR, t)) continue;
    for (const [, id] of TYPE_TUTOR[t]) tutorIds.add(id);
  }
  const rows = [];
  const seen = new Map();
  for (const [lvl, name] of p?.m || []) {
    const m = data.moves[name];
    if (!m || seen.has(name)) continue;
    seen.set(name, lvl);
    // `prep()` stamps `k` on the live data; a raw JSON load has not been through it, so derive it here too.
    const kind = m.k || moveKind(m, name);
    const ownType = isOwnType(types, m.t);
    rows.push({
      lvl,
      name,
      title: m.n,
      type: m.t,
      kind: KIND[kind]?.label || kind,
      power: m.p || 0,
      cd: Math.round(cooldown(m.pp, m.p) * 10) / 10,
      ownType,
      tutor: ownType && tutorIds.has(name),
    });
  }
  rows.sort((a, b) => a.lvl - b.lvl || a.title.localeCompare(b.title));
  const filtered = ownOnly ? rows.filter(r => r.ownType) : rows;
  return filtered.slice(0, limit);
}
