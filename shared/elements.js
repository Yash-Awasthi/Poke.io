// Elemental buffs and debuffs. A damaging hit puts its type's debuff on the target; a hit with one of the
// attacker's own types also gives the attacker that type's buff. A Pokemon holds one of each at a time: the same
// type stacks to ELEMENT.max and refreshes, another type replaces it.
export const ELEMENT = Object.freeze({
  max: 3,
  buffTime: 6,
  debuffTime: 5,
  power: 0.06,
  guard: 0.06,
  haste: 0.06,
  regen: 0.006,
  weaken: 0.06,
  expose: 0.06,
  slow: 0.08,
  dot: 0.008,
  leech: 0.004,
});

const row = (buff, buffName, debuff, debuffName) => Object.freeze({ buff, buffName, debuff, debuffName });

export const ELEMENTS = Object.freeze({
  normal: row('haste', 'Rush', 'weaken', 'Dazed'),
  fire: row('power', 'Blaze', 'dot', 'Scorched'),
  water: row('regen', 'Flow', 'slow', 'Soaked'),
  grass: row('regen', 'Bloom', 'leech', 'Sapped'),
  electric: row('haste', 'Charge', 'weaken', 'Shocked'),
  ice: row('guard', 'Frostguard', 'slow', 'Chilled'),
  fighting: row('power', 'Focus', 'expose', 'Broken'),
  poison: row('power', 'Venom', 'dot', 'Tainted'),
  ground: row('guard', 'Bedrock', 'slow', 'Mired'),
  flying: row('haste', 'Tailwind', 'expose', 'Off balance'),
  psychic: row('power', 'Clarity', 'weaken', 'Muddled'),
  bug: row('haste', 'Swarm', 'dot', 'Bitten'),
  rock: row('guard', 'Bulwark', 'expose', 'Cracked'),
  ghost: row('power', 'Haunt', 'weaken', 'Cursed'),
  dragon: row('power', 'Fury', 'expose', 'Cowed'),
  dark: row('power', 'Malice', 'expose', 'Marked'),
  steel: row('guard', 'Plating', 'weaken', 'Dented'),
  fairy: row('regen', 'Grace', 'weaken', 'Charmed'),
});

// An incoming type that ends the debuff already on the target instead of adding to it.
const CLEARS = Object.freeze({ water: 'fire', ice: 'fire', fire: 'ice' });

const pct = v => Math.round(v * 100);
const RULE = Object.freeze({
  power: n => `deals ${pct(ELEMENT.power * n)}% more damage`,
  guard: n => `takes ${pct(ELEMENT.guard * n)}% less damage`,
  haste: n => `moves ${pct(ELEMENT.haste * n)}% faster`,
  regen: n => `heals ${(ELEMENT.regen * n * 100).toFixed(1)}% HP a second`,
  weaken: n => `deals ${pct(ELEMENT.weaken * n)}% less damage`,
  expose: n => `takes ${pct(ELEMENT.expose * n)}% more damage`,
  slow: n => `moves ${pct(ELEMENT.slow * n)}% slower`,
  dot: n => `loses ${(ELEMENT.dot * n * 100).toFixed(1)}% HP a second`,
  leech: n => `loses ${(ELEMENT.leech * n * 100).toFixed(1)}% HP a second to the attacker`,
});

const known = type => Object.prototype.hasOwnProperty.call(ELEMENTS, type);

/** Name and rule text for one mark; side is 'buff' or 'debuff'. Null for an unknown type or no stacks. */
export function elementInfo(type, side, n) {
  if (!known(type) || !(n > 0) || (side !== 'buff' && side !== 'debuff')) return null;
  const e = ELEMENTS[type];
  return { name: e[side + 'Name'], effect: e[side], rule: RULE[e[side]](n) };
}

/** Strength of one effect on a Pokemon: stacks times the per-stack value, 0 when it does not hold that effect. */
export function elementAmount(p, effect) {
  const el = p?.el;
  if (!el) return 0;
  let v = 0;
  if (el.b && ELEMENTS[el.b.k].buff === effect) v += el.b.n * ELEMENT[effect];
  if (el.d && ELEMENTS[el.d.k].debuff === effect) v += el.d.n * ELEMENT[effect];
  return v;
}

/** Add one stack. Returns 'new', 'stack', or 'clear' when the type ended an opposing debuff; null for no effect. */
export function addElement(p, type, side, by = 0) {
  if (!p || !known(type)) return null;
  const el = (p.el ??= { b: null, d: null });
  const slot = side === 'buff' ? 'b' : 'd';
  if (slot === 'd' && el.d && CLEARS[type] === el.d.k) {
    el.d = null;
    return 'clear';
  }
  const t = side === 'buff' ? ELEMENT.buffTime : ELEMENT.debuffTime;
  const cur = el[slot];
  if (cur?.k === type) {
    cur.n = Math.min(ELEMENT.max, cur.n + 1);
    cur.t = t;
    cur.by = by;
    return 'stack';
  }
  el[slot] = { k: type, n: 1, t, by };
  return 'new';
}

/** Age both marks; an empty pair is removed from the Pokemon. */
export function ageElements(p, dt) {
  const el = p?.el;
  if (!el) return;
  if (el.b && (el.b.t -= dt) <= 0) el.b = null;
  if (el.d && (el.d.t -= dt) <= 0) el.d = null;
  if (!el.b && !el.d) p.el = null;
}
