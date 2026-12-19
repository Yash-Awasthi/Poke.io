// WorldProgression: progression methods, mixed into World by sim.js.
import { TRAITS, traitFor } from '../personality.js';
import { isOwnType, tutorAtLevel, tutorEntries } from '../typedMoves.js';
import { ABIL, HELD, HELD_NAMES, MON_KEYS, PARTY_MAX, PC_MAX, SPAWN_PROT, UPGRADE_MAX, UPGRADE_STEP, WEATHER, bodySize, calcStat, clamp, cooldown, natureMul, pickAbility } from './util.js';
import { BOND, bondTier, clampBond } from '../friendship.js';
import { CANDY } from '../candy.js';
import { achievementPublicTitle } from '../achievements.js';
import { FIELD_WEATHER, weatherKind } from '../fieldWeather.js';

const LEARNSET_SRC = 0,
  TUTOR_SRC = 1;

/**
 * Own-type candidates for a PokÃ©mon: its learnset entries up to `lvl` (or any level when `all` is set) plus
 * the typed tutor ladder. Keeps the lowest level per move id (learnset beats tutor on a tie), then sorts by
 * level, source and original index so every set built from the pool is deterministic.
 * @param {any} moves
 * @param {any} pk
 * @param {number} lvl
 * @param {boolean} [all]
 * @returns {string[]}
 */
function ownTypePool(moves, pk, lvl, all = false) {
  if (!moves || !pk || !Array.isArray(pk.t)) return [];
  /** @type {Map<string, { mv: string, level: number, src: number, idx: number }>} */
  const best = new Map();
  const add = (mv, level, src, idx) => {
    const m = moves[mv];
    if (!m || !isOwnType(pk.t, m.t)) return;
    const cur = best.get(mv);
    if (!cur || level < cur.level || (level === cur.level && (src < cur.src || (src === cur.src && idx < cur.idx)))) best.set(mv, { mv, level, src, idx });
  };
  (Array.isArray(pk.m) ? pk.m : []).forEach((entry, idx) => {
    if (!Array.isArray(entry)) return;
    const [level, mv] = entry;
    if (all || level <= lvl) add(mv, level, LEARNSET_SRC, idx);
  });
  const tutors = all ? tutorEntries(pk.t, 999) : tutorEntries(pk.t, lvl);
  tutors.forEach(([level, mv], idx) => add(mv, level, TUTOR_SRC, idx));
  return [...best.values()].sort((a, b) => a.level - b.level || a.src - b.src || a.idx - b.idx).map(e => e.mv);
}

/** @param {new (...args: any[]) => any} Base */
export function WorldProgression(Base) {
  return class extends Base {
    reset(p, sp, lvl = 5, at = null) {
      // Legends are only offered by the client once unlocked; LAN friends are trusted not to spoof that.
      const ok = p.wild || p.npc || this.starterSet.has(sp) || (!p.bot && this.legendSet.has(sp));
      if (!ok) sp = this.pick(this.starters);
      // Discovered hidden sites and regional relics survive respawn: reset never clears them and draws no extra RNG.
      // BR-EGGS-b: species-candy starting-level bonus from client opts (clamped here as well as in room cleanOpts).
      const startBonus = !p.bot && !p.wild ? clamp((p.opts?.start ?? 0) | 0, 0, CANDY.maxBonus) : 0;
      const startLvl = clamp(lvl + startBonus, 1, 100);
      const disc = Array.isArray(p.disc) ? p.disc : [];
      const relics = Array.isArray(p.relics) ? p.relics : [];
      // BR-STORY-S2: regional mystery progress survives respawn alongside discovered relics (no extra RNG draws).
      const myst = Array.isArray(p.myst) ? p.myst.slice() : null;
      const camp = p.camp || null;
      const eggs = Array.isArray(p.eggs) ? p.eggs : [];
      const incubator = p.incubator && typeof p.incubator === 'object' ? p.incubator : null;
      const hatched = (p.hatched ?? 0) | 0;
      Object.assign(p, {
        sp,
        form: this.d.species[sp].base,
        lvl: startLvl,
        shiny: this.rand() < 1 / 512,
        cd: [0, 0, 0, 0],
        st: [0, 0, 0, 0, 0],
        stT: 0,
        status: null,
        statusT: 0,
        temp: null,
        dead: false,
        deadT: 0,
        pending: null,
        stun: 0,
        flash: 0,
        dash: 0,
        mh: 0,
        aggro: 0,
        aggroT: 0,
        ix: 0,
        iy: 0,
        aim: 0,
        ad: 250,
        use: -1,
        think: 0,
        killer: null,
        killerId: 0,
        wander: 0,
        vx: 0,
        vy: 0,
        kx: 0,
        ky: 0,
        face: Math.PI / 2,
        faceT: 0,
        prot: p.wild ? 0 : SPAWN_PROT,
        shield: 0,
        calm: 0,
        sbT: 0,
        intT: 1,
        ffire: false,
        lastHit: 0,
        roll: 0,
        dodgeCd: 0,
        wantDodge: false,
        iv: Array.from({ length: 6 }, () => (this.rand() * 32) | 0),
        nat: (this.rand() * 25) | 0,
        up: [0, 0, 0, 0, 0, 0],
        pts: 0,
        rf: null,
        item: null,
        // Ball-throw fields are zeroed compatibility placeholders; catching no longer consumes balls.
        balls: 0,
        party: [],
        pc: p.pc || [],
        duel: null,
        race: null,
        raceCd: 0,
        fish: null,
        contest: null,
        bracket: null,
        actCd: 0,
        hots: [],
        supT: 0,
        supCds: [],
        swapCd: 0,
        streak: 0,
        wanderStreak: 0,
        wet: 0,
        chain: { id: 0, n: 0, t: 0 },
        throwCd: 0,
        wantThrow: false,
        catching: 0,
        place: 0,
        lavaT: 0,
        rustT: 0.5,
        bump: null,
        townT: 0,
        town: null,
      });
      p.disc = disc;
      p.relics = relics;
      if (myst) p.myst = myst;
      else delete p.myst;
      p.camp = camp;
      p.eggs = eggs;
      p.incubator = incubator;
      p.hatched = hatched;
      p.bd = clampBond(p.bd ?? (p.wild ? BOND.wildStart : BOND.start));
      p.bdDist = p.bdDist ?? 0;
      // Trait comes from a pure hash (no main RNG draw), so it leaves the shiny/iv/nat draw order above untouched.
      p.tr = traitFor(this.seed, p.sp, p.iv, p.id, p.rf);
      p.exp = this.expAt(sp, startLvl);
      // BR-ACHIEVEMENTS-S2: LAN-shareable equipped title comes from join/respawn opts (canonical display name only).
      p.title = p.bot || p.wild || p.npc ? '' : achievementPublicTitle(p.opts?.title);
      // Mastery (from catching this line) pre-unlocks moves from later in the learnset.
      const mastery = p.bot ? 0 : clamp(p.opts?.mastery | 0, 0, 5);
      p.moves = this.startMoves(p.form, startLvl + mastery * 8);
      if (!p.bot && p.opts?.shiny) p.shiny = true;
      this.recalc(p);
      p.trail = [];
      // Humans start in their partner's home region: Charmander in Kanto, Sprigatito in Paldea.
      [p.x, p.y] = at || this.freeSpot(p, undefined, this.speciesRegion(sp));
      p.hx = p.x;
      p.hy = p.y;
      if (typeof this.resetEggTrack === 'function') this.resetEggTrack(p);
    }
    /**
     * Build a plain Pokémon snapshot (MON_KEYS keys in order plus tr and bd after nat, and a final fainted flag) without touching world state,
     * mutating the extra arrays, or emitting fx.
     * `tr` is the personality trait, computed by the pure hash traitFor(seed, sp, iv, id, rf) with no main RNG draw;
     * extra.id salts the hash and extra.tr overrides it only when it is one of TRAITS.
     * `bd` is the bond value, clamped via clampBond and defaulting to BOND.start when extra.bd is undefined; it draws no main RNG.
     * RNG draws: 6 for iv only when extra.iv is not a 6-element array; 1 for nat only when extra.nat is not an integer in [0,24]; 0 otherwise (shiny is never rolled; startMoves is deterministic).
     * @param {string} sp Species id; unknown ids fall back to the first starter.
     * @param {number} [lvl=5] Level, rounded and clamped to [1, 100].
     * @param {any} [extra] Optional overrides: rf, form, iv (6 numbers), nat (0..24), shiny, up (6 numbers), moves, hp, tr (one of TRAITS), id (hash salt),
     *   bd (bond clamped via clampBond; defaults to BOND.start; no main RNG draw).
     * @returns {object|null} Plain mon snapshot, or null when neither the form nor the base form has Pokémon data.
     */
    makeMon(sp, lvl = 5, extra = {}) {
      if (!this.d.species[sp]) sp = this.starters[0];
      lvl = clamp(Math.round(Number.isFinite(lvl) ? lvl : 5), 1, 100);
      extra = extra || {};
      const rf = extra.rf || null;
      const form = extra.form && this.d.pokemon[extra.form] ? extra.form : this.formFor(sp, rf);
      const iv = Array.isArray(extra.iv) && extra.iv.length === 6 ? extra.iv.map(v => clamp(Math.floor(Number(v)) || 0, 0, 31)) : Array.from({ length: 6 }, () => (this.rand() * 32) | 0);
      const nat = Number.isInteger(extra.nat) && extra.nat >= 0 && extra.nat < 25 ? extra.nat : (this.rand() * 25) | 0;
      const up = Array.isArray(extra.up) && extra.up.length === 6 ? extra.up.map(v => clamp(Math.floor(Number(v)) || 0, 0, UPGRADE_MAX)) : [0, 0, 0, 0, 0, 0];
      // Pure hash over the normalised sp/rf and computed iv: no main RNG draw. extra.tr is honoured only when it is a known trait.
      const tr = extra.tr && TRAITS.includes(extra.tr) ? extra.tr : traitFor(this.seed, sp, iv, extra.id ?? 0, rf);
      const bd = extra.bd !== undefined ? clampBond(extra.bd) : BOND.start;
      const given = Array.isArray(extra.moves) ? extra.moves.filter(mv => this.d.moves[mv]).slice(0, 4) : [];
      const moves = given.length ? given : this.startMoves(form, lvl);
      const pk = this.d.pokemon[form] || this.d.pokemon[this.d.species[sp]?.base];
      if (!pk) return null;
      let mh = Math.round(calcStat(pk.s[0], lvl, true, iv[0]) * (1 + up[0] * UPGRADE_STEP));
      if (bd >= BOND.friendly) mh = Math.round(mh * BOND.hpBonus);
      const hp = extra.hp !== undefined && Number.isFinite(extra.hp) ? clamp(Math.round(extra.hp), 1, mh) : mh;
      return {
        rf,
        sp,
        form,
        lvl,
        exp: this.expAt(sp, lvl),
        hp,
        mh,
        moves,
        cd: [0, 0, 0, 0],
        iv,
        nat,
        tr,
        bd,
        up,
        pts: 0,
        status: null,
        statusT: 0,
        st: [0, 0, 0, 0, 0],
        shiny: !!extra.shiny,
        item: null,
        pending: null,
        fainted: false,
      };
    }
    /**
     * Store a plain mon snapshot in the party, or in PC storage when the party is full.
     * PC storage keeps the newest PC_MAX (30) entries and drops the oldest. No fx, text, RNG or mutation of mon.
     * @param {any} p Player object.
     * @param {any} mon Plain mon snapshot.
     * @returns {{ to: 'party' | 'pc', box: number | null } | null} Where the mon landed; box is the 0-based index in p.pc for 'pc'.
     */
    giveMon(p, mon) {
      if (!p || !mon) return null;
      if (!Array.isArray(p.party)) p.party = [];
      if (!Array.isArray(p.pc)) p.pc = [];
      if (p.party.length < PARTY_MAX) {
        p.party.push(mon);
        return { to: 'party', box: null };
      }
      p.pc.push(mon);
      while (p.pc.length > PC_MAX) p.pc.shift();
      return { to: 'pc', box: p.pc.length - 1 };
    }
    // How useful a move is for this Pokémon in real-time play: damage per second shaped by STAB, its attacking stat and quirks.
    moveScore(pk, mv) {
      const m = this.d.moves[mv];
      if (!m) return 0;
      if (m.c === 'status') {
        if (m.hl > 0) return 55;
        if (m.k === 'shield') return 40;
        if (m.k === 'weather') return isOwnType(pk.t, WEATHER[mv]) ? 45 : 15;
        const selfBoost = m.k === 'self' && m.sc.some(([, ch]) => ch > 0);
        if (selfBoost) return 35 + 8 * m.sc.reduce((s, [, ch]) => s + Math.max(0, ch), 0);
        if (['sleep', 'paralysis'].includes(m.ail)) return 40;
        if (m.ail !== 'none' || m.k === 'zone') return 30;
        return 12;
      }
      const hits = m.mh[1] > 1 ? ((m.mh[0] + m.mh[1]) / 2) * 0.75 : 1,
        phys = m.c === 'physical';
      const fit = Math.sqrt(pk.s[phys ? 1 : 3] / Math.max(1, pk.s[phys ? 3 : 1]));
      let s = (m.p || 50) * hits * (isOwnType(pk.t, m.t) ? 1.5 : 1) * Math.min(1.4, Math.max(0.6, fit));
      if (m.dr < 0) s *= 0.9;
      if (m.dr > 0 || m.ail !== 'none' || m.fl) s *= 1.08;
      return s / cooldown(m.pp, m.p) ** 0.35;
    }
    // Score a whole moveset: needs real damage, rewards type coverage, allows at most one status move.
    setScore(pk, moves) {
      let total = 0,
        status = 0,
        dmg = 0;
      const seen = {};
      for (const mv of moves) {
        const m = this.d.moves[mv];
        if (!m) continue;
        let s = this.moveScore(pk, mv);
        if (m.c === 'status') {
          if (status++) s *= 0.3;
        } else {
          dmg++;
          s *= 0.85 ** (seen[m.t] || 0);
          seen[m.t] = (seen[m.t] || 0) + 1;
        }
        total += s;
      }
      return dmg ? total : total * 0.2;
    }
    bestSet(pk, pool) {
      const set = [];
      for (let k = 0; k < 4 && pool.length; k++) {
        let best = null,
          bs = -1;
        for (const mv of pool) {
          if (set.includes(mv)) continue;
          const s = this.setScore(pk, [...set, mv]);
          if (s > bs) {
            bs = s;
            best = mv;
          }
        }
        if (!best) break;
        set.push(best);
      }
      return set;
    }
    typePool(pk, lvl) {
      return ownTypePool(this.d.moves, pk, lvl);
    }
    startMoves(form, lvl) {
      const pk = this.d.pokemon[form];
      if (!pk) return [];
      const moves = this.d.moves || {};
      const hasDamage = set => set.some(mv => moves[mv] && moves[mv].c !== 'status');
      let ms = this.bestSet(pk, this.typePool(pk, lvl));
      if (ms.length && hasDamage(ms)) return ms;
      // Ladder 1: every own-type option the species can ever learn, ignoring level.
      ms = this.bestSet(pk, ownTypePool(moves, pk, lvl, true));
      if (ms.length && hasDamage(ms)) return ms;
      // Ladder 2: any damaging move in the learnset; off-type is allowed only after the own-type ladders failed.
      const seen = new Set();
      const poolDmg = [];
      for (const entry of Array.isArray(pk.m) ? pk.m : []) {
        if (!Array.isArray(entry)) continue;
        const mv = entry[1];
        if (seen.has(mv)) continue;
        const m = moves[mv];
        if (!m || m.c === 'status') continue;
        seen.add(mv);
        poolDmg.push(mv);
      }
      ms = this.bestSet(pk, poolDmg);
      if (ms.length) return ms;
      // Ladder 3: a single valid fallback id so every form always has something usable.
      if (moves.tackle) return ['tackle'];
      const ids = Object.keys(moves);
      const dmg = ids.find(id => moves[id] && moves[id].c !== 'status');
      if (dmg) return [dmg];
      return ids.length ? [ids[0]] : [];
    }
    recalc(p) {
      const pk = this.d.pokemon[p.form] || this.d.pokemon[this.d.species[p.sp]?.base],
        s = pk.s,
        old = p.mh,
        gmax = p.temp?.k === 'gmax';
      p.types = pk.t;
      p.base = s;
      p.kg = (pk.w || 100) / 10;
      p.ab = pickAbility(pk.ab);
      p.A = ABIL[p.ab] || {};
      p.kg *= p.A.heavy || 1;
      const upMul = i => 1 + p.up[i] * UPGRADE_STEP;
      p.mh = Math.round(calcStat(s[0], p.lvl, true, p.iv[0]) * upMul(0) * (p.npc ? 1.6 : 1)) * (gmax ? 2 : 1) * (p.boss ? 3 : 1);
      if (clampBond(p.bd ?? 0) >= BOND.friendly) p.mh = Math.round(p.mh * BOND.hpBonus);
      p.stat = [1, 2, 3, 4, 5].map(i => Math.round(calcStat(s[i], p.lvl, false, p.iv[i]) * natureMul(p.nat, i - 1) * upMul(i)));
      p.hp = old ? clamp(p.hp + p.mh - old, 1, p.mh) : p.mh;
      // Size follows the current form's actual PokeAPI height only (user_requirement.md items 1-3):
      // independent of level, normalized log-like bodySize scale, no gmax/boss size inflation.
      const bh = Number.isFinite(pk.h) && pk.h > 0 ? pk.h : this.d.pokemon[this.d.species[p.sp]?.base]?.h;
      const h = Number.isFinite(bh) && bh > 0 ? bh : 10;
      const r = bodySize(h);
      p.r = Number.isFinite(r) && r > 0 ? r : bodySize(10);
      p.swim = gmax || !!p.A.hover || p.types.includes('water') || p.types.includes('flying');
      // BR-6: weather abilities set the shared field weather when a trainer's Pokemon enters; no personal aura.
      // Wilds and NPCs do not rewrite the world field on every spawn.
      if (p.A.weather && !p.wild && !p.npc) {
        const k = weatherKind(p.A.weather);
        if (k && this.fieldKind() !== k) this.setWeather(k, FIELD_WEATHER.abilityTime, p);
      }
    }
    upgrade(p, i) {
      if (!(p.pts > 0) || !Number.isInteger(i) || i < 0 || i > 5 || p.up[i] >= UPGRADE_MAX) return;
      p.pts--;
      p.up[i]++;
      this.recalc(p);
      if (i === 0) p.hp = Math.min(p.mh, p.hp + p.mh * UPGRADE_STEP);
    }
    learnMove(p, slot) {
      if (!p.pending) return;
      if (Number.isInteger(slot) && slot >= 0 && slot < p.moves.length) {
        p.moves[slot] = p.pending;
        p.cd[slot] = 0;
      }
      p.pending = null;
    }
    reward(p, kind) {
      if (p.dead || p.wild) return;
      // Ball rewards were converted to bonus EXP because catching no longer consumes balls.
      if (kind === 'balls') this.gain(p, this.lvlChunk(p) * 6);
      else if (kind === 'candy') this.spawnOrb('rare-candy', p.x + 30, p.y);
      else if (kind === 'item') this.spawnOrb(this.pick(HELD_NAMES), p.x - 30, p.y);
      else if (kind === 'exp') this.gain(p, this.lvlChunk(p) * 12);
      else if (kind === 'egg') {
        if (typeof this.giveEgg !== 'function' || !this.giveEgg(p, 'quest')) return;
      } else return;
      this.fx.push({ k: 'txt', id: p.id, s: 'Quest reward!' });
    }
    respawn(p, sp, opts) {
      if (!p.dead || p.deadT <= 1.5 || (this.mode === 'br' && !this.over)) return;
      p.pref = sp;
      if (opts) p.opts = opts;
      this.reset(p, sp);
    }
    /** Set or clear a human player's cosmetic LAN title; accepts a title id or display name, draws no RNG. */
    setAchievementTitle(p, value) {
      if (!p || p.wild || p.npc || p.bot) return false;
      if (value === '' || value === null || value === undefined) {
        p.title = '';
        p.opts = { ...(p.opts && typeof p.opts === 'object' ? p.opts : {}), title: '' };
        return true;
      }
      const title = achievementPublicTitle(value);
      if (!title) return false;
      p.title = title;
      p.opts = { ...(p.opts && typeof p.opts === 'object' ? p.opts : {}), title };
      return true;
    }
    // Party: the active PokÃ©mon lives on the player object; benched ones are plain snapshots of MON_KEYS.
    pack(p) {
      if (p.temp) {
        const t = p.temp;
        const snap = Array.isArray(t.moves);
        const cur = Array.isArray(p.moves) ? p.moves.slice() : [];
        p.moves = snap ? t.moves.slice() : p.moves;
        p.cd = Array.isArray(t.cd) ? t.cd.slice() : Array.isArray(p.cd) ? p.cd.map(() => 0) : [0, 0, 0, 0];
        p.temp = null;
        p.form = this.formFor(p.sp, p.rf);
        this.recalc(p);
        // Snapshotted sets are already own-type and must restore exactly; only legacy temp forms need sanitising.
        if (snap) this.mergeLearned(p, t.moves, Array.isArray(t.learned) ? t.learned : []);
        else this.enforceTypes(p);
      }
      const m = {};
      for (const k of MON_KEYS) m[k] = p[k];
      m.fainted = p.hp <= 0;
      m.hots = Array.isArray(p.hots) ? p.hots.map(h => ({ ...h })) : [];
      // tr is not in MON_KEYS (shared util list), so carry it explicitly so bench snapshots keep their trait.
      m.tr = p.tr;
      m.bd = clampBond(p.bd ?? BOND.start);
      m.bdDist = p.bdDist ?? 0;
      return m;
    }
    load(p, m) {
      for (const k of MON_KEYS) p[k] = m[k];
      p.hots = Array.isArray(m.hots) ? m.hots.map(h => ({ ...h })) : [];
      // Keep a valid stored trait; legacy snapshots without one (or with an unknown value) recompute it by pure hash.
      p.tr = typeof m.tr === 'string' && TRAITS.includes(m.tr) ? m.tr : traitFor(this.seed, p.sp || m.sp, p.iv || m.iv, p.id, p.rf || m.rf);
      p.bd = clampBond(m.bd ?? BOND.start);
      p.bdDist = m.bdDist ?? 0;
      p.temp = null;
      p.wet = 0;
      p.chain = { id: 0, n: 0, t: 0 };
      p.supCds = [];
      p.supT = 0;
      const hp = m.hp;
      p.mh = 0;
      this.recalc(p);
      p.hp = clamp(hp, 1, p.mh);
      this.enforceTypes(p);
    }
    swapTo(p, i) {
      const m = p.party[i];
      if (p.dead || p.swapCd > 0 || !m || m.fainted || p.catching > 0 || p.duel) return false;
      const cur = this.pack(p);
      this.load(p, m);
      p.party[i] = cur;
      p.supCds = [];
      p.swapCd = 1.5;
      this.fx.push({ k: 'swap', id: p.id, s: `Go! ${this.spName(p)}!` });
      return true;
    }
    pickup(p, o) {
      const k = o.k,
        S = this.d.species[p.sp],
        chunk = this.lvlChunk(p),
        I = this.held(p);
      if (HELD[k] && p.bot && p.item) return;
      this.removeOrb(o);
      if (!p.bot) this.fx.push({ k: 'pick', id: p.id, it: k });
      const boost = (p.A.pickup ? 1.2 : 1) * (I.exp || 1) * (1 + 0.1 * Math.min(p.streak, 10));
      if (k === 'e') return this.gain(p, chunk * o.v * boost);
      if (k === 'x') return this.gain(p, o.v * (I.exp || 1) * (1 + 0.1 * Math.min(p.streak, 10)));
      // Ball orbs now count as minor food; catching no longer consumes balls.
      if (k === 'poke-ball') return p.bot ? undefined : this.gain(p, chunk * 0.5 * (o.v || 1) * boost);
      if (HELD[k]) {
        if (p.item) {
          const a = p.face + Math.PI;
          this.spawnOrb(p.item, p.x + Math.cos(a) * (p.r + 50), p.y + Math.sin(a) * (p.r + 50));
        }
        p.item = k;
        return this.fx.push({ k: 'txt', id: p.id, s: HELD[k].n });
      }
      if (k === 'oran-berry' || k === 'sitrus-berry') {
        p.hp = Math.min(p.mh, p.hp + p.mh * (k === 'oran-berry' ? 0.25 : 0.5));
        return;
      }
      if (k === 'lum-berry') {
        p.status = null;
        p.st = p.st.map(s => Math.max(0, s));
        return;
      }
      if (k === 'rare-candy') return p.lvl < 100 && this.gain(p, this.expAt(p.sp, p.lvl + 1) - p.exp);
      if (k === 'mega' || k === 'dmax') {
        const forms = k === 'mega' ? S.mega : [S.gmax || p.form];
        if (!p.temp && forms.length) {
          p.temp = { k: k === 'mega' ? 'mega' : 'gmax', t: k === 'mega' ? 30 : 20 };
          p.temp.moves = p.moves.slice();
          p.temp.cd = p.cd.slice();
          p.form = this.pick(forms);
          this.recalc(p);
          this.enforceTypes(p);
          this.fx.push({ k: 'form', id: p.id, s: `${this.label(p)} ${k === 'mega' ? 'Mega Evolved' : 'Dynamaxed'}!` });
          return;
        }
        return this.gain(p, chunk * 3);
      }
      const evo = !p.temp && S.evo?.find(e => e.item === k);
      if (evo) return this.evolve(p, evo.to);
      this.gain(p, chunk * 2);
    }
    // Orbs are worth a fixed slice of the Medium Fast curve, so Fast growers out-level Slow ones on the same food.
    lvlChunk(p) {
      const ref = this.d.growth.medium;
      return p.lvl >= 100 ? 0 : (ref[p.lvl + 1] - ref[p.lvl]) / 8;
    }
    autoUpgrade(p) {
      while (p.pts > 0) {
        const open = [0, 1, 2, 3, 4, 5].filter(i => p.up[i] < UPGRADE_MAX);
        if (!open.length) return;
        const w = open.map(i => p.base[i] ** 2),
          r = this.rand() * w.reduce((a, b) => a + b, 0);
        let acc = 0;
        this.upgrade(p, open.find((i, k) => (acc += w[k]) >= r) ?? open[0]);
      }
    }
    gain(p, amt) {
      if (p.dead || p.wild || !(amt > 0)) return;
      p.exp += amt;
      while (p.lvl < 100 && p.exp >= this.expAt(p.sp, p.lvl + 1)) {
        p.lvl++;
        this.levelUp(p);
      }
    }
    /**
     * Add (or subtract) bond on a player or mon snapshot, clamped to [0, 255] by clampBond; non-finite amounts count as 0.
     * Draws no main RNG. A tier change recalculates a living, initialised Pokemon (to apply the friendly max-HP bonus),
     * and a tier-up on a human pushes one `{ k: 'txt', id, s }` fx announcement.
     * @param {any} p Player or mon object; falsy or non-object values are ignored.
     * @param {number} amt Bond delta; negative values are allowed.
     * @returns {number} New clamped integer bond value (0 when p is ignored).
     */
    gainBond(p, amt) {
      if (!p || typeof p !== 'object') return 0;
      const before = clampBond(p.bd ?? 0);
      const add = Number.isFinite(amt) ? amt : 0;
      const after = clampBond(before + add);
      const was = bondTier(before);
      const tier = bondTier(after);
      p.bd = after;
      if (tier.min !== was.min) {
        if (!p.dead && p.form && Array.isArray(p.iv) && Array.isArray(p.up) && typeof this.recalc === 'function') this.recalc(p);
        if (tier.min > was.min && !p.bot && !p.wild && Array.isArray(this.fx)) {
          let who = p.name || 'Partner';
          if (typeof this.spName === 'function') {
            try {
              who = this.spName(p) || who;
            } catch {
              who = p.name || 'Partner';
            }
          }
          this.fx.push({ k: 'txt', id: p.id, s: `${who} became ${tier.n}!` });
        }
      }
      return after;
    }
    levelUp(p) {
      this.gainBond(p, BOND.lvlGain);
      p.pts++;
      if (p.bot) this.autoUpgrade(p);
      this.learn(p, p.lvl);
      const evo = !p.temp && this.d.species[p.sp].evo?.find(e => e.lvl && p.lvl >= e.lvl);
      if (evo) this.evolve(p, evo.to);
      else this.recalc(p);
      this.fx.push({ k: 'lvl', id: p.id });
    }
    evolve(p, to) {
      const from = this.label(p);
      if (p.temp) p.temp = null;
      p.sp = to;
      p.form = this.formFor(to, p.rf);
      this.recalc(p);
      this.enforceTypes(p);
      this.learn(p, p.lvl);
      this.recalc(p);
      p.exp = Math.max(p.exp, this.expAt(to, p.lvl));
      this.fx.push({ k: 'evo', id: p.id, sp: to, s: `${from} evolved into ${this.d.species[to].n}!` });
    }
    // A new move only gets in if the whole set gets stronger, so movesets never get worse as you level.
    learn(p, lvl) {
      const pk = this.d.pokemon[p.form];
      if (!pk) return;
      const moves = this.d.moves || {};
      const cands = [];
      const seen = new Set();
      const add = mv => {
        const m = moves[mv];
        if (seen.has(mv) || !m || !isOwnType(pk.t, m.t)) return;
        seen.add(mv);
        cands.push(mv);
      };
      for (const entry of Array.isArray(pk.m) ? pk.m : []) {
        if (!Array.isArray(entry)) continue;
        const [l, mv] = entry;
        if (l === lvl) add(mv);
      }
      for (const [, mv] of tutorAtLevel(pk.t, lvl)) add(mv);
      // Same-level chains (e.g. stockpile then swallow at L20) may swap the same slot twice; remember the
      // slot's original move so the learn fx names what the PokÃ©mon actually forgot, not the interim move.
      const startLen = p.moves.length;
      const replaced = new Map();
      for (const mv of cands) {
        if (p.moves.includes(mv)) continue;
        if (p.moves.length < 4) {
          if (this.setScore(pk, [...p.moves, mv]) > this.setScore(pk, p.moves)) {
            p.moves.push(mv);
            if (Array.isArray(p.cd)) p.cd[p.moves.length - 1] = 0;
            if (p.temp) (p.temp.learned ||= []).push(mv);
            this.learned(p, mv, null);
          }
          continue;
        }
        let best = -1,
          bs = this.setScore(pk, p.moves);
        p.moves.forEach((_, i) => {
          const s = this.setScore(
            pk,
            p.moves.map((x, j) => (j === i ? mv : x)),
          );
          if (s > bs) {
            bs = s;
            best = i;
          }
        });
        if (best < 0) continue;
        if (!replaced.has(best)) replaced.set(best, best < startLen ? p.moves[best] : null);
        p.moves[best] = mv;
        if (p.temp) (p.temp.learned ||= []).push(mv);
        p.cd[best] = 0;
      }
      for (const [slot, old] of replaced) {
        if (p.moves[slot] !== old) this.learned(p, p.moves[slot], old);
      }
    }
    // Strip moves that do not match the current form's types, fill empty slots from the own-type pool,
    // and keep cooldowns aligned with the moves that stayed. Deterministic, no RNG or pending prompt.
    enforceTypes(p) {
      const pk = this.d.pokemon[p.form] || this.d.pokemon[this.d.species[p.sp]?.base];
      if (!pk) return Array.isArray(p.moves) ? p.moves : [];
      const lvl = Number.isFinite(p.lvl) ? p.lvl : 1;
      const moves = this.d.moves || {};
      const oldMoves = Array.isArray(p.moves) ? p.moves : [];
      const oldCd = Array.isArray(p.cd) ? p.cd : [];
      const kept = [];
      const keptCd = [];
      const removed = [];
      for (let i = 0; i < oldMoves.length; i++) {
        const mv = oldMoves[i];
        const m = moves[mv];
        if (!m || !isOwnType(pk.t, m.t) || kept.includes(mv)) {
          removed.push(mv);
          continue;
        }
        kept.push(mv);
        keptCd.push(Number.isFinite(oldCd[i]) ? oldCd[i] : 0);
      }
      const keptSet = new Set(kept);
      const used = new Set(keptSet);
      let next = kept.slice();
      let nextCd = keptCd.slice();
      if (next.length < 4) {
        const fill = this.bestSet(pk, this.typePool(pk, lvl));
        for (const mv of fill) {
          if (next.length >= 4) break;
          if (used.has(mv)) continue;
          next.push(mv);
          nextCd.push(0);
          used.add(mv);
        }
      }
      const hasDamage = set => set.some(mv => moves[mv] && moves[mv].c !== 'status');
      if (!next.length || !hasDamage(next)) {
        const fb = this.startMoves(p.form, lvl);
        if (fb.length && (hasDamage(fb) || !next.length)) {
          next = fb.slice(0, 4);
          nextCd = [0, 0, 0, 0];
        }
      }
      if (next.length > 4) next = next.slice(0, 4);
      while (nextCd.length < 4) nextCd.push(0);
      nextCd = nextCd.slice(0, 4);
      const added = next.filter(mv => !keptSet.has(mv));
      const removedExisting = removed.filter(mv => moves[mv]);
      p.moves = next;
      p.cd = nextCd;
      for (let k = 0; k < added.length; k++) this.learned(p, added[k], removedExisting[k] ?? null);
      return next;
    }
    // Keep moves learned while a temporary form was active when they are legal for the restored form and improve its set.
    mergeLearned(p, prev, cur) {
      if (!Array.isArray(prev) || !Array.isArray(cur)) return;
      const pk = this.d.pokemon[p.form];
      if (!pk) return;
      for (const mv of cur) {
        if (prev.includes(mv) || p.moves.includes(mv)) continue;
        const m = this.d.moves[mv];
        if (!m || !isOwnType(pk.t, m.t)) continue;
        if (p.moves.length < 4) {
          if (this.setScore(pk, [...p.moves, mv]) > this.setScore(pk, p.moves)) {
            p.moves.push(mv);
            if (Array.isArray(p.cd)) p.cd[p.moves.length - 1] = 0;
            this.learned(p, mv, null);
          }
          continue;
        }
        let best = -1,
          bs = this.setScore(pk, p.moves);
        for (let i = 0; i < p.moves.length; i++) {
          const s = this.setScore(pk, [...p.moves.slice(0, i), mv, ...p.moves.slice(i + 1)]);
          if (s > bs) {
            bs = s;
            best = i;
          }
        }
        if (best >= 0) {
          const old = p.moves[best];
          p.moves[best] = mv;
          p.cd[best] = 0;
          this.learned(p, mv, old);
        }
      }
    }
    learned(p, mv, old) {
      if (p.bot) return;
      const n = this.d.moves[mv].n;
      this.fx.push({ k: 'learn', id: p.id, s: old ? `${this.spName(p)} forgot ${this.d.moves[old].n} and learned ${n}!` : `${this.spName(p)} learned ${n}!` });
    }
  };
}
