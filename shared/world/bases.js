// WorldBases: player camps mixed into World (BR-BASES, item 24).
// Camps are pitched on open walkable land, decorated with original crafts and used to huddle with the party.
// Every base action draws zero main-RNG values; camp state lives on the player and survives respawn.
import { BASE, BASE_FEED, baseRadius, baseDecor } from '../bases.js';
import { clampBond } from '../friendship.js';
import { T } from './util.js';

const round = v => Math.round(v);
const d1 = v => Math.round(Math.max(0, v || 0) * 10) / 10;

export function WorldBases(Base) {
  return class extends Base {
    /** True when (x, y) is open dry land a human can stand on. */
    baseSpotWalkable(p, x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
      const t = this.tile(x, y);
      return t !== T.WATER && t !== T.LAVA && !this.solid(p, x, y);
    }

    baseRadiusFor(base) {
      return baseRadius(base?.decor);
    }

    /** True when the player is inside their own camp radius (with the signpost bonus). */
    inBase(p, base = p?.camp) {
      return !!base && Math.hypot(p.x - base.x, p.y - base.y) <= baseRadius(base.decor);
    }

    /** Pitch a first camp or move an existing one while standing away from it; 15 s move cooldown. */
    pitchBase(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel) return false;
      if (!this.baseSpotWalkable(p, p.x, p.y)) {
        this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_FEED.noSpot() });
        return false;
      }
      const region = this.regionOf(p.x, p.y);
      if (p.camp) {
        if (this.inBase(p)) {
          this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.near() });
          return false;
        }
        if ((p.camp.moveCd ?? 0) > 0) {
          this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.cool(p.camp.moveCd) });
          return false;
        }
        p.camp.x = round(p.x);
        p.camp.y = round(p.y);
        p.camp.region = region;
        p.camp.moveCd = BASE.moveCd;
        this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_FEED.moved() });
        return true;
      }
      p.camp = { x: round(p.x), y: round(p.y), region, decor: [], cd: 0, moveCd: 0 };
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_FEED.pitch() });
      return true;
    }

    /** Place one original decoration at the camp. Accepts a decoration id string or index; up to four unique crafts. */
    decorateBase(p, k) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      const row = baseDecor(k);
      if (!row) return false;
      if (p.camp.decor.includes(row.id)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.duplicate() });
        return false;
      }
      if (p.camp.decor.length >= BASE.maxDecor) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.full() });
        return false;
      }
      p.camp.decor.push(row.id);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_FEED.placed(row.n) });
      return true;
    }

    /** Huddle with the party at camp: heals active and bench partners, builds bond and sets the huddle cooldown. */
    huddleBase(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      if ((p.camp.cd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.huddleCool(p.camp.cd) });
        return false;
      }
      const dec = p.camp.decor;
      const has = id => dec.includes(id);
      if (p.mh > 0 && p.hp > 0) p.hp = Math.min(p.mh, p.hp + p.mh * (BASE.activeHeal + (has('cot') ? BASE.cotBonus : 0)));
      if (Array.isArray(p.party)) {
        for (const m of p.party) {
          if (!m || m.fainted || !(m.hp > 0) || !(m.mh > 0)) continue;
          m.hp = Math.min(m.mh, m.hp + m.mh * (BASE.benchHeal + (has('berry-pot') ? BASE.potBonus : 0)));
        }
      }
      p.bd = clampBond((p.bd ?? 0) + BASE.bondGain + (has('banner') ? BASE.bannerBond : 0));
      p.camp.cd = Math.max(BASE.huddleMin, BASE.huddleCd - (has('windchime') ? BASE.windchimeCut : 0));
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_FEED.huddle() });
      return true;
    }

    /** Per-tick camp timers and the lantern aura. Runs before the dead early-return so cooldowns keep ticking. */
    stepBase(p, dt) {
      const b = p?.camp;
      if (!b || !(dt > 0)) return;
      if (b.cd > 0) b.cd = Math.max(0, b.cd - dt);
      if (b.moveCd > 0) b.moveCd = Math.max(0, b.moveCd - dt);
      if (p.dead || p.wild || p.npc || !this.inBase(p, b)) return;
      if (b.decor.includes('lantern')) {
        if (p.hp > 0 && p.mh > 0) p.hp = Math.min(p.mh, p.hp + p.mh * BASE.lanternPct * dt);
        if (Array.isArray(p.party)) {
          for (const m of p.party) {
            if (m && !m.fainted && m.hp > 0 && m.mh > 0) m.hp = Math.min(m.mh, m.hp + m.mh * BASE.lanternPct * dt);
          }
        }
      }
    }

    /** Snapshot helpers shared by rows and mine(p); safe on malformed camp objects. */
    baseMine(p) {
      const b = p?.camp;
      if (!b) return null;
      const decor = Array.isArray(b.decor) ? b.decor.slice() : [];
      return { x: round(b.x), y: round(b.y), region: b.region | 0, r: baseRadius(decor), decor, cd: d1(b.cd), moveCd: d1(b.moveCd) };
    }

    baseRow(p) {
      const b = p?.camp;
      if (!b) return null;
      const decor = Array.isArray(b.decor) ? b.decor.slice() : [];
      return { x: round(b.x), y: round(b.y), r: baseRadius(decor), d: decor };
    }
  };
}
