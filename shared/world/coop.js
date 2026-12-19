// WorldCoop: co-op dungeon expeditions mixed into World (BR-COOP, item 26).
// An expedition starts at a hidden exploration site, auto-joins nearby living humans, spawns seeded
// three-wave foes with the normal addPlayer wild path, tracks KO contributions and pays EXP (plus a
// Rare Candy crew bonus when two or more members contributed) on a clear. Only wave spawning draws
// main-RNG values (8 per foe through addPlayer); start bookkeeping, joining, stepping, rewards,
// timeout and cleanup draw none.
import { COOP, COOP_FEED, COOP_THEMES, expeditionFoeCount, expeditionFoeLevel, expeditionTheme, hash32 } from '../coop.js';

const round = v => Math.round(v);
const d1 = v => Math.round(Math.max(0, v || 0) * 10) / 10;

export function WorldCoop(Base) {
  return class extends Base {
    /** Nearest exploration site within siteRange of the player, or null. */
    expeditionSiteAt(p) {
      let best = null,
        /** @type {number} */ bd = COOP.siteRange;
      for (const s of this.sites || []) {
        if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        if (d <= bd) {
          bd = d;
          best = s;
        }
      }
      return best;
    }

    /** Living human members of the active expedition (empty when none is active). */
    expeditionMembers() {
      const exp = this.exp;
      if (!exp) return [];
      const out = [];
      for (const id of exp.members) {
        const q = this.players.get(id);
        if (q && !q.dead && !q.wild && !q.npc && !q.bot) out.push(q);
      }
      return out;
    }

    /** Latest enemy wave state for snapshots: null when no expedition is active. */
    expeditionSnapshot() {
      const exp = this.exp;
      if (!exp) return null;
      const alive = this.expeditionMembers().length;
      return {
        x: round(exp.x),
        y: round(exp.y),
        r: COOP.radius,
        site: exp.site,
        region: exp.region,
        theme: exp.theme,
        wave: exp.wave,
        waves: exp.waves,
        foes: exp.foes.length,
        members: alive,
        t: d1(exp.t),
        lim: exp.lim,
      };
    }

    /** Per-member expedition state exposed in mine(p) only while the player belongs to the active crew. */
    expeditionMine(p) {
      const exp = this.exp;
      if (!exp || !exp.members || !exp.members.has(p?.id)) return null;
      return {
        wave: exp.wave,
        waves: exp.waves,
        foes: exp.foes.length,
        theme: exp.theme,
        site: exp.site,
        members: this.expeditionMembers().length,
        t: d1(exp.t),
        lim: exp.lim,
      };
    }

    /** Start an expedition for a living human standing at a hidden exploration site. */
    startExpedition(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel || p.race) return false;
      if (this.exp) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_FEED.busy() });
        return false;
      }
      const site = this.expeditionSiteAt(p);
      if (!site) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_FEED.noSite() });
        return false;
      }
      const theme = expeditionTheme(site, this.seed);
      const refLvl = Number.isFinite(p.lvl) ? Math.max(5, Math.floor(p.lvl)) : 5;
      const exp = {
        seq: ++this.expSeq,
        x: site.x,
        y: site.y,
        site: site.id,
        region: site.region | 0,
        theme: theme.id,
        themeName: theme.n,
        siteName: site.n || 'site',
        wave: 0,
        waves: COOP.waves,
        t: 0,
        lim: COOP.time,
        refLvl,
        members: new Set([p.id]),
        dmg: {},
        foes: [],
      };
      this.exp = exp;
      this.spawnExpeditionWave();
      const startLine = COOP_FEED.start(theme.n, exp.siteName);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: startLine });
      this.fx.push({ k: 'feed', s: startLine, x: round(site.x), y: round(site.y) });
      return true;
    }

    /** Spawn the next seeded wave around the expedition site; returns the foe count. Draws 8 RNG per foe. */
    spawnExpeditionWave() {
      const exp = this.exp;
      if (!exp) return 0;
      exp.wave++;
      const theme = COOP_THEMES.find(t => t.id === exp.theme) || COOP_THEMES[0];
      const crew = Math.max(1, this.expeditionMembers().length);
      const count = expeditionFoeCount(exp.wave, crew);
      const lvl = expeditionFoeLevel(exp.refLvl, exp.wave);
      const starters = Array.isArray(this.starters) ? this.starters : [];
      const pool = starters.filter(sp => {
        const base = this.d?.species?.[sp]?.base ?? sp;
        const pk = this.d?.pokemon?.[base];
        return pk && Array.isArray(pk.t) && pk.t.some(t => theme.types.includes(t));
      });
      const list = pool.length ? pool : starters;
      exp.foes = [];
      if (!list.length) return 0;
      for (let i = 0; i < count; i++) {
        const sp = list[hash32(this.seed, 'exp', exp.site, exp.wave, i) % list.length];
        const ang = ((hash32(this.seed, 'exp', exp.site, exp.wave, i, 'a') % 360) * Math.PI) / 180;
        const rad = 40 + (hash32(this.seed, 'exp', exp.site, exp.wave, i, 'r') % 40);
        const at = [Math.round(exp.x + Math.cos(ang) * rad), Math.round(exp.y + Math.sin(ang) * rad)];
        const foe = this.addPlayer('', sp, { wild: true, lvl, at });
        if (!foe) continue;
        foe.expedition = exp.seq;
        foe.expeditionWave = exp.wave;
        exp.foes.push(foe.id);
      }
      this.fx.push({ k: 'feed', s: COOP_FEED.wave(exp.wave, exp.waves, exp.foes.length), x: round(exp.x), y: round(exp.y) });
      return exp.foes.length;
    }

    /** Record a defeated expedition foe and credit the killer's contribution; returns true when it belonged to the event. */
    expeditionFoeDefeated(foe, killer) {
      const exp = this.exp;
      if (!exp || !foe || foe.expedition !== exp.seq) return false;
      exp.foes = exp.foes.filter(id => id !== foe.id);
      if (killer && !killer.wild && !killer.npc && !killer.bot && killer.id !== foe.id) {
        exp.dmg[killer.id] = (exp.dmg[killer.id] || 0) + 1;
      }
      return true;
    }

    /** Advance the expedition: join nearby humans, spawn the next wave or clear, and enforce the timer. */
    stepExpedition(dt) {
      const exp = this.exp;
      if (!exp) return false;
      if (this.mode === 'br' || this.over) return this.endExpedition('left');
      exp.t += dt;
      for (const q of this.players.values()) {
        if (q.dead || q.wild || q.npc || q.bot || exp.members.has(q.id)) continue;
        if (Math.hypot(q.x - exp.x, q.y - exp.y) <= COOP.radius) {
          exp.members.add(q.id);
          if (COOP.joinFeed) this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: COOP_FEED.join(q.name || 'A trainer') });
        }
      }
      if (!this.expeditionMembers().length) return this.endExpedition('left');
      if (exp.t >= exp.lim) return this.endExpedition('timeout');
      if (exp.foes.length === 0) {
        if (exp.wave >= exp.waves) return this.clearExpedition();
        this.spawnExpeditionWave();
      }
      return false;
    }

    /** Finish a cleared expedition: pay contributors EXP and the crew candy bonus, announce with positions. */
    clearExpedition() {
      const exp = this.exp;
      if (!exp) return false;
      this.exp = null;
      const paid = [];
      for (const id of Object.keys(exp.dmg)) {
        const q = this.players.get(Number(id));
        if (q && !q.dead && !q.wild && !q.npc && !q.bot && exp.members.has(q.id)) paid.push(q);
      }
      if (!paid.length) {
        for (const id of exp.members) {
          const q = this.players.get(id);
          if (q && !q.dead && !q.wild && !q.npc && !q.bot) paid.push(q);
        }
      }
      const crew = paid.length;
      const line = COOP_FEED.clear(exp.themeName, paid.map(q => q.name || 'Trainer').join(', '));
      for (const q of paid) {
        if (typeof this.gain === 'function') this.gain(q, this.lvlChunk(q) * COOP.clearExp);
        if (crew >= 2) for (let i = 0; i < COOP.crewCandy; i++) this.spawnOrb('rare-candy', q.x + 24, q.y);
        this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: COOP_FEED.clear(exp.themeName) });
      }
      this.fx.push({ k: 'feed', s: line, x: round(exp.x), y: round(exp.y) });
      return true;
    }

    /** End an expedition without reward (timeout, empty crew, Battle Royale or finished round), removing living foes. */
    endExpedition(why = 'left') {
      const exp = this.exp;
      if (!exp) return false;
      this.exp = null;
      for (const id of exp.foes) {
        const q = this.players.get(id);
        if (q && q.expedition === exp.seq) this.players.delete(id);
      }
      const msg = why === 'timeout' ? COOP_FEED.timeout(exp.themeName) : COOP_FEED.left(exp.themeName);
      this.fx.push({ k: 'feed', s: msg, x: round(exp.x), y: round(exp.y) });
      return true;
    }
  };
}
