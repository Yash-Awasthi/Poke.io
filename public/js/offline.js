import { randomSeed } from '/shared/sim.js';
import { SoloWorld } from '/shared/solo.js';
import { landSeed } from '/shared/endless.js';
import { WORLD } from '/shared/map.js';
import { featureInput } from '/shared/features/registry.js';
import { bumpEpoch, inputEpoch } from '/shared/world/core-input.js';

const STEP = 1 / 60;
const BACKLOG = 96; // FX_CAPS.backlog: keep at most 96 unrendered fx events, dropping oldest
const MAX_LANDS = 3; // lands kept as they were left; older ones regrow from their seed
const MAX_ERRORS = 8;
const MAX_ACTION = 40;

export const ERR_TEXT = {
  'stale-epoch': 'Respawned: stale input dropped.',
  'duplicate-q': 'Input already applied.',
  'bad-input': 'Invalid input ignored.',
  illegal: 'Action not legal.',
};

function validInput(i) {
  if (!i || typeof i !== 'object' || Array.isArray(i)) return false;
  if (!Number.isFinite(i.ix) || !Number.isFinite(i.iy) || !Number.isFinite(i.aim)) return false;
  if (i.ad !== undefined && !Number.isFinite(i.ad)) return false;
  if (!Number.isInteger(i.use) || i.use < -1 || i.use > 3) return false;
  return true;
}

function validSpawn(sp) {
  if (sp === null || sp === undefined) return false;
  if (typeof sp === 'number') return Number.isFinite(sp);
  if (typeof sp === 'string') return sp.length > 0 && sp.length <= MAX_ACTION;
  return typeof sp === 'object';
}

export class Offline {
  constructor(data, name, sp, mode = 'ffa', opts = {}) {
    this.w = new SoloWorld(data, { mode, quiet: !!opts.quiet, teams: !!opts.teams, seed: opts.seed ?? randomSeed(), trainers: opts.trainers !== false });
    this.me = name === null ? null : this.w.addPlayer(name, sp, { opts });
    this.w.addBots(mode === 'br' ? 19 : 24);
    this.make = { data, mode, opts };
    this.land = { base: this.w.seed, sx: 0, sy: 0 };
    this.lands = new Map();
    this.map = this.w.world;
    this.towns = this.w.towns;
    this.orbs = this.w.orbs;
    this.acc = 0;
    this.lan = false;
    this.q = 0;
    this.epoch = 0;
    this.errors = [];
    this.lastErr = null;
  }
  // Walking off the edge of a land leads into the next one. Coordinates shift by exactly one land, so nothing jumps.
  cross() {
    const p = this.me;
    if (!p || p.dead || p.duel || !this.map.endless) return false;
    const step = v => (v < 0 ? -1 : v >= WORLD ? 1 : 0),
      dx = step(p.x),
      dy = step(p.y);
    if (!dx && !dy) return false;
    const { data, mode, opts } = this.make,
      { base, sx, sy } = this.land;
    this.lands.set(sx + ',' + sy, { w: this.w, local: this.w.localOf(p) });
    this.w.removePlayer(p.id);
    this.land = { base, sx: sx + dx, sy: sy + dy };
    const key = this.land.sx + ',' + this.land.sy,
      seen = this.lands.get(key);
    this.lands.delete(key);
    while (this.lands.size > MAX_LANDS) this.lands.delete(this.lands.keys().next().value);
    this.w = seen?.w ?? new SoloWorld(data, { mode, quiet: !!opts.quiet, teams: !!opts.teams, seed: landSeed(base, this.land.sx, this.land.sy), trainers: opts.trainers !== false, land: this.land });
    this.me = this.w.arrive(p, p.x - dx * WORLD, p.y - dy * WORLD, seen?.local);
    if (!seen) this.w.addBots(24);
    this.map = this.w.world;
    this.towns = this.w.towns;
    this.orbs = this.w.orbs;
    this.epoch = inputEpoch(this.me);
    this.shift = { dx: dx * WORLD, dy: dy * WORLD };
    return true;
  }
  swapHeld() {
    return this.w.swapHeld(this.me);
  }
  heldNear() {
    return this.me && !this.me.dead ? this.w.heldNear(this.me) : null;
  }
  pushErr(c, extra) {
    const err = { c, q: this.q, e: this.epoch, s: ERR_TEXT[c] || ERR_TEXT.illegal, ...extra };
    this.errors.push(err);
    if (this.errors.length > MAX_ERRORS) this.errors.splice(0, this.errors.length - MAX_ERRORS);
    this.lastErr = err;
    return err;
  }
  takeErrors() {
    return this.errors.splice(0);
  }
  clearErrors() {
    this.errors.length = 0;
    this.lastErr = null;
  }
  input(i) {
    if (!this.me) {
      this.pushErr('bad-input');
      return false;
    }
    if (!validInput(i)) {
      this.pushErr('bad-input');
      return false;
    }
    this.q += 1;
    const ok = this.w.setInput(this.me, { ...i, q: this.q, n: 0, e: this.epoch });
    if (ok === false) {
      const c = this.epoch !== inputEpoch(this.me) ? 'stale-epoch' : 'duplicate-q';
      this.pushErr(c);
      return false;
    }
    return true;
  }
  learn(slot) {
    this.w.learnMove(this.me, slot);
  }
  respawn(sp, opts) {
    if (!this.me) return false;
    if (!validSpawn(sp)) {
      this.pushErr('bad-input');
      return false;
    }
    this.w.respawn(this.me, sp, opts);
    bumpEpoch(this.me);
    this.epoch = inputEpoch(this.me);
    return true;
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
    if (!msg || typeof msg !== 'object' || typeof msg.f !== 'string' || msg.f.length === 0 || msg.f.length > MAX_ACTION) {
      this.pushErr('bad-input');
      return false;
    }
    const ok = featureInput(this.w, this.me, msg);
    if (ok === false) {
      this.pushErr('unknown-action');
      return false;
    }
    return ok;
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
      if (this.cross()) break;
    }
    return { snap: this.w.snapshot(), me: this.me && this.w.mine(this.me), fx };
  }
}
