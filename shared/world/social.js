// WorldSocial: trading, friendly duels and team challenges mixed into World (BR-SOCIAL, item 27).
// All three actions are server-authoritative, deterministic and draw zero main-RNG values.
// Trading swaps the first benched partner of two nearby humans; friendly duels compare a pure
// team-power score and heal/bond both trainers; team challenges are a 90 s KO race between teams
// in team mode. No new snapshot row fields or HTML/CSS are added; root tc/meta tc track the team race.
import { SOCIAL, SOCIAL_FEED, sparScore, sparWinner, teamName } from '../social.js';
import { clampBond } from '../friendship.js';

const d1 = v => Math.round(Math.max(0, v || 0) * 10) / 10;

export function WorldSocial(Base) {
  return class extends Base {
    socialMonName(m) {
      return this.d?.species?.[m?.sp]?.n || m?.sp || 'partner';
    }

    socialBond(p, amt) {
      if (!p || !(amt > 0)) return;
      if (typeof this.gainBond === 'function') this.gainBond(p, amt);
      else p.bd = clampBond((p.bd ?? 0) + amt);
    }

    socialTarget(p, id, range) {
      const q = this.players.get(id);
      if (!q || q === p || q.dead || q.wild || q.npc || q.bot) return null;
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return null;
      return Math.hypot(q.x - p.x, q.y - p.y) <= range ? q : null;
    }

    socialReady(p) {
      return !!p && !p.dead && !p.wild && !p.npc && !p.bot && !this.over && this.mode !== 'br' && !p.duel && !p.race;
    }

    /** Cooldowns for trade and friendly duel tick down by dt on every player step. */
    stepSocialTimers(p, dt) {
      if (!(dt > 0)) return;
      if (p.tradeCd > 0) p.tradeCd = Math.max(0, p.tradeCd - dt);
      if (p.friendlyCd > 0) p.friendlyCd = Math.max(0, p.friendlyCd - dt);
    }

    /** Dispatch a social action from a seated player: trade, friendly duel (with target id) or team challenge. */
    socialAction(p, op, id) {
      if (op === 'trade') return this.tradeWith(p, id);
      if (op === 'egg') return this.giftEgg(p, id);
      if (op === 'duel') return this.friendlyDuelWith(p, id);
      if (op === 'team') return this.startTeamChallenge(p);
      return false;
    }

    /** Swap each trainer's first benched partner when both are nearby, ready and have a bench. */
    tradeWith(p, id) {
      if (!this.socialReady(p)) return false;
      if ((p.tradeCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.cool('trade', p.tradeCd) });
        return false;
      }
      const q = this.socialTarget(p, id, SOCIAL.tradeRange);
      if (!q || !this.socialReady(q)) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.noTarget() });
        return false;
      }
      if ((q.tradeCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.cool('trade', q.tradeCd) });
        return false;
      }
      if (!Array.isArray(p.party) || !p.party.length || !Array.isArray(q.party) || !q.party.length) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.needBench() });
        return false;
      }
      const a = p.party[0],
        b = q.party[0];
      p.party[0] = b;
      q.party[0] = a;
      // Bench indexes changed: clear partner-assist cooldowns for both trainers.
      p.supCds = [];
      p.supT = 0;
      q.supCds = [];
      q.supT = 0;
      p.tradeCd = SOCIAL.tradeCd;
      q.tradeCd = SOCIAL.tradeCd;
      const nameA = this.socialMonName(a),
        nameB = this.socialMonName(b);
      const x = Math.round((p.x + q.x) / 2),
        y = Math.round((p.y + q.y) / 2);
      this.fx.push({ k: 'txt', id: p.id, x: Math.round(p.x), y: Math.round(p.y), s: SOCIAL_FEED.tradeDone(nameB, nameA) });
      this.fx.push({ k: 'txt', id: q.id, x: Math.round(q.x), y: Math.round(q.y), s: SOCIAL_FEED.tradeDone(nameA, nameB) });
      this.fx.push({ k: 'feed', s: SOCIAL_FEED.traded(p.name || 'Trainer', q.name || 'Trainer', nameA, nameB), x, y });
      return true;
    }

    /** Seeded friendly spar: higher pure team score wins (hash tie-break); both heal 15% and gain bond. */
    friendlyDuelWith(p, id) {
      if (!this.socialReady(p)) return false;
      if ((p.friendlyCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.cool('duel', p.friendlyCd) });
        return false;
      }
      const q = this.socialTarget(p, id, SOCIAL.duelRange);
      if (!q || !this.socialReady(q)) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.noTarget() });
        return false;
      }
      if ((q.friendlyCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.cool('duel', q.friendlyCd) });
        return false;
      }
      const scoreOf = x =>
        sparScore({
          lvl: x.lvl,
          bench: Array.isArray(x.party) ? x.party.length : 0,
          bond: x.bd ?? 0,
          hpRatio: x.mh > 0 ? x.hp / x.mh : 1,
          kos: x.kills || 0,
        });
      const sp = scoreOf(p),
        sq = scoreOf(q);
      const side = sparWinner(this.seed, p.id, q.id, sp, sq);
      const winner = side === 0 ? p : q,
        loser = side === 0 ? q : p,
        ws = side === 0 ? sp : sq,
        ls = side === 0 ? sq : sp;
      p.hp = Math.min(p.mh, p.hp + p.mh * SOCIAL.friendlyHeal);
      q.hp = Math.min(q.mh, q.hp + q.mh * SOCIAL.friendlyHeal);
      this.socialBond(winner, SOCIAL.winnerBond);
      this.socialBond(loser, SOCIAL.loserBond);
      p.friendlyWins = (p.friendlyWins || 0) + (winner === p ? 1 : 0);
      p.friendlyLosses = (p.friendlyLosses || 0) + (winner === p ? 0 : 1);
      q.friendlyWins = (q.friendlyWins || 0) + (winner === q ? 1 : 0);
      q.friendlyLosses = (q.friendlyLosses || 0) + (winner === q ? 0 : 1);
      p.friendlyCd = SOCIAL.friendlyCd;
      q.friendlyCd = SOCIAL.friendlyCd;
      const x = Math.round((p.x + q.x) / 2),
        y = Math.round((p.y + q.y) / 2);
      this.fx.push({
        k: 'txt',
        id: p.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        duel: 1,
        win: winner === p ? 1 : 0,
        s: winner === p ? SOCIAL_FEED.duelWin(q.name || 'Trainer') : SOCIAL_FEED.duelLose(q.name || 'Trainer'),
      });
      this.fx.push({
        k: 'txt',
        id: q.id,
        x: Math.round(q.x),
        y: Math.round(q.y),
        duel: 1,
        win: winner === q ? 1 : 0,
        s: winner === q ? SOCIAL_FEED.duelWin(p.name || 'Trainer') : SOCIAL_FEED.duelLose(p.name || 'Trainer'),
      });
      this.fx.push({ k: 'feed', s: SOCIAL_FEED.duel(winner.name || 'Trainer', loser.name || 'Trainer', ws, ls), x, y });
      return true;
    }

    /** Start a Team Challenge in team mode: first team to teamNeed KOs in teamTime seconds wins. */
    startTeamChallenge(p) {
      if (!this.socialReady(p)) return false;
      if (!this.teamsOn) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.needTeam() });
        return false;
      }
      if (this.tc) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.teamActive() });
        return false;
      }
      if ((this.tcCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.teamCool() });
        return false;
      }
      if (p.team !== 'red' && p.team !== 'blue') return false;
      let other = false;
      for (const q of this.players.values()) {
        if (q !== p && !q.wild && !q.npc && !q.dead && q.team && q.team !== p.team) {
          other = true;
          break;
        }
      }
      if (!other) {
        this.fx.push({ k: 'txt', id: p.id, s: SOCIAL_FEED.teamOdd() });
        return false;
      }
      this.tc = { t: 0, lim: SOCIAL.teamTime, need: SOCIAL.teamNeed, score: { red: 0, blue: 0 }, startedBy: p.id };
      this.fx.push({ k: 'feed', s: SOCIAL_FEED.teamStart(), x: Math.round(p.x), y: Math.round(p.y) });
      return true;
    }

    tcSnapshot() {
      const tc = this.tc;
      if (!tc) return null;
      return { t: d1(tc.t), lim: tc.lim, need: tc.need, red: tc.score.red, blue: tc.score.blue };
    }

    /** Credit a KO to the killer's team when a Team Challenge is active. */
    scoreTeamChallenge(killer) {
      const tc = this.tc;
      if (!tc || !killer || killer.wild || killer.npc) return false;
      if (killer.team !== 'red' && killer.team !== 'blue') return false;
      tc.score[killer.team]++;
      return true;
    }

    /** Pay the winning team's living members, clear the challenge and start its cooldown. */
    finishTeamChallenge(team) {
      const tc = this.tc;
      if (!tc) return false;
      this.tc = null;
      this.tcCd = Number(SOCIAL.teamCd);
      let fxX = null,
        fxY = null;
      for (const q of this.players.values()) {
        if (q.team !== team || q.wild || q.npc || q.dead) continue;
        if (typeof this.gain === 'function') this.gain(q, this.lvlChunk(q) * SOCIAL.teamExp);
        this.socialBond(q, SOCIAL.teamBond);
        if (fxX === null && Number.isFinite(q.x)) {
          fxX = Math.round(q.x);
          fxY = Math.round(q.y);
        }
        if (!q.bot) this.fx.push({ k: 'txt', id: q.id, s: SOCIAL_FEED.teamReward() });
      }
      this.fx.push({ k: 'feed', s: SOCIAL_FEED.teamWin(team), ...(fxX !== null ? { x: fxX, y: fxY } : {}) });
      return true;
    }

    /** Tick team challenge timers and cooldown each world tick; runs even when no challenge is active. */
    stepTeamChallenge(dt) {
      if (!(dt > 0)) return;
      if (this.tcCd > 0) this.tcCd = Math.max(0, this.tcCd - dt);
      const tc = this.tc;
      if (!tc) return;
      if (this.over || !this.teamsOn) {
        this.tc = null;
        this.tcCd = Number(SOCIAL.teamCd);
        return;
      }
      tc.t += dt;
      if (tc.score.red >= tc.need) return this.finishTeamChallenge('red');
      if (tc.score.blue >= tc.need) return this.finishTeamChallenge('blue');
      if (tc.t >= tc.lim) {
        this.tc = null;
        this.tcCd = Number(SOCIAL.teamCd);
        this.fx.push({ k: 'feed', s: SOCIAL_FEED.teamTimeout() });
      }
    }
  };
}

export { teamName };
