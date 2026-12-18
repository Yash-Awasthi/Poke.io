// Computed-style text contrast audit for the V1 art-direction pass: boots the real server and headless Chrome at
// desktop 1280x800 and phone 360x640, samples visible DOM text in the start menu, the live HUD and the settings
// overlay (computed colour, effective background composited from ancestor background colours, font size/weight)
// and scores every pair through auditContrast() from tools/visual-check.mjs. Pairs whose backdrop is the game
// canvas or a gradient (no opaque DOM background underneath) are reported as SKIP.
//
// Flags: --json, --min-ratio <n>, --help.
// Exit codes: 0 PASS, 1 audit FAIL or runtime error, 2 usage or missing prerequisite (data/game.json, Chrome,
// tools/visual-check.mjs).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome, openBrowser } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');
const USAGE = 'usage: node tools/contrast-audit.mjs [--json] [--min-ratio 4.5] [--help]';
const HELP = [
  USAGE,
  '',
  '  --json               print one JSON document {viewports, summary} on stdout',
  '  --min-ratio <n>      minimum contrast ratio for normal text (default 4.5; large text always requires 3)',
  '  --help               show this help and exit',
  '',
  'Exit codes: 0 PASS, 1 audit FAIL, 2 usage or missing prerequisite (data/game.json, Chrome, tools/visual-check.mjs).',
].join('\n');

const VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800, mobile: false, touch: false },
  { name: '360x640', width: 360, height: 640, mobile: true, touch: true },
];
const LARGE_RATIO = 3;
const CAP = 120;
const PART_SELECTORS = {
  menu: ['#menu *', '.btn', '.hint', '.chosen', '#profileBox', '.mon span', '.card *'],
  hud: ['#me *', '#lb *', '#questBox *', '#moves .move', '#moves .move *', '#dodgeBtn', '#tools button', '#touchBar button', '#areaSign *'],
  settings: ['#settings .setBox *'],
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = s =>
  '"' +
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\s+/g, ' ')
    .slice(0, 160) +
  '"';

function parseArgs(argv) {
  const opts = { json: false, help: false, minRatio: 4.5 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--help') opts.help = true;
    else if (a === '--min-ratio') {
      const v = argv[++i];
      if (v === undefined || v === '' || v.startsWith('--')) return { ok: false, error: '--min-ratio requires a value' };
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0 || n > 21) return { ok: false, error: `invalid --min-ratio: ${v} (expected a number in (0, 21])` };
      opts.minRatio = n;
    } else return { ok: false, error: `unknown flag: ${a}` };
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

// In-page helpers: visible text sampling with effective background compositing. Plain ES2020, no template literals.
const COLLECT_LIB = `
  const __sleep = ms => new Promise(r => setTimeout(r, ms));
  const __parseRgb = s => {
    const m = /^rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+%?))?\\s*\\)$/.exec(String(s || '').trim());
    if (!m) return null;
    let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (!isFinite(a)) a = 1;
    return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), a];
  };
  const __isVis = el => {
    if (!el || !el.isConnected) return false;
    let n = el;
    while (n && n.nodeType === 1) {
      if (n.hidden) return false;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
      n = n.parentElement;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) return false;
    if (typeof el.checkVisibility === 'function') {
      try { if (!el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false, contentVisibilityAuto: true })) return false; } catch {}
    }
    return true;
  };
  const __ROOT_OVERLAYS = new Set(['hud', 'menu', 'settings', 'dex', 'journey', 'worldMap', 'death']);
  const __effectiveBg = el => {
    const layers = [];
    let node = el;
    while (node && node.nodeType === 1) {
      const cs = getComputedStyle(node);
      const img = cs.backgroundImage;
      if (img && img !== 'none') return null;
      const c = __parseRgb(cs.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 0.999) {
          let base = [c[0], c[1], c[2]];
          for (let i = layers.length - 2; i >= 0; i--) {
            const l = layers[i];
            base = [l[0] * l[3] + base[0] * (1 - l[3]), l[1] * l[3] + base[1] * (1 - l[3]), l[2] * l[3] + base[2] * (1 - l[3])];
          }
          return 'rgb(' + Math.round(base[0]) + ', ' + Math.round(base[1]) + ', ' + Math.round(base[2]) + ')';
        }
      }
      if (node.id && __ROOT_OVERLAYS.has(node.id)) return null;
      node = node.parentElement;
    }
    return null;
  };
  const __cumOpacity = el => {
    let op = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const o = parseFloat(getComputedStyle(n).opacity);
      if (isFinite(o)) op *= o;
    }
    return op;
  };
  const __sel = el => {
    if (el.id) return '#' + el.id;
    const tag = el.tagName ? el.tagName.toLowerCase() : '?';
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
    return tag + cls;
  };
  const __directText = el => {
    let t = '';
    for (const n of el.childNodes) if (n.nodeType === 3) t += n.textContent;
    return t.replace(/\\s+/g, ' ').trim();
  };
  const __collect = (selectors, cap) => {
    const seen = new Set();
    const samples = [];
    let truncated = false;
    for (const sel of selectors) {
      let els = [];
      try { els = [...document.querySelectorAll(sel)]; } catch { continue; }
      for (const el of els) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (samples.length >= cap) { truncated = true; continue; }
        if (!__isVis(el)) continue;
        const own = __directText(el);
        if (!own) continue;
        const cs = getComputedStyle(el);
        const fg = __parseRgb(cs.color);
        if (!fg) continue;
        const op = __cumOpacity(el);
        if (!(op > 0.01)) continue;
        const alpha = Math.max(0, Math.min(1, fg[3] * op));
        const fgStr = 'rgba(' + Math.round(fg[0]) + ', ' + Math.round(fg[1]) + ', ' + Math.round(fg[2]) + ', ' + Math.round(alpha * 1000) / 1000 + ')';
        const bg = __effectiveBg(el);
        const fs = parseFloat(cs.fontSize);
        let fw = parseInt(cs.fontWeight, 10);
        if (!isFinite(fw)) fw = cs.fontWeight === 'bold' ? 700 : 400;
        samples.push({
          selector: __sel(el),
          text: own.slice(0, 60),
          fg: fgStr,
          bg,
          fontSizePx: isFinite(fs) ? fs : 0,
          fontWeight: fw,
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          opacity: Math.round(op * 1000) / 1000,
        });
      }
    }
    return { samples: samples.slice(0, cap), truncated, total: seen.size };
  };
`;

function menuCollectExpr(selectors) {
  return `(async () => {
    ${COLLECT_LIB}
    const until = performance.now() + 15000;
    let menuVisible = false;
    while (performance.now() < until) {
      const m = document.querySelector('#menu');
      if (m) {
        const cs = getComputedStyle(m);
        const r = m.getBoundingClientRect();
        if (!m.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0.5 && r.height > 0.5) {
          menuVisible = true;
          if (window.__pokeio) break;
        }
      }
      await __sleep(50);
    }
    let fontsReady = false;
    try { await Promise.race([document.fonts.ready.then(() => { fontsReady = true; }), __sleep(8000)]); } catch {}
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const got = __collect(${JSON.stringify(selectors)}, ${CAP});
    return { menuVisible, fontsReady, ...got };
  })()`;
}

function hudCollectExpr(selectors) {
  return `(async () => {
    ${COLLECT_LIB}
    const settle = () => new Promise(res => { let n = 0, done = false; const t0 = performance.now(); const fin = () => { if (!done) { done = true; res(); } }; const tick = () => { n++; if (n >= 16 && performance.now() - t0 >= 350) fin(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); setTimeout(fin, 2500); });
    await settle();
    const bootUntil = performance.now() + 15000;
    while (!window.__pokeio && performance.now() < bootUntil) await __sleep(50);
    if (!window.__pokeio) return { started: false, why: 'client did not boot (window.__pokeio missing)', frames: 0, samples: [], truncated: false, total: 0 };
    const btn = document.querySelector('#offlineBtn');
    if (!btn) return { started: false, why: 'no #offlineBtn', frames: 0, samples: [], truncated: false, total: 0 };
    btn.click();
    const until = performance.now() + 30000;
    while (performance.now() < until) {
      const s = window.__pokeio;
      if (s && (s.frames || 0) >= 40) break;
      await __sleep(100);
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const st = window.__pokeio || {};
    const frames = st.frames || 0;
    const got = __collect(${JSON.stringify(selectors)}, ${CAP});
    return { started: frames >= 40, why: frames >= 40 ? null : 'frames ' + frames + ' < 40 within 30 s', frames, ...got };
  })()`;
}

function settingsCollectExpr(selectors) {
  return `(async () => {
    ${COLLECT_LIB}
    const btn = document.querySelector('#settingsBtn');
    const overlay = document.querySelector('#settings');
    if (!btn || !overlay) return { opened: false, closed: false, why: !btn ? 'no #settingsBtn' : 'no #settings', samples: [], truncated: false, total: 0 };
    btn.click();
    const until = performance.now() + 4000;
    while (performance.now() < until && overlay.hidden) await __sleep(50);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const opened = !overlay.hidden;
    const got = __collect(${JSON.stringify(selectors)}, ${CAP});
    let closed = false;
    const rb = document.querySelector('#resumeBtn');
    if (rb) {
      rb.click();
      const cUntil = performance.now() + 3000;
      while (performance.now() < cUntil && !overlay.hidden) await __sleep(50);
      closed = overlay.hidden;
    }
    return { opened, closed, why: opened ? null : 'settings overlay stayed hidden after #settingsBtn.click()', ...got };
  })()`;
}

function scorePart(part, samples, minRatio, available, why, mod) {
  const { auditContrast, parseCssColor, contrastRatio } = mod;
  const input = Array.isArray(samples) ? samples : [];
  let raw = [];
  try {
    raw = auditContrast(input, { normal: minRatio, large: LARGE_RATIO });
  } catch {
    raw = [];
  }
  const results = input.map((s, i) => {
    const r = raw[i] || {};
    let ratio = typeof r.ratio === 'number' ? r.ratio : null;
    let verdict = r.verdict;
    if (ratio === null && s && s.bg != null && r.verdict !== 'SKIP') {
      const computed = contrastRatio(s.fg, s.bg);
      if (typeof computed === 'number' && isFinite(computed)) ratio = computed;
    }
    const required = typeof r.required === 'number' ? r.required : minRatio;
    if (verdict !== 'PASS' && verdict !== 'FAIL' && verdict !== 'SKIP') {
      if (s && s.bg != null && ratio !== null && parseCssColor(s.fg) && parseCssColor(s.bg)) verdict = ratio >= required ? 'PASS' : 'FAIL';
      else verdict = 'SKIP';
    }
    if (verdict === 'SKIP') ratio = null;
    return {
      selector: r.selector ?? s?.selector ?? '',
      text: r.text ?? s?.text ?? '',
      fg: r.fg ?? s?.fg ?? null,
      bg: r.bg ?? s?.bg ?? null,
      fontSizePx: r.fontSizePx ?? s?.fontSizePx ?? 0,
      fontWeight: r.fontWeight ?? s?.fontWeight ?? 400,
      large: !!r.large,
      ratio,
      required,
      verdict,
      part,
    };
  });
  const pass = results.filter(r => r.verdict === 'PASS').length;
  const fail = results.filter(r => r.verdict === 'FAIL').length;
  const skip = results.filter(r => r.verdict === 'SKIP').length;
  const audited = results.filter(r => r.verdict !== 'SKIP' && typeof r.ratio === 'number' && isFinite(r.ratio));
  const min = audited.length ? Math.min(...audited.map(r => r.ratio)) : 0;
  const reasons = [];
  if (!available) reasons.push(why || `${part} not available`);
  if (results.length === 0) reasons.push('no visible text samples collected');
  else if (audited.length === 0) reasons.push('no auditable contrast pairs (all samples SKIP)');
  const verdict = fail === 0 && reasons.length === 0 ? 'PASS' : 'FAIL';
  return { part, available: !!available, why: why || null, reasons, pairs: results.length, pass, fail, skip, minRatio: Math.round(min * 100) / 100, verdict, samples: results };
}

async function auditViewport(vp, opts, url, mod) {
  const coarse = !!vp.mobile;
  const origin = new URL(url).origin;
  const rec = { viewport: vp.name, width: vp.width, height: vp.height, mobile: coarse, parts: {}, notes: [], pageErrors: [] };
  let browser = null;
  try {
    browser = await openBrowser({ width: vp.width, height: vp.height, dpr: 1, mobile: coarse, touch: !!vp.touch });
    for (const clear of [() => browser.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }), () => browser.page('Storage.clearDataForOrigin', { origin, storageTypes: 'all' })]) {
      try {
        await clear();
        break;
      } catch {
        // fresh profile already has empty storage
      }
    }
    await browser.goto(url, 30000);

    const menu = await withTimeout(browser.evaluate(menuCollectExpr(PART_SELECTORS.menu)), 45000, 'menu contrast collect');
    if (!menu.menuVisible) rec.notes.push('menu was not visible within 15 s');
    const errsMenu = [...browser.errors];

    const hud = await withTimeout(browser.evaluate(hudCollectExpr(PART_SELECTORS.hud)), 65000, 'hud contrast collect');
    if (!hud.started) rec.notes.push(`game did not start: ${hud.why || 'unknown'}`);
    const errsHud = [...browser.errors];

    const settings = await withTimeout(browser.evaluate(settingsCollectExpr(PART_SELECTORS.settings)), 30000, 'settings contrast collect');
    if (!settings.opened) rec.notes.push(`settings overlay not collected: ${settings.why || 'unknown'}`);
    const errsAll = [...new Set([...errsMenu, ...errsHud, ...browser.errors])];
    rec.pageErrors = errsAll;

    rec.parts.menu = scorePart('menu', menu.samples, opts.minRatio, menu.menuVisible, 'menu not visible', mod);
    rec.parts.hud = scorePart('hud', hud.samples, opts.minRatio, hud.started, hud.why || 'game did not start', mod);
    rec.parts.settings = scorePart('settings', settings.samples, opts.minRatio, settings.opened, settings.why || 'settings overlay did not open', mod);
    rec.parts.menu.collected = { truncated: !!menu.truncated, total: menu.total || 0 };
    rec.parts.hud.collected = { truncated: !!hud.truncated, total: hud.total || 0, frames: hud.frames || 0 };
    rec.parts.settings.collected = { truncated: !!settings.truncated, total: settings.total || 0, closed: !!settings.closed };
  } catch (e) {
    rec.notes.push(`audit error: ${String((e && e.message) || e)}`);
    rec.pageErrors = [...new Set([...rec.pageErrors, ...(browser ? browser.errors : [])])];
    for (const part of ['menu', 'hud', 'settings'])
      if (!rec.parts[part]) rec.parts[part] = { part, available: false, why: 'audit error', reasons: ['audit error'], pairs: 0, pass: 0, fail: 0, skip: 0, minRatio: 0, verdict: 'FAIL', samples: [] };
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

function summarize(viewports, minRatio) {
  let pairs = 0,
    fail = 0,
    skip = 0,
    pass = 0;
  const ratios = [];
  let ok = viewports.length > 0;
  for (const v of viewports) {
    if (v.pageErrors && v.pageErrors.length) ok = false;
    for (const part of ['menu', 'hud', 'settings']) {
      const p = v.parts[part];
      if (!p) {
        ok = false;
        continue;
      }
      pairs += p.pairs;
      fail += p.fail;
      pass += p.pass;
      skip += p.skip;
      if (p.verdict !== 'PASS') ok = false;
      for (const s of p.samples || []) if (s.verdict !== 'SKIP' && typeof s.ratio === 'number' && isFinite(s.ratio)) ratios.push(s.ratio);
    }
  }
  const min = ratios.length ? Math.min(...ratios) : 0;
  const minRatioSeen = Math.round(min * 100) / 100;
  const verdict = ok && fail === 0 && ratios.length > 0 ? 'PASS' : 'FAIL';
  return { pairs, pass, fail, skip, minRatio: minRatioSeen, required: minRatio, largeRequired: LARGE_RATIO, verdict };
}

function printText(viewports, summary, opts) {
  for (const rec of viewports) {
    for (const part of ['menu', 'hud', 'settings']) {
      const p = rec.parts[part];
      console.log(`CONTRAST-AUDIT viewport=${rec.viewport} part=${part} pairs=${p.pairs} fail=${p.fail} min_ratio=${Number(p.minRatio).toFixed(2)} verdict=${p.verdict}`);
      for (const s of p.samples || []) {
        if (s.verdict !== 'FAIL') continue;
        console.log(
          `CONTRAST-AUDIT-FAIL viewport=${rec.viewport} part=${part} selector=${q(s.selector)} text=${q(s.text)} fg=${q(s.fg)} bg=${q(s.bg)} ratio=${s.ratio} required=${s.required} verdict=FAIL`,
        );
      }
      for (const r of p.reasons || []) console.log(`CONTRAST-AUDIT-DETAIL viewport=${rec.viewport} part=${part} verdict=FAIL reason=${q(r)}`);
    }
    for (const n of rec.notes || []) console.log(`CONTRAST-AUDIT-DETAIL viewport=${rec.viewport} note=${q(n)}`);
    for (const e of rec.pageErrors || []) console.log(`CONTRAST-AUDIT-DETAIL viewport=${rec.viewport} pageError=${q(String(e).split('\n')[0])}`);
  }
  console.log(
    `CONTRAST-AUDIT pairs=${summary.pairs} fail=${summary.fail} skip=${summary.skip} min_ratio=${Number(summary.minRatio).toFixed(2)} required=${summary.required} verdict=${summary.verdict}`,
  );
}

async function run(opts) {
  let mod;
  try {
    mod = await import('./visual-check.mjs');
  } catch (e) {
    console.error(`error: cannot import tools/visual-check.mjs: ${String((e && e.message) || e)}`);
    return 2;
  }
  if (typeof mod.auditContrast !== 'function') {
    console.error('error: tools/visual-check.mjs does not export auditContrast');
    return 2;
  }
  let server = null;
  try {
    server = await bootServer();
    const url = `http://127.0.0.1:${server.port}/`;
    const viewports = [];
    for (const vp of VIEWPORTS) viewports.push(await auditViewport(vp, opts, url, mod));
    const summary = summarize(viewports, opts.minRatio);
    const out = { tool: 'contrast-audit', version: 1, required: opts.minRatio, largeRequired: LARGE_RATIO, viewports, summary };
    if (opts.json) console.log(JSON.stringify(out, null, 2));
    else printText(viewports, summary, opts);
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
