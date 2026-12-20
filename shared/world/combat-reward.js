// WorldCombatReward: raid rewards, exp drops and knockout bookkeeping.
import { HELD_NAMES, STREAK_TITLES, clamp } from './util.js';
import { BOND } from '../friendship.js';
import { busEmit } from '../event-bus.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCombatReward(Base) {
  return class extends Base {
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
        const a = this.roll('drop', 'award', 'combat-reward') * Math.PI * 2,
          d = this.roll('award', 'award', 'combat-reward') * (p.r * 2 + 30);
        this.spawnOrb('x', p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, total / n);
      }
    }
    ko(p, k) {
      const res = busEmit(this, 'ko', { id: p.id, by: k && k !== p ? k.id : 0, wild: !!p.wild, boss: !!p.boss, sp: p.sp });
      if (res.vetoed) return;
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
        if (!killer.wild && p !== killer && typeof this.gainBond === 'function') {
          const bres = busEmit(this, 'bondGain', { id: killer.id, v: BOND.koGain, by: killer.id, reason: 'ko' });
          if (!bres.vetoed) {
            const v = bres.payload?.v;
            this.gainBond(killer, typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : BOND.koGain);
          }
        }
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
        this.fx.push({ k: 'feed', s: killer ? `${this.label(killer)} KO'd ${label}` : `${label} fainted` }, { k: 'swap', id: p.id, slot: next, s: `Go! ${this.spName(p)}!` });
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
