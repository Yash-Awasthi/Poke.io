// Regional relics and lore (user_requirement.md item 21 / BR-STORY).
// One hidden regional relic per region, placed deterministically from the world seed; each uncovers a short
// original mystery/lore entry. Pure module: no RNG, clocks or DOM; the map object is only read.

export const RELIC = Object.freeze({
  count: 25,
  radius: 60,
  expMul: 6,
  expCapLvl: 50,
  candyEvery: 5,
  hashSalt: 0x2f6e2b1,
});

export const RELIC_RULE = 'Each of the 25 regions hides one regional relic; walking within 60 px uncovers its lore, grants bonus EXP, and every fifth relic leaves a Rare Candy orb.';

export const RELICS = Object.freeze([
  Object.freeze({ n: 'Ember Seal', lore: 'A scorched clay seal stamped with a mountain that no longer smokes.' }),
  Object.freeze({ n: 'Bell Tower Chime', lore: 'A bronze chime that hums when the wind crosses old towers.' }),
  Object.freeze({ n: 'Tideglass Lens', lore: 'Sea-polished glass that shows a second horizon.' }),
  Object.freeze({ n: 'Rift Shard', lore: 'A splinter of pale stone that feels older than the mountains.' }),
  Object.freeze({ n: 'Bridge Lantern', lore: 'A wind-worn lantern from a bridge that never sleeps.' }),
  Object.freeze({ n: 'Garden Cameo', lore: 'A carved rose cameo whispering of a royal garden.' }),
  Object.freeze({ n: 'Sunlit Conch', lore: 'A conch that holds the warmth of an island morning.' }),
  Object.freeze({ n: 'Heath Emblem', lore: 'A wool-and-copper badge left in the open hills.' }),
  Object.freeze({ n: 'Crater Coin', lore: 'A tilted coin minted around a great crater.' }),
  Object.freeze({ n: 'Ancient Carving', lore: 'A carved wooden figure from a time before records.' }),
  Object.freeze({ n: 'Driftwood Map', lore: 'A salt-bleached chart to islands that move.' }),
  Object.freeze({ n: 'Volcano Charm', lore: 'A ruby chip cooled in island surf.' }),
  Object.freeze({ n: 'Dust Compass', lore: 'A compass whose needle points at old ruins.' }),
  Object.freeze({ n: 'Ranger Knot', lore: 'A braided cord tied in a promise to protect.' }),
  Object.freeze({ n: 'Snowflake Pin', lore: 'A silver pin shaped like a crystal that never melts.' }),
  Object.freeze({ n: 'Sky Temple Key', lore: 'A bronze key to a temple that floats in stories.' }),
  Object.freeze({ n: 'Warlord Fan', lore: 'A folded fan painted with a circle of banners.' }),
  Object.freeze({ n: 'Armor Rivet', lore: 'A rivet from a tower where champions trained.' }),
  Object.freeze({ n: 'Frozen Crown', lore: 'A thin circlet of ice-blue metal found in the snow.' }),
  Object.freeze({ n: 'Mask Fragment', lore: 'A painted mask piece from a festival of masks.' }),
  Object.freeze({ n: 'Terarium Ticket', lore: 'A student ticket stamped with four glass domes.' }),
  Object.freeze({ n: 'Sync Stone', lore: 'A smooth stone that warms when friends stand close.' }),
  Object.freeze({ n: 'Illumina Crystal', lore: 'A crystal glowing faintly like a strange flower.' }),
  Object.freeze({ n: 'Battle Disc', lore: 'A metal disc marked with a ring of pale light.' }),
  Object.freeze({ n: 'Compass Rose', lore: 'A brass rose that points to a chain of quiet islands.' }),
]);

export const RELIC_FEED = Object.freeze({
  found(who, name, regionName) {
    return `${who} uncovered the ${name} of ${regionName}!`;
  },
  lore(lore) {
    return lore;
  },
  complete(who) {
    return `${who} has uncovered every regional relic!`;
  },
});

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

const BLOCKED = new Set([2, 3, 8, 9, 11, 14, 16, 20, 21, 23, 24]); // SOLID tiles, lava, water
const TILE = 32;
const MAP = 6000;
const RS = 1200;
const GRID = 5;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Build the 25 deterministic regional relics for a world seed (one per region).
 * `map` needs tile(tx, ty), and optionally regionBox(region), regionCenter(region), isSolid(tx, ty).
 * @param {number} seed
 * @param {{ tile?: (tx: number, ty: number) => number, regionBox?: (i: number) => number[], regionCenter?: (i: number) => number[], isSolid?: (tx: number, ty: number) => boolean }} map
 */
export function buildRelics(seed, map) {
  const out = [];
  const tileAt = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return 2;
    try {
      return typeof map?.tile === 'function' ? map.tile(tx, ty) : 0;
    } catch {
      return 2;
    }
  };
  const open = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return false;
    const t = tileAt(tx, ty);
    if (BLOCKED.has(t)) return false;
    if (typeof map?.isSolid === 'function') {
      try {
        if (map.isSolid(tx, ty)) return false;
      } catch {
        /* ignore */
      }
    }
    return true;
  };
  const boxOf = r => {
    try {
      if (typeof map?.regionBox === 'function') {
        const b = map.regionBox(r);
        if (Array.isArray(b) && b.length >= 2) return [b[0], b[1]];
      }
    } catch {
      /* fall through */
    }
    return [(r % GRID) * RS, (((r / GRID) | 0) % GRID) * RS];
  };
  for (let r = 0; r < RELIC.count; r++) {
    const [bx, by] = boxOf(r);
    const x0 = clamp(bx, 0, MAP - RS),
      y0 = clamp(by, 0, MAP - RS);
    const cx = x0 + Math.floor(RS / 2),
      cy = y0 + Math.floor(RS / 2);
    let tx = cx,
      ty = cy;
    let found = false;
    for (let k = 0; k < 16 && !found; k++) {
      const h1 = hash32(seed, 'relic', r, k, 'x'),
        h2 = hash32(seed, 'relic', r, k, 'y');
      const x = x0 + 8 + (h1 % Math.max(1, RS - 16));
      const y = y0 + 8 + (h2 % Math.max(1, RS - 16));
      if (open(x, y)) {
        tx = x;
        ty = y;
        found = true;
      }
    }
    if (!found) {
      // Deterministic square-ring scan around the region centre, then a lattice fallback.
      for (let rad = 0; rad <= 24 && !found; rad++) {
        for (let dy = -rad; dy <= rad && !found; dy++) {
          for (let dx = -rad; dx <= rad && !found; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
            const x = cx + dx,
              y = cy + dy;
            if (x >= x0 && x < x0 + RS && y >= y0 && y < y0 + RS && open(x, y)) {
              tx = x;
              ty = y;
              found = true;
            }
          }
        }
      }
    }
    if (!found) {
      const offX = hash32(seed, 'relic', r, 'lx') % 24,
        offY = hash32(seed, 'relic', r, 'ly') % 24;
      for (let y = y0 + offY; y < y0 + RS && !found; y += 24) {
        for (let x = x0 + offX; x < x0 + RS && !found; x += 24) {
          if (open(x, y)) {
            tx = x;
            ty = y;
            found = true;
          }
        }
      }
    }
    const row = RELICS[r] || { n: `Relic ${r}`, lore: 'A relic whose story is lost.' };
    out.push(
      Object.freeze({
        id: r,
        region: r,
        n: row.n,
        lore: row.lore,
        x: Math.round((clamp(tx, 0, MAP - 1) + 0.5) * TILE),
        y: Math.round((clamp(ty, 0, MAP - 1) + 0.5) * TILE),
        radius: RELIC.radius,
      }),
    );
  }
  return out;
}
