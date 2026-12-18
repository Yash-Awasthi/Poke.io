// Browser UI audit for the V1 art-direction pass: boots the real server and headless Chrome at three viewports
// (desktop 1280x800, phone 360x640, landscape 844x390) and measures the start menu and in-game HUD against the
// V1 §8/§9 contract: audited rects, offscreen clipping, pairwise overlap, 44 px touch targets, play band
// (largest clear vertical band in any horizontal strip at least 30% of viewport width), keyboard focus ring,
// prefers-reduced-motion emulation and webfont loading (or the fallback layout when
// --allow-fallback-font blocks the font hosts).
//
// Flags: --json, --allow-fallback-font, --help.
// Exit codes: 0 PASS, 1 audit FAIL or runtime error, 2 usage or missing prerequisite (data/game.json or Chrome).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome, openBrowser } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');
const REQUIRED_PLAY_BAND = 30;
const USAGE = 'usage: node tools/ui-audit.mjs [--json] [--allow-fallback-font] [--help]';
const HELP = [
  USAGE,
  '',
  '  --json                 print one JSON object {viewports, summary} on stdout',
  '  --allow-fallback-font  block the Google Fonts hosts and audit the monospace fallback layout instead',
  '  --help                 show this help and exit',
  '',
  'Exit codes: 0 PASS, 1 audit FAIL, 2 usage or missing prerequisite (data/game.json, Chrome).',
].join('\n');

const VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800, mobile: false, touch: false },
  { name: '360x640', width: 360, height: 640, mobile: true, touch: true },
  { name: '844x390', width: 844, height: 390, mobile: true, touch: true },
];
const FONT_BLOCK_URLS = ['*fonts.googleapis.com*', '*fonts.gstatic.com*'];
const MENU_SELECTORS = ['#menu .panel', '#offlineBtn', '#brBtn', '#lanBtn', '#watchBtn', '#dailyBtn', '#teamBtn', '#menuPicker .grid', '#menu .hint'];
const HUD_SELECTORS = ['#me', '#lb', '#mini', '#moves', '#dodgeBtn', '#areaSign', '#tools', '#touchBar', '#ups', '#questBox', '#meName', '#where'];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = s =>
  '"' +
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\s+/g, ' ')
    .slice(0, 240) +
  '"';

function parseArgs(argv) {
  const opts = { json: false, allowFallbackFont: false, help: false };
  for (const a of argv) {
    if (a === '--json') opts.json = true;
    else if (a === '--allow-fallback-font') opts.allowFallbackFont = true;
    else if (a === '--help') opts.help = true;
    else return { ok: false, error: `unknown flag: ${a}` };
  }
  return { ok: true, opts };
}

function bootServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', QUIET: '1', BOTS: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', d => (out += d));
  const stop = () => {
    try {
      child.stdin.end('quit\n');
    } catch {
      // already gone
    }
    setTimeout(() => {
      try {
        child.kill();
      } catch {
        // already gone
      }
    }, 2000).unref();
  };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`server did not report READY within 20 s:\n${out}`));
    }, 20000);
    child.stdout.on('data', d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ port: +m[1], stop, child });
      }
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY:\n${out}`));
    });
  });
}

function withTimeout(p, ms, label) {
  let timer = 0;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  p.catch(() => {});
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// Helpers injected into every in-page audit function. Plain ES2020, no template literals inside.
const PAGE_LIB = `
  const __sleep = ms => new Promise(r => setTimeout(r, ms));
  const __raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const __r2 = n => Math.round(n * 100) / 100;
  const __r1 = n => Math.round(n * 10) / 10;
  const __rect = r => ({ x: __r2(r.x), y: __r2(r.y), width: __r2(r.width), height: __r2(r.height), right: __r2(r.right), bottom: __r2(r.bottom) });
  const __vis = el => {
    if (!el || el.hidden) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return null;
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) return null;
    return r;
  };
  const __sel = el => {
    if (!el) return '';
    if (el.id) return '#' + el.id;
    const tag = el.tagName ? el.tagName.toLowerCase() : '?';
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
    return tag + cls;
  };
  const __overlaps = entries => {
    const out = [];
    for (let i = 0; i < entries.length; i++)
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i], b = entries[j];
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const ra = a.raw, rb = b.raw;
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 0 && h > 0) {
          const area = w * h;
          if (area > 4) out.push({ a: a.selector, b: b.selector, area: __r2(area) });
        }
      }
    return out;
  };
  const __playBand = (entries, W, H) => {
    // Largest unobstructed vertical band inside any horizontal strip at least 30% of the viewport width
    // (the phone clear column x 148..352 and the landscape clear rect of design 8.3 both qualify).
    const minW = W * 0.3;
    const xs = new Set([0, W]);
    for (const e of entries) {
      const r = e.raw;
      if (r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
      xs.add(Math.max(0, Math.min(W, r.left)));
      xs.add(Math.max(0, Math.min(W, r.right)));
    }
    const list = [...xs].sort((a, b) => a - b);
    const gapIn = (L, R) => {
      const iv = [];
      for (const e of entries) {
        const r = e.raw;
        if (r.right > L && r.left < R && r.bottom > 0 && r.top < H) iv.push([Math.max(0, r.top), Math.min(H, r.bottom)]);
      }
      iv.sort((a, b) => a[0] - b[0]);
      let maxGap = 0,
        prev = 0;
      for (const seg of iv) {
        if (seg[0] > prev) maxGap = Math.max(maxGap, seg[0] - prev);
        prev = Math.max(prev, seg[1]);
      }
      return Math.max(maxGap, H - prev);
    };
    let maxGap = 0;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (list[j] - list[i] >= minW) maxGap = Math.max(maxGap, gapIn(list[i], list[j]));
    return Math.max(0, Math.min(100, (maxGap / H) * 100));
  };
  const __fontProbe = async () => {
    const out = { family: 'Press Start 2P', loaded: false, check: false, returned: 0, faces: [], error: null };
    try { out.check = !!document.fonts.check('10px "Press Start 2P"'); } catch {}
    try {
      const res = await Promise.race([document.fonts.load('10px "Press Start 2P"', 'PokéIO ABC 0123'), __sleep(6000).then(() => [])]);
      out.returned = Array.isArray(res) ? res.length : 0;
      out.loaded = Array.isArray(res) && res.some(f => f.status === 'loaded');
    } catch (e) { out.error = String((e && e.message) || e); }
    try {
      out.faces = [...document.fonts].filter(f => String(f.family).replace(/["']/g, '').trim() === 'Press Start 2P').map(f => ({ family: String(f.family), status: f.status, weight: f.weight, style: f.style }));
    } catch {}
    if (out.faces.some(f => f.status === 'loaded')) out.loaded = true;
    return out;
  };
  const __motionStyle = el => {
    const cs = getComputedStyle(el);
    const toMs = list => String(list || '').split(',').map(s => { s = s.trim(); const v = parseFloat(s); if (!isFinite(v)) return 0; if (s.endsWith('ms')) return v; if (s.endsWith('s')) return v * 1000; return v; });
    const td = toMs(cs.transitionDuration), ad = toMs(cs.animationDuration);
    const transitionMaxMs = Math.max(0, ...td), animationMaxMs = Math.max(0, ...ad);
    const animationName = cs.animationName || 'none';
    const transitionOk = transitionMaxMs <= 0.05;
    const animationOk = animationName === 'none' || animationMaxMs <= 0.05;
    return { transitionDuration: cs.transitionDuration, transitionProperty: cs.transitionProperty, animationName, animationDuration: cs.animationDuration, transitionMaxMs: __r2(transitionMaxMs), animationMaxMs: __r2(animationMaxMs), transitionOk, animationOk, neutralised: transitionOk && animationOk };
  };
  const __TARGET_SEL = '.btn, .move, #dodgeBtn, #tools button, #touchBar .btn, #catchBtn, #moves .move, label.chk, input, select';
  const __targets = (root, coarse) => {
    const out = { checked: 0, offenders: [] };
    if (!root) return out;
    const seen = new Set();
    for (const el of root.querySelectorAll(__TARGET_SEL)) {
      if (seen.has(el)) continue;
      seen.add(el);
      const r = __vis(el);
      if (!r) continue;
      out.checked++;
      if (coarse) {
        if (!(r.width >= 43.5 && r.height >= 43.5)) out.offenders.push({ selector: __sel(el), w: __r2(r.width), h: __r2(r.height) });
      } else if (el.matches('.up')) {
        if (!(r.width >= 23.5 && r.height >= 23.5)) out.offenders.push({ selector: __sel(el), w: __r2(r.width), h: __r2(r.height) });
      }
    }
    return out;
  };
  const __waitMenu = async ms => {
    const until = performance.now() + ms;
    let visible = false;
    while (performance.now() < until) {
      if (__vis(document.querySelector('#menu'))) {
        visible = true;
        if (window.__pokeio) return true;
      }
      await __sleep(50);
    }
    return visible;
  };
  const __settle = () =>
    new Promise(res => {
      let n = 0, done = false;
      const t0 = performance.now();
      const fin = () => { if (!done) { done = true; res(); } };
      const tick = () => { n++; if (n >= 16 && performance.now() - t0 >= 350) fin(); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      setTimeout(fin, 2500);
    });
`;

function menuExpr(coarse) {
  return `(async () => {
    ${PAGE_LIB}
    const W = innerWidth, H = innerHeight;
    const menuVisible = await __waitMenu(15000);
    let fontsReady = false;
    try { await Promise.race([document.fonts.ready.then(() => { fontsReady = true; }), __sleep(10000)]); } catch {}
    const fonts = await __fontProbe();
    const menu = document.querySelector('#menu');
    if (menu) menu.scrollTop = 0;
    window.scrollTo(0, 0);
    await __raf2();
    const sels = ${JSON.stringify(MENU_SELECTORS)};
    const missing = [], rects = [], entries = [];
    for (const s of sels) {
      const els = [...document.querySelectorAll(s)];
      if (!els.length) { missing.push(s); continue; }
      els.forEach((el, i) => {
        const r = __vis(el);
        const selector = els.length > 1 ? s + '[' + i + ']' : s;
        rects.push({ selector, base: s, rect: r ? __rect(r) : null, visible: !!r });
        if (r) entries.push({ el, selector, raw: r, rect: __rect(r) });
      });
    }
    const panelEl = document.querySelector('#menu .panel');
    const panelR = panelEl ? panelEl.getBoundingClientRect() : null;
    const modeBtns = [...document.querySelectorAll('#menu .actions3 button')];
    const options = modeBtns.map((el, i) => {
      const r = el.getBoundingClientRect();
      return { selector: el.id ? '#' + el.id : '.actions3 button[' + i + ']', rect: __rect(r), visible: !!__vis(el) };
    });
    const targets = __targets(menu, ${coarse});
    const reach = [];
    if (${coarse}) {
      for (let i = 0; i < modeBtns.length; i++) {
        const el = modeBtns[i];
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {}
        await __raf2();
        const r = el.getBoundingClientRect();
        const inView = r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1;
        reach.push({ selector: el.id ? '#' + el.id : '.actions3 button[' + i + ']', inView, rect: __rect(r) });
      }
      if (menu) menu.scrollTop = 0;
      window.scrollTo(0, 0);
      await __raf2();
    }
    return {
      menuVisible, fontsReady, fonts, W, H,
      rects, missing,
      overlaps: __overlaps(entries),
      options, targets, reach,
      panelTop: panelR ? __r2(panelR.top) : null,
      panelBottom: panelR ? __r2(panelR.bottom) : null,
      scrollTop0: menu ? menu.scrollTop : null,
      horiz: { docSW: document.documentElement.scrollWidth, innerWidth: W, menuScrollWidth: menu ? menu.scrollWidth : null, menuClientWidth: menu ? menu.clientWidth : null },
      playBand: __r1(__playBand(entries, W, H)),
    };
  })()`;
}

function gameExpr(coarse) {
  return `(async () => {
    ${PAGE_LIB}
    const W = innerWidth, H = innerHeight;
    const empty = why => ({ started: false, why, W, H, frames: 0, playableMs: null, hudVisible: false, rects: [], missing: [], overlaps: [], targets: { checked: 0, offenders: [] }, playBand: 0, horiz: { docSW: 0, innerWidth: W } });
    await __settle();
    const bootUntil = performance.now() + 15000;
    while (!window.__pokeio && performance.now() < bootUntil) await __sleep(50);
    if (!window.__pokeio) return empty('client did not boot (window.__pokeio missing)');
    const btn = document.querySelector('#offlineBtn');
    if (!btn) return empty('no #offlineBtn');
    btn.click();
    const until = performance.now() + 30000;
    while (performance.now() < until) {
      const s = window.__pokeio;
      if (s && (s.frames || 0) >= 40) break;
      await __sleep(100);
    }
    await __raf2();
    const st = window.__pokeio || {};
    const sels = ${JSON.stringify(HUD_SELECTORS)};
    const missing = [], rects = [], entries = [];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) { missing.push(s); continue; }
      const r = __vis(el);
      rects.push({ selector: s, rect: r ? __rect(r) : null, visible: !!r });
      if (r) entries.push({ el, selector: s, raw: r, rect: __rect(r) });
    }
    const hud = document.querySelector('#hud');
    return {
      started: true, why: null, W, H,
      frames: st.frames || 0, playableMs: st.playableMs ?? null,
      startedOk: (st.frames || 0) >= 40,
      hudVisible: !!hud && !hud.hidden && getComputedStyle(hud).display !== 'none',
      rects, missing,
      overlaps: __overlaps(entries),
      playBand: __r1(__playBand(entries, W, H)),
      targets: __targets(hud, ${coarse}),
      horiz: { docSW: document.documentElement.scrollWidth, innerWidth: W },
    };
  })()`;
}

function reduceExpr() {
  return `(async () => {
    ${PAGE_LIB}
    const menuVisible = await __waitMenu(15000);
    try { await Promise.race([document.fonts.ready, __sleep(2500)]); } catch {}
    await __raf2();
    const matches = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rawMotion = document.documentElement.dataset.motion;
    const motionDefined = rawMotion !== undefined;
    const btn = document.querySelector('#offlineBtn') || document.querySelector('#menu .btn');
    const res = { menuVisible, matches, motionDefined, motion: motionDefined ? rawMotion : null, selector: btn ? __sel(btn) : null, styles: btn ? __motionStyle(btn) : null, started: false, why: null, frames: 0, gameMatches: null, gameMotionDefined: null, gameMotion: null, move: null, moveStyles: null };
    await __settle();
    const ob = document.querySelector('#offlineBtn');
    if (!ob) { res.why = 'no #offlineBtn'; return res; }
    if (!window.__pokeio) { res.why = 'client did not boot (window.__pokeio missing)'; return res; }
    ob.click();
    const until = performance.now() + 30000;
    while (performance.now() < until) {
      const s = window.__pokeio;
      if (s && (s.frames || 0) >= 30) break;
      await __sleep(100);
    }
    await __raf2();
    res.frames = (window.__pokeio || {}).frames || 0;
    res.started = res.frames >= 30;
    if (!res.started) res.why = 'frames ' + res.frames + ' < 30 within 30 s';
    res.gameMatches = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const gm = document.documentElement.dataset.motion;
    res.gameMotionDefined = gm !== undefined;
    res.gameMotion = res.gameMotionDefined ? gm : null;
    const mv = document.querySelector('#moves .move') || document.querySelector('#dodgeBtn') || document.querySelector('.btn');
    res.move = mv ? __sel(mv) : null;
    res.moveStyles = mv ? __motionStyle(mv) : null;
    return res;
  })()`;
}

async function pressKey(browser, key, code, vk) {
  await browser.page('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await browser.page('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}

const FOCUS_PROBE = `(() => {
  const a = document.activeElement;
  if (!a || a === document.body || a === document.documentElement) return { match: false, tag: a ? a.tagName : null };
  const cs = getComputedStyle(a);
  let fv = false;
  try { fv = a.matches(':focus-visible'); } catch {}
  const cls = typeof a.className === 'string' && a.className.trim() ? '.' + a.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
  const selector = a.id ? '#' + a.id : a.tagName.toLowerCase() + cls;
  const want = WANT_SEL;
  let match = false;
  try { match = a.matches(want); } catch {}
  return { match, tag: a.tagName, id: a.id || '', selector, focusVisible: fv, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset, outlineColor: cs.outlineColor, boxShadow: cs.boxShadow };
})()`;

const BLUR_EXPR = `(() => { try { const a = document.activeElement; if (a && a.blur) a.blur(); } catch {} return true; })()`;

async function focusAudit(browser, part) {
  const want = part === 'menu' ? '.btn, .move' : '.move, #dodgeBtn';
  try {
    await browser.page('Page.bringToFront');
  } catch {
    // focus events still go to the attached page in headless Chrome
  }
  try {
    await browser.evaluate(BLUR_EXPR);
  } catch {
    // ignore
  }
  const probe = FOCUS_PROBE.replace('WANT_SEL', JSON.stringify(want));
  let last = null,
    found = null,
    tabs = 0;
  for (let i = 0; i < 40; i++) {
    try {
      await pressKey(browser, 'Tab', 'Tab', 9);
    } catch (e) {
      last = { match: false, error: String((e && e.message) || e) };
      break;
    }
    tabs++;
    let r = null;
    try {
      r = await browser.evaluate(probe);
    } catch (e) {
      r = { match: false, error: String((e && e.message) || e) };
    }
    last = r;
    if (r && r.match) {
      found = r;
      break;
    }
  }
  try {
    await browser.evaluate(BLUR_EXPR);
  } catch {
    // ignore
  }
  if (!found) {
    return {
      part,
      verdict: 'FAIL',
      tabs,
      reason: `no ${want} element reached by Tab within 40 presses`,
      selector: last?.selector || null,
      activeTag: last?.tag || null,
      focusVisible: false,
      outlineStyle: null,
      outlineWidth: null,
      outlineOffset: null,
      outlineColor: null,
      boxShadow: null,
    };
  }
  const width = parseFloat(found.outlineWidth) || 0;
  const color = String(found.outlineColor || '').trim();
  const m = /rgba?\(\s*[\d.]+\s*[,\s]\s*[\d.]+\s*[,\s]\s*[\d.]+(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(color);
  let alpha = 1;
  if (m && m[1] !== undefined) alpha = m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
  const transparent = !color || color === 'transparent' || alpha <= 0.01;
  const reasons = [];
  if (found.focusVisible !== true) reasons.push('activeElement does not match :focus-visible');
  if (found.outlineStyle === 'none') reasons.push('outline-style is none');
  if (width < 2 - 1e-6) reasons.push(`outline-width ${found.outlineWidth || '0px'} < 2px`);
  if (transparent) reasons.push('outline-color is transparent');
  return { part, verdict: reasons.length ? 'FAIL' : 'PASS', tabs, reason: reasons.length ? reasons.join('; ') : null, ...found };
}

async function reduceAudit(browser, url) {
  const out = { verdict: 'FAIL', matches: false, motionDefined: false, motion: null, selector: null, styles: null, game: null, reasons: [], errors: [] };
  try {
    await browser.setMedia([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await browser.goto(url, 30000);
    const m = await withTimeout(browser.evaluate(reduceExpr()), 60000, 'reduce audit');
    out.matches = !!m.matches;
    out.motionDefined = !!m.motionDefined;
    out.motion = m.motion;
    out.selector = m.selector;
    out.styles = m.styles;
    out.game = m;
    out.errors = [...browser.errors];
    if (!m.matches) out.reasons.push('matchMedia(prefers-reduced-motion: reduce) is false');
    if (!m.motionDefined) out.reasons.push('dataset.motion missing');
    else if (m.motion !== 'reduce') out.reasons.push(`dataset.motion=${m.motion} (expected reduce)`);
    if (!m.styles) out.reasons.push('no .btn found for the reduced-motion transition check');
    else if (!m.styles.neutralised) out.reasons.push(`menu button motion not neutralised (transitionDuration=${m.styles.transitionDuration}, animationName=${m.styles.animationName})`);
    if (!m.started) out.reasons.push(`reduced-motion game check did not start: ${m.why || 'unknown'}`);
    else {
      if (!m.gameMatches) out.reasons.push('matchMedia(prefers-reduced-motion: reduce) is false in game');
      if (!m.gameMotionDefined) out.reasons.push('dataset.motion missing in game');
      else if (m.gameMotion !== 'reduce') out.reasons.push(`dataset.motion=${m.gameMotion} in game (expected reduce)`);
      if (!m.moveStyles) out.reasons.push('no .move/.btn found for the reduced-motion transition check in game');
      else if (!m.moveStyles.neutralised)
        out.reasons.push(`game move/button motion not neutralised (transitionDuration=${m.moveStyles.transitionDuration}, animationName=${m.moveStyles.animationName})`);
      out.matches = out.matches && !!m.gameMatches;
    }
    out.verdict = out.reasons.length ? 'FAIL' : 'PASS';
  } catch (e) {
    out.reasons.push(`reduced-motion audit error: ${String((e && e.message) || e)}`);
    out.errors = [...browser.errors];
  } finally {
    try {
      await browser.setMedia([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    } catch {
      // best effort reset
    }
  }
  return out;
}

function menuOffscreen(m, coarse) {
  const out = [];
  const W = m.W;
  const H = m.H;
  for (const r of m.rects) {
    if (!r.visible) continue;
    const qr = r.rect;
    const bad = qr.x < -1 || qr.y < -1 || qr.right > W + 1 || (!coarse && qr.bottom > H + 1);
    if (bad) out.push({ selector: r.selector, ...qr, reason: 'outside-viewport' });
  }
  for (const o of m.options) {
    if (!o.visible) {
      out.push({ selector: o.selector, ...o.rect, reason: 'mode-button-hidden' });
      continue;
    }
    if (!coarse) {
      const qr = o.rect;
      if (qr.x < -1 || qr.y < -1 || qr.right > W + 1 || qr.bottom > H + 1) out.push({ selector: o.selector, ...qr, reason: 'mode-button-outside-viewport' });
    } else if (!m.reach.find(x => x.selector === o.selector && x.inView)) {
      const rr = m.reach.find(x => x.selector === o.selector);
      out.push({ selector: o.selector, ...(rr ? rr.rect : o.rect), reason: 'not-reachable-by-scroll' });
    }
  }
  if (m.horiz.docSW > W + 1) out.push({ selector: 'documentElement', x: 0, y: 0, width: m.horiz.docSW, height: 0, right: m.horiz.docSW, bottom: 0, reason: 'horizontal-doc-overflow' });
  if (m.horiz.menuScrollWidth != null && m.horiz.menuScrollWidth > m.horiz.menuClientWidth + 1)
    out.push({ selector: '#menu', x: 0, y: 0, width: m.horiz.menuScrollWidth, height: 0, right: m.horiz.menuScrollWidth, bottom: 0, reason: 'horizontal-menu-overflow' });
  return out;
}

function gameOffscreen(g) {
  const out = [];
  if (!g || !g.started) return out;
  const W = g.W;
  const H = g.H;
  for (const r of g.rects) {
    if (!r.visible) continue;
    const qr = r.rect;
    if (qr.x < -1 || qr.y < -1 || qr.right > W + 1 || qr.bottom > H + 1) out.push({ selector: r.selector, ...qr, reason: 'outside-viewport' });
  }
  if (g.horiz && g.horiz.docSW > W + 1) out.push({ selector: 'documentElement', x: 0, y: 0, width: g.horiz.docSW, height: 0, right: g.horiz.docSW, bottom: 0, reason: 'horizontal-doc-overflow' });
  return out;
}

async function auditViewport(vp, opts, url) {
  const coarse = !!vp.mobile;
  // Under-44 touch-targets gate only on the 360x640 phone viewport. At 844x390 landscape they are recorded as
  // U4-seam warnings (design §9: landscape targets stay U4); desktop only gates the >= 24 px `.up` rule.
  const phone = vp.name === '360x640';
  const landscape = vp.name === '844x390';
  const targetPolicy = landscape ? 'warn-u4-seam' : phone ? 'gate-44' : 'desktop-up-24';
  const origin = new URL(url).origin;
  const rec = {
    viewport: vp.name,
    width: vp.width,
    height: vp.height,
    mobile: coarse,
    touch: !!vp.touch,
    fallbackFont: !!opts.allowFallbackFont,
    font: null,
    fonts: { verdict: 'FAIL', loaded: false, check: false, ready: false, faces: [], reason: null },
    parts: {},
    focus: { verdict: 'FAIL' },
    reduce: { verdict: 'FAIL', reasons: [] },
    pageErrors: [],
    notes: [],
  };
  let browser = null;
  try {
    browser = await openBrowser({ width: vp.width, height: vp.height, dpr: 1, mobile: coarse, touch: !!vp.touch, blockedUrls: opts.allowFallbackFont ? FONT_BLOCK_URLS : [] });
    for (const clear of [() => browser.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }), () => browser.page('Storage.clearDataForOrigin', { origin, storageTypes: 'all' })]) {
      try {
        await clear();
        break;
      } catch {
        // not exposed on this session; the fresh profile already has empty storage
      }
    }
    await browser.setMedia([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await browser.goto(url, 30000);

    // ---- start menu ----
    const menu = await withTimeout(browser.evaluate(menuExpr(coarse)), 50000, 'menu phase');
    for (const s of menu.missing || []) rec.notes.push(`menu selector missing: ${s}`);
    if (!menu.menuVisible) rec.notes.push('menu was not visible within 15 s');
    const mOff = menuOffscreen(menu, coarse);
    const menuFocus = await focusAudit(browser, 'menu');
    const errsMenu = [...browser.errors];

    // ---- in-game HUD ----
    const game = await withTimeout(browser.evaluate(gameExpr(coarse)), 70000, 'game phase');
    if (!game.started) rec.notes.push(`game did not start: ${game.why || 'unknown'}`);
    for (const s of game.missing || []) rec.notes.push(`hud selector missing: ${s}`);
    const gOff = gameOffscreen(game);
    const gameFocus = game.started ? await focusAudit(browser, 'game') : { part: 'game', verdict: 'FAIL', tabs: 0, reason: 'game did not start' };
    const errsGame = [...browser.errors];

    // ---- reduced motion emulation ----
    const reduce = await reduceAudit(browser, url);
    const errsAll = [...new Set([...errsMenu, ...errsGame, ...(reduce.errors || [])])];

    // ---- fonts ----
    const fp = menu.fonts || {};
    const fontsLoaded = !!fp.loaded;
    const menuHorizOverflow = menu.horiz.docSW > menu.W + 1 || (menu.horiz.menuScrollWidth != null && menu.horiz.menuScrollWidth > menu.horiz.menuClientWidth + 1);
    const gameHorizOverflow = game.started && game.horiz && game.horiz.docSW > game.W + 1;
    let fontsVerdict = 'FAIL';
    let fontsReason = null;
    if (!opts.allowFallbackFont) {
      rec.font = 'webfont';
      fontsVerdict = fontsLoaded ? 'PASS' : 'FAIL';
      if (!fontsLoaded) fontsReason = `Press Start 2P not loaded (faces=${JSON.stringify(fp.faces || [])})`;
    } else {
      rec.font = fontsLoaded ? 'loaded' : 'fallback';
      const fallbackOk = menu.menuVisible && !menuHorizOverflow && !gameHorizOverflow;
      fontsVerdict = fallbackOk ? 'PASS' : 'FAIL';
      if (!fallbackOk) fontsReason = 'fallback font layout has horizontal overflow';
      if (fontsLoaded) rec.notes.push('webfont loaded despite blockedUrls in --allow-fallback-font mode');
    }
    rec.fonts = { verdict: fontsVerdict, loaded: fontsLoaded, check: !!fp.check, ready: !!menu.fontsReady, faces: fp.faces || [], font: rec.font, reason: fontsReason };

    const focusVerdict = menuFocus.verdict === 'PASS' && gameFocus.verdict === 'PASS' ? 'PASS' : 'FAIL';
    rec.focus = { verdict: focusVerdict, menu: menuFocus, game: gameFocus };
    rec.reduce = {
      verdict: reduce.verdict,
      reasons: reduce.reasons,
      matches: reduce.matches,
      motionDefined: reduce.motionDefined,
      motion: reduce.motion,
      selector: reduce.selector,
      styles: reduce.styles,
      frames: reduce.game?.frames ?? 0,
      gameSelector: reduce.game?.move || null,
      gameStyles: reduce.game?.moveStyles || null,
    };
    rec.pageErrors = errsAll;

    const playBand = game.started ? Math.round(game.playBand * 10) / 10 : 0;
    const menuTargetsGate = menu.targets.offenders.length;
    const gameTargetsGate = game.targets.offenders.length;
    // Play band is an in-game criterion only; the menu's play_band is recorded for information and never fails.
    const menuFail =
      !menu.menuVisible ||
      menu.overlaps.length > 0 ||
      mOff.length > 0 ||
      (!landscape && menuTargetsGate > 0) ||
      focusVerdict === 'FAIL' ||
      reduce.verdict === 'FAIL' ||
      fontsVerdict === 'FAIL' ||
      errsMenu.length > 0;
    const gameFail =
      !game.started ||
      game.overlaps.length > 0 ||
      gOff.length > 0 ||
      (!landscape && gameTargetsGate > 0) ||
      playBand < REQUIRED_PLAY_BAND ||
      focusVerdict === 'FAIL' ||
      reduce.verdict === 'FAIL' ||
      fontsVerdict === 'FAIL' ||
      errsGame.length > 0;

    rec.parts = {
      menu: {
        part: 'menu',
        verdict: menuFail ? 'FAIL' : 'PASS',
        overlap: menu.overlaps.length,
        offscreen: mOff.length,
        under44: landscape ? 0 : menuTargetsGate,
        under44Warn: landscape ? menuTargetsGate : 0,
        under44Raw: menuTargetsGate,
        targetPolicy,
        targetsChecked: menu.targets.checked,
        playBand: menu.playBand,
        playBandRequired: false,
        focus: focusVerdict,
        reduce: reduce.verdict,
        fonts: fontsVerdict,
        rects: menu.rects,
        overlaps: menu.overlaps,
        offscreenList: mOff,
        offenders: menu.targets.offenders,
        options: menu.options,
        reach: menu.reach,
        horiz: menu.horiz,
        panelTop: menu.panelTop,
        panelBottom: menu.panelBottom,
      },
      game: {
        part: 'game',
        verdict: gameFail ? 'FAIL' : 'PASS',
        overlap: game.overlaps.length,
        offscreen: gOff.length,
        under44: landscape ? 0 : gameTargetsGate,
        under44Warn: landscape ? gameTargetsGate : 0,
        under44Raw: gameTargetsGate,
        targetPolicy,
        targetsChecked: game.targets.checked,
        playBand,
        playBandRequired: true,
        focus: focusVerdict,
        reduce: reduce.verdict,
        fonts: fontsVerdict,
        started: !!game.started,
        startedOk: !!game.startedOk,
        why: game.why || null,
        frames: game.frames || 0,
        playableMs: game.playableMs ?? null,
        hudVisible: !!game.hudVisible,
        rects: game.rects || [],
        overlaps: game.overlaps || [],
        offscreenList: gOff,
        offenders: game.targets?.offenders || [],
        horiz: game.horiz || null,
      },
    };
  } catch (e) {
    rec.notes.push(`audit error: ${String((e && e.message) || e)}`);
    rec.pageErrors = [...new Set([...rec.pageErrors, ...(browser ? browser.errors : [])])];
    if (!rec.parts.menu)
      rec.parts.menu = { part: 'menu', verdict: 'FAIL', overlap: 0, offscreen: 0, under44: 0, playBand: 0, focus: 'FAIL', reduce: 'FAIL', fonts: 'FAIL', error: String((e && e.message) || e) };
    if (!rec.parts.game)
      rec.parts.game = {
        part: 'game',
        verdict: 'FAIL',
        overlap: 0,
        offscreen: 0,
        under44: 0,
        playBand: 0,
        focus: 'FAIL',
        reduce: 'FAIL',
        fonts: 'FAIL',
        started: false,
        error: String((e && e.message) || e),
      };
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // already gone
      }
    }
  }
  return rec;
}

function summarize(viewports, opts) {
  let overlap = 0,
    offscreen = 0,
    targetsUnder44 = 0,
    targetsUnder44Warn = 0,
    focus = 'PASS',
    reduce = 'PASS',
    fonts = 'PASS';
  let minPlayBand = null;
  let allPartsPass = viewports.length > 0;
  for (const v of viewports) {
    const m = v.parts.menu || {};
    const g = v.parts.game || {};
    overlap += (m.overlap || 0) + (g.overlap || 0);
    offscreen += (m.offscreen || 0) + (g.offscreen || 0);
    targetsUnder44 += (m.under44 || 0) + (g.under44 || 0);
    targetsUnder44Warn += (m.under44Warn || 0) + (g.under44Warn || 0);
    if (v.focus?.verdict !== 'PASS') focus = 'FAIL';
    if (v.reduce?.verdict !== 'PASS') reduce = 'FAIL';
    if (v.fonts?.verdict !== 'PASS') fonts = 'FAIL';
    const pb = g.started ? (g.playBand ?? 0) : 0;
    minPlayBand = minPlayBand === null ? pb : Math.min(minPlayBand, pb);
    if (m.verdict !== 'PASS' || g.verdict !== 'PASS') allPartsPass = false;
    if (v.pageErrors && v.pageErrors.length) allPartsPass = false;
  }
  if (minPlayBand === null) minPlayBand = 0;
  minPlayBand = Math.round(minPlayBand * 10) / 10;
  const verdict =
    allPartsPass && overlap === 0 && offscreen === 0 && targetsUnder44 === 0 && focus === 'PASS' && reduce === 'PASS' && fonts === 'PASS' && minPlayBand >= REQUIRED_PLAY_BAND ? 'PASS' : 'FAIL';
  return {
    overlap,
    offscreen,
    targetsUnder44,
    targetsUnder44Warn,
    focus,
    reduce,
    fonts,
    minPlayBand,
    requiredPlayBand: REQUIRED_PLAY_BAND,
    verdict,
    fallbackFont: !!opts.allowFallbackFont,
  };
}

function partLine(vp, part, s) {
  return `UI-AUDIT viewport=${vp} part=${part} overlap=${s.overlap} offscreen=${s.offscreen} under44=${s.under44} focus=${s.focus} reduce=${s.reduce} fonts=${s.fonts} play_band=${Number(s.playBand).toFixed(1)}% verdict=${s.verdict}`;
}

function printText(rec) {
  const vp = rec.viewport;
  for (const partName of ['menu', 'game']) {
    const p = rec.parts[partName];
    console.log(partLine(vp, partName, p));
    for (const o of p.overlaps || []) console.log(`UI-AUDIT-DETAIL viewport=${vp} part=${partName} overlap a=${q(o.a)} b=${q(o.b)} area=${o.area}`);
    for (const o of p.offscreenList || [])
      console.log(
        `UI-AUDIT-DETAIL viewport=${vp} part=${partName} offscreen selector=${q(o.selector)} x=${o.x ?? 0} y=${o.y ?? 0} width=${o.width ?? 0} height=${o.height ?? 0} right=${o.right ?? 0} bottom=${o.bottom ?? 0} reason=${o.reason || 'offscreen'}`,
      );
    for (const o of p.offenders || []) console.log(`UI-AUDIT-DETAIL viewport=${vp} part=${partName} under44 selector=${q(o.selector)} w=${o.w} h=${o.h}`);
    if ((p.under44Warn || 0) > 0)
      console.log(`UI-AUDIT-WARN viewport=${vp} part=${partName} kind=under44-u4-seam count=${p.under44Warn} note=${q('landscape touch targets deferred to U4 (design §9); recorded, not gating')}`);
    if (p.error) console.log(`UI-AUDIT-DETAIL viewport=${vp} part=${partName} error=${q(p.error)}`);
    if (partName === 'game' && p.started === false) console.log(`UI-AUDIT-DETAIL viewport=${vp} part=game started=false reason=${q(p.why || 'did not start')}`);
    if (!p.overlaps && !p.offscreenList && !p.offenders && !p.error && p.verdict === 'FAIL')
      console.log(
        `UI-AUDIT-DETAIL viewport=${vp} part=${partName} verdict=FAIL reason=${q(partName === 'game' ? `play_band=${p.playBand}% under required ${REQUIRED_PLAY_BAND}% or related page error` : 'menu not visible or fonts/focus/reduce failed')}`,
      );
  }
  if (rec.fonts?.font === 'fallback' || rec.fonts?.font === 'loaded') console.log(`UI-AUDIT-DETAIL viewport=${vp} font=${rec.fonts.font} loaded=${rec.fonts.loaded}`);
  if (rec.fonts?.verdict !== 'PASS') console.log(`UI-AUDIT-DETAIL viewport=${vp} fonts=FAIL reason=${q(rec.fonts?.reason || 'font check failed')}`);
  for (const part of ['menu', 'game']) {
    const f = rec.focus?.[part];
    if (f && f.verdict !== 'PASS') console.log(`UI-AUDIT-DETAIL viewport=${vp} focus=FAIL part=${part} selector=${q(f.selector || f.activeTag || '')} reason=${q(f.reason || 'focus check failed')}`);
  }
  if (rec.reduce?.verdict !== 'PASS') for (const r of rec.reduce?.reasons || []) console.log(`UI-AUDIT-DETAIL viewport=${vp} reduce=FAIL reason=${q(r)}`);
  for (const n of rec.notes || []) console.log(`UI-AUDIT-DETAIL viewport=${vp} note=${q(n)}`);
  for (const e of rec.pageErrors || []) console.log(`UI-AUDIT-DETAIL viewport=${vp} pageError=${q(String(e).split('\n')[0])}`);
}

async function run(opts) {
  let server = null;
  const url = () => `http://127.0.0.1:${server.port}/`;
  try {
    server = await bootServer();
    const viewports = [];
    for (const vp of VIEWPORTS) viewports.push(await auditViewport(vp, opts, url()));
    const summary = summarize(viewports, opts);
    const out = { tool: 'ui-audit', version: 1, fallbackFont: !!opts.allowFallbackFont, viewports, summary };
    if (opts.json) console.log(JSON.stringify(out, null, 2));
    else {
      for (const rec of viewports) printText(rec);
      console.log(
        `UI-AUDIT overlap=${summary.overlap} offscreen=${summary.offscreen} targets_under_44=${summary.targetsUnder44} targets_under_44_warn=${summary.targetsUnder44Warn} focus=${summary.focus} reduce=${summary.reduce} fonts=${summary.fonts} min_play_band=${summary.minPlayBand.toFixed(1)}% required_play_band=${REQUIRED_PLAY_BAND}% verdict=${summary.verdict}`,
      );
    }
    return summary.verdict === 'PASS' ? 0 : 1;
  } finally {
    if (server) {
      try {
        server.stop();
      } catch {
        // already gone
      }
    }
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`error: ${parsed.error}`);
    console.error(USAGE);
    return 2;
  }
  const opts = parsed.opts;
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  if (!fs.existsSync(DATA)) {
    console.error(`error: missing ${path.relative(ROOT, DATA)}; run npm run fetch first`);
    return 2;
  }
  if (!findChrome()) {
    console.error('error: no Chrome binary found; set CHROME_BIN');
    return 2;
  }
  try {
    return await run(opts);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

main().then(
  code => {
    process.exitCode = code;
  },
  err => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  },
);
