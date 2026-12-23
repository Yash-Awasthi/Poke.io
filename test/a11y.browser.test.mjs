// Headless accessibility & motion suite (H1-H5) for the V1 art-direction spec:
// docs/loop/designs/v1-art-direction.md §3 (tokens, focus ring at line 225), §8.3 (phone layout), §9 (a11y, focus,
// motion), §10.1 (headless contract). One ephemeral server + one headless Chrome for the whole file; skips cleanly when
// data/game.json or a Chrome binary is missing (CI has neither). tools/browser.mjs exposes no raw CDP send/emulation,
// so the small CDP client lives here (pattern copied from tools/shots.mjs).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    'C:/Users/Yash/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

function bootServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', QUIET: '1', BOTS: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', d => (out += d));
  const stop = () => {
    if (child.exitCode !== null) return Promise.resolve();
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // already gone
        }
        finish();
      }, 2000);
      child.once('exit', finish);
      try {
        child.stdin.end('quit\n');
      } catch {
        finish();
      }
    });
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

const ERROR_SHIM = `window.__a11yErrors = [];
addEventListener('error', e => { window.__a11yErrors.push(String((e.error && e.error.message) || e.message || 'error')); });
addEventListener('unhandledrejection', e => { window.__a11yErrors.push('rejection: ' + String((e.reason && e.reason.message) || e.reason)); });`;

async function openCdp(chromeBin) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-a11y-'));
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--hide-scrollbars',
      '--mute-audio',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--window-size=1280,800',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await sleep(100);
  if (!fs.existsSync(portFile)) {
    chrome.kill();
    throw new Error('Chrome did not start: no DevToolsActivePort after 15 s');
  }
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((res, rej) => {
    ws.once('open', res);
    ws.once('error', rej);
  });

  let id = 0;
  const pending = new Map();
  const cdpErrors = [];
  let sessionId = null;
  ws.on('message', raw => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params?.exceptionDetails || {};
      cdpErrors.push(`${d.text || 'exception'} ${d.exception?.description || ''}`.trim());
    }
    const p = m.id && pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message));
    else p.res(m.result);
  });
  const send = (method, params = {}, sid) =>
    new Promise((res, rej) => {
      const n = ++id;
      pending.set(n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params, ...(sid ? { sessionId: sid } : {}) }));
    });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: sid } = await send('Target.attachToTarget', { targetId, flatten: true });
  sessionId = sid;
  const page = (method, params = {}) => send(method, params, sessionId);
  await page('Page.enable');
  await page('Runtime.enable');
  await page('Log.enable');
  await page('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_SHIM });
  try {
    await page('Emulation.setFocusEmulationEnabled', { enabled: true });
  } catch {
    // Older Chrome without focus emulation still routes CDP key events to the page.
  }

  const evaluate = async expression => {
    const r = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate failed');
    return r.result.value;
  };

  let navToken = 0;
  async function goto(url) {
    cdpErrors.length = 0;
    const token = ++navToken;
    try {
      await evaluate(`(window.__a11yNavToken = ${token}), true`);
    } catch {
      // about:blank may not be scriptable yet; Page.navigate below still works.
    }
    await page('Page.navigate', { url });
    const loadUntil = Date.now() + 45000;
    for (;;) {
      try {
        const state = await evaluate(`({ ready: document.readyState, marked: window.__a11yNavToken === ${token} })`);
        if (state && state.ready === 'complete' && !state.marked) break;
      } catch {
        // Mid-navigation: the old execution context is going away, try again.
      }
      if (Date.now() > loadUntil) throw new Error(`page did not finish loading within 45 s: ${url}`);
      await sleep(50);
    }
    const bootUntil = Date.now() + 30000;
    for (;;) {
      try {
        if (await evaluate('!!(window.__pokeio && typeof window.__pokeio === "object")')) return;
      } catch {
        // Module still evaluating / context swapped: try again.
      }
      if (Date.now() > bootUntil) throw new Error(`window.__pokeio did not boot within 30 s at ${url}`);
      await sleep(50);
    }
  }

  async function setMedia({ reducedMotion }) {
    await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion }] });
  }

  async function setViewport(width, height, dpr = 1) {
    await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  }

  async function clearStorage(origin) {
    try {
      await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    } catch {
      try {
        await evaluate('localStorage.clear(); sessionStorage.clear(); true');
      } catch {
        // nothing stored yet
      }
    }
  }

  async function key(code, keyName, vk) {
    const base = { key: keyName, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await page('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await page('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  async function close() {
    try {
      await page('Page.close');
    } catch {
      // already gone
    }
    try {
      ws.close();
    } catch {
      // socket already closed
    }
    const exited = new Promise(r => chrome.once('exit', r));
    try {
      chrome.kill();
    } catch {
      // already gone
    }
    await Promise.race([exited, sleep(3000)]);
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      // Windows can still hold the profile for a moment; temp dir cleanup is best-effort.
    }
  }

  return { send, page, evaluate, goto, setMedia, setViewport, clearStorage, key, close, cdpErrors };
}

const chromeBin = findChrome();
const skipReason = !fs.existsSync(DATA) ? 'data/game.json missing; run npm run fetch' : !chromeBin ? 'no Chrome binary found; set CHROME_BIN' : false;

let server = null;
let cdp = null;
let base = '';

before(async () => {
  if (skipReason) return;
  process.env.CHROME_BIN = chromeBin;
  server = await bootServer();
  base = `http://127.0.0.1:${server.port}`;
  try {
    cdp = await openCdp(chromeBin);
  } catch (e) {
    const s = server;
    server = null;
    try {
      await s.stop();
    } catch {}
    throw e;
  }
});

after(async () => {
  if (cdp) {
    const c = cdp;
    cdp = null;
    try {
      await c.close();
    } catch {}
  }
  if (server) {
    const s = server;
    server = null;
    try {
      await s.stop();
    } catch {}
  }
});

async function pageErrors() {
  if (!cdp) return [];
  let shim = [];
  try {
    shim = await cdp.evaluate('Array.isArray(window.__a11yErrors) ? window.__a11yErrors.slice() : []');
  } catch {
    // page mid-navigation
  }
  const all = [...cdp.cdpErrors.map(e => `cdp: ${e}`), ...shim.map(e => `window: ${e}`)];
  return [...new Set(all)];
}

async function waitForValue(expression, ms, what, { interval = 60 } = {}) {
  const until = Date.now() + ms;
  let last;
  for (;;) {
    try {
      last = await cdp.evaluate(expression);
      if (last && (last === true || last.done === true)) return last;
    } catch (e) {
      last = { error: String(e.message || e) };
    }
    if (Date.now() > until) throw new Error(`timed out after ${ms} ms waiting for ${what}; last=${JSON.stringify(last)}`);
    await sleep(interval);
  }
}

// Fresh boot: emulation (viewport + reduced motion) is set BEFORE goto; storage is cleared and optional localStorage
// keys are seeded through a new-document script so they exist before the app module reads them.
async function boot({ reducedMotion = 'no-preference', width = 1280, height = 800, dpr = 1, settings, storage, seedRandom = false } = {}) {
  await cdp.setViewport(width, height, dpr);
  await cdp.setMedia({ reducedMotion });
  await cdp.clearStorage(base);
  const seed = { sp: 'bulbasaur', ...(storage || {}) };
  const parts = [];
  if (seedRandom) parts.push('Math.random = () => 0.5;');
  for (const [k, v] of Object.entries(seed)) parts.push(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(String(v))});`);
  if (settings !== undefined) parts.push(`localStorage.setItem('settings', ${JSON.stringify(JSON.stringify(settings))});`);
  const { identifier } = await cdp.page('Page.addScriptToEvaluateOnNewDocument', { source: `try { ${parts.join(' ')} } catch (e) {}` });
  try {
    await cdp.goto(base + '/');
  } finally {
    try {
      await cdp.page('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    } catch {}
  }
}

// Reload keeping localStorage; emulation is still applied before the navigation.
async function reload({ reducedMotion } = {}) {
  if (reducedMotion) await cdp.setMedia({ reducedMotion });
  await cdp.goto(base + '/');
}

test('H1 reduced-motion boot: emulated reduce sets dataset/__pokeio motion, boots offline past 30 frames, zero page errors', { skip: skipReason || false }, async () => {
  await boot({ reducedMotion: 'reduce', width: 1280, height: 800, dpr: 1 });
  const start = await cdp.evaluate(`(() => {
    const sb = document.querySelector('#setMotion');
    const p = window.__pokeio || null;
    return {
      mm: matchMedia('(prefers-reduced-motion: reduce)').matches,
      dataset: document.documentElement.dataset.motion ?? null,
      pokeioMotion: p ? ('motion' in p ? p.motion : '<missing>') : '<no __pokeio>',
      setMotionExists: !!sb,
      setMotionChecked: sb ? sb.checked : '<missing #setMotion>',
    };
  })()`);
  const fails = [];
  if (start.mm !== true) fails.push(`matchMedia('(prefers-reduced-motion: reduce)').matches should be true under emulated reduce, got ${JSON.stringify(start.mm)}`);
  if (start.dataset !== 'reduce')
    fails.push(
      `document.documentElement.dataset.motion should be 'reduce' on the start screen under emulated reduce, got ${JSON.stringify(start.dataset)} (applySettings/boot must set dataset.motion, spec §3.5/§9)`,
    );
  if (start.pokeioMotion !== true) fails.push(`window.__pokeio.motion should be true under emulated reduce, got ${JSON.stringify(start.pokeioMotion)} (spec §8.4/§9: additive __pokeio.motion hook)`);
  if (!start.setMotionExists) fails.push('#setMotion checkbox missing from DOM');
  else if (start.setMotionChecked !== true)
    fails.push(
      `#setMotion.checked should be true on the start screen after boot under emulated reduce, got ${JSON.stringify(start.setMotionChecked)} (the settings checkbox must reflect the effective saved/boot setting before the panel is opened, not only after toggleSettings)`,
    );

  await cdp.evaluate("document.querySelector('#offlineBtn').click(), true");
  const play = await waitForValue(
    `(() => {
      const s = window.__pokeio || {};
      const hud = document.querySelector('#hud');
      const dcd = document.querySelector('#dodgeCd');
      return {
        done: (s.frames || 0) > 30,
        frames: s.frames ?? -1,
        playableMs: s.playableMs ?? null,
        sprites: s.sprites ?? 0,
        hudHidden: hud ? hud.hidden : null,
        dodgeCd: !!dcd && dcd.style.height !== '',
        dataset: document.documentElement.dataset.motion ?? null,
        motion: 'motion' in s ? s.motion : '<missing>',
      };
    })()`,
    12000,
    'offline game to advance past 30 frames under emulated reduced motion',
  );
  if (play.hudHidden !== false) fails.push(`#hud.hidden should be false in play, got ${JSON.stringify(play.hudHidden)}`);
  if (play.playableMs == null) fails.push('window.__pokeio.playableMs should be non-null in play, got null');
  if (!(play.sprites > 0)) fails.push(`window.__pokeio.sprites should be > 0 in play, got ${play.sprites}`);
  if (!(play.frames > 30)) fails.push(`window.__pokeio.frames should be > 30, got ${play.frames}`);
  if (play.dodgeCd !== true) fails.push('#dodgeCd missing or has empty inline height (cooldown bar contract broken)');
  if (play.dataset !== 'reduce') fails.push(`dataset.motion should still be 'reduce' in play, got ${JSON.stringify(play.dataset)}`);
  if (play.motion !== true) fails.push(`window.__pokeio.motion should be true in play, got ${JSON.stringify(play.motion)}`);
  const errs = await pageErrors();
  if (errs.length) fails.push(`page errors under reduced motion: ${errs.join(' | ')}`);
  assert.deepEqual(fails, [], fails.join('\n'));
});

test('H2 in-app motion toggle persists, data-motion survives reload, OS change respects motionUser and nextMotion', { skip: skipReason || false }, async () => {
  const fails = [];
  const errs = [];
  const readSettings = `(() => { try { return JSON.parse(localStorage.getItem('settings') || 'null'); } catch (e) { return { parseError: String(e) }; } })()`;

  // Scenario 1: no-preference OS, user toggles reduced motion ON in the menu settings panel.
  await boot({ reducedMotion: 'no-preference' });
  const s1boot = await cdp.evaluate(
    "(() => { const p = window.__pokeio || null; return { dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>' }; })()",
  );
  if (s1boot.dataset !== 'full') fails.push(`[S1] dataset.motion with no-preference OS and no saved motion should be 'full', got ${JSON.stringify(s1boot.dataset)}`);
  await cdp.evaluate("document.querySelector('#menuSettingsBtn').click(), true");
  await sleep(100);
  const s1open = await cdp.evaluate("({ hidden: document.querySelector('#settings').hidden, checked: document.querySelector('#setMotion').checked })");
  if (s1open.hidden !== false) fails.push(`[S1] #settings.hidden should be false after clicking #menuSettingsBtn, got ${JSON.stringify(s1open.hidden)}`);
  await cdp.evaluate("document.querySelector('#setMotion').click(), true");
  await sleep(80);
  const s1tog = await cdp.evaluate(
    "(() => { const p = window.__pokeio || null; return { dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>', checked: document.querySelector('#setMotion').checked }; })()",
  );
  if (s1tog.dataset !== 'reduce') fails.push(`[S1] dataset.motion after toggling #setMotion ON should be 'reduce', got ${JSON.stringify(s1tog.dataset)}`);
  if (s1tog.motion !== true) fails.push(`[S1] window.__pokeio.motion after toggling #setMotion ON should be true, got ${JSON.stringify(s1tog.motion)}`);
  const st1 = await cdp.evaluate(readSettings);
  if (!st1 || typeof st1 !== 'object') fails.push(`[S1] localStorage.settings missing/invalid after toggle: ${JSON.stringify(st1)}`);
  else {
    if (st1.motion !== true) fails.push(`[S1] stored settings.motion should be true after toggling ON, got ${JSON.stringify(st1.motion)}`);
    if (st1.motionUser !== true)
      fails.push(`[S1] stored settings.motionUser should be true after a user toggle, got ${JSON.stringify(st1.motionUser)} (spec §9: add motionUser:true only when the user toggles the checkbox)`);
    for (const k of ['music', 'sfx', 'particles', 'shake', 'names', 'quiet']) {
      if (!Object.prototype.hasOwnProperty.call(st1, k)) fails.push(`[S1] stored settings lost existing key '${k}': ${JSON.stringify(st1)}`);
    }
  }
  errs.push(...(await pageErrors()));

  // Persisted {motion:true, motionUser:true} must survive a reload under a no-preference OS.
  await reload({ reducedMotion: 'no-preference' });
  const s1reload = await cdp.evaluate(
    "(() => { const p = window.__pokeio || null; return { dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>' }; })()",
  );
  if (s1reload.dataset !== 'reduce') fails.push(`[S1 reload] dataset.motion should stay 'reduce' after reload with saved motion:true + motionUser:true, got ${JSON.stringify(s1reload.dataset)}`);
  if (s1reload.motion !== true) fails.push(`[S1 reload] window.__pokeio.motion should be true after reload, got ${JSON.stringify(s1reload.motion)}`);
  await cdp.evaluate("document.querySelector('#menuSettingsBtn').click(), true");
  await sleep(100);
  const s1reopen = await cdp.evaluate("({ hidden: document.querySelector('#settings').hidden, checked: document.querySelector('#setMotion').checked })");
  if (s1reopen.hidden !== false) fails.push(`[S1 reload] #settings.hidden should be false after clicking #menuSettingsBtn, got ${JSON.stringify(s1reopen.hidden)}`);
  if (s1reopen.checked !== true) fails.push(`[S1 reload] #setMotion.checked should be true when reopened with saved motion:true, got ${JSON.stringify(s1reopen.checked)}`);
  errs.push(...(await pageErrors()));

  // Scenario 2: with motionUser:true persisted, an OS change to no-preference must NOT override the user choice.
  await cdp.setMedia({ reducedMotion: 'reduce' });
  await sleep(150);
  await cdp.setMedia({ reducedMotion: 'no-preference' });
  await sleep(300);
  const s2 = await cdp.evaluate(`(() => {
    const p = window.__pokeio || null;
    return { dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>', settings: ${readSettings} };
  })()`);
  if (s2.dataset !== 'reduce')
    fails.push(`[S2] user override must win over OS change to no-preference: dataset.motion should stay 'reduce', got ${JSON.stringify(s2.dataset)} (stored settings=${JSON.stringify(s2.settings)})`);
  if (s2.motion !== true) fails.push(`[S2] window.__pokeio.motion should stay true after OS flip to no-preference with motionUser:true, got ${JSON.stringify(s2.motion)}`);
  errs.push(...(await pageErrors()));

  // Scenario 3: stored settings with no motion key and no motionUser override -> an OS change to reduce applies
  // via nextMotion/change listener, persists, and syncs the open settings checkbox. (Per spec §9 a stored motion
  // boolean without motionUser counts as a legacy user override, so "no override" means no stored motion key.)
  await boot({ reducedMotion: 'no-preference', settings: { music: 1, sfx: 1, particles: 'high', shake: true, names: true, quiet: false } });
  const s3a = await cdp.evaluate('document.documentElement.dataset.motion ?? null');
  if (s3a !== 'full') fails.push(`[S3] dataset.motion with no stored motion override and no-preference OS should be 'full', got ${JSON.stringify(s3a)}`);
  await cdp.evaluate("document.querySelector('#menuSettingsBtn')?.click(), true");
  await sleep(120);
  const s3open = await cdp.evaluate("document.querySelector('#settings').hidden");
  if (s3open !== false) fails.push(`[S3] could not open #settings via #menuSettingsBtn before the OS flip (hidden=${JSON.stringify(s3open)})`);
  await cdp.setMedia({ reducedMotion: 'reduce' });
  const s3expr = `(() => {
    const d = document.documentElement.dataset.motion ?? null;
    const p = window.__pokeio || null;
    const sb = document.querySelector('#setMotion');
    return { dataset: d, motion: p && 'motion' in p ? p.motion : '<missing>', checked: sb ? sb.checked : null, settings: ${readSettings}, mm: matchMedia('(prefers-reduced-motion: reduce)').matches };
  })()`;
  let s3flip;
  try {
    s3flip = await waitForValue(
      `(() => { const s = ${s3expr}; s.done = s.dataset === 'reduce'; return s; })()`,
      2500,
      'dataset.motion to become reduce after the OS emulation flips to reduce without a motionUser override',
      { interval: 80 },
    );
  } catch (e) {
    fails.push(`[S3] ${e.message}`);
    s3flip = await cdp.evaluate(s3expr);
  }
  if (s3flip.mm !== true) fails.push(`[S3] matchMedia reduce should match after setMedia reduce, got ${JSON.stringify(s3flip.mm)}`);
  if (s3flip.dataset !== 'reduce')
    fails.push(`[S3] dataset.motion should become 'reduce' when the OS flips to reduce with no motionUser override (matchMedia change listener + nextMotion), got ${JSON.stringify(s3flip.dataset)}`);
  if (s3flip.motion !== true) fails.push(`[S3] window.__pokeio.motion should be true after OS flip to reduce, got ${JSON.stringify(s3flip.motion)}`);
  if (!s3flip.settings || s3flip.settings.motion !== true) fails.push(`[S3] stored settings.motion should be updated to true when the OS flip applies, got ${JSON.stringify(s3flip.settings)}`);
  if (s3flip.checked !== true) fails.push(`[S3] #setMotion.checked should sync to true while #settings is open when the OS flip applies, got ${JSON.stringify(s3flip.checked)}`);
  errs.push(...(await pageErrors()));

  // Scenario 4: legacy {motion:true} with no motionUser is honoured at boot and migrates to user-overridden, so later
  // OS changes cannot flip it back.
  await boot({ reducedMotion: 'no-preference', settings: { motion: true } });
  const s4a = await cdp.evaluate(
    "(() => { const p = window.__pokeio || null; return { dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>' }; })()",
  );
  if (s4a.dataset !== 'reduce')
    fails.push(
      `[S4] legacy stored {motion:true} without motionUser must be honoured: dataset.motion should be 'reduce' under a no-preference OS, got ${JSON.stringify(s4a.dataset)} (stored settings=${JSON.stringify(await cdp.evaluate(readSettings))})`,
    );
  if (s4a.motion !== true) fails.push(`[S4] window.__pokeio.motion should be true for legacy stored motion:true, got ${JSON.stringify(s4a.motion)}`);
  await cdp.setMedia({ reducedMotion: 'reduce' });
  await sleep(300);
  const s4b = await cdp.evaluate('document.documentElement.dataset.motion ?? null');
  if (s4b !== 'reduce') fails.push(`[S4] dataset.motion should stay 'reduce' after OS -> reduce, got ${JSON.stringify(s4b)}`);
  await cdp.setMedia({ reducedMotion: 'no-preference' });
  await sleep(300);
  const s4c = await cdp.evaluate(
    `(() => { const p = window.__pokeio || null; return { dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>', settings: ${readSettings} }; })()`,
  );
  if (s4c.dataset !== 'reduce')
    fails.push(
      `[S4] migrated legacy {motion:true} must stay user-overridden: dataset.motion should stay 'reduce' after OS -> no-preference, got ${JSON.stringify(s4c.dataset)} (stored settings=${JSON.stringify(s4c.settings)})`,
    );
  if (s4c.motion !== true) fails.push(`[S4] window.__pokeio.motion should stay true for migrated legacy motion:true, got ${JSON.stringify(s4c.motion)}`);
  errs.push(...(await pageErrors()));

  if (errs.length) fails.push(`page errors across H2 scenarios: ${[...new Set(errs)].join(' | ')}`);
  assert.deepEqual(fails, [], fails.join('\n'));
});

test('H3 reduced-motion telemetry: shakePeak and flashFrames stay zero over 60+ frames', { skip: skipReason || false }, async () => {
  await boot({ reducedMotion: 'reduce', width: 1280, height: 800, dpr: 1 });
  const startFrames = await cdp.evaluate('(window.__pokeio && window.__pokeio.frames) || 0');
  await cdp.evaluate("document.querySelector('#offlineBtn').click(), true");
  const target = startFrames + 60;
  await waitForValue(`({ done: ((window.__pokeio && window.__pokeio.frames) || 0) >= ${target} })`, 12000, `offline game to reach ${target} frames under emulated reduced motion`);
  await cdp.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
  const s = await cdp.evaluate(`(() => {
    const p = window.__pokeio || {};
    return {
      frames: p.frames ?? -1,
      motion: 'motion' in p ? p.motion : '<missing>',
      shakePeak: 'shakePeak' in p ? p.shakePeak : '<missing>',
      flashFrames: 'flashFrames' in p ? p.flashFrames : '<missing>',
      typeofShake: typeof p.shakePeak,
      typeofFlash: typeof p.flashFrames,
    };
  })()`);
  const fails = [];
  if (s.typeofShake !== 'number' || s.typeofFlash !== 'number')
    fails.push(
      `numeric FX telemetry \`shakePeak\`/\`flashFrames\` missing from window.__pokeio — required by spec §8.4/§9 (got shakePeak=${JSON.stringify(s.shakePeak)} [${s.typeofShake}], flashFrames=${JSON.stringify(s.flashFrames)} [${s.typeofFlash}], frames=${s.frames})`,
    );
  else {
    if (s.shakePeak !== 0) fails.push(`window.__pokeio.shakePeak should be 0 over ${s.frames} frames under reduced motion, got ${JSON.stringify(s.shakePeak)}`);
    if (s.flashFrames !== 0) fails.push(`window.__pokeio.flashFrames should be 0 over ${s.frames} frames under reduced motion, got ${JSON.stringify(s.flashFrames)}`);
  }
  if (s.motion !== true) fails.push(`window.__pokeio.motion should be true under reduced motion, got ${JSON.stringify(s.motion)}`);
  if (!(s.frames >= target)) fails.push(`expected at least ${target} frames under reduced motion, got ${s.frames}`);
  const errs = await pageErrors();
  if (errs.length) fails.push(`page errors during H3: ${errs.join(' | ')}`);
  assert.deepEqual(fails, [], fails.join('\n'));
});

test('H4a desktop DOM semantics, keyboard, focus ring and computed contrast', { skip: skipReason || false }, async () => {
  await boot({ reducedMotion: 'no-preference', width: 1280, height: 800, dpr: 1 });
  await cdp.evaluate("document.querySelector('#offlineBtn').click(), true");
  await waitForValue('({ done: ((window.__pokeio && window.__pokeio.frames) || 0) > 15 })', 12000, 'offline game to advance past 15 frames on desktop');
  await sleep(350);
  const fails = [];

  // --- DOM semantics: duplicate ids, lang, zoom, accessible names, img alt, canvas labels, overlay dialog roles.
  const dom = await cdp.evaluate(`(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id).filter(Boolean);
    const seen = new Set(), dups = new Set();
    for (const id of ids) { if (seen.has(id)) dups.add(id); seen.add(id); }
    const positiveTabindex = [...document.querySelectorAll('[tabindex]')].filter(e => Number(e.getAttribute('tabindex')) > 0).map(e => (e.id || e.tagName) + '=' + e.getAttribute('tabindex'));
    const meta = document.querySelector('meta[name="viewport"]');
    const viewport = meta ? meta.getAttribute('content') || '' : '';
    const imgsNoAlt = [...document.images].filter(i => !i.hasAttribute('alt')).map(i => ({ src: i.getAttribute('src') || '', cls: typeof i.className === 'string' ? i.className : '' }));
    const vis = el => el.getClientRects().length > 0 && !el.closest('[hidden]');
    const nameOf = el => {
      const aria = (el.getAttribute('aria-label') || '').trim();
      if (aria) return aria;
      const lb = (el.getAttribute('aria-labelledby') || '').trim();
      if (lb) {
        const t = lb.split(/\\s+/).map(id => { const n = document.getElementById(id); return n ? (n.textContent || '').trim() : ''; }).filter(Boolean).join(' ').trim();
        if (t) return t;
      }
      if (el.id) {
        const ls = [...document.querySelectorAll('label[for]')].filter(l => l.htmlFor === el.id).map(l => (l.textContent || '').trim()).filter(Boolean);
        if (ls.length) return ls.join(' ');
      }
      const cl = el.closest('label');
      if (cl && (cl.textContent || '').trim()) return cl.textContent.trim();
      const title = (el.getAttribute('title') || '').trim();
      if (title) return title;
      if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.getAttribute('type') || '') && (el.value || '').trim()) return el.value.trim();
      const txt = (el.textContent || '').trim();
      if (txt) return txt;
      const img = el.querySelector('img[alt]');
      if (img && (img.getAttribute('alt') || '').trim()) return img.getAttribute('alt').trim();
      return '';
    };
    const controls = [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea')].filter(vis);
    const unnamed = controls.filter(el => !nameOf(el)).map(el => ({ id: el.id || '', cls: typeof el.className === 'string' ? el.className : '', html: el.outerHTML.slice(0, 170) }));
    const canvasInfo = id => {
      const el = document.getElementById(id);
      if (!el) return { id, missing: true };
      const lb = (el.getAttribute('aria-labelledby') || '').trim();
      const lbText = lb ? lb.split(/\\s+/).map(x => { const n = document.getElementById(x); return n ? (n.textContent || '').trim() : ''; }).filter(Boolean).join(' ') : '';
      return { id, role: el.getAttribute('role'), ariaLabel: (el.getAttribute('aria-label') || '').trim(), ariaHidden: el.getAttribute('aria-hidden'), labelledbyText: lbText.trim() };
    };
    const canvases = ['game', 'mini', 'worldCanvas'].map(canvasInfo);
    const overlays = ['settings', 'death', 'dex', 'journey', 'worldMap', 'learn'].map(id => {
      const el = document.getElementById(id);
      if (!el) return { id, missing: true };
      const lb = (el.getAttribute('aria-labelledby') || '').trim();
      const lbTargets = lb ? lb.split(/\\s+/) : [];
      const lbText = lbTargets.map(x => { const n = document.getElementById(x); return n ? (n.textContent || '').trim() : ''; }).filter(Boolean).join(' ');
      const lbMissing = lbTargets.filter(x => !document.getElementById(x));
      const ariaLabel = (el.getAttribute('aria-label') || '').trim();
      return { id, role: el.getAttribute('role'), ariaModal: el.getAttribute('aria-modal'), labelledby: lb, labelledbyText: lbText.trim(), lbMissing, ariaLabel, hasNameRef: !!(lb || ariaLabel), hidden: !!el.hidden };
    });
    return { dupIds: [...dups], positiveTabindex, lang: document.documentElement.lang || '', viewport, imgsNoAlt, controls: controls.length, unnamed, canvases, overlays };
  })()`);

  if (dom.dupIds.length) fails.push(`duplicate ids in DOM: ${dom.dupIds.join(', ')}`);
  if (dom.positiveTabindex.length) fails.push(`positive tabindex found (breaks natural focus order): ${dom.positiveTabindex.join(', ')}`);
  if (!dom.lang.trim()) fails.push('document.documentElement.lang is empty (must be a non-empty language tag, e.g. "en")');
  if (!dom.viewport) fails.push('meta[name=viewport] missing');
  else {
    if (/maximum-scale/i.test(dom.viewport)) fails.push(`viewport blocks zoom (spec §9): maximum-scale present in "${dom.viewport}"`);
    if (/user-scalable\s*=\s*(no|0)\b/i.test(dom.viewport)) fails.push(`viewport blocks zoom (spec §9): user-scalable disabled in "${dom.viewport}"`);
  }
  if (dom.imgsNoAlt.length) fails.push(`img elements missing an alt attribute (every generated img must set alt, spec §9): ${JSON.stringify(dom.imgsNoAlt)}`);
  if (dom.unnamed.length)
    fails.push(`visible controls without an accessible name (${dom.unnamed.length}/${dom.controls}): ${dom.unnamed.map(u => `[${u.id || u.cls || 'no-id'}] ${u.html}`).join(' | ')}`);

  const canvasLabeled = c => !!(c && !c.missing && c.role === 'img' && (c.ariaLabel || c.labelledbyText));
  const canvasHidden = c => !!(c && !c.missing && String(c.ariaHidden || '').toLowerCase() === 'true');
  const [gameC, miniC, worldC] = dom.canvases;
  if (!canvasLabeled(gameC)) fails.push(`#game must have role="img" and a non-empty aria-label (or aria-labelledby text), spec §9; got ${JSON.stringify(gameC)}`);
  for (const c of [miniC, worldC]) {
    if (!canvasHidden(c) && !canvasLabeled(c)) fails.push(`#${c.id} must be aria-hidden="true" or role="img" with an accessible name, spec §9; got ${JSON.stringify(c)}`);
  }
  for (const o of dom.overlays) {
    if (o.missing) {
      fails.push(`overlay #${o.id} missing from DOM`);
      continue;
    }
    const bad = [];
    if (o.role !== 'dialog') bad.push(`role=${JSON.stringify(o.role)} (want "dialog")`);
    if (o.ariaModal !== 'true') bad.push(`aria-modal=${JSON.stringify(o.ariaModal)} (want "true")`);
    if (!o.hasNameRef) bad.push(`no aria-labelledby/aria-label name reference (spec §9)`);
    // Closed overlays may fill their heading only when opening (#dexHead/#journeyHead/#deathMsg are filled by
    // main.js before display; #learn creates #learnTitle when it opens, verified in test/a11y.test.mjs).
    // All other label targets must exist at rest.
    if (o.labelledby && !o.ariaLabel) {
      const allowDynamic = o.id === 'learn' || o.id === 'death';
      const missingTargets = allowDynamic ? o.lbMissing.filter(x => x !== 'learnTitle') : o.lbMissing;
      if (missingTargets.length) bad.push(`aria-labelledby=${JSON.stringify(o.labelledby)} references missing id(s): ${missingTargets.join(', ')}`);
    }
    if (bad.length) fails.push(`overlay #${o.id} dialog semantics (spec §9): ${bad.join('; ')}`);
  }
  // Every overlay that can be opened from the UI must expose a non-empty accessible name while open.
  const openNames = await cdp.evaluate(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const nameOf = el => {
      const lb = (el.getAttribute('aria-labelledby') || '').trim();
      const lbText = lb ? lb.split(/\\s+/).map(x => { const n = document.getElementById(x); return n ? (n.textContent || '').trim() : ''; }).filter(Boolean).join(' ') : '';
      return (lbText || (el.getAttribute('aria-label') || '')).trim();
    };
    const out = {};
    const check = async (id, openSel, closeSel) => {
      const openEl = document.querySelector(openSel);
      const box = document.getElementById(id);
      if (!openEl || !box) { out[id] = { error: (openSel || 'opener') + ' or #' + id + ' missing' }; return; }
      openEl.click();
      await wait(80);
      out[id] = { hidden: box.hidden, name: nameOf(box) };
      if (closeSel) { const c = document.querySelector(closeSel); if (c) c.click(); }
      else openEl.click();
      await wait(60);
    };
    await check('settings', '#settingsBtn', '#resumeBtn');
    await check('dex', '#dexBtn', '#dexClose');
    await check('journey', '#journeyBtn2', '#journeyClose');
    await check('worldMap', '#mapBtn', null);
    return out;
  })()`);
  for (const id of ['settings', 'dex', 'journey', 'worldMap']) {
    const o = openNames[id];
    if (!o || o.error) fails.push(`opened overlay #${id} check failed: ${JSON.stringify(o)}`);
    else {
      if (o.hidden !== false) fails.push(`overlay #${id} did not open via its UI button (hidden=${JSON.stringify(o.hidden)}); cannot verify accessible name`);
      if (!o.name) fails.push(`open overlay #${id} has an empty accessible name (aria-labelledby target not filled, no aria-label); spec §9 dialog name`);
    }
  }

  // --- Overlay focus moves into the dialog on open and returns to the opener on close.
  const focusMsg = 'overlay focus must move into dialog on open and return to opener on close (spec §9)';
  await cdp.evaluate("(() => { const b = document.querySelector('#settingsBtn'); b.focus(); b.click(); return true; })()");
  await sleep(120);
  const openF = await cdp.evaluate(`(() => {
    const p = document.querySelector('#settings');
    const ae = document.activeElement;
    return { hidden: p.hidden, activeId: ae ? ae.id || '' : '', activeTag: ae ? ae.tagName : '', inside: !!(ae && (p === ae || p.contains(ae))) };
  })()`);
  if (openF.hidden !== false) fails.push(`#settings did not open on #settingsBtn click (hidden=${JSON.stringify(openF.hidden)})`);
  if (openF.hidden === false && !openF.inside) fails.push(`focus did not move into #settings on open (activeElement=${openF.activeTag}#${openF.activeId}); ${focusMsg}`);
  await cdp.evaluate("document.querySelector('#resumeBtn').click(), true");
  await sleep(120);
  const closeF = await cdp.evaluate(`(() => {
    const p = document.querySelector('#settings');
    const ae = document.activeElement;
    return { hidden: p.hidden, activeId: ae ? ae.id || '' : '', activeTag: ae ? ae.tagName : '', isOpener: ae === document.querySelector('#settingsBtn') };
  })()`);
  if (closeF.hidden !== true) fails.push(`#settings did not close on #resumeBtn click (hidden=${JSON.stringify(closeF.hidden)})`);
  else if (!closeF.isOpener) fails.push(`focus was not restored to opener #settingsBtn on close (activeElement=${closeF.activeTag}#${closeF.activeId}); ${focusMsg}`);

  // --- Tab is not hijacked (info stays on I), moves focus, and the new activeElement shows the double focus ring.
  await cdp.evaluate("(() => { const info = document.querySelector('#info'); info.hidden = true; document.querySelector('#settingsBtn').focus(); return true; })()");
  await cdp.key('Tab', 'Tab', 9);
  await sleep(120);
  const afterTab = await cdp.evaluate(`(() => {
    const info = document.querySelector('#info');
    const ae = document.activeElement;
    const cs = ae ? getComputedStyle(ae) : null;
    const rootCS = getComputedStyle(document.documentElement);
    const token = (rootCS.getPropertyValue('--pk-focus') || '').trim();
    let expectedFocus = 'rgb(248, 208, 48)';
    let tokenValid = false;
    if (/^#[0-9a-f]{6}$/i.test(token)) {
      tokenValid = true;
      const n = parseInt(token.slice(1), 16);
      expectedFocus = 'rgb(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')';
    } else if (/^#[0-9a-f]{3}$/i.test(token)) {
      tokenValid = true;
      const h = token.slice(1).split('').map(c => c + c).join('');
      const n = parseInt(h, 16);
      expectedFocus = 'rgb(' + ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')';
    } else if (/^rgb\\(/i.test(token)) {
      tokenValid = true;
      expectedFocus = token;
    }
    return {
      infoHidden: info.hidden,
      active: { tag: ae ? ae.tagName : '', id: ae ? ae.id || '' : '', cls: ae && typeof ae.className === 'string' ? ae.className : '', isSettingsBtn: ae === document.querySelector('#settingsBtn') },
      ring: cs ? { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor, outlineOffset: cs.outlineOffset, boxShadow: cs.boxShadow } : null,
      token,
      tokenValid,
      expectedFocus,
    };
  })()`);
  if (afterTab.infoHidden !== true) fails.push(`Tab still hijacked; info must stay on I (pressing Tab toggled #info.hidden to ${JSON.stringify(afterTab.infoHidden)})`);
  if (!afterTab.active || afterTab.active.isSettingsBtn)
    fails.push(`Tab did not move focus off #settingsBtn (activeElement=${JSON.stringify(afterTab.active)}); the keydown handler still preventDefaults Tab or focus cannot advance`);
  const ring = afterTab.ring;
  if (!ring) fails.push('no activeElement to inspect the focus ring on');
  else {
    const ringProblems = [];
    if (!afterTab.tokenValid) ringProblems.push(`--pk-focus token missing/unparseable on :root (got ${JSON.stringify(afterTab.token)}, want #f8d030)`);
    if (ring.outlineStyle !== 'solid') ringProblems.push(`outline-style=${JSON.stringify(ring.outlineStyle)} (want "solid")`);
    if (!(parseFloat(ring.outlineWidth) >= 2)) ringProblems.push(`outline-width=${JSON.stringify(ring.outlineWidth)} (want >= 2px)`);
    if (ring.outlineColor !== afterTab.expectedFocus) ringProblems.push(`outline-color=${JSON.stringify(ring.outlineColor)} (want ${afterTab.expectedFocus} from --pk-focus)`);
    if (!(parseFloat(ring.outlineOffset) >= 2)) ringProblems.push(`outline-offset=${JSON.stringify(ring.outlineOffset)} (want >= 2px)`);
    if (!ring.boxShadow || ring.boxShadow === 'none' || !ring.boxShadow.includes('rgb(43, 35, 56)'))
      ringProblems.push(`box-shadow=${JSON.stringify(ring.boxShadow)} (want ink inner ring rgb(43, 35, 56) from --pk-ink)`);
    if (ringProblems.length)
      fails.push(
        `:focus-visible ring on activeElement (${afterTab.active.tag}#${afterTab.active.id}.${afterTab.active.cls}) fails the double-ring contract (2px solid var(--pk-focus) outline, 2px offset, ink inner box-shadow; spec §3.5/§9): ${ringProblems.join('; ')}`,
      );
  }

  // --- Computed-style contrast for the HUD/menu selector list (>= 4.5:1).
  try {
    await waitForValue("({ done: !!document.querySelector('#lbList li') })", 3000, 'leaderboard rows #lbList li to populate for the mine-row contrast check', { interval: 100 });
  } catch (e) {
    fails.push(`leaderboard did not populate: ${e.message}`);
  }
  const contrast = await cdp.evaluate(`(() => {
    const parse = s => {
      const m = /rgba?\\(([^)]+)\\)/i.exec(String(s || '').trim());
      if (!m) return null;
      const p = m[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
      if (p.length < 3 || p.some(n => !Number.isFinite(n))) return null;
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const over = (src, dst) => ({ r: src.a * src.r + (1 - src.a) * dst.r, g: src.a * src.g + (1 - src.a) * dst.g, b: src.a * src.b + (1 - src.a) * dst.b, a: 1 });
    const lum = c => {
      const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const cr = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const fmt = c => 'rgb(' + Math.round(c.r) + ', ' + Math.round(c.g) + ', ' + Math.round(c.b) + ')';
    const bgOf = el => {
      const chain = [];
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) chain.push(n);
      chain.reverse();
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (const n of chain) {
        const c = parse(getComputedStyle(n).backgroundColor);
        if (c && c.a > 0) bg = over(c, bg);
      }
      return bg;
    };
    const measure = (el, label) => {
      const cs = getComputedStyle(el);
      const fgRaw = parse(cs.color) || { r: 0, g: 0, b: 0, a: 1 };
      const bg = bgOf(el);
      const fg = fgRaw.a < 1 ? over(fgRaw, bg) : fgRaw;
      return { selector: label, ratio: Math.round(cr(fg, bg) * 100) / 100, color: fmt(fg), bg: fmt(bg) };
    };
    const out = [];
    for (const sel of ['#meName', '#hpText', '#where', '.hpbar b', '#moves .move', '#ups .up', '#tools button', '#dodgeBtn', '.btn.primary', '.btn.br']) {
      const els = [...document.querySelectorAll(sel)];
      if (!els.length) { out.push({ selector: sel, missing: true, ratio: null }); continue; }
      els.forEach((el, i) => out.push(measure(el, els.length > 1 ? sel + '[' + i + ']' : sel)));
    }
    const mine = document.querySelector('#lb li.mine');
    if (mine) out.push(measure(mine, '#lb li.mine'));
    else {
      const first = document.querySelector('#lbList li');
      if (first) {
        first.classList.add('mine');
        out.push(measure(first, '#lb li.mine(temporary)'));
        first.classList.remove('mine');
      } else out.push({ selector: '#lb li.mine', missing: true, ratio: null });
    }
    const feed = document.querySelector('#feed');
    if (feed) {
      const d = document.createElement('div');
      d.textContent = 'test';
      feed.append(d);
      out.push(measure(d, '#feed div(temporary)'));
      d.remove();
    } else out.push({ selector: '#feed div', missing: true, ratio: null });
    const prompt = document.querySelector('#prompt');
    if (prompt) {
      const prevH = prompt.hidden, prevT = prompt.textContent;
      prompt.hidden = false; prompt.textContent = 'test';
      out.push(measure(prompt, '#prompt'));
      prompt.hidden = prevH; prompt.textContent = prevT;
    } else out.push({ selector: '#prompt', missing: true, ratio: null });
    const toast = document.querySelector('#toast');
    if (toast) {
      const prevH = toast.hidden, prevT = toast.textContent;
      toast.hidden = false; toast.textContent = 'test';
      out.push(measure(toast, '#toast'));
      toast.hidden = prevH; toast.textContent = prevT;
    } else out.push({ selector: '#toast', missing: true, ratio: null });
    return out;
  })()`);
  const missing = contrast.filter(c => c.missing);
  const low = contrast.filter(c => typeof c.ratio === 'number' && c.ratio < 4.5);
  if (missing.length) fails.push(`contrast selectors missing from DOM: ${missing.map(c => c.selector).join(', ')}`);
  if (low.length)
    fails.push(
      `computed contrast below 4.5:1 (spec §9; ${low.length}/${contrast.length - missing.length} measured): ${low.map(c => `${c.selector} ratio=${c.ratio} fg=${c.color} bg=${c.bg}`).join('; ')}`,
    );
  const measuredCount = prefix => contrast.filter(c => c.selector.startsWith(prefix) && typeof c.ratio === 'number').length;
  if (measuredCount('#moves .move') !== 4) fails.push(`expected 4 #moves .move buttons measured for contrast, got ${measuredCount('#moves .move')}`);
  if (measuredCount('#ups .up') !== 6) fails.push(`expected 6 #ups .up buttons measured for contrast, got ${measuredCount('#ups .up')}`);

  const errs = await pageErrors();
  if (errs.length) fails.push(`page errors during H4a: ${errs.join(' | ')}`);
  assert.deepEqual(fails, [], fails.join('\n'));
});

test('H4b phone 360x640 touch targets >= 44 px and no persistent HUD overlaps', { skip: skipReason || false }, async () => {
  const fails = [];
  await boot({ reducedMotion: 'no-preference', width: 360, height: 640, dpr: 1 });
  try {
    await cdp.evaluate("document.querySelector('#offlineBtn').click(), true");
    await waitForValue('({ done: ((window.__pokeio && window.__pokeio.frames) || 0) > 15 })', 12000, 'offline game to advance past 15 frames at 360x640');
    await sleep(350);

    const targets = await cdp.evaluate(`(() => {
      const vis = el => el.getClientRects().length > 0 && !el.closest('[hidden]');
      const rows = [];
      const add = (sel, label) => {
        const els = [...document.querySelectorAll(sel)];
        let visibleCount = 0;
        els.forEach((el, i) => {
          const r = el.getBoundingClientRect();
          const visible = vis(el);
          if (visible) visibleCount++;
          rows.push({
            selector: label + (els.length > 1 ? '[' + i + ']' : ''),
            base: label,
            visible,
            w: Math.round(r.width * 100) / 100,
            h: Math.round(r.height * 100) / 100,
            text: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24),
          });
        });
        return { sel, label, count: els.length, visibleCount };
      };
      const summary = [add('#moves .move', '#moves .move'), add('#dodgeBtn', '#dodgeBtn'), add('#catchBtn', '#catchBtn'), add('#touchBar .btn', '#touchBar .btn'), add('#tools button:not(#muteBtn, #shotBtn)', '#tools button')];
      return { rows, summary };
    })()`);
    const expected = { '#moves .move': 4, '#dodgeBtn': 1, '#catchBtn': 1, '#touchBar .btn': 2, '#tools button:not(#muteBtn, #shotBtn)': 4 };
    for (const s of targets.summary) {
      if (s.count !== expected[s.sel]) fails.push(`phone 360: expected ${expected[s.sel]} ${s.sel} elements, found ${s.count}`);
      if (s.visibleCount !== expected[s.sel]) fails.push(`phone 360: expected ${expected[s.sel]} visible ${s.sel} elements at 360x640, found ${s.visibleCount}`);
    }
    const notVisible = targets.rows.filter(r => !r.visible);
    if (notVisible.length) fails.push(`phone 360: controls not visible (needed for the 44 px target check): ${notVisible.map(r => r.selector).join(', ')}`);
    const small = targets.rows.filter(r => r.visible && (r.h < 44 - 0.01 || r.w <= 0));
    if (small.length) fails.push(`phone 360 touch targets under 44 px height (spec §8.3/§9; measured heights): ${small.map(r => `${r.selector} "${r.text}" h=${r.h} w=${r.w}`).join('; ')}`);

    const geo = await cdp.evaluate(`(() => {
      const rect = sel => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left * 100) / 100, y: Math.round(r.top * 100) / 100, w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100, right: Math.round(r.right * 100) / 100, bottom: Math.round(r.bottom * 100) / 100 };
      };
      const ups = document.querySelector('#ups');
      let upsUnhidden = false;
      let upsWasHidden = null;
      let rUps = rect('#ups');
      if (ups && (!rUps || rUps.w === 0 || rUps.h === 0)) {
        upsWasHidden = ups.hidden;
        ups.hidden = false;
        upsUnhidden = true;
        rUps = rect('#ups');
        ups.hidden = upsWasHidden;
      }
      return { rects: { '#dodgeBtn': rect('#dodgeBtn'), '#moves': rect('#moves'), '#me': rect('#me'), '#lb': rect('#lb'), '#ups': rUps }, upsUnhidden };
    })()`);
    const pairs = [
      ['#dodgeBtn', '#moves'],
      ['#me', '#lb'],
      ['#ups', '#moves'],
    ];
    for (const [a, b] of pairs) {
      const ra = geo.rects[a];
      const rb = geo.rects[b];
      if (!ra || ra.w <= 0 || ra.h <= 0) {
        fails.push(`phone overlap check: ${a} has an empty rect ${JSON.stringify(ra)}${a === '#ups' ? ' even after temporarily un-hiding #ups' : ''}`);
        continue;
      }
      if (!rb || rb.w <= 0 || rb.h <= 0) {
        fails.push(`phone overlap check: ${b} has an empty rect ${JSON.stringify(rb)}${b === '#ups' ? ' even after temporarily un-hiding #ups' : ''}`);
        continue;
      }
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.x, rb.x);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.y, rb.y);
      if (ox > 1 && oy > 1)
        fails.push(
          `phone overlap (spec §8.3: no persistent overlap, <= 1 px edge touch allowed): ${a} ${JSON.stringify(ra)} overlaps ${b} ${JSON.stringify(rb)} by ${Math.round(ox * 10) / 10}x${Math.round(oy * 10) / 10} px`,
        );
    }
    const errs = await pageErrors();
    if (errs.length) fails.push(`page errors during H4b: ${errs.join(' | ')}`);
  } finally {
    try {
      await cdp.setViewport(1280, 800, 1);
    } catch {}
  }
  assert.deepEqual(fails, [], fails.join('\n'));
});

test('H5 reduced-motion layout parity (full shots run in the QA pipeline)', { skip: skipReason || false }, async () => {
  const rectExpr = `(() => {
    const sels = ['#me', '#lb', '#mini', '#moves', '#dodgeBtn', '#tools', '#touchBar', '#ups'];
    const out = {};
    for (const s of sels) {
      const el = document.querySelector(s);
      if (!el) { out[s] = null; continue; }
      const r = el.getBoundingClientRect();
      out[s] = { x: Math.round(r.left * 10) / 10, y: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    }
    const p = window.__pokeio || null;
    return { rects: out, dataset: document.documentElement.dataset.motion ?? null, motion: p && 'motion' in p ? p.motion : '<missing>' };
  })()`;
  async function run(reducedMotion) {
    await boot({ reducedMotion, width: 1280, height: 800, dpr: 1, seedRandom: true });
    await cdp.evaluate("document.querySelector('#offlineBtn').click(), true");
    await waitForValue('({ done: ((window.__pokeio && window.__pokeio.frames) || 0) > 20 })', 12000, `offline game to advance past 20 frames (${reducedMotion})`);
    await sleep(350);
    await cdp.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
    const snap = await cdp.evaluate(rectExpr);
    snap.errors = await pageErrors();
    return snap;
  }
  const full = await run('no-preference');
  const reduce = await run('reduce');
  const fails = [];
  if (full.dataset !== 'full') fails.push(`[full run] dataset.motion should be 'full' under no-preference with no saved motion, got ${JSON.stringify(full.dataset)}`);
  if (reduce.dataset !== 'reduce') fails.push(`[reduce run] dataset.motion should be 'reduce' under emulated reduce, got ${JSON.stringify(reduce.dataset)}`);
  if (reduce.motion !== true) fails.push(`[reduce run] window.__pokeio.motion should be true under reduced motion, got ${JSON.stringify(reduce.motion)}`);
  if (full.errors.length) fails.push(`[full run] page errors: ${full.errors.join(' | ')}`);
  if (reduce.errors.length) fails.push(`[reduce run] page errors: ${reduce.errors.join(' | ')}`);
  for (const s of ['#me', '#lb', '#mini', '#moves', '#dodgeBtn', '#tools', '#touchBar', '#ups']) {
    const a = full.rects[s];
    const b = reduce.rects[s];
    if (!a || !b) {
      fails.push(`layout parity: ${s} missing from DOM (full=${JSON.stringify(a)}, reduce=${JSON.stringify(b)})`);
      continue;
    }
    const dx = Math.abs(a.x - b.x);
    const dy = Math.abs(a.y - b.y);
    const dw = Math.abs(a.w - b.w);
    const dh = Math.abs(a.h - b.h);
    if (dx > 1.5 || dy > 1.5 || dw > 1.5 || dh > 1.5)
      fails.push(
        `layout parity: ${s} moved/resized under reduced motion by dx=${dx.toFixed(1)} dy=${dy.toFixed(1)} dw=${dw.toFixed(1)} dh=${dh.toFixed(1)} px (> 1.5 px; full=${JSON.stringify(a)} reduce=${JSON.stringify(b)})`,
      );
  }
  assert.deepEqual(fails, [], fails.join('\n'));
});
