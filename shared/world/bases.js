// WorldBases: player camps mixed into World (BR-BASES item 24, BR-BASES-S2 depth).
// Camps are pitched on open walkable land, decorated with original crafts and used to huddle with the party.
// Every camp action draws zero main-RNG values except defense wave foe spawning (8 per foe through addPlayer,
// the same path as co-op expeditions); camp state lives on the player and survives respawn.
import { BASE, BASE_FEED, BASE_S2_FEED, CAMP, baseRadius, baseDecor, baseCraft, defenseFoeCount, defenseFoeLevel, travelCooldown } from '../bases.js';
import { clampBond } from '../friendship.js';
import { hash32 } from '../coop.js';
import { HELD, PARTY_MAX, PC_MAX, T } from './util.js';

const round = v => Math.round(v);
const d1 = v => Math.round(Math.max(0, v || 0) * 10) / 10;
const S2_TIMERS = ['campTravelCd', 'campPlayCd', 'visitCd', 'campDefCd'];
// True when the player may run standard camp actions (alive human, not duelling, BR or after the round).
const actorOk = (w, p) => !!p && !p.dead && !p.wild && !p.npc && !p.bot && w.mode !== 'br' && !w.over && !p.duel;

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
      if (!actorOk(this, p)) return false;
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
      if (!actorOk(this, p)) return false;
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
      if (!actorOk(this, p)) return false;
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
      const dec = Array.isArray(p.camp.decor) ? p.camp.decor : [];
      const crafts = Array.isArray(p.campCraft) ? p.campCraft : [];
      const has = id => dec.includes(id);
      const garden = crafts.includes('herb-garden') ? CAMP.gardenBonus : 0;
      const bonusBond = (crafts.includes('training-post') ? CAMP.postBond : 0) + (has('banner') ? BASE.bannerBond : 0);
      if (p.mh > 0 && p.hp > 0) p.hp = Math.min(p.mh, p.hp + p.mh * (BASE.activeHeal + (has('cot') ? BASE.cotBonus : 0) + garden));
      if (Array.isArray(p.party)) {
        for (const m of p.party) {
          if (!m || m.fainted || !(m.hp > 0) || !(m.mh > 0)) continue;
          m.hp = Math.min(m.mh, m.hp + m.mh * (BASE.benchHeal + (has('berry-pot') ? BASE.potBonus : 0) + garden));
        }
      }
      p.bd = clampBond((p.bd ?? 0) + BASE.bondGain + bonusBond);
      p.camp.cd = Math.max(BASE.huddleMin, BASE.huddleCd - (has('windchime') ? BASE.windchimeCut : 0));
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_FEED.huddle() });
      return true;
    }

    /** Remove one held item from the active partner or the first bench partner holding it; no RNG. */
    baseConsumeHeld(p, itemId) {
      if (!p || typeof itemId !== 'string' || !itemId) return false;
      if (p.item === itemId) {
        p.item = null;
        return true;
      }
      if (Array.isArray(p.party)) {
        for (const m of p.party) {
          if (m && m.item === itemId) {
            m.item = null;
            return true;
          }
        }
      }
      return false;
    }

    /** Craft one of the four BR-BASES-S2 decorations from a held item; adds a separate crafted slot at camp. */
    craftBase(p, k) {
      if (!actorOk(this, p)) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      const row = baseCraft(k);
      if (!row) return false;
      const current = Array.isArray(p.campCraft) ? p.campCraft : [];
      if (current.includes(row.id)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.hasCraft() });
        return false;
      }
      if (current.length >= CAMP.craftSlots) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.craftFull() });
        return false;
      }
      const itemName = HELD[row.need]?.n || row.need;
      if (!this.baseConsumeHeld(p, row.need)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.noItem(row.n, itemName) });
        return false;
      }
      if (!Array.isArray(p.campCraft)) p.campCraft = [];
      p.campCraft.push(row.id);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.crafted(row.n) });
      return true;
    }

    /** Store the held item in the camp chest (up to CAMP.storeMax items); no RNG. */
    storeBaseItem(p) {
      if (!actorOk(this, p)) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      if (!p.item || !HELD[p.item]) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.noHold() });
        return false;
      }
      const store = Array.isArray(p.campStore) ? p.campStore : (p.campStore = []);
      if (store.length >= CAMP.storeMax) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.chestFull() });
        return false;
      }
      const id = p.item;
      store.push(id);
      p.item = null;
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.stored(HELD[id]?.n || id) });
      return true;
    }

    /** Take the most recently stored held item; swaps with the currently held item when there is one. */
    takeBaseItem(p) {
      if (!actorOk(this, p)) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      const store = Array.isArray(p.campStore) ? p.campStore : null;
      if (!store || !store.length) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.chestEmpty() });
        return false;
      }
      const id = store.pop();
      if (p.item) store.push(p.item);
      p.item = id;
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.took(HELD[id]?.n || id) });
      return true;
    }

    /** Deposit a healthy bench partner (party index i) into PC storage while at camp; refuses when the PC is full. */
    depositBasePc(p, i) {
      if (!actorOk(this, p)) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      if (!Number.isInteger(i) || !Array.isArray(p.party) || i < 0 || i >= p.party.length) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.batchNoRoom() });
        return false;
      }
      const m = p.party[i];
      if (!m || m.fainted || !(m.hp > 0)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.batchNoRoom() });
        return false;
      }
      if (!Array.isArray(p.pc)) p.pc = [];
      if (p.pc.length >= PC_MAX) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.pcFull() });
        return false;
      }
      p.party.splice(i, 1);
      p.pc.push(m);
      const name = this.d?.species?.[m.sp]?.n || m.sp || 'Partner';
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.pcStored(name) });
      return true;
    }

    /** Withdraw a healthy PC Pokemon (index i) onto the bench while at camp; refuses when the party is full. */
    withdrawBasePc(p, i) {
      if (!actorOk(this, p)) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      if (!Number.isInteger(i) || !Array.isArray(p.pc) || i < 0 || i >= p.pc.length) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.batchNoRoom() });
        return false;
      }
      if (!Array.isArray(p.party)) p.party = [];
      if (p.party.length >= PARTY_MAX) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.pcNoRoom() });
        return false;
      }
      const m = p.pc[i];
      if (!m || m.fainted || !(m.hp > 0)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.batchNoRoom() });
        return false;
      }
      p.pc.splice(i, 1);
      p.party.push(m);
      const name = this.d?.species?.[m.sp]?.n || m.sp || 'Partner';
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.pcTook(name) });
      return true;
    }

    /** Camp play: a short party interaction with a 20 s cooldown that heals a little and builds bond for bench partners too. */
    playBase(p) {
      if (!actorOk(this, p)) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      if ((p.campPlayCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.playCool(p.campPlayCd) });
        return false;
      }
      const dec = Array.isArray(p.camp.decor) ? p.camp.decor : [];
      const crafts = Array.isArray(p.campCraft) ? p.campCraft : [];
      const heal = CAMP.playHeal + (crafts.includes('herb-garden') ? CAMP.gardenBonus : 0);
      const gain = CAMP.playBond + (dec.includes('banner') ? BASE.bannerBond : 0) + (crafts.includes('training-post') ? CAMP.postBond : 0);
      if (p.mh > 0 && p.hp > 0) p.hp = Math.min(p.mh, p.hp + p.mh * heal);
      if (Array.isArray(p.party)) {
        for (const m of p.party) {
          if (!m || m.fainted || !(m.hp > 0) || !(m.mh > 0)) continue;
          m.hp = Math.min(m.mh, m.hp + m.mh * heal);
          m.bd = clampBond((m.bd ?? 0) + gain);
        }
      }
      p.bd = clampBond((p.bd ?? 0) + gain);
      p.campPlayCd = CAMP.playCd;
      this.fx.push({ k: 'play', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.play() });
      return true;
    }

    /** Nearest other living human camp whose radius contains p (shared/visitable camps), or null. Ties go to the lowest id. */
    baseHostAt(p) {
      if (!p) return null;
      let best = null,
        bd = Infinity;
      for (const q of this.players.values()) {
        if (q === p || !q.camp || q.dead || q.wild || q.npc || q.bot) continue;
        const d = Math.hypot(p.x - q.camp.x, p.y - q.camp.y);
        if (d > baseRadius(q.camp.decor)) continue;
        if (!best || d < bd || (d === bd && q.id < best.id)) {
          best = q;
          bd = d;
        }
      }
      return best;
    }

    /** Visit another trainer's camp from inside its radius: heals the visitor and builds bond for host and visitor. */
    visitBase(p) {
      if (!actorOk(this, p)) return false;
      const host = this.baseHostAt(p);
      if (!host) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.noHost() });
        return false;
      }
      if ((p.visitCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.visitCool(p.visitCd) });
        return false;
      }
      const dec = Array.isArray(host.camp.decor) ? host.camp.decor : [];
      const crafts = Array.isArray(host.campCraft) ? host.campCraft : [];
      const garden = crafts.includes('herb-garden') ? CAMP.gardenBonus : 0;
      const heal = CAMP.visitHeal + garden;
      const bheal = CAMP.visitBenchHeal + garden;
      if (p.mh > 0 && p.hp > 0) p.hp = Math.min(p.mh, p.hp + p.mh * heal);
      if (Array.isArray(p.party)) {
        for (const m of p.party) {
          if (!m || m.fainted || !(m.hp > 0) || !(m.mh > 0)) continue;
          m.hp = Math.min(m.mh, m.hp + m.mh * bheal);
        }
      }
      const bond = CAMP.visitBond + (dec.includes('banner') ? 1 : 0);
      p.bd = clampBond((p.bd ?? 0) + bond);
      host.bd = clampBond((host.bd ?? 0) + bond);
      p.visitCd = CAMP.visitCd;
      p.campVisits = (p.campVisits | 0) + 1;
      host.campGuests = (host.campGuests | 0) + 1;
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BASE_S2_FEED.visited(host.name || 'Trainer') });
      this.fx.push({ k: 'txt', id: host.id, x: round(host.x), y: round(host.y), s: `${p.name || 'A trainer'} visited your camp!` });
      return true;
    }

    /** Fast-travel to your own camp: needs 2 calm seconds, no duel or race, and a 60 s cooldown (30 s with Hearth Stone). */
    travelBase(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if ((p.campTravelCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.travelCool(p.campTravelCd) });
        return false;
      }
      if (p.duel || p.race) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.travelBusy() });
        return false;
      }
      if (!(p.calm >= CAMP.travelCalm)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.travelCalm() });
        return false;
      }
      if (typeof this.arenaTrapped === 'function' && this.arenaTrapped(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.travelBusy() });
        return false;
      }
      const crafts = Array.isArray(p.campCraft) ? p.campCraft : [];
      p.x = p.camp.x;
      p.y = p.camp.y;
      p.vx = p.vy = p.kx = p.ky = 0;
      p.prot = 2;
      p.trail = [];
      p.campTravelCd = travelCooldown(crafts.includes('hearth-stone'));
      if (typeof this.resetEggTrack === 'function') this.resetEggTrack(p);
      this.fx.push({ k: 'fly', id: p.id, s: BASE_S2_FEED.travel() });
      return true;
    }

    /** Start a seeded three-wave camp defense for the owner standing at their camp; one defense runs at a time. */
    startDefense(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel || p.race) return false;
      if (!p.camp) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.noBase() });
        return false;
      }
      if (!this.inBase(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_FEED.far() });
        return false;
      }
      if ((p.campDefCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.defCool(p.campDefCd) });
        return false;
      }
      if (this.defense) {
        this.fx.push({ k: 'txt', id: p.id, s: BASE_S2_FEED.defBusy() });
        return false;
      }
      const refLvl = Number.isFinite(p.lvl) ? Math.max(5, Math.floor(p.lvl)) : 5;
      const def = {
        seq: (this.defenseSeq = (this.defenseSeq || 0) + 1),
        owner: p.id,
        ownerName: p.name || 'Trainer',
        x: p.camp.x,
        y: p.camp.y,
        region: p.camp.region | 0,
        wave: 0,
        waves: CAMP.waves,
        t: 0,
        lim: CAMP.defenseTime,
        refLvl,
        foes: [],
        kills: 0,
      };
      this.defense = def;
      this.spawnDefenseWave();
      const line = BASE_S2_FEED.defStart();
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: line });
      this.fx.push({ k: 'feed', s: line, x: round(def.x), y: round(def.y) });
      return true;
    }

    /** Spawn the next seeded defense wave around the camp; returns the foe count. Draws 8 main-RNG values per foe. */
    spawnDefenseWave() {
      const def = this.defense;
      if (!def) return 0;
      def.wave++;
      const owner = this.players.get(def.owner);
      const bell = !!(owner && Array.isArray(owner.campCraft) && owner.campCraft.includes('watch-bell'));
      const count = defenseFoeCount(def.wave, bell);
      const lvl = defenseFoeLevel(def.refLvl, def.wave);
      const list = Array.isArray(this.starters) ? this.starters : [];
      def.foes = [];
      if (!list.length) return 0;
      for (let i = 0; i < count; i++) {
        const sp = list[hash32(this.seed, 'def', def.owner, def.wave, i) % list.length];
        const ang = ((hash32(this.seed, 'def', def.owner, def.wave, i, 'a') % 360) * Math.PI) / 180;
        const rad = 70 + (hash32(this.seed, 'def', def.owner, def.wave, i, 'r') % 80);
        const at = [Math.round(def.x + Math.cos(ang) * rad), Math.round(def.y + Math.sin(ang) * rad)];
        const foe = this.addPlayer('', sp, { wild: true, lvl, at });
        if (!foe) continue;
        foe.defense = def.seq;
        foe.defenseWave = def.wave;
        def.foes.push(foe.id);
      }
      const line = BASE_S2_FEED.defWave(def.wave, def.waves, def.foes.length);
      this.fx.push({ k: 'txt', id: def.owner, x: round(def.x), y: round(def.y), s: line });
      this.fx.push({ k: 'feed', s: line, x: round(def.x), y: round(def.y) });
      return def.foes.length;
    }

    /** Record a defeated defense foe; returns true when it belonged to the active defense. */
    defenseFoeDefeated(foe, killer) {
      const def = this.defense;
      if (!def || !foe || foe.defense !== def.seq) return false;
      def.foes = def.foes.filter(id => id !== foe.id);
      if (killer && !killer.wild && !killer.npc && !killer.bot && killer.id !== foe.id) def.kills = (def.kills | 0) + 1;
      return true;
    }

    /** Advance the defense: fail when the owner is gone, dead or far, enforce the timer, and spawn the next wave or clear. */
    stepDefense(dt) {
      const def = this.defense;
      if (!def) return false;
      if (this.mode === 'br' || this.over) return this.endDefense('left');
      def.t += dt;
      const owner = this.players.get(def.owner);
      if (!owner || owner.dead || owner.wild || owner.npc || owner.bot) return this.endDefense('left');
      if (Math.hypot(owner.x - def.x, owner.y - def.y) > baseRadius(owner.camp?.decor) + 140) return this.endDefense('left');
      if (def.t >= def.lim) return this.endDefense('timeout');
      if (def.foes.length === 0) {
        if (def.wave >= def.waves) return this.clearDefense();
        this.spawnDefenseWave();
      }
      return false;
    }

    /** Finish a cleared defense: pay the owner EXP and bond and set the 90 s defense cooldown. */
    clearDefense() {
      const def = this.defense;
      if (!def) return false;
      this.defense = null;
      const owner = this.players.get(def.owner);
      const line = BASE_S2_FEED.defClear();
      if (owner && !owner.dead && !owner.wild && !owner.npc && !owner.bot) {
        if (typeof this.gain === 'function') this.gain(owner, this.lvlChunk(owner) * CAMP.defenseExp * def.waves);
        owner.bd = clampBond((owner.bd ?? 0) + CAMP.defenseBond);
        owner.campDefCd = CAMP.defenseCd;
        owner.campDefends = (owner.campDefends | 0) + 1;
        this.fx.push({ k: 'txt', id: owner.id, x: round(owner.x), y: round(owner.y), s: line });
      }
      this.fx.push({ k: 'feed', s: line, x: round(def.x), y: round(def.y) });
      return true;
    }

    /** End a defense without reward (timeout, owner left/died/fled, Battle Royale or finished round), removing living foes. */
    endDefense(why = 'left') {
      const def = this.defense;
      if (!def) return false;
      this.defense = null;
      for (const id of def.foes) {
        const q = this.players.get(id);
        if (q && q.defense === def.seq) this.players.delete(id);
      }
      const owner = this.players.get(def.owner);
      if (owner && !owner.wild && !owner.npc && !owner.bot) owner.campDefCd = CAMP.defenseCd;
      const msg = why === 'timeout' ? BASE_S2_FEED.defTimeout() : BASE_S2_FEED.defLeft();
      if (owner) this.fx.push({ k: 'txt', id: owner.id, x: round(owner.x), y: round(owner.y), s: msg });
      this.fx.push({ k: 'feed', s: msg, x: round(def.x), y: round(def.y) });
      return true;
    }

    /** Per-tick camp timers, the lantern aura and shared-camp rest. Runs before the dead early-return so cooldowns keep ticking. */
    stepBase(p, dt) {
      if (!p || !(dt > 0)) return;
      for (const k of S2_TIMERS) if ((p[k] ?? 0) > 0) p[k] = Math.max(0, p[k] - dt);
      if (p.dead || p.wild || p.npc) return;
      const b = p.camp;
      if (b) {
        if (b.cd > 0) b.cd = Math.max(0, b.cd - dt);
        if (b.moveCd > 0) b.moveCd = Math.max(0, b.moveCd - dt);
      }
      // Shared camps: your own camp first, else the nearest other living trainer's camp whose radius holds you.
      const host = b && this.inBase(p, b) ? p : this.baseHostAt(p);
      if (!host || !host.camp) return;
      const dec = Array.isArray(host.camp.decor) ? host.camp.decor : [];
      if (!dec.includes('lantern')) return;
      if (p.hp > 0 && p.mh > 0) p.hp = Math.min(p.mh, p.hp + p.mh * BASE.lanternPct * dt);
      if (Array.isArray(p.party)) {
        for (const m of p.party) {
          if (m && !m.fainted && m.hp > 0 && m.mh > 0) m.hp = Math.min(m.mh, m.hp + m.mh * BASE.lanternPct * dt);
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

    /** BR-BASES-S2 camp detail exposed in mine(p).camp2 only while a camp exists; null otherwise. */
    campS2Mine(p) {
      const b = p?.camp;
      if (!b) return null;
      const craft = Array.isArray(p.campCraft) ? p.campCraft.slice() : [];
      const store = Array.isArray(p.campStore) ? p.campStore.slice() : [];
      const pcs = Array.isArray(p.pc) ? p.pc.slice(0, PC_MAX).map(m => [m?.sp || '', m?.lvl | 0 || 0, m?.fainted ? 1 : 0]) : [];
      return {
        craft,
        store,
        pcs,
        travelCd: d1(p.campTravelCd),
        playCd: d1(p.campPlayCd),
        visitCd: d1(p.visitCd),
        defCd: d1(p.campDefCd),
        visits: p.campVisits | 0,
        guests: p.campGuests | 0,
        def: this.defenseMine(p),
      };
    }

    /** Latest active defense state for snapshots: null when no defense is running. */
    defenseSnapshot() {
      const def = this.defense;
      if (!def) return null;
      return {
        x: round(def.x),
        y: round(def.y),
        r: CAMP.defenseRadius,
        region: def.region,
        owner: def.owner,
        wave: def.wave,
        waves: def.waves,
        foes: def.foes.length,
        t: d1(def.t),
        lim: def.lim,
      };
    }

    /** Per-owner defense status exposed in mine(p).camp2 only while that player's defense is active. */
    defenseMine(p) {
      const def = this.defense;
      if (!def || def.owner !== p?.id) return null;
      return { wave: def.wave, waves: def.waves, foes: def.foes.length, t: d1(def.t), lim: def.lim };
    }
  };
}
