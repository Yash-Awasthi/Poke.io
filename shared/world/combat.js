// WorldCombat: combat methods, mixed into World by sim.js.
import {
  ABSORB_STAT,
  AILMENT_TIME,
  BIOMES,
  BUDGET,
  CRIT,
  HELD_NAMES,
  KIND,
  PARTY_MAX,
  PC_MAX,
  REGIONS,
  SKY_BOOST,
  SOLID,
  STAT_KEY,
  STREAK_TITLES,
  T,
  TILE,
  WEATHER,
  WORLD,
  angDiff,
  calcDamage,
  clamp,
  cooldown,
  stageMul,
  typeMul,
} from './util.js';
import { BOSS, CATCH, HOT, MELEE, OWN_AOE, SIGNATURE, STALEMATE, WATER, sameTeam } from '../rules.js';

import { FIELD_WEATHER, weatherBlocks, weatherKind, weatherTakenMul } from '../fieldWeather.js';
import { signatureMoveId } from '../signatures.js';
import { ENV, terrainReaction } from '../terrainCombat.js';
import { TRAITS } from '../personality.js';
import { BOND, clampBond } from '../friendship.js';
import { CLIMATE_BOOST } from '../climates.js';
import { hitCap } from '../features/fight-rhythm.js';

// BR-PERSONALITY: readonly string view of TRAITS so includes() takes a plain string under checkJs.
const TRAIT_LIST = /** @type {readonly string[]} */ (TRAITS);

// Single-target ally heals pick the most-injured living own-side member; party heals touch the whole own side.
const HEAL_ONE = new Set(['heal-pulse', 'floral-healing', 'purify']);
const HEAL_ALL = new Set(['life-dew', 'jungle-healing']);

/** @param {new (...args: any[]) => any} Base */
export function WorldCombat(Base) {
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
    useMove(p, slot) {
      const name = p.moves[slot],
        m = this.d.moves[name];
      if (!m || p.cd[slot] > 0) return;
      const sg = this.isSignature(p, m);
      let cd = cooldown(m.pp, m.p) * (p.boss ? 1.5 : 1) * (p.A.truant ? 1.5 : 1) * (this.held(p).cd || 1);
      if (m.c === 'status' && p.A.prankster) cd *= 0.5;
      if (this.pressured(p)) cd *= 1.25;
      p.cd[slot] = cd;
      p.prot = 0;
      p.faceT = 0.35;
      if (p.status === 'paralysis' && this.rand() < 0.25) return this.fx.push({ k: 'txt', id: p.id, s: 'Paralyzed!' });
      const kind = m.k;
      if (!p.bot) this.assist(p, kind);
      p.face = p.aim;
      const ax = Math.cos(p.aim),
        ay = Math.sin(p.aim),
        type = this.moveType(p, m);
      // BR-ENVCOMBAT: status moves never react with the terrain; damaging moves read the caster's tile once, no RNG.
      const damaging = m.c !== 'status';
      const react = damaging ? this.envReaction(type, p.x, p.y, true) : null;
      const f = { k: kind, mv: name, t: type, id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: +p.aim.toFixed(2), r: Math.round(p.r) };
      if (sg) f.sg = 1;
      // First synchronous hit of this cast (map order) and any synchronously hit entity standing in water.
      let primary = null,
        wetHit = null;
      const hitIn = (cx, cy, rad, o) => {
        const locked = !!p.duel;
        for (const q of this.players.values()) {
          if (q === p || q.dead || !this.duelOkay(p, q) || Math.hypot(q.x - cx, q.y - cy) >= rad + q.r) continue;
          if (!primary) primary = q;
          if (this.tile(q.x, q.y) === T.WATER) wetHit = q;
          this.hit(p, q, m, o);
          if (locked && !p.duel) break; // the duel ended on this hit: later bystanders must not be swept in
        }
      };
      const target = () => {
        const d = clamp(p.ad, 60, KIND[kind].range);
        return [p.x + ax * d, p.y + ay * d];
      };
      if (kind === 'self') {
        this.effects(p, p, m);
      } else if (kind === 'heal') {
        // BR-HOT: healing moves never restore HP instantly; they queue a heal-over-time on their target(s).
        let targets;
        if (HEAL_ALL.has(name) || m.tg === 'user-and-allies' || m.tg === 'all-allies') targets = this.ownSide(p);
        else if (HEAL_ONE.has(name) || m.tg === 'ally' || m.tg === 'selected-pokemon') {
          let best = p,
            bs = Infinity;
          for (const t of this.ownSide(p)) {
            const r = t.hp / Math.max(1, t.mh);
            if (r < bs) {
              bs = r;
              best = t;
            }
          }
          targets = [best];
        } else targets = [p];
        for (const t of targets) this.applyHot(t, name, m.hl, p);
        f.s = 'Healing over time';
      } else if (kind === 'shield') {
        p.shield = 1.2;
      } else if (kind === 'weather') {
        // BR-6: weather moves set the shared field weather (not a personal aura) for every entity on the field.
        const k = weatherKind(WEATHER[name] || type);
        this.setWeather(k, FIELD_WEATHER.time, p);
        f.s = k ? FIELD_WEATHER.kinds[k].label : 'Terrain';
      } else if (kind === 'melee') {
        // BR-FUN-R1: dart forward along the aim line first; the slash resolves at the landing point. A target
        // already inside the standing slash radius skips the lunge so a close foe is never overshot.
        const preCx = p.x + ax * (p.r + 40),
          preCy = p.y + ay * (p.r + 40),
          preRad = 45 + p.r * 0.6;
        let close = false;
        for (const q of this.players.values()) {
          if (q === p || q.dead || q.prot > 0 || q.roll > 0 || (q.shield > 0 && !p.A.infiltrator) || (this.teamsOn && sameTeam(p, q))) continue;
          if (this.quiet && !q.wild && !q.npc) continue;
          if (!this.duelOkay(p, q) || Math.hypot(q.x - preCx, q.y - preCy) >= preRad + q.r) continue;
          close = true;
          break;
        }
        if (!close) this.meleeLunge(p, ax, ay);
        if (p.roll <= 0) {
          p.dash = 0;
          p.dx = ax;
          p.dy = ay;
        }
        const cx = p.x + ax * (p.r + 40),
          cy = p.y + ay * (p.r + 40),
          rad = 45 + p.r * 0.6;
        Object.assign(f, { x: Math.round(cx), y: Math.round(cy), r: Math.round(rad), st: m.st });
        hitIn(cx, cy, rad, { contact: 1 });
      } else if (kind === 'aoe' || kind === 'quake') {
        f.r = Math.round(130 + p.r * 1.5);
        const duelLocked = !!p.duel;
        hitIn(p.x, p.y, f.r);
        if (m.c !== 'status' && !duelLocked) this.benchBlast(p, type);
      } else if (kind === 'beam') {
        const len = 400 + p.r,
          w = (12 + p.r * 0.3 + (m.p || 40) / 12) * (p.A.bigShot ? 1.3 : 1);
        let L = len;
        for (let s = p.r; s < len; s += 12)
          if (SOLID.has(this.tile(p.x + ax * s, p.y + ay * s))) {
            L = s;
            break;
          }
        const beamLocked = !!p.duel;
        for (const q of this.players.values()) {
          if (q === p || q.dead || !this.duelOkay(p, q)) continue;
          const dx = q.x - p.x,
            dy = q.y - p.y,
            along = dx * ax + dy * ay;
          if (along > 0 && along < L + q.r && Math.abs(dx * ay - dy * ax) < w + q.r) {
            if (!primary) primary = q;
            if (this.tile(q.x, q.y) === T.WATER) wetHit = q;
            this.hit(p, q, m);
            if (beamLocked && !p.duel) break;
          }
        }
        Object.assign(f, { l: Math.round(L), w: Math.round(w) });
      } else if (kind === 'strike') {
        const [x, y] = target(),
          r = 70 + (m.p || 60) / 4;
        if (!this.overBudget('strike')) this.strikes.push({ x, y, r, t: 0.5, o: p.id, mv: name });
        Object.assign(f, { x: Math.round(x), y: Math.round(y), r: Math.round(r) });
      } else if (kind === 'zone') {
        const [x, y] = target();
        if (!this.overBudget('zone')) this.zones.push({ id: this.pid++, x: Math.round(x), y: Math.round(y), r: 90, t: 5, tick: 0, o: p.id, mv: name, ty: type });
        Object.assign(f, { x: Math.round(x), y: Math.round(y), r: 90 });
      } else if (kind === 'multi') {
        const [lo, hi] = m.mh,
          n = Math.min(5, p.A.skillLink ? hi : lo + ((this.rand() * (hi - lo + 1)) | 0));
        for (let i = 0; i < n; i++) this.shoot(p, name, type, p.aim + (i - (n - 1) / 2) * 0.13, 0.75, 0.15);
      } else {
        this.shoot(p, name, type, p.aim, 1, 0.35);
      }
      // BR-ENVCOMBAT: deterministic water conduction. Triggers when the caster's tile reacts with water ('conduct')
      // or a synchronously hit target stands in water. Selection uses no RNG so ordering is seed-independent.
      if (damaging && type === 'electric' && (react?.kind === 'conduct' || wetHit)) {
        this.fx.push({ k: 'txt', id: p.id, s: 'The water conducts!' });
        const px = primary ? primary.x : p.x,
          py = primary ? primary.y : p.y;
        const chain = [...this.players.values()]
          .map(q => ({ q, d: Math.hypot(q.x - px, q.y - py) }))
          .filter(e => e.q !== p && e.q !== primary && !e.q.dead && this.duelOkay(p, e.q) && e.d <= ENV.conduct.radius)
          .sort((x, y) => x.d - y.d || (x.q.id > y.q.id ? 1 : x.q.id < y.q.id ? -1 : 0))
          .slice(0, ENV.conduct.maxTargets);
        for (const { q } of chain) {
          // Earlier chain hits can KO, winDuel or remove entities, so re-validate against the live world before each hit.
          if (q.dead || this.players.get(q.id) !== q || !this.duelOkay(p, q)) continue;
          this.hit(p, q, m, { pw: (m.p || 40) * ENV.conduct.scale, cap: 0.12, conduct: 1 });
        }
      }
      // BR-ENVCOMBAT: Fire on grass/Volcano leaves a burning patch; Ice on water/Snowfield leaves a slowing patch.
      // Both spawn at the cast point, consume the existing zone budget and use deterministic ids; no RNG.
      if (react?.kind === 'firePatch' && !this.overBudget('zone')) {
        this.zones.push({
          id: this.pid++,
          x: Math.round(p.x),
          y: Math.round(p.y),
          r: react.radius,
          t: react.time,
          tick: 0,
          o: p.id,
          mv: name,
          ty: type,
          env: 'fire',
          envTick: react.tick,
          envScale: react.scale,
        });
        this.fx.push({ k: 'txt', id: p.id, s: 'The grass catches fire!' });
      } else if (react?.kind === 'icePatch' && !this.overBudget('zone')) {
        this.zones.push({
          id: this.pid++,
          x: Math.round(p.x),
          y: Math.round(p.y),
          r: react.radius,
          t: react.time,
          tick: 0,
          o: p.id,
          mv: name,
          ty: type,
          env: 'ice',
          envTick: react.tick ?? 0.5,
          envScale: react.slow,
        });
        this.fx.push({ k: 'txt', id: p.id, s: 'The water freezes over!' });
      }
      this.fx.push(f);
    }
    // Documented per-tick budget: a burst of inputs or a crowded room cannot exceed these counts.
    overBudget(kind) {
      return kind === 'proj' ? this.proj.length >= BUDGET.proj : kind === 'strike' ? this.strikes.length >= BUDGET.strike : this.zones.length >= BUDGET.zone;
    }
    shoot(p, name, type, ang, scale, cap, ox, oy, opts = {}) {
      if (this.overBudget('proj')) return null;
      const m = this.d.moves[name],
        pw = Math.min(m.p || 40, 150),
        spd = 560 - pw * 1.3,
        big = p.A.bigShot ? 1.3 : 1;
      const from = ox === undefined ? p.r : 10;
      const b = {
        id: this.pid++,
        o: p.id,
        mv: name,
        t: type,
        cap,
        ttl: 1.1 * big,
        x: (ox ?? p.x) + Math.cos(ang) * from,
        y: (oy ?? p.y) + Math.sin(ang) * from,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: (7 + pw / 12 + p.r * 0.12) * scale * big,
      };
      // Optional partner fields: explicit power / STAB types, assist flag (duel isolation + power fallback) and partner index for fx/HUD.
      if (Number.isFinite(opts.pw)) b.pw = Math.max(1, opts.pw);
      if (Array.isArray(opts.stabTypes)) b.stabTypes = opts.stabTypes.slice();
      b.sup = opts.sup !== undefined ? opts.sup : b.pw || b.stabTypes ? true : false;
      b.supBy = opts.supBy ?? null;
      this.proj.push(b);
      return b;
    }
    stepProj(dt) {
      // Accuracy stat is ignored: aiming the projectile is the accuracy check.
      this.proj = this.proj.filter(b => {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if ((b.ttl -= dt) <= 0 || SOLID.has(this.tile(b.x, b.y))) return false;
        const a = this.players.get(b.o),
          m = this.d.moves[b.mv];
        for (const q of this.players.values()) {
          if (q.id === b.o || q.dead) continue;
          // Duel isolation: a follower shot never interferes while its owner duels, and shots pass unrelated duelists through.
          if (b.sup && a?.duel) continue;
          if (!this.duelOkay(a, q)) continue;
          const rr = q.r + b.r;
          if ((q.x - b.x) ** 2 + (q.y - b.y) ** 2 >= rr * rr) continue;
          if (a && !a.dead) this.hit(a, q, m, { cap: b.cap, pw: b.pw ?? (b.sup ? (m.p || 50) * 0.5 : 0), stabTypes: b.stabTypes ?? null });
          this.fx.push({ k: 'pop', x: Math.round(b.x), y: Math.round(b.y), t: b.t, mv: b.mv });
          return false;
        }
        return true;
      });
    }
    // BR-FUN-FS stalemate pressure: only a pure two-trainer bout (two living non-wild, non-npc trainers, no living
    // wilds, not Battle Royale or explore mode) builds the clock. Each knockout resets it in ko(). No RNG draws.
    stepStalemate(dt) {
      let tr = 0,
        wild = 0;
      for (const p of this.players.values()) {
        if (p.dead) continue;
        if (p.wild) wild++;
        else if (!p.npc) tr++;
      }
      if (tr !== 2 || wild > 0 || this.mode === 'br' || this.quiet) {
        this.staleT = 0;
        this.staleN = 0;
        return;
      }
      this.staleT = (this.staleT || 0) + dt;
      const past = this.staleT - STALEMATE.start;
      const n = past >= 0 ? Math.min(STALEMATE.maxStacks, 1 + Math.floor(past / STALEMATE.step)) : 0;
      if (n > 0 && !(this.staleN > 0)) this.fx.push({ k: 'feed', s: 'Stalemate pressure! Attacks sharpen and healing slows.' });
      this.staleN = n;
    }
    // True while a stalemate clock is running in a two-trainer bout with no living wild (used by the bot hunt rule).
    boutPressure() {
      if (this.mode === 'br' || this.quiet) return false;
      let tr = 0,
        wild = 0;
      for (const p of this.players.values()) {
        if (p.dead) continue;
        if (p.wild) wild++;
        else if (!p.npc) tr++;
      }
      return tr === 2 && wild === 0;
    }
    stepAreas(dt) {
      this.stepStalemate(dt);
      this.strikes = this.strikes.filter(s => {
        if ((s.t -= dt) > 0) return true;
        const a = this.players.get(s.o),
          m = this.d.moves[s.mv];
        if (a && !a.dead && m) {
          const locked = !!a.duel;
          for (const q of this.players.values()) {
            if (q === a || q.dead || !this.duelOkay(a, q) || Math.hypot(q.x - s.x, q.y - s.y) >= s.r + q.r) continue;
            // BR-FUN-FS: boss slams resolve with their own per-hit cap (below the 35% cap) and no knockback or status rolls.
            if (s.boss) this.hit(a, q, m, { pw: s.pw, cap: s.cap, zone: 1 });
            else this.hit(a, q, m);
            if (locked && !a.duel) break;
          }
        }
        this.fx.push({ k: 'boom', x: Math.round(s.x), y: Math.round(s.y), r: Math.round(s.r), t: m?.t, mv: s.mv });
        return false;
      });
      this.zones = this.zones.filter(z => {
        z.t -= dt;
        if ((z.tick -= dt) <= 0) {
          z.tick = 0.5;
          const a = this.players.get(z.o) || null,
            m = this.d.moves[z.mv];
          if (z.env === 'fire') {
            // BR-ENVCOMBAT: a fire patch burns everything inside except its owner, with no killer credit.
            // Duelists are ignored; the null source blocks credit in damage(); no RNG.
            const scale = Number.isFinite(z.envScale) ? z.envScale : 0;
            if (scale > 0) {
              for (const q of [...this.players.values()]) {
                if (q.dead || q.id === z.o || !this.duelOkay(a, q) || Math.hypot(q.x - z.x, q.y - z.y) > z.r + q.r * 0.5) continue;
                if (!q.status) this.applyStatus(q, 'burn', null);
                this.damage(q, (q.mh || 0) * scale, null);
              }
            }
          } else if (z.env !== 'ice' && a && !a.dead) {
            const locked = !!a.duel;
            for (const q of this.players.values()) {
              if (q === a || q.dead || !this.duelOkay(a, q) || Math.hypot(q.x - z.x, q.y - z.y) > z.r + q.r * 0.5) continue;
              this.hit(a, q, m, { pw: m.p ? m.p * 0.35 : 20, cap: 0.08, zone: 1 });
              if (locked && !a.duel) break; // duel finished on this tick's hit
              if (!this.players.has(q.id)) continue; // winDuel removed the wild: skip trailing status/stage on the caught mon
              if (z.mv === 'toxic-spikes' || z.mv === 'toxic-debris') this.applyStatus(q, 'poison', a);
              if (z.mv === 'sticky-web' && q.st[4] > -2) this.stage(q, 4, -1, true, a);
            }
          }
        }
        return z.t > 0;
      });
    }
    // Battle Royale: the safe circle waits, then shrinks toward a random smaller circle inside it; outside hurts more each phase.
    initZone() {
      const [x, y] = this.world.regionCenter((this.rand() * REGIONS.length) | 0);
      this.zone = { x, y, r: 4200, ph: 0, wait: 40, shrink: 0 };
      this.nextZone();
    }
    nextZone() {
      const z = this.zone,
        tr = Math.max(160, z.r * 0.6),
        a = this.rand() * Math.PI * 2,
        d = this.rand() * (z.r - tr);
      z.tx = clamp(z.x + Math.cos(a) * d, tr, WORLD - tr);
      z.ty = clamp(z.y + Math.sin(a) * d, tr, WORLD - tr);
      z.tr = tr;
    }
    stepZone(dt) {
      const z = this.zone;
      if (this.over > 0) {
        if ((this.over -= dt) <= 0) this.newRound();
        return;
      }
      if (z.shrink > 0) {
        const k = Math.min(1, dt / z.shrink);
        z.x += (z.tx - z.x) * k;
        z.y += (z.ty - z.y) * k;
        z.r += (z.tr - z.r) * k;
        if ((z.shrink -= dt) <= 0) {
          z.ph++;
          z.wait = 30;
          if (z.r > 161) this.nextZone();
        }
      } else if ((z.wait -= dt) <= 0 && z.r > 161) {
        z.shrink = 18;
        this.fx.push({ k: 'feed', s: 'The zone is closing in!' });
      }
      const hurt = 0.02 + 0.015 * z.ph;
      for (const p of this.players.values()) if (!p.dead && Math.hypot(p.x - z.x, p.y - z.y) > z.r) this.damage(p, p.mh * hurt * dt, 0);
      const all = this.trainers(),
        alive = all.filter(p => !p.dead);
      if (all.length >= 2 && alive.length <= 1) {
        this.over = 8;
        const w = alive[0];
        if (w) w.place = 1;
        this.fx.push({ k: 'win', id: w?.id ?? 0, s: w ? `${w.name} wins the Battle Royale!` : 'Nobody survived!' });
      }
    }
    newRound() {
      this.round++;
      this.over = 0;
      for (const p of this.players.values()) if (p.duel) p.duel = null; // BR reset: no duel survives a new round
      for (const p of [...this.players.values()]) if (p.wild) this.players.delete(p.id);
      this.proj = [];
      this.zones = [];
      this.strikes = [];
      this.field = null;
      this.initZone();
      const ts = this.trainers();
      for (const p of ts) if (!p.bot) this.reset(p, p.pref);
      for (const p of ts) if (p.bot) this.spawnTiered(p);
      this.fx.push({ k: 'feed', s: `Round ${this.round} begins!` });
    }
    atkMul(a, phys) {
      const A = a.A,
        I = this.held(a);
      if (!phys) return (A.spa || 1) * (I.spa || 1) * (A.solar && this.weatherTypeAt(a) === 'fire' ? 1.5 : 1);
      return (A.atk || 1) * (I.atk || 1) * (A.guts && a.status ? 1.5 : 1);
    }
    defMul(q, phys) {
      const A = q.A,
        I = this.held(q),
        evio = I.evio && this.d.species[q.sp].evo?.length ? 1.5 : 1;
      return (A.def || 1) * evio * (phys ? (A.furCoat ? 2 : 1) * (A.marvel && q.status ? 1.5 : 1) : (A.iceScales ? 2 : 1) * (I.spd || 1));
    }
    // BR-PERSONALITY: returns p's trait when it is a known TRAITS id, else null. Pure read, no RNG.
    // Fails closed on missing entities, non-string/unknown traits and Object.prototype names (toString, __proto__, constructor).
    persona(p) {
      const t = p?.tr;
      return typeof t === 'string' && TRAIT_LIST.includes(t) ? t : null;
    }
    powMul(a, m, type, o, eff) {
      const A = a.A,
        I = this.held(a),
        pw = o.pw || m.p || 50,
        low = a.hp / a.mh;
      // BR-6: field weather boosts or weakens move types for every attacker on the field (no personal aura).
      let k = (A.power || 1) * (I.power || 1) * this.fieldMul(type);
      if (BIOMES[this.biomeAt(a.x, a.y)].types.includes(type)) k *= 1.3;
      k *= SKY_BOOST[this.skyAt(a.x, a.y)]?.[type] || 1;
      k *= CLIMATE_BOOST[this.climateAt(a.x, a.y)]?.[type] || 1;
      if ((type === 'ghost' || type === 'dark') && this.isNight()) k *= 1.2;
      // BR-WORLDEVENTS: meteor shower boosts rock/dragon attackers inside the event region (exactly 1 while idle).
      k *= this.eventBoost(a, type);
      if (I.expert && eff > 1) k *= I.expert;
      if (A.pinch === type && low < 1 / 3) k *= 1.5;
      if (A.pinchAll && low < 0.5) k *= 1.3;
      if (A.defeatist && low < 0.5) k *= 0.6;
      if (A.boost?.[0] === type) k *= A.boost[1];
      if (A.technician && pw <= 60) k *= 1.5;
      if (A.sheerForce && (m.ail !== 'none' || m.sc.length || m.fl)) k *= 1.3;
      if (A.ironFist && m.st === 'punch' && m.k === 'melee') k *= 1.2;
      if (A.strongJaw && m.st === 'bite' && m.k === 'melee') k *= 1.5;
      if (A.sharpness && m.st === 'claw' && m.k === 'melee') k *= 1.5;
      if (A.toughClaws && o.contact) k *= 1.3;
      if (o.contact && o.q) k *= clamp((a.kg / o.q.kg) ** 0.08, 0.85, 1.25);
      if (A.megaLauncher && m.k === 'beam') k *= 1.5;
      if (A.reckless && m.dr < 0) k *= 1.2;
      if (A.ate && m.t === 'normal' && !o.stabTypes) k *= 1.2;
      if (A.tintedLens && eff < 1) k *= 2;
      if (a.ffire && type === 'fire') k *= 1.5;
      if (this.isSignature(a, m)) k *= SIGNATURE.power;
      // BR-PERSONALITY: aggressive boosts own outgoing damage; partner assist shots carry o.stabTypes, so the owner's trait skips them.
      if (this.persona(a) === 'aggressive' && !o.stabTypes) k *= 1.08;
      // BR-FRIENDSHIP: a friendly-or-better attacker deals bonus damage on own attacks; partner assist shots (o.stabTypes) skip it.
      if (!o.stabTypes && clampBond(a.bd ?? 0) >= BOND.friendly) k *= BOND.dmgBonus;
      // BR-FUN-FS: a drenched target shrugs off later water moves until it dries; stalemate pressure sharpens every attack.
      if (type === 'water' && o.q?.wet > 0) k *= WATER.logged;
      if (this.staleN > 0) k *= 1 + STALEMATE.ramp * Math.min(STALEMATE.maxStacks, this.staleN);
      return k;
    }
    takeMul(q, a, type, eff, o) {
      const A = a.A.moldBreaker ? {} : q.A;
      let k = 1;
      if (A.resist?.includes(type)) k *= 0.5;
      if (A.multiscale && q.hp >= q.mh) k *= 0.5;
      if (A.filter && eff > 1) k *= 0.75;
      if (A.fluffy) k *= (o.contact ? 0.5 : 1) * (type === 'fire' ? 2 : 1);
      if ((q.A?.drySkin || q.ab === 'dry-skin') && type === 'fire') k *= 1.25;
      // BR-6: Misty Terrain shields grounded defenders from Dragon moves.
      if (this.grounded(q)) k *= weatherTakenMul(this.fieldKind(), type);
      // BR-PERSONALITY: protective cuts incoming damage; it is a personality trait, not an ability, so a.A.moldBreaker does not suppress it.
      if (this.persona(q) === 'protective') k *= 0.92;
      return k;
    }
    // Combos reward setting up: soak then shock, exploit a disabled target, keep hitting the same foe.
    combo(a, q, type) {
      let k = 1,
        s = null;
      if (q.wet > 0 && type === 'electric') {
        k *= 1.5;
        s = 'Conducted!';
        q.wet = 0;
      } else if (q.wet > 0 && type === 'fire') {
        k *= 0.7;
        s = 'Steam!';
        q.wet = 0;
      } else if (q.status === 'leech-seed' && type === 'fire') {
        k *= 1.5;
        s = 'Ignite!';
      } else if (q.status === 'sleep' || q.status === 'freeze' || q.status === 'paralysis') {
        k *= 1.25;
        s = 'Exploit!';
      }
      const c = a.chain;
      if (c.id === q.id && this.time - c.t < 1.5) c.n++;
      else {
        c.id = q.id;
        c.n = 1;
      }
      c.t = this.time;
      k *= 1 + 0.05 * Math.min(c.n - 1, 5);
      if (s) this.fx.push({ k: 'txt', id: q.id, s });
      return k;
    }
    hit(a, q, m, o = {}) {
      if (!this.duelOkay(a, q)) return; // duel isolation: only mutual partners (or self) interact; no fx, no RNG draw
      if (q.dead) return;
      if (this.quiet && !q.wild && !q.npc) return this.fx.push({ k: 'txt', id: q.id, s: 'Explored!' });
      if (this.teamsOn && sameTeam(a, q)) return this.fx.push({ k: 'txt', id: q.id, s: 'Team!' });
      if (q.prot > 0) return;
      // BR-FUN-FS: under stalemate pressure a roll no longer negates incoming hits, so kiting loops cannot run out the clock.
      if (q.roll > 0 && !(this.staleN > 0)) return this.fx.push({ k: 'txt', id: q.id, s: 'Dodged!' });
      if (q.shield > 0 && !a.A.infiltrator) return this.fx.push({ k: 'txt', id: q.id, s: 'Protected!' });
      if (q.wild) {
        q.aggro = a.id;
        q.aggroT = 12;
      }
      q.lastHit = a.id;
      q.calm = 0;
      // Partner shots keep their own move type (o.stabTypes means the partner is the attacker, so the owner's ate ability does not apply).
      const type = o.stabTypes ? m.t : this.moveType(a, m),
        qA = a.A.moldBreaker ? {} : q.A,
        I = this.held(a);
      if (qA.immune?.includes(type)) return this.absorb(q, type, a);
      const aimed = !o.zone && m.k !== 'aoe' && m.k !== 'quake';
      if (this.rand() < (qA.dodge || 0) + (aimed ? this.sizeEvade(q) : 0)) return this.fx.push({ k: 'txt', id: q.id, s: 'Missed!' });
      if (m.c !== 'status' || o.pw) {
        const phys = m.c === 'physical',
          wasWet = q.wet > 0;
        // BR-ENVCOMBAT: an Electric hit on a target standing in water is boosted unless it is a chain hit (o.conduct).
        const conduct = type === 'electric' && !o.conduct && this.tile(q.x, q.y) === T.WATER;
        // Unaware (BR-SIGNATURE slice): attacker Unaware ignores the target's defensive stages; defender Unaware (already Mold-Breaker-suppressed in qA) ignores the attacker's offensive stages.
        const ai = phys ? 0 : 2,
          di = phys ? 1 : 3;
        let atk = a.stat[ai] * stageMul(qA.unaware ? 0 : a.st[ai]) * this.atkMul(a, phys);
        const def = q.stat[di] * stageMul(a.A.unaware ? 0 : q.st[di]) * this.defMul(q, phys);
        if (phys && a.status === 'burn' && !a.A.guts) atk /= 2;
        let eff = typeMul(this.d.types, type, q.types);
        if (eff === 0 && a.A.scrappy && (type === 'normal' || type === 'fighting')) eff = 1;
        if (qA.wonderGuard && eff <= 1) return this.fx.push({ k: 'dmg', id: q.id, x: Math.round(q.x), y: Math.round(q.y - q.r), v: 0, e: 0 });
        // BR-SIGNATURE: a species-line signature move adds one crit stage; same single crit draw as before.
        // BR-PERSONALITY: a bold attacker adds one crit stage while at or above half HP (capped at 3 with the other stages).
        // BR-FRIENDSHIP: a bonded-or-better attacker adds one crit stage, stacked with the other terms and capped at 3 by the same single crit draw.
        const sig = this.isSignature(a, m);
        const crit =
          !qA.noCrit &&
          this.rand() <
            CRIT[
              Math.min(
                3,
                (m.cr || 0) +
                  (sig ? SIGNATURE.crit : 0) +
                  (a.A.superLuck ? 1 : 0) +
                  (I.crit || 0) +
                  (this.persona(a) === 'bold' && a.hp >= a.mh * 0.5 ? 1 : 0) +
                  (clampBond(a.bd ?? 0) >= BOND.bonded ? BOND.critBonus : 0),
              )
            ];
        const prevN = a.chain && a.chain.id === q.id && this.time - a.chain.t < 1.5 ? a.chain.n : 0;
        const cap = o.cap || Math.max(0.35, hitCap(prevN, crit ? 1 : 0, this.staleN > 0));
        // Partner shots use the partner's own types for STAB and ignore the owner's Protean/Adaptability.
        const stabTypes = o.stabTypes || a.types,
          stab = stabTypes.includes(type) || (!o.stabTypes && a.A.protean) ? (!o.stabTypes && a.A.adaptability ? 2 : 1.5) : 1;
        const mul =
          stab *
          eff *
          (crit ? (a.A.sniper ? 2.25 : 1.5) : 1) *
          (0.85 + this.rand() * 0.15) *
          (a.temp?.k === 'gmax' ? 1.3 : 1) *
          this.powMul(a, m, type, { ...o, q }, eff) *
          this.takeMul(q, a, type, eff, o) *
          this.combo(a, q, type) *
          (conduct ? ENV.conduct.bonus : 1);
        // Per-hit cap keeps big level gaps from one-shotting: every fight lasts at least three hits.
        let dmg = eff === 0 ? 0 : Math.min(calcDamage(a.lvl, o.pw || m.p || 50, atk, def, mul), Math.ceil(q.mh * cap));
        if (dmg >= q.hp && q.hp >= q.mh) {
          if (qA.sturdy) {
            dmg = q.hp - 1;
            this.fx.push({ k: 'txt', id: q.id, s: `${this.abName(q)}!` });
          } else if (q.item === 'focus-sash') {
            dmg = q.hp - 1;
            q.item = null;
            this.fx.push({ k: 'txt', id: q.id, s: 'Focus Sash!' });
          }
        }
        this.fx.push({ k: 'dmg', id: q.id, by: a.id, x: Math.round(q.x), y: Math.round(q.y - q.r), v: dmg, e: eff, c: crit ? 1 : 0, cb: a.chain.n });
        q.flash = 0.15;
        // Final blow on the wild duel partner: winning the duel catches it instead of knocking it out. Nothing below runs.
        if (dmg >= q.hp && q.wild && q.duel?.id === a.id && a.duel?.id === q.id) {
          this.winDuel(a, q);
          return;
        }
        if (!o.zone && !q.A.anchor && dmg > 0) {
          const ang = Math.atan2(q.y - a.y, q.x - a.x),
            kb = (120 + (o.pw || m.p || 40) * 2) * clamp(4 / Math.sqrt(q.kg), 0.15, 1.5) * (phys ? 1.3 : 1);
          q.kx += Math.cos(ang) * kb;
          q.ky += Math.sin(ang) * kb;
        }
        if (type === 'water' && dmg > 0) q.wet = WATER.wet;
        if (conduct && dmg > 0) {
          q.wet = ENV.conduct.wet;
          // combo() already announced 'Conducted!' when the target was wet before this hit; don't repeat it.
          if (!(wasWet && type === 'electric')) this.fx.push({ k: 'txt', id: q.id, s: 'Conducted!' });
        }
        // BR-COOP-S2: damage dealt to an expedition foe counts toward contribution during this wave.
        if (q.expedition && dmg > 0 && !a.wild && typeof this.noteExpeditionDamage === 'function') this.noteExpeditionDamage(q, a, dmg);
        if (q.boss && !a.wild) (q.raid ??= {})[a.id] = (q.raid[a.id] || 0) + dmg;
        if (q.wild && q.duel && a.duel && String(q.duel.id) === String(a.id) && String(a.duel.id) === String(q.id)) {
          q.hp -= dmg;
          if (q.hp <= 0) {
            this.winDuel(a, q);
            return;
          }
        } else this.damage(q, dmg, a.id);
        if (wasWet && type === 'ice' && !q.dead && this.rand() < 0.35 && this.applyStatus(q, 'freeze', a)) this.fx.push({ k: 'txt', id: q.id, s: 'Frozen solid!' });
        if (m.dr > 0) a.hp = Math.min(a.mh, a.hp + (dmg * m.dr) / 100);
        if (I.bell) a.hp = Math.min(a.mh, a.hp + dmg * I.bell);
        if (m.dr < 0 && !a.A.rockHead && !a.A.magicGuard) this.damage(a, (-dmg * m.dr) / 100, q.id);
        if (I.recoil && !a.A.magicGuard && dmg > 0) this.damage(a, dmg * I.recoil, q.id);
        if (o.contact && !q.dead) this.contact(a, q);
        if (!q.dead && dmg > 0) this.reactHit(q, type, phys, a);
        if (a.A.stench && this.rand() < 0.1 && !q.A.noFlinch) q.stun = Math.max(q.stun, 0.4);
      }
      if (!q.dead && !a.dead && !o.zone) {
        if (m.c === 'status' && q.A.magicBounce && q !== a) {
          this.fx.push({ k: 'txt', id: q.id, s: 'Magic Bounce!' });
          this.effects(q, a, m);
        } else this.effects(a, q, m);
      }
    }
    absorb(q, type, by = null) {
      const how = q.A.absorb;
      if (how === 'heal') q.hp = Math.min(q.mh, q.hp + q.mh / 4);
      else if (how === 'fire') q.ffire = true;
      else if (ABSORB_STAT[how]) this.stage(q, ...ABSORB_STAT[how], false, by);
      this.fx.push({ k: 'txt', id: q.id, s: `${this.abName(q)}!` });
    }
    contact(a, q) {
      const A = q.A,
        I = this.held(q);
      if (A.contact && this.rand() * 100 < A.contact[1]) {
        const ail = A.contact[0] === 'spore' ? this.pick(['sleep', 'paralysis', 'poison']) : A.contact[0];
        if (this.applyStatus(a, ail, q)) this.fx.push({ k: 'txt', id: q.id, s: `${this.abName(q)}!` });
      }
      if (A.spiky && !a.A.magicGuard) this.damage(a, a.mh / 8, q.id);
      if (I.helmet && !a.A.magicGuard) this.damage(a, a.mh * I.helmet, q.id);
      if (A.gooey) this.stage(a, 4, -1, true, q);
      if (a.A.poisonTouch && this.rand() < 0.3) this.applyStatus(q, 'poison', a);
    }
    reactHit(q, type, phys, by = null) {
      const A = q.A;
      if (A.justified && type === 'dark') this.stage(q, 0, 1, false, by);
      if (A.rattled && ['bug', 'ghost', 'dark'].includes(type)) this.stage(q, 4, 1, false, by);
      if (A.stamina && q.st[1] < 4) this.stage(q, 1, 1, false, by);
      if (A.weakArmor && phys) {
        this.stage(q, 1, -1, false, by);
        this.stage(q, 4, 2, false, by);
      }
    }
    stage(p, i, ch, byOther = false, by = null) {
      // Duel isolation: a duelist's stages change only by itself or its partner, and a duelist changes no bystander.
      if (p.duel) {
        const partner = !!by && p.duel.id === by.id && by.duel?.id === p.id;
        if (by !== p && !partner) {
          if (by != null) return; // third party or stale ref
          if (byOther && ch < 0) return; // null actor: self-boost (Speed Boost/Defiant) allowed, external Intimidate blocked
        }
      } else if (by?.duel) return;
      if (byOther && ch < 0 && p.A.clearBody) return;
      if (p.A.simple) ch *= 2;
      if (p.A.contrary) ch = -ch;
      p.st[i] = clamp(p.st[i] + ch, -6, 6);
      p.stT = 0;
      this.fx.push({ k: 'stat', id: p.id, up: ch > 0 ? 1 : 0 });
      if (byOther && ch < 0 && !p.A.contrary) {
        if (p.A.defiant) this.stage(p, 0, 2, false, by);
        if (p.A.competitive) this.stage(p, 2, 2, false, by);
      }
    }
    applyStatus(q, ail, by) {
      // Duel isolation: a duelist only receives status from itself or its mutual partner, and a duelist cannot status bystanders.
      if ((q.duel || by?.duel) && !this.duelOkay(by, q)) return false;
      // BR-6: field terrain blocks statuses on grounded targets (Electric: sleep, Psychic: confusion, Misty: major statuses).
      if (this.grounded(q) && weatherBlocks(this.fieldKind(), ail)) return false;
      if (q.status || !AILMENT_TIME[ail] || q.A.noStatus?.includes(ail)) return false;
      q.status = ail;
      q.statusT = AILMENT_TIME[ail] * (q.A.shortStatus ? 0.5 : 1);
      q.statusBy = by?.id;
      if (q.A.synchronize && by && by !== q && ['burn', 'poison', 'paralysis'].includes(ail)) this.applyStatus(by, ail, q);
      return true;
    }
    effects(a, q, m) {
      if (!this.duelOkay(a, q)) return; // duel isolation: self and partner effects only, no RNG draw otherwise
      const serene = a.A.serene ? 2 : 1,
        guarded = m.c !== 'status' && q.A.shieldDust;
      const roll = c => this.rand() * 100 < c * serene;
      if (m.sc.length && roll(m.sp || 100)) {
        // PokeAPI doesn't say who a damaging move's drop hits; guaranteed drops on 100+ power (Close Combat, Overheat) hit the user.
        const selfDrop = (m.sp || 100) >= 100 && (m.p || 0) >= 100;
        for (const [stat, ch] of m.sc) {
          const i = STAT_KEY[stat];
          if (i === undefined) continue;
          const tgt = m.c === 'status' ? q : ch > 0 || selfDrop ? a : q;
          if (tgt !== a && guarded) continue;
          this.stage(tgt, i, ch, tgt !== a, a);
        }
      }
      if (q !== a && !guarded && m.ail !== 'none' && roll(m.ac || (m.c === 'status' ? 100 : 0))) this.applyStatus(q, m.ail, a);
      if (q !== a && !guarded && m.fl && !q.A.noFlinch && roll(m.fl)) q.stun = Math.max(q.stun, 0.4);
    }
    damage(p, amt, byId) {
      if (p.dead) return;
      // A duelist takes damage only from its duel partner or itself; third-party hits, DoTs and hazards are ignored.
      if (p.duel && byId !== p.id && String(byId) !== String(p.duel.id)) return;
      if (this.quiet && !p.wild && !p.npc) return; // explore mode: trainers do not lose HP at all
      const src = byId == null ? null : this.players.get(byId);
      // Duel isolation: a duelist only takes damage from itself or its mutual partner; environment and third parties are blocked,
      // and a duelist cannot hurt a non-partner.
      if ((p.duel || src?.duel) && !this.duelOkay(src, p)) return;
      if (this.teamsOn && src && src.id !== p.id && sameTeam(src, p)) return; // friendly fire, from any source
      // A lethal partner-sourced blow on a wild duelist wins the duel (catch) instead of a knockout (covers DoT ticks).
      if (p.hp - amt <= 0 && p.wild && src && src !== p && p.duel?.id === src.id && src.duel?.id === p.id) return this.winDuel(src, p);
      p.hp -= amt;
      if (p.hp <= 0) this.ko(p, src);
    }
    raidReward(boss) {
      const crew = Object.entries(boss.raid)
        .filter(([, d]) => d >= boss.mh * 0.05)
        .map(([id]) => this.players.get(+id))
        .filter(q => q && !q.dead);
      for (const q of crew) {
        this.gain(q, (boss.exp * 0.4) / crew.length);
        this.spawnOrb('rare-candy', q.x + 40, q.y);
        this.spawnOrb(this.pick(HELD_NAMES), q.x - 40, q.y);
        if (typeof this.giveEgg === 'function') this.giveEgg(q, 'raid');
        this.fx.push({ k: 'raid', id: q.id, sp: boss.sp });
      }
      if (crew.length) this.fx.push({ k: 'feed', s: `Raid cleared! ${crew.map(q => q.name).join(', ')} defeated ${this.spName(boss)}!`, boss: 1 });
    }
    dropExp(p, frac) {
      const total = p.exp * frac * (p.shiny ? 2 : 1) * (1 + 0.15 * Math.min(p.streak, 10));
      const n = clamp(Math.round(Math.sqrt(total) / 6), 4, 40);
      for (let i = 0; i < n; i++) {
        const a = this.rand() * Math.PI * 2,
          d = this.rand() * (p.r * 2 + 30);
        this.spawnOrb('x', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, total / n);
      }
    }
    ko(p, k) {
      // BR-FUN-FS: any trainer knockout restarts the stalemate clock.
      if (!p.wild && !p.npc) {
        this.staleT = 0;
        this.staleN = 0;
      }
      // Duel cleanup first: a knockout ends any duel and releases the wild without a catch, before killer stages/aftermath run.
      if (p.duel) this.endDuel(p, p.wild ? 'gone' : 'lost');
      const killer = k && k !== p ? k : null;
      if (killer) {
        killer.kills++;
        // BR-FRIENDSHIP: a non-wild killer builds bond on a KO of someone else; deterministic, includes bots, no RNG or fx.
        if (!killer.wild && p !== killer && typeof this.gainBond === 'function') this.gainBond(killer, BOND.koGain);
        if (!killer.wild) {
          killer.streak++;
          if (STREAK_TITLES[killer.streak]) this.fx.push({ k: 'feed', s: `${killer.name} is ${STREAK_TITLES[killer.streak]}! (${killer.streak} KOs)`, streak: killer.streak });
        }
        if (!killer.dead) {
          if (killer.A.moxie) this.stage(killer, 0, 1, false, killer);
          if (killer.A.moxieSpa) this.stage(killer, 2, 1, false, killer);
          if (killer.A.beastBoost) {
            const i = killer.stat.indexOf(Math.max(...killer.stat));
            this.stage(killer, i, 1, false, killer);
          }
          if (p.A.aftermath && !killer.A.magicGuard && Math.hypot(killer.x - p.x, killer.y - p.y) < p.r + killer.r + 60) this.damage(killer, killer.mh / 4, p.id);
        }
      }
      if (p.boss && p.raid) this.raidReward(p);
      this.fx.push({ k: 'ko', id: p.id, x: Math.round(p.x), y: Math.round(p.y), by: killer?.id ?? 0, sp: p.sp, b: p.boss ? 1 : 0, w: p.wild ? 1 : 0 });
      const label = this.label(p);
      const next = p.wild ? -1 : p.party.findIndex(m => !m.fainted);
      if (next < 0 && p.npc) return p.npc.kind === 'wanderer' ? this.wandererDefeated(p) : this.leaderDefeated(p);
      if (next >= 0) {
        // A healthy teammate steps in: the fainted one goes to the bench and the trainer stays in the fight.
        this.dropExp(p, 0.3);
        p.streak = 0;
        const cur = this.pack(p);
        cur.hp = 0;
        cur.fainted = true;
        this.load(p, p.party[next]);
        p.party[next] = cur;
        p.prot = 1.5;
        p.swapCd = 1.5;
        p.status = null;
        this.fx.push({ k: 'feed', s: killer ? `${this.label(killer)} KO'd ${label}` : `${label} fainted` }, { k: 'swap', id: p.id, s: `Go! ${this.spName(p)}!` });
        return;
      }
      p.dead = true;
      p.deadT = 0;
      p.hp = 0;
      p.killer = killer ? this.label(killer) : null;
      p.killerId = killer?.id ?? 0;
      this.dropExp(p, p.boss ? 1.5 : p.wild ? 0.5 : 0.6);
      if (this.mode === 'br' && !p.wild) p.place = this.trainers().filter(q => !q.dead).length + 1;
      if (!p.wild || p.boss || (killer && !killer.bot)) {
        this.fx.push({ k: 'feed', s: p.killer ? `${p.killer} KO'd ${label}` : `${label} fainted` });
      }
      // BR-COOP: report expedition foes to the active expedition after the normal KO bookkeeping.
      if (p.expedition && typeof this.expeditionFoeDefeated === 'function') this.expeditionFoeDefeated(p, killer);
      // BR-BASES-S2: report camp defense wave foes to the active defense.
      if (p.defense && typeof this.defenseFoeDefeated === 'function') this.defenseFoeDefeated(p, killer);
      // BR-SOCIAL: Team Challenge KOs are credited to the killer's team.
      if (this.tc && killer && typeof this.scoreTeamChallenge === 'function') this.scoreTeamChallenge(killer);
    }
  };
}
