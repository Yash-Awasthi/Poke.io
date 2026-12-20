// Shared paged dialogue reader: pure text paging and reveal helpers plus a bounded per-player queue
// of recent multi-line story text events. No DOM, no Date, no world RNG, no new world keys.
export const READER = Object.freeze({
  cps: 10,
  cpsHeld: 70,
  pageMax: 4,
  lineMax: 160,
  autoMs: 1200,
  holdHint: 'Hold Enter to speed up',
});

export const PAGES_MAX = READER.pageMax;

const QUEUE_MAX = 2;
const TEXT_MAX = 240;
const WHO_MAX = 24;
const NEAR_MAX = 2;
const NEAR_PX = 420;
const DEDUPE_S = 2;
const LONG_LEN = 90;
const HEAD_MAX = 40;
const BAD_KEYS = { __proto__: true, constructor: true, prototype: true };

function isObj(v) {
  return !!v && typeof v === 'object';
}

/** Split story text into page rows. `\f` ends a press-wait page, `\v` a short-pause page. */
export function splitPages(text) {
  if (typeof text !== 'string' || !text) return [];
  const src = text.replace(/\r\n?/g, '\n');
  const out = [];
  let buf = '';
  const flush = pause => {
    if (out.length >= PAGES_MAX) return;
    const t = buf.trim();
    buf = '';
    if (!t) return;
    out.push({ text: t.length > READER.lineMax ? t.slice(0, READER.lineMax) : t, pause });
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\f') {
      flush('press');
      if (out.length >= PAGES_MAX) return out;
    } else if (ch === '\v') {
      flush('short');
      if (out.length >= PAGES_MAX) return out;
    } else {
      buf += ch;
    }
  }
  flush(null);
  return out;
}

export function readerState(text) {
  return { pages: splitPages(text), pi: 0, shown: 0, done: false, shortT: 0 };
}

function pageOf(st) {
  if (!isObj(st) || !Array.isArray(st.pages)) return null;
  const pi = Number.isInteger(st.pi) && st.pi >= 0 ? st.pi : 0;
  const page = st.pages[pi];
  return page && typeof page.text === 'string' ? page : null;
}

export function reveal(st, dt, held) {
  if (!isObj(st) || !Array.isArray(st.pages)) return st;
  const page = pageOf(st);
  if (!page) {
    st.done = true;
    return st;
  }
  const len = page.text.length;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const cur = Number.isFinite(st.shown) ? st.shown : 0;
  st.shown = Math.min(len, cur + (held ? READER.cpsHeld : READER.cps) * step);
  st.done = st.shown >= len;
  return st;
}

export function tap(st) {
  if (!isObj(st) || !Array.isArray(st.pages)) return 'close';
  const page = pageOf(st);
  if (!page) return 'close';
  const pi = Number.isInteger(st.pi) && st.pi >= 0 ? st.pi : 0;
  if (!st.done) {
    st.shown = page.text.length;
    st.done = true;
    return 'finish';
  }
  if (pi < st.pages.length - 1) {
    st.pi = pi + 1;
    st.shown = 0;
    st.done = false;
    st.shortT = 0;
    return 'next';
  }
  return 'close';
}

export function autoAdvance(st, dt) {
  if (!isObj(st) || !Array.isArray(st.pages) || !st.done) return '';
  const page = pageOf(st);
  if (!page || page.pause !== 'short') return '';
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (!(Number.isFinite(st.shortT) && st.shortT > 0)) st.shortT = READER.autoMs / 1000;
  st.shortT -= step;
  if (st.shortT > 0) return '';
  st.shortT = 0;
  return tap(st);
}

// Per-world queue state lives in a WeakMap, never on the world object itself.
const S = new WeakMap();

function isHuman(p) {
  return isObj(p) && p.id != null && !p.wild && !p.npc && !p.bot;
}

function isLiving(p) {
  return isHuman(p) && !p.dead;
}

function timeOf(world) {
  return isObj(world) && Number.isFinite(world.time) ? world.time : 0;
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { q: new Map(), lastKey: new Map() };
    S.set(world, st);
  }
  return st;
}

function playersOf(world) {
  const m = isObj(world) ? world.players : null;
  const out = [];
  if (!m) return out;
  try {
    if (typeof m.values === 'function') {
      for (const p of m.values()) if (isObj(p)) out.push(p);
    } else if (Array.isArray(m)) {
      for (const p of m) if (isObj(p)) out.push(p);
    }
  } catch {}
  return out;
}

function qualifies(s) {
  return s.includes('\n') || s.includes('\f') || s.includes('\v') || s.length >= LONG_LEN;
}

function targetsOf(world, ev) {
  const humans = playersOf(world).filter(isLiving);
  if (!humans.length) return [];
  if (ev.id != null) {
    const hit = humans.find(p => String(p.id) === String(ev.id));
    if (hit) return [hit];
  }
  if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return [];
  const near = [];
  for (const p of humans) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const d = Math.hypot(p.x - ev.x, p.y - ev.y);
    if (d <= NEAR_PX) near.push({ p, d });
  }
  near.sort((a, b) => a.d - b.d || (Number(a.p.id) || 0) - (Number(b.p.id) || 0));
  return near.slice(0, NEAR_MAX).map(r => r.p);
}

function pruneKeys(map, now) {
  for (const [k, t] of map) {
    if (!Number.isFinite(t) || now < t || now - t >= DEDUPE_S) map.delete(k);
  }
}

function pushCue(world, pid) {
  const fx = world.fx;
  if (!Array.isArray(fx)) return;
  let count = 0;
  for (let i = 0; i < fx.length && count < READER.pageMax; i++) {
    const e = fx[i];
    if (isObj(e) && e.k === 'feature-cue' && e.ty === 'dialogue' && String(e.id) === String(pid)) count++;
  }
  if (count >= READER.pageMax) return;
  fx.push({ k: 'feature-cue', cue: 'item', ty: 'dialogue', id: pid });
}

export function init(world) {
  if (!isObj(world)) return;
  S.set(world, { q: new Map(), lastKey: new Map() });
}

export function onEvent(world, ev) {
  try {
    if (!isObj(world) || !isObj(ev)) return;
    if (ev.k !== 'txt' && ev.k !== 'say') return;
    if (typeof ev.s !== 'string' || !qualifies(ev.s)) return;
    const targets = targetsOf(world, ev);
    if (!targets.length) return;
    const st = stateOf(world);
    const now = timeOf(world);
    const text = ev.s;
    const rawWho = typeof ev.who === 'string' && ev.who ? ev.who : typeof ev.n === 'string' ? ev.n : '';
    const who = rawWho.slice(0, WHO_MAX);
    const head = text.slice(0, HEAD_MAX);
    for (const p of targets) {
      const pid = p.id;
      const key = String(pid) + '|' + head;
      const prev = st.lastKey.get(key);
      if (Number.isFinite(prev) && now >= prev && now - prev < DEDUPE_S) continue;
      st.lastKey.set(key, now);
      if (st.lastKey.size > 64) pruneKeys(st.lastKey, now);
      let q = st.q.get(pid);
      if (!q) {
        q = [];
        st.q.set(pid, q);
      }
      while (q.length >= QUEUE_MAX) q.shift();
      q.push({ who, text });
      pushCue(world, pid);
    }
  } catch {}
}

export function snapshot(world, _p) {
  try {
    if (!isObj(world)) return undefined;
    const st = S.get(world);
    if (!st || !(st.q instanceof Map) || st.q.size === 0) return undefined;
    const rows = [];
    for (const p of playersOf(world)) {
      if (!isLiving(p)) continue;
      const key = String(p.id);
      if (BAD_KEYS[key]) continue;
      const q = st.q.get(p.id);
      if (!Array.isArray(q) || !q.length) continue;
      if (rows.some(r => r[0] === key)) continue;
      rows.push([key, q]);
    }
    if (!rows.length) return undefined;
    rows.sort((a, b) => (Number(a[0]) || 0) - (Number(b[0]) || 0) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const out = {};
    for (const [key, q] of rows.slice(0, NEAR_MAX)) {
      out[key] = q.slice(0, QUEUE_MAX).map(row => [String(row && row.who != null ? row.who : '').slice(0, WHO_MAX), String(row && row.text != null ? row.text : '').slice(0, TEXT_MAX)]);
    }
    return { p: out };
  } catch {
    return undefined;
  }
}

const dialogueReader = { id: 'dialogue-reader', on: true, init, onEvent, snapshot };

export default dialogueReader;
