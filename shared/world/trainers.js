// WorldTrainers: travelling NPC trainers mixed into World above WorldEvents (BR-NPCTRAINERS, item 20).
// Opt-in via new World(data, { trainers: true }); when off nothing spawns, ticks or draws. Wanderers follow
// seeded town routes, fight nearby wilds through the real combat path, telegraph then challenge humans, and
// reward first wins with EXP/orbs. Travel and telegraphs draw zero main-RNG values; only spawn (8 per
// addPlayer) and challenge parties (place/autoUpgrade) touch the stream, like leaders.
import { TIER_PAD, WANDER, WANDERERS, WANDER_FEED, hash32, wandererDwell, wandererRoute, wandererSlot } from '../trainers.js';
import { climateById } from '../climates.js';
import { HELD_NAMES, REGIONS, T, TILE, WORLD, clamp } from './util.js';

const rx = (v, lo, hi) => clamp(Math.round(v), lo, hi);
const inWorld = (x, y) => x >= TILE * 3 && y >= TILE * 3 && x <= WORLD - TILE * 3 && y <= WORLD - TILE * 3;

export function WorldTrainers(Base) {
  return class extends Base {
    wandererWalkable(x, y) {
      return inWorld(x, y) && !this.solid(null, x, y) && this.tile(x, y) !== T.LAVA;
    }
    wandererTownSpot(town) {
      const bx = clamp(town.x + TILE * 3, TILE * 3, WORLD - TILE * 3),
        by = clamp(town.y + TILE * 3, TILE * 3, WORLD - TILE * 3);
      if (this.wandererWalkable(bx, by)) return [rx(bx, TILE * 3, WORLD - TILE * 3), rx(by, TILE * 3, WORLD - TILE * 3)];
      for (const [dx, dy] of [
        [TILE, 0],
        [-TILE, 0],
        [0, TILE],
        [0, -TILE],
        [TILE, TILE],
        [-TILE, TILE],
        [TILE, -TILE],
        [-TILE, -TILE],
      ]) {
        const x = clamp(bx + dx, TILE * 3, WORLD - TILE * 3),
          y = clamp(by + dy, TILE * 3, WORLD - TILE * 3);
        if (this.wandererWalkable(x, y)) return [rx(x, TILE * 3, WORLD - TILE * 3), rx(y, TILE * 3, WORLD - TILE * 3)];
      }
      return [rx(bx, TILE * 3, WORLD - TILE * 3), rx(by, TILE * 3, WORLD - TILE * 3)];
    }
    wandererNearestTown(x, y) {
      let best = null,
        bd = Infinity;
      for (const t of this.towns || []) {
        const d = Math.hypot(t.x - x, t.y - y);
        if (d < bd || (d === bd && best && t.id < best.id)) {
          bd = d;
          best = t;
        }
      }
      return best;
    }
    wandererSpot(anchor, region, idx) {
      const h = hash32(this.seed, 'wspawn', region | 0, idx | 0);
      const ang = ((h % 360) * Math.PI) / 180;
      const dist = WANDER.spawnMin + ((h >>> 9) % Math.max(1, WANDER.spawnMax - WANDER.spawnMin + 1));
      for (let ring = 0; ring <= 8; ring++) {
        for (let k = 0; k < 8; k++) {
          const a = ang + (k * Math.PI) / 4;
          const x = clamp(anchor.x + Math.cos(a) * (dist + (ring * TILE) / 2), TILE * 3, WORLD - TILE * 3),
            y = clamp(anchor.y + Math.sin(a) * (dist + (ring * TILE) / 2), TILE * 3, WORLD - TILE * 3);
          if (this.wandererWalkable(x, y)) return [rx(x, TILE * 3, WORLD - TILE * 3), rx(y, TILE * 3, WORLD - TILE * 3)];
        }
      }
      const town = this.wandererNearestTown(anchor.x, anchor.y);
      return town ? this.wandererTownSpot(town) : [rx(anchor.x, TILE * 3, WORLD - TILE * 3), rx(anchor.y, TILE * 3, WORLD - TILE * 3)];
    }
    wandererDisplaySpecies(region, type, slot, climateId = null) {
      const S = this.starters;
      if (!Array.isArray(S) || !S.length) return null;
      // BR-CLIMATE-S3: prefer the wanderer's type plus local climate types, then the old type/region ladder, then climate types.
      const ctypes = climateById(climateId)?.types || [],
        pools = [];
      if (ctypes.length) {
        pools.push(b => this.typed(b, [type]) && this.typed(b, ctypes) && this.inGen(b, region));
        pools.push(b => this.typed(b, [type]) && this.typed(b, ctypes));
      }
      pools.push(
        b => this.typed(b, [type]) && this.inGen(b, region),
        b => this.typed(b, [type]),
      );
      if (ctypes.length) {
        pools.push(b => this.typed(b, ctypes) && this.inGen(b, region));
        pools.push(b => this.typed(b, ctypes));
      }
      let pool = [];
      for (const ok of pools) {
        pool = S.filter(ok);
        if (pool.length) break;
      }
      if (!pool.length) pool = S;
      return pool[hash32(this.seed, 'wsp', region | 0, slot | 0, type) % pool.length];
    }
    spawnWanderer(region, slot = 0, anchor = null) {
      if (!this.trainersOn || region < 0 || region >= REGIONS.length) return null;
      const existing = [...this.players.values()].find(p => p.npc?.kind === 'wanderer' && p.npc.region === region && p.npc.idx === slot && !p.dead);
      if (existing) return existing;
      const roster = wandererSlot(this.seed, region, slot);
      const entry = WANDERERS[roster];
      const name = `${entry.title} ${entry.n}`;
      const townIds = (this.towns || [])
        .filter(t => t.region === region)
        .sort((a, b) => a.id - b.id)
        .map(t => t.id);
      const route = wandererRoute(this.seed, region, slot, townIds);
      const [x, y] = anchor ? this.wandererSpot(anchor, region, slot) : route.length ? this.wandererTownSpot(this.towns[route[0]]) : [TILE * 6, TILE * 6];
      let wp = 0;
      if (route.length) {
        let bd = Infinity;
        route.forEach((id, i) => {
          const t = this.towns[id];
          if (!t) return;
          const d = Math.hypot(t.x - x, t.y - y);
          if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && this.towns[route[wp]] && t.id < this.towns[route[wp]].id)) {
            bd = d;
            wp = i;
          }
        });
      }
      const sp = this.wandererDisplaySpecies(region, entry.type, slot, this.climateAt(x, y));
      if (!sp) return null;
      const npc = {
        kind: 'wanderer',
        region,
        idx: slot,
        roster,
        name,
        title: entry.title,
        type: entry.type,
        tier: entry.tier,
        route,
        wp,
        dwell: 0,
        mode: 'travel',
        tele: 0,
        teleId: 0,
        wildId: 0,
        wildT: 0,
        won: false,
        stuckT: 0,
        px: x,
        py: y,
      };
      const p = this.addPlayer(name, sp, { npc, lvl: 5, at: [x, y] });
      p.tier = entry.tier;
      Object.assign(p, {
        dormant: true,
        prot: 1e9,
        cool: 0,
        challenger: 0,
        chT: 0,
        party: [],
        aggro: 0,
        aggroT: 0,
        think: 0,
        ix: 0,
        iy: 0,
        wanderWins: 0,
        wanderStreak: 0,
      });
      p.npc.wanderWins = undefined;
      return p;
    }
    upkeepWanderers() {
      if (!this.trainersOn) return;
      const humans = [...this.players.values()].filter(p => p.bot === false && !p.wild && !p.npc && !p.dead).sort((a, b) => a.id - b.id);
      if (!humans.length) return;
      const anchors = new Map();
      for (const h of humans) {
        const r = this.regionOf(h.x, h.y);
        if (Number.isInteger(r) && r >= 0 && r < REGIONS.length && !anchors.has(r)) anchors.set(r, h);
      }
      const list = [...this.players.values()].filter(p => p.npc?.kind === 'wanderer' && !p.dead);
      const byKey = new Map(list.map(p => [`${p.npc.region}:${p.npc.idx}`, p]));
      let count = list.length;
      for (const r of [...anchors.keys()].sort((a, b) => a - b)) {
        for (let slot = 0; slot < WANDER.perRegion; slot++) {
          const key = `${r}:${slot}`;
          if (byKey.has(key)) continue;
          if (count >= WANDER.maxActive) {
            const retire = list.filter(p => !anchors.has(p.npc.region) && p.npc.mode === 'travel' && !p.challenger).sort((a, b) => a.id - b.id)[0];
            if (!retire) continue;
            this.players.delete(retire.id);
            const ri = list.indexOf(retire);
            if (ri >= 0) list.splice(ri, 1);
            byKey.delete(`${retire.npc.region}:${retire.npc.idx}`);
            count--;
          }
          const t = this.spawnWanderer(r, slot, anchors.get(r));
          if (t) {
            byKey.set(key, t);
            list.push(t);
            count++;
          }
        }
      }
    }
    warpWanderer(t) {
      const n = t.npc;
      if (!n || !Array.isArray(n.route) || !n.route.length) return;
      const town = this.towns[n.route[((n.wp % n.route.length) + n.route.length) % n.route.length]];
      if (!town) return;
      const [x, y] = this.wandererTownSpot(town);
      Object.assign(t, { x, y, vx: 0, vy: 0, kx: 0, ky: 0, ix: 0, iy: 0 });
      n.px = x;
      n.py = y;
      n.stuckT = 0;
    }
    wandererCanChallenge(t, h) {
      return !!(
        h &&
        t &&
        !h.dead &&
        !h.wild &&
        !h.npc &&
        !h.bot &&
        !h.duel &&
        h.lvl >= WANDER.minLevel &&
        t.npc?.kind === 'wanderer' &&
        t.npc.mode === 'travel' &&
        !t.dead &&
        !this.quiet &&
        this.mode !== 'br' &&
        !this.over &&
        t.cool <= 0
      );
    }
    wandererSeek(t) {
      let best = null,
        bd = /** @type {number} */ (WANDER.notice);
      for (const h of this.players.values()) {
        if (!this.wandererCanChallenge(t, h)) continue;
        const d = Math.hypot(h.x - t.x, h.y - t.y);
        if (d > WANDER.notice || d > bd || (best && d === bd && h.id > best.id)) continue;
        const claimed = [...this.players.values()].some(q => q !== t && q.npc?.kind === 'wanderer' && (q.npc.teleId === h.id || (q.npc.mode === 'challenge' && q.challenger === h.id)));
        if (claimed) continue;
        bd = d;
        best = h;
      }
      return best;
    }
    wandererNearWild(t) {
      let best = null,
        bd = /** @type {number} */ (WANDER.wildRange);
      for (const q of this.players.values()) {
        if (!q.wild || q.dead || q.boss || q.duel || q.npc) continue;
        const d = Math.hypot(q.x - t.x, q.y - t.y);
        if (d < bd || (d === bd && best && q.id < best.id)) {
          bd = d;
          best = q;
        }
      }
      return best;
    }
    wandererEnterWild(t, w) {
      const n = t.npc;
      n.mode = 'wild';
      n.wildId = w.id;
      n.wildT = WANDER.wildTime;
      t.dormant = false;
      t.prot = 0;
      t.aggro = 0;
      t.aggroT = 0;
      w.aggro = t.id;
      w.aggroT = 6;
    }
    wandererEndWild(t) {
      const n = t.npc;
      if (!n) return;
      const w = n.wildId ? this.players.get(n.wildId) : null;
      if (w && w.aggro === t.id) {
        w.aggro = 0;
        w.aggroT = 0;
      }
      n.mode = 'travel';
      n.wildId = 0;
      n.wildT = 0;
      Object.assign(t, { dormant: true, prot: 1e9, aggro: 0, aggroT: 0, ix: 0, iy: 0, use: -1 });
    }
    stepWanderer(t, dt) {
      t.cool = Math.max(0, t.cool - dt);
      const n = t.npc;
      if (!n || n.kind !== 'wanderer') return false;
      if (n.mode === 'challenge') {
        const ch = this.players.get(t.challenger);
        if (!ch || ch.dead || (t.chT -= dt) <= 0 || Math.hypot(ch.x - t.x, ch.y - t.y) > WANDER.leash) this.wandererWithdraw(t);
        return false;
      }
      if (n.mode === 'wild') {
        const w = this.players.get(n.wildId);
        n.wildT -= dt;
        if (!w || w.dead || w.duel || w.boss || n.wildT <= 0 || Math.hypot(w.x - t.x, w.y - t.y) > WANDER.wildLeash) this.wandererEndWild(t);
        return false;
      }
      t.dormant = true;
      t.prot = 1e9;
      t.aggro = 0;
      if (n.dwell > 0) n.dwell = Math.max(0, n.dwell - dt);
      if (n.tele <= 0) {
        const moved = Math.hypot(t.x - (n.px ?? t.x), t.y - (n.py ?? t.y));
        n.px = t.x;
        n.py = t.y;
        if ((t.ix || t.iy) && moved < 2) {
          n.stuckT = (n.stuckT || 0) + dt;
          if (n.stuckT >= WANDER.stuckTime) {
            this.warpWanderer(t);
            n.stuckT = 0;
          }
        } else n.stuckT = 0;
      }
      if (n.tele > 0) {
        const h = this.players.get(n.teleId);
        n.tele -= dt;
        const gone = !h || !this.wandererCanChallenge(t, h) || Math.hypot(h.x - t.x, h.y - t.y) > WANDER.notice * WANDER.graceMul;
        if (gone) {
          n.tele = 0;
          n.teleId = 0;
          t.cool = WANDER.declineGrace;
          if (h) this.fx.push({ k: 'feed', s: WANDER_FEED.declined(h.name, t.name) });
          return false;
        }
        if (n.tele <= 0) {
          n.tele = 0;
          n.teleId = 0;
          if (this.wandererCanChallenge(t, h)) this.wandererChallenge(t, h);
        }
        return false;
      }
      if (t.cool <= 0 && n.dwell <= 0) {
        const h = this.wandererSeek(t);
        if (h) {
          n.tele = WANDER.telegraph;
          n.teleId = h.id;
          this.fx.push({ k: 'feed', s: WANDER_FEED.spotted(t.name, h.name) });
        }
      }
      return false;
    }
    thinkWanderer(t, dt) {
      if ((t.think -= dt) > 0) return;
      t.think = WANDER.think;
      const n = t.npc;
      if (n.mode === 'challenge') {
        const ch = this.players.get(t.challenger);
        if (!ch || ch.dead) return;
        if (ch.duel) {
          t.ix = t.iy = 0;
          return;
        }
        if (t.party.length && t.hp < t.mh * 0.25 && t.swapCd <= 0) {
          const i = t.party.findIndex(m => !m.fainted && m.hp > 0);
          if (i >= 0 && this.swapTo(t, i)) return;
        }
        this.fight(t, ch, Math.hypot(ch.x - t.x, ch.y - t.y));
        return;
      }
      if (n.mode === 'wild') {
        const w = this.players.get(n.wildId);
        if (!w || w.dead || w.duel || w.boss) return;
        const d = Math.hypot(w.x - t.x, w.y - t.y);
        if (d > WANDER.wildLeash) return;
        w.aggro = t.id;
        w.aggroT = 6;
        this.fight(t, w, d);
        return;
      }
      if (n.tele > 0) {
        const h = this.players.get(n.teleId);
        t.ix = t.iy = 0;
        if (h && !h.dead) {
          t.aim = Math.atan2(h.y - t.y, h.x - t.x);
          t.face = t.aim;
        }
        return;
      }
      if (n.dwell > 0 || !Array.isArray(n.route) || !n.route.length) {
        t.ix = t.iy = 0;
        return;
      }
      const wild = this.wandererNearWild(t);
      if (wild) {
        this.wandererEnterWild(t, wild);
        return;
      }
      const town = this.towns[n.route[((n.wp % n.route.length) + n.route.length) % n.route.length]];
      if (!town) {
        t.ix = t.iy = 0;
        return;
      }
      const [tx, ty] = this.wandererTownSpot(town);
      const dx = tx - t.x,
        dy = ty - t.y,
        d = Math.hypot(dx, dy);
      if (d <= WANDER.arrive) {
        n.wp = (n.wp + 1) % n.route.length;
        n.dwell = wandererDwell(this.seed, n.region, n.idx, n.wp);
        t.ix = t.iy = 0;
        return;
      }
      this.steer(t, dx, dy);
      const a = Math.atan2(dy, dx);
      for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
        const ux = Math.cos(a + off),
          uy = Math.sin(a + off);
        if (!this.solid(null, t.x + ux * 48, t.y + uy * 48)) {
          t.ix = ux;
          t.iy = uy;
          break;
        }
      }
    }
    wandererPick(t, stage, i) {
      const n = t.npc,
        S = this.starters;
      if (!Array.isArray(S) || !S.length) return null;
      const deep = this.maxDepth ? b => this.maxDepth(b) >= stage : () => true;
      // BR-CLIMATE-S3: party pools prefer the wanderer type plus the climate at their feet, then type, then climate.
      const cid = this.climateAt(t.x, t.y),
        ctypes = climateById(cid)?.types || [],
        typeOk = b => this.typed(b, [n.type]),
        climateOk = ctypes.length ? b => this.typed(b, ctypes) : null,
        pools = [];
      if (climateOk)
        pools.push(
          b => deep(b) && typeOk(b) && climateOk(b) && this.inGen(b, n.region),
          b => deep(b) && typeOk(b) && climateOk(b),
        );
      pools.push(
        b => deep(b) && typeOk(b) && this.inGen(b, n.region),
        b => deep(b) && typeOk(b),
      );
      if (climateOk)
        pools.push(
          b => deep(b) && climateOk(b) && this.inGen(b, n.region),
          b => deep(b) && climateOk(b),
        );
      pools.push(deep);
      let pool = [];
      for (const ok of pools) {
        pool = S.filter(ok);
        if (pool.length) break;
      }
      if (!pool.length) pool = S;
      const base = pool[hash32(this.seed, 'wparty', n.region, n.idx, i) % pool.length];
      let sp = base;
      for (let k = 0; k < stage; k++) {
        const ev = (this.d.species[sp].evo || []).filter(e => this.d.species[e.to] && this.maxDepth(e.to) >= stage - k - 1);
        if (!ev.length) break;
        sp = ev[hash32(this.seed, 'wpartye', n.region, n.idx, i, k) % ev.length].to;
      }
      return { base, sp };
    }
    wandererChallenge(t, ch) {
      if (!t || !ch || t.dead || t.npc?.kind !== 'wanderer' || t.npc.mode !== 'travel' || t.cool > 0) return false;
      if (!ch || ch.dead || ch.wild || ch.npc || ch.bot || ch.duel) return false;
      if (Math.hypot(ch.x - t.x, ch.y - t.y) > 340) return false;
      if (this.quiet || this.mode === 'br' || this.over) return false;
      const n = t.npc;
      n.tele = 0;
      n.teleId = 0;
      n.dwell = 0;
      const pad = TIER_PAD[n.tier] ?? 1;
      const lvl = clamp((ch.lvl || 5) + pad, 5, 100);
      const stage = clamp((this.depthOf ? this.depthOf(ch.sp) : 0) + (n.tier === 'hard' ? 1 : 0), 0, 2);
      let team = [];
      for (let i = 0; i < WANDER.partySize; i++) {
        const pick = this.wandererPick(t, stage, i);
        const sp = pick ? pick.sp : this.starters[0];
        if (!sp) continue;
        this.place(t, this.rootOf(sp), sp, lvl + (i ? 1 : 0), t.x, t.y);
        team.push(this.pack(t));
      }
      if (!team.length) return false;
      const st = typeof this.featurePass === 'function' ? this.featurePass('trainer-stables', 'team', { t, ch, team: team.map(m => ({ ...m })), tier: t.tier }) : undefined;
      if (st && Array.isArray(st.team) && st.team.length === team.length) {
        team = st.team;
        if (typeof st.tier === 'string') t.tier = st.tier;
      }
      this.load(t, team[0]);
      Object.assign(t, {
        party: team.slice(1),
        dormant: false,
        prot: 0,
        challenger: ch.id,
        aggro: ch.id,
        aggroT: 1e9,
        chT: WANDER.chT,
        cool: 0,
        dead: false,
        hp: t.mh,
        status: null,
        stun: 0,
        ix: 0,
        iy: 0,
        use: -1,
        think: WANDER.think,
      });
      n.mode = 'challenge';
      this.fx.push({ k: 'challenge', id: ch.id, x: Math.round(t.x), y: Math.round(t.y), s: WANDER_FEED.challenge(t.name, n.type) });
      this.fx.push({ k: 'feed', s: WANDER_FEED.accepted(ch.name, t.name) });
      return true;
    }
    wandererWithdraw(t) {
      const n = t.npc;
      if (!n || n.kind !== 'wanderer') return;
      n.mode = 'travel';
      n.tele = 0;
      n.teleId = 0;
      n.wildId = 0;
      n.wildT = 0;
      Object.assign(t, {
        dormant: true,
        prot: 1e9,
        challenger: 0,
        chT: 0,
        party: [],
        cool: WANDER.withdrawCool,
        dead: false,
        deadT: 0,
        hp: t.mh,
        status: null,
        stun: 0,
        swapCd: 0,
        aggro: 0,
        aggroT: 0,
        ix: 0,
        iy: 0,
        use: -1,
      });
      this.fx.push({ k: 'feed', s: WANDER_FEED.withdraw(t.name) });
    }
    wandererDefeated(t) {
      const n = t.npc;
      const ch = this.players.get(t.challenger);
      const valid = !!(ch && !ch.dead);
      const heldNames = Array.isArray(HELD_NAMES) ? HELD_NAMES : [];
      if (valid) {
        const first = !n.won;
        this.gain(ch, this.lvlChunk(ch) * (first ? WANDER.firstExp : WANDER.rematchExp));
        if (first) {
          this.spawnOrb('rare-candy', ch.x + 40, ch.y);
          if (heldNames.length) this.spawnOrb(heldNames[hash32(this.seed, 'wander-item', t.id, ch.id) % heldNames.length], ch.x - 40, ch.y);
          n.won = true;
        }
        ch.hp = Math.min(ch.mh, ch.hp + ch.mh * WANDER.heal);
        ch.wanderWins = (ch.wanderWins | 0) + 1;
        ch.wanderStreak = (ch.wanderStreak | 0) + 1;
        this.fx.push({ k: 'win', id: ch.id, x: Math.round(t.x), y: Math.round(t.y), s: WANDER_FEED.win(ch.name, t.name) });
      }
      const cool = valid ? WANDER.cooldown : WANDER.withdrawCool;
      const w = n.wildId ? this.players.get(n.wildId) : null;
      if (w && w.aggro === t.id) {
        w.aggro = 0;
        w.aggroT = 0;
      }
      n.mode = 'travel';
      n.tele = 0;
      n.teleId = 0;
      n.wildId = 0;
      n.wildT = 0;
      Object.assign(t, {
        dormant: true,
        prot: 1e9,
        challenger: 0,
        chT: 0,
        party: [],
        cool,
        dead: false,
        deadT: 0,
        hp: t.mh,
        status: null,
        stun: 0,
        swapCd: 0,
        aggro: 0,
        aggroT: 0,
        ix: 0,
        iy: 0,
        use: -1,
      });
    }
  };
}
