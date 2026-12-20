// WorldCoreTick: world tick and recycle loop, mixed into World by sim.js.
import { FAR, ORBS } from './util.js';
import { featureInit, featureTick, featurePlayerTick, featureOnEvent } from '../features/registry.js';
import { busEmitFx } from '../event-bus.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCoreTick(Base) {
  return class extends Base {
    tick(dt) {
      const fx0 = this.fx.length;
      featureInit(this);
      this.time += dt;
      this.stepField(dt);
      for (const p of this.players.values()) {
        const d0 = Array.isArray(p.disc) ? p.disc.length : 0;
        const r0 = Array.isArray(p.relics) ? p.relics.length : 0;
        this.step(p, dt);
        if (!p.wild && !p.npc && !p.bot) this.stepEggs(p, dt);
        this.stepSites(p);
        this.stepRelics(p);
        // BR-STORY-S2: regional mystery chapter 3 completes once a studied relic's region site is discovered.
        this.stepMysteries(p);
        // BR-HOSTED: new site/relic discoveries by survey members advance the shared survey rally.
        if (this.survey && ((Array.isArray(p.disc) && p.disc.length > d0) || (Array.isArray(p.relics) && p.relics.length > r0))) this.noteSurveyDiscovery(p);
        featurePlayerTick(this, p, dt);
      }
      this.stepProj(dt);
      this.stepAreas(dt);
      if (this.zone) this.stepZone(dt);
      this.stepSky(dt);
      this.stepEvents(dt);
      if (this.trainersOn) this.upkeepWanderers();
      if (this.exp) this.stepExpedition(dt);
      if (this.defense) this.stepDefense(dt);
      this.stepTeamChallenge(dt);
      this.stepHosted(dt);
      featureTick(this, dt);
      const want = Math.min(ORBS, 1000 * Math.max(1, this.anchors().length));
      for (let i = 0; i < 40 && this.ambient < want; i++) this.spawnOrb();
      this.recycle();
      this.upkeepWild(dt);
      for (let i = fx0; i < this.fx.length; i++) {
        featureOnEvent(this, this.fx[i]);
        busEmitFx(this, this.fx[i]);
      }
    }
    // A few far-away ambient orbs and idle wilds are recycled each tick so population follows the players.
    recycle() {
      if (!this.orbIt) this.orbIt = this.orbs.values();
      for (let i = 0; i < 40; i++) {
        let n = this.orbIt.next();
        if (n.done) {
          this.orbIt = this.orbs.values();
          n = this.orbIt.next();
          if (n.done) break;
        }
        if (n.value.a && !this.nearAnchor(n.value.x, n.value.y, FAR)) this.removeOrb(n.value);
      }
      if (this.rand() < 0.2) for (const p of this.players.values()) if (p.wild && !p.boss && !p.herd && !p.duel && !p.aggro && !this.nearAnchor(p.x, p.y, FAR)) this.players.delete(p.id);
    }
  };
}
