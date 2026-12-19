// WorldCoop: co-op dungeon expeditions and legendary raid charters mixed into World (BR-COOP, item 26).
// An expedition starts at a hidden exploration site, auto-joins nearby living humans, spawns seeded
// three-room waves with the normal addPlayer wild path, tracks KO and damage contribution and pays EXP
// (plus a Rare Candy crew bonus when two or more members contributed) on a clear. Raid charters (BR-COOP-S2)
// run longer rooms from COOP_CHARTERS and add a boss leader on the final wave. Only foe spawning draws
// main-RNG values (8 per foe through addPlayer); start bookkeeping, joining, stepping, contribution,
// invites, replay logging, rewards, timeout and cleanup draw none.
import { COOP, COOP_CHARTERS, COOP_FEED, COOP_ROOMS, COOP_S2, COOP_S2_FEED, COOP_THEMES, coopReplay, expeditionFoeCount, expeditionFoeLevel, expeditionTheme, hash32, raidCharter } from '../coop.js';

const round = v => Math.round(v);
const d1 = v => Math.round(Math.max(0, v || 0) * 10) / 10;

export function WorldCoop(Base) {
  return class extends Base {
    /** A living human in a normal round, free of duels, races, Battle Royale and finished rounds. */
    expeditionReady(p) {
      return !!(p && !p.dead && !p.wild && !p.npc && !p.bot && this.mode !== 'br' && !this.over && !p.duel && !p.race);
    }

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

    /** Center of the dungeon room a wave is fought in: room 1 is the site, later rooms drift by a seeded bearing. */
    expeditionRoomCenter(exp, wave) {
      const w = Number.isInteger(wave) ? Math.max(1, wave) : 1;
      const room = COOP_ROOMS[Math.min(COOP_ROOMS.length, w) - 1] || COOP_ROOMS[0];
      if (!exp || w <= 1 || !(room.drift > 0)) return { x: exp ? exp.x : 0, y: exp ? exp.y : 0 };
      const ang = ((hash32(this.seed, 'exp-room', exp.site, w) % 360) * Math.PI) / 180;
      return { x: exp.x + Math.cos(ang) * room.drift, y: exp.y + Math.sin(ang) * room.drift };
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

    /** Append one deterministic coop action record to the replay log (capped, zero RNG). */
    recordExpedition(ev) {
      if (!Array.isArray(this.expLog)) this.expLog = [];
      this.expLog.push({ t: Math.round(this.time * 100) / 100, ...ev });
      if (this.expLog.length > COOP_S2.logCap) this.expLog.splice(0, this.expLog.length - COOP_S2.logCap);
      return this.expLog[this.expLog.length - 1];
    }

    /** Serializable replay of the recorded coop actions: seed, mode and the action log copy. */
    expeditionReplay() {
      return coopReplay(this.seed, this.mode, this.expLog || []);
    }

    /** Latest enemy wave state for snapshots: null when no expedition is active. */
    expeditionSnapshot() {
      const exp = this.exp;
      if (!exp) return null;
      const alive = this.expeditionMembers().length;
      const c = this.expeditionRoomCenter(exp, exp.wave || 1);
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
        room: exp.room,
        rooms: exp.rooms,
        rx: round(c.x),
        ry: round(c.y),
        raid: exp.raid ? 1 : 0,
        charter: exp.charter || null,
        boss: exp.bossId ? 1 : 0,
        bosses: exp.bosses | 0,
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
        room: exp.room,
        rooms: exp.rooms,
        raid: exp.raid ? 1 : 0,
        charter: exp.charter || null,
        boss: exp.bossId ? 1 : 0,
        dmg: Math.round(exp.dmgDealt?.[p.id] || 0),
        kos: exp.dmg[p.id] || 0,
        invites: Array.isArray(exp.invites) ? exp.invites.length : 0,
      };
    }

    /** Create the active expedition record and spawn its first wave. Draws 8 RNG per spawned foe. */
    /** @param {any} [opts] */
    openExpedition(p, site, opts = {}) {
      const theme = opts.theme;
      const charter = opts.charter || null;
      const th = theme || expeditionTheme(site, this.seed);
      const refLvl = Number.isFinite(p.lvl) ? Math.max(5, Math.floor(p.lvl)) : 5;
      const waves = COOP_ROOMS.length;
      const raid = !!charter;
      const exp = {
        seq: ++this.expSeq,
        x: site.x,
        y: site.y,
        site: site.id,
        region: site.region | 0,
        theme: th.id,
        themeName: raid ? charter.n : th.n,
        siteName: site.n || 'site',
        wave: 0,
        waves,
        room: 0,
        rooms: waves,
        t: 0,
        lim: raid ? charter.time : COOP.time,
        refLvl,
        members: new Set([p.id]),
        dmg: {},
        dmgDealt: {},
        fellIds: new Set(),
        invites: [],
        foes: [],
        bossId: 0,
        bosses: 0,
        raid,
        charter: raid ? charter.id : null,
        types: (raid ? charter.types : th.types).slice(),
        expMul: raid ? charter.exp : COOP.clearExp,
        candy: raid ? charter.candy : COOP.crewCandy,
        bossPad: raid ? charter.bossLvl : 0,
      };
      this.exp = exp;
      this.spawnExpeditionWave();
      const startLine = raid ? COOP_S2_FEED.raidStart(charter.n, exp.siteName) : COOP_FEED.start(th.n, exp.siteName);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: startLine });
      this.fx.push({ k: 'feed', s: startLine, x: round(site.x), y: round(site.y), ...(raid ? { boss: 1 } : {}) });
      this.recordExpedition({ k: raid ? 'charter' : 'start', exp: exp.seq, theme: exp.theme, site: exp.site, raid, by: p.id });
      return exp;
    }

    /** Start a standard expedition for a living human standing at a hidden exploration site. */
    startExpedition(p) {
      if (!this.expeditionReady(p)) return false;
      if (this.exp) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_FEED.busy() });
        return false;
      }
      const site = this.expeditionSiteAt(p);
      if (!site) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_FEED.noSite() });
        return false;
      }
      this.openExpedition(p, site, { theme: expeditionTheme(site, this.seed) });
      return true;
    }

    /** Start a legendary raid charter at a hidden exploration site: longer timer, themed rooms and a final-wave boss. */
    startRaidCharter(p, charterId = null) {
      if (!this.expeditionReady(p)) return false;
      if (this.exp) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_FEED.busy() });
        return false;
      }
      const site = this.expeditionSiteAt(p);
      if (!site) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_FEED.noSite() });
        return false;
      }
      const def = (typeof charterId === 'string' && COOP_CHARTERS.find(c => c.id === charterId)) || raidCharter(site, this.seed);
      const theme = COOP_THEMES.find(t => t.site === def.site) || COOP_THEMES[0];
      this.openExpedition(p, site, { theme, charter: def });
      return true;
    }

    /** Spawn the next seeded wave in its room; returns the foe count. Draws 8 RNG per foe (boss included). */
    spawnExpeditionWave() {
      const exp = this.exp;
      if (!exp) return 0;
      exp.wave++;
      exp.room = Math.min(exp.rooms, exp.wave);
      const room = COOP_ROOMS[exp.room - 1] || COOP_ROOMS[0];
      const kinds = Array.isArray(exp.types) && exp.types.length ? exp.types : (COOP_THEMES.find(t => t.id === exp.theme) || COOP_THEMES[0]).types;
      const crew = Math.max(1, this.expeditionMembers().length);
      const count = expeditionFoeCount(exp.wave, crew);
      const lvl = expeditionFoeLevel(exp.refLvl, exp.wave);
      const starters = Array.isArray(this.starters) ? this.starters : [];
      const pool = starters.filter(sp => {
        const base = this.d?.species?.[sp]?.base ?? sp;
        const pk = this.d?.pokemon?.[base];
        return pk && Array.isArray(pk.t) && pk.t.some(t => kinds.includes(t));
      });
      const list = pool.length ? pool : starters;
      const center = this.expeditionRoomCenter(exp, exp.wave);
      exp.foes = [];
      exp.bossId = 0;
      if (!list.length) return 0;
      for (let i = 0; i < count; i++) {
        const sp = list[hash32(this.seed, 'exp', exp.site, exp.wave, i) % list.length];
        const ang = ((hash32(this.seed, 'exp', exp.site, exp.wave, i, 'a') % 360) * Math.PI) / 180;
        const rad = 40 + (hash32(this.seed, 'exp', exp.site, exp.wave, i, 'r') % 40);
        const at = [Math.round(center.x + Math.cos(ang) * rad), Math.round(center.y + Math.sin(ang) * rad)];
        const foe = this.addPlayer('', sp, { wild: true, lvl, at });
        if (!foe) continue;
        foe.expedition = exp.seq;
        foe.expeditionWave = exp.wave;
        exp.foes.push(foe.id);
      }
      const cx = round(center.x),
        cy = round(center.y);
      this.fx.push({ k: 'feed', s: COOP_S2_FEED.room(exp.room, room.n, exp.rooms), x: cx, y: cy });
      this.fx.push({ k: 'feed', s: COOP_FEED.wave(exp.wave, exp.waves, exp.foes.length), x: cx, y: cy });
      // BR-COOP-S2: raid charters add a boss leader on the final wave (legendary when the data set has one of the theme types).
      if (exp.raid && exp.wave >= exp.waves) {
        const legendary = (Array.isArray(this.legends) ? this.legends : []).filter(sp => {
          const base = this.d?.species?.[sp]?.base ?? sp;
          const pk = this.d?.pokemon?.[base];
          return pk && Array.isArray(pk.t) && pk.t.some(t => kinds.includes(t));
        });
        const bossPool = legendary.length ? legendary : pool.length ? pool : starters;
        const bossSp = bossPool[hash32(this.seed, 'exp-boss', exp.site, exp.wave) % bossPool.length];
        const ba = ((hash32(this.seed, 'exp-boss', exp.site, exp.wave, 'a') % 360) * Math.PI) / 180;
        const bat = [Math.round(center.x + Math.cos(ba) * 36), Math.round(center.y + Math.sin(ba) * 36)];
        const bossLvl = Math.min(100, lvl + (exp.bossPad | 0));
        const boss = this.addPlayer('', bossSp, { wild: true, boss: true, lvl: bossLvl, at: bat });
        if (boss) {
          boss.expedition = exp.seq;
          boss.expeditionWave = exp.wave;
          boss.expeditionBoss = true;
          exp.bossId = boss.id;
          exp.foes.push(boss.id);
          this.fx.push({ k: 'feed', s: COOP_S2_FEED.boss(this.spName(boss)), boss: 1, x: cx, y: cy });
        }
      }
      this.recordExpedition({ k: 'wave', exp: exp.seq, room: exp.room, wave: exp.wave, foes: exp.foes.length, boss: exp.bossId ? 1 : 0 });
      return exp.foes.length;
    }

    /** Credit damage dealt by a human attacker to an active expedition foe (BR-COOP-S2 damage contribution). */
    noteExpeditionDamage(foe, attacker, dmg) {
      const exp = this.exp;
      if (!exp || !foe || foe.expedition !== exp.seq) return false;
      if (!attacker || attacker.wild || attacker.npc || attacker.bot || attacker.id === foe.id) return false;
      const amount = Number.isFinite(dmg) && dmg > 0 ? Math.min(dmg, Math.max(0, foe.hp)) : 0;
      if (!(amount > 0)) return false;
      exp.dmgDealt ??= {};
      exp.dmgDealt[attacker.id] = (exp.dmgDealt[attacker.id] || 0) + amount;
      return true;
    }

    /** Record a defeated expedition foe and credit the killer's contribution; returns true when it belonged to the event. */
    expeditionFoeDefeated(foe, killer) {
      const exp = this.exp;
      if (!exp || !foe || foe.expedition !== exp.seq) return false;
      exp.foes = exp.foes.filter(id => id !== foe.id);
      if (killer && !killer.wild && !killer.npc && !killer.bot && killer.id !== foe.id) {
        exp.dmg[killer.id] = (exp.dmg[killer.id] || 0) + 1;
      }
      if (foe.expeditionBoss && exp.bossId === foe.id) {
        exp.bossId = 0;
        exp.bosses = (exp.bosses | 0) + 1;
        this.fx.push({ k: 'feed', s: COOP_S2_FEED.bossDown(this.spName(foe)), boss: 1, x: round(foe.x), y: round(foe.y) });
      }
      return true;
    }

    /** Invite nearby trainers within inviteRange to the active expedition (starts one first when standing at a site). */
    inviteExpedition(p) {
      if (!this.expeditionReady(p)) return false;
      const site = this.expeditionSiteAt(p);
      if (!this.exp && site) this.startExpedition(p);
      const exp = this.exp;
      if (!exp && !site) {
        this.fx.push({ k: 'txt', id: p.id, s: COOP_S2_FEED.noSite() });
        return false;
      }
      const inviter = p.name || 'A trainer';
      const theme = exp ? exp.themeName : 'expedition';
      const room = exp ? exp.room : 1,
        rooms = exp ? exp.rooms : COOP_ROOMS.length;
      let invited = 0;
      for (const q of this.players.values()) {
        if (q === p || q.dead || q.wild || q.npc || q.bot) continue;
        if (Math.hypot(q.x - p.x, q.y - p.y) > COOP_S2.inviteRange) continue;
        invited++;
        if (exp && !exp.invites.includes(q.id)) exp.invites.push(q.id);
        this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: COOP_S2_FEED.invited(inviter, theme, room, rooms) });
      }
      const line = COOP_S2_FEED.invite(inviter, theme);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: line });
      this.fx.push({ k: 'feed', s: line, x: round(p.x), y: round(p.y) });
      this.recordExpedition({ k: 'invite', exp: exp ? exp.seq : 0, by: p.id, n: invited });
      return true;
    }

    /** Advance the expedition: join nearby humans, spawn the next wave or clear, and enforce the timer. */
    stepExpedition(dt) {
      const exp = this.exp;
      if (!exp) return false;
      if (this.mode === 'br' || this.over) return this.endExpedition('left');
      exp.t += dt;
      // Track crew members who fell during the expedition (used for the Clean Sweep medal).
      exp.fellIds ??= new Set();
      for (const id of exp.members) {
        const q = this.players.get(id);
        if (!q || q.dead) exp.fellIds.add(id);
      }
      for (const q of this.players.values()) {
        if (q.dead || q.wild || q.npc || q.bot || exp.members.has(q.id)) continue;
        if (Math.hypot(q.x - exp.x, q.y - exp.y) <= COOP.radius) {
          exp.members.add(q.id);
          this.recordExpedition({ k: 'join', exp: exp.seq, id: q.id, n: q.name || 'Trainer' });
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
      const credited = new Set([...Object.keys(exp.dmg || {}), ...Object.keys(exp.dmgDealt || {})]);
      for (const id of credited) {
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
      const raid = !!exp.raid;
      const expMul = Number.isFinite(exp.expMul) ? exp.expMul : COOP.clearExp;
      const candy = Number.isFinite(exp.candy) ? exp.candy : COOP.crewCandy;
      const flawless = !(exp.fellIds && exp.fellIds.size) && exp.t < exp.lim;
      const line = COOP_FEED.clear(exp.themeName, paid.map(q => q.name || 'Trainer').join(', '));
      for (const q of paid) {
        if (typeof this.gain === 'function') this.gain(q, this.lvlChunk(q) * expMul);
        if (crew >= 2) for (let i = 0; i < candy; i++) this.spawnOrb('rare-candy', q.x + 24, q.y);
        this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: COOP_FEED.clear(exp.themeName) });
      }
      this.fx.push({ k: 'feed', s: line, x: round(exp.x), y: round(exp.y) });
      this.recordExpedition({
        k: 'clear',
        exp: exp.seq,
        theme: exp.themeName,
        charter: exp.charter || null,
        raid,
        crew,
        rooms: exp.rooms,
        bosses: exp.bosses | 0,
        flawless,
        time: Math.round(exp.t * 10) / 10,
      });
      this.fx.push({ k: 'coop', ev: 'clear', raid: raid ? 1 : 0, boss: exp.bosses ? 1 : 0, crew, flawless: flawless ? 1 : 0, theme: exp.themeName, charter: exp.charter || null });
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
      this.recordExpedition({ k: why === 'timeout' ? 'timeout' : 'left', exp: exp.seq, theme: exp.themeName, charter: exp.charter || null, raid: !!exp.raid });
      this.fx.push({ k: 'coop', ev: why === 'timeout' ? 'timeout' : 'left', raid: exp.raid ? 1 : 0, theme: exp.themeName, charter: exp.charter || null });
      return true;
    }
  };
}
