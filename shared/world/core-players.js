// WorldCorePlayers: player join, bot add and remove helpers, mixed into World by sim.js.
import { BOT_NAMES } from './util.js';
import { BOT_TIERS, pickTeam } from '../rules.js';

/**
 * Player add/bot/remove helpers for the World chain.
 * @param {new (...args: any[]) => any} Base
 */
export function WorldCorePlayers(Base) {
  return class extends Base {
    addPlayer(name, sp, o = {}) {
      const p = { id: this.nid++, name, bot: !!(o.bot || o.wild || o.npc), wild: !!o.wild, boss: !!o.boss, kills: 0, pref: sp, opts: o.opts || {}, npc: o.npc || null };
      if (this.teamsOn && !o.wild && !o.npc) p.team = o.team || pickTeam(this.players.values());
      p.tier = p.bot && !p.wild && !p.npc ? (BOT_TIERS[o.tier] ? o.tier : this.botTier) : null;
      this.players.set(p.id, p);
      this.reset(p, sp, o.lvl || 5, o.at || (p.bot ? [0, 0] : null));
      // BR-EGGS-S3: restore a client-persisted egg pouch (sanitized server-side) for human players on join.
      if (p.opts?.eggs && !p.bot && !p.wild && !p.npc && typeof this.restoreEggs === 'function') this.restoreEggs(p, p.opts.eggs);
      return p;
    }
    addBots(n) {
      for (let i = 0; i < n; i++) this.spawnTiered(this.addPlayer(this.pick(BOT_NAMES), this.pick(this.starters), { bot: true }));
    }
    removePlayer(id) {
      const p = this.players.get(id);
      if (p?.duel) this.endDuel(p, 'gone');
      this.players.delete(id);
    }
  };
}
