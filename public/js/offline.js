import { World, randomSeed } from '/shared/sim.js';
import { featureInput } from '/shared/features/registry.js';

const STEP = 1 / 60;
const BACKLOG = 96; // FX_CAPS.backlog: keep at most 96 unrendered fx events, dropping oldest

export class Offline {
  constructor(data, name, sp, mode = 'ffa', opts = {}) {
    this.w = new World(data, { mode, quiet: !!opts.quiet, teams: !!opts.teams, seed: opts.seed ?? randomSeed(), trainers: opts.trainers !== false });
    this.me = name === null ? null : this.w.addPlayer(name, sp, { opts });
    this.w.addBots(mode === 'br' ? 19 : 24);
    this.map = this.w.world;
    this.towns = this.w.towns;
    this.orbs = this.w.orbs;
    this.acc = 0;
    this.lan = false;
  }
  input(i) {
    this.w.setInput(this.me, i);
  }
  learn(slot) {
    this.w.learnMove(this.me, slot);
  }
  respawn(sp, opts) {
    this.w.respawn(this.me, sp, opts);
  }
  swap(i) {
    this.w.swapTo(this.me, i);
  }
  fly(town) {
    this.w.fly(this.me, town);
  }
  reward(kind) {
    this.w.reward(this.me, kind);
  }
  eggBoost(id) {
    this.w.useEggBoost(this.me, id);
  }
  challenge(id, badges) {
    this.w.challenge(this.me, id, badges);
  }
  race(op = 'start') {
    if (op === 'circuit') this.w.startCircuit(this.me);
    else this.w.startRace(this.me);
  }
  fish() {
    this.w.fishAction(this.me, this.me?.fish ? 'reel' : 'start');
  }
  contest() {
    this.w.startContest(this.me);
  }
  bracket() {
    this.w.startBracket(this.me);
  }
  base(op, k) {
    const w = this.w,
      me = this.me;
    if (op === 'pitch') w.pitchBase(me);
    else if (op === 'huddle') w.huddleBase(me);
    else if (op === 'decor') w.decorateBase(me, k);
    else if (op === 'craft') w.craftBase(me, k);
    else if (op === 'store') w.storeBaseItem(me);
    else if (op === 'take') w.takeBaseItem(me);
    else if (op === 'deposit') w.depositBasePc(me, k);
    else if (op === 'withdraw') w.withdrawBasePc(me, k);
    else if (op === 'play') w.playBase(me);
    else if (op === 'visit') w.visitBase(me);
    else if (op === 'travel') w.travelBase(me);
    else if (op === 'defend') w.startDefense(me);
  }
  coop() {
    this.w.startExpedition(this.me);
  }
  raid() {
    this.w.startRaidCharter(this.me);
  }
  invite() {
    this.w.inviteExpedition(this.me);
  }
  social(op, id) {
    this.w.socialAction(this.me, op, id);
  }
  hosted(op) {
    this.w.hostedAction(this.me, op);
  }
  story(op, id) {
    if (op === 'hint') this.w.relicHint(this.me, id);
    else if (op === 'trade') this.w.relicTrade(this.me, id);
  }
  upgrade(i) {
    this.w.upgrade(this.me, i);
  }
  title(id) {
    this.w.setAchievementTitle(this.me, id);
  }
  chat() {}
  feat(msg) {
    featureInput(this.w, this.me, msg);
  }
  frame(dt) {
    const fx = [];
    if (this.paused) dt = 0;
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= STEP) {
      this.w.tick(STEP);
      fx.push(...this.w.fx);
      if (fx.length > BACKLOG) fx.splice(0, fx.length - BACKLOG);
      this.w.flush();
      this.acc -= STEP;
    }
    return { snap: this.w.snapshot(), me: this.me && this.w.mine(this.me), fx };
  }
}
