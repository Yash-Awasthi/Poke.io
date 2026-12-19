// WorldHosted: player-hosted tournaments and shared survey rallies mixed into World (BR-HOSTED, item 28).
// A hosted tournament resolves a deterministic four-entrant arena bracket from nearby trainers (host,
// humans, then bots) using the shared spar score/winner helpers. A Shared Survey is a 60-second world
// event at a hidden exploration site: nearby humans auto-join and the first two new site or relic
// discoveries clear it. Both actions and survey bookkeeping draw zero main-RNG values.
import { HOSTED, HOSTED_FEED, bracketSeeds, hostedSeed } from '../hosted.js';
import { clampBond } from '../friendship.js';
import { sparScore, sparWinner } from '../social.js';

const round = v => Math.round(v);
const d1 = v => Math.round(Math.max(0, v || 0) * 10) / 10;

export function WorldHosted(Base) {
  return class extends Base {
    hostedBond(p, amt) {
      if (!p || !(amt > 0)) return;
      if (typeof this.gainBond === 'function') this.gainBond(p, amt);
      else p.bd = clampBond((p.bd ?? 0) + amt);
    }

    hostedReady(p) {
      return !!p && !p.dead && !p.wild && !p.npc && !p.bot && !this.over && this.mode !== 'br' && !p.duel && !p.race;
    }

    /** Dispatch a seated player's hosted event action: tournament or survey. */
    hostedAction(p, op) {
      if (op === 'tournament') return this.hostTournament(p);
      if (op === 'survey') return this.startSurvey(p);
      return false;
    }

    /** Nearest exploration site within siteRange of the player, or null. */
    hostedSiteAt(p) {
      let best = null,
        /** @type {number} */ bd = HOSTED.siteRange;
      for (const s of this.sites || []) {
        if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        if (d <= bd) {
          bd = d;
          best = s;
        }
      }
      return best;
    }

    /** Living human members of the active survey. */
    surveyMembers() {
      const s = this.survey;
      if (!s) return [];
      const out = [];
      for (const id of s.members) {
        const q = this.players.get(id);
        if (q && !q.dead && !q.wild && !q.npc && !q.bot) out.push(q);
      }
      return out;
    }

    surveySnapshot() {
      const s = this.survey;
      if (!s) return null;
      return {
        x: round(s.x),
        y: round(s.y),
        r: HOSTED.surveyRange,
        site: s.site,
        region: s.region,
        have: s.have,
        need: s.need,
        members: this.surveyMembers().length,
        t: d1(s.t),
        lim: s.lim,
      };
    }

    /** Host a four-entrant single-elimination arena tournament among nearby living trainers and bots. */
    hostTournament(p) {
      if (!this.hostedReady(p)) return false;
      if (this.survey) {
        this.fx.push({ k: 'txt', id: p.id, s: HOSTED_FEED.busy() });
        return false;
      }
      if ((this.hostCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: HOSTED_FEED.cool(this.hostCd) });
        return false;
      }
      const pool = [];
      for (const q of this.players.values()) {
        if (q !== p && (q.dead || q.wild || q.npc)) continue;
        if (!q.bot && (q.duel || q.race)) continue;
        if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
        if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) > HOSTED.hostRange) continue;
        pool.push({ q, d: q === p ? 0 : Math.hypot(q.x - p.x, q.y - p.y), human: !q.bot });
      }
      // Host first, then nearby humans by distance and id, then bots by distance and id.
      pool.sort((a, b) => {
        if (a.q === p) return -1;
        if (b.q === p) return 1;
        if (a.human !== b.human) return a.human ? -1 : 1;
        return a.d - b.d || a.q.id - b.q.id;
      });
      const entrants = pool.slice(0, HOSTED.tourneySize).map(e => e.q);
      if (entrants.length < HOSTED.tourneySize) {
        this.fx.push({ k: 'txt', id: p.id, s: HOSTED_FEED.needFour() });
        return false;
      }
      const score = q =>
        sparScore({
          lvl: q.lvl,
          bench: Array.isArray(q.party) ? q.party.length : 0,
          bond: q.bd ?? 0,
          hpRatio: q.mh > 0 ? q.hp / q.mh : 1,
          kos: q.kills || 0,
        });
      const salt = hostedSeed(this.seed, ++this.hostSeq);
      const [semiA, semiB] = bracketSeeds(4);
      const a0 = entrants[semiA[0]],
        a1 = entrants[semiA[1]],
        b0 = entrants[semiB[0]],
        b1 = entrants[semiB[1]];
      const w0 = sparWinner(salt, a0.id, a1.id, score(a0), score(a1)) === 0 ? a0 : a1;
      const l0 = w0 === a0 ? a1 : a0;
      const w1 = sparWinner(salt ^ 0x5bd1e995, b0.id, b1.id, score(b0), score(b1)) === 0 ? b0 : b1;
      const l1 = w1 === b0 ? b1 : b0;
      const champ = sparWinner(salt ^ 0xa5a5a5a5, w0.id, w1.id, score(w0), score(w1)) === 0 ? w0 : w1;
      const runner = champ === w0 ? w1 : w0;
      if (typeof this.gain === 'function') this.gain(champ, this.lvlChunk(champ) * HOSTED.tourneyExp);
      this.hostedBond(champ, HOSTED.tourneyBond);
      this.hostedBond(runner, HOSTED.runnerBond);
      const hostName = p.name || 'Trainer';
      this.fx.push({ k: 'feed', s: HOSTED_FEED.tourneyStart(hostName, entrants.length), x: round(p.x), y: round(p.y) });
      this.fx.push({ k: 'feed', s: HOSTED_FEED.tourneyWin(champ.name || 'Trainer', runner.name || 'Trainer'), x: round(champ.x), y: round(champ.y) });
      for (const q of entrants) {
        const txt = q === champ ? HOSTED_FEED.tourneyChamp() : q === runner ? HOSTED_FEED.tourneyFinal() : q === l0 || q === l1 ? HOSTED_FEED.tourneySemi() : HOSTED_FEED.tourneySemi();
        this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: txt });
      }
      this.hostCd = Number(HOSTED.tourneyCooldown);
      return true;
    }

    /** Start a Shared Survey Rally at a hidden exploration site near the host. */
    startSurvey(p) {
      if (!this.hostedReady(p)) return false;
      if (this.survey) {
        this.fx.push({ k: 'txt', id: p.id, s: HOSTED_FEED.busy() });
        return false;
      }
      if ((this.hostCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: HOSTED_FEED.cool(this.hostCd) });
        return false;
      }
      const site = this.hostedSiteAt(p);
      if (!site) {
        this.fx.push({ k: 'txt', id: p.id, s: HOSTED_FEED.surveyNoSite() });
        return false;
      }
      this.survey = {
        t: 0,
        lim: HOSTED.surveyTime,
        need: HOSTED.surveyNeed,
        have: 0,
        x: site.x,
        y: site.y,
        site: site.id,
        siteName: site.n || 'site',
        region: site.region | 0,
        members: new Set([p.id]),
        foundBy: [],
      };
      const line = HOSTED_FEED.surveyStart(p.name || 'Trainer', this.survey.siteName);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: line });
      this.fx.push({ k: 'feed', s: line, x: round(site.x), y: round(site.y) });
      return true;
    }

    /** Record a new site or relic discovery by a survey member; clears the survey at the target. */
    noteSurveyDiscovery(p) {
      const s = this.survey;
      if (!s || !p || p.dead || p.wild || p.npc || p.bot || !s.members.has(p.id)) return false;
      const name = p.name || 'Trainer';
      s.have++;
      s.foundBy.push({ id: p.id, name });
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: HOSTED_FEED.surveyFound(name, s.have, s.need) });
      if (s.have >= s.need) return this.clearSurvey();
      return true;
    }

    /** Pay each living finder (fallback: living members) EXP and bond, announce, and start the cooldown. */
    clearSurvey() {
      const s = this.survey;
      if (!s) return false;
      this.survey = null;
      this.hostCd = Number(HOSTED.surveyCooldown);
      const ids = [];
      for (const f of s.foundBy) if (!ids.includes(f.id)) ids.push(f.id);
      let paid = ids.map(id => this.players.get(id)).filter(q => q && q.member !== false && !q.dead && !q.wild && !q.npc && !q.bot && s.members.has(q.id));
      if (!paid.length) paid = this.surveyMembersFrom(s);
      const names = paid.map(q => q.name || 'Trainer').join(', ');
      this.fx.push({ k: 'feed', s: HOSTED_FEED.surveyClear(names, s.siteName), x: round(s.x), y: round(s.y) });
      for (const q of paid) {
        if (typeof this.gain === 'function') this.gain(q, this.lvlChunk(q) * HOSTED.surveyExp);
        this.hostedBond(q, HOSTED.surveyBond);
        this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: HOSTED_FEED.surveyReward() });
      }
      return true;
    }

    /** Living human members for a detached survey object (fallback after the survey has been cleared). */
    surveyMembersFrom(s) {
      const out = [];
      if (!s) return out;
      for (const id of s.members) {
        const q = this.players.get(id);
        if (q && !q.dead && !q.wild && !q.npc && !q.bot) out.push(q);
      }
      return out;
    }

    /** End a survey without reward (timeout, empty crew, Battle Royale or finished round). */
    endSurvey(why = 'left') {
      const s = this.survey;
      if (!s) return false;
      this.survey = null;
      this.hostCd = Number(HOSTED.surveyCooldown);
      const msg = why === 'timeout' ? HOSTED_FEED.surveyTimeout(s.siteName) : HOSTED_FEED.surveyLeft(s.siteName);
      this.fx.push({ k: 'feed', s: msg, x: round(s.x), y: round(s.y) });
      return true;
    }

    /** Tick hosted cooldown every tick and advance an active shared survey (join, timer, cancel). */
    stepHosted(dt) {
      if (!(dt > 0)) return;
      if (this.hostCd > 0) this.hostCd = this.hostCd - dt <= 1e-9 ? 0 : this.hostCd - dt;
      const s = this.survey;
      if (!s) return;
      if (this.over || this.mode === 'br') {
        this.endSurvey('left');
        return;
      }
      s.t += dt;
      for (const q of this.players.values()) {
        if (q.dead || q.wild || q.npc || q.bot || s.members.has(q.id)) continue;
        if (Math.hypot(q.x - s.x, q.y - s.y) <= HOSTED.surveyRange) {
          s.members.add(q.id);
          this.fx.push({ k: 'txt', id: q.id, x: round(q.x), y: round(q.y), s: HOSTED_FEED.surveyJoin(q.name || 'A trainer') });
        }
      }
      if (!this.surveyMembers().length) {
        this.endSurvey('left');
        return;
      }
      if (s.t + 1e-9 >= s.lim) this.endSurvey('timeout');
    }
  };
}
