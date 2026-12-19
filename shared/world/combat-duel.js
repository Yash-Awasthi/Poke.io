import { BIOMES, PARTY_MAX, PC_MAX, T, TILE, WORLD, angDiff, clamp, typeMul } from './util.js';
import { BOND, clampBond } from '../friendship.js';
import { CATCH, HOT, MELEE, OWN_AOE, STALEMATE } from '../rules.js';
import { signatureMoveId } from '../signatures.js';
import { terrainReaction } from '../terrainCombat.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCombatDuel(Base) {
  return class extends Base {
    // ---- Catch duels (BR-CATCH, user_requirement.md item 10) ----
    // A duel is stored on both participants as { id: partnerId, t: elapsedSeconds }. C + attack starts it,
    // defeating the wild partner catches it, and no third party can touch either side while it runs.
    duelWith(p) {
      const d = p?.duel;
      if (!d) return null;
      const o = this.players.get(d.id);
      if (!o || o === p || o.dead || o.duel?.id !== p.id) {
        p.duel = null;
        return null;
      }
      return o;
    }
    // True when a and b may interact: self, neither in a duel, or mutual duel partners. Null-safe and fail-closed.
    duelOkay(a, b) {
      if (a === b) return true;
      const da = a?.duel,
        db = b?.duel;
      if (!da && !db) return true;
      if (!da || !db || da.id !== b?.id || db.id !== a?.id) return false;
      return this.players.get(da.id) === b && this.players.get(db.id) === a;
    }
    // Start an isolated 1v1 duel between trainer a and wild q. Target choice/range lives in movement.duelTarget;
    // this only re-checks eligibility. No RNG is drawn, so same-seed runs stay deterministic.
    startDuel(a, q) {
      if (!a || !q || a === q || a.dead || q.dead) return false;
      if (!q.wild || q.boss || q.npc || a.wild || a.npc) return false;
      if (this.mode === 'br' || a.duel || q.duel || a.race || a.fish || a.contest || a.bracket) return false;
      if (this.players.get(a.id) !== a || this.players.get(q.id) !== q) return false;
      a.duel = { id: q.id, t: 0 };
      q.duel = { id: a.id, t: 0 };
      a.use = -1; // consume the triggering attack press
      q.aggro = a.id;
      q.aggroT = Math.max(q.aggroT || 0, 12);
      const an = a.name || 'Trainer',
        bn = this.label(q);
      this.fx.push({ k: 'duel', id: a.id, by: a.id, a: a.id, to: q.id, other: q.id, w: q.id, an, bn, x: Math.round(q.x), y: Math.round(q.y), s: `${an} challenges ${bn} (Lv${q.lvl})!` });
      return true;
    }
    // Release a duel from either side (or an orphaned duelist): clears both duel fields, gives the wild its normal
    // aggro window on the trainer, and emits one duelEnd fx. reason 'win' clears silently for winDuel.
    endDuel(ref, reason = 'gone') {
      const p = typeof ref === 'number' ? this.players.get(ref) : ref;
      if (!p || !p.duel) return null;
      const o = this.players.get(p.duel.id) || null;
      const mutual = !!o && o !== p && o.duel?.id === p.id;
      p.duel = null;
      if (mutual) o.duel = null;
      if (reason === 'win') return o;
      const trainer = p.wild ? (mutual ? o : null) : p;
      const wild = p.wild ? p : mutual && o.wild ? o : null;
      if (wild && !wild.dead) {
        wild.aggro = trainer?.id || wild.aggro || 0;
        wild.aggroT = trainer ? 12 : 0;
      }
      const msg = { timeout: 'The duel timed out!', leash: 'The duel broke off!', lost: 'Duel lost!', gone: 'The duel ended.' }[reason] || 'The duel ended.';
      this.fx.push({ k: 'duelEnd', id: trainer?.id ?? p.id, by: trainer?.id ?? p.id, s: msg, x: Math.round(p.x), y: Math.round(p.y) });
      return o;
    }
    // Loss path: either order of arguments. Clears the duel on both sides; the wild stays wild and released.
    loseDuel(x, y) {
      const p = typeof x === 'number' ? this.players.get(x) : x;
      const o = typeof y === 'number' ? this.players.get(y) : y;
      const wild = p?.wild ? p : o?.wild ? o : null;
      const trainer = wild === p ? o : p;
      return this.endDuel(trainer || wild || p || o, 'lost');
    }
    // Win path: the wild duel target is defeated, so it is caught instead of knocked out. One catch fx, the
    // BR-FUN-R2 catch EXP share via gain (no kill or streak credit), then the caught mon is created. Uses
    // makeMon/giveMon when present, with an inline party/PC fallback.
    winDuel(a, q) {
      if (!a || !q) return false;
      this.endDuel(a, 'win');
      a.duel = null;
      q.duel = null;
      const form = this.formFor(q.sp, q.rf),
        moves = q.temp ? this.startMoves(form, q.lvl) : [...q.moves],
        hp = Math.max(1, Math.round(q.mh / (q.boss ? 3 : 1) / (q.temp?.k === 'gmax' ? 2 : 1))),
        up = [...(q.up || [0, 0, 0, 0, 0, 0])],
        tr = this.persona(q), // BR-PERSONALITY: the caught individual keeps the trait it fought with
        bd = clampBond(q.bd ?? BOND.wildStart); // BR-FRIENDSHIP: the caught wild keeps its bond progress (untracked wilds start at BOND.wildStart)
      let mon = null;
      if (typeof this.makeMon === 'function') mon = this.makeMon(q.sp, q.lvl, { form, rf: q.rf, moves, hp, iv: [...q.iv], nat: q.nat, up, shiny: q.shiny, tr, bd });
      if (!mon) {
        mon = {
          rf: q.rf,
          sp: q.sp,
          form,
          lvl: q.lvl,
          exp: this.expAt(q.sp, q.lvl),
          hp,
          mh: hp,
          moves,
          cd: [0, 0, 0, 0],
          iv: [...q.iv],
          nat: q.nat,
          up,
          pts: 0,
          status: null,
          statusT: 0,
          st: [0, 0, 0, 0, 0],
          shiny: q.shiny,
          tr,
          bd,
          item: null,
          pending: null,
          fainted: false,
        };
      }
      if (typeof this.giveMon === 'function') this.giveMon(a, mon);
      else {
        if (!Array.isArray(a.party)) a.party = [];
        if (a.party.length < PARTY_MAX) a.party.push(mon);
        else {
          if (!Array.isArray(a.pc)) a.pc = [];
          a.pc.push(mon);
          while (a.pc.length > PC_MAX) a.pc.shift();
        }
      }
      // BR-FRIENDSHIP: catching a wild duel partner builds the catcher's bond; deterministic, no RNG.
      if (typeof this.gainBond === 'function') this.gainBond(a, BOND.catchGain);
      // BR-FUN-R2: winning a catch duel grants a share of the wild's EXP (no kill/streak credit, no RNG draws).
      const catchExp = Number(q.exp);
      const bonus = Number.isFinite(catchExp) ? catchExp * CATCH.expShare : 0;
      if (bonus > 0 && typeof this.gain === 'function') {
        this.gain(a, bonus);
        this.fx.push({ k: 'txt', id: a.id, s: 'Catch EXP!' });
      }
      q.hp = 0;
      q.dead = true;
      q.aggro = 0;
      q.aggroT = 0;
      if (this.players.get(q.id) === q) this.players.delete(q.id);
      this.fx.push({ k: 'catch', id: a.id, sp: q.sp, boss: 0, sh: q.shiny ? 1 : 0, x: Math.round(q.x), y: Math.round(q.y), s: `Gotcha! ${this.spName(q)} was caught!` });
      return true;
    }
    // BR-FUN-R1: step forward along the aim line in MELEE.step increments up to MELEE.lunge px, stopping on the last
    // open tile before solid ground, deep water for non-swimmers, or lava. Deterministic, zero RNG.
    meleeLunge(p, ax, ay) {
      const steps = Math.max(0, Math.floor(MELEE.lunge / MELEE.step));
      for (let i = 0; i < steps; i++) {
        const nx = clamp(p.x + ax * MELEE.step, TILE * 3, WORLD - TILE * 3);
        const ny = clamp(p.y + ay * MELEE.step, TILE * 3, WORLD - TILE * 3);
        const t = this.tile(nx, ny);
        if (t === T.LAVA || this.solid(p, nx, ny)) break;
        p.x = nx;
        p.y = ny;
      }
    }
    assist(p, kind, wildOnly = false) {
      const range = { melee: p.r + 110 + MELEE.lunge, beam: 430, proj: 500, multi: 460 }[kind];
      if (!range) return;
      let best = null,
        bs = 0.6;
      for (const q of this.players.values()) {
        if (q === p || q.dead || (wildOnly && !q.wild) || !this.duelOkay(p, q)) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d > range + q.r) continue;
        const da = angDiff(Math.atan2(q.y - p.y, q.x - p.x), p.aim) - Math.atan2(q.r, d) * 0.5;
        if (da < bs) {
          bs = da;
          best = q;
        }
      }
      if (best) p.aim = Math.atan2(best.y - p.y, best.x - p.x);
    }
    // ---- Own-party sustain (BR-AOE + BR-HOT, user_requirement.md item 12) ----
    // Living own side: the active Pokemon (first) plus every non-fainted bench partner that still has HP.
    ownSide(p) {
      return [p, ...(p?.party || []).filter(m => m && !m.fainted && (m.hp ?? m.mh) > 0)];
    }
    // Queue a heal-over-time on a player or bench mon snapshot. Never heals instantly; the same move refreshes its entry.
    applyHot(target, mvName, hl, by = null) {
      if (!target || !(hl > 0) || !(target.mh > 0)) return null;
      const hots = (target.hots ||= []);
      const ticks = Math.max(1, Math.round(HOT.time / HOT.tick));
      // BR-FUN-FS: stalemate pressure halves healing moves so sustain cannot stall a two-trainer bout forever.
      const heal = Math.min((target.mh * hl) / 100 / ticks, target.mh * HOT.cap) * (this.staleN > 0 ? STALEMATE.healMul : 1);
      const entry = { mv: mvName, t: HOT.time, tickT: HOT.tick, heal, by: by?.id ?? null };
      const idx = hots.findIndex(h => h && h.mv === mvName);
      if (idx >= 0) hots.splice(idx, 1);
      hots.push(entry);
      while (hots.length > HOT.maxStacks) hots.shift();
      return entry;
    }
    // BR-AOE: a damaging AOE/quake also hits the caster's own living bench for typed, capped collateral. Silent, no credit.
    benchBlast(p, type) {
      if (p.duel || this.quiet) return;
      for (const m of p.party || []) {
        if (!m || m.fainted) continue;
        const hp = m.hp ?? m.mh;
        if (!(hp > 0)) continue;
        const pk = this.d.pokemon[m.form || this.formFor(m.sp, m.rf)];
        const eff = typeMul(this.d.types, type, pk?.t || []);
        if (eff <= 0) continue;
        const scale = eff >= 2 ? 1.5 : eff <= 0.5 ? 0.5 : 1;
        const dmg = Math.ceil(m.mh * OWN_AOE.benchScale * scale);
        m.hp = Math.max(0, hp - dmg);
        if (m.hp <= 0) {
          m.hp = 0;
          m.fainted = true;
        }
      }
    }
    moveType(a, m) {
      return m.t === 'normal' && a.A.ate ? a.A.ate : m.t;
    }
    // BR-ENVCOMBAT: pure terrain reaction lookup for the tile under (x, y). Reads only; never draws RNG.
    envReaction(type, x, y, damaging = true) {
      const b = BIOMES[this.biomeAt(x, y)];
      return terrainReaction({ tile: this.tile(x, y), biome: b?.n, type, damaging });
    }
    // BR-SIGNATURE: resolves the signature move id for a player's current species line. Pure read, no RNG.
    signatureMove(p) {
      if (!p) return null;
      try {
        return signatureMoveId(this.d, p.form || p.sp) ?? null;
      } catch {
        return null;
      }
    }
    // True when m is a's species-line signature: compare stamped move id, or fall back to data identity / display name for manual test moves.
    isSignature(a, m) {
      if (!m) return false;
      const sid = this.signatureMove(a);
      if (!sid) return false;
      if (m.id !== undefined && m.id !== null) return m.id === sid;
      const dm = this.d?.moves?.[sid];
      if (!dm) return false;
      if (dm === m) return true;
      return typeof m.n === 'string' && m.n !== '' && typeof dm.n === 'string' && dm.n !== '' && m.n === dm.n;
    }
  };
}
