// WorldProgCreate: trainer reset, mon creation, and granting methods, mixed into World by sim.js.
import { TRAITS, traitFor } from '../personality.js';
import { PARTY_MAX, PC_MAX, SPAWN_PROT, UPGRADE_MAX, UPGRADE_STEP, calcStat, clamp } from './util.js';
import { BOND, clampBond } from '../friendship.js';
import { CANDY } from '../candy.js';
import { achievementPublicTitle } from '../achievements.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldProgCreate(Base) {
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
        shiny: this.roll('shiny', 'progress', 'prog-create') < 1 / 512,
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
        iv: Array.from({ length: 6 }, () => (this.roll('iv', 'progress', 'prog-create') * 32) | 0),
        nat: (this.roll('nature', 'progress', 'prog-create') * 25) | 0,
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
      const iv =
        Array.isArray(extra.iv) && extra.iv.length === 6
          ? extra.iv.map(v => clamp(Math.floor(Number(v)) || 0, 0, 31))
          : Array.from({ length: 6 }, () => (this.roll('iv', 'progress', 'prog-create') * 32) | 0);
      const nat = Number.isInteger(extra.nat) && extra.nat >= 0 && extra.nat < 25 ? extra.nat : (this.roll('nature', 'progress', 'prog-create') * 25) | 0;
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
  };
}
