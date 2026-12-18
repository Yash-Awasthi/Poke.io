// Headless HUD checks for the V1 art-direction pass: layout overlap and play band at 1280x800 and 360x640,
// prefers-reduced-motion emulation with a live settings toggle and live controls, and missing-sprite fallback
// with no page errors. Skips when POKEIO_SKIP_HEADLESS=1, when data/game.json is missing or when no Chrome
// binary is found (CI has neither data nor Chrome). These tests are expected to FAIL on a pre-integration tree
// (dataset.motion missing / HUD overlap) and PASS once the HUD and render integration lands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');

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
        resolve({ port: +m[1], stop });
      }
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY:\n${out}`));
    });
  });
}

// Skip order is fixed: explicit skip switch, missing fetched data, missing Chrome. The browser module is imported
// only after the first two checks so CI without data/ never needs `ws`.
async function prereqs(t) {
  if (process.env.POKEIO_SKIP_HEADLESS === '1') {
    t.skip('POKEIO_SKIP_HEADLESS=1');
    return null;
  }
  if (!fs.existsSync(DATA)) {
    t.skip('data/game.json missing; run npm run fetch');
    return null;
  }
  let mod;
  try {
    mod = await import('../tools/browser.mjs');
  } catch (e) {
    t.skip(`tools/browser.mjs unavailable: ${String((e && e.message) || e)}`);
    return null;
  }
  const chrome = mod.findChrome();
  if (!chrome) {
    t.skip('no Chrome binary found; set CHROME_BIN');
    return null;
  }
  process.env.CHROME_BIN = chrome;
  return mod;
}

function withTimeout(p, ms, label) {
  let timer = 0;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  p.catch(() => {});
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// In-page helpers shared by the three tests. Plain ES2020, no template literals inside.
const LIB = `
  const __sleep = ms => new Promise(r => setTimeout(r, ms));
  const __raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const __r2 = n => Math.round(n * 100) / 100;
  const __r1 = n => Math.round(n * 10) / 10;
  const __rect = r => ({ x: __r2(r.x), y: __r2(r.y), width: __r2(r.width), height: __r2(r.height), right: __r2(r.right), bottom: __r2(r.bottom), left: __r2(r.left), top: __r2(r.top) });
  const __vis = el => {
    if (!el || el.hidden) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return null;
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) return null;
    return r;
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
  const __installErrs = () => {
    const errs = (window.__hudErrs = window.__hudErrs || []);
    addEventListener('error', e => errs.push(String((e.error && e.error.message) || e.message)));
    addEventListener('unhandledrejection', e => errs.push('rejection: ' + String((e.reason && e.reason.message) || e.reason)));
    return errs;
  };
  const __waitBoot = async ms => {
    const until = performance.now() + ms;
    while (!window.__pokeio && performance.now() < until) await __sleep(50);
    return !!window.__pokeio;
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

const HUD_TEST_SELECTORS = ['#me', '#lb', '#mini', '#moves', '#dodgeBtn', '#areaSign', '#tools', '#touchBar', '#ups'];

const layoutExpr = `(async () => {
  ${LIB}
  __installErrs();
  const booted = await __waitBoot(15000);
  if (!booted) return { started: false, why: 'window.__pokeio missing after 15 s', errors: (window.__hudErrs || []).slice(0, 5) };
  await __settle();
  const btn = document.querySelector('#offlineBtn');
  if (!btn) return { started: false, why: 'no #offlineBtn', errors: (window.__hudErrs || []).slice(0, 5) };
  btn.click();
  const until = performance.now() + 30000;
  while (performance.now() < until) {
    const s = window.__pokeio;
    if (s && (s.frames || 0) >= 60 && s.playableMs != null) break;
    await __sleep(100);
  }
  await __raf2();
  const st = window.__pokeio || {};
  const W = innerWidth, H = innerHeight;
  const missing = [], rects = [], entries = [];
  for (const s of ${JSON.stringify(HUD_TEST_SELECTORS)}) {
    const el = document.querySelector(s);
    if (!el) { missing.push(s); continue; }
    const r = __vis(el);
    rects.push({ selector: s, rect: r ? __rect(r) : null, visible: !!r });
    if (r) entries.push({ el, selector: s, raw: r, rect: __rect(r) });
  }
  const offscreen = [];
  for (const e of entries) {
    const r = e.raw;
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) offscreen.push({ selector: e.selector, ...__rect(r) });
  }
  return {
    started: true, why: null, W, H,
    frames: st.frames || 0, playableMs: st.playableMs ?? null,
    rects, missing, offscreen,
    overlaps: __overlaps(entries),
    playBand: __r1(__playBand(entries, W, H)),
    docScrollWidth: document.documentElement.scrollWidth, innerWidth: W,
    errors: (window.__hudErrs || []).slice(0, 5),
  };
})()`;

test('HUD layout has no overlap and keeps at least 30% play band at 1280x800 and 360x640', async t => {
  const mod = await prereqs(t);
  if (!mod) return;
  const server = await bootServer();
  t.after(() => server.stop());
  const url = `http://127.0.0.1:${server.port}/`;
  const results = [];
  for (const vp of [
    { name: '1280x800', width: 1280, height: 800, mobile: false, touch: false },
    { name: '360x640', width: 360, height: 640, mobile: true, touch: true },
  ]) {
    let browser = null;
    try {
      browser = await mod.openBrowser({ width: vp.width, height: vp.height, dpr: 1, mobile: vp.mobile, touch: vp.touch });
      await browser.goto(url);
      const r = await withTimeout(browser.evaluate(layoutExpr), 60000, `layout ${vp.name}`);
      results.push({ vp: vp.name, ...r });
    } finally {
      if (browser) await browser.close();
    }
  }
  for (const r of results) {
    assert.equal(r.started, true, `${r.vp}: ${r.why}`);
    assert.deepEqual(r.errors, [], `${r.vp}: page errors`);
    assert.deepEqual(r.missing, [], `${r.vp}: missing HUD selectors`);
    assert.deepEqual(r.offscreen, [], `${r.vp}: offscreen HUD rects`);
    assert.deepEqual(r.overlaps, [], `${r.vp}: overlapping HUD rects`);
    assert.ok(r.playBand >= 30, `${r.vp}: play band ${r.playBand}% < 30%`);
    assert.ok(r.docScrollWidth <= r.innerWidth + 1, `${r.vp}: horizontal doc overflow ${r.docScrollWidth} > ${r.innerWidth}`);
  }
});

test('reduced motion emulation disables motion and live controls still respond', async t => {
  const mod = await prereqs(t);
  if (!mod) return;
  const server = await bootServer();
  t.after(() => server.stop());
  const url = `http://127.0.0.1:${server.port}/`;
  let browser = null;
  try {
    browser = await mod.openBrowser({ width: 1280, height: 800, dpr: 1 });
    await browser.setMedia([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await browser.goto(url);
    const r = await withTimeout(
      browser.evaluate(
        `(async () => {
        ${LIB}
        __installErrs();
        const booted = await __waitBoot(15000);
        const mediaMatches = matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!booted) return { booted: false, mediaMatches, errors: (window.__hudErrs || []).slice(0, 5) };
        await __settle();
        const btn = document.querySelector('#offlineBtn');
        if (!btn) return { booted: true, why: 'no #offlineBtn', mediaMatches, errors: (window.__hudErrs || []).slice(0, 5) };
        btn.click();
        const until = performance.now() + 30000;
        while (performance.now() < until) {
          const s = window.__pokeio;
          if (s && (s.frames || 0) >= 30) break;
          await __sleep(100);
        }
        await __raf2();
        const st = window.__pokeio || {};
        const rawMotion = document.documentElement.dataset.motion;
        const motionDefined = rawMotion !== undefined;
        const toMs = list => String(list || '').split(',').map(s => { s = s.trim(); const v = parseFloat(s); if (!isFinite(v)) return 0; if (s.endsWith('ms')) return v; if (s.endsWith('s')) return v * 1000; return v; });
        const readStyle = el => {
          if (!el) return null;
          const cs = getComputedStyle(el);
          const td = Math.max(0, ...toMs(cs.transitionDuration));
          const ad = Math.max(0, ...toMs(cs.animationDuration));
          const anim = cs.animationName || 'none';
          return { transitionDuration: cs.transitionDuration, transitionMaxMs: td, animationName: anim, animationDuration: cs.animationDuration, animationMaxMs: ad, neutralised: td <= 0.05 && (anim === 'none' || ad <= 0.05) };
        };
        const moveEl = document.querySelector('#moves .move') || document.querySelector('#dodgeBtn') || document.querySelector('.btn');
        const moveStyle = readStyle(moveEl);
        const moveSelector = moveEl ? (moveEl.id ? '#' + moveEl.id : 'move') : null;
        const btnStyle = readStyle(btn);
        // settings toggle round trip: reduce -> full -> reduce
        const sb = document.querySelector('#settingsBtn');
        const overlay = document.querySelector('#settings');
        const toggle = { opened: false, closed: false, clicked: false, afterFirst: null, afterSecond: null, why: null };
        if (!sb || !overlay) toggle.why = !sb ? 'no #settingsBtn' : 'no #settings overlay';
        else {
          sb.click();
          const oUntil = performance.now() + 2500;
          while (performance.now() < oUntil && overlay.hidden) await __sleep(50);
          toggle.opened = !overlay.hidden;
          const cb = document.querySelector('#setMotion');
          if (!toggle.opened) toggle.why = 'settings overlay stayed hidden';
          else if (!cb) toggle.why = 'no #setMotion checkbox';
          else {
            cb.click();
            await __raf2();
            toggle.clicked = true;
            toggle.afterFirst = document.documentElement.dataset.motion === undefined ? null : document.documentElement.dataset.motion;
            cb.click();
            await __raf2();
            toggle.afterSecond = document.documentElement.dataset.motion === undefined ? null : document.documentElement.dataset.motion;
            const rb = document.querySelector('#resumeBtn');
            if (rb) {
              rb.click();
              const cUntil = performance.now() + 2500;
              while (performance.now() < cUntil && !overlay.hidden) await __sleep(50);
              toggle.closed = overlay.hidden;
            } else toggle.why = 'no #resumeBtn';
          }
        }
        const framesBefore = (window.__pokeio || {}).frames || 0;
        await __sleep(150);
        const framesMid = (window.__pokeio || {}).frames || 0;
        const db = document.querySelector('#dodgeBtn');
        if (db) { try { db.click(); } catch {} }
        return {
          booted: true, mediaMatches, why: null,
          frames: st.frames || 0, motionDefined, motion: motionDefined ? rawMotion : null,
          moveSelector, moveStyle, btnStyle, toggle, framesBefore, framesMid,
          errors: (window.__hudErrs || []).slice(0, 5),
        };
      })()`,
        70000,
      ),
      80000,
      'reduced motion phase',
    );
    assert.equal(r.booted, true, r.why || 'client did not boot');
    assert.equal(r.mediaMatches, true, 'matchMedia(prefers-reduced-motion: reduce) must match after Emulation.setEmulatedMedia');
    await browser.page('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: '1', code: 'Digit1', windowsVirtualKeyCode: 49, nativeVirtualKeyCode: 49 });
    await browser.page('Input.dispatchKeyEvent', { type: 'keyUp', key: '1', code: 'Digit1', windowsVirtualKeyCode: 49, nativeVirtualKeyCode: 49 });
    const after = await withTimeout(
      browser.evaluate(`(async () => {
        const before = (window.__pokeio || {}).frames || 0;
        await new Promise(r => setTimeout(r, 320));
        return { before, after: (window.__pokeio || {}).frames || 0, errors: (window.__hudErrs || []).slice(0, 5) };
      })()`),
      10000,
      'live controls phase',
    );
    assert.equal(r.motionDefined, true, 'document.documentElement.dataset.motion missing under prefers-reduced-motion: reduce (V1 §9 requires it)');
    assert.equal(r.motion, 'reduce', `dataset.motion=${r.motion} (expected reduce)`);
    assert.ok(r.moveStyle && r.moveStyle.neutralised, `motion not neutralised on ${r.moveSelector || 'move/button'}: ${JSON.stringify(r.moveStyle)}`);
    assert.ok(r.btnStyle && r.btnStyle.neutralised, `menu button motion not neutralised: ${JSON.stringify(r.btnStyle)}`);
    assert.equal(r.toggle.why, null, `settings toggle: ${r.toggle.why}`);
    assert.equal(r.toggle.opened, true, 'settings overlay did not open');
    assert.equal(r.toggle.clicked, true, '#setMotion could not be clicked');
    assert.equal(r.toggle.afterFirst, 'full', `dataset.motion after toggling reduced motion off = ${r.toggle.afterFirst} (expected full)`);
    assert.equal(r.toggle.afterSecond, 'reduce', `dataset.motion after toggling reduced motion back on = ${r.toggle.afterSecond} (expected reduce)`);
    assert.equal(r.toggle.closed, true, '#resumeBtn did not close settings');
    const f0 = Math.max(r.framesMid ?? 0, r.framesBefore ?? 0);
    assert.ok(after.after > after.before, `loop did not advance after live controls: frames ${after.before} -> ${after.after}`);
    assert.ok(after.after > f0 || after.before > f0, `frames did not advance across the control phase: mid=${f0} before=${after.before} after=${after.after}`);
    assert.deepEqual(r.errors, [], 'page errors before live controls');
    assert.deepEqual(after.errors, [], 'page errors after live controls');
  } finally {
    if (browser) await browser.close();
  }
});

test('missing sprite returns fallback without page errors', async t => {
  const mod = await prereqs(t);
  if (!mod) return;
  const server = await bootServer();
  t.after(() => server.stop());
  const url = `http://127.0.0.1:${server.port}/`;
  let browser = null;
  try {
    browser = await mod.openBrowser({ width: 1280, height: 800, dpr: 1, blockedUrls: ['*sprites*'] });
    await browser.goto(url);
    const r = await withTimeout(
      browser.evaluate(`(async () => {
        ${LIB}
        __installErrs();
        const booted = await __waitBoot(15000);
        if (!booted) return { started: false, why: 'window.__pokeio missing after 15 s', errors: (window.__hudErrs || []).slice(0, 5) };
        await __settle();
        const btn = document.querySelector('#offlineBtn');
        if (!btn) return { started: false, why: 'no #offlineBtn', errors: (window.__hudErrs || []).slice(0, 5) };
        btn.click();
        const until = performance.now() + 30000;
        while (performance.now() < until) {
          const s = window.__pokeio;
          if (s && (s.frames || 0) >= 40) break;
          await __sleep(100);
        }
        await __raf2();
        const st = window.__pokeio || {};
        const hud = document.querySelector('#hud');
        const hudVisible = !!hud && !hud.hidden && getComputedStyle(hud).display !== 'none';
        const sample = sel => {
          try {
            const c = document.querySelector(sel);
            if (!c || !c.width || !c.height) return { selector: sel, distinct: 0, error: 'missing or zero-size canvas' };
            const g = c.getContext('2d');
            if (!g) return { selector: sel, distinct: 0, error: 'no 2d context' };
            const img = g.getImageData(0, 0, c.width, c.height);
            const set = new Set();
            const cols = 24, rows = 16;
            for (let j = 0; j < rows; j++)
              for (let i = 0; i < cols; i++) {
                const x = Math.min(c.width - 1, Math.floor(((i + 0.5) * c.width) / cols));
                const y = Math.min(c.height - 1, Math.floor(((j + 0.5) * c.height) / rows));
                const k = (y * c.width + x) * 4;
                set.add((img.data[k] << 16) | (img.data[k + 1] << 8) | img.data[k + 2]);
              }
            return { selector: sel, distinct: set.size, width: c.width, height: c.height, hidden: !!c.closest('[hidden]') };
          } catch (e) {
            return { selector: sel, distinct: 0, error: String((e && e.message) || e) };
          }
        };
        // §8.1 keeps #worldCanvas as the world-map overlay; the live arena renders on #game. Sample both and keep
        // the richer one so the check measures rendered canvas content whichever node draws it.
        const samples = ['#worldCanvas', '#game'].map(sample);
        const best = samples.reduce((a, b) => (b.distinct > a.distinct ? b : a), samples[0]);
        return {
          started: true, frames: st.frames || 0, playableMs: st.playableMs ?? null, hudVisible,
          samples, distinct: best.distinct, canvas: best.selector,
          errors: (window.__hudErrs || []).slice(0, 5),
        };
      })()`),
      75000,
      'missing sprite fallback',
    );
    assert.equal(r.started, true, r.why || 'game did not start');
    assert.ok(r.frames >= 40, `frames=${r.frames}`);
    assert.equal(r.hudVisible, true, '#hud must be visible in game');
    assert.deepEqual(r.errors, [], 'no uncaught page errors or unhandled rejections when sprites are blocked');
    assert.ok(r.distinct >= 8, `canvas ${r.canvas} has ${r.distinct} distinct sampled RGB values (< 8): ${JSON.stringify(r.samples)}`);
  } finally {
    if (browser) await browser.close();
  }
});
