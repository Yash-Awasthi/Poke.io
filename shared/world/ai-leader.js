// WorldAiLeader: league leader methods, mixed into World by sim.js.
import { HELD_NAMES, REGIONS, TILE, clamp } from './util.js';
import { climateById } from '../climates.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldAiLeader(Base) {
  return class extends Base {
    // ---- Leagues: gym leaders, Elite Four and champions as real-time boss trainers ----
    rootOf(sp) {
      let s = sp;
      while (this.d.species[s].from && this.d.species[this.d.species[s].from]) s = this.d.species[s].from;
      return s;
    }
    leaderInfo(L) {
      const n = L.npc;
      if (n.kind === 'gym') return { name: n.name, type: n.type, ace: n.ace, title: n.badge };
      const [name, type, ace] = n.members[n.stage];
      return { name, type, ace, title: n.league };
    }
    spawnLeaders() {
      for (const t of this.towns) {
        const reg = REGIONS[t.region],
          spots = [...t.gyms.map(gi => ['gym', gi]), ...(t.league ? [['league', 0]] : [])];
        spots.forEach(([kind, gi], k) => {
          const g = reg.gyms[gi],
            npc =
              kind === 'gym'
                ? { kind, region: t.region, idx: gi, name: g[0], type: g[1], badge: g[2], ace: g[4] }
                : { kind, region: t.region, idx: 0, stage: 0, members: reg.league.members, league: reg.league.n };
          const L = this.addPlayer(kind === 'gym' ? g[0] : reg.league.n, this.starters[0], { npc });
          L.home = [t.x + (k - (spots.length - 1) / 2) * 90, t.y + TILE * 2.5];
          this.idle(L, 0);
        });
      }
    }
    idle(L, cool) {
      L.npc.stage = 0;
      const { name, ace } = this.leaderInfo(L),
        sp = this.d.species[ace] ? ace : this.starters[0];
      this.place(L, this.rootOf(sp), sp, 30, ...L.home);
      Object.assign(L, { name: L.npc.kind === 'gym' ? name : L.npc.league, dormant: true, cool, prot: 1e9, challenger: 0, party: [], dead: false, face: Math.PI / 2 });
    }
    challenge(p, id, badges) {
      const L = this.players.get(id);
      if (L?.npc?.kind === 'wanderer') return this.wandererChallenge(L, p);
      if (!L?.npc || !L.dormant || L.cool > 0 || p.dead || p.wild || p.duel || Math.hypot(L.x - p.x, L.y - p.y) > 340) return;
      const need = Math.min(8, REGIONS[L.npc.region].gyms.length);
      if (L.npc.kind === 'league' && (badges | 0) < need) return this.fx.push({ k: 'txt', id: L.id, s: `Come back with ${need} ${REGIONS[L.npc.region].n} badges!` });
      L.npc.stage = 0;
      this.wake(L, p);
    }
    wake(L, ch) {
      const { name, type, ace } = this.leaderInfo(L),
        league = L.npc.kind === 'league';
      const lvl = clamp(ch.lvl + 2 + (league ? 3 + L.npc.stage : L.npc.idx >> 1), 5, 100);
      const stage = clamp(this.depthOf(ch.sp) + (league || L.npc.idx >= 5 ? 1 : 0), 0, 2);
      // BR-CLIMATE-S3: leaders prefer Pokemon matching both their gym type and the climate around their home town.
      const cid = this.climateAt(L.home[0], L.home[1]),
        ctypes = climateById(cid)?.types || [],
        typeOk = b => this.typed(b, [type], L.npc.region),
        climateOk = ctypes.length ? b => this.typed(b, ctypes, L.npc.region) : null,
        pools = [];
      if (climateOk)
        pools.push(
          b => typeOk(b) && climateOk(b) && this.inGen(b, L.npc.region),
          b => typeOk(b) && climateOk(b),
        );
      pools.push(b => typeOk(b) && this.inGen(b, L.npc.region), typeOk);
      const picks = [0, 1].map(() => this.lineAt(stage, ...pools).sp);
      const team = [...picks, this.d.species[ace] ? ace : picks[0]].map((sp, i) => {
        this.place(L, this.rootOf(sp), sp, lvl + (i === 2 ? 2 : 0), ...L.home);
        return this.pack(L);
      });
      this.load(L, team[0]);
      Object.assign(L, { party: team.slice(1), name, dormant: false, prot: 0, challenger: ch.id, aggro: ch.id, aggroT: 1e9, chT: 150, dead: false });
      L.hp = L.mh;
      this.fx.push({ k: 'challenge', id: ch.id, s: `${name} wants to battle! (${type.toUpperCase()})` }, { k: 'feed', s: `${ch.name} challenged ${name}!` });
    }
    stepLeader(L, dt) {
      if (L.dormant) {
        L.cool -= dt;
        L.vx = L.vy = 0;
        L.hp = L.mh;
        [L.x, L.y] = L.home;
        return true;
      }
      const ch = this.players.get(L.challenger);
      if (!ch || ch.dead || (L.chT -= dt) <= 0 || Math.hypot(ch.x - L.home[0], ch.y - L.home[1]) > 1400) {
        this.fx.push({ k: 'feed', s: `${L.name} won! ${ch?.name || 'The challenger'} must train harder.` });
        this.idle(L, 5);
        return true;
      }
      return false;
    }
    thinkLeader(L) {
      const ch = this.players.get(L.challenger);
      if (!ch) return;
      if (Math.hypot(L.x - L.home[0], L.y - L.home[1]) > 600) return this.steer(L, L.home[0] - L.x, L.home[1] - L.y);
      if (ch.duel) {
        L.ix = 0;
        L.iy = 0;
        return;
      }
      if (L.party.length && L.hp < L.mh * 0.25 && L.swapCd <= 0) {
        const i = L.party.findIndex(m => !m.fainted);
        if (i >= 0) return this.swapTo(L, i);
      }
      this.fight(L, ch, Math.hypot(ch.x - L.x, ch.y - L.y));
    }
    leaderDefeated(L) {
      const ch = this.players.get(L.challenger),
        n = L.npc,
        reg = REGIONS[n.region],
        info = this.leaderInfo(L);
      const reward = big => {
        if (!ch || ch.dead) return;
        this.gain(ch, this.lvlChunk(ch) * (big ? 40 : 16));
        this.spawnOrb('rare-candy', ch.x + 40, ch.y);
        this.spawnOrb(this.pick(HELD_NAMES), ch.x - 40, ch.y);
        ch.hp = Math.min(ch.mh, ch.hp + ch.mh * 0.4);
      };
      this.fx.push({ k: 'ko', id: L.id, x: Math.round(L.x), y: Math.round(L.y), by: ch?.id ?? 0, sp: L.sp, b: 0, w: 0 });
      if (n.kind === 'gym') {
        reward(false);
        if (ch)
          this.fx.push(
            { k: 'badge', id: ch.id, region: n.region, idx: n.idx, kind: 'gym', s: `You defeated ${info.name} and earned the ${n.badge}!` },
            { k: 'feed', s: `${ch.name} earned the ${n.badge} from ${info.name}!`, boss: 1 },
          );
        return this.idle(L, 20);
      }
      if (++n.stage < n.members.length && ch && !ch.dead) {
        reward(false);
        this.fx.push({ k: 'feed', s: `${ch.name} defeated ${info.name}! ${n.members[n.stage][0]} steps up!`, boss: 1 });
        return this.wake(L, ch);
      }
      reward(true);
      if (ch)
        this.fx.push(
          { k: 'badge', id: ch.id, region: n.region, kind: 'champion', s: `${ch.name} conquered the ${reg.league.n}!` },
          { k: 'win', id: ch.id, s: `${ch.name} is the ${reg.league.n} Champion!` },
        );
      this.idle(L, 30);
    }
  };
}
