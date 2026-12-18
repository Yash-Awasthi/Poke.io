// Headless regression for the live frame loop: the offline game must run past 30 frames with the DOM HUD
// updating and no page errors. Skips when data/ or a Chrome binary is unavailable (CI has neither).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');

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
    try {
      child.stdin.end('quit\n');
    } catch {
      // already gone
    }
    setTimeout(() => child.kill(), 2000).unref();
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

test('offline game loop advances past 30 frames with the HUD live', async t => {
  const chrome = findChrome();
  if (!fs.existsSync(DATA)) return t.skip('data/game.json missing; run npm run fetch');
  if (!chrome) return t.skip('no Chrome binary found; set CHROME_BIN');
  process.env.CHROME_BIN = chrome;
  const { openBrowser } = await import('../tools/browser.mjs');
  const server = await bootServer();
  t.after(() => server.stop());
  const browser = await openBrowser({ width: 1280, height: 800, dpr: 1 });
  t.after(() => browser.close());
  await browser.goto(`http://127.0.0.1:${server.port}/`);
  const r = await browser.evaluate(`(async () => {
    const errs = [];
    addEventListener('error', e => errs.push(String((e.error && e.error.message) || e.message)));
    addEventListener('unhandledrejection', e => errs.push('rejection: ' + String((e.reason && e.reason.message) || e.reason)));
    const bootUntil = performance.now() + 15000;
    while (!window.__pokeio && performance.now() < bootUntil) await new Promise(r => setTimeout(r, 50));
    const btn = document.querySelector('#offlineBtn');
    if (!window.__pokeio) return { started: false, why: 'client did not boot' };
    if (!btn) return { started: false, why: 'no #offlineBtn' };
    btn.click();
    const until = performance.now() + 12000;
    let s = window.__pokeio || {};
    while (performance.now() < until && (s.frames || 0) <= 30 && !errs.length) {
      await new Promise(r => setTimeout(r, 100));
      s = window.__pokeio || {};
    }
    const dcd = document.querySelector('#dodgeCd');
    return {
      started: true,
      frames: s.frames ?? -1,
      playableMs: s.playableMs ?? null,
      hudVisible: !document.querySelector('#hud').hidden,
      dodgeCd: !!dcd && dcd.style.height !== '',
      errors: errs.slice(0, 3),
    };
  })()`);
  assert.equal(r.started, true, r.why);
  assert.deepEqual(r.errors, []);
  assert.equal(r.hudVisible, true);
  assert.ok(r.frames > 30, `frames=${r.frames}`);
  assert.ok(r.dodgeCd, 'dedicated #dodgeCd node drives the cooldown bar');
});
