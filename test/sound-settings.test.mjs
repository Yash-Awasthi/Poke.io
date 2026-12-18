// Headless settings check for the T2 G2 sound design pass: the per-category audio mix (music/sfx/cries) persists in
// localStorage 'settings' and is restored on reload, the #setCries slider lives in #settings with an accessible name,
// window.__pokeio.audio exposes the live mix, and the HUD mute toggle (#muteBtn in #hud, hidden on the title screen
// and clicked via DOM) still works. Skips when POKEIO_SKIP_HEADLESS=1, when data/game.json is missing, or when no
// Chrome binary is found. Expected to FAIL on a
// pre-integration tree (missing #setCries / settings.cries / audio.setMix / audio.mix) and PASS once peers land.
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
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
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
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      stop();
      reject(new Error(`server did not report READY within 20 s:\n${out}`));
    }, 20000);
    const onData = d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ port: +m[1], stop });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('exit', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY:\n${out}`));
    });
  });
}

// Skip order is fixed: explicit skip switch, missing fetched data, then browser module + Chrome. The browser module
// is imported only after the first two checks so CI without data/ never needs `ws`.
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

const near = (a, b, tol) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= tol;

// In-page helpers shared by the phases. Plain ES2020, no template literals inside.
const LIB = `
  const __sleep = ms => new Promise(r => setTimeout(r, ms));
  const __raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const __installErrs = () => {
    const errs = (window.__ssErrs = window.__ssErrs || []);
    addEventListener('error', e => errs.push(String((e.error && e.error.message) || e.message)));
    addEventListener('unhandledrejection', e => errs.push('rejection: ' + String((e.reason && e.reason.message) || e.reason)));
    return errs;
  };
  const __waitBoot = async ms => {
    const until = performance.now() + ms;
    while (!window.__pokeio && performance.now() < until) await __sleep(50);
    return !!window.__pokeio;
  };
  const __openSettings = async () => {
    const out = { clicked: null, opened: false, why: null, hidden: true, boxPresent: false };
    const box = document.querySelector('#settings');
    out.boxPresent = !!box;
    if (!box) { out.why = 'no #settings dialog'; return out; }
    let btn = document.querySelector('#menuSettingsBtn');
    if (btn) out.clicked = '#menuSettingsBtn';
    else { btn = document.querySelector('#settingsBtn'); if (btn) out.clicked = '#settingsBtn'; }
    if (!btn) { out.why = 'no #menuSettingsBtn or #settingsBtn on title screen'; out.hidden = !!box.hidden; return out; }
    btn.click();
    const until = performance.now() + 2500;
    while (performance.now() < until && box.hidden) await __sleep(50);
    out.hidden = !!box.hidden;
    out.opened = box.hidden === false;
    if (!out.opened) out.why = 'settings dialog #settings stayed hidden after clicking ' + out.clicked;
    return out;
  };
  const __readStored = () => {
    const raw = localStorage.getItem('settings');
    let stored = null, parseErr = null;
    try { stored = raw === null ? null : JSON.parse(raw); } catch (e) { parseErr = String((e && e.message) || e); }
    return { raw, stored, parseErr };
  };
  const __readAudio = () => {
    const audio = window.__pokeio && window.__pokeio.audio;
    const mix = audio && audio.mix;
    const isObj = !!mix && typeof mix === 'object';
    return {
      present: !!audio,
      hasSetMix: !!audio && typeof audio.setMix === 'function',
      mixIsObject: isObj,
      mix: isObj ? { music: mix.music, sfx: mix.sfx, cries: mix.cries } : null,
      mixTypes: isObj ? { music: typeof mix.music, sfx: typeof mix.sfx, cries: typeof mix.cries } : null,
    };
  };
`;

test('settings persist per-category audio mix (cries/music/sfx) across reload and mute toggle still works', async t => {
  const mod = await prereqs(t);
  if (!mod) return;
  const server = await bootServer();
  t.after(() => server.stop());
  const url = `http://127.0.0.1:${server.port}/`;
  let browser = null;
  let browserClosed = false;
  const closeBrowser = async () => {
    if (browserClosed || !browser) return;
    try {
      await browser.close();
      browserClosed = true;
    } catch {
      // leave browserClosed false so the t.after fallback can retry
    }
  };
  t.after(() => closeBrowser());
  try {
    browser = await mod.openBrowser({ width: 1280, height: 800, dpr: 1 });
    await browser.goto(url);

    // Phase A: boot, open settings from the title screen, inspect #setCries + accessible name and existing sliders.
    const a = await withTimeout(
      browser.evaluate(`(async () => {
        ${LIB}
        const errs = __installErrs();
        const booted = await __waitBoot(15000);
        if (!booted) return { booted: false, why: 'window.__pokeio missing after 15 s', errors: errs.slice(0, 5) };
        const open = await __openSettings();
        const box = document.querySelector('#settings');
        const el = document.querySelector('#setCries');
        const inSettings = !!(box && el && box.contains(el));
        const attr = el ? n => el.getAttribute(n) : () => null;
        const nameOf = n => {
          const aria = (n.getAttribute('aria-label') || '').trim();
          if (aria) return { name: aria, source: 'aria-label' };
          const lb = (n.getAttribute('aria-labelledby') || '').trim();
          if (lb) {
            const t = lb.split(/\\s+/).map(id => { const x = document.getElementById(id); return x ? (x.textContent || '').trim() : ''; }).filter(Boolean).join(' ').trim();
            if (t) return { name: t, source: 'aria-labelledby' };
          }
          if (n.id) {
            const ls = [...document.querySelectorAll('label[for]')].filter(l => l.htmlFor === n.id).map(l => (l.textContent || '').trim()).filter(Boolean);
            if (ls.length) return { name: ls.join(' '), source: 'label[for]' };
          }
          const cl = n.closest('label');
          if (cl && (cl.textContent || '').trim()) return { name: cl.textContent.replace(/\\s+/g, ' ').trim(), source: 'closest(label)' };
          return { name: '', source: null };
        };
        const nm = el ? nameOf(el) : { name: '', source: null };
        const vis = n => !!n && !n.closest('[hidden]') && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none';
        const visible = vis(el);
        const sliders = {};
        for (const id of ['setMusic', 'setSfx']) {
          const n = document.getElementById(id);
          sliders[id] = n
            ? { present: true, tag: n.tagName, type: String(n.getAttribute('type') || '').toLowerCase(), min: n.getAttribute('min'), max: n.getAttribute('max'), step: n.getAttribute('step'), inSettings: !!box && box.contains(n) }
            : { present: false };
        }
        const audio = __readAudio();
        const r0 = __readStored();
        return {
          booted: true,
          why: null,
          open,
          cries: {
            present: !!el,
            inSettings,
            visible,
            tag: el ? el.tagName : null,
            type: el ? String(el.getAttribute('type') || '').toLowerCase() : null,
            min: attr('min'),
            max: attr('max'),
            step: attr('step'),
            name: nm.name,
            nameSource: nm.source,
            html: el ? el.outerHTML.slice(0, 200) : null,
          },
          sliders,
          audio,
          initialSettingsRaw: r0.raw,
          initialSettingsParseErr: r0.parseErr,
          errors: errs.slice(0, 5),
        };
      })()`),
      25000,
      'initial settings phase',
    );
    assert.equal(a.booted, true, `${a.why || 'client did not boot'}; inPage=${JSON.stringify(a.errors)}; cdp=${JSON.stringify(browser.errors)}`);
    assert.deepEqual(a.errors, [], `uncaught page errors during initial boot: ${JSON.stringify(a.errors)}`);
    assert.equal(a.open.opened, true, `${a.open.why || 'settings dialog did not open'} (clicked=${a.open.clicked}, hidden=${a.open.hidden})`);
    assert.equal(a.cries.present, true, `#setCries missing in #settings (T2 G2 contract); settingsOpen=${a.open.opened}`);
    assert.equal(a.cries.inSettings, true, `#setCries exists but is not inside #settings (T2 G2 contract); html=${a.cries.html}`);
    assert.equal(a.cries.visible, true, `#setCries is not rendered while #settings is open (hidden ancestor, display/visibility or zero rect; T2 G2 contract); html=${a.cries.html}`);
    assert.equal(a.cries.tag, 'INPUT', `#setCries must be an <input> range (T2 G2 contract); got tag=${a.cries.tag} html=${a.cries.html}`);
    assert.equal(a.cries.type, 'range', `#setCries must be input[type=range] (T2 G2 contract); got type=${a.cries.type} html=${a.cries.html}`);
    assert.equal(a.cries.min, '0', `#setCries min must be "0" (T2 G2 contract); got ${JSON.stringify(a.cries.min)} html=${a.cries.html}`);
    assert.equal(a.cries.max, '1', `#setCries max must be "1" (T2 G2 contract); got ${JSON.stringify(a.cries.max)} html=${a.cries.html}`);
    assert.equal(a.cries.step, '0.05', `#setCries step must be "0.05" (T2 G2 contract); got ${JSON.stringify(a.cries.step)} html=${a.cries.html}`);
    assert.ok(a.cries.name.trim().length > 0, `#setCries has no accessible name (checked aria-label, aria-labelledby, label[for], closest label); html=${a.cries.html}`);
    assert.match(a.cries.name, /cries/i, `#setCries accessible name=${JSON.stringify(a.cries.name)} (source=${a.cries.nameSource}) must refer to Cries (T2 G2 contract)`);
    t.diagnostic(`#setCries accessible name: ${JSON.stringify(a.cries.name)} (source: ${a.cries.nameSource})`);
    for (const id of ['setMusic', 'setSfx']) {
      const s = a.sliders[id];
      assert.equal(s.present, true, `#${id} missing (existing settings slider must be preserved)`);
      assert.equal(s.inSettings, true, `#${id} is not inside #settings`);
      assert.equal(s.tag, 'INPUT', `#${id} must be an <input> range; got tag=${s.tag}`);
      assert.equal(s.type, 'range', `#${id} must be input[type=range]; got type=${s.type}`);
    }
    assert.equal(a.audio.present, true, 'window.__pokeio.audio missing at boot (T2 G2 contract: main.js exposes the Audio instance)');
    assert.equal(a.audio.hasSetMix, true, `window.__pokeio.audio.setMix must be a function (T2 G2 contract); hasSetMix=${JSON.stringify(a.audio.hasSetMix)}`);
    assert.equal(a.audio.mixIsObject, true, `window.__pokeio.audio.mix missing or not an object at boot (T2 G2 contract: audio exposes .mix with {music,sfx,cries}); hasSetMix=${a.audio.hasSetMix}`);
    for (const key of ['music', 'sfx', 'cries']) {
      assert.equal(a.audio.mixTypes[key], 'number', `window.__pokeio.audio.mix.${key} must be a number at boot; got ${a.audio.mixTypes[key]} (${JSON.stringify(a.audio.mix[key])})`);
      assert.ok(near(a.audio.mix[key], 1, 0.001), `window.__pokeio.audio.mix.${key}=${JSON.stringify(a.audio.mix[key])} at boot (expected default 1 ±0.001 on a fresh temp profile)`);
    }
    assert.equal(a.initialSettingsParseErr, null, `localStorage 'settings' present but not valid JSON before any input (${a.initialSettingsParseErr}); raw=${a.initialSettingsRaw}`);
    assert.equal(a.initialSettingsRaw, null, `localStorage 'settings' should be absent before any settings input on a fresh profile; got ${JSON.stringify(a.initialSettingsRaw)}`);

    // Phase B: move only #setCries to 0.35 and check persisted settings + live audio mix; music/sfx untouched.
    const b = await withTimeout(
      browser.evaluate(`(async () => {
        ${LIB}
        const el = document.querySelector('#setCries');
        if (!el) return { ok: false, why: 'no #setCries' };
        el.value = '0.35';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await __sleep(100);
        await __raf2();
        const r = __readStored();
        const audio = __readAudio();
        return { ok: true, inputValue: el.value, rawSettings: r.raw, stored: r.stored, parseErr: r.parseErr, audio, errors: (window.__ssErrs || []).slice(0, 5) };
      })()`),
      20000,
      'cries slider phase',
    );
    assert.equal(b.ok, true, b.why || '#setCries disappeared before input');
    assert.equal(b.inputValue, '0.35', `#setCries.value=${JSON.stringify(b.inputValue)} after assigning 0.35`);
    assert.deepEqual(b.errors, [], 'page errors after moving #setCries');
    assert.equal(b.parseErr, null, `localStorage.settings is not valid JSON (${b.parseErr}); raw=${b.rawSettings}`);
    assert.ok(
      b.stored && typeof b.stored === 'object',
      `localStorage 'settings' missing after moving #setCries (T2 G2 contract: store.set('settings', JSON.stringify(settings))); raw=${b.rawSettings}`,
    );
    assert.ok(near(b.stored.cries, 0.35, 1e-6), `settings.cries=${JSON.stringify(b.stored.cries)} (expected 0.35 ±1e-6); raw=${b.rawSettings}`);
    assert.ok(near(b.stored.music, 1, 1e-6), `settings.music=${JSON.stringify(b.stored.music)} (expected unchanged default 1 after moving only #setCries); raw=${b.rawSettings}`);
    assert.ok(near(b.stored.sfx, 1, 1e-6), `settings.sfx=${JSON.stringify(b.stored.sfx)} (expected unchanged default 1 after moving only #setCries); raw=${b.rawSettings}`);
    assert.equal(b.audio.present, true, 'window.__pokeio.audio missing after moving #setCries (T2 G2 contract: main.js exposes the Audio instance)');
    assert.equal(
      b.audio.mixIsObject,
      true,
      `window.__pokeio.audio.mix missing or not an object (T2 G2 contract: audio exposes .mix with {music,sfx,cries}); mix=${JSON.stringify(b.audio.mix)} hasSetMix=${b.audio.hasSetMix}`,
    );
    assert.ok(near(b.audio.mix.cries, 0.35, 0.001), `window.__pokeio.audio.mix.cries=${JSON.stringify(b.audio.mix.cries)} (expected 0.35 ±0.001 after setMix)`);
    assert.equal(b.audio.mixTypes.music, 'number', `window.__pokeio.audio.mix.music must be a number; got ${b.audio.mixTypes.music} (${JSON.stringify(b.audio.mix.music)})`);
    assert.equal(b.audio.mixTypes.sfx, 'number', `window.__pokeio.audio.mix.sfx must be a number; got ${b.audio.mixTypes.sfx} (${JSON.stringify(b.audio.mix.sfx)})`);
    assert.ok(near(b.audio.mix.music, 1, 0.001), `window.__pokeio.audio.mix.music=${JSON.stringify(b.audio.mix.music)} (expected unchanged default 1 ±0.001 after moving only #setCries)`);
    assert.ok(near(b.audio.mix.sfx, 1, 0.001), `window.__pokeio.audio.mix.sfx=${JSON.stringify(b.audio.mix.sfx)} (expected unchanged default 1 ±0.001 after moving only #setCries)`);

    // Phase C: move #setMusic and #setSfx to 0.35 too, then all three categories agree in settings and audio.mix.
    const c = await withTimeout(
      browser.evaluate(`(async () => {
        ${LIB}
        const setRange = async (sel, v) => {
          const el = document.querySelector(sel);
          if (!el) return { sel, ok: false, why: 'missing ' + sel };
          el.value = v;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          await __sleep(100);
          await __raf2();
          return { sel, ok: true, value: el.value };
        };
        const music = await setRange('#setMusic', '0.35');
        const sfx = await setRange('#setSfx', '0.35');
        const r = __readStored();
        const audio = __readAudio();
        return { music, sfx, rawSettings: r.raw, stored: r.stored, parseErr: r.parseErr, audio, errors: (window.__ssErrs || []).slice(0, 5) };
      })()`),
      20000,
      'music and sfx slider phase',
    );
    assert.equal(c.music.ok, true, c.music.why || '#setMusic missing');
    assert.equal(c.music.value, '0.35', `#setMusic.value=${JSON.stringify(c.music.value)} after assigning 0.35`);
    assert.equal(c.sfx.ok, true, c.sfx.why || '#setSfx missing');
    assert.equal(c.sfx.value, '0.35', `#setSfx.value=${JSON.stringify(c.sfx.value)} after assigning 0.35`);
    assert.deepEqual(c.errors, [], 'page errors after moving #setMusic/#setSfx');
    assert.equal(c.parseErr, null, `localStorage.settings is not valid JSON (${c.parseErr}); raw=${c.rawSettings}`);
    assert.ok(c.stored && typeof c.stored === 'object', `localStorage 'settings' missing after moving all sliders; raw=${c.rawSettings}`);
    for (const key of ['music', 'sfx', 'cries']) {
      assert.ok(near(c.stored[key], 0.35, 1e-6), `settings.${key}=${JSON.stringify(c.stored[key])} (expected 0.35 ±1e-6); raw=${c.rawSettings}`);
    }
    assert.equal(c.audio.present, true, 'window.__pokeio.audio missing after moving all sliders');
    assert.equal(c.audio.mixIsObject, true, `window.__pokeio.audio.mix missing or not an object after moving all sliders; hasSetMix=${c.audio.hasSetMix}`);
    for (const key of ['music', 'sfx', 'cries']) {
      assert.equal(c.audio.mixTypes[key], 'number', `window.__pokeio.audio.mix.${key} must be a number; got ${c.audio.mixTypes[key]} (${JSON.stringify(c.audio.mix[key])})`);
      assert.ok(near(c.audio.mix[key], 0.35, 0.001), `window.__pokeio.audio.mix.${key}=${JSON.stringify(c.audio.mix[key])} (expected 0.35 ±0.001 after setMix)`);
    }
    assert.deepEqual([...browser.errors], [], 'CDP Runtime.exceptionThrown during initial settings phase');

    // Drop audio.js's own persisted mix so the post-reload audio.mix can only be restored from persisted settings
    // through main.js's boot audio.setMix(...) call, not from the audio engine's own localStorage copy.
    const clearedMix = await withTimeout(browser.evaluate("localStorage.removeItem('pokeio-mix'); localStorage.getItem('pokeio-mix') === null"), 20000, 'clear pokeio-mix before reload');
    assert.equal(clearedMix, true, 'test setup: localStorage pokeio-mix was not cleared before reload');

    // Phase D: reload in the same Chrome profile; localStorage persists, sliders sync and audio.mix is restored.
    await browser.goto(url);
    const d = await withTimeout(
      browser.evaluate(`(async () => {
        ${LIB}
        const errs = __installErrs();
        const booted = await __waitBoot(15000);
        if (!booted) return { booted: false, why: 'window.__pokeio missing after 15 s on reload', errors: errs.slice(0, 5) };
        const open = await __openSettings();
        const val = sel => { const n = document.querySelector(sel); return n ? n.value : null; };
        const r = __readStored();
        const audio = __readAudio();
        return {
          booted: true,
          why: null,
          open,
          values: { cries: val('#setCries'), music: val('#setMusic'), sfx: val('#setSfx') },
          rawSettings: r.raw,
          stored: r.stored,
          parseErr: r.parseErr,
          audio,
          errors: errs.slice(0, 5),
        };
      })()`),
      25000,
      'reload phase',
    );
    assert.equal(d.booted, true, `${d.why || 'client did not boot after reload'}; inPage=${JSON.stringify(d.errors)}; cdp=${JSON.stringify(browser.errors)}`);
    assert.deepEqual(d.errors, [], `uncaught page errors after reload: ${JSON.stringify(d.errors)}`);
    assert.equal(d.open.opened, true, `${d.open.why || 'settings dialog did not open after reload'} (clicked=${d.open.clicked}, hidden=${d.open.hidden})`);
    assert.equal(d.values.cries, '0.35', `#setCries.value=${JSON.stringify(d.values.cries)} after reload (expected exact string '0.35'; opening settings must sync slider values)`);
    assert.equal(d.values.music, '0.35', `#setMusic.value=${JSON.stringify(d.values.music)} after reload (expected exact string '0.35')`);
    assert.equal(d.values.sfx, '0.35', `#setSfx.value=${JSON.stringify(d.values.sfx)} after reload (expected exact string '0.35')`);
    assert.equal(d.parseErr, null, `localStorage.settings is not valid JSON after reload (${d.parseErr}); raw=${d.rawSettings}`);
    assert.ok(d.stored && typeof d.stored === 'object', `localStorage 'settings' missing after reload; raw=${d.rawSettings}`);
    for (const key of ['music', 'sfx', 'cries']) {
      assert.ok(near(d.stored[key], 0.35, 1e-6), `settings.${key}=${JSON.stringify(d.stored[key])} after reload (expected 0.35 ±1e-6); raw=${d.rawSettings}`);
    }
    assert.equal(d.audio.present, true, 'window.__pokeio.audio missing after reload (T2 G2 contract)');
    assert.equal(d.audio.mixIsObject, true, `window.__pokeio.audio.mix missing or not an object after reload; hasSetMix=${d.audio.hasSetMix}`);
    for (const key of ['music', 'sfx', 'cries']) {
      assert.equal(d.audio.mixTypes[key], 'number', `window.__pokeio.audio.mix.${key} must be a number after reload; got ${d.audio.mixTypes[key]} (${JSON.stringify(d.audio.mix[key])})`);
      assert.ok(
        near(d.audio.mix[key], 0.35, 0.001),
        `window.__pokeio.audio.mix.${key}=${JSON.stringify(d.audio.mix[key])} after reload (expected 0.35 ±0.001; persisted mix must be restored into audio)`,
      );
    }

    // Phase E: close settings via #resumeBtn, then toggle mute twice via #muteBtn in #hud (#hud is hidden on the title
    // screen, so it is clicked via DOM); labels, localStorage and audio.on flip and stored settings / audio mix are left untouched.
    const e = await withTimeout(
      browser.evaluate(`(async () => {
        ${LIB}
        const out = { closed: false, closeWhy: null, mutePresent: false, why: null };
        const box = document.querySelector('#settings');
        const rb = document.querySelector('#resumeBtn');
        if (!box) out.closeWhy = 'no #settings dialog';
        else if (!rb) out.closeWhy = 'no #resumeBtn';
        else {
          rb.click();
          const until = performance.now() + 2500;
          while (performance.now() < until && !box.hidden) await __sleep(50);
          out.closed = !!box.hidden;
          if (!out.closed) out.closeWhy = '#settings stayed open after clicking #resumeBtn';
        }
        const snap = () => {
          const r = __readStored();
          const s = r.stored && typeof r.stored === 'object' ? { music: r.stored.music, sfx: r.stored.sfx, cries: r.stored.cries } : null;
          const a = __readAudio();
          const live = window.__pokeio && window.__pokeio.audio;
          return { rawSettings: r.raw, stored: s, audioPresent: a.present, mix: a.mix, on: live ? live.on : null, muteKey: localStorage.getItem('pokeio-mute') };
        };
        const btn = document.querySelector('#muteBtn');
        if (!btn) { out.why = 'no #muteBtn'; out.errors = (window.__ssErrs || []).slice(0, 5); return out; }
        out.mutePresent = true;
        out.before = snap();
        out.initialText = btn.textContent.trim();
        btn.click();
        await __sleep(100);
        await __raf2();
        const a1 = window.__pokeio && window.__pokeio.audio;
        out.afterFirst = { text: btn.textContent.trim(), muteKey: localStorage.getItem('pokeio-mute'), audioPresent: !!a1, on: a1 ? a1.on : null };
        btn.click();
        await __sleep(100);
        await __raf2();
        const a2 = window.__pokeio && window.__pokeio.audio;
        out.afterSecond = { text: btn.textContent.trim(), muteKey: localStorage.getItem('pokeio-mute'), audioPresent: !!a2, on: a2 ? a2.on : null };
        out.after = snap();
        out.errors = (window.__ssErrs || []).slice(0, 5);
        return out;
      })()`),
      20000,
      'mute toggle phase',
    );
    assert.equal(e.mutePresent, true, e.why || '#muteBtn missing in #hud (existing mute toggle must be preserved; clicked via DOM, #hud is hidden on the title screen)');
    assert.equal(e.closed, true, `settings dialog did not close: ${e.closeWhy}`);
    assert.equal(e.before.on, true, `window.__pokeio.audio.on=${JSON.stringify(e.before.on)} before first #muteBtn click on a fresh profile (expected true)`);
    assert.ok(e.before.muteKey === null || e.before.muteKey === '0', `localStorage 'pokeio-mute'=${JSON.stringify(e.before.muteKey)} before first #muteBtn click (expected null or '0')`);
    assert.equal(e.initialText, 'SOUND ON', `#muteBtn initial text=${JSON.stringify(e.initialText)} (expected SOUND ON on a fresh profile)`);
    assert.equal(e.afterFirst.text, 'SOUND OFF', `#muteBtn text after first click=${JSON.stringify(e.afterFirst.text)} (expected SOUND OFF)`);
    assert.equal(e.afterFirst.muteKey, '1', `localStorage 'pokeio-mute' after first click=${JSON.stringify(e.afterFirst.muteKey)} (expected '1')`);
    assert.equal(e.afterFirst.on, false, `window.__pokeio.audio.on=${JSON.stringify(e.afterFirst.on)} after first #muteBtn click (expected false)`);
    assert.equal(e.afterSecond.text, 'SOUND ON', `#muteBtn text after second click=${JSON.stringify(e.afterSecond.text)} (expected SOUND ON)`);
    assert.equal(e.afterSecond.muteKey, '0', `localStorage 'pokeio-mute' after second click=${JSON.stringify(e.afterSecond.muteKey)} (expected '0')`);
    assert.equal(e.afterSecond.on, true, `window.__pokeio.audio.on=${JSON.stringify(e.afterSecond.on)} after second #muteBtn click (expected true)`);
    assert.equal(e.before.stored !== null, true, `settings JSON missing before mute toggle; raw=${e.before.rawSettings}`);
    for (const key of ['music', 'sfx', 'cries']) {
      assert.ok(near(e.after.stored?.[key], 0.35, 1e-6), `settings.${key} disturbed by mute toggling: before=${JSON.stringify(e.before.stored)} after=${JSON.stringify(e.after.stored)}`);
      assert.ok(near(e.after.mix?.[key], 0.35, 0.001), `window.__pokeio.audio.mix.${key} disturbed by mute toggling: before=${JSON.stringify(e.before.mix)} after=${JSON.stringify(e.after.mix)}`);
    }
    assert.deepEqual(e.errors, [], `uncaught page errors after reload/mute phase: ${JSON.stringify(e.errors)}`);
    assert.deepEqual([...browser.errors], [], 'CDP Runtime.exceptionThrown after reload/mute phase');
  } finally {
    await closeBrowser();
    server.stop();
  }
});
