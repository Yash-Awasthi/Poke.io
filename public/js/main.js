import { starterList, REGIONS, BIOMES, FLY_COST, PARTY_MAX, PC_MAX } from '/shared/sim.js';
import { cooldown, prep, KIND, NATURES, natureMul, UPGRADE_MAX } from '/shared/rules.js';
import { ABIL, pickAbility } from '/shared/abilities.js';
import { HELD } from '/shared/items.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { Offline } from './offline.js';
import { concernsMe, feedConcernsMe, routeText } from './relevance.js';
import { elementInfo } from '/shared/elements.js';
import { Net } from './net.js';
import { featureOnSnapshot, featureOnEvent, featureKey, featurePanel } from './features/registry.js';
import { Audio } from './audio.js';
import { evolutionStage, cueForEvent } from './sound.js';
import { Profile, SHINY_AT } from './profile.js';
import { Quests } from './quests.js';
import { setupCanvas, canvasScale } from './canvas.js';
import { leader } from './spectate.js';
import { newRun, step, metres, rank, label, parseRuns } from './runs.js';
import { dailySeed, dailyStarters, dayKey } from '/shared/daily.js';
import { signatureMoveId } from '/shared/signatures.js';
import { traitInfo } from '/shared/personality.js';
import { bondInfo } from '/shared/friendship.js';
import { moveRows } from './movelist.js';
import { regionRows } from './worldmap.js';
import { stampRows, composeShot } from './share.js';
import { prefersReducedMotion, motionMode, nextMotion } from './feedback.js';
import { THEME, MOTION, TYPE_UI, STATUS_UI, typeUi, statusUi, paintType, clearType } from './tokens.js';
import { QUESTLINE, QUESTLINE_BADGES, QUESTLINE_FEED, questlineClaim, questlineHostedClear, questlineJournal, questlineProgress, questlineRecord, questlineStamp } from '/shared/questline.js';
import { RACE, CIRCUIT, FISHING, CONTEST, BRACKET, MEDALS, MEDAL_FEED, routeHint, medalDefaults, medalAdd, medalCount, medalTotal, medalPoints } from '/shared/activities.js';
import { BASE, BASE_CRAFTS, BASE_DECOR, CAMP, baseCraft, baseRadius } from '/shared/bases.js';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_FEED,
  COSMETICS,
  achievementCosmetic,
  achievementEarn,
  achievementEquip,
  achievementEquipCosmetic,
  achievementDefaults,
  achievementProgress,
  achievementRegions,
  achievementShowcase,
  achievementStats,
  achievementTitle,
  regionProgress,
} from '/shared/achievements.js';
import { SOCIAL } from '/shared/social.js';
import { STORY, relicJournal } from '/shared/story.js';
import { CLUBS, CLUB_FEED, clubClaim, clubDefaults, clubJoin, clubLeave, clubProgress } from '/shared/clubs.js';
import { CANDY, CANDY_FEED } from '/shared/candy.js';
import { RESEARCH, RESEARCH_FEED, RESEARCH_RULE } from '/shared/research.js';
import { Research } from './research.js';
import { RESEARCH_STOP, RESEARCH_STOP_FEED, claimResearchStop, researchStops } from '/shared/researchStops.js';
import {
  climateById,
  CLIMATES,
  CLIMATE_AMBIENT,
  CLIMATE_STORY,
  CLIMATE_CODEX_RULE,
  CLIMATE_FEED,
  SEASON,
  climateAmbientCue,
  climateCodexDefaults,
  climateCodexSee,
  climateStoryProgress,
  climateSurveyProgress,
  seasonPhase,
  seasonName,
  seasonIndex,
  climateLevelShift,
} from '/shared/climates.js';
import { EGG, EGG_TIER_BY_ID, EGG_BOOSTS, EGG_BOOST_BY_ID, EGG_GIFT, eggPouchDefaults, eggProgress } from '/shared/eggs.js';
import { drawEgg, EGG_SPRITE } from './art/eggs.js';
import { COOP_CHARTERS, COOP_MEDAL_FEED, COOP_MEDAL_RULE, coopMedalDefaults, coopMedalProgress, coopMedalRecord } from '/shared/coop.js';
import { HERD } from '/shared/herds.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
// HUD writes go through these so a missing node skips the update instead of stopping the frame loop.
const setText = (sel, text) => {
  const e = $(sel);
  if (e) e.textContent = text;
};
const setStyle = (sel, prop, val) => {
  const e = $(sel);
  if (e) e.style[prop] = val;
};
const store = {
  get: k => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};
// Minimal dialog focus: remember the opener, move focus to the first control on open, restore the opener on close.
const dialogOpeners = new Map();
function focusDialog(box) {
  if (!box) return;
  dialogOpeners.set(box, document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const controls = box.querySelectorAll('button, input, select, textarea, a[href], [tabindex]');
  const first = [...controls].find(c => !c.disabled && c.tabIndex !== -1 && !c.closest('[hidden]'));
  if (first) first.focus({ preventScroll: true });
  else {
    box.setAttribute('tabindex', '-1');
    box.focus({ preventScroll: true });
  }
}
function blurDialog(box) {
  if (!box) return;
  const opener = dialogOpeners.get(box);
  dialogOpeners.delete(box);
  if (opener && opener.isConnected && !opener.closest('[hidden]') && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
  else if (document.activeElement === box) box.blur();
}

const data = prep(await (await fetch('/data/game.json')).json());
const profile = new Profile(data);
const quests = new Quests(profile);
const research = new Research(profile);
const saved = (() => {
  try {
    const v = JSON.parse(store.get('settings') || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
})();
const settings = {
  music: 1,
  sfx: 1,
  cries: 1,
  particles: 'high',
  shake: true,
  names: true,
  quiet: false,
  motion: prefersReducedMotion(typeof matchMedia === 'function' ? matchMedia : null),
  motionUser: false,
  ...saved,
};
// Missing or malformed saved cry levels fall back to the default; a stored 0 stays 0, and out-of-range numbers clamp.
if (typeof settings.cries !== 'number' || !Number.isFinite(settings.cries)) settings.cries = 1;
else settings.cries = Math.min(1, Math.max(0, settings.cries));
// A stored motion choice without motionUser is a legacy user override; only an explicit toggle sets motionUser.
if (Object.prototype.hasOwnProperty.call(saved, 'motion') && !('motionUser' in saved)) settings.motionUser = true;
document.documentElement.dataset.motion = motionMode(settings);
$('#setMotion').checked = !!settings.motion;
const STAT_NAMES = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
const KIND_HELP = {
  self: 'Buffs or heals yourself',
  shield: 'Blocks all damage briefly',
  weather: 'Your aura boosts matching-type moves 1.5x for 20s',
  zone: 'Leaves a damaging zone at the cursor',
  strike: 'Calls down a delayed hit at the cursor',
  aoe: 'Hits everything around you',
  quake: 'Ground shockwave around you',
  proj: 'Shoots toward the cursor',
  multi: 'Fires a spread volley',
  beam: 'Instant line that pierces every target',
  melee: 'Dashes forward and strikes up close',
  heal: 'Heals you or your allies over time',
};
const spriteId = form => {
  const p = data.pokemon[form];
  return p.img ? p.id : (p.imgOf ?? p.id);
};
// Regional Pokédexes for regions with their own range, plus the National Dex.
const DEX_TABS = [...REGIONS.slice(0, 10).map(r => [r.n, r.gen]), ['National', [[1, 1025]]]];
const dexId = sp => data.pokemon[data.species[sp].base].id;
const pickable = [...starterList(data), ...Object.keys(data.species).filter(n => data.species[n].leg && !data.species[n].from && data.pokemon[data.species[n].base])].sort(
  (a, b) => dexId(a) - dexId(b),
);

const audio = new Audio();
// Read-only presentation bridge for client features (#58): forwards text to the existing dialog,
// banner, feed and toast channels without exposing their private queues. Features must not mutate it.
const presentationQueue = Object.freeze({
  say: s => say(s),
  feed: (s, hot) => feed(s, hot),
  banner: s => banner(s),
  toast: s => toast(s),
});
const renderer = new Renderer($('#game'), $('#mini'), data);
const moveBtns = [...document.querySelectorAll('#moves .move')];
const input = new Input($('#game'), moveBtns);
input.bindDodge($('#dodgeBtn'));
input.bindCatch($('#catchBtn'));
const UP_KEYS = ['5', '6', '7', '8', '9', '0'];
const upBtns = STAT_NAMES.map((n, i) => {
  const b = el('button', 'up');
  b.onclick = () => src?.upgrade(i);
  $('#upList').append(b);
  return b;
});
renderer.opts = settings;
audio.setMix({ music: settings.music, sfx: settings.sfx, cries: settings.cries });
let src = null,
  attract = null,
  chosen = profile.unlocked(store.get('sp')) ? store.get('sp') : null,
  wantShiny = store.get('shiny') === '1';
$('#name').value = store.get('name') || '';
$('#controls').value = store.get('controls') || 'follow';

// BR-SIGNATURE: signature move lookup for the move bar, Info card and cast narration. Form keys win over species keys,
// results (misses included) are cached per key, and a missing, junk or throwing lookup yields null so the frame loop never stops.
const SIG_TITLE = 'Signature move (+25% power, +crit)';
const sigCache = new Map();
function sigMove(key) {
  if (typeof key !== 'string' || !key) return null;
  if (sigCache.has(key)) return sigCache.get(key);
  let id = null;
  try {
    if (typeof signatureMoveId === 'function') {
      const got = signatureMoveId(data, key);
      if (typeof got === 'string' && data.moves && Object.hasOwn(data.moves, got) && data.moves[got]) id = got;
    }
  } catch {
    id = null;
  }
  sigCache.set(key, id);
  return id;
}
function sigFor(p, me) {
  const key = (typeof p?.f === 'string' && p.f) || (typeof me?.form === 'string' && me.form) || (typeof p?.sp === 'string' && p.sp) || (typeof me?.sp === 'string' && me.sp) || '';
  return sigMove(key);
}

// BR-PERSONALITY: trait display read for the Info card, HUD badge, party slots and move tips. shared/personality.js
// traitInfo(tr) returns a fresh { id, n, d } and answers unknown or prototype keys with id 'unknown'; anything that
// does not resolve to a named trait is null here so legacy snapshots without tr render exactly as before.
function traitRead(tr) {
  if (typeof tr !== 'string' || !tr) return null;
  try {
    const info = traitInfo(tr);
    if (!info || info.id === 'unknown') return null;
    const name = typeof info.n === 'string' ? info.n.trim() : '',
      desc = typeof info.d === 'string' ? info.d.trim() : '';
    return name ? { name, desc } : null;
  } catch {
    return null;
  }
}
function traitText(tr) {
  const t = traitRead(tr);
  if (!t) return '';
  return t.desc ? `Trait: ${t.name} — ${t.desc}` : `Trait: ${t.name}`;
}

// BR-FRIENDSHIP: bond display read for the Info card, HUD badge and party slot tooltips. shared/friendship.js
// bondValue accepts only finite numbers and clamps them to an integer 0..255 (floor, like clampBond); anything else
// is null so legacy snapshots without bd leave the HUD badge, party title and setOnce keys exactly as before.
function bondValue(bd) {
  if (typeof bd !== 'number' || !Number.isFinite(bd)) return null;
  return Math.max(0, Math.min(255, Math.floor(bd)));
}
// Landed bondInfo(value) returns { bd, id, n, d, next, perks }; the reader also tolerates { tier/name/label/title,
// desc/perks/reward/r/e } and ignores the 'unknown' sentinel. A missing, throwing or 'unknown' lookup still yields a
// readable Bond: <value>/255 line (name and perks empty).
function bondRead(bd) {
  const value = bondValue(bd);
  if (value === null) return null;
  const fallback = { value, key: 'bond', name: '', perks: '' };
  let info = null;
  try {
    if (typeof bondInfo === 'function') info = bondInfo(value);
  } catch {
    info = null;
  }
  if (!info) return fallback;
  if (typeof info === 'string') {
    const name = info.trim();
    return name && name.toLowerCase() !== 'unknown' ? { value, key: name, name, perks: '' } : fallback;
  }
  if (typeof info !== 'object') return fallback;
  try {
    if (info.id === 'unknown' || info.tier === 'unknown') return fallback;
    const pick = keys => {
      for (const k of keys) {
        const v = info[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
        if (Array.isArray(v)) {
          const list = v
            .filter(x => typeof x === 'string')
            .map(x => x.trim())
            .filter(Boolean);
          if (list.length) return list.join(', ');
        }
      }
      return '';
    };
    const name = pick(['n', 'name', 'label', 'title']),
      perks = pick(['d', 'desc', 'perks', 'reward', 'r', 'e']);
    if (!name && !perks) return fallback;
    const id = typeof info.id === 'string' && info.id.trim() ? info.id.trim() : '';
    return { value, key: id || name || 'bond', name, perks };
  } catch {
    return fallback;
  }
}
// Info line wording: Bond: <bd>/255 — <Tier> (<perks>); a non-numeric bd (e.g. NaN) reads as 0 like an old snapshot.
function bondLine(bd) {
  const b = bondRead(bd) ?? bondRead(0);
  if (!b.name) return `Bond: ${b.value}/255`;
  return b.perks ? `Bond: ${b.value}/255 — ${b.name} (${b.perks})` : `Bond: ${b.value}/255 — ${b.name}`;
}
// HUD badge and party slot tooltips repeat the same wording as the Info line.
function bondTip(bd) {
  return bondLine(bd);
}

function card(form, live) {
  const p = data.pokemon[form],
    s = data.species[p.sp],
    ab = pickAbility(p.ab),
    info = data.abilities[ab] || {};
  const box = el('div', 'card'),
    head = el('div', 'head'),
    img = el('img');
  img.src = `/sprites/${spriteId(form)}.png`;
  img.alt = '';
  const title = el('div');
  title.append(el('b', '', `#${String(p.id).padStart(4, '0')} ${s.n}${s.leg ? ' ★' : ''}`));
  const types = el('div', 'types');
  for (const t of p.t) {
    const b = el('span', 'badge', TYPE_UI[t] ? typeUi(t).code : String(t).slice(0, 3).toUpperCase());
    if (TYPE_UI[t]) paintType(b, t);
    types.append(b);
  }
  const home = REGIONS.find(r => r.gen.some(([lo, hi]) => p.id >= lo && p.id <= hi));
  title.append(types, el('div', 'dim', `${(p.h / 10).toFixed(1)} m · ${(p.w / 10).toFixed(1)} kg · ${s.g.replace(/-/g, ' ')} growth${home ? ' · ' + home.n : ''}`));
  head.append(img, title);
  const abl = el('div', 'ab');
  abl.append(el('b', '', `${info.n || ab}${ABIL[ab] ? '' : ' (no effect yet)'}: `), info.e || '');
  const stats = el('div', 'stats');
  p.s.forEach((v, i) => {
    const row = el('div', 'stat'),
      bar = el('i');
    bar.style.width = `${Math.min(100, v / 2)}%`;
    bar.className = v >= 100 ? 'hi' : v >= 70 ? 'mid' : 'lo';
    row.append(el('span', '', STAT_NAMES[i]), el('span', 'bar2', ''), el('span', 'num', live && i ? `${v} (${live.stat[i - 1]})` : `${v}`));
    row.children[1].append(bar);
    stats.append(row);
  });
  stats.append(el('div', 'dim', `Base total ${p.s.reduce((a, b) => a + b, 0)}`));
  box.append(head, abl, stats);
  if (live) {
    const n = live.nat,
      plus = [0, 1, 2, 3, 4].find(i => natureMul(n, i) > 1),
      minus = [0, 1, 2, 3, 4].find(i => natureMul(n, i) < 1);
    box.append(el('div', 'dim', `Nature: ${NATURES[n]}${plus !== undefined ? ` (+${STAT_NAMES[plus + 1]} −${STAT_NAMES[minus + 1]})` : ' (neutral)'} · IVs ${live.iv.join('/')}`));
    const tr = traitRead(live.tr);
    if (tr) box.append(el('div', 'dim', traitText(live.tr)));
    // BR-FRIENDSHIP: every live Pokémon shows its bond; legacy snapshots without bd read as 0/255
    box.append(el('div', 'dim', bondLine(live.bd ?? 0)));
    // BR-EXPLORE: discovered site count; legacy snapshots without disc/ds append nothing
    const sites = siteCount(live);
    if (sites !== null) box.append(el('div', 'dim', `Sites discovered: ${sites}`));
    // BR-STORY: regional relic count; legacy snapshots without relics/rs append nothing.
    const relics = relicCount(live);
    if (relics !== null) box.append(el('div', 'dim', `Relics discovered: ${relics}/${relicTotal(live)}`));
    // BR-ACHIEVEMENTS: equipped title from the profile ledger, appended only when one is selected.
    const title = profile?.p?.achievements ? achievementTitle(profile.p.achievements) : null;
    if (title) box.append(el('div', 'dim', `Title: ${title.n}`));
    // BR-ACTIVITIES-S2: medal summary on the Info card, shown only once at least one medal is owned.
    if (profile?.p?.medals && medalTotal(profile.p.medals) > 0) box.append(el('div', 'dim', `Medals: ${medalTotal(profile.p.medals)} (${medalPoints(profile.p.medals)} activity pts)`));
    // BR-ACHIEVEMENTS-S2: worn cosmetic flair from the achievements ledger.
    const flair = profile?.p?.achievements ? achievementCosmetic(profile.p.achievements) : null;
    if (flair) box.append(el('div', 'dim', `Flair: ${flair.n}`));
    // BR-CLUBS: active club on the Info card.
    const clubNow = profile?.p?.clubs ? clubProgress(profile.p.clubs, profile.p) : null;
    if (clubNow) box.append(el('div', 'dim', `Club: ${clubNow.name}`));
    if (live.incubator)
      box.append(
        el(
          'div',
          'dim',
          `Egg: ${live.incubator.src || 'wild'} - ${Math.round(live.incubator.walked)}/${live.incubator.need} px walked${live.eggs ? ` - ${live.eggs} waiting` : ''}${live.hatched ? ` - ${live.hatched} hatched` : ''}`,
        ),
      );
    else if ((live.eggs ?? 0) > 0 || (live.hatched ?? 0) > 0) box.append(el('div', 'dim', `Eggs: ${live.eggs ?? 0}/${EGG.max} waiting - ${live.hatched ?? 0} hatched`));
    box.append(el('div', 'dim', `Upgrades: ${live.up.map((u, i) => `${STAT_NAMES[i]} ${u}`).join(' · ')}`));
    if (live.item) box.append(el('div', 'dim', `Holding ${HELD[live.item].n}: ${HELD[live.item].e}`));
  } else {
    const m = profile.mastery(p.sp),
      c = profile.catches(p.sp);
    box.append(el('div', 'mast', `Mastery ${'★'.repeat(m)}${'☆'.repeat(5 - m)} · caught ${c} · starts knowing moves up to Lv${5 + m * 8}`));
    box.append(el('div', 'dim', profile.shinyOk(p.sp) ? '✦ Shiny unlocked' : `✦ Shiny unlocks at ${SHINY_AT} catches of this line`));
  }
  const evo = s.evo?.map(e => `${data.species[e.to].n} (${e.lvl ? 'Lv' + e.lvl : e.item.replace(/-/g, ' ')})`).join(', ');
  if (evo) box.append(el('div', 'dim', `Evolves: ${evo}`));
  if (s.mega.length || s.gmax) box.append(el('div', 'dim', `${s.mega.length ? 'Can Mega Evolve. ' : ''}${s.gmax ? 'Has a Gigantamax form.' : ''}`));
  const best = [...new Map(p.m.map(([l, mv]) => [mv, l]))]
    .filter(([mv]) => data.moves[mv].p)
    .sort((a, b) => data.moves[b[0]].p - data.moves[a[0]].p)
    .slice(0, 4);
  if (best.length) box.append(el('div', 'dim', `Signature moves: ${best.map(([mv, l]) => `${data.moves[mv].n} (Lv${l})`).join(', ')}`));
  // BR-SIGNATURE: the line's real signature move from the shared lookup, shown next to the top-power list above.
  const sigId = sigMove(form);
  if (sigId) box.append(el('div', 'dim', `★ Signature move: ${data.moves[sigId].n} (+25% power, +crit stage)`));
  // BR-EGGS-b: species candy, starting-level bonus and a spend button on the Pokemon card.
  if (form && profile?.p && typeof profile.candy === 'function') {
    const base = profile.root(form),
      cn = profile.candy(base),
      cb = profile.candyBonus(base),
      row = el('div', 'dim');
    row.append(`Species candy: ${cn} - starting level Lv${profile.candyStart(base)} (+${cb}/${CANDY.maxBonus}) `);
    if (cb < CANDY.maxBonus) {
      const b = el('button', 'btn small', `Spend ${CANDY.cost} candy (+1 start)`);
      b.disabled = cn < CANDY.cost;
      b.title = `Spend ${CANDY.cost} ${data.species[base]?.n || base} candy to raise its starting level by 1 (max +${CANDY.maxBonus})`;
      b.onclick = ev => {
        ev.stopPropagation();
        const res = profile.candyBuy(base);
        if (res.ok) {
          say(CANDY_FEED.spend(data.species[base]?.n || base, res.startLevel));
          profile.save();
          const info = $('#info');
          if (info && !info.hidden) showInfo(info, form, live);
        } else {
          say(res.reason === 'max' ? CANDY_FEED.max : CANDY_FEED.low);
        }
        renderQuests();
      };
      row.append(b);
    }
    box.append(row);
  }
  box.append(moveList(form, live));
  return box;
}

// The whole learnset, not just the four in hand: level, type, kind, power and the cooldown the sim will apply.
function moveList(form, live) {
  const rows = moveRows(data, form);
  const box = el('div', 'movelist');
  if (!rows.length) return box;
  const now = new Set(live?.moves || []);
  box.append(el('div', 'mvHead', `Moves (${rows.length}) — level · type · kind · power · cooldown · own/tutor/off-type marked`));
  const table = el('div', 'mvRows');
  for (const r of rows) {
    const known = now.has(r.name);
    const row = el('div', 'mvRow' + (known ? ' known' : '') + (r.ownType ? ' own' : ' off'));
    const badge = el('span', 'badge', TYPE_UI[r.type] ? typeUi(r.type).code : String(r.type).slice(0, 3).toUpperCase());
    if (TYPE_UI[r.type]) paintType(badge, r.type);
    row.append(
      el('span', 'mvLvl', `Lv${r.lvl}`),
      badge,
      el('span', 'mvName', `${known ? '✓ ' : ''}${r.title}`),
      el('span', 'mvKind', `${r.kind} · ${r.tutor ? 'tutor' : r.ownType ? 'own' : 'off-type'}`),
      el('span', 'mvPow', r.power ? String(r.power) : '—'),
      el('span', 'mvCd', `${r.cd}s`),
    );
    table.append(row);
  }
  box.append(table);
  return box;
}

function showInfo(root, form, live) {
  root.textContent = '';
  if (form) root.append(card(form, live));
}

const pickers = [];
function picker(root, label) {
  const head = el('div', 'pickHead'),
    search = el('input'),
    grid = el('div', 'grid'),
    count = el('span', 'dim');
  search.placeholder = 'Search Pokémon...';
  search.setAttribute('aria-label', 'Search Pokémon');
  head.append(search, count);
  root.append(head, grid);
  const buttons = pickable.map(sp => {
    const s = data.species[sp],
      b = el('button', 'mon'),
      img = el('img');
    img.loading = 'lazy';
    img.src = `/sprites/${spriteId(s.base)}.png`;
    img.alt = '';
    b.append(img, el('span', '', s.n));
    b.onclick = () => profile.unlocked(sp) && select(sp);
    grid.append(b);
    return [sp, b];
  });
  const refresh = () => {
    let n = 0;
    for (const [sp, b] of buttons) {
      const ok = profile.unlocked(sp);
      n += ok;
      b.classList.toggle('locked', !ok);
      b.title = ok ? '' : 'Catch one to unlock';
      b.querySelector('span').textContent = ok || profile.p.seen[sp] ? data.species[sp].n : '???';
    }
    count.textContent = `${n}/${buttons.length} unlocked`;
  };
  const select = sp => {
    chosen = sp;
    store.set('sp', sp ?? '');
    for (const p of pickers) p.mark(sp);
  };
  const mark = sp => {
    for (const [s, b] of buttons) {
      b.classList.toggle('sel', s === sp);
      b.setAttribute('aria-pressed', s === sp ? 'true' : 'false');
    }
    document.querySelectorAll('.chosen').forEach(c => {
      c.textContent = sp ? data.species[sp].n : 'Random';
    });
    const info = root.parentElement.querySelector('.pickInfo');
    if (info) showInfo(info, sp && data.species[sp].base);
    document.querySelectorAll('.shinyRow').forEach(r => {
      r.hidden = !sp || !profile.shinyOk(sp);
    });
  };
  search.oninput = () => {
    const q = search.value.toLowerCase();
    for (const [sp, b] of buttons) b.hidden = q && !data.species[sp].n.toLowerCase().includes(q);
  };
  pickers.push({ mark, refresh });
  refresh();
  mark(chosen);
  label && (label.onclick = () => select(null));
}
picker($('#menuPicker'), $('#randomBtn'));
picker($('#deathPicker'));
document.querySelectorAll('.shinyToggle').forEach(t => {
  t.checked = wantShiny;
  t.onchange = () => {
    wantShiny = t.checked;
    store.set('shiny', wantShiny ? '1' : '0');
    document.querySelectorAll('.shinyToggle').forEach(o => {
      o.checked = wantShiny;
    });
  };
});

function spawnChoice() {
  const sp = chosen && profile.unlocked(chosen) ? chosen : pickRandom();
  const start = profile.candyBonus(sp);
  // BR-ACHIEVEMENTS-S2: the equipped title travels with join/respawn opts so LAN peers see it on the name tag.
  const title = profile.p.achievements ? achievementTitle(profile.p.achievements) : null;
  return { sp, opts: { mastery: profile.mastery(sp), shiny: wantShiny && profile.shinyOk(sp), ...(start ? { start } : {}), ...(title ? { title: title.id } : {}), ...eggPouchOpts() } };
}
// BR-EGGS-S3: join opts carry the profile's saved egg pouch once; the server sanitizes it and stays authoritative
// for walking, hatching, boosts and gifts from then on.
function eggPouchOpts() {
  const pouch = eggPouchDefaults(profile.p.eggs);
  return pouch.incubator || pouch.waiting.length || pouch.hatched > 0 || Object.keys(pouch.boosts).length ? { eggs: pouch } : {};
}
// BR-EGGS-S3: mirror the server-authoritative egg state (mine) back into the profile so walking progress, the pouch,
// hatches and boost stock survive across sessions; only changes mark the profile dirty.
function syncEggProfile(m) {
  if (!m || !profile?.p || runMode === 'br' || m.mode === 'br') return;
  const next = eggPouchDefaults({ incubator: m.incubator, waiting: m.waiting, hatched: m.hatched, boosts: m.boosts });
  if (JSON.stringify(next) !== JSON.stringify(profile.p.eggs)) {
    profile.p.eggs = next;
    profile.dirty = true;
  }
}
function pickRandom() {
  const ids = profile.starterIds();
  return ids[(Math.random() * ids.length) | 0];
}

function profileSummary() {
  const p = profile.p,
    seen = Object.keys(p.seen).length,
    caught = Object.keys(p.caught).length;
  $('#profileBox').textContent = `Pokédex ${seen} seen · ${caught} caught · best Lv${p.best} · ${p.kos} KOs · ${p.wins} BR wins · ${p.raids} raids`;
}
profileSummary();

startAttract();

function startAttract() {
  attract = new Offline(data, null, null, 'ffa');
  renderer.setMap(attract.map);
  // Attract mode runs only the draw hooks (no snapshot/event dispatch) with an explicit menu context
  // and no stale main-game life/runMode.
  renderer.featureContext = {
    seed: attract?.w?.seed ?? attract?.map?.seed ?? 0,
    life: null,
    runMode: null,
    inGame: false,
    spectating: false,
    menu: true,
    replay: false,
    inDeath: false,
    audio,
    presentationQueue,
    settings,
  };
  let focus = 0,
    t0 = performance.now(),
    prev = t0;
  const tick = now => {
    if (!attract) return;
    const f = attract.frame(Math.min(0.05, (now - prev) / 1000));
    prev = now;
    const alive = f.snap.p.filter(p => p.bt && !p.d);
    if (!alive.some(p => p.id === focus) || now - t0 > 12000) {
      focus = alive[(Math.random() * alive.length) | 0]?.id;
      t0 = now;
      renderer.camInit = false;
    }
    const players = new Map(f.snap.p.map(p => [p.id, p]));
    for (const e of f.fx) renderer.addFx(e, players, focus);
    const fp = players.get(focus);
    renderer.draw(f.snap, { id: focus, region: fp ? attract.w.regionOf(fp.x, fp.y) : 0 }, attract.orbs);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
async function start(mode, extra = {}) {
  audio.start();
  const name = $('#name').value.trim().slice(0, 16) || 'Red';
  store.set('name', name);
  store.set('controls', $('#controls').value);
  input.follow = $('#controls').value === 'follow';
  $('#menuErr').textContent = mode === 'lan' ? 'Connecting...' : '';
  let { sp, opts } = spawnChoice();
  const dailySet = mode === 'daily' ? dailyStarters(starterList(data)) : null;
  // The daily challenge hands everyone the same world and the same three starters, so a run is comparable.
  if (dailySet && !dailySet.includes(sp)) sp = dailySet[0];
  spectating = !!extra.spectate;
  // Explore mode is an offline-only offer: a LAN room is shared, so its rules come from the server (`QUIET=1`).
  const joinOpts = spectating ? { ...opts, spectate: true } : mode === 'lan' ? opts : { ...opts, quiet: !!settings.quiet, teams: mode === 'team', seed: mode === 'daily' ? dailySeed() : undefined };
  try {
    src = mode === 'lan' ? new Net(addChat) : new Offline(data, name, sp, mode === 'daily' || mode === 'team' ? 'ffa' : mode, joinOpts);
    if (mode === 'lan') await src.connect(name, sp, joinOpts);
  } catch (e) {
    $('#menuErr').textContent = e.message;
    return;
  }
  profile.bump('games');
  attract = null;
  renderer.camInit = false;
  setMouseFree(false);
  renderer.setMap(src.map);
  visited = renderer.visited = new Set();
  quests.fill({ lvl: 5 });
  research.ensure();
  renderQuests();
  newLife();
  runMode = mode;
  if (dailySet) say(`Daily ${dayKey()} · ${dailySet.map(x => data.species[x].n).join(', ')} — same world, same starters, for everyone today.`);
  setTimeout(() => audio.cry(dex(sp), evolutionStage(sp, data.species)), 400);
  $('#menu').hidden = true;
  $('#hud').hidden = false;
  $('#chat').hidden = mode !== 'lan';
  $('#spectate').hidden = !spectating;
  last = performance.now();
  requestAnimationFrame(loop);
}
$('#offlineBtn').onclick = () => start('ffa');
$('#brBtn').onclick = () => start('br');
$('#dailyBtn').onclick = () => start('daily');
$('#teamBtn').onclick = () => start('team');

let spectating = false,
  lastClimate = null;
let last = 0,
  snap = { p: [], pr: [] },
  me = null,
  lbAt = 0,
  seenAt = 0;
// Time to playable: the first frame drawn with a live player in it. Read it in the browser console or as
// window.__pokeio.playableMs; tools/load-report.mjs prints the page weight that goes with it.
performance.mark('pokeio:boot');
const stats = (window.__pokeio = {
  playableMs: null,
  frames: 0,
  sprites: 0,
  aim: null,
  frameMs: 0,
  renderer,
  motion: !!settings.motion,
  fxEvents: 0,
  shakePeak: 0,
  flashFrames: 0,
  audio,
  get mix() {
    return audio.mix;
  },
});

const sendWarned = new Set();
const clientState = {
  id: null,
  snap: null,
  f: {},
  me: null,
  now: 0,
  // Contract: every action includes `f: '<shared feature id>'` (1-40 chars) paired with a shared
  // module exposing input(world, player, msg). The server ignores unknown/disabled ids and sends no
  // ack; this bypasses Net.input rate limits/epochs, so features must self-throttle.
  send(msg) {
    if (!src) return;
    const payload = msg && typeof msg === 'object' ? msg : {};
    const fid = payload.f;
    if (typeof fid !== 'string' || !fid || fid.length > 40) {
      const key = typeof fid === 'string' ? fid : String(fid);
      if (!sendWarned.has(key) && typeof console !== 'undefined') {
        sendWarned.add(key);
        console.warn('[features] state.send needs f: <shared feature id> (1-40 chars), got ' + JSON.stringify(fid));
      }
    }
    if (typeof src.send === 'function') src.send({ t: 'f', ...payload });
    else if (typeof src.feat === 'function') src.feat({ t: 'f', ...payload });
  },
};

function loop(now) {
  const frameStart = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const mine = snap.p.find(p => p.id === me?.id);
  const blocked = !mine || me?.dead || document.activeElement === $('#chatIn');
  const cmd = blocked ? { ix: 0, iy: 0, aim: mine?.a || 0, use: -1, dodge: false, throw: false } : input.read(renderer, mine, snap.p);
  if (!spectating) {
    src.input(cmd);
    if (!blocked) stats.aim = cmd.aim;
  }
  if (spectating) {
    const on = leader(snap.p);
    renderer.follow = on || null;
    setOnce('watch', on?.id, v => {
      setText('#spectateName', on ? `${on.n} · Lv${on.l}` : 'waiting for a leader…');
    });
  }
  if (!src.lan) src.paused = paused();
  const f = src.frame(dt);
  snap = f.snap;
  me = f.me;
  const seed = src?.w?.seed ?? src?.map?.seed ?? 0;
  clientState.id = me?.id ?? null;
  clientState.snap = snap;
  clientState.f = snap?.f || {};
  clientState.me = me ?? null;
  clientState.now = performance.now();
  // Per-frame client feature context (assigned here, never in the clientState literal, because
  // `life` is declared below and is reassigned on respawn by newLife()).
  clientState.seed = seed;
  clientState.life = life;
  clientState.runMode = runMode;
  clientState.inGame = true;
  clientState.spectating = !!spectating;
  clientState.menu = false;
  clientState.replay = false;
  clientState.inDeath = !!me?.dead;
  clientState.audio = audio;
  clientState.settings = settings;
  clientState.presentationQueue = presentationQueue;
  // renderer.featureContext handoff (consumed by render.js: builds one fstate per frame and passes
  // it to drawUnderWorld/drawWorld/drawHud; drawPoke consults featureEntityTint(fstate, p)).
  renderer.featureContext = {
    seed,
    life,
    runMode,
    inGame: true,
    spectating: !!spectating,
    menu: false,
    replay: false,
    inDeath: !!me?.dead,
    audio,
    settings,
    presentationQueue,
  };
  featureOnSnapshot(clientState, clientState.f);
  // BR-QUESTLINE-S2: remember the region of an active hosted Shared Survey so its clear feed can credit the region goal.
  if (snap && snap.sv && Number.isInteger(snap.sv.region) && snap.sv.region >= 0 && snap.sv.region < REGIONS.length) lastSurveyRegion = snap.sv.region;
  // BR-CLIMATE-S3: ambient sound hook fires once whenever the local climate changes.
  if (me?.climate && me.climate !== lastClimate) {
    lastClimate = me.climate;
    audio.play(climateAmbientCue(me.climate));
  }
  if (src.shift) {
    renderer.enterLand(src.map, src.shift);
    src.shift = null;
    visited = renderer.visited = new Set();
    showSign('New land', `${src.land.sx} east, ${src.land.sy} south of where you began`);
  }
  const players = new Map(snap.p.map(p => [p.id, p]));
  for (const e of f.fx) {
    if (e.k === 'dmg' && e.by === me?.id && e.id !== me?.id) focus = { id: e.id, t: now };
    const line = routeText(e, me?.id);
    if (line) feed(line);
    else if (line === null && concernsMe(e, me?.id, now - focus.t < 3000 ? focus.id : 0)) renderer.addFx(e, players, me?.id);
    onFx(e, players);
    featureOnEvent(clientState, e);
  }
  renderer.draw(snap, me, src.orbs, input.touch, input);
  stats.frames++;
  stats.sprites = renderer.imgs.size;
  if (stats.playableMs === null && me && !me.dead) {
    performance.measure('pokeio:playable', 'pokeio:boot');
    stats.playableMs = Math.round(performance.getEntriesByName('pokeio:playable')[0].duration);
    console.info(`[pokeio] playable in ${stats.playableMs} ms with ${stats.sprites} sprites loaded`);
  }
  const worldMap = $('#worldMap');
  if (worldMap && !worldMap.hidden) renderer.drawWorld($('#worldCanvas'), snap, me);
  hud(players, now);
  featurePanel(clientState);
  if (mine && !me.dead) {
    life.peak = Math.max(life.peak, mine.l);
    step(life, lastPos, mine);
    life.secsLive = (performance.now() - life.t0) / 1000;
  }
  // BR-EGGS-b: walking progress for the daily research walk task (teleports above jumpMax are ignored).
  if (mine && !me.dead && lastPos) {
    const d = Math.hypot(mine.x - lastPos.x, mine.y - lastPos.y);
    if (d > 0 && d <= RESEARCH.jumpMax) researchDone(research.on({ k: 'walk', d }));
  }
  lastPos = mine && !me.dead ? { x: mine.x, y: mine.y } : null;
  trackWorldEvent(snap?.ev);
  if (now - seenAt > 1000 && mine) {
    seenAt = now;
    questDone(quests.on({ k: 'tick' }, { lvl: mine.l, region: me.region, town: me.town }));
    tryQuestline(me);
    tryClimateCodex(me);
    tryAchievements(me);
    tryClubs(me);
    research.ensure();
    // BR-RESSTOPS: visit a town research stop within 60 px for a Rare Candy orb (120 s cooldown per stop).
    if (runMode !== 'br' && me.mode !== 'br') {
      const nowSec = performance.now() / 1000;
      for (const st of ensureStops()) {
        if (st.region !== me.region || Math.hypot(mine.x - st.x, mine.y - st.y) > RESEARCH_STOP.radius) continue;
        const res = claimResearchStop(profile.p.stops, st.id, nowSec);
        if (res.ok) {
          profile.dirty = true;
          src.reward(res.reward);
          const line = RESEARCH_STOP_FEED.claimed(st.n);
          say(line);
          feed(line, true);
          audio.play('lvl');
        }
        break;
      }
    }
    renderQuests();
    for (const p of snap.p) if (!p.d && Math.hypot(p.x - mine.x, p.y - mine.y) < 900) profile.see(p.sp);
    profile.best(mine.l);
    // BR-EGGS-S3: persist authoritative egg walking progress/pouch/boost stock into the profile each second.
    syncEggProfile(me);
    profile.save();
  }
  stats.frameMs = performance.now() - frameStart;
  requestAnimationFrame(loop);
}

let life = {},
  lastPos = null,
  runMode = 'ffa',
  best = parseRuns(store.get('runs'));
function newLife() {
  life = { ...newRun(performance.now()), peak: 5 };
  lastPos = null;
  lastClimate = null;
}
// The run is written down once, when the player dies: it is the score the local leaderboard ranks.
function saveRun() {
  const secs = (performance.now() - life.t0) / 1000,
    run = { peak: life.peak, kos: life.kos, cats: life.cats, dist: Math.round(life.dist), secs: Math.round(secs), at: Date.now(), mode: me?.mode || 'ffa' };
  best = rank(best, run);
  store.set('runs', JSON.stringify(best));
  renderBest();
  return { run, secs };
}
function renderBest() {
  const box = $('#bestRuns');
  if (!box) return;
  box.textContent = '';
  if (!best.length) {
    box.textContent = 'No finished runs yet.';
    return;
  }
  best.forEach((r, i) => box.append(el('li', i === 0 ? 'mine' : '', `${i === 0 ? '▸ ' : ''}${label(r, r.secs || 0)}`)));
}
const dex = sp => data.pokemon[data.species[sp]?.base]?.id;
function questDone(list) {
  for (const q of list) {
    src.reward(q.reward);
    // BR-EGGS-b: finishing a quest earns +5 species candy for the active Pokemon.
    if (me?.sp && typeof profile.candyAdd === 'function') {
      const base = profile.root(me.sp),
        added = profile.candyAdd(base, CANDY.quest);
      if (added) say(CANDY_FEED.gain(data.species[base]?.n || base, added));
    }
    say(`Quest complete: ${quests.label(q)}`);
    audio.play('lvl');
  }
  if (list.length) {
    profile.save();
    renderQuests();
  }
}
// BR-EGGS-b: pay completed daily research tasks with one egg reward request each and narrate.
function researchDone(list) {
  if (!list || !list.length) return;
  for (const t of list) {
    if (src && typeof src.reward === 'function') src.reward('egg');
    const line = RESEARCH_FEED.done(research.title(t));
    say(line);
    feed(line, true);
    audio.play('lvl');
  }
  profile.dirty = true;
  profile.save();
  renderQuests();
}
function renderQuests() {
  const box = $('#questList');
  box.textContent = '';
  for (const q of quests.list.slice(0, 3)) {
    const row = el('div', 'q'),
      bar = el('i');
    bar.style.width = `${Math.min(1, q.have / q.need) * 100}%`;
    row.append(el('span', '', quests.label(q)), el('span', 'qb'), el('b', '', `${Math.min(q.have, q.need)}/${q.need}`));
    row.children[1].append(bar);
    box.append(row);
  }
  // BR-EGGS-b: deterministic daily research rows below the rotating quests.
  if (profile?.p) {
    const rrows = research.rows();
    const head = el('div', 'q');
    head.append(el('span', '', `Daily research (${rrows.filter(t => t.claimed).length}/${rrows.length})`), el('span', 'qb'));
    head.title = RESEARCH_RULE;
    box.append(head);
    const next = rrows.find(t => !t.claimed);
    for (const t of next ? [next] : []) {
      const row = el('div', 'q'),
        bar = el('i');
      bar.style.width = `${Math.min(1, t.have / t.need) * 100}%`;
      row.append(el('span', '', RESEARCH_FEED.label(t)), el('span', 'qb'), el('b', '', `${Math.floor(Math.min(t.have, t.need))}/${t.need}`));
      row.children[1].append(bar);
      box.append(row);
    }
  }
}

// FireRed-style location sign that slides in when you enter a new region, town or biome.
let signT = 0,
  lastSign = '';
function showSign(big, small) {
  const key = big + small;
  if (key === lastSign) return;
  lastSign = key;
  const s = $('#areaSign');
  s.textContent = '';
  s.append(el('b', '', big), el('span', '', small));
  s.classList.remove('show');
  void s.offsetWidth;
  s.classList.add('show');
  clearTimeout(signT);
  signT = setTimeout(() => s.classList.remove('show'), MOTION.signHoldMs ?? 2800);
}

function near(e, players, dist = 900) {
  const m = players.get(me?.id),
    p = e.x === undefined ? players.get(e.id) : e;
  return m && p && Math.hypot(p.x - m.x, p.y - m.y) < dist;
}

// Display name for one side of a duel fx: precomputed name fields first, then player ids looked up in the snapshot map.
function duelWho(e, players, nameKeys, idKeys) {
  for (const k of nameKeys) if (typeof e[k] === 'string' && e[k]) return e[k];
  for (const k of idKeys) {
    const v = e[k];
    if (v === undefined || v === null) continue;
    const p = players?.get(v) ?? (typeof v === 'string' ? players?.get(Number(v)) : null);
    if (p?.n) return p.n;
  }
  return '';
}

// BR-HOT heal ticks fire every ~0.5 s and an ally AOE heal can emit several fx at once, so own-heal narration is coalesced.
const HEAL_SAY_MS = 1500;
let healFxAt = 0;
// BR-SIGNATURE: own signature-move casts can arrive in bursts (multi-hit or AOE), so the sting and dialog line are coalesced like BR-HOT.
// The gate is at least the 2200 ms dialog cadence, so even a fast signature move (cooldown ~1.7 s) cannot grow the dialog queue.
const SIG_SAY_MS = 2400;
let sigFxAt = -Infinity;
// BR-QUESTLINE-S2: region of the active hosted Shared Survey (from snap.sv) so its clear feed credits the region goal.
let lastSurveyRegion = -1;
// BR-EXPLORE: a site discovery is one-shot per site (fx carries e.site); only an exact duplicate delivery within 1 s is dropped so a replayed fx cannot flood the dialog queue.
const DISC_SAY_MS = 1000;
let discFxAt = -Infinity,
  discFxKey = '';
// The last Pokemon the player hit; its status text stays visible for 3 s.
let focus = { id: 0, t: -Infinity };
const REGION_NAMES = REGIONS.map(r => r.n);
function onFx(e, players) {
  stats.fxEvents = (stats.fxEvents || 0) + 1;
  const mine = e.id === me?.id;
  // BR-ACHIEVEMENTS-S2: a completed Town Circuit race carries the race marker on its own txt fx; count it once.
  if (e.k === 'txt' && e.race === 1 && mine) {
    profile.bump('races');
    tryAchievements(me);
    profile.save();
  }
  // BR-EGGS-b: winning a friendly duel advances the daily duel research task.
  if (e.k === 'txt' && e.duel === 1 && e.win === 1 && e.id === me?.id) researchDone(research.on({ k: 'duel' }));
  // BR-ACTIVITIES-S2: a world medal fx adds the medal to the lifetime profile ledger once and narrates it.
  if (e.k === 'txt' && typeof e.medal === 'string' && mine) {
    if (medalAdd(profile.p.medals, e.medal)) {
      profile.dirty = true;
      profile.save();
      say(typeof e.s === 'string' && e.s ? e.s : MEDAL_FEED.earned(e.medal));
      audio.play('lvl');
    }
  }
  if (e.sg && mine && me?.id != null) {
    // Signature casts keep their cueForEvent cue below; this own-cast block adds the impact sting and one coalesced dialog line.
    const nowMs = performance.now();
    if (nowMs - sigFxAt >= SIG_SAY_MS) {
      sigFxAt = nowMs;
      const m = typeof e.mv === 'string' ? data.moves?.[e.mv] : null;
      const name = (typeof m?.n === 'string' && m.n.trim()) || (typeof e.s === 'string' && e.s.trim()) || '';
      say(name ? `${name} ★` : 'Signature move!');
      audio.play('super');
    }
  }
  const sound = cueForEvent(e);
  if (sound && e.k !== 'dmg' && near(e, players)) {
    audio.play(sound, e.t);
    if (e.k === 'weather' && mine) say(`${e.s}! ${e.t[0].toUpperCase() + e.t.slice(1)} moves are boosted.`);
  } else if (e.k === 'dmg' && near(e, players, 700)) {
    if (sound) audio.play(sound);
    if (e.by === me?.id && e.cb === 3) questDone(quests.on({ k: 'combo' }, {}));
  } else if (e.k === 'pick' && mine) audio.play(e.it === 'e' || e.it === 'x' ? 'orb' : 'item');
  else if (e.k === 'lvl' && mine) audio.play('lvl');
  else if ((e.k === 'evo' || e.k === 'form') && mine) {
    audio.play('evo');
    say(e.s);
    if (e.sp) {
      profile.see(e.sp);
      audio.cry(dex(e.sp), evolutionStage(e.sp, data.species));
    }
    if (e.k === 'evo') questDone(quests.on({ k: 'evolve' }, {}));
  } else if (e.k === 'ko') {
    if (e.by === me?.id) {
      profile.bump('kos');
      life.kos++;
      questDone(quests.on({ k: 'ko', wild: !!e.w }, {}));
    }
    if (mine) audio.play('ko');
  } else if (e.k === 'learn' && mine) {
    say(e.s);
    audio.play('lvl');
  } else if (e.k === 'fly' && mine) {
    say(e.s);
    audio.play('evo');
    lastPos = null;
  } else if (e.k === 'swap' && mine) {
    toast(e.s);
    const p = snap.p.find(q => q.id === me.id);
    if (p) audio.cry(dex(p.sp), evolutionStage(p.sp, data.species));
  } else if (e.k === 'duel' || e.k === 'duelEnd') {
    // Duel fx carry a short message and/or ids on the challenger (by/a/id) and target (to/tgt/b/w) sides.
    // Narrate our own duel (or a nearby one) once; far-away duels stay quiet so the dialog queue is not flooded.
    const mate = duelMate,
      sides = [e.by, e.a, e.id, e.to, e.tgt, e.b, e.w],
      who = sides.some(v => v !== undefined && v !== null && (v === me?.id || (mate && v === mate))),
      located = sides.some(v => v !== undefined && v !== null) || Number.isFinite(e.x);
    if (who || !located || near(e, players, 1200)) {
      if (e.k === 'duel') {
        const a = duelWho(e, players, ['an', 'aN'], ['by', 'a', 'id']),
          b = duelWho(e, players, ['bn', 'bN'], ['to', 'tgt', 'b', 'w']);
        say(typeof e.s === 'string' && e.s ? e.s : a && b ? `${a} challenges ${b}!` : a || b ? `${a || b} starts a duel!` : 'Duel started!');
        audio.play('lvl');
      } else {
        say(typeof e.s === 'string' && e.s ? e.s : 'The duel ended.');
        audio.play('ko');
      }
    }
    if (e.k === 'duelEnd' && who) duelMate = 0;
  } else if (e.k === 'catch' && mine) {
    audio.play('caught');
    say(e.s);
    const sp = e.sp && data.species[e.sp] ? e.sp : null,
      sh = e.sh ?? snap.p.find(p => p.id === e.id)?.sh ?? 0;
    if (sp) {
      const candyBefore = profile.candy(sp);
      for (const m of profile.caught(sp, sh)) say(m);
      const candyGain = profile.candy(sp) - candyBefore;
      if (candyGain > 0) say(CANDY_FEED.gain(data.species[profile.root(sp)]?.n || sp, candyGain));
      audio.cry(dex(sp), evolutionStage(sp, data.species));
      life.cats++;
      questDone(quests.on({ k: 'catch', types: data.pokemon[data.species[sp].base]?.t }, {}));
    }
    pickers.forEach(p => p.refresh());
    profile.save();
  } else if (e.k === 'raid' && mine) {
    profile.bump('raids');
    audio.play('lvl');
  } else if (e.k === 'challenge' && mine) {
    say(e.s);
    audio.play('boss');
  } else if (e.k === 'badge' && mine) {
    if (e.kind === 'gym') profile.badge(e.region, e.idx);
    else profile.champion(e.region);
    life.badges++;
    questDone(quests.on({ k: 'badge' }, {}));
    say(e.s);
    audio.play('evo');
    if (me) {
      tryQuestline(me);
      tryAchievements(me);
      tryClubs(me);
    }
    profile.save();
    if (e.kind === 'gym') toast(`Badges in ${REGIONS[e.region].n}: ${profile.badges(e.region).length}/${REGIONS[e.region].gyms.length}`);
  } else if (e.k === 'win') {
    if (mine) profile.bump('wins');
    banner(e.s);
    audio.play('evo');
  } else if (e.k === 'hatch') {
    if (mine || near(e, players, 1000)) feed(e.s, true);
    if (mine) {
      // BR-EGGS-b: hatching gives species candy and advances the daily hatch research task.
      say(e.s);
      audio.play('caught');
      if (e.sp) {
        const base = profile.root(e.sp),
          added = profile.candyAdd(base, CANDY.hatch);
        if (added) say(CANDY_FEED.gain(data.species[base]?.n || base, added));
      }
      // BR-EGGS-S3: every 2nd/5th hatch rewards an incubator boost item from the server.
      if (e.boost) {
        const b = EGG_BOOST_BY_ID[e.boost];
        if (b) say(`Hatch reward: ${b.n} (+${Math.round((b.mult - 1) * 100)}% walking for ${b.budget} px)!`);
      }
      researchDone(research.on({ k: 'hatch' }));
      syncEggProfile(me);
      profile.save();
    }
  } else if (e.k === 'feed') {
    if (feedConcernsMe(e, players, me?.id, REGIONS[me?.region]?.n, REGION_NAMES)) feed(e.s, e.boss || e.streak >= 5);
    // BR-QUESTLINE-S2: a cleared Shared Survey (hosted event) records the hosted region goal in the profile ledger and saves it.
    if (lastSurveyRegion >= 0 && questlineHostedClear(e.s)) {
      if (profile?.p && me && !me.dead && runMode !== 'br' && me.mode !== 'br') {
        const qm = questlineLedger();
        if (questlineRecord(qm, lastSurveyRegion, 'hosted', true).added) {
          profile.dirty = true;
          profile.save();
          feed(QUESTLINE_FEED.hosted(REGIONS[lastSurveyRegion].n), true);
        }
      }
      lastSurveyRegion = -1;
    }
    if (e.boss) {
      audio.play('boss');
      say(e.s);
    }
  } else if (e.k === 'coop') {
    onCoopEvent(e);
  } else if (e.k === 'assist') {
    // Only the local player's own partner assist is narrated and sounded; nearby bots and other players stay quiet.
    const own = me?.id != null && (mine || e.id === me.id || e.by === me.id || e.owner === me.id);
    if (own) {
      say(typeof e.s === 'string' && e.s.trim() ? e.s : 'Partner assist!');
      audio.play('hit');
    }
  } else if (e.k === 'heal') {
    // BR-HOT: only the local player's own heal fx narrates and plays a cue; 0.5 s ticks are coalesced so the dialog queue cannot flood.
    const own = me?.id != null && (mine || e.by === me.id || e.owner === me.id);
    if (own) {
      const nowMs = performance.now();
      if (nowMs - healFxAt >= HEAL_SAY_MS) {
        healFxAt = nowMs;
        say(typeof e.s === 'string' && e.s.trim() ? e.s : 'Healing over time!');
        audio.play('lvl');
      }
    }
  } else if (e.k === 'play') {
    // BR-BASES-S2: own camp play session narrates; other players' play bursts stay silent.
    if (mine) {
      say(typeof e.s === 'string' && e.s.trim() ? e.s : 'Camp play!');
      audio.play('lvl');
    }
  } else if (e.k === 'disc') {
    // BR-EXPLORE: only the local player's own site discovery narrates and plays a cue; other players' discoveries stay silent.
    const own = me?.id != null && (mine || e.id === me.id || e.by === me.id || e.owner === me.id);
    if (own) {
      const msg = typeof e.s === 'string' && e.s.trim() ? e.s : 'Discovered a site!';
      const key = `${e.site ?? ''}|${msg}`;
      const nowMs = performance.now();
      if (!(nowMs - discFxAt < DISC_SAY_MS && key === discFxKey)) {
        discFxAt = nowMs;
        discFxKey = key;
        say(msg);
        audio.play('lvl');
      }
    }
  } else if (e.k === 'relic') {
    // BR-STORY-S2: personal keeper hints and mystery chapter lines narrate in the dialog; other trainers stay quiet.
    if (mine) {
      say(typeof e.s === 'string' && e.s.trim() ? e.s : 'Relic lore!');
      audio.play('lvl');
    }
  }
}

const dialogQ = [];
let dialogTimer = 0;
function say(s) {
  dialogQ.push(s);
  if (!dialogTimer) nextDialog();
}
function nextDialog() {
  const s = dialogQ.shift();
  $('#dialog').hidden = !s;
  if (!s) {
    dialogTimer = 0;
    return;
  }
  $('#dialog').textContent = s;
  dialogTimer = setTimeout(nextDialog, 2200);
}

function banner(s) {
  const b = $('#banner');
  b.textContent = s;
  b.hidden = false;
  clearTimeout(banner.t);
  banner.t = setTimeout(() => {
    b.hidden = true;
  }, 5000);
}

function feed(s, hot) {
  const d = el('div', hot ? 'boss' : '', s);
  $('#feed').prepend(d);
  while ($('#feed').children.length > 3) $('#feed').lastChild.remove();
  setTimeout(() => {
    d.style.opacity = 0;
    setTimeout(() => d.remove(), MOTION.feedFadeMs ?? 500);
  }, MOTION.feedMs ?? 6000);
}

function addChat(m) {
  const line = el('div', m.n ? '' : 'sys');
  if (m.n) line.append(el('b', '', `${m.n}: `));
  line.append(m.s);
  $('#chatLog').append(line);
  while ($('#chatLog').children.length > 40) $('#chatLog').firstChild.remove();
  $('#chatLog').scrollTop = 1e9;
}

let shown = {},
  promptLeader = null,
  duelMate = 0; // partner id of the local player's catch duel, so the matching duelEnd fx is recognised after the snapshot clears it
const setOnce = (key, val, fn) => {
  if (!(key in shown) || shown[key] !== val) {
    shown[key] = val;
    fn(val);
  }
};
// PC summary from the snapshot can be a plain count, an array of stored mons, or an object carrying n/count.
function pcCount(pc) {
  if (Array.isArray(pc)) return pc.length;
  if (typeof pc === 'number') return Number.isFinite(pc) ? Math.max(0, Math.floor(pc)) : 0;
  if (typeof pc?.n === 'number') return pc.n;
  if (typeof pc?.count === 'number') return pc.count;
  return 0;
}
// BR-EXPLORE: discovered site count for the Info card. mine(p).disc is the discovered-id list; a finite non-negative
// numeric disc (player row / legacy count) wins, then a disc or ds id list; anything else is null for legacy snapshots.
function siteCount(live) {
  if (typeof live?.disc === 'number' && Number.isFinite(live.disc) && live.disc >= 0) return Math.floor(live.disc);
  if (Array.isArray(live?.disc)) return live.disc.length;
  if (Array.isArray(live?.ds)) return live.ds.length;
  return null;
}
// BR-STORY: discovered relic count (numeric relics or rs id list) and the world relic total (25 fallback).
function relicCount(live) {
  if (typeof live?.relics === 'number' && Number.isFinite(live.relics) && live.relics >= 0) return Math.floor(live.relics);
  if (Array.isArray(live?.relics)) return live.relics.length;
  if (Array.isArray(live?.rs)) return live.rs.length;
  return null;
}
function relicTotal(live) {
  if (typeof live?.relicTotal === 'number' && Number.isFinite(live.relicTotal) && live.relicTotal > 0) return Math.floor(live.relicTotal);
  return 25;
}
// BR-SOCIAL: nearest other living human row within range and the target-based trade/duel helper.
function nearestHuman(range) {
  if (!me || !snap) return null;
  const own = (snap.p || []).find(q => q.id === me.id);
  if (!own || me.dead) return null;
  let best = null,
    bd = range;
  for (const q of snap.p || []) {
    if (!q || q.id === me.id || q.w || q.np || q.bt || q.d) continue;
    const d = Math.hypot(q.x - own.x, q.y - own.y);
    if (d <= bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}
function socialWith(op, range) {
  if (!me || !src) return;
  const t = nearestHuman(range);
  if (!t) return;
  src.social(op, t.id);
}
// BR-STORY-S2: nearest town keeper NPC row (gym leader, league champion or wanderer) within range for K hints.
function nearestKeeper(range) {
  if (!me || !snap) return null;
  const own = (snap.p || []).find(q => q.id === me.id);
  if (!own || me.dead) return null;
  let best = null,
    bd = range;
  for (const q of snap.p || []) {
    if (!q || !q.np || q.d || q.id === me.id) continue;
    const d = Math.hypot(q.x - own.x, q.y - own.y);
    if (d <= bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}
function relicHintWith() {
  if (!me || !src || typeof src.story !== 'function') return;
  const t = nearestKeeper(STORY.hintRange);
  if (!t) return toast('No keeper nearby - ask a town gym leader or league champion');
  src.story('hint', t.id);
}
function relicTradeWith() {
  if (!me || !src || typeof src.story !== 'function') return;
  const t = nearestHuman(STORY.tradeRange);
  if (!t) return toast('No trainer nearby to trade relics with');
  src.story('trade', t.id);
}
// BR-BASES: own snapshot row and the context action for KeyB (pitch a first camp, huddle at camp, or move camp).
function ownRow() {
  return me && snap ? (snap.p || []).find(q => q.id === me.id) || null : null;
}
function baseAuto() {
  if (!me || !src) return;
  if (!me.camp) return src.base('pitch');
  const row = ownRow();
  const d = row ? Math.hypot(row.x - me.camp.x, row.y - me.camp.y) : Infinity;
  if (d <= baseRadius(me.camp.decor)) src.base('huddle');
  else src.base('pitch');
}
// BR-BASES-S2: send one camp depth action and refresh the world map panel shortly after the server answers.
function baseAct(op, k) {
  if (!me || !src) return;
  src.base(op, k);
  setTimeout(() => {
    if ($('#worldMap') && !$('#worldMap').hidden) renderMapPanel();
  }, 250);
}
// BR-QUESTLINE: the trail ledger lives in the profile; any malformed saved value collapses to a plain object first.
function questlineLedger() {
  if (!profile?.p) return {};
  if (!profile.p.questlines || typeof profile.p.questlines !== 'object' || Array.isArray(profile.p.questlines)) profile.p.questlines = {};
  return profile.p.questlines;
}
// BR-QUESTLINE-S2: last seen wanderer-win counter per local player so only fresh wins record the regional trainer step.
let lastWanderId = 0,
  lastWanderWins = 0;
// BR-QUESTLINE: record the player's current town, regional site ids, own-region relic and fresh wanderer win in the
// profile ledger, then auto-claim a completed five-step chapter once (Rare Candy and egg rewards) when alive and not in BR.
function tryQuestline(me, { pay = true } = {}) {
  if (!me || me.dead || runMode === 'br' || me.mode === 'br') return null;
  const r = me.region;
  if (!Number.isInteger(r) || r < 0 || r >= REGIONS.length) return null;
  const ledger = questlineLedger();
  let added = false;
  if (me.town) {
    const a = questlineRecord(ledger, r, 'town', me.town);
    if (a.added) added = true;
  }
  if (Array.isArray(me.disc)) {
    for (const id of me.disc) {
      if (Math.floor(id / 2) !== r) continue;
      const a = questlineRecord(ledger, r, 'site', id);
      if (a.added) added = true;
    }
  }
  // BR-QUESTLINE-S2: relic ids equal their region index, so the own-region relic is a direct match on me.relics.
  if (Array.isArray(me.relics) && me.relics.includes(r)) {
    const a = questlineRecord(ledger, r, 'relic', r);
    if (a.added) added = true;
  }
  const wins = typeof me.wanderWins === 'number' && Number.isFinite(me.wanderWins) ? Math.max(0, Math.floor(me.wanderWins)) : 0;
  if (me.id !== lastWanderId) {
    lastWanderId = me.id;
    lastWanderWins = wins;
  } else if (wins > lastWanderWins) {
    const a = questlineRecord(ledger, r, 'trainer', me.town || 'Wanderer');
    if (a.added) added = true;
    lastWanderWins = wins;
  } else if (wins < lastWanderWins) {
    lastWanderWins = wins;
  }
  const ctx = { badges: profile.badges(r), champs: profile.champs(r), deep: true };
  const progress = questlineProgress(ledger, r, ctx);
  if (added) profile.dirty = true;
  if (progress && progress.complete && !progress.claimed && pay && src) {
    if (questlineClaim(ledger, r, ctx)) {
      profile.dirty = true;
      src.reward(QUESTLINE.reward);
      src.reward('egg');
      const line = QUESTLINE_FEED.done(REGIONS[r].n, progress.epilogue);
      say(line);
      feed(line, true);
      feed(QUESTLINE_FEED.journal(REGIONS[r].n), true);
    }
  }
  return progress;
}
// BR-ACHIEVEMENTS-S2: one credit per active world event the living local player is present for in the event region.
// Offline/LAN world events are already deterministic seed hashes; this only observes the snapshot and draws no RNG.
let eventSeen = false;
function trackWorldEvent(ev) {
  if (!ev || ev.ph !== 1) {
    eventSeen = false;
    return;
  }
  if (eventSeen || runMode === 'br' || !me || me.dead || me.mode === 'br' || me.region !== ev.r) return;
  eventSeen = true;
  profile.bump('events');
  profile.dirty = true;
}
// BR-ACHIEVEMENTS-S2: fixed UTC stamp text for Showcase timelines; 0/unknown reads as a legacy unlock.
function fmtStamp(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 'unlocked earlier';
  try {
    return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  } catch {
    return 'unlocked earlier';
  }
}
// BR-CLIMATE-S3: record the player's current climate, season and region in the persistent climate codex,
// narrating first climate records, new seasonal entries and the moment a regional climate survey completes.
function tryClimateCodex(me) {
  if (!profile?.p) return null;
  profile.p.climateCodex = climateCodexDefaults(profile.p.climateCodex);
  if (!me || me.dead || runMode === 'br' || me.mode === 'br') return climateStoryProgress(profile.p.climateCodex);
  const season = seasonIndex(seasonName(snap?.t ?? 0));
  const before = climateSurveyProgress(profile.p.climateCodex, me.region);
  const res = climateCodexSee(profile.p.climateCodex, me.climate, season, me.region);
  if (res.added) {
    profile.dirty = true;
    const name = climateById(me.climate)?.n || me.climate;
    if (res.first) {
      const line = CLIMATE_FEED.first(name, res.seasonName, CLIMATE_STORY[me.climate] || '');
      say(line);
      feed(line, true);
    } else if (res.seasonNew) {
      say(CLIMATE_FEED.season(name, res.seasonName));
    }
    const after = climateSurveyProgress(profile.p.climateCodex, me.region);
    if (before && after && after.complete && !before.complete) {
      const line = CLIMATE_FEED.survey(REGIONS[me.region]?.n || '');
      say(line);
      feed(line, true);
    }
    profile.save();
  }
  return res;
}
// BR-ACHIEVEMENTS: evaluate milestones from the profile ledger plus the local player's mine() snapshot, mark newly
// earned achievements with timestamps, narrate each unlock, sync the LAN title, and persist the profile; returns
// progress rows for the UI.
function tryAchievements(me) {
  if (!profile?.p) return null;
  profile.p.achievements = achievementDefaults(profile.p.achievements);
  const ledger = profile.p.achievements;
  const stats = achievementStats(profile.p, me || {});
  const regions = regionProgress(profile.p, me || {});
  const rows = achievementProgress(stats);
  const beforeTitle = ledger.title;
  const stamp = Date.now();
  const fresh = achievementEarn(ledger, stats, stamp);
  const freshRegions = achievementRegions(ledger, regions, stamp);
  if (fresh.length || freshRegions.length) {
    profile.dirty = true;
    for (const r of freshRegions) {
      const line = ACHIEVEMENT_FEED.region(r.n);
      say(line);
      feed(line, true);
    }
    for (const a of fresh) {
      const line = ACHIEVEMENT_FEED.unlocked(a.n);
      say(line);
      feed(line, true);
    }
    if (ledger.title !== beforeTitle && typeof src?.title === 'function') src.title(ledger.title);
    profile.save();
  }
  return { stats, rows, regions, fresh, freshRegions };
}
// BR-COOP-S2: record a cleared expedition in the profile medal ledger, narrate newly earned medals and save.
function onCoopEvent(e) {
  if (!profile?.p || !e || e.ev !== 'clear') return;
  profile.p.coopMedals = coopMedalDefaults(profile.p.coopMedals);
  const fresh = coopMedalRecord(profile.p.coopMedals, { raid: e.raid === 1, crew: e.crew | 0, boss: e.boss === 1, flawless: e.flawless === 1 });
  if (e.raid === 1) profile.bump('raids');
  for (const m of fresh) {
    const line = COOP_MEDAL_FEED.unlocked(m.n);
    say(line);
    feed(line, true);
  }
  profile.dirty = true;
  profile.save();
}
// BR-CLUBS: claim completed club goals once each while alive, paying one Rare Candy via src.reward and narrating.
function tryClubs(me) {
  if (!profile?.p) return null;
  profile.p.clubs = clubDefaults(profile.p.clubs);
  const before = clubProgress(profile.p.clubs, profile.p);
  if (!before) return null;
  if (!me || me.dead || runMode === 'br' || me.mode === 'br') return before;
  let claimedAny = false;
  for (let i = 0; i < before.goals.length; i++) {
    const g = before.goals[i];
    if (!g.done || g.claimed) continue;
    if (clubClaim(profile.p.clubs, i, profile.p)) {
      claimedAny = true;
      if (src) src.reward('candy');
      const line = CLUB_FEED.claim(before.name, g.label);
      say(line);
      feed(line, true);
    }
  }
  if (claimedAny) {
    profile.dirty = true;
    profile.save();
  }
  return clubProgress(profile.p.clubs, profile.p);
}
// Partner-assist HUD state from me.sup (per bench-partner cooldown in seconds, 0 = ready) and me.party.
// Missing or malformed sup/party yields no badge; a missing/short cd array reads as ready, so old snapshots and empty parties leave #meStatus unchanged.
function assistStatus(me) {
  const sup = me?.sup,
    party = me?.party;
  if (!sup || typeof sup !== 'object' || !Array.isArray(party)) return null;
  let live = false,
    wait = Infinity;
  party.forEach((m, i) => {
    if (!m || typeof m !== 'object' || m.fainted || (Number.isFinite(m.hp) && m.hp <= 0)) return;
    live = true;
    const raw = Array.isArray(sup.cd) ? sup.cd[i] : 0,
      cd = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
    if (cd < wait) wait = cd;
  });
  if (!live) return null;
  if (wait <= 0) return { text: 'ASSIST READY', cls: 'badge amber', title: 'Partner assist ready: a bench partner can add an own-type attack when it supplements yours' };
  return {
    text: Number.isFinite(wait) ? `ASSIST CD ${Math.ceil(wait)}s` : 'ASSIST CD',
    cls: 'badge',
    title: 'Partner assist cooling down: bench partners occasionally add an own-type attack when they can supplement yours',
  };
}
// BR-HOT healing-over-time HUD state from me.hots ([{ mv, t, heal }]) and bench counts me.party[].ht (or me.ht).
// Missing or malformed fields yield no badge, so old snapshots leave #meStatus unchanged.
function hotStatus(me) {
  let count = 0,
    maxT = 0,
    sumHeal = 0;
  if (Array.isArray(me?.hots)) {
    for (const h of me.hots) {
      if (!h || typeof h !== 'object') continue;
      if (typeof h.t !== 'number' || !Number.isFinite(h.t) || h.t <= 0) continue;
      count++;
      if (h.t > maxT) maxT = h.t;
      if (typeof h.heal === 'number' && Number.isFinite(h.heal) && h.heal > 0) sumHeal += h.heal;
    }
  }
  let partyCount = 0;
  if (Array.isArray(me?.party)) {
    for (const m of me.party) {
      if (m && typeof m === 'object' && typeof m.ht === 'number' && Number.isFinite(m.ht) && m.ht > 0) partyCount += Math.floor(m.ht);
    }
  }
  if (!partyCount && typeof me?.ht === 'number' && Number.isFinite(me.ht) && me.ht > 0) partyCount = Math.floor(me.ht);
  if (count <= 0 && partyCount <= 0) return null;
  let own = null;
  if (count > 0) {
    const text = Number.isFinite(maxT) ? `REGEN ${Math.ceil(maxT)}s` : 'REGEN';
    own = { text, title: sumHeal > 0 ? `Healing over time: +${sumHeal} HP per tick, ${text}` : `Healing over time: ${text}` };
  }
  const party = partyCount > 0 ? { text: `PARTY REGEN ×${partyCount}`, title: 'Bench partners are regenerating HP over time' } : null;
  return { key: `${own ? own.text : ''}|${party ? party.text : ''}`, own, party };
}
// BR-ENVCOMBAT: env-zone badges for the local player standing inside a snapshot zone carrying env (z.env from shared/world/snapshot.js).
// Titles match the landed sim rules in shared/terrainCombat.js, shared/world/combat.js and shared/world/movement.js.
// Only ice and fire zones are emitted today (water/grass stay as forward-compatible entries; Electric-on-water is a hit-time effect).
const ENV_ZONES = Object.freeze({
  ice: { label: 'ICE FIELD', type: 'ice', title: 'Frozen ground: non-Ice types move slower inside' },
  fire: { label: 'EMBER FIELD', type: 'fire', title: 'Burning patch: scorches and burns everything inside except the caster' },
  water: { label: 'WATER', type: 'water', title: 'Water: Electric moves conduct through it and hit harder' },
  grass: { label: 'GRASS', type: 'grass', title: 'Grass: Fire moves set it alight' },
});
// BR-ENVCOMBAT: nearest containing env zone (smallest r - dist, first in array order on ties); malformed zones and non-finite coords are skipped.
function envZoneAt(zones, x, y) {
  if (!Array.isArray(zones) || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null,
    bestGap = Infinity;
  for (const zn of zones) {
    if (!zn || typeof zn !== 'object') continue;
    if (typeof zn.env !== 'string' || !zn.env || !Object.prototype.hasOwnProperty.call(ENV_ZONES, zn.env)) continue;
    if (typeof zn.x !== 'number' || typeof zn.y !== 'number' || typeof zn.r !== 'number' || !Number.isFinite(zn.x) || !Number.isFinite(zn.y) || !Number.isFinite(zn.r) || zn.r <= 0) continue;
    const dist = Math.hypot(x - zn.x, y - zn.y);
    if (!Number.isFinite(dist) || dist > zn.r) continue;
    const gap = zn.r - dist;
    if (gap < bestGap) {
      bestGap = gap;
      best = { kind: zn.env, label: ENV_ZONES[zn.env].label, type: ENV_ZONES[zn.env].type, title: ENV_ZONES[zn.env].title };
    }
  }
  return best;
}
// BR-HERDS: nearest live migrating herd (snap.herds rows {id,x,y,r,n,sp,t}) to the local player; malformed rows skipped, null when none is near.
function herdNear(herds, x, y) {
  if (!Array.isArray(herds) || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null,
    bd = HERD.hudRange;
  for (const h of herds) {
    if (!h || typeof h !== 'object') continue;
    if (!Number.isFinite(h.x) || !Number.isFinite(h.y) || !Number.isFinite(h.n) || h.n <= 0) continue;
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}
function hud(players, now) {
  if (!me) return;
  if (me.duel?.id) duelMate = me.duel.id;
  const p = players.get(me.id);
  if (p) {
    const ratio = Math.max(0, p.hp / p.mh);
    setOnce('name', `${data.species[p.sp].n}${p.sh ? ' ✦' : ''}`, v => {
      setText('#meName', v);
    });
    setOnce('lv', p.l, v => {
      setText('#meLv', `Lv${v}`);
    });
    setOnce('hp', `${p.hp}/${p.mh}`, v => {
      setText('#hpText', v);
      setStyle('#hpFill', 'width', `${ratio * 100}%`);
      const fill = $('#hpFill');
      if (fill) fill.className = ratio > 0.5 ? 'ok' : ratio > 0.2 ? 'warn' : 'low';
    });
    const duel = me.duel || p.dl;
    const assist = duel ? null : assistStatus(me);
    const hot = hotStatus(me);
    const env = envZoneAt(snap?.z, p.x, p.y); // BR-ENVCOMBAT: only appends to the key when inside a known env zone, so env-free snapshots keep the old key
    const herd = herdNear(snap?.herds, p.x, p.y); // BR-HERDS: only appends to the key when a migrating herd is near, so herd-free snapshots keep the old key
    const tr = traitRead(me.tr ?? p.tr); // BR-PERSONALITY: active trait from mine(p).tr with p.tr fallback; null hides the trait badge and leaves every key below unchanged
    const rawBond = me.bd ?? p.bd; // BR-FRIENDSHIP: active bond from mine(p).bd with p.bd fallback; non-numeric hides the badge and leaves every key below unchanged
    const bond = bondValue(rawBond) !== null ? bondRead(rawBond) : null;
    setOnce(
      'st',
      `${p.el ? `${p.el.b}/${p.el.d}|` : ''}${p.s}|${me.temp?.k}|${me.temp?.t}|${me.wx?.t}|${me.wx?.s}|${p.pt}|${me.streak}|${me.duel ? 1 : 0}|${p.dl ? 1 : 0}|${me.race ? `R:${me.race.cp}:${Math.ceil(me.race.lim - me.race.t)}` : ''}${(me.raceCd ?? 0) > 0 && !me.race ? `|rc:${Math.ceil(me.raceCd)}` : ''}${me.fish ? `|F:${me.fish.bite ? 1 : 0}:${me.fish.pts}:${me.fish.cast}:${Math.ceil(me.fish.lim - me.fish.t)}` : ''}${me.contest ? `|C:${me.contest.round}:${me.contest.pts}:${Math.ceil(me.contest.lim - me.contest.t)}` : ''}${me.bracket ? `|B:${me.bracket.round}:${me.bracket.wins}:${Math.ceil(me.bracket.lim - me.bracket.t)}` : ''}${(me.actCd ?? 0) > 0 && !me.fish && !me.contest && !me.bracket ? `|ac:${Math.ceil(me.actCd)}` : ''}|${me.ex ? `E:${me.ex.wave}:${me.ex.foes}:${Math.ceil(me.ex.lim - me.ex.t)}` : ''}${me.ex ? `|ex2:${me.ex.room}:${me.ex.boss}:${me.ex.raid ? 1 : 0}:${me.ex.dmg || 0}:${me.ex.kos || 0}` : ''}|${snap?.tc ? `TC:${snap.tc.red}:${snap.tc.blue}:${Math.ceil(snap.tc.lim - snap.tc.t)}` : ''}|${snap?.sv ? `SV:${snap.sv.have}:${snap.sv.need}:${Math.ceil(snap.sv.lim - snap.sv.t)}` : ''}|${assist ? `${assist.cls}:${assist.text}` : ''}${hot ? '|' + hot.key : ''}${env ? '|' + env.kind : ''}${tr ? '|' + tr.name : ''}${bond ? '|bd:' + bond.value + ':' + bond.key : ''}${herd ? `|hd:${herd.id}:${herd.n}:${Math.ceil(herd.t || 0)}` : ''}${me.incubator ? `|eg:${Math.floor(eggProgress(me.incubator) * 100)}:${me.eggs ?? 0}:${me.incubator.need}:${Math.round(me.incubator.walked)}` : (me.eggs ?? 0) > 0 ? `|egs:${me.eggs}` : ''}`,
      () => {
        const box = $('#meStatus');
        if (!box) return;
        box.textContent = '';
        if (duel) {
          const b = el('span', 'badge', 'DUEL');
          b.title = '1v1 catch duel: defeat your opponent to catch it';
          box.append(b, ' ');
        } else if (assist) {
          const b = el('span', assist.cls, assist.text);
          b.title = assist.title;
          box.append(b, ' ');
        }
        if (hot?.own) {
          const b = el('span', 'badge regen', hot.own.text);
          b.title = hot.own.title;
          box.append(b, ' ');
        }
        if (hot?.party) {
          const b = el('span', 'badge regen', hot.party.text);
          b.title = hot.party.title;
          box.append(b, ' ');
        }
        for (const side of ['buff', 'debuff']) {
          const [type, n] = p.el?.[side === 'buff' ? 'b' : 'd'] || [];
          const info = elementInfo(type, side, n);
          if (!info) continue;
          const b = el('span', 'badge el', `${side === 'buff' ? '▲' : '▼'} ${info.name.toUpperCase()}${n > 1 ? ' ×' + n : ''}`);
          b.title = `${info.name}: ${info.rule}`;
          paintType(b, type);
          box.append(b, ' ');
        }
        if (p.s && STATUS_UI[p.s]) {
          const u = statusUi(p.s);
          const b = el('span', 'badge', u.label);
          b.style.setProperty('--pk-type-bg', u.bg);
          b.style.setProperty('--pk-type-fg', u.fg);
          box.append(b, ' ');
        }
        if (me.wx) {
          const code = TYPE_UI[me.wx.t] ? typeUi(me.wx.t).code : String(me.wx.t).slice(0, 3).toUpperCase();
          const b = el('span', 'badge', `${code}${me.wx.s ? ' ' + me.wx.s + 's' : ''}`);
          if (TYPE_UI[me.wx.t]) paintType(b, me.wx.t);
          box.append(b, ' ');
        }
        if (me.streak >= 2) {
          const b = el('span', 'badge amber', `STREAK ×${me.streak} +${Math.min(me.streak, 10) * 10}% EXP`);
          box.append(b, ' ');
        }
        if (env) {
          // BR-ENVCOMBAT: token-painted env badge; text label carries the state, title repeats the rule wording
          const b = el('span', 'badge env', env.label);
          b.title = env.title;
          paintType(b, env.type);
          box.append(b, ' ');
        }
        if (tr) {
          // BR-PERSONALITY: token-painted trait badge; the uppercase name is the state, the title repeats the trait rule
          const b = el('span', 'badge trait', tr.name.toUpperCase());
          b.title = 'Trait: ' + tr.name + (tr.desc ? ' — ' + tr.desc : '');
          box.append(b, ' ');
        }
        if (bond) {
          // BR-FRIENDSHIP: token-painted bond badge; the tier name (or value when unnamed) is the state, the title repeats the full bond line
          const b = el('span', 'badge bond', bond.name ? '♥ ' + bond.name.toUpperCase() : '♥ ' + bond.value);
          b.title = bondTip(bond.value);
          box.append(b, ' ');
        }
        if (herd) {
          // BR-HERDS: nearby migrating herd badge, keyed into setOnce('st') above.
          const b = el('span', 'badge amber', `HERD ×${herd.n}`);
          b.title = 'Wild herd migrating nearby under its alpha: pack mates follow the leader and answer its calls';
          box.append(b, ' ');
        }
        if (me.temp) box.append(`${me.temp.k === 'mega' ? 'MEGA' : 'DMAX'} ${me.temp.t}s `);
        if (snap?.sv) {
          // BR-HOSTED: shared Survey Rally progress/timer badge, keyed into setOnce('st') above.
          const sv = snap.sv;
          const b = el('span', 'badge', `SURVEY ${sv.have}/${sv.need} ${Math.max(0, Math.ceil(sv.lim - sv.t))}s`);
          b.title = 'Shared Survey Rally: discover new sites or relics together before the timer runs out';
          box.append(b, ' ');
        }
        if (snap?.tc) {
          // BR-SOCIAL: Team Challenge score/timer badge, keyed into setOnce('st') above.
          const tc = snap.tc;
          const b = el('span', 'badge', `TEAM ${tc.red}/${tc.need} - ${tc.blue}/${tc.need} ${Math.max(0, Math.ceil(tc.lim - tc.t))}s`);
          b.title = 'Team Challenge: first team to the KO target wins';
          box.append(b, ' ');
        }
        if (me.ex) {
          // BR-COOP: expedition wave/foes/timer badge, keyed into setOnce('st') above.
          const b = el('span', 'badge', `EXPEDITION ${me.ex.wave}/${me.ex.waves} ${me.ex.foes} foes ${Math.max(0, Math.ceil(me.ex.lim - me.ex.t))}s`);
          b.title = 'Co-op expedition: clear every wave before the timer runs out';
          box.append(b, ' ');
          if (me.ex.raid) {
            // BR-COOP-S2: raid charter room/boss badge next to the expedition badge.
            const rb = el('span', 'badge amber', `RAID ${COOP_CHARTERS.find(c => c.id === me.ex.charter)?.n || me.ex.charter || 'charter'} ${me.ex.room}/${me.ex.rooms}${me.ex.boss ? ' BOSS' : ''}`);
            rb.title = 'Legendary raid charter: clear every room and defeat the boss leader';
            box.append(rb, ' ');
          }
        }
        if (me.race) {
          // BR-ACTIVITIES: Town Circuit timer badge (gate progress and seconds left), keyed into setOnce('st') above.
          const b = el('span', 'badge', `RACE ${me.race.cp}/${me.race.gates?.length ?? RACE.gates} ${Math.max(0, Math.ceil(me.race.lim - me.race.t))}s`);
          b.title = 'Town Circuit: reach the highlighted gate before the timer runs out';
          box.append(b, ' ');
        } else if (me.raceCd > 0) {
          const b = el('span', 'badge', `RACE CD ${Math.ceil(me.raceCd)}s`);
          b.title = 'Town Circuit cooldown';
          box.append(b, ' ');
        }
        if (me.fish) {
          // BR-ACTIVITIES-S2: fishing competition badge with bite prompt and timer, keyed into setOnce('st') above.
          const left = Math.max(0, Math.ceil(me.fish.lim - me.fish.t));
          const b = el('span', 'badge', me.fish.bite ? `FISH BITE! ${me.fish.pts}/${me.fish.rival} ${left}s` : `FISH ${me.fish.pts}/${me.fish.rival} cast ${me.fish.cast}/${me.fish.casts} ${left}s`);
          b.title = 'Fishing competition: press L or a move when a bite appears to reel in a catch';
          box.append(b, ' ');
        }
        if (me.contest) {
          // BR-ACTIVITIES-S2: move-appeal contest progress badge.
          const b = el('span', 'badge', `CONTEST ${me.contest.round}/${me.contest.rounds} ${me.contest.pts}/${me.contest.rival} ${Math.max(0, Math.ceil(me.contest.lim - me.contest.t))}s`);
          b.title = 'Move-appeal contest: use moves 1-4 to perform appeals and beat the rival total';
          box.append(b, ' ');
        }
        if (me.bracket) {
          // BR-ACTIVITIES-S2: battle bracket wins and alive count badge.
          const b = el('span', 'badge', `BRACKET ${me.bracket.wins}W ${me.bracket.alive} left ${Math.max(0, Math.ceil(me.bracket.lim - me.bracket.t))}s`);
          b.title = 'Battle bracket: win each seeded round to take the crown';
          box.append(b, ' ');
        }
        if (!me.fish && !me.contest && !me.bracket && (me.actCd ?? 0) > 0) {
          const b = el('span', 'badge', `ACT CD ${Math.ceil(me.actCd)}s`);
          b.title = 'Fishing, contest and bracket cooldown';
          box.append(b, ' ');
        }
        if (me.incubator) {
          const pct = Math.floor(eggProgress(me.incubator) * 100);
          const b = el('span', 'badge', `EGG ${pct}%${me.eggs ? ` +${me.eggs}` : ''}`);
          b.title = `Incubating a ${me.incubator.src || 'wild'} egg: ${Math.round(me.incubator.walked)}/${me.incubator.need} px walked`;
          box.append(b, ' ');
        } else if ((me.eggs ?? 0) > 0) {
          const b = el('span', 'badge', `EGGS ${me.eggs}/${EGG.max}`);
          b.title = 'Pokemon Eggs waiting for the incubator';
          box.append(b, ' ');
        }
        if (p.pt) box.append('SAFE');
      },
    );
    setOnce(
      'ab',
      `${p.f}|${me.ab}${tr ? '|' + tr.name : ''}${bond ? '|bd:' + bond.value + ':' + bond.key : ''}${me.incubator ? `|eg:${Math.floor(eggProgress(me.incubator) * 100)}:${me.eggs ?? 0}:${me.incubator.need}:${Math.round(me.incubator.walked)}` : (me.eggs ?? 0) > 0 ? `|egs:${me.eggs}` : ''}`,
      () => {
        const a = data.abilities[me.ab];
        setText('#meAb', `${a?.n || me.ab}${ABIL[me.ab] ? '' : ' (no effect yet)'}`);
        const ab = $('#meAb');
        if (ab) ab.title = a?.e || '';
        const info = $('#info');
        if (info && !info.hidden) showInfo(info, p.f, me);
      },
    );
    // BR-EXPLORE: refresh an open Info panel when the discovered site count changes; legacy snapshots without disc/ds keep the key at ''.
    const sites = siteCount(me);
    setOnce('disc', sites === null ? '' : sites, () => {
      const info = $('#info');
      if (info && !info.hidden) showInfo(info, p.f, me);
    });
    // BR-STORY: refresh the Info panel when the relic count changes.
    const relics = relicCount(me);
    setOnce('rs', relics === null ? '' : relics, () => {
      const info = $('#info');
      if (info && !info.hidden) showInfo(info, p.f, me);
    });
    setStyle('#expFill', 'width', `${me.hi > me.lo ? ((me.exp - me.lo) / (me.hi - me.lo)) * 100 : 100}%`);
  }
  // Team mode: the shared score sits under the ability line, so it needs no extra widget.
  setOnce('team', `${me.team}|${JSON.stringify(me.th)}`, () => {
    const box = $('#teamScore');
    if (!box) return;
    box.hidden = !me.team;
    if (!me.team) return;
    const t = me.th || {};
    const side = x => `${x === 'red' ? 'Red' : 'Blue'} ${t[x]?.l || 0} Lv · ${t[x]?.kos || 0} KO · ${t[x]?.alive || 0} up`;
    box.textContent = `You are ${me.team === 'red' ? 'Red' : 'Blue'} — ${side('red')} | ${side('blue')}`;
    box.classList.toggle('team-red', me.team === 'red');
    box.classList.toggle('team-blue', me.team !== 'red');
  });
  const areaClim = me.climate ? climateById(me.climate) : null;
  setOnce('where', `${me.region}|${me.biome}|${me.climate}|${me.town}`, () => {
    const t = me.town && renderer.towns.find(x => x.n === me.town && x.region === me.region);
    if (t) visited.add(t.id);
    const area = `${BIOMES[me.biome]?.n || ''}${areaClim ? ` - ${areaClim.n}` : ''}`;
    if (!me.dead) showSign(me.town || REGIONS[me.region]?.n, me.town ? `${REGIONS[me.region]?.n} - Pokémon Center` : area);
    setText('#where', `${REGIONS[me.region]?.n} - ${me.town ? `${me.town} (Pokémon Center: healing)` : area}`);
  });
  setOnce('bag', `${me.item}|${pcCount(me.pc)}`, () => {
    const it = HELD[me.item];
    const pc = pcCount(me.pc);
    setText('#pcHud', `PC ${pc}`);
    const pcEl = $('#pcHud');
    if (pcEl) pcEl.title = `Pokémon stored in your PC: ${pc}`;
    const box = $('#held');
    if (!box) return;
    box.textContent = '';
    if (it) {
      const img = el('img');
      img.src = `/items/${me.item}.png`;
      img.alt = it.n;
      box.append(img, it.n);
      box.title = it.e;
    } else {
      box.append('No held item');
      box.title = 'Pick up held items on the map';
    }
  });
  // BR-FRIENDSHIP: append the raw active and bench bd values so party slot bond tooltips refresh when they change
  const partyBd = [me.bd ?? p?.bd ?? null, ...(Array.isArray(me.party) ? me.party : []).map(m => m?.bd ?? null)];
  setOnce('party', JSON.stringify(me.party) + (p?.f || '') + me.swapCd + (p?.tr || '') + '|' + JSON.stringify(partyBd), () => renderParty(p));

  const sig = sigFor(p, me);
  const trAct = me.tr ?? p?.tr,
    trTip = traitText(trAct),
    trKey = traitRead(trAct)?.name || '';
  moveBtns.forEach((b, i) => {
    const mv = me.moves[i],
      m = data.moves[mv],
      isSig = !!m && !!sig && mv === sig;
    b.classList.toggle('sig', isSig);
    setOnce('mv' + i, `${mv}|${isSig ? 1 : 0}${trKey ? '|' + trKey : ''}`, () => {
      b.textContent = '';
      b.classList.toggle('empty', !m);
      if (m && TYPE_UI[m.t]) paintType(b, m.t);
      else clearType(b);
      b.append(el('span', 'k', `${i + 1}`), m ? m.n : '—');
      if (isSig) b.append(el('span', 'sigBadge', '★'));
      b.append(el('span', 'ty', m ? `${KIND[m.k]?.label || String(m.k || '').toUpperCase()} · ${m.t}${m.p ? ' ' + m.p : ''}` : ''), el('div', 'cd'));
      const desc = m
        ? `${m.n}: ${KIND_HELP[m.k] || 'Move'}. ${m.c} ${m.t}, power ${m.p || '-'}, PP ${m.pp}${m.ail !== 'none' ? `, may cause ${m.ail}` : ''}${m.mh[1] > 1 ? `, hits ${m.mh[0]}-${m.mh[1]}x` : ''}`
        : '';
      const tip = isSig ? `${desc} ★ ${SIG_TITLE}` : desc;
      b.title = tip && trTip ? `${tip} · ${trTip}` : tip || trTip;
    });
    const cd = b.querySelector('.cd');
    if (m && cd) cd.style.height = `${Math.min(1, me.cd[i] / cooldown(m.pp, m.p)) * 100}%`;
  });

  const dcd = $('#dodgeCd');
  if (dcd) dcd.style.height = `${Math.min(1, me.dcd / me.dmax) * 100}%`;
  setOnce('ups', `${me.pts}|${me.up.join()}`, () => {
    const ups = $('#ups');
    if (ups) {
      ups.classList.toggle('has', me.pts > 0);
      ups.hidden = !(me.pts > 0);
    }
    setText('#upPts', me.pts > 0 ? `${me.pts} point${me.pts > 1 ? 's' : ''} to spend` : 'Level up to earn points');
    upBtns.forEach((b, i) => {
      b.textContent = '';
      const pips = el('span', 'pips'),
        name = el('span', 'nm', STAT_NAMES[i]);
      name.dataset.n = me.up[i];
      for (let k = 0; k < UPGRADE_MAX; k++) pips.append(el('i', k < me.up[i] ? 'on' : ''));
      b.append(el('span', 'kk', UP_KEYS[i]), name, pips, el('span', 'plus', me.up[i] >= UPGRADE_MAX ? 'MAX' : '+'));
      b.disabled = !(me.pts > 0) || me.up[i] >= UPGRADE_MAX;
    });
    const info = $('#info');
    if (info && !info.hidden && p) showInfo(info, p.f, me);
  });
  setOnce('pending', me.pending, mv => {
    const box = $('#learn');
    if (!box) return;
    const wasHidden = box.hidden;
    if (!mv) {
      box.hidden = true;
      if (!wasHidden) blurDialog(box);
      return;
    }
    box.textContent = '';
    const title = el('h3', 'sr-only', 'Learn a move');
    title.id = 'learnTitle';
    box.append(title, el('div', '', `${data.species[p?.sp]?.n || 'Your Pokémon'} wants to learn ${data.moves[mv].n}! Forget which move? (Shift+1-4, X to skip)`));
    const opts = el('div', 'opts');
    me.moves.forEach((old, i) => {
      const b = el('button', 'btn', `${i + 1}. ${data.moves[old].n}`);
      b.onclick = () => src.learn(i);
      opts.append(b);
    });
    const skip = el('button', 'btn', `Don't learn`);
    skip.onclick = () => src.learn(-1);
    opts.append(skip);
    box.append(opts);
    box.hidden = false;
    if (wasHidden) focusDialog(box);
  });

  const near = p && snap.p.find(q => q.np && q.np[3] && Math.hypot(q.x - p.x, q.y - p.y) < 300);
  promptLeader = near || null;
  const item = near || !me.item ? null : src.heldNear?.();
  setOnce('prompt', near ? `${near.id}|${near.np[4]}` : item ? `item|${item.k}|${me.item}` : '', () => {
    const prompt = $('#prompt');
    if (!prompt) return;
    prompt.hidden = !near && !item;
    if (item) prompt.textContent = `V: swap ${HELD[me.item]?.n || 'your item'} for ${HELD[item.k].n} (${HELD[item.k].e})`;
    if (!near) return;
    const [kind, r, idx] = near.np,
      reg = REGIONS[r];
    if (near.np[4]) {
      prompt.textContent = `${near.n} is resting...`;
      return;
    }
    if (kind === 3) {
      prompt.textContent = `G: challenge ${near.n}`;
      return;
    }
    if (kind === 1) {
      const [n, t, badge] = reg.gyms[idx],
        got = profile.badges(r).includes(idx);
      prompt.textContent = `G: challenge ${n} (${t.toUpperCase()}) for the ${badge}${got ? ' ✓' : ''}`;
    } else {
      const need = Math.min(8, reg.gyms.length),
        have = profile.badges(r).length;
      prompt.textContent =
        have >= need ? `G: challenge the ${reg.league.n} (${reg.league.members.length} battles in a row)` : `${reg.league.n}: collect ${need} ${reg.n} badges first (${have}/${need})`;
    }
  });
  const br = snap.br;
  const brBox = $('#brBox');
  if (brBox) {
    brBox.hidden = !br;
    if (br) {
      setOnce('br', `${br.round}|${br.alive}|${br.wait}|${br.shrink}|${br.over}|${br.ph}`, () => {
        const b = $('#brBox');
        if (!b) return;
        b.textContent = br.over ? `Next round in ${br.over}s` : `Round ${br.round} · ${br.alive} alive · ${br.shrink ? 'ZONE CLOSING!' : `zone shrinks in ${br.wait}s`}`;
        b.classList.toggle('hot', !!br.shrink);
      });
    }
  }
  setOnce('dead', `${me.dead}|${br?.over ? 1 : 0}`, () => {
    const death = $('#death');
    const wasHidden = !death || death.hidden;
    if (death) death.hidden = !me.dead;
    if (me.dead && wasHidden) focusDialog(death);
    else if (!me.dead && !wasHidden) blurDialog(death);
    if (!me.dead) return;
    pickers.forEach(pk => pk.refresh());
    const sp = p ? data.species[p.sp].n : 'Your Pokémon';
    const place = me.mode === 'br' && me.place ? ` You placed #${me.place}.` : '';
    setText('#deathMsg', `${sp} fainted!${me.killer ? ` KO'd by ${me.killer}.` : ''}${place}`);
    const { run, secs } = saveRun();
    setText('#lifeStats', `This run: ${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s · peak Lv${life.peak} · ${life.kos} KOs · ${life.cats} caught · ${metres(run)} m · ${life.badges} badges`);
    setText('#deathSub', me.mode === 'br' && !br?.over ? 'Spectating until the round ends...' : 'Pick a partner and jump back in:');
  });
  const respawn = $('#respawnBtn');
  if (respawn) respawn.disabled = !(me.deadT > 1.5) || (me.mode === 'br' && !br?.over);

  if (now - lbAt > 500) {
    lbAt = now;
    const ranked = [...players.values()].filter(q => !q.w && !q.np).sort((a, b) => b.e - a.e);
    const list = $('#lbList');
    if (list) {
      list.textContent = '';
      ranked.slice(0, 5).forEach(q => {
        const mineRow = q.id === me.id;
        list.append(el('li', `${mineRow ? 'mine' : ''} ${q.d ? 'out' : ''}`, `${mineRow ? '▸ ' : ''}${q.n} · ${data.species[q.sp].n} Lv${q.l}${q.ks >= 3 ? ` ×${q.ks}` : ''}`));
      });
    }
    const rank = ranked.findIndex(q => q.id === me.id);
    setText('#myRank', rank >= 5 ? `You: #${rank + 1}` : '');
  }
}

function renderParty(p) {
  const box = $('#party');
  if (!box) return;
  box.textContent = '';
  const slot = (form, lvl, hp, mh, sh, label, onClick, cls, trait, bond) => {
    const b = el('button', `slot ${cls}`),
      img = el('img'),
      bar = el('i'),
      wrap = el('span', 'hpb');
    img.src = `/sprites/${sh ? 'shiny/' : ''}${spriteId(form)}.png`;
    img.alt = '';
    bar.style.width = `${Math.max(0, hp / mh) * 100}%`;
    wrap.append(bar);
    b.append(img, el('span', 'lv', `Lv${lvl}`), wrap, el('span', 'key', label));
    const tip = traitText(trait); // BR-PERSONALITY: active and bench trait on the slot tooltip; empty when the trait is missing or unknown
    // BR-FRIENDSHIP: numeric bond joins the trait tooltip with ' · '; a missing or non-numeric bd keeps the old title unchanged
    const bdTip = bondValue(bond) !== null ? bondTip(bond) : '';
    const title = tip && bdTip ? `${tip} · ${bdTip}` : tip || bdTip;
    if (title) b.title = title;
    if (onClick) b.onclick = onClick;
    box.append(b);
  };
  if (p) slot(p.f, p.l, p.hp, p.mh, p.sh, 'ACTIVE', null, 'active', p.tr, me.bd ?? p.bd);
  me.party.forEach((m, i) => slot(m.form, m.lvl, m.hp, m.mh, m.sh, m.fainted ? 'FAINTED' : me.swapCd > 0 ? '...' : i ? 'R×2' : 'R', () => src.swap(i), m.fainted ? 'fainted' : '', m.tr, m.bd));
  for (let i = me.party.length; i < 2; i++) {
    const empty = el('div', 'slot empty', 'C + attack');
    empty.title = 'Hold C + attack a wild Pokémon to start a 1v1 duel; win to catch it';
    box.append(empty);
  }
}

function openJourney() {
  const box = $('#journeyList');
  box.textContent = '';
  // BR-ACHIEVEMENTS: milestone summary, earned title/cosmetic selectors, Showcase timeline and progress rows at the top of Journey.
  profile.p.achievements = achievementDefaults(profile.p.achievements);
  const ledger = profile.p.achievements;
  const stats = achievementStats(profile.p, me || {});
  const regions = regionProgress(profile.p, me || {});
  const achRows = achievementProgress(stats);
  const achEarned = Object.keys(ledger.earned).length;
  const curTitle = achievementTitle(profile.p.achievements);
  const curFlair = achievementCosmetic(ledger);
  const ms = el('div', 'jRow');
  ms.append(
    el('b', '', 'Milestones'),
    el(
      'div',
      'dim',
      `${achEarned}/${achRows.length} achievements unlocked - ${stats.regionBadges}/${REGIONS.length} region badges${curTitle ? ` - Title: ${curTitle.n}` : ''}${curFlair ? ` - Flair: ${curFlair.n}` : ''}`,
    ),
  );
  const earnedTitles = ACHIEVEMENTS.filter(a => a.title && profile.p.achievements.earned[a.id]);
  if (earnedTitles.length) {
    const bar = el('div', 'dim');
    earnedTitles.forEach(a => {
      const label = a.titleName || a.n;
      const equipped = profile.p.achievements.title === a.id;
      const btn = el('button', 'btn small', equipped ? `Equipped: ${label}` : `Equip ${label}`);
      btn.disabled = equipped;
      btn.onclick = ev => {
        ev.stopPropagation();
        if (achievementEquip(profile.p.achievements, a.id)) {
          profile.dirty = true;
          profile.save();
          if (typeof src?.title === 'function') src.title(a.id);
          say(ACHIEVEMENT_FEED.equipped(label));
          openJourney();
        }
      };
      bar.append(btn, ' ');
    });
    ms.append(bar);
  }
  const earnedCosmetics = COSMETICS.filter(c => profile.p.achievements.earned[c.achievement]);
  if (earnedCosmetics.length) {
    const bar = el('div', 'dim');
    earnedCosmetics.forEach(c => {
      const equipped = profile.p.achievements.cosmetic === c.id;
      const btn = el('button', 'btn small', equipped ? `Worn: ${c.n}` : `Wear ${c.n}`);
      btn.disabled = equipped;
      btn.title = c.desc;
      btn.onclick = ev => {
        ev.stopPropagation();
        if (achievementEquipCosmetic(profile.p.achievements, c.id)) {
          profile.dirty = true;
          profile.save();
          say(ACHIEVEMENT_FEED.flair(c.n));
          openJourney();
        }
      };
      bar.append(btn, ' ');
    });
    ms.append(bar);
  }
  box.append(ms);
  // BR-ACHIEVEMENTS-S2: Showcase page section - equipped title/flair, newest-first unlock timeline, region badges and cosmetics.
  const sc = el('div', 'jRow');
  sc.append(el('b', '', 'Showcase'));
  sc.append(el('div', 'dim', `Title: ${curTitle ? curTitle.n : 'none equipped'} | Flair: ${curFlair ? curFlair.n : 'none worn'}`));
  const showcase = achievementShowcase(ledger);
  if (showcase.length) {
    sc.append(el('div', 'dim', `Unlock timeline (${showcase.length})`));
    for (const a of showcase) sc.append(el('div', 'dim', `${fmtStamp(a.at)} - ${a.n}${a.titleName && a.titleName !== a.n ? ` (${a.titleName})` : ''}`));
  } else sc.append(el('div', 'dim', 'No achievements unlocked yet.'));
  const earnedRegions = regions.filter(r => r.complete);
  if (earnedRegions.length) {
    sc.append(el('div', 'dim', `Region badges (${earnedRegions.length}/${REGIONS.length})`));
    for (const r of earnedRegions) sc.append(el('div', 'dim', `${r.n} - ${fmtStamp(ledger.regionAt[r.region])}`));
  } else sc.append(el('div', 'dim', `Region badges 0/${REGIONS.length} - finish a region's gyms, league, Trail Chapter, relic and sites.`));
  if (earnedCosmetics.length) sc.append(el('div', 'dim', `Cosmetics unlocked: ${earnedCosmetics.map(c => c.n).join(', ')}`));
  box.append(sc);
  for (const r of achRows) box.append(el('div', 'dim', `${ledger.earned[r.id] ? '[x]' : '[ ]'} ${r.n} ${r.have}/${r.need} - ${r.desc}`));
  for (const r of achRows) box.append(el('div', 'dim', `${r.done ? '[x]' : '[ ]'} ${r.n} ${r.have}/${r.need} - ${r.desc}`));
  // BR-ACTIVITIES-S2: lifetime activity medals, points and the live room activity leaderboard.
  profile.p.medals = medalDefaults(profile.p.medals);
  const actRow = el('div', 'jRow');
  actRow.append(el('b', '', 'Activities'), el('div', 'dim', `${medalTotal(profile.p.medals)} medals - ${medalPoints(profile.p.medals)} activity points`));
  for (const m of MEDALS) {
    const have = medalCount(profile.p.medals, m.id);
    actRow.append(el('div', 'dim', `${have ? '[x]' : '[ ]'} ${m.n} x${have} - ${m.desc}`));
  }
  if (Array.isArray(snap?.lb) && snap.lb.length)
    actRow.append(
      el(
        'div',
        'dim',
        `Leaderboard: ${snap.lb
          .slice(0, 5)
          .map((x, i) => `${i + 1}. ${x.n} ${x.p} pts (${x.m} medals)`)
          .join(' | ')}`,
      ),
    );
  box.append(actRow);
  // BR-CLUBS: club summary, goal progress and join/leave controls inside Journey.
  profile.p.clubs = clubDefaults(profile.p.clubs);
  const club = clubProgress(profile.p.clubs, profile.p);
  const clubRow = el('div', 'jRow');
  clubRow.append(el('b', '', 'Club'), el('div', 'dim', club ? `${club.name} - ${club.motto} (${club.done}/${club.total} goals)` : 'No club joined - pick one below'));
  const clubBar = el('div', 'dim');
  for (const c of CLUBS) {
    const active = club && club.id === c.id;
    const btn = el('button', 'btn small', active ? `Current: ${c.n}` : `Join ${c.n}`);
    btn.title = c.motto;
    btn.disabled = active;
    btn.onclick = ev => {
      ev.stopPropagation();
      if (clubJoin(profile.p.clubs, c.id)) {
        profile.dirty = true;
        profile.save();
        say(CLUB_FEED.joined(c.n, c.motto));
        openJourney();
      }
    };
    clubBar.append(btn, ' ');
  }
  if (club) {
    const leave = el('button', 'btn small', 'Leave club');
    leave.onclick = ev => {
      ev.stopPropagation();
      if (clubLeave(profile.p.clubs)) {
        profile.dirty = true;
        profile.save();
        say(CLUB_FEED.left());
        openJourney();
      }
    };
    clubBar.append(leave);
  }
  clubRow.append(clubBar);
  if (club) for (const g of club.goals) clubRow.append(el('div', 'dim', `${g.done ? '[x]' : '[ ]'} ${g.label} ${g.have}/${g.need}${g.claimed ? ' (reward claimed)' : ''}`));
  box.append(clubRow);
  // BR-COOP-S2: expedition medals with progress rows and the legendary raid charter list inside Journey.
  profile.p.coopMedals = coopMedalDefaults(profile.p.coopMedals);
  const medalRows = coopMedalProgress(profile.p.coopMedals);
  const medalDone = medalRows.filter(r => r.done).length;
  const medalRow = el('div', 'jRow');
  medalRow.append(el('b', '', 'Expedition medals'), el('div', 'dim', `${medalDone}/${medalRows.length} earned - ${COOP_MEDAL_RULE}`));
  for (const r of medalRows) medalRow.append(el('div', 'dim', `${r.done ? '[x]' : '[ ]'} ${r.n} ${r.have}/${r.need} - ${r.desc}`));
  for (const c of COOP_CHARTERS) medalRow.append(el('div', 'dim', `Raid charter: ${c.n} (${c.site}) - ${c.desc}`));
  box.append(medalRow);
  // BR-STORY-S2: relic collection journal with found lore and regional mystery progress from the local player's mine().
  const journal = relicJournal(me?.relics, me?.myst);
  const journalFound = journal.filter(r => r.found).length;
  const journalSolved = journal.filter(r => r.mystery >= STORY.steps).length;
  const relicRow = el('div', 'jRow');
  relicRow.append(
    el('b', '', 'Relic journal'),
    el(
      'div',
      'dim',
      `${journalFound}/${journal.length} relics found - ${journalSolved}/${journal.length} regional mysteries solved - walk within 60 px of a relic to uncover it; K asks a keeper for a hint, L trades relics with a nearby trainer`,
    ),
  );
  for (const r of journal) {
    relicRow.append(el('div', 'dim', r.found ? `[x] ${r.n} - ${r.regionName}: ${r.lore}` : `[ ] ??? - ${r.regionName}`));
    if (r.mystery > 0) {
      const tail = r.mystery >= r.total ? `Mystery ${r.mystery}/${r.total} - ${r.epilogue}` : `Mystery ${r.mystery}/${r.total} - ${r.chapter}`;
      relicRow.append(el('div', 'dim', `  ${tail}`));
    }
  }
  box.append(relicRow);
  // BR-CLIMATE-S2: climate codex listing every climate, native types, sky, ambient note and wild effect.
  // BR-CLIMATE-S2/S3: climate codex listing every climate, native types, sky, ambient note and wild effect,
  // plus persisted seasonal discovery (profile.p.climateCodex), three story steps and per-region climate surveys.
  const codexState = (profile.p.climateCodex = climateCodexDefaults(profile.p.climateCodex));
  const story = climateStoryProgress(codexState);
  const codex = el('div', 'jRow');
  codex.append(el('b', '', 'Climate codex'));
  codex.append(el('div', 'dim', `Recorded ${story.climates}/${story.max.climates} climates and ${story.seasonEntries}/${story.max.seasons} season entries - ${CLIMATE_CODEX_RULE}`));
  for (const s of story.steps) codex.append(el('div', 'dim', `${s.done ? '[x]' : '[ ]'} ${s.text} ${s.have}/${s.need}`));
  for (const c of CLIMATES) {
    const row = story.rows.find(x => x.id === c.id),
      seasons = row ? SEASON.names.filter((_, i) => row.seasons[i]) : [],
      seenTxt = seasons.length ? `recorded in ${seasons.join(', ')}` : 'not yet recorded';
    codex.append(
      el(
        'div',
        'dim',
        `${c.n} - ${c.types.join('/')} types, sky ${c.sky}${c.id === me?.climate ? ' (here)' : ''} - ${CLIMATE_AMBIENT[c.id] || ''}${climateLevelShift(c.id) ? ` - wilds +${climateLevelShift(c.id)} Lv` : ''} - ${seenTxt}${seasons.length ? ` - ${CLIMATE_STORY[c.id] || ''}` : ''}`,
      ),
    );
  }
  box.append(codex);
  // BR-QUESTLINE-S2: epilogue journal pages for claimed trails, each with its epilogue line and long-form chapter story.
  const pages = questlineJournal(profile.p.questlines);
  const trailJournal = el('div', 'jRow');
  trailJournal.append(el('b', '', 'Trail journal'), el('div', 'dim', pages.length ? `${pages.length}/${REGIONS.length} pages written` : 'No journal pages yet - finish a region trail to write one'));
  for (const page of pages) {
    trailJournal.append(el('div', 'dim', `Page ${page.page}: ${page.title}${page.hosted ? ' - hosted goal done' : ''}`));
    trailJournal.append(el('div', 'dim', page.epilogue));
    for (const para of page.story) trailJournal.append(el('div', 'dim', para));
  }
  box.append(trailJournal);
  // BR-EGGS-S2: dedicated egg and incubator inventory panel.
  const eggPanel = el('div', 'jRow');
  eggPanel.append(el('b', '', `Eggs${me?.hatched ? ` - ${me.hatched} hatched` : ''}`));
  // BR-EGGS-S3: small procedural tier sprite beside each egg row (canvas drawn by art/eggs.js).
  const eggSprite = (tier, boost, progress) => {
    const c = el('canvas');
    c.width = EGG_SPRITE.w;
    c.height = EGG_SPRITE.h;
    c.setAttribute('aria-hidden', 'true');
    const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
    if (g) drawEgg(g, tier, EGG_SPRITE.w / 2, EGG_SPRITE.h / 2 + 1, EGG_SPRITE.r, { boost: !!boost, progress: progress || 0 });
    return c;
  };
  const inc = me?.incubator;
  if (inc) {
    const tier = EGG_TIER_BY_ID[inc.tier] || EGG_TIER_BY_ID.common;
    const row = el('div', 'dim');
    row.append(
      eggSprite(tier.id, me.boost, eggProgress(inc)),
      `Incubator: ${tier.n} egg (${inc.src || 'wild'}) - ${Math.floor(eggProgress(inc) * 100)}% (${Math.round(inc.walked)}/${inc.need} px) - pool: ${(inc.pool || []).map(sp => data.species[sp]?.n || sp).join(', ')}`,
    );
    eggPanel.append(row);
    if (me.boost)
      eggPanel.append(el('div', 'dim', `Active boost: ${me.boost.n || EGG_BOOST_BY_ID[me.boost.id]?.n || me.boost.id} - ${Math.round(me.boost.left)} px left (walking counts ${me.boost.mult}x)`));
  } else eggPanel.append(el('div', 'dim', 'Incubator: empty - Day-Care, tree bumps, quests and raids give eggs'));
  const waiting = Array.isArray(me?.waiting) ? me.waiting : [];
  if (waiting.length) {
    waiting.forEach((e, i) => {
      const tier = EGG_TIER_BY_ID[e.tier] || EGG_TIER_BY_ID.common;
      const row = el('div', 'dim');
      row.append(eggSprite(tier.id, false, 0), `Waiting ${i + 1}: ${tier.n} egg (${e.src || 'wild'}) - pool: ${(e.pool || []).map(sp => data.species[sp]?.n || sp).join(', ')}`);
      eggPanel.append(row);
    });
  } else eggPanel.append(el('div', 'dim', `Waiting eggs: 0/${EGG.max}`));
  // BR-EGGS-S3: incubator boost inventory with per-item use buttons and an egg gift action for nearby trainers.
  const ownedBoosts = me?.boosts || {};
  let boostBar = null;
  for (const b of EGG_BOOSTS) {
    const n = ownedBoosts[b.id] | 0;
    if (!n) continue;
    boostBar ||= el('div', 'dim');
    const btn = el('button', 'btn small', `Use ${b.n} (${n})`);
    btn.title = `Walking counts ${b.mult}x for ${b.budget} px of incubating`;
    btn.onclick = ev => {
      ev.stopPropagation();
      if (src && typeof src.eggBoost === 'function') src.eggBoost(b.id);
      openJourney();
    };
    boostBar.append(btn, ' ');
  }
  if (boostBar) eggPanel.append(boostBar);
  else eggPanel.append(el('div', 'dim', 'Incubator boosts: none - every 2nd hatch gives a Warm Incubator and every 5th a Super Incubator'));
  const giftBar = el('div', 'dim');
  const giftBtn = el('button', 'btn small', 'Gift first egg');
  giftBtn.title = `Gift your first waiting egg (or incubator egg) to the nearest trainer within ${EGG_GIFT.range} px`;
  giftBtn.onclick = ev => {
    ev.stopPropagation();
    socialWith('egg', EGG_GIFT.range);
  };
  giftBar.append(giftBtn);
  eggPanel.append(giftBar);
  box.append(eggPanel);
  let total = 0,
    got = 0;
  REGIONS.forEach((r, i) => {
    const row = el('div', 'jRow'),
      b = profile.badges(i),
      champ = profile.champs(i);
    total += r.gyms.length;
    got += b.length;
    row.append(el('b', '', r.n), el('div', 'dim', r.arc));
    // BR-QUESTLINE: per-region five-step trail progress line, epilogue and hosted goal once recorded.
    const q = questlineProgress(profile.p.questlines, i, { badges: b, champs: champ, deep: true });
    if (q) {
      row.append(el('div', 'dim', `Trail ${q.done}/${q.total}: ${q.steps.map(s => `${s.k} ${Math.min(s.have, s.need)}/${s.need}`).join(' | ')}`));
      if (q.complete) row.append(el('div', 'dim', q.epilogue));
      if (q.hosted) row.append(el('div', 'dim', `Hosted goal: Shared Survey cleared in ${r.n}`));
    }
    // BR-ACHIEVEMENTS-S2: per-region completion badge progress and unlock stamp.
    const rc = regions[i];
    row.append(
      el(
        'div',
        'dim',
        `${rc.complete ? '[x]' : '[ ]'} Region badge ${rc.gyms}/${rc.gymNeed} gyms | league ${rc.champ ? 'done' : 'open'} | trail ${rc.trail ? 'done' : 'open'} | relic ${rc.relic ? 'done' : 'open'} | sites ${rc.sites}/${rc.siteNeed}${rc.complete ? ` | ${fmtStamp(ledger.regionAt[i])}` : ''}`,
      ),
    );
    // BR-CLIMATE-S3: per-region climate survey checklist from the persisted codex ledger.
    const survey = climateSurveyProgress(codexState, i);
    if (survey) row.append(el('div', 'dim', `Climate survey ${survey.have}/${survey.need}: ${survey.steps.map(s => `${s.n} ${s.seen ? '[x]' : '[ ]'}`).join(', ')}`));
    const badges = el('div', 'jBadges');
    r.gyms.forEach(([n, t, badge, town], gi) => {
      const c = el('span', `jBadge ${b.includes(gi) ? 'got' : ''}`, b.includes(gi) ? '●' : '○');
      if (b.includes(gi) && TYPE_UI[t]) c.style.color = typeUi(t).deep;
      c.title = `${badge} · ${n} (${t}) at ${town}`;
      badges.append(c);
    });
    badges.append(el('span', `jLeague ${champ ? 'got' : ''}`, `${r.league.n}${champ ? ` ★×${champ}` : ''}`));
    row.append(badges);
    row.title = `${r.league.n}: ${r.league.members.map(m => m[0]).join(' → ')}`;
    box.append(row);
  });
  const trails = REGIONS.filter((_, i) => profile.p.questlines?.[i]?.claimed).length;
  const achCount = profile.p.achievements ? Object.keys(profile.p.achievements.earned).length : 0;
  $('#journeyHead').textContent =
    `Journey · ${got}/${total} badges · ${REGIONS.filter((_, i) => profile.champs(i)).length}/${REGIONS.length} leagues conquered | Trails ${trails}/${REGIONS.length} | Achievements ${achCount}/${ACHIEVEMENTS.length} | Relics ${journalFound}/${journal.length} | Codex ${story.climates}/${story.max.climates} climates (${story.seasonEntries}/${story.max.seasons} seasons) | Region badges ${stats.regionBadges}/${REGIONS.length}`;
  const panel = $('#journey');
  const wasHidden = panel.hidden;
  panel.hidden = false;
  if (wasHidden) focusDialog(panel);
}

function swapNext() {
  const i = me?.party.findIndex(m => !m.fainted);
  if (i >= 0) src.swap(i);
}

function toggleInfo() {
  const box = $('#info'),
    p = snap.p.find(q => q.id === me?.id);
  box.hidden = !box.hidden;
  if (!box.hidden && p) showInfo(box, p.f, me);
}
let visited = new Set();
let stopList = [];
let stopSeed = null;
let stopTownCount = -1;
function ensureStops() {
  const seed = renderer.world?.seed,
    towns = renderer.towns;
  if (!Number.isFinite(seed) || !Array.isArray(towns)) return stopList;
  if (stopSeed !== seed || stopTownCount !== towns.length) {
    stopSeed = seed;
    stopTownCount = towns.length;
    stopList = researchStops(seed, towns);
  }
  return stopList;
}
const flyCost = `Fly costs ${FLY_COST} upgrade point${FLY_COST === 1 ? '' : 's'}`;
// Click a town you've visited this game to Fly there.
$('#worldCanvas').onclick = e => {
  e.stopPropagation();
  const c = $('#worldCanvas'),
    rect = c.getBoundingClientRect(),
    s = renderer.worldScale,
    k = canvasScale(c);
  const mx = (e.clientX - rect.left) * k,
    my = (e.clientY - rect.top) * k;
  const t = renderer.towns.reduce((a, t) => (Math.hypot(t.x * s - mx, t.y * s - my) < Math.hypot(a.x * s - mx, a.y * s - my) ? t : a));
  if (Math.hypot(t.x * s - mx, t.y * s - my) > 14) return;
  if (!visited.has(t.id)) return toast(`Visit ${t.n} first to unlock Fly there`);
  if ((me?.pts ?? 0) < FLY_COST) return toast(flyCost);
  src.fly(t.id);
  toggleMap();
};

// One row per region: badges, towns seen and the natives that spawn there.
function renderMapPanel() {
  const panel = $('#mapPanel');
  panel.textContent = '';
  panel.append(el('div', 'mapHead', `${flyCost} · click a visited town`));
  if (me?.climate) {
    const c = climateById(me.climate);
    if (c)
      panel.append(
        el(
          'div',
          'dim',
          `Climate: ${c.n} - ${Math.round(c.temp)} C, ${Math.round(c.hum * 100)}% humidity, ${Math.round(c.alt)} m - favors ${c.types.join('/')} types - ${CLIMATE_AMBIENT[c.id] || ''}`,
        ),
      );
    const t = snap?.t ?? 0;
    panel.append(el('div', 'dim', `Season: ${seasonName(t)} (${Math.round(seasonPhase(t) * 100)}% of year) - ${snap?.sky?.[me.region] || 'clear'} sky`));
    // BR-CLIMATE-S3: persistent climate codex and story-step summary in the world map panel.
    const cs = climateStoryProgress(profile.p.climateCodex);
    panel.append(el('div', 'dim', `Climate codex: ${cs.climates}/${cs.max.climates} climates, ${cs.seasonEntries}/${cs.max.seasons} season entries - story ${cs.done}/${cs.total} steps`));
  }
  if (me) {
    const hereStops = ensureStops().filter(st => st.region === me.region).length;
    if (hereStops) panel.append(el('div', 'dim', `Research stops: ${hereStops} in this region - walk within ${RESEARCH_STOP.radius} px for a Rare Candy orb (${RESEARCH_STOP.cooldown}s cooldown)`));
    const inc = me.incubator;
    const eggLine = inc
      ? `Eggs: incubating ${EGG_TIER_BY_ID[inc.tier]?.n || 'Common'} ${inc.src || 'wild'} egg ${Math.floor(eggProgress(inc) * 100)}% (${Math.round(inc.walked)}/${inc.need} px)${me.eggs ? ` - ${me.eggs} waiting` : ''} - hatched ${me.hatched ?? 0}`
      : `Eggs: ${me.eggs ?? 0}/${EGG.max} waiting - hatched ${me.hatched ?? 0} - stand in a Pokemon Center 20 s for Day-Care eggs`;
    panel.append(el('div', 'dim', eggLine));
  }
  // BR-ACTIVITIES: race status line above the region rows; hidden/neutral text when idle.
  // BR-ACTIVITIES-S2: route hint (next gate town, distance and compass direction) plus circuit wording.
  const self = ownRow();
  const hint = me?.race && self ? routeHint(me.race, self.x, self.y) : null;
  const hintText = hint && hint.dist !== null && hint.dir ? ` - next ${hint.town ? `${hint.town} ` : 'gate '}${hint.dist} px ${hint.dir}` : '';
  const raceLine = me?.race
    ? `${me.race.circuit ? 'Grand Circuit' : 'Race'}: gate ${me.race.cp}/${me.race.gates?.length ?? RACE.gates} - ${Math.max(0, Math.ceil(me.race.lim - me.race.t))}s left${hintText} - press ${me.race.circuit ? 'Shift+T' : 'T'}`
    : (me?.raceCd ?? 0) > 0
      ? `Race cooldown: ${Math.ceil(me.raceCd)}s`
      : `Race: stand calm in a town and press T or START RACE (Shift+T for the ${CIRCUIT.towns}-town Grand Circuit)`;
  panel.append(el('div', 'dim', raceLine));
  // BR-ACTIVITIES-S2: fishing, contest and bracket status or hints, then medals and the activity leaderboard.
  const actLine = me?.fish
    ? `Fishing: ${me.fish.pts}/${me.fish.rival} pts - cast ${me.fish.cast}/${me.fish.casts}${me.fish.bite ? ' - BITE! press L or a move' : ''} - ${Math.max(0, Math.ceil(me.fish.lim - me.fish.t))}s`
    : me?.contest
      ? `Contest: ${me.contest.round}/${me.contest.rounds} appeals - ${me.contest.pts}/${me.contest.rival} pts - use moves 1-4 - ${Math.max(0, Math.ceil(me.contest.lim - me.contest.t))}s`
      : me?.bracket
        ? `Bracket: ${me.bracket.wins} win${me.bracket.wins === 1 ? '' : 's'} - ${me.bracket.alive} left - ${Math.max(0, Math.ceil(me.bracket.lim - me.bracket.t))}s`
        : (me?.actCd ?? 0) > 0
          ? `Activity cooldown: ${Math.ceil(me.actCd)}s`
          : `Activities: L fishing near water (${FISHING.casts} casts in ${FISHING.time} s), K appeal contest in town, Z bracket in town`;
  panel.append(el('div', 'dim', actLine));
  if (me) {
    const ledger = profile.p.medals,
      board = Array.isArray(snap?.lb) ? snap.lb : [];
    const boardText = board.length
      ? ` - Leaderboard: ${board
          .slice(0, 3)
          .map(x => `${x.n} ${x.p}`)
          .join(', ')}`
      : '';
    panel.append(el('div', 'dim', `Medals: ${medalTotal(ledger)} (${medalPoints(ledger)} pts)${boardText}`));
  }
  // BR-COOP: expedition status or hint under the race line.
  const expLine = me?.ex
    ? `Expedition: wave ${me.ex.wave}/${me.ex.waves} - ${me.ex.foes} foes left - ${Math.max(0, Math.ceil(me.ex.lim - me.ex.t))}s`
    : 'Expedition: stand at a hidden exploration site and press Shift+E';
  panel.append(el('div', 'dim', expLine));
  // BR-COOP-S2: room, raid charter / boss state, damage contribution and the raid/invite key hints.
  const raidLine = me?.ex
    ? `Co-op room ${me.ex.room}/${me.ex.rooms}${me.ex.raid ? ` - raid charter ${COOP_CHARTERS.find(c => c.id === me.ex.charter)?.n || me.ex.charter}${me.ex.boss ? ' - boss leader up' : ''}` : ''} - damage dealt ${Math.round(me.ex.dmg || 0)} - Q raid charter, Z invite trainers`
    : `Co-op: E expedition at a site, Q legendary raid charter (${COOP_CHARTERS.length} charters), Z invite nearby trainers`;
  panel.append(el('div', 'dim', raidLine));
  // BR-SOCIAL: Team Challenge status or social key hints.
  const socialLine = snap?.tc
    ? `Team Challenge: Red ${snap.tc.red}/${snap.tc.need} vs Blue ${snap.tc.blue}/${snap.tc.need} - ${Math.max(0, Math.ceil(snap.tc.lim - snap.tc.t))}s`
    : 'Social: U friendly duel with nearest trainer, Y team challenge (team mode)';
  panel.append(el('div', 'dim', socialLine));
  // BR-HOSTED: Shared Survey status or hosting hints.
  const hostedLine = snap?.sv
    ? `Shared Survey: ${snap.sv.have}/${snap.sv.need} found - ${Math.max(0, Math.ceil(snap.sv.lim - snap.sv.t))}s left`
    : 'Host: H tournament, N survey rally at a hidden site';
  panel.append(el('div', 'dim', hostedLine));
  // BR-STORY-S2: relic journal summary with keeper hint and relic trade keys.
  const relicRows = relicJournal(me?.relics, me?.myst);
  const relicFoundN = relicRows.filter(r => r.found).length;
  const relicMystN = relicRows.filter(r => r.mystery >= STORY.steps).length;
  panel.append(el('div', 'dim', `Relics: ${relicFoundN}/${relicRows.length} found - ${relicMystN} mysteries solved - K ask a keeper for a hint, L trade relics with nearest trainer`));
  // BR-BASES: camp status line, decoration shelf, crafted arts, chest/PC access and S2 actions inside the world map panel.
  if (me) {
    const deco = Array.isArray(me.camp?.decor) ? me.camp.decor : [];
    const c2 = me.camp2 || null;
    const crafts = Array.isArray(c2?.craft) ? c2.craft : [];
    const store = Array.isArray(c2?.store) ? c2.store : [];
    const own = ownRow();
    const near = !!me.camp && !!own && Math.hypot(own.x - me.camp.x, own.y - me.camp.y) <= baseRadius(deco);
    const camp = el('div', 'dim');
    if (!me.camp) camp.textContent = 'Camp: not pitched - press B on open land to pitch';
    else {
      const hint = near ? 'press B to huddle' : me.camp.moveCd > 0 ? `move cooldown ${Math.ceil(me.camp.moveCd)}s` : 'press B to move camp';
      camp.textContent = `Camp: ${deco.length}/${BASE.maxDecor} decorations${deco.length ? ` (${deco.join(', ')})` : ''} - ${hint}`;
    }
    panel.append(camp);
    if (me.camp) {
      panel.append(
        el(
          'div',
          'dim',
          `Camp depth: ${crafts.length}/${CAMP.craftSlots} crafted arts${crafts.length ? ` (${crafts.map(id => baseCraft(id)?.n || id).join(', ')})` : ''} - chest ${store.length}/${CAMP.storeMax} - visits ${c2?.visits ?? 0}, guests ${c2?.guests ?? 0}`,
        ),
      );
      const shelf = el('div', 'dim');
      BASE_DECOR.forEach((d, i) => {
        if (deco.includes(d.id)) return;
        const b = el('button', 'btn small', `+ ${d.n}`);
        b.title = d.desc;
        b.disabled = !near || deco.length >= BASE.maxDecor || me.dead;
        b.onclick = ev => {
          ev.stopPropagation();
          baseAct('decor', i);
        };
        shelf.append(b, ' ');
      });
      if (shelf.children.length) panel.append(shelf);
      // BR-BASES-S2: crafted art shelf (held-item recipes) inside the same map panel.
      const held = [me.item, ...(Array.isArray(me.party) ? me.party.map(m => m && m.item) : [])].filter(Boolean);
      const cshelf = el('div', 'dim');
      BASE_CRAFTS.forEach((d, i) => {
        if (crafts.includes(d.id)) return;
        const itemName = HELD[d.need]?.n || d.need;
        const b = el('button', 'btn small', `Craft ${d.n} (${itemName})`);
        b.title = d.desc;
        b.disabled = !near || me.dead || crafts.length >= CAMP.craftSlots || !held.includes(d.need);
        b.onclick = ev => {
          ev.stopPropagation();
          baseAct('craft', i);
        };
        cshelf.append(b, ' ');
      });
      if (cshelf.children.length) panel.append(cshelf);
      // BR-BASES-S2: play, travel, defend and visit actions.
      const acts = el('div', 'dim');
      const addBtn = (label, title, disabled, op) => {
        const b = el('button', 'btn small', label);
        b.title = title;
        b.disabled = disabled;
        b.onclick = ev => {
          ev.stopPropagation();
          baseAct(op);
        };
        acts.append(b, ' ');
      };
      addBtn('Play with party (Z)', 'Short camp play session: heals 3% and builds bond for the active and bench partners.', !near || me.dead || (c2?.playCd ?? 0) > 0, 'play');
      addBtn('Travel to camp (K)', 'Fast-travel to your camp from anywhere on land.', !!me.dead || (c2?.travelCd ?? 0) > 0 || near, 'travel');
      addBtn('Defend camp (L)', 'Start a seeded three-wave camp defense for EXP and bond.', !near || me.dead || (c2?.defCd ?? 0) > 0 || !!snap.def, 'defend');
      addBtn('Visit camp', "Visit another trainer's camp from inside its radius.", me.dead || (c2?.visitCd ?? 0) > 0, 'visit');
      panel.append(acts);
      // BR-BASES-S2: camp chest for held items and camp PC for party storage.
      const chest = el('div', 'dim');
      const storedNames = store.map(id => HELD[id]?.n || id).join(', ');
      chest.append(`Camp chest: ${store.length}/${CAMP.storeMax}${storedNames ? ` (${storedNames})` : ''} `);
      const sb = el('button', 'btn small', me.item && HELD[me.item] ? `Store ${HELD[me.item].n}` : 'Store held item');
      sb.disabled = !near || me.dead || !me.item || !HELD[me.item] || store.length >= CAMP.storeMax;
      sb.onclick = ev => {
        ev.stopPropagation();
        baseAct('store');
      };
      chest.append(sb, ' ');
      const tb = el('button', 'btn small', store.length ? `Take ${HELD[store[store.length - 1]]?.n || store[store.length - 1]}` : 'Take stored item');
      tb.disabled = !near || me.dead || !store.length;
      tb.onclick = ev => {
        ev.stopPropagation();
        baseAct('take');
      };
      chest.append(tb);
      panel.append(chest);
      const pcs = Array.isArray(c2?.pcs) ? c2.pcs : [];
      panel.append(el('div', 'dim', `Camp PC: ${pcCount(me.pc)} stored - party ${(Array.isArray(me.party) ? me.party.length : 0) + 1}/${PARTY_MAX + 1}`));
      const pcRow = el('div', 'dim');
      if (near) {
        (Array.isArray(me.party) ? me.party : []).forEach((m, i) => {
          const name = data.species[m?.sp]?.n || m?.sp || 'Partner';
          const b = el('button', 'btn small', `Deposit ${name} Lv${m?.lvl ?? 0}`);
          b.title = 'Send this bench partner to the camp PC.';
          b.disabled = !!me.dead || !!m?.fainted || !(m?.hp > 0) || pcs.length >= PC_MAX;
          b.onclick = ev => {
            ev.stopPropagation();
            baseAct('deposit', i);
          };
          pcRow.append(b, ' ');
        });
        pcs.forEach((row, i) => {
          const name = data.species[row?.[0]]?.n || row?.[0] || 'Partner';
          const b = el('button', 'btn small', `Withdraw ${name} Lv${row?.[1] ?? 0}`);
          b.title = 'Withdraw this Pokemon from the camp PC onto the bench.';
          b.disabled = !!me.dead || !!row?.[2] || (Array.isArray(me.party) ? me.party.length : 0) >= PARTY_MAX;
          b.onclick = ev => {
            ev.stopPropagation();
            baseAct('withdraw', i);
          };
          pcRow.append(b, ' ');
        });
      }
      if (pcRow.children.length) panel.append(pcRow);
      const status = me.camp2?.def
        ? `Defense: wave ${me.camp2.def.wave}/${me.camp2.def.waves} - ${me.camp2.def.foes} foes left - ${Math.max(0, Math.ceil(me.camp2.def.lim - me.camp2.def.t))}s`
        : snap.def
          ? `Defense at ${snap.def.x},${snap.def.y}: wave ${snap.def.wave}/${snap.def.waves} - ${snap.def.foes} foes`
          : (c2?.defCd ?? 0) > 0
            ? `Defense cooldown: ${Math.ceil(c2.defCd)}s`
            : (c2?.travelCd ?? 0) > 0
              ? `Camp travel ready in ${Math.ceil(c2.travelCd)}s`
              : 'Camp depth: craft from held items, store in the chest, use the PC, play (Z), visit, travel (K) or defend (L)';
      panel.append(el('div', 'dim', status));
    }
  }
  const rows = regionRows(data, {
    towns: renderer.towns,
    visited,
    badges: i => profile.badges(i),
    champs: i => profile.champs(i),
    here: me ? me.region : -1,
    questlines: i => {
      const q = questlineProgress(profile.p.questlines, i, { badges: profile.badges(i), champs: profile.champs(i), deep: true });
      return q ? { done: q.done, total: q.total, claimed: q.claimed, hosted: q.hosted, marks: q.marks } : null;
    },
    relics: i => {
      const row = relicRows[i];
      return row ? { found: row.found, step: row.mystery } : null;
    },
  });
  for (const r of rows) {
    const row = el('div', `mapRow${r.here ? ' here' : ''}`);
    const relicTag = r.relic ? ` | Relic ${r.relic.found ? 'found' : 'hidden'}${r.relic.step ? ` | Mystery ${r.relic.step}/${STORY.steps}` : ''}` : '';
    const marks = r.q && Array.isArray(r.q.marks) ? r.q.marks.filter(k => QUESTLINE_BADGES[k]) : [];
    row.append(
      el('b', '', r.here ? `${r.name} · HERE` : r.name),
      el(
        'div',
        'mapStat',
        `${r.seen}/${r.towns} towns · ${r.badges}/${r.badgeTotal} badges${r.champs ? ` · ${r.champs}★` : ''} · ${r.natives.count} natives${r.q ? ` | Trail ${r.q.done}/${r.q.total}${marks.length ? ` ${marks.map(k => QUESTLINE_BADGES[k].mark).join('')}` : ''}` : ''}${relicTag}`,
      ),
      el('div', 'dim', `Climates: ${(r.climates || []).join(', ')}`),
      el('div', 'mapList', r.natives.names.join(', ') + (r.natives.more ? ` +${r.natives.more}` : '')),
    );
    // BR-QUESTLINE-S2: map progress badges line spelling out each trail mark for the region.
    if (marks.length) row.append(el('div', 'dim', `Trail badges: ${marks.map(k => `${QUESTLINE_BADGES[k].mark} ${QUESTLINE_BADGES[k].label}`).join(' · ')}`));
    row.title = r.arc;
    panel.append(row);
  }
}

function toggleMap() {
  const m = $('#worldMap');
  if (m.hidden) {
    m.hidden = false;
    focusDialog(m);
    const s = (Math.min(innerWidth, innerHeight) * 0.86) | 0;
    setupCanvas($('#worldCanvas'), { width: s, height: s });
    renderMapPanel();
  } else {
    m.hidden = true;
    blurDialog(m);
  }
}

function openDex(region = 0) {
  const wasHidden = $('#dex').hidden;
  const box = $('#dexGrid'),
    tabs = $('#dexTabs');
  tabs.textContent = '';
  DEX_TABS.forEach(([n], i) => {
    const b = el('button', `btn ${i === region ? 'sel' : ''}`, n);
    b.setAttribute('aria-current', i === region ? 'true' : 'false');
    b.onclick = () => openDex(i);
    tabs.append(b);
  });
  box.textContent = '';
  const ranges = DEX_TABS[region][1],
    p = profile.p;
  const list = Object.keys(data.species)
    .filter(sp => {
      const id = dexId(sp);
      return ranges.some(([lo, hi]) => id >= lo && id <= hi);
    })
    .sort((a, b) => dexId(a) - dexId(b));
  let seen = 0,
    caught = 0;
  for (const sp of list) {
    const s = p.seen[sp],
      c = p.caught[sp],
      cell = el('div', `dexCell ${s ? '' : 'unseen'} ${c ? 'caught' : ''}`),
      img = el('img');
    seen += !!s;
    caught += !!c;
    img.loading = 'lazy';
    img.src = `/sprites/${spriteId(data.species[sp].base)}.png`;
    img.alt = '';
    cell.append(img, el('span', '', `#${String(dexId(sp)).padStart(4, '0')}`), el('b', '', s ? data.species[sp].n : '???'));
    if (c) cell.append(el('i', '', `●${c > 1 ? ' ×' + c : ''}`));
    cell.title = s ? `${data.species[sp].n}${c ? ` · caught ${c}` : ''}${profile.unlocked(profile.root(sp)) ? ' · line unlocked' : ''}` : 'Not seen yet';
    box.append(cell);
  }
  $('#dexHead').textContent = `${DEX_TABS[region][0]} Pokédex: ${seen}/${list.length} seen · ${caught} caught`;
  $('#dex').hidden = false;
  if (wasHidden) focusDialog($('#dex'));
  else {
    const sel = $('#dexTabs .sel');
    if (sel) sel.focus({ preventScroll: true });
  }
}

$('#infoBtn').onclick = toggleInfo;
$('#mapBtn').onclick = toggleMap;
$('#worldMap').onclick = toggleMap;
$('#mapPanel').onclick = e => e.stopPropagation();
$('#raceBtn').onclick = e => {
  e.stopPropagation();
  src?.race();
};
$('#dexBtn').onclick = () => openDex();
$('#journeyBtn').onclick = openJourney;
$('#journeyBtn2').onclick = openJourney;
$('#journeyClose').onclick = () => {
  $('#journey').hidden = true;
  blurDialog($('#journey'));
};
$('#dexClose').onclick = () => {
  $('#dex').hidden = true;
  blurDialog($('#dex'));
  profileSummary();
};
$('#respawnBtn').onclick = () => {
  const { sp, opts } = spawnChoice();
  src.respawn(sp, opts);
  newLife();
  setTimeout(() => audio.cry(dex(sp), evolutionStage(sp, data.species)), 300);
};
$('#muteBtn').onclick = () => {
  $('#muteBtn').textContent = audio.toggle() ? 'SOUND ON' : 'SOUND OFF';
};
// PHOTO (P): the live frame with a band under it naming the seed, the run and the moment, saved as a PNG.
function saveShot() {
  if (!src) return;
  const rows = stampRows({
    seed: src.w?.seed ?? src.map?.seed ?? 0,
    mode: runMode,
    name: $('#name').value.trim(),
    run: { peak: life.peak || 5, kos: life.kos || 0, cats: life.cats || 0, dist: life.dist || 0 },
    secs: life.secsLive || 0,
    // BR-QUESTLINE-S2: claimed trails add a compact stamp to the run row; empty for fresh profiles leaves rows unchanged.
    trail: questlineStamp(profile.p.questlines),
  });
  const shot = composeShot(renderer.c, { width: renderer.W, height: renderer.H, rows, dpr: renderer.dpr });
  const url = shot.toDataURL('image/png');
  stats.shot = { url, w: shot.width, h: shot.height, rows };
  const a = el('a');
  a.href = url;
  a.download = `pokeio-${rows[0].replace(/[^a-z0-9]+/gi, '-')}.png`;
  a.click();
  toast('Photo saved: seed and score in the stamp');
}
$('#shotBtn').onclick = saveShot;

let toastT = 0;
function toast(s) {
  $('#toast').hidden = false;
  $('#toast').textContent = s;
  clearTimeout(toastT);
  toastT = setTimeout(() => {
    $('#toast').hidden = true;
  }, MOTION.toastMs ?? 1500);
}

// Settings / pause overlay (Esc). Offline play pauses underneath it.
function applySettings() {
  renderer.opts = settings;
  audio.setMix({ music: settings.music, sfx: settings.sfx, cries: settings.cries });
  document.documentElement.dataset.motion = motionMode(settings);
  if (window.__pokeio) window.__pokeio.motion = !!settings.motion;
  const setMotion = $('#setMotion');
  if (setMotion) setMotion.checked = !!settings.motion;
  const setCries = $('#setCries');
  if (setCries) setCries.value = settings.cries;
  store.set('settings', JSON.stringify(settings));
}
// Anything that covers the game or needs reading stops it.
const PAUSERS = ['#settings', '#dex', '#journey', '#worldMap', '#info', '#learn', '#feat-panel-dock-drawer', '#feat-keymap'];
function paused() {
  return mouseFree || PAUSERS.some(s => $(s) && !$(s).hidden);
}
// A clicked HUD button must not keep focus, or the number keys would go to it instead of the game.
document.addEventListener('click', e => {
  const b = e.detail > 0 && e.target instanceof Element ? e.target.closest('#hud button') : null;
  if (b instanceof HTMLElement && !b.closest('[role="dialog"]')) b.blur();
});
function toggleSettings(open = $('#settings').hidden) {
  const box = $('#settings');
  const wasHidden = box.hidden;
  box.hidden = !open;
  if (open && wasHidden) focusDialog(box);
  else if (!open && !wasHidden) blurDialog(box);
  $('#setMusic').value = settings.music;
  $('#setSfx').value = settings.sfx;
  const setCries = $('#setCries');
  if (setCries) setCries.value = settings.cries;
  $('#setParticles').value = settings.particles;
  $('#setShake').checked = settings.shake;
  $('#setMotion').checked = !!settings.motion;
  $('#setNames').checked = settings.names;
  $('#setQuiet').checked = !!settings.quiet;
}
$('#setMusic').oninput = e => {
  settings.music = +e.target.value;
  applySettings();
};
$('#setSfx').oninput = e => {
  settings.sfx = +e.target.value;
  applySettings();
};
const setCriesInput = $('#setCries');
if (setCriesInput)
  setCriesInput.oninput = e => {
    settings.cries = +e.target.value;
    applySettings();
  };
$('#setParticles').onchange = e => {
  settings.particles = e.target.value;
  applySettings();
};
$('#setShake').onchange = e => {
  settings.shake = e.target.checked;
  applySettings();
};
$('#setMotion').onchange = e => {
  settings.motion = e.target.checked;
  settings.motionUser = true;
  applySettings();
};
$('#setNames').onchange = e => {
  settings.names = e.target.checked;
  applySettings();
};
$('#setQuiet').onchange = e => {
  settings.quiet = e.target.checked;
  applySettings();
};
// One matchMedia listener follows the OS preference unless the user has toggled motion themselves.
const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const onMotionPref = e => {
  if (settings.motionUser) return;
  settings.motion = nextMotion({ stored: settings, osReduce: e.matches });
  applySettings();
  if (!$('#settings').hidden) $('#setMotion').checked = !!settings.motion;
};
if (motionQuery && typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener?.('change', onMotionPref);
else if (motionQuery && typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionPref);
$('#resumeBtn').onclick = () => toggleSettings(false);
$('#quitBtn').onclick = () => {
  profile.save();
  location.reload();
};
$('#settingsBtn').onclick = () => toggleSettings();
$('#menuSettingsBtn').onclick = () => toggleSettings();
$('#swapBtn').onclick = () => swapNext();
$('#gBtn').onclick = () => {
  if (promptLeader && !promptLeader.np[4]) src.challenge(promptLeader.id, profile.badges(promptLeader.np[1]).length);
};

// Alt frees the mouse: the game pauses and the pointer clicks instead of steering, until Alt is pressed again.
let mouseFree = false;
function setMouseFree(on) {
  mouseFree = on;
  $('#mouseFree').hidden = !on;
}
addEventListener('keyup', e => {
  if (e.key === 'Alt' && src) e.preventDefault();
});
addEventListener('keydown', e => {
  if (e.key === 'Alt' && src && me && !me.dead) {
    e.preventDefault();
    if (!e.repeat) setMouseFree(!mouseFree);
    return;
  }
  if (mouseFree && e.code === 'Escape') {
    setMouseFree(false);
    return;
  }
  // Feature keys are off while a dialog is open, so the key list cannot close itself.
  if ((e.code === 'Escape' || e.code === 'F1') && $('#feat-keymap')?.hidden === false) {
    e.preventDefault();
    $('#feat-keymap-close').click();
    return;
  }
  if (featureKey(clientState, e)) {
    e.preventDefault();
    return;
  }
  const chat = $('#chatIn');
  if (e.code === 'Escape') {
    if (e.target === chat) {
      chat.blur();
      return;
    }
    if (!$('#dex').hidden) {
      $('#dex').hidden = true;
      blurDialog($('#dex'));
      return;
    }
    if (!$('#journey').hidden) {
      $('#journey').hidden = true;
      blurDialog($('#journey'));
      return;
    }
    if (!$('#worldMap').hidden) {
      toggleMap();
      return;
    }
    if (me?.pending) {
      src?.learn(-1);
      return;
    }
    toggleSettings();
    return;
  }
  if (e.target === chat) {
    if (e.key === 'Enter') {
      if (chat.value.trim()) src?.chat(chat.value);
      chat.value = '';
      chat.blur();
    }
    return;
  }
  const t = e.target instanceof Element ? e.target : null;
  if (me?.pending && src) {
    if (e.shiftKey && /^Digit[1-4]$/.test(e.code)) {
      src.learn(+e.code.at(-1) - 1);
      return;
    }
    if (e.code === 'KeyX') {
      src.learn(-1);
      return;
    }
  }
  if (me?.dead && e.code === 'Space' && !t?.closest('input, select, textarea')) {
    e.preventDefault();
    $('#respawnBtn').click();
    return;
  }
  if (!src) return;
  if (t?.closest?.('input, select, textarea, button, a, [role="dialog"]')) return;
  if ($('#settings') && !$('#settings').hidden) return;
  if (e.key === 'Enter' && src.lan && (t === document.body || t === $('#game'))) {
    e.preventDefault();
    chat.focus();
  } else if (e.code === 'KeyM') $('#muteBtn').click();
  else if (!e.shiftKey && /^Digit[5-90]$/.test(e.code) && me && !me.dead) src.upgrade(UP_KEYS.indexOf(e.code.at(-1)));
  else if (e.code === 'KeyI') toggleInfo();
  else if (e.code === 'KeyO') toggleMap();
  else if (e.code === 'KeyP') saveShot();
  else if (e.code === 'KeyT' && !e.repeat) src.race(e.shiftKey ? 'circuit' : 'start');
  else if (e.code === 'KeyL' && !e.repeat) src.fish();
  else if (e.code === 'KeyK' && !e.repeat) src.contest();
  else if (e.code === 'KeyZ' && !e.repeat) src.bracket();
  else if (e.code === 'KeyE' && e.shiftKey && !e.repeat) src.coop();
  else if (e.code === 'KeyQ' && e.shiftKey && !e.repeat) src.raid();
  else if (e.code === 'KeyZ' && !e.repeat) src.invite();
  else if (e.code === 'KeyV' && !e.repeat) src.swapHeld ? src.swapHeld() : socialWith('trade', SOCIAL.tradeRange);
  else if (e.code === 'KeyU' && !e.repeat) socialWith('duel', SOCIAL.duelRange);
  else if (e.code === 'KeyY' && !e.repeat) src.social('team');
  else if (e.code === 'KeyH' && !e.repeat) src.hosted('tournament');
  else if (e.code === 'KeyN' && !e.repeat) src.hosted('survey');
  else if (e.code === 'KeyK' && !e.repeat) relicHintWith();
  else if (e.code === 'KeyL' && !e.repeat) relicTradeWith();
  else if (e.code === 'KeyB' && !e.repeat) baseAuto();
  else if (e.code === 'KeyK' && !e.repeat) baseAct('travel');
  else if (e.code === 'KeyL' && !e.repeat) baseAct('defend');
  else if (e.code === 'KeyZ' && !e.repeat) baseAct('play');
  else if (e.code === 'KeyJ') {
    if ($('#journey').hidden) openJourney();
    else {
      $('#journey').hidden = true;
      blurDialog($('#journey'));
    }
  } else if (e.code === 'KeyG' && !e.repeat) {
    // BR-EGGS-S3: G challenges a nearby gym leader when prompted, otherwise gifts your first egg to the nearest trainer.
    if (promptLeader && !promptLeader.np[4]) src.challenge(promptLeader.id, profile.badges(promptLeader.np[1]).length);
    else socialWith('egg', EGG_GIFT.range);
  } else if (e.code === 'KeyR' && !e.repeat) swapNext();
  else if (e.code === 'KeyF') {
    input.follow = !input.follow;
    toast(input.follow ? 'Mouse steering ON' : 'WASD movement');
  }
});

// The local leaderboard is painted once the whole module (and its `best` list) is live.
renderBest();
