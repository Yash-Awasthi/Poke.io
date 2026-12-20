import { questlineDefaults } from '../../shared/questline.js';
import { achievementDefaults } from '../../shared/achievements.js';
import { clubDefaults } from '../../shared/clubs.js';
import { CANDY, candyDefaults, candyLevelDefaults, candyCount, candyBonus as candyBonusOf, candyStartLevel, candyAdd as addCandy, candyBuy as buyCandy } from '../../shared/candy.js';
import { researchDefaults } from '../../shared/research.js';
import { researchStopDefaults } from '../../shared/researchStops.js';
import { eggPouchDefaults } from '../../shared/eggs.js';
import { medalDefaults } from '../../shared/activities.js';
import { climateCodexDefaults } from '../../shared/climates.js';
import { coopMedalDefaults } from '../../shared/coop.js';
import { migrateProfile, PROFILE_SCHEMA_VERSION, profileSchemaOk } from '../../shared/profileMigrate.js';
// Trainer profile kept in this browser: Pokédex, unlocked starters, per-line catch mastery, shiny unlocks, lifetime stats.
const KEY = 'pokeio-profile';
export const STARTERS = [
  'bulbasaur',
  'charmander',
  'squirtle',
  'chikorita',
  'cyndaquil',
  'totodile',
  'treecko',
  'torchic',
  'mudkip',
  'turtwig',
  'chimchar',
  'piplup',
  'snivy',
  'tepig',
  'oshawott',
  'chespin',
  'fennekin',
  'froakie',
  'rowlet',
  'litten',
  'popplio',
  'grookey',
  'scorbunny',
  'sobble',
  'sprigatito',
  'fuecoco',
  'quaxly',
  'pichu',
  'eevee',
];
export const SHINY_AT = 10;

export class Profile {
  constructor(data) {
    this.d = data;
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {}
    const migrated = migrateProfile(saved);
    this.p = { seen: {}, caught: {}, lines: {}, shiny: {}, best: 0, kos: 0, wins: 0, raids: 0, games: 0, ...migrated.profile };
    this.migrated = migrated.changed;
    this.migrateInfo = { from: migrated.from, to: migrated.to };
    // BR-QUESTLINE: region trail ledger; legacy or malformed saved values collapse to a clean object.
    this.p.questlines = questlineDefaults(this.p.questlines);
    // BR-ACHIEVEMENTS: unlocked milestones and the selected title; legacy or malformed values collapse cleanly.
    this.p.achievements = achievementDefaults(this.p.achievements);
    // BR-CLUBS: active club and claimed goal masks; legacy or malformed values collapse cleanly.
    this.p.clubs = clubDefaults(this.p.clubs);
    // BR-EGGS-b: species candy counts, starting-level bonuses and today's deterministic research ledger.
    this.p.candy = candyDefaults(this.p.candy);
    this.p.candyLv = candyLevelDefaults(this.p.candyLv);
    this.p.research = researchDefaults(this.p.research);
    // BR-RESSTOPS: per-town research stop claim timestamps (seconds) for the 120 s cooldown.
    this.p.stops = researchStopDefaults(this.p.stops);
    // BR-EGGS-S3: persisted egg pouch (incubator, waiting eggs, hatched count, boost stock) synced with the server.
    this.p.eggs = eggPouchDefaults(this.p.eggs);
    // BR-ACTIVITIES-S2: lifetime activity medal counts earned from world medal fx.
    this.p.medals = medalDefaults(this.p.medals);
    // BR-CLIMATE-S3: persistent seasonal climate codex and regional climate survey masks.
    this.p.climateCodex = climateCodexDefaults(this.p.climateCodex);
    // BR-COOP-S2: expedition medal ledger and clear counters.
    this.p.coopMedals = coopMedalDefaults(this.p.coopMedals);
    this.dirty = false;
    this.dirty = this.dirty || migrated.changed;
  }

  save() {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.p));
    } catch {}
  }

  root(sp) {
    let s = sp;
    while (this.d.species[s]?.from && this.d.species[this.d.species[s].from]) s = this.d.species[s].from;
    return s;
  }
  unlocked(sp) {
    return STARTERS.includes(sp) || (this.p.lines[sp] || 0) > 0;
  }
  catches(sp) {
    return this.p.lines[this.root(sp)] || 0;
  }
  // 1, 3, 7, 15, 31 catches of a line give mastery 1-5; each level pre-unlocks 8 more levels of its learnset.
  mastery(sp) {
    return Math.min(5, Math.floor(Math.log2(this.catches(sp) + 1)));
  }
  shinyOk(sp) {
    return !!this.p.shiny[this.root(sp)] || this.catches(sp) >= SHINY_AT;
  }
  starterIds() {
    return Object.keys(this.d.species).filter(sp => this.unlocked(sp) && this.d.pokemon[this.d.species[sp].base] && !this.d.species[sp].from);
  }

  see(sp) {
    if (!this.p.seen[sp]) {
      this.p.seen[sp] = 1;
      this.dirty = true;
    }
  }

  // Returns a list of milestone messages so the UI can celebrate them.
  caught(sp, shiny) {
    const r = this.root(sp),
      news = [],
      before = this.p.lines[r] || 0,
      mBefore = this.mastery(r),
      shinyBefore = this.shinyOk(r);
    this.see(sp);
    this.p.caught[sp] = (this.p.caught[sp] || 0) + 1;
    this.p.lines[r] = before + 1;
    // BR-EGGS-b: catching a species line also earns its candy (dirty is set below).
    addCandy(this.p.candy, r, CANDY.catch);
    if (shiny) this.p.shiny[r] = 1;
    const name = this.d.species[r].n;
    if (!before && !STARTERS.includes(r)) news.push(`${name} unlocked as a starter!`);
    if (this.mastery(r) > mBefore) news.push(`${name} mastery ${'★'.repeat(this.mastery(r))}: starts with stronger moves!`);
    if (this.shinyOk(r) && !shinyBefore) news.push(`Shiny ${name} unlocked!`);
    this.dirty = true;
    return news;
  }

  // BR-EGGS-b species candy: counts per species-line root, spending 10 for +1 starting level up to +5.
  candy(sp) {
    return candyCount(this.p.candy, this.root(sp));
  }
  candyBonus(sp) {
    return candyBonusOf(this.p.candyLv, this.root(sp));
  }
  candyStart(sp) {
    return candyStartLevel(this.p.candyLv, this.root(sp));
  }
  candyAdd(sp, n) {
    const r = this.root(sp),
      added = addCandy(this.p.candy, r, n);
    if (added > 0) this.dirty = true;
    return added;
  }
  candyBuy(sp) {
    this.p.candy = candyDefaults(this.p.candy);
    this.p.candyLv = candyLevelDefaults(this.p.candyLv);
    const res = buyCandy(this.p.candy, this.p.candyLv, this.root(sp));
    if (res.ok) this.dirty = true;
    return res;
  }
  badges(region) {
    return this.p.badges?.[region] || [];
  }
  badge(region, idx) {
    const b = ((this.p.badges ??= {})[region] ??= []);
    if (!b.includes(idx)) {
      b.push(idx);
      this.dirty = true;
    }
  }
  champion(region) {
    (this.p.champs ??= {})[region] = (this.p.champs[region] || 0) + 1;
    this.dirty = true;
  }
  champs(region) {
    return this.p.champs?.[region] || 0;
  }

  bump(k, v = 1) {
    this.p[k] = (this.p[k] || 0) + v;
    this.dirty = true;
  }
  best(lvl) {
    if (lvl > this.p.best) {
      this.p.best = lvl;
      this.dirty = true;
    }
  }
}
