// A tiny Chrome DevTools Protocol driver for the measurement tools and browser audits: launch headless Chrome, open
// a page, run JavaScript in it, emulate media/touch/viewport, capture a screenshot, close it. No Puppeteer here;
// Playwright is installed in another repo, not this one.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Chrome binary lookup: CHROME_BIN wins and is read at call time (test/playloop.test.mjs sets it before importing
// this file), then the same fixed candidates the headless tests use.
export const CHROME_CANDIDATES = [
  'C:/Users/Yash/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
  process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
  process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

export function findChrome() {
  return [process.env.CHROME_BIN, ...CHROME_CANDIDATES].filter(Boolean).find(p => fs.existsSync(p)) || null;
}

// Chrome writes the port it chose (we pass 0) into <profile>/DevToolsActivePort, so nothing has to be free here.
export async function openBrowser({ width = 1280, height = 800, dpr = 1, mobile = false, touch = false, blockedUrls = [], extraArgs = [] } = {}) {
  const chromePath = findChrome();
  if (!chromePath) throw new Error('no Chrome binary found; set CHROME_BIN');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-cdp-'));
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--hide-scrollbars',
      '--mute-audio',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      ...extraArgs,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !fs.existsSync(portFile) && chrome.exitCode === null; i++) await sleep(100);
  if (!fs.existsSync(portFile)) {
    chrome.kill();
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      // temp profile cleanup is best effort
    }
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
  const loadWaiters = new Set();
  const errors = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.method) {
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params?.exceptionDetails;
        errors.push(String(d?.exception?.description || d?.text || 'uncaught exception'));
      } else if (m.method === 'Page.loadEventFired') {
        for (const fn of [...loadWaiters]) fn();
      }
      return;
    }
    const p = m.id && pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message));
    else p.res(m.result);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const n = ++id;
      pending.set(n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page('Page.enable');
  await page('Runtime.enable');
  await page('Network.enable');
  await page('Log.enable');

  const metrics = (w, h, d = 1, isMobile = false) => page('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d, mobile: !!isMobile });
  // CDP: maxTouchPoints must be omitted when disabling; 0 fails "Touch points must be greater than 0".
  const setTouch = enabled => page('Emulation.setTouchEmulationEnabled', enabled ? { enabled: true, maxTouchPoints: 1 } : { enabled: false });
  const setMedia = (features = []) => page('Emulation.setEmulatedMedia', { features: Array.isArray(features) ? features : [] });
  const setCacheDisabled = (disabled = true) => page('Network.setCacheDisabled', { cacheDisabled: !!disabled });

  await metrics(width, height, dpr, mobile);
  if (touch) await setTouch(true);
  if (blockedUrls.length) await page('Network.setBlockedURLs', { urls: blockedUrls });

  const evaluate = async expression => {
    const r = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };

  // Navigate and wait for the new document's load event (loaderId) instead of trusting readyState, which is still
  // 'complete' on the old document. Same-document navigations (no loaderId) fall back to the readyState poll.
  const goto = async (url, timeout = 30000) => {
    const until = Date.now() + timeout;
    errors.length = 0;
    let onLoad = null;
    const loaded = new Promise(res => {
      onLoad = () => res(true);
      loadWaiters.add(onLoad);
    });
    let ok = false;
    let nav = null,
      navTimer = 0;
    try {
      nav = await Promise.race([
        page('Page.navigate', { url }),
        new Promise(res => {
          navTimer = setTimeout(() => res(null), timeout);
        }),
      ]);
      if (!nav) throw new Error(`page did not load: ${url}`);
      if (nav.errorText) throw new Error(`page did not load: ${url} (${nav.errorText})`);
      if (nav.loaderId) {
        let timer = 0;
        const expired = new Promise(res => {
          timer = setTimeout(() => res(false), Math.max(0, until - Date.now()));
        });
        ok = await Promise.race([loaded, expired]);
        clearTimeout(timer);
      }
    } finally {
      clearTimeout(navTimer);
      if (onLoad) loadWaiters.delete(onLoad);
    }
    if (ok) return;
    for (;;) {
      try {
        if ((await evaluate('document.readyState')) === 'complete') return;
      } catch {
        // the old document is going away: try again
      }
      if (Date.now() > until) throw new Error(`page did not load: ${url}`);
      await sleep(100);
    }
  };

  const screenshot = async file => {
    const { data } = await page('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(data, 'base64');
    if (file) {
      const out = path.resolve(String(file));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, buf);
    }
    return buf;
  };

  return {
    evaluate,
    goto,
    page,
    send,
    errors,
    metrics,
    setMedia,
    setTouch,
    setCacheDisabled,
    screenshot,
    async close() {
      try {
        await page('Page.close');
      } catch {
        // already gone
      }
      // terminate() drops the socket at once; close() waits up to ~30 s for a close frame Chrome will never send.
      try {
        ws.terminate();
      } catch {
        try {
          ws.close();
        } catch {
          // already closed
        }
      }
      const exited = chrome.exitCode !== null ? Promise.resolve() : new Promise(r => chrome.once('exit', r));
      chrome.kill();
      let killTimer = 0;
      const killWait = new Promise(r => {
        killTimer = setTimeout(r, 3000);
      });
      await Promise.race([exited, killWait]);
      clearTimeout(killTimer);
      try {
        fs.rmSync(profile, { recursive: true, force: true });
      } catch {
        // Windows can still hold the profile for a moment; it is in the temp directory either way.
      }
    },
  };
}
