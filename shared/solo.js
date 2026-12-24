// The single-player game: the shared World plus a levelling curve that is quick early and slow late, rivals that keep
// pace with the player, and elemental buffs and debuffs. World itself forbids overrides inside its own chain.
import { World, WORLD, TILE } from './sim.js';
import { EndlessMap } from './endless.js';
import { HELD } from './items.js';
import { ELEMENTS, addElement, ageElements, elementAmount } from './elements.js';

export const SOLO = Object.freeze({
  // [below this level, EXP multiplier]
  exp: Object.freeze([
    [12, 1.5],
    [20, 1],
    [30, 0.65],
    [45, 0.4],
    [101, 0.25],
  ]),
  // Orbs lying around the map; orbs dropped by a knocked-out foe keep their full value.
  groundOrb: 0.3,
  rivalLead: 4,
  safeLevel: 8,
  bullyGap: 3,
  levelHeal: 0.25,
  keepLevel: 0.6,
  respawnGuard: 6,
});

export const soloExp = lvl => SOLO.exp.find(([below]) => lvl < below)?.[1] ?? 0.25;

const isHuman = p => !!p && !p.bot && !p.wild && !p.npc && !p.boss;

// Tied to the land they happened in, so they do not travel with the player.
const STAYS = new Set('id x y hx hy trail duel race raceCd fish contest bracket camp disc town townT aggro aggroT lastHit killer killerId chain statusBy expedition npc bump eggTrack'.split(' '));

export class SoloWorld extends World {
  grazing = false;
  /** @param {any} data @param {any} [opts] World options plus `land: { base, sx, sy }` for a land of the endless world. */
  constructor(data, opts = {}) {
    super(data, opts);
    const { base = this.seed, sx = 0, sy = 0 } = opts.land || {};
    if (this.mode !== 'br') this.world = new EndlessMap(base, sx, sy, { features: opts.mapFeatures !== false });
  }
  // The base clamp stops everyone short of the edge; the player may walk over it, and Offline moves them on.
  moveBy(p, mx, my) {
    const edge = TILE * 4;
    const inside = v => v > edge && v < WORLD - edge;
    if (!this.world.endless || !isHuman(p) || (inside(p.x) && inside(p.y))) return super.moveBy(p, mx, my);
    const e = Math.min(p.r * 0.5, 20),
      stuck = this.solid(p, p.x, p.y);
    if (stuck || !this.solid(p, p.x + mx + Math.sign(mx) * e, p.y)) p.x += mx;
    if (stuck || !this.solid(p, p.x, p.y + my + Math.sign(my) * e)) p.y += my;
  }
  /** Add a player who walked in from another land, with everything they carry. */
  arrive(from, x, y, local = null) {
    const p = this.addPlayer(from.name, from.pref, { opts: from.opts, at: [x, y] });
    for (const k of Object.keys(from)) if (!STAYS.has(k)) p[k] = from[k];
    Object.assign(p, local || {}, { x, y });
    p.prot = Math.max(p.prot, 2);
    return p;
  }
  /** What a player leaves behind in this land, for when they come back. */
  localOf(p) {
    return { camp: p.camp, disc: p.disc };
  }
  /** Nearest held item on the ground within reach, or null. */
  heldNear(p, reach = 90) {
    let best = null,
      bd = reach;
    for (const o of this.orbsNear(p.x, p.y, reach)) {
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (HELD[o.k] && d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }
  swapHeld(p) {
    const o = p && !p.dead ? this.heldNear(p) : null;
    if (!o) return false;
    const old = p.item;
    this.removeOrb(o);
    p.item = o.k;
    if (old) this.spawnOrb(old, o.x, o.y);
    this.fx.push({ k: 'pick', id: p.id, it: o.k }, { k: 'txt', id: p.id, by: p.id, s: HELD[o.k].n });
    return true;
  }
  topHumanLevel() {
    let top = 0;
    for (const p of this.players.values()) if (isHuman(p)) top = Math.max(top, p.lvl);
    return top;
  }
  gain(p, amt) {
    if (p.bot && !p.npc) {
      const top = this.topHumanLevel();
      if (top && p.lvl >= top + SOLO.rivalLead) return;
    }
    if (!isHuman(p)) return super.gain(p, amt);
    const before = p.lvl;
    super.gain(p, amt * soloExp(p.lvl) * (this.grazing ? SOLO.groundOrb : 1));
    if (p.lvl > before && !p.dead) p.hp = Math.min(p.mh, p.hp + p.mh * SOLO.levelHeal);
  }
  handsFull(p, o) {
    return isHuman(p) && !!p.item && !!HELD[o.k];
  }
  pickup(p, o) {
    // With full hands an item stays on the ground: swapping on touch dropped the old one at the feet and looped.
    if (this.handsFull(p, o)) return;
    this.grazing = o.k === 'e' || o.k === 'poke-ball';
    try {
      return super.pickup(p, o);
    } finally {
      this.grazing = false;
    }
  }
  // A knockout costs part of the level instead of all of it.
  respawn(p, sp, opts) {
    const was = p?.lvl ?? 0,
      wasDead = !!p?.dead;
    super.respawn(p, sp, opts);
    if (!wasDead || p.dead || !isHuman(p)) return;
    p.el = null;
    const keep = Math.floor(was * SOLO.keepLevel);
    if (keep > p.lvl) super.gain(p, this.expAt(p.sp, keep) - p.exp);
    p.hp = p.mh;
    p.prot = Math.max(p.prot, SOLO.respawnGuard);
  }
  // Read by the bot brain: true when this bot should not start a fight with that trainer.
  leavesAlone(bot, q) {
    return isHuman(q) && (q.lvl < SOLO.safeLevel || bot.lvl > q.lvl + SOLO.bullyGap);
  }
  swapTo(p, i) {
    const ok = super.swapTo(p, i);
    if (ok) p.el = null;
    return ok;
  }
  reactHit(q, type, phys, by = null) {
    super.reactHit(q, type, phys, by);
    if (!by || by === q || !ELEMENTS[type]) return;
    const got = addElement(q, type, 'debuff', by.id);
    if (got === 'new') this.fx.push({ k: 'txt', id: q.id, by: by.id, et: type, s: `${ELEMENTS[type].debuffName}!` });
    else if (got === 'clear') this.fx.push({ k: 'txt', id: q.id, by: by.id, s: 'Cleared!' });
    if (by.types?.includes(type) && addElement(by, type, 'buff', by.id) === 'new') this.fx.push({ k: 'txt', id: by.id, by: by.id, et: type, s: `${ELEMENTS[type].buffName}!` });
  }
  powMul(a, m, type, o, eff, tr = null) {
    const k = super.powMul(a, m, type, o, eff, tr);
    return a.el ? k * (1 + elementAmount(a, 'power')) * (1 - elementAmount(a, 'weaken')) : k;
  }
  takeMul(q, a, type, eff, o, tr = null) {
    const k = super.takeMul(q, a, type, eff, o, tr);
    return q.el ? k * (1 - elementAmount(q, 'guard')) * (1 + elementAmount(q, 'expose')) : k;
  }
  speedMul(p) {
    const k = super.speedMul(p);
    return p.el ? k * (1 + elementAmount(p, 'haste')) * (1 - elementAmount(p, 'slow')) : k;
  }
  tick(dt) {
    super.tick(dt);
    for (const p of this.players.values()) {
      if (!p.el) continue;
      if (p.dead) {
        p.el = null;
        continue;
      }
      const heal = elementAmount(p, 'regen');
      if (heal) p.hp = Math.min(p.mh, p.hp + p.mh * heal * dt);
      const by = p.el.d?.by ?? 0,
        leech = elementAmount(p, 'leech'),
        loss = p.mh * (elementAmount(p, 'dot') + leech) * dt;
      ageElements(p, dt);
      if (!loss || p.A?.magicGuard) continue;
      this.damage(p, loss, by);
      const src = leech ? this.players.get(by) : null;
      if (src && !src.dead) src.hp = Math.min(src.mh, src.hp + loss);
    }
  }
  snapshot(...args) {
    const snap = super.snapshot(...args);
    if (Array.isArray(snap?.p))
      for (const r of snap.p) {
        const el = this.players.get(r.id)?.el;
        if (el) r.el = { b: el.b ? [el.b.k, el.b.n] : null, d: el.d ? [el.d.k, el.d.n] : null };
      }
    return snap;
  }
}
