// Headless sprite-treatment check for the V1 Field-guide sticker cut (design doc §6, §8.2, §10.1).
//
// What it does, in order:
//   Phase M (module probe, always when modules exist): in-page, on a real canvas, builds a synthetic 24x24 sprite
//     (12x12 block + one transparent notch), runs public/js/art/mons.js SpritePrep on it and checks ink ring,
//     dark-ground pale ink, upper-left rim, mirrored/UR rim, warm rim, flash silhouette, faint grayscale, shadowFor(20)
//     and the variant cache (same canvas, hits +1, builds unchanged). Emits one SPRITE-MODULE line.
//   Integration probe: window.__pokeio.renderer must expose prepStats() and variant() and spriteStyle === 'full'
//     (wired by the R3 renderer lead). Not integrated yet -> prints the Phase M result, a skip line and exits 0
//     (or exits 1 when Phase M itself failed). No pixel/perf phases run.
//   Phase A (pixels, integrated only): deterministic single-entity probe on the real World/Renderer at 1280x800
//     dpr 1 with a static GRASS tile >= 450 px from towns and a CAVE tile for the dark-ground probe; checks ink
//     ring on light/dark ground, rim upper-left + mirror + warm, ground shadow + ball shadow, hit-flash timing and
//     motion suppression, cache stats/bytes, and the styled-vs-plain changed band. Emits SPRITE-PIXELS.
//   Phase B (live game, integrated only): fresh load, clicks #offlineBtn, waits for playableMs && frames >= 10 &&
//     sprites > 0, then 60 more frames; checks no page errors, HUD visible, renderer present, prep bytes <= 6 MiB,
//     variants <= 256, builds growth <= new sprites. Emits SPRITE-CACHE.
//   Phase C (child processes, integrated only, run serially after the browser is closed): tools/frame-budget.mjs
//     --json and --json --plain; checks styled p95 <= 8 ms, max <= 16 ms, delta <= 2.5 ms and extra prep stats.
//     Emits SPRITE-PERF. Optional --shots runs tools/shots.mjs --out docs/screenshots/v1/after (only when before/
//     exists and shots.mjs accepts --out) and diffs PNG pairs against docs/screenshots/v1/before; emits SPRITE-SHOTS
//     (default SKIP, excluded from the pass/fail count).
//   Summary: SPRITE-CHECK checks=<n> passed=<p> failed=<f> verdict=<PASS|FAIL>; exits 0 only when every executed
//     check passes. --json adds a single SPRITE-CHECK-JSON {...} line; --help prints usage.
//
// Skip rules (always exit code 0, one line starting `SPRITE-CHECK skipped: <reason>`):
//   - data/game.json missing -> data/game.json missing; run npm run fetch
//   - public/sprites missing or empty -> public/sprites missing
//   - no Chrome binary (same candidates as test/playloop.test.mjs) -> no Chrome binary found; set CHROME_BIN
//   - server.mjs prints no READY within 20 s, Chrome fails to launch, page fails to load, or window.__pokeio never
//     appears within 15 s -> skipped with the reason so the tool never hangs (all waits have hard timeouts)
//   - public/js/sprite-style.js or public/js/art/mons.js absent -> skipped with the missing paths
//   - renderer not integrated -> skipped with the needs-renderer.prepStats/variant/spriteStyle reason (Phase M still
//     printed and still decides the exit code: PASS -> 0, FAIL -> 1)
//
// The tool never writes to tracked files: no screenshots unless --shots is passed, no temp files in the repo.
// Zero external dependencies (Node built-ins + ./browser.mjs + its ws), ES2022.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');
const SPRITES = path.join(ROOT, 'public/sprites');
const VIEW = { width: 1280, height: 800, dpr: 1 };
const LIMIT_BYTES = 6291456; // 6 MiB live-session cap
const CACHE_MAX_VARIANTS = 256;
const CACHE_MAX_BYTES = 25165824; // 24 MiB variant cache cap
const PERF_P95 = 8;
const PERF_MAX = 16;
const PERF_DELTA = 2.5;
const SERVER_TIMEOUT_MS = 20000;
const BOOT_TIMEOUT_MS = 15000;
const CHILD_TIMEOUT_MS = 180000;

const USAGE = 'usage: node tools/sprite-check.mjs [--json] [--shots] [--help]';
const HELP = [
  USAGE,
  '',
  '  --json    also print one SPRITE-CHECK-JSON {...} line with the structured result',
  '  --shots   run tools/shots.mjs --out docs/screenshots/v1/after and diff the PNG pairs against',
  '            docs/screenshots/v1/before (off by default; skipped when either directory or tool support is absent)',
  '  --help    show this help and exit',
  '',
  'Phases: M module probe (always when modules exist); A pixel probe, B live offline game and',
  'C frame-budget children only when the renderer exposes prepStats/variant/spriteStyle. Skips with',
  'exit 0 when data, sprites, Chrome or the modules are missing or the page cannot boot.',
].join('\n');

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Locate a Chrome/Chromium binary using the same candidate list as test/playloop.test.mjs.
 * @returns {string|null} absolute binary path or null
 */
export function findChrome() {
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

/**
 * Parse CLI flags.
 * @param {string[]} argv arguments after the script path
 * @returns {{ok: true, opts: {help: boolean, json: boolean, shots: boolean}} | {ok: false, error: string}}
 */
export function parseArgs(argv) {
  const opts = { help: false, json: false, shots: false };
  for (const a of argv) {
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--shots') opts.shots = true;
    else return { ok: false, error: `unknown flag: ${a}` };
  }
  return { ok: true, opts };
}

/**
 * Wrap a promise with a hard timeout so no wait can hang the tick.
 * @template T
 * @param {Promise<T>} promise work to bound
 * @param {number} ms timeout in milliseconds
 * @param {string} label description used in the timeout error
 * @returns {Promise<T>}
 */
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    Promise.resolve(promise).then(
      v => {
        clearTimeout(timer);
        resolve(v);
      },
      e => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Collapse a message to a single line for detail output.
 * @param {unknown} s value to stringify
 * @returns {string}
 */
function oneLine(s) {
  return String(s == null ? '' : s)
    .replace(/\s+/g, ' ')
    .trim();
}
const f2 = x => +Number(x || 0).toFixed(2);
const num = x => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const fmtDiff = v => (v === 0 ? '0' : String(+Number(v).toFixed(4)));

/**
 * Start server.mjs on an ephemeral port with QUIET=1 BOTS=0; resolves on the READY line within 20 s.
 * @returns {Promise<{child: import('node:child_process').ChildProcess, port: number}>}
 */
function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.mjs'], {
      cwd: ROOT,
      env: { ...process.env, PORT: '0', QUIET: '1', BOTS: '0' },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '',
      settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.stdin.end('quit\n');
      } catch {
        // already gone
      }
      const killTimer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // already gone
        }
      }, 1000);
      killTimer.unref?.();
      reject(new Error('server did not print READY within 20 s'));
    }, SERVER_TIMEOUT_MS);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ child, port: +m[1] });
      }
    });
    child.stderr.on('data', d => {
      out += d;
    });
    child.once('exit', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY`));
    });
    child.once('error', err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

/**
 * Stop the server gracefully through stdin `quit\n`, falling back to kill().
 * @param {{child?: import('node:child_process').ChildProcess}|null} server
 * @returns {Promise<void>}
 */
async function stopServer(server) {
  const child = server && server.child;
  if (!child || child.exitCode !== null) return;
  const exited = new Promise(res => child.once('exit', res));
  try {
    child.stdin.end('quit\n');
  } catch {
    // stdin already closed
  }
  const done = await Promise.race([exited.then(() => true), sleep(2000).then(() => false)]);
  if (!done) {
    try {
      child.kill();
    } catch {
      // already gone
    }
    await Promise.race([exited, sleep(1500)]);
  }
}

/**
 * Run a child Node script in the repo root with a hard timeout.
 * @param {string[]} args node script and arguments
 * @param {number} timeoutMs hard timeout
 * @returns {Promise<{ok: boolean, code: number|null, timedOut: boolean, stdout: string, stderr: string, error?: string}>}
 */
function runChild(args, timeoutMs) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '',
      stderr = '',
      done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // already gone
      }
      finish({ ok: false, code: null, timedOut: true, stdout, stderr });
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', d => (stdout += d));
    child.stderr.on('data', d => (stderr += d));
    child.once('error', err => finish({ ok: false, code: null, timedOut: false, stdout, stderr, error: err.message }));
    child.once('exit', code => finish({ ok: code === 0, code, timedOut: false, stdout, stderr }));
  });
}

/**
 * Extract the JSON document printed by a child tool (tolerates leading diagnostics).
 * @param {string} text child stdout
 * @returns {any|null}
 */
function parseJsonOutput(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch {
    const i = t.indexOf('{'),
      j = t.lastIndexOf('}');
    if (i < 0 || j <= i) return null;
    try {
      return JSON.parse(t.slice(i, j + 1));
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------------------
// Minimal zero-dep PNG decoder (8-bit RGB/RGBA, non-interlaced, filters 0-4)
// ---------------------------------------------------------------------------

/**
 * Decode an 8-bit RGB or RGBA non-interlaced PNG buffer into RGBA pixels.
 * @param {Buffer|Uint8Array} input PNG file bytes
 * @returns {{width: number, height: number, data: Uint8Array, channels: 4}}
 */
export function decodePng(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error('not a PNG (bad signature)');
  let off = 8,
    width = 0,
    height = 0,
    bitDepth = 0,
    colorType = 0,
    interlace = 0;
  const idat = [];
  let sawHeader = false;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off),
      type = buf.toString('ascii', off + 4, off + 8);
    if (off + 12 + len > buf.length) throw new Error('truncated PNG chunk');
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      if (len < 13) throw new Error('bad IHDR');
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
      sawHeader = true;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!sawHeader || !(width > 0) || !(height > 0)) throw new Error('PNG missing IHDR');
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) throw new Error(`unsupported PNG (depth ${bitDepth}, colour ${colorType}, interlace ${interlace})`);
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < height * (stride + 1)) throw new Error('PNG pixel data too short');
  const out = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride),
    cur = new Uint8Array(stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    if (filter > 4) throw new Error(`bad PNG filter ${filter}`);
    for (let i = 0; i < stride; i++) {
      const x = raw[pos++];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v;
      if (filter === 0) v = x;
      else if (filter === 1) v = x + a;
      else if (filter === 2) v = x + b;
      else if (filter === 3) v = x + ((a + b) >> 1);
      else {
        const p = a + b - c;
        const pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4,
        s = x * bpp;
      out[o] = cur[s];
      out[o + 1] = cur[s + 1];
      out[o + 2] = cur[s + 2];
      out[o + 3] = bpp === 4 ? cur[s + 3] : 255;
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  return { width, height, data: out, channels: 4 };
}

/**
 * Fraction of pixels whose largest channel difference exceeds `threshold`.
 * Accepts decoded images ({width,height,data}) or raw PNG buffers.
 * @param {{width:number,height:number,data:Uint8Array}|Buffer} a first image
 * @param {{width:number,height:number,data:Uint8Array}|Buffer} b second image
 * @param {number} [threshold=12] per-channel change threshold
 * @returns {{fraction: number, changed: number, total: number, width: number, height: number}}
 */
export function pixelDiff(a, b, threshold = 12) {
  const A = a && typeof a.width === 'number' && a.data ? a : decodePng(a);
  const B = b && typeof b.width === 'number' && b.data ? b : decodePng(b);
  if (A.width !== B.width || A.height !== B.height)
    return {
      fraction: 1,
      changed: Math.max(A.width * A.height, B.width * B.height),
      total: Math.max(A.width * A.height, B.width * B.height),
      width: Math.max(A.width, B.width),
      height: Math.max(A.height, B.height),
    };
  const total = A.width * A.height;
  let changed = 0;
  const ad = A.data,
    bd = B.data;
  for (let i = 0; i < total * 4; i += 4) {
    const d = Math.max(Math.abs(ad[i] - bd[i]), Math.abs(ad[i + 1] - bd[i + 1]), Math.abs(ad[i + 2] - bd[i + 2]), Math.abs(ad[i + 3] - bd[i + 3]));
    if (d > threshold) changed++;
  }
  return { fraction: total ? changed / total : 0, changed, total, width: A.width, height: A.height };
}

/**
 * Diff two PNG files on disk.
 * @param {string} fileA before image path
 * @param {string} fileB after image path
 * @param {number} [threshold=12] per-channel change threshold
 * @returns {{fraction: number, changed: number, total: number, width: number, height: number}}
 */
export function diffPngFiles(fileA, fileB, threshold = 12) {
  return pixelDiff(decodePng(fs.readFileSync(fileA)), decodePng(fs.readFileSync(fileB)), threshold);
}

// ---------------------------------------------------------------------------
// In-page probes (serialized with Function.prototype.toString and evaluated in Chrome)
// ---------------------------------------------------------------------------

/**
 * Phase M: synthetic-sprite module probe against /js/sprite-style.js and /js/art/mons.js.
 * Runs inside the page; references only browser globals.
 */
async function pageModuleProbe() {
  const exists = async u => {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      return !!(r && r.ok);
    } catch {
      return false;
    }
  };
  const missing = [];
  if (!(await exists('/js/sprite-style.js'))) missing.push('public/js/sprite-style.js');
  if (!(await exists('/js/art/mons.js'))) missing.push('public/js/art/mons.js');
  if (missing.length) return { skipped: true, missing };

  const style = await import('/js/sprite-style.js');
  const mons = await import('/js/art/mons.js');

  const INK = [43, 35, 56];
  const INK_DARK = [207, 199, 232];
  const RIM = [255, 243, 196];
  const RIM_WARM = [255, 224, 138];
  const FLASH = [255, 248, 232];
  const SRC = [200, 80, 64];
  const near = (p, c, tol) => Math.abs(p[0] - c[0]) <= tol && Math.abs(p[1] - c[1]) <= tol && Math.abs(p[2] - c[2]) <= tol;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Synthetic 24x24 sprite: a 12x12 block in a known colour at x 6..17, y 6..17 with one transparent notch.
  const sc = document.createElement('canvas');
  sc.width = 24;
  sc.height = 24;
  const sg = sc.getContext('2d');
  sg.fillStyle = 'rgb(200,80,64)';
  sg.fillRect(6, 6, 12, 12);
  sg.clearRect(10, 10, 1, 1);
  const img = new Image();
  img.src = sc.toDataURL();
  await img.decode();

  const SpritePrep = mons.SpritePrep;
  if (typeof SpritePrep !== 'function') throw new Error('art/mons.js does not export SpritePrep');
  const prep = new SpritePrep();
  const build = (kind, opts) => {
    if (typeof prep.beginFrame === 'function') prep.beginFrame();
    const cv = prep.variant(img, kind, opts);
    if (!cv) throw new Error('SpritePrep.variant returned null for ' + kind + ' ' + JSON.stringify(opts));
    const g = cv.getContext('2d');
    return g.getImageData(0, 0, cv.width, cv.height);
  };
  const px = (im, x, y) => {
    const i = (y * im.width + x) * 4;
    return [im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3]];
  };

  /** Count pixels matching a predicate over an ImageData. */
  const scan = (im, fn) => {
    let n = 0;
    for (let y = 0; y < im.height; y++)
      for (let x = 0; x < im.width; x++) {
        const r = fn(px(im, x, y), x, y);
        if (r) n += typeof r === 'number' ? r : 1;
      }
    return n;
  };

  // (1) Ink ring on light ground.
  const inkIm = build('ink', { bucket: 32 });
  const inkPx = scan(inkIm, p => p[3] >= 128 && near(p, INK, 14));

  // (2) Dark-ground variant: pale ink ring and no indigo ring.
  const darkIm = build('ink', { bucket: 32, dark: true });
  const darkInkPx = scan(darkIm, p => p[3] >= 128 && near(p, INK_DARK, 14));
  const darkIndigoPx = scan(darkIm, p => p[3] >= 128 && near(p, INK, 14));

  // Rim statistics over silhouette pixels (opaque, not the ink ring / notch); rim pixels moved toward rimRgb.
  const rimStats = (im, rimRgb, inkRgb) => {
    let rimN = 0,
      mN = 0,
      rimSx = 0,
      rimSy = 0,
      mSx = 0,
      mSy = 0,
      sumDR = 0,
      sumRB = 0;
    for (let y = 0; y < im.height; y++)
      for (let x = 0; x < im.width; x++) {
        const p = px(im, x, y);
        if (p[3] < 128 || near(p, inkRgb, 14)) continue;
        mN++;
        mSx += x;
        mSy += y;
        const dS = dist(SRC, rimRgb);
        if (dist(p, rimRgb) <= dS - 5) {
          rimN++;
          rimSx += x;
          rimSy += y;
          sumDR += p[0] - SRC[0];
          sumRB += p[0] - p[2];
        }
      }
    return {
      rimPx: rimN,
      maskPx: mN,
      meanDx: rimN ? rimSx / rimN - mSx / mN : 0,
      meanDy: rimN ? rimSy / rimN - mSy / mN : 0,
      meanDR: rimN ? sumDR / rimN : 0,
      meanRB: rimN ? sumRB / rimN : 0,
    };
  };

  // (3) Upper-left rim, UR rim, warm rim.
  const rimUL = rimStats(inkIm, RIM, INK);
  const rim_ul = rimUL.rimPx >= 20 && rimUL.meanDx < -0.5 && rimUL.meanDy < -0.5 ? 'ul' : 'other';
  const urIm = build('ink', { bucket: 32, rimSide: 'UR' });
  const rimUR = rimStats(urIm, RIM, INK);
  const rimUrOk = rimUR.rimPx >= 20 && rimUR.meanDx > 0.5 && rimUR.meanDy < -0.5;
  const warmIm = build('ink', { bucket: 32, warm: true });
  const rimWarm = rimStats(warmIm, RIM_WARM, INK);
  const warmOk = rimWarm.rimPx >= 20 && rimWarm.meanDR > rimUL.meanDR + 1 && rimWarm.meanRB > rimUL.meanRB + 1;

  // (4) Flash variant: silhouette #fff8e8, no ink ring.
  const flashIm = build('flash', { bucket: 32 });
  const flashPx = scan(flashIm, p => p[3] >= 128 && near(p, FLASH, 6));
  const flashOther = scan(flashIm, p => p[3] >= 128 && !near(p, FLASH, 8));
  const flashInk = scan(flashIm, p => near(p, INK, 14));
  const flashOk = flashPx >= 20 && flashOther === 0 && flashInk === 0;

  // (5) Faint variant: grayscale body, no rim.
  const faintIm = build('ink', { bucket: 32, faint: true });
  let grayPx = 0,
    nonGrayPx = 0,
    grayVal = -1,
    grayMixed = false;
  for (let y = 0; y < faintIm.height; y++)
    for (let x = 0; x < faintIm.width; x++) {
      const p = px(faintIm, x, y);
      if (p[3] < 128 || near(p, INK, 14)) continue;
      if (p[0] === p[1] && p[1] === p[2]) {
        grayPx++;
        if (grayVal < 0) grayVal = p[0];
        else if (grayVal !== p[0]) grayMixed = true;
      } else nonGrayPx++;
    }
  const faint_gray = grayPx >= 20 && nonGrayPx === 0 && !grayMixed ? 1 : 0;

  // (6) Shadow math.
  const sh = style.shadowFor(20);
  const shadowOk = !!sh && Math.abs(sh.dx - 3.6) < 1e-6 && Math.abs(sh.dy - 22) < 1e-6 && Math.abs(sh.rx - 18) < 1e-6 && Math.abs(sh.ry - 6) < 1e-6 && Math.abs(sh.alpha - 0.34) < 1e-6;

  // (7) Cache: fresh key builds once, second identical call returns the same canvas, hits +1, builds unchanged.
  const stat = () => (typeof prep.stats === 'function' ? prep.stats() : typeof prep.prepStats === 'function' ? prep.prepStats() : null);
  const s0 = stat();
  if (typeof prep.beginFrame === 'function') prep.beginFrame();
  const c1 = prep.variant(img, 'ink', { bucket: 64 });
  const s1 = stat();
  if (typeof prep.beginFrame === 'function') prep.beginFrame();
  const c2 = prep.variant(img, 'ink', { bucket: 64 });
  const s2 = stat();
  const cacheOk = !!(c1 && c1 === c2 && s0 && s1 && s2 && s1.builds === s0.builds + 1 && s2.builds === s1.builds && s2.hits === s1.hits + 1);

  // (8) variantKey carries the treatment version.
  const vk = typeof mons.variantKey === 'function' ? mons.variantKey : typeof style.variantKey === 'function' ? style.variantKey : null;
  let keyStr = '';
  if (vk) {
    try {
      keyStr = String(vk(img.src || 'probe.png', 'ink', { bucket: 32 }));
    } catch {
      keyStr = '';
    }
  }
  const keyOk = keyStr.includes('v1');

  const checks = {
    ink_ring: inkPx >= 20,
    dark_ink: darkInkPx >= 20 && darkIndigoPx <= 2,
    rim_ul: rim_ul === 'ul',
    rim_ur: rimUrOk,
    rim_warm: warmOk,
    flash: flashOk,
    faint: faint_gray === 1,
    shadow: shadowOk,
    cache: cacheOk,
    variant_key: keyOk,
  };
  const ok = Object.values(checks).every(Boolean);
  return {
    ok,
    ink_px: inkPx,
    dark_ink_px: darkInkPx,
    rim_px: rimUL.rimPx,
    rim_ul,
    rim_ur: rimUrOk ? 'ur' : 'other',
    warm_ok: warmOk,
    dark_indigo_px: darkIndigoPx,
    flash_px: flashPx,
    faint_gray,
    shadow_fit: shadowOk ? 'ok' : 'bad',
    cache: cacheOk ? 'ok' : 'bad',
    key_ok: keyOk,
    key_sample: keyStr,
    checks,
  };
}

/**
 * Phase A: deterministic single-entity pixel probe on the real World/Renderer.
 * Runs inside the page; references only browser globals.
 */
async function pagePixelProbe() {
  // One stub hop kills the start screen's attract rAF chain so it cannot draw over the harness canvas.
  const realRaf = window.requestAnimationFrame.bind(window);
  await new Promise(resolve => {
    window.requestAnimationFrame = () => {
      window.requestAnimationFrame = realRaf;
      return 0;
    };
    realRaf(() => setTimeout(resolve, 50));
  });

  const { World } = await import('/shared/sim.js');
  const { prep } = await import('/shared/rules.js');
  const { TILE, MAP, T } = await import('/shared/map.js');
  const { B } = await import('/shared/biomes.js');
  const { Renderer } = await import('/js/render.js');
  const data = prep(await (await fetch('/data/game.json')).json());

  const INK = [43, 35, 56];
  const INK_DARK = [207, 199, 232];
  const RIM = [255, 243, 196];
  const RIM_WARM = [255, 224, 138];
  const SHADOW = [24, 16, 40];
  const R = 20;
  const r2 = v => +Number(v || 0).toFixed(2);

  const world = new World(data, { seed: 20260226 });
  for (const id of [...world.players.keys()]) world.removePlayer(id);
  const me = world.addPlayer('Sprite Probe', world.pick(world.starters), {});
  const canvas = document.querySelector('#game');
  const mini = document.querySelector('#mini');
  const renderer = new Renderer(canvas, mini, data);
  renderer.setMap(world.world);
  if (renderer.dpr !== 1) throw new Error('probe requires dpr 1, renderer.dpr=' + renderer.dpr);
  if (typeof renderer.prepStats !== 'function' || typeof renderer.variant !== 'function') throw new Error('renderer API mismatch: needs prepStats() and variant()');
  if (!renderer.opts || typeof renderer.opts !== 'object') renderer.opts = { motion: false };
  renderer.opts.motion = false;
  const W = renderer.W,
    H = renderer.H;
  if (canvas.width !== W || canvas.height !== H) throw new Error('canvas ' + canvas.width + 'x' + canvas.height + ' does not match renderer ' + W + 'x' + H + ' at dpr 1');
  const g2d = canvas.getContext('2d');
  const cx0 = Math.floor(W / 2),
    cy0 = Math.floor(H / 2);
  const pxX = dx => Math.floor(cx0 + dx),
    pxY = dy => Math.floor(cy0 + dy);
  const read = () => {
    const im = g2d.getImageData(0, 0, W, H);
    return { data: im.data, w: W, h: H };
  };

  // Find a ring×ring block of `tileId` around a biome seed, >= 450 px from every town.
  const tileAt = (tx, ty) => world.world.tile(tx, ty);
  const findSpot = (biomes, tileId, ring) => {
    for (const sd of world.world.seeds) {
      if (!biomes.includes(sd.b)) continue;
      const sxT = Math.round(sd.x),
        syT = Math.round(sd.y),
        maxR = 48;
      const nearTowns = world.towns.filter(t => Math.hypot(t.x - sxT * TILE, t.y - syT * TILE) < (maxR + 24) * TILE);
      for (let r = 0; r <= maxR; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const tx = sxT + dx,
              ty = syT + dy;
            if (tx < 8 || ty < 8 || tx >= MAP - 8 || ty >= MAP - 8) continue;
            if (tileAt(tx, ty) !== tileId) continue;
            let ok = true;
            for (let j = -ring; j <= ring && ok; j++) {
              for (let i = -ring; i <= ring; i++) {
                if (tileAt(tx + i, ty + j) !== tileId) {
                  ok = false;
                  break;
                }
              }
            }
            if (!ok) continue;
            const x = tx * TILE + TILE / 2,
              y = ty * TILE + TILE / 2;
            if (nearTowns.some(t => Math.hypot(t.x - x, t.y - y) < 450)) continue;
            return { x, y, tx, ty };
          }
        }
      }
    }
    return null;
  };

  const grassBiomes = [B.ROUTE, B.FOREST, B.ISLANDS, B.BEACH];
  const grassSpot = findSpot(grassBiomes, T.GRASS, 2) || findSpot(grassBiomes, T.GRASS, 1);
  if (!grassSpot) throw new Error('no plain GRASS spot >= 450 px from towns found (seed 20260226)');

  me.x = grassSpot.x;
  me.y = grassSpot.y;
  const snap = world.snapshot();
  snap.p = snap.p.filter(e => e.id === me.id).map(e => ({ ...e }));
  if (snap.p.length !== 1) throw new Error('snapshot did not contain exactly the probe entity');
  const p = snap.p[0];
  const origId = p.id;
  Object.assign(p, {
    x: grassSpot.x,
    y: grassSpot.y,
    r: R,
    fa: 0,
    mv: 0,
    fl: 0,
    s: null,
    sh: 0,
    pt: 0,
    rl: 0,
    d: 0,
    cb: 0,
    tm: null,
    b: 0,
    sd: 0,
    wt: 0,
    wx: null,
    np: undefined,
    pf: undefined,
    a: 0,
    hp: 40,
    mh: 40,
    l: 5,
    n: 'Probe',
  });
  snap.pr = [];
  snap.z = [];
  snap.br = null;
  snap.fx = [];
  snap.day = 1;
  snap.sky = [];
  snap.t = 1;

  // Load a square-ish starter sprite (keeps the shadow inside the plain sprite extents) and its shiny twin.
  const loadImg = img =>
    new Promise(resolve => {
      if (!img) return resolve(false);
      if (img.complete) return resolve(!!img.naturalWidth);
      let done = false;
      const fin = ok => {
        if (!done) {
          done = true;
          resolve(ok);
        }
      };
      img.addEventListener('load', () => fin(!!img.naturalWidth), { once: true });
      img.addEventListener('error', () => fin(false), { once: true });
      setTimeout(() => fin(!!img.complete && !!img.naturalWidth), 5000);
    });
  const opaqueBox = img => {
    const w = img.naturalWidth,
      h = img.naturalHeight,
      c = document.createElement('canvas'),
      g = c.getContext('2d');
    c.width = w;
    c.height = h;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    let x0 = w,
      y0 = h,
      x1 = -1,
      y1 = -1,
      n = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (d[(y * w + x) * 4 + 3] >= 96) {
          n++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n } : null;
  };
  const forms = [];
  for (const n of world.starters) {
    const sp = data.species && data.species[n];
    if (sp && sp.base && data.pokemon[sp.base] && !forms.includes(sp.base)) forms.push(sp.base);
  }
  let chosen = null,
    square = false;
  for (const f of forms.slice(0, 60)) {
    const img = renderer.sprite(f, 0, false);
    if (!img) continue;
    if (!(await loadImg(img))) continue;
    const bx = opaqueBox(img);
    if (!bx) continue;
    const aspect = bx.w / bx.h;
    if (aspect >= 0.8 && aspect <= 1.25) {
      chosen = f;
      square = true;
      break;
    }
    if (!chosen && aspect >= 0.7 && aspect <= 1.45) chosen = f;
  }
  if (!chosen) throw new Error('no loadable starter sprite found for the pixel probe');
  p.f = chosen;
  const shinyImg = renderer.sprite(chosen, 1, false);
  const shinyOk = await loadImg(shinyImg);

  const setCam = () => {
    renderer.cam.x = p.x;
    renderer.cam.y = p.y;
    renderer.cam.z = 1;
    renderer.camInit = true;
  };
  setCam();
  renderer.spriteStyle = 'full';
  let bgT = 100;
  const drawMode = (mode, at) => {
    renderer.spriteStyle = mode;
    if (renderer.opts) renderer.opts.spriteStyle = mode;
    renderer.draw(snap, null, new Map(), null, null, at);
    return read();
  };
  const drawBg = at => {
    const bgSnap = { ...snap, t: ++bgT, p: [], pr: [], z: [], fx: [], br: null };
    renderer.spriteStyle = 'full';
    renderer.draw(bgSnap, null, new Map(), null, null, at);
    return read();
  };
  const freshEntity = () => {
    if (renderer.ent && typeof renderer.ent.delete === 'function') renderer.ent.delete(p.id);
  };

  // Pixel helpers (buffers are {data, w: W, h: H}).
  const idx = (x, y) => (y * W + x) * 4;
  const maxDiffAt = (A, B, x, y) => {
    const i = idx(x, y),
      a = A.data,
      b = B.data;
    return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
  };
  const nearAt = (A, x, y, rgb, tol) => {
    const i = idx(x, y),
      a = A.data;
    return Math.abs(a[i] - rgb[0]) <= tol && Math.abs(a[i + 1] - rgb[1]) <= tol && Math.abs(a[i + 2] - rgb[2]) <= tol;
  };
  const sbx0 = pxX(-1.35 * R - 8),
    sbx1 = pxX(1.35 * R + 8);
  // Top row 357 is below the R3 HP bar (cream border ends around screen y 356.5) and above the padded sprite top (>= 359).
  const sby0 = pxY(0.85 * R - 2.7 * R - 6),
    sby1 = pxY(0.85 * R + 8);

  // True when `plB` is a blend of bg toward the indigo shadow for some alpha in [0.02, 0.55]: excludes the ground
  // shadow from the plain sprite mask so ink-extent comparisons see only the sprite itself.
  const shadowLike = (bgB, plB, x, y) => {
    const i = idx(x, y),
      b = bgB.data,
      q = plB.data;
    let ch = 0,
      best = 0;
    for (let c = 0; c < 3; c++) {
      const den = Math.abs(b[i + c] - SHADOW[c]);
      if (den > best) {
        best = den;
        ch = c;
      }
    }
    if (best < 24) return false;
    const a = (b[i + ch] - q[i + ch]) / (b[i + ch] - SHADOW[ch]);
    if (!(a >= 0.02 && a <= 0.55)) return false;
    for (let c = 0; c < 3; c++) {
      const exp = Math.round(b[i + c] + a * (SHADOW[c] - b[i + c]));
      if (Math.abs(q[i + c] - exp) > 3) return false;
    }
    return true;
  };
  const plainMaskAt = (plB, bgB, x, y) => maxDiffAt(plB, bgB, x, y) > 8 && !shadowLike(bgB, plB, x, y);

  // Ink ring: pixels where plain is background and full is the ink colour; the ring touches all four edges of the
  // padded working canvas, so its bbox is the padded sprite rect.
  const analyzeRing = (plB, bgB, flB, inkRgb, tol) => {
    let count = 0,
      rx0 = Infinity,
      ry0 = Infinity,
      rx1 = -1,
      ry1 = -1;
    for (let y = sby0; y <= sby1; y++) {
      for (let x = sbx0; x <= sbx1; x++) {
        if (maxDiffAt(plB, bgB, x, y) <= 4 && nearAt(flB, x, y, inkRgb, tol)) {
          count++;
          if (x < rx0) rx0 = x;
          if (x > rx1) rx1 = x;
          if (y < ry0) ry0 = y;
          if (y > ry1) ry1 = y;
        }
      }
    }
    let maskN = 0,
      msx = 0,
      msy = 0,
      mx0 = Infinity,
      my0 = Infinity,
      mx1 = -1,
      my1 = -1;
    if (count) {
      for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
          if (plainMaskAt(plB, bgB, x, y)) {
            maskN++;
            msx += x;
            msy += y;
            if (x < mx0) mx0 = x;
            if (x > mx1) mx1 = x;
            if (y < my0) my0 = y;
            if (y > my1) my1 = y;
          }
        }
      }
    }
    return { count, bbox: { x0: rx0, y0: ry0, x1: rx1, y1: ry1 }, maskN, maskMeanX: maskN ? msx / maskN : 0, maskMeanY: maskN ? msy / maskN : 0, maskBox: { x0: mx0, y0: my0, x1: mx1, y1: my1 } };
  };

  // Rim: plain-mask pixels whose full pixel moved toward the rim colour.
  const analyzeRim = (plB, flB, bgB, rimRgb) => {
    let rimN = 0,
      rimSx = 0,
      rimSy = 0,
      mN = 0,
      mSx = 0,
      mSy = 0,
      sumDR = 0,
      sumRB = 0;
    for (let y = sby0; y <= sby1; y++) {
      for (let x = sbx0; x <= sbx1; x++) {
        if (!plainMaskAt(plB, bgB, x, y)) continue;
        const i = idx(x, y);
        const sr = plB.data[i],
          sg = plB.data[i + 1],
          sb = plB.data[i + 2];
        const fr = flB.data[i],
          fg = flB.data[i + 1],
          fb = flB.data[i + 2];
        mN++;
        mSx += x;
        mSy += y;
        const dS = Math.hypot(sr - rimRgb[0], sg - rimRgb[1], sb - rimRgb[2]);
        const dF = Math.hypot(fr - rimRgb[0], fg - rimRgb[1], fb - rimRgb[2]);
        if (dF <= dS - 5) {
          rimN++;
          rimSx += x;
          rimSy += y;
          sumDR += fr - sr;
          sumRB += fr - fb;
        }
      }
    }
    return { rimN, maskN: mN, meanDx: rimN ? rimSx / rimN - mSx / mN : 0, meanDy: rimN ? rimSy / rimN - mSy / mN : 0, meanDR: rimN ? sumDR / rimN : 0, meanRB: rimN ? sumRB / rimN : 0 };
  };

  // Cache canvas collection for the byte recomputation (walks the renderer's prep/variant cache containers only).
  const canvasLike = v => v && typeof v === 'object' && typeof v.width === 'number' && typeof v.height === 'number' && typeof v.getContext === 'function';
  const collectCachedCanvases = () => {
    const found = new Set(),
      seen = new Set();
    const visit = (v, depth) => {
      if (!v || typeof v !== 'object' || depth < 0 || seen.has(v)) return;
      if (canvasLike(v)) {
        found.add(v);
        return;
      }
      seen.add(v);
      if (v instanceof Map || v instanceof Set) {
        for (const val of v.values()) visit(val, depth - 1);
        return;
      }
      if (Array.isArray(v)) {
        for (const val of v) visit(val, depth - 1);
        return;
      }
      if (Object.prototype.toString.call(v) !== '[object Object]') return;
      for (const k of Object.keys(v)) {
        if (k === 'mask' || k === 'img' || k === 'image' || k === 'src' || k === 'mk') continue;
        visit(v[k], depth - 1);
      }
    };
    for (const key of ['prep', 'spritePrep', 'prepCache', 'variantCache', 'variants', 'spriteCache', 'mons']) {
      if (key in renderer) visit(renderer[key], 4);
    }
    return [...found];
  };

  // ---- Main probe: light grass, p.mv = 0, at = 5 ----
  const bgMain = drawBg(5);
  const plainMain = drawMode('plain', 5);
  const fullMain = drawMode('full', 5);

  const light = analyzeRing(plainMain, bgMain, fullMain, INK, 14);
  const inkPx = light.count;
  const box = light.bbox;
  const ext = { left: light.maskBox.x0 - box.x0, right: box.x1 - light.maskBox.x1, top: light.maskBox.y0 - box.y0, bottom: box.y1 - light.maskBox.y1 };
  const inkLightOk = light.count >= 40 && light.maskN >= 40 && ext.left >= 1 && ext.left <= 4 && ext.right >= 1 && ext.right <= 4 && ext.top >= 1 && ext.top <= 4 && ext.bottom >= 1 && ext.bottom <= 4;

  // Rim: primary (fa = 0), mirrored (fa = PI), warm (p.sh = 1).
  const rimUL = analyzeRim(plainMain, fullMain, bgMain, RIM);
  const rimSideOk = rimUL.rimN >= 20 && rimUL.meanDx < -0.5 && rimUL.meanDy < -0.5;

  p.fa = Math.PI;
  const plainMir = drawMode('plain', 5);
  const fullMir = drawMode('full', 5);
  const rimMir = analyzeRim(plainMir, fullMir, bgMain, RIM);
  const mirrorOk = rimMir.rimN >= 20 && rimMir.meanDx < -0.5 && rimMir.meanDy < -0.5;
  p.fa = 0;

  p.sh = shinyOk ? 1 : 0;
  p.b = shinyOk ? 0 : 1;
  const warmKind = shinyOk ? 'shiny' : 'boss';
  const plainWarm = drawMode('plain', 5);
  const fullWarm = drawMode('full', 5);
  const rimWarm = analyzeRim(plainWarm, fullWarm, bgMain, RIM_WARM);
  const warmOk = rimWarm.rimN >= 20 && rimWarm.meanDR > rimUL.meanDR + 1;
  p.sh = 0;
  p.b = 0;

  // Shadow: blend at the centre, pixels outside the padded sprite rect, centroid, control pixel, nothing above.
  const shDx = 0.18 * R,
    shDy = 1.1 * R,
    shRx = 0.9 * R,
    shRy = 0.3 * R;
  let shadowErr = 0;
  {
    const i = idx(pxX(shDx), pxY(shDy));
    for (let c = 0; c < 3; c++) {
      const exp = Math.round(bgMain.data[i + c] * 0.66 + SHADOW[c] * 0.34);
      shadowErr = Math.max(shadowErr, Math.abs(fullMain.data[i + c] - exp));
    }
  }
  const win = { x0: pxX(-1.6 * R - 8), x1: pxX(1.6 * R + 8), y0: pxY(-1.6 * R - 8), y1: pxY(shDy + shRy + 8) };
  let shadowPx = 0,
    shSumX = 0,
    shSumY = 0,
    badShadow = 0,
    aboveTop = 0;
  for (let y = win.y0; y <= win.y1; y++) {
    for (let x = win.x0; x <= win.x1; x++) {
      if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) continue;
      if (maxDiffAt(fullMain, bgMain, x, y) <= 8) continue;
      const i = idx(x, y),
        d = fullMain.data,
        b = bgMain.data;
      const darker = d[i] + d[i + 1] + d[i + 2] < b[i] + b[i + 1] + b[i + 2];
      const blueShift = d[i + 2] - b[i + 2] > d[i] - b[i]; // blue falls less than red: shift toward indigo #181028
      if (!(darker && blueShift)) {
        badShadow++;
        continue;
      }
      if (y - cy0 < -R) aboveTop++;
      shadowPx++;
      shSumX += x;
      shSumY += y;
    }
  }
  const shCx = shadowPx ? shSumX / shadowPx + 0.5 - cx0 : 0;
  const shCy = shadowPx ? shSumY / shadowPx + 0.5 - cy0 : 0;
  const shadowFitOk = shadowErr <= 6;
  const shadowPxOk = shadowPx >= 60;
  const shadowCentroidOk = shadowPx >= 1 && Math.abs(shCx - shDx) <= 0.15 * R && Math.abs(shCy - shDy) <= 0.1 * R;
  const ctrlX = pxX(shDx),
    ctrlY = pxY(shDy - 1.5 * shRy);
  const ctrlInMask = ctrlX >= 0 && ctrlX < W && ctrlY >= 0 && ctrlY < H && plainMaskAt(plainMain, bgMain, ctrlX, ctrlY);
  const ctrlOk = ctrlInMask || maxDiffAt(fullMain, plainMain, ctrlX, ctrlY) <= 6;
  const shadowExtentOk = badShadow === 0 && aboveTop === 0;

  // Ball probe: p.cb = 1 -> ball shadow centred at (p.x + 2.16, p.y + 0.5r + 13.2), radii 10.8 x 3.6.
  p.cb = 1;
  const ballBg = drawBg(5);
  const ballBuf = drawMode('full', 5);
  const blendErrAt = (dx, dy) => {
    const i = idx(pxX(dx), pxY(dy));
    let err = 0;
    for (let c = 0; c < 3; c++) err = Math.max(err, Math.abs(ballBuf.data[i + c] - Math.round(ballBg.data[i + c] * 0.66 + SHADOW[c] * 0.34)));
    return err;
  };
  const ballInErrs = [blendErrAt(2.16 - 8, 0.5 * R + 13.2), blendErrAt(2.16 + 5, 0.5 * R + 13.2), blendErrAt(2.16, 0.5 * R + 15)].map(v => Math.round(v));
  const ballOutDiffs = [maxDiffAt(ballBuf, ballBg, pxX(2.16 + 10.8 + 3), pxY(0.5 * R + 13.2)), maxDiffAt(ballBuf, ballBg, pxX(2.16), pxY(0.5 * R + 13.2 + 3.6 + 2))];
  const ballOk = ballInErrs.every(v => v <= 6) && ballOutDiffs.every(v => v <= 6);
  p.cb = 0;

  // Flash: frozen geometry (p.mv = 1 removes the now-dependent idle squash), fresh entity state, at = 5 base.
  p.fa = 0;
  p.sh = 0;
  p.b = 0;
  p.s = null;
  p.pt = 0;
  p.rl = 0;
  p.tm = null;
  p.wx = null;
  p.sd = 0;
  p.wt = 0;
  p.fl = 0;
  p.mv = 1;
  p.id = origId + 1000;
  freshEntity();
  renderer.opts.motion = false;
  const plainF = drawMode('plain', 5);
  const fBase = drawMode('full', 5);
  const ringF = analyzeRing(plainF, bgMain, fBase, INK, 14);
  const boxF = ringF.bbox;
  const maskPx = ringF.maskN;
  const flashMin = Math.max(1, Math.ceil(0.15 * maskPx));
  const changedInBox = (A, B, bx) => {
    let n = 0;
    for (let y = bx.y0; y <= bx.y1; y++) for (let x = bx.x0; x <= bx.x1; x++) if (maxDiffAt(A, B, x, y) > 8) n++;
    return n;
  };
  const countRingInBox = (plB, flB, bgB, inkRgb, tol, bx) => {
    let n = 0;
    for (let y = bx.y0; y <= bx.y1; y++) for (let x = bx.x0; x <= bx.x1; x++) if (maxDiffAt(plB, bgB, x, y) <= 4 && nearAt(flB, x, y, inkRgb, tol)) n++;
    return n;
  };
  const countDiffOutside = (A, B, bx) => {
    let n = 0;
    const ad = A.data,
      bd = B.data;
    for (let y = 0; y < H; y++) {
      const row = y * W * 4,
        inY = y >= bx.y0 && y <= bx.y1;
      for (let x = 0; x < W; x++) {
        if (inY && x >= bx.x0 && x <= bx.x1) continue;
        const i = row + x * 4;
        if (Math.abs(ad[i] - bd[i]) > 8 || Math.abs(ad[i + 1] - bd[i + 1]) > 8 || Math.abs(ad[i + 2] - bd[i + 2]) > 8) n++;
      }
    }
    return n;
  };

  const baseRing = countRingInBox(plainF, fBase, bgMain, INK, 14, boxF);
  p.fl = 1;
  const onset = drawMode('full', 5);
  const flashIn = changedInBox(onset, fBase, boxF);
  const outsideChanged = countDiffOutside(onset, fBase, boxF);
  const onsetRing = countRingInBox(plainF, onset, bgMain, INK, 14, boxF);
  const flashOnsetOk = flashIn >= flashMin && outsideChanged === 0 && baseRing > 20 && Math.abs(onsetRing - baseRing) <= 0.05 * baseRing;

  p.fl = 1;
  const mid = drawMode('full', 5.04);
  const midIn = changedInBox(mid, fBase, boxF);
  const flashHoldOk = midIn >= flashMin;

  p.fl = 0;
  const off = drawMode('full', 5.1);
  const offIn = changedInBox(off, fBase, boxF);
  const flashOffOk = offIn === 0;

  p.fl = 1;
  const gap = drawMode('full', 5.12);
  const gapIn = changedInBox(gap, fBase, boxF);
  const flashGapOk = gapIn === 0;

  p.fl = 0;
  drawMode('full', 5.3);
  p.fl = 1;
  const rearm = drawMode('full', 5.34);
  const rearmIn = changedInBox(rearm, fBase, boxF);
  const flashRearmOk = rearmIn >= flashMin;

  // Reduced motion: a fresh entity's fl edge produces no overlay.
  p.fl = 0;
  p.id = origId + 2000;
  freshEntity();
  renderer.opts.motion = true;
  const baseM = drawMode('full', 5.5);
  p.fl = 1;
  const motionBuf = drawMode('full', 5.5);
  const motionIn = changedInBox(motionBuf, baseM, boxF);
  const flashMotionOk = motionIn === 0;
  renderer.opts.motion = false;

  // 60 Hz trace over [5, 6) with alternating fl: at most 3 overlay starts.
  p.fl = 0;
  p.id = origId + 3000;
  freshEntity();
  drawMode('full', 4.98);
  let starts = 0,
    activePrev = false;
  for (let i = 0; i < 60; i++) {
    p.fl = i % 2 === 0 ? 1 : 0;
    const buf = drawMode('full', 5 + i / 60);
    const active = changedInBox(buf, fBase, boxF) >= flashMin;
    if (active && !activePrev) starts++;
    activePrev = active;
  }
  const flashRateOk = starts >= 1 && starts <= 3;

  // Cache: identical full redraws at the same at build nothing new, hit the cache, and bytes match the canvases.
  p.id = origId;
  p.fl = 0;
  p.mv = 0;
  p.fa = 0;
  p.sh = 0;
  p.b = 0;
  p.cb = 0;
  p.s = null;
  p.pt = 0;
  p.rl = 0;
  renderer.opts.motion = false;
  freshEntity();
  drawMode('full', 5);
  const statsA = renderer.prepStats();
  drawMode('full', 5);
  const statsB = renderer.prepStats();
  drawMode('full', 5);
  const statsC = renderer.prepStats();
  const rebuilds = Math.max(0, (statsC.builds || 0) - (statsB.builds || 0));
  const hitsDelta = (statsC.hits || 0) - (statsB.hits || 0);
  const canvases = collectCachedCanvases();
  let recomputed = 0;
  for (const cv of canvases) recomputed += cv.width * cv.height * 4;
  const cacheRebuildOk = rebuilds === 0;
  const cacheHitsOk = hitsDelta > 0;
  const cacheCapsOk = (statsC.variants || 0) <= 256 && (statsC.bytes || 0) <= 24 * 1024 * 1024;
  const cacheBytesOk = canvases.length === statsC.variants && recomputed === statsC.bytes;
  const cacheOk = cacheRebuildOk && cacheHitsOk && cacheCapsOk && cacheBytesOk;

  // Styled-vs-plain band inside ROI = padded sprite rect ∪ shadow ellipse bbox +2 px; nothing changed outside.
  const sx0 = pxX(shDx - shRx),
    sx1 = pxX(shDx + shRx),
    sy0 = pxY(shDy - shRy),
    sy1 = pxY(shDy + shRy);
  const roi = { x0: Math.min(box.x0, sx0) - 2, x1: Math.max(box.x1, sx1) + 2, y0: Math.min(box.y0, sy0) - 2, y1: Math.max(box.y1, sy1) + 2 };
  let changedIn = 0,
    changedOut = 0;
  {
    const pd = plainMain.data,
      fd = fullMain.data;
    for (let y = 0; y < H; y++) {
      const row = y * W * 4,
        inY = y >= roi.y0 && y <= roi.y1;
      for (let x = 0; x < W; x++) {
        const i = row + x * 4;
        if (Math.abs(pd[i] - fd[i]) <= 8 && Math.abs(pd[i + 1] - fd[i + 1]) <= 8 && Math.abs(pd[i + 2] - fd[i + 2]) <= 8) continue;
        if (inY && x >= roi.x0 && x <= roi.x1) changedIn++;
        else changedOut++;
      }
    }
  }
  const rx0c = Math.max(0, roi.x0),
    rx1c = Math.min(W - 1, roi.x1),
    ry0c = Math.max(0, roi.y0),
    ry1c = Math.min(H - 1, roi.y1);
  const roiArea = Math.max(1, (rx1c - rx0c + 1) * (ry1c - ry0c + 1));
  const bandFrac = changedIn / roiArea;
  const bandRoiOk = bandFrac >= 0.06 && bandFrac <= 0.55;
  const bandOutsideOk = changedOut === 0;

  // Dark-ground probe: move p onto a CAVE block, same setup; pale ring >= 40 px, no indigo ring.
  const caveSpot = findSpot([B.CAVE], T.CAVE, 2) || findSpot([B.CAVE], T.CAVE, 1);
  if (!caveSpot) throw new Error('no CAVE spot >= 450 px from towns found (seed 20260226)');
  p.x = caveSpot.x;
  p.y = caveSpot.y;
  p.id = origId;
  p.fl = 0;
  p.mv = 0;
  p.cb = 0;
  p.sh = 0;
  p.b = 0;
  p.fa = 0;
  p.s = null;
  p.pt = 0;
  p.rl = 0;
  setCam();
  const bgCave = drawBg(5);
  const plainCave = drawMode('plain', 5);
  const fullCave = drawMode('full', 5);
  const dark = analyzeRing(plainCave, bgCave, fullCave, INK_DARK, 30);
  let darkIndigo = 0;
  for (let y = sby0; y <= sby1; y++) for (let x = sbx0; x <= sbx1; x++) if (maxDiffAt(plainCave, bgCave, x, y) <= 4 && nearAt(fullCave, x, y, INK, 14)) darkIndigo++;
  const darkInkPx = dark.count;
  const darkOk = darkInkPx >= 40 && darkIndigo <= 2;

  const checks = {
    ink_light: inkLightOk,
    dark_ground: darkOk,
    rim_primary: rimSideOk,
    rim_mirror: mirrorOk,
    rim_warm: warmOk,
    shadow_blend: shadowFitOk,
    shadow_pixels: shadowPxOk,
    shadow_centroid: shadowCentroidOk,
    shadow_control: ctrlOk,
    shadow_extent: shadowExtentOk,
    ball_shadow: ballOk,
    flash_onset: flashOnsetOk,
    flash_hold: flashHoldOk,
    flash_off: flashOffOk,
    flash_gap: flashGapOk,
    flash_rearm: flashRearmOk,
    flash_motion: flashMotionOk,
    flash_rate: flashRateOk,
    cache_rebuild: cacheRebuildOk,
    cache_hits: cacheHitsOk,
    cache_caps: cacheCapsOk,
    cache_bytes: cacheBytesOk,
    band_roi: bandRoiOk,
    band_outside: bandOutsideOk,
  };
  const ok = Object.values(checks).every(Boolean);
  return {
    ok,
    ink_px: inkPx,
    dark_ink_px: darkInkPx,
    rim_px: rimUL.rimN,
    rim_side: rimSideOk && mirrorOk ? 'ul' : 'other',
    shadow_px: shadowPx,
    shadow_fit: shadowErr,
    flash_in: flashIn,
    outside_changed: outsideChanged,
    flash_onsets_1s: starts,
    rebuilds,
    checks,
    metrics: {
      form: chosen,
      square,
      warm_mode: warmKind,
      ink_ext: ext,
      rim_ul: [r2(rimUL.meanDx), r2(rimUL.meanDy)],
      rim_mirror: [r2(rimMir.meanDx), r2(rimMir.meanDy)],
      rim_warm_dr: [r2(rimWarm.meanDR), r2(rimUL.meanDR)],
      dark_indigo: darkIndigo,
      shadow_centroid: [r2(shCx), r2(shCy)],
      shadow_bad: badShadow,
      shadow_above: aboveTop,
      ball_in_errs: ballInErrs,
      ball_out_diffs: ballOutDiffs,
      flash: { min: flashMin, mid_in: midIn, off_in: offIn, gap_in: gapIn, rearm_in: rearmIn, motion_in: motionIn, base_ring: baseRing, onset_ring: onsetRing },
      cache: { variants: statsC.variants || 0, bytes: statsC.bytes || 0, recomputed, canvases: canvases.length, hits_delta: hitsDelta, rebuilds, builds: statsC.builds || 0 },
      band: { frac: +bandFrac.toFixed(4), in: changedIn, out: changedOut, area: roiArea },
    },
  };
}

/**
 * Phase B: live offline game probe after a fresh page load.
 * Runs inside the page; references only browser globals.
 */
async function pageLiveProbe() {
  const errs = [];
  addEventListener('error', e => errs.push(String((e.error && e.error.stack) || e.message)));
  addEventListener('unhandledrejection', e => errs.push('rejection: ' + String((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
  const waitFor = async (fn, ms) => {
    const until = performance.now() + ms;
    while (performance.now() < until && !fn() && !errs.length) await new Promise(r => setTimeout(r, 50));
  };
  await waitFor(() => !!window.__pokeio, 15000);
  if (!window.__pokeio) return { ok: false, booted: false, reason: 'window.__pokeio never appeared' };
  const btn = document.querySelector('#offlineBtn');
  if (!btn) return { ok: false, booted: true, reason: 'no #offlineBtn' };
  btn.click();
  await waitFor(() => window.__pokeio.playableMs && window.__pokeio.sprites > 0 && window.__pokeio.frames >= 10, 20000);
  const s0 = window.__pokeio || {};
  if (!s0.playableMs || !(s0.frames >= 10) || !(s0.sprites > 0)) {
    return {
      ok: false,
      booted: true,
      started: false,
      reason: 'offline game did not become playable (playableMs/frames/sprites not reached)',
      frames: s0.frames ?? null,
      playableMs: s0.playableMs ?? null,
      sprites: s0.sprites ?? null,
      errors: errs.slice(0, 3),
      checks: {},
    };
  }
  const renderer = s0.renderer;
  if (!renderer || typeof renderer.prepStats !== 'function') {
    return { ok: false, booted: true, started: true, reason: 'window.__pokeio.renderer missing prepStats', errors: errs.slice(0, 3), checks: {} };
  }
  const stats0 = renderer.prepStats();
  const imgs0 = renderer.imgs && typeof renderer.imgs.size === 'number' ? renderer.imgs.size : 0;
  const frames0 = s0.frames || 0;
  const raf = await new Promise(resolve => {
    let n = 0,
      done = false;
    const fin = v => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    const tick = () => {
      if (++n >= 60) fin('ok');
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setTimeout(() => fin('timeout'), 10000);
  });
  const s1 = window.__pokeio || {};
  const stats1 = renderer.prepStats();
  const imgs1 = renderer.imgs && typeof renderer.imgs.size === 'number' ? renderer.imgs.size : 0;
  const newSprites = Math.max(0, imgs1 - imgs0);
  const buildsDelta = Math.max(0, (stats1.builds || 0) - (stats0.builds || 0));
  const framesAdvance = (s1.frames || 0) - frames0;
  const hud = document.getElementById('hud');
  const hudVisible = !!hud && !hud.hidden;
  const checks = {
    started: !!s0.playableMs && (s1.frames || 0) >= 10,
    raf: raf === 'ok' && framesAdvance > 0,
    no_errors: errs.length === 0,
    hud: hudVisible,
    renderer: !!renderer,
    bytes: (stats1.bytes || 0) <= 6291456,
    variants: (stats1.variants || 0) <= 256,
    builds: buildsDelta <= newSprites,
  };
  return {
    ok: Object.values(checks).every(Boolean),
    booted: true,
    started: true,
    stats: stats1,
    checks,
    frames0,
    frames1: s1.frames || 0,
    framesAdvance,
    playableMs: s0.playableMs,
    sprites: s1.sprites ?? 0,
    imgs0,
    imgs1,
    newSprites,
    buildsDelta,
    raf,
    errors: errs.slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// Node-side phase drivers
// ---------------------------------------------------------------------------

function normalizeModule(r) {
  const o = r || {};
  const n = v => (Number.isFinite(+v) ? Math.round(+v) : 0);
  const failed = o.checks
    ? Object.entries(o.checks)
        .filter(([, v]) => !v)
        .map(([k]) => k)
    : [];
  return {
    ok: !!o.ok,
    ink_px: n(o.ink_px),
    dark_ink_px: n(o.dark_ink_px),
    rim_ul: o.rim_ul === 'ul' ? 'ul' : 'other',
    flash_px: n(o.flash_px),
    faint_gray: o.faint_gray ? 1 : 0,
    shadow_fit: o.shadow_fit === 'ok' ? 'ok' : 'bad',
    cache: o.cache === 'ok' ? 'ok' : 'bad',
    verdict: o.ok ? 'PASS' : 'FAIL',
    detail: o.fatal
      ? `fatal=${oneLine(o.fatal)}`
      : failed.length
        ? `failed=${failed.join(',')} rim_px=${n(o.rim_px)} rim_ur=${o.rim_ur === 'ur' ? 'ur' : 'other'} warm=${o.warm_ok ? 'ok' : 'bad'} dark_indigo=${n(o.dark_indigo_px)} key=${o.key_ok ? 'ok' : 'bad'}`
        : `rim_px=${n(o.rim_px)} rim_ur=${o.rim_ur === 'ur' ? 'ur' : 'other'} warm=${o.warm_ok ? 'ok' : 'bad'} dark_indigo=${n(o.dark_indigo_px)} key=${o.key_ok ? 'ok' : 'bad'}`,
    raw: o,
  };
}

/**
 * Phase C perf check: frame-budget styled and --plain runs, serially.
 * @returns {Promise<object>}
 */
async function runPerfChecks() {
  const res = { styled_p95_ms: 0, styled_max_ms: 0, plain_p95_ms: 0, delta_ms: 0, verdict: 'FAIL', reason: '', styled: null, plain: null };
  const styledRun = await runChild(['tools/frame-budget.mjs', '--json'], CHILD_TIMEOUT_MS);
  const styledJson = parseJsonOutput(styledRun.stdout);
  const plainRun = await runChild(['tools/frame-budget.mjs', '--json', '--plain'], CHILD_TIMEOUT_MS);
  const plainJson = parseJsonOutput(plainRun.stdout);
  const reasons = [];
  if (!styledRun.ok) reasons.push(`styled frame-budget exit=${styledRun.code}${styledRun.timedOut ? ' (timeout)' : ''}: ${oneLine(styledRun.stderr || styledRun.stdout).slice(0, 180)}`);
  if (!styledJson) reasons.push('styled frame-budget printed no JSON');
  if (!plainRun.ok) reasons.push(`plain frame-budget exit=${plainRun.code}${plainRun.timedOut ? ' (timeout)' : ''}: ${oneLine(plainRun.stderr || plainRun.stdout).slice(0, 180)}`);
  if (!plainJson) reasons.push('plain frame-budget printed no JSON');
  if (styledJson && (!styledJson.prepStats || typeof styledJson.prepStats !== 'object')) reasons.push('styled frame-budget has no prepStats (renderer.prepStats missing)');
  if (styledJson && styledJson.prepStats) {
    if (!(styledJson.prepStats.bytes <= LIMIT_BYTES)) reasons.push(`styled prep bytes ${styledJson.prepStats.bytes} > ${LIMIT_BYTES}`);
    if (!(styledJson.prepStats.variants <= CACHE_MAX_VARIANTS)) reasons.push(`styled variants ${styledJson.prepStats.variants} > ${CACHE_MAX_VARIANTS}`);
  }
  const sp = styledJson && styledJson.frame,
    pp = plainJson && plainJson.frame;
  const sP95 = num(sp && sp.p95),
    sMax = num(sp && sp.max),
    pP95 = num(pp && pp.p95);
  res.styled_p95_ms = f2(sP95);
  res.styled_max_ms = f2(sMax);
  res.plain_p95_ms = f2(pP95);
  res.delta_ms = f2(sP95 - pP95);
  if (!reasons.length) {
    if (sP95 > PERF_P95) reasons.push(`styled p95 ${sP95} > ${PERF_P95} ms`);
    if (sMax > PERF_MAX) reasons.push(`styled max ${sMax} > ${PERF_MAX} ms`);
    if (sP95 - pP95 > PERF_DELTA) reasons.push(`delta ${f2(sP95 - pP95)} > ${PERF_DELTA} ms`);
  }
  res.verdict = reasons.length ? 'FAIL' : 'PASS';
  res.reason = reasons.join('; ');
  res.styled = styledJson ? { p95: sP95, max: sMax, verdict: styledJson.verdict, prepStats: styledJson.prepStats || null } : null;
  res.plain = plainJson ? { p95: pP95, verdict: plainJson.verdict, prepStats: plainJson.prepStats || null } : null;
  return res;
}

/**
 * Optional Phase C shots check (only with --shots). Never writes outside docs/screenshots/v1/after.
 * @returns {Promise<object>}
 */
async function runShotsCheck() {
  const before = path.join(ROOT, 'docs/screenshots/v1/before');
  const after = path.join(ROOT, 'docs/screenshots/v1/after');
  const skip = why => ({ pairs: 0, game_diff: 0, game360_diff: 0, start_diff: 0, landscape_diff: 0, verdict: 'SKIP', reason: why });
  if (!fs.existsSync(before)) return skip('docs/screenshots/v1/before missing');
  let shotsSrc = '';
  try {
    shotsSrc = fs.readFileSync(path.join(ROOT, 'tools/shots.mjs'), 'utf8');
  } catch {
    shotsSrc = '';
  }
  if (!shotsSrc.includes('--out')) return skip('tools/shots.mjs does not support --out');
  const run = await runChild(['tools/shots.mjs', '--out', 'docs/screenshots/v1/after'], CHILD_TIMEOUT_MS);
  const reasons = [];
  if (!run.ok) reasons.push(`shots child exit=${run.code}${run.timedOut ? ' (timeout)' : ''}: ${oneLine(run.stderr || run.stdout).slice(0, 200)}`);
  const out = { pairs: 0, game_diff: 0, game360_diff: 0, start_diff: 0, landscape_diff: 0, verdict: 'FAIL', reason: '' };
  const specs = [
    ['game.png', 'game_diff', true, [0.02, 0.7]],
    ['game-360.png', 'game360_diff', true, [0.02, 0.7]],
    ['start.png', 'start_diff', false, [0, 0.7]],
    ['mobile-landscape.png', 'landscape_diff', false, null],
  ];
  for (const [file, key, required, range] of specs) {
    const a = path.join(before, file),
      b = path.join(after, file);
    const hasA = fs.existsSync(a),
      hasB = fs.existsSync(b);
    if (!hasA && !hasB) {
      if (required) reasons.push(`missing required pair ${file}`);
      continue;
    }
    if (!hasA || !hasB) {
      if (required) reasons.push(`missing ${hasA ? 'after' : 'before'}/${file}`);
      continue;
    }
    try {
      const d = diffPngFiles(a, b, 12);
      out[key] = +d.fraction.toFixed(4);
      out.pairs++;
      if (range && !(d.fraction >= range[0] && d.fraction <= range[1])) reasons.push(`${file} diff ${d.fraction.toFixed(4)} outside [${range[0]}, ${range[1]}]`);
    } catch (err) {
      reasons.push(`${file}: ${(err && err.message) || err}`);
    }
  }
  if (!out.pairs && !reasons.length) reasons.push('no before/after pairs found');
  out.verdict = reasons.length ? 'FAIL' : 'PASS';
  out.reason = reasons.join('; ');
  return out;
}

/**
 * Main CLI routine.
 * @param {string[]} argv arguments after the script path
 * @returns {Promise<number>} exit code
 */
export async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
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

  const out = { skipped: false, reason: null, module: null, integrated: false, pixels: null, cache: null, perf: null, shots: null, checks: [], passed: 0, failed: 0, verdict: 'PASS' };
  const emitJson = () => {
    if (opts.json) console.log('SPRITE-CHECK-JSON ' + JSON.stringify(out));
  };
  const finishSummary = (checks, skipLine) => {
    out.checks = checks;
    out.passed = checks.filter(c => c.ok).length;
    out.failed = checks.length - out.passed;
    out.verdict = out.failed === 0 ? 'PASS' : 'FAIL';
    if (skipLine) console.log(`SPRITE-CHECK skipped: ${skipLine}`);
    console.log(`SPRITE-CHECK checks=${checks.length} passed=${out.passed} failed=${out.failed} verdict=${out.verdict}`);
    emitJson();
    return out.failed === 0 ? 0 : 1;
  };
  const skip = reason => {
    out.skipped = true;
    out.reason = reason;
    out.verdict = 'SKIP';
    console.log(`SPRITE-CHECK skipped: ${reason}`);
    emitJson();
    return 0;
  };

  // Preconditions: data, sprites, Chrome.
  if (!fs.existsSync(DATA)) return skip('data/game.json missing; run npm run fetch');
  let spriteEntries = [];
  try {
    spriteEntries = fs.readdirSync(SPRITES);
  } catch {
    spriteEntries = [];
  }
  if (!spriteEntries.some(n => n.endsWith('.png'))) return skip('public/sprites missing');
  const chrome = findChrome();
  if (!chrome) return skip('no Chrome binary found; set CHROME_BIN');
  process.env.CHROME_BIN = chrome;

  let server = null,
    browser = null;
  try {
    try {
      server = await startServer();
    } catch (err) {
      return skip('server did not start: ' + oneLine((err && err.message) || err));
    }
    const url = `http://127.0.0.1:${server.port}/`;
    let openBrowser;
    try {
      ({ openBrowser } = await import('./browser.mjs'));
    } catch (err) {
      return skip('browser driver unavailable: ' + oneLine((err && err.message) || err));
    }
    try {
      browser = await withTimeout(openBrowser(VIEW), 25000, 'browser launch');
    } catch (err) {
      return skip('browser did not start: ' + oneLine((err && err.message) || err));
    }
    try {
      await withTimeout(browser.goto(url), 35000, 'page load');
    } catch (err) {
      return skip('page did not load: ' + oneLine((err && err.message) || err));
    }
    let booted = false;
    const untilBoot = Date.now() + BOOT_TIMEOUT_MS;
    while (Date.now() < untilBoot) {
      try {
        if (await withTimeout(browser.evaluate('!!window.__pokeio'), 5000, 'boot probe')) {
          booted = true;
          break;
        }
      } catch {
        // page still booting
      }
      await sleep(150);
    }
    if (!booted) return skip('page did not boot (window.__pokeio never appeared within 15 s)');

    // Phase M: module probe.
    let modRaw;
    try {
      modRaw = await withTimeout(browser.evaluate(`(${pageModuleProbe.toString()})()`), 30000, 'module probe');
    } catch (err) {
      modRaw = { ok: false, fatal: String((err && err.message) || err) };
    }
    if (modRaw && modRaw.skipped) {
      const names = Array.isArray(modRaw.missing) ? modRaw.missing.join(', ') : 'public/js/sprite-style.js, public/js/art/mons.js';
      return skip(`sprite modules not present (${names})`);
    }
    const mod = normalizeModule(modRaw);
    out.module = mod;
    console.log(
      `SPRITE-MODULE ink_px=${mod.ink_px} dark_ink_px=${mod.dark_ink_px} rim_ul=${mod.rim_ul} flash_px=${mod.flash_px} faint_gray=${mod.faint_gray} shadow_fit=${mod.shadow_fit} cache=${mod.cache} verdict=${mod.verdict}`,
    );
    console.log(`SPRITE-CHECK detail module ok=${mod.ok} ${mod.detail}`);

    // Integration detection: renderer.prepStats/variant/spriteStyle === 'full'.
    let integration;
    try {
      integration = await withTimeout(
        browser.evaluate(`(() => {
          const r = window.__pokeio && window.__pokeio.renderer;
          return {
            present: !!r,
            prepStats: !!(r && typeof r.prepStats === 'function'),
            variant: !!(r && typeof r.variant === 'function'),
            spriteStyle: !!(r && r.spriteStyle === 'full'),
          };
        })()`),
        10000,
        'integration probe',
      );
    } catch (err) {
      integration = { present: false, error: String((err && err.message) || err) };
    }
    const integrated = !!(integration && integration.present && integration.prepStats && integration.variant && integration.spriteStyle);
    out.integrated = integrated;
    if (!integrated) {
      return finishSummary([{ name: 'module', ok: mod.ok }], 'renderer sprite treatment not integrated (needs renderer.prepStats/variant/spriteStyle)');
    }

    // Phase A: pixel probe.
    let px;
    try {
      px = await withTimeout(browser.evaluate(`(${pagePixelProbe.toString()})()`), 60000, 'pixel probe');
    } catch (err) {
      px = {
        ok: false,
        fatal: String((err && err.message) || err),
        ink_px: 0,
        dark_ink_px: 0,
        rim_px: 0,
        rim_side: 'other',
        shadow_px: 0,
        shadow_fit: 'bad',
        flash_in: 0,
        outside_changed: 0,
        flash_onsets_1s: 0,
        rebuilds: 0,
        checks: {},
      };
    }
    out.pixels = px;
    console.log(
      `SPRITE-PIXELS ink_px=${px.ink_px ?? 0} dark_ink_px=${px.dark_ink_px ?? 0} rim_px=${px.rim_px ?? 0} rim_side=${px.rim_side ?? 'other'} shadow_px=${px.shadow_px ?? 0} shadow_fit=${px.shadow_fit ?? 'bad'} flash_in=${px.flash_in ?? 0} outside_changed=${px.outside_changed ?? 0} flash_onsets_1s=${px.flash_onsets_1s ?? 0} rebuilds=${px.rebuilds ?? 0} verdict=${px.ok ? 'PASS' : 'FAIL'}`,
    );
    {
      const failed = px.checks
        ? Object.entries(px.checks)
            .filter(([, v]) => !v)
            .map(([k]) => k)
        : [];
      console.log(
        `SPRITE-CHECK detail pixels ok=${!!px.ok}${px.fatal ? ` error=${oneLine(px.fatal)}` : ''}${failed.length ? ` failed=${failed.join(',')}` : ''}${px.metrics ? ` metrics=${JSON.stringify(px.metrics)}` : ''}`,
      );
    }

    // Phase B: live offline game on a fresh load.
    let live;
    try {
      await withTimeout(browser.goto(url), 35000, 'live reload');
      live = await withTimeout(browser.evaluate(`(${pageLiveProbe.toString()})()`), 45000, 'live probe');
    } catch (err) {
      live = { ok: false, fatal: String((err && err.message) || err), checks: {} };
    }
    out.cache = live;
    const st = live.stats || {};
    console.log(`SPRITE-CACHE prepared=${st.prepared ?? 0} variants=${st.variants ?? 0} bytes=${st.bytes ?? 0} limit_bytes=${LIMIT_BYTES} verdict=${live.ok ? 'PASS' : 'FAIL'}`);
    {
      const failed = live.checks
        ? Object.entries(live.checks)
            .filter(([, v]) => !v)
            .map(([k]) => k)
        : [];
      console.log(
        `SPRITE-CHECK detail cache ok=${!!live.ok}${live.fatal ? ` error=${oneLine(live.fatal)}` : ''}${live.reason ? ` reason=${oneLine(live.reason)}` : ''}${failed.length ? ` failed=${failed.join(',')}` : ''} builds_delta=${live.buildsDelta ?? '?'} new_sprites=${live.newSprites ?? '?'} frames=${live.frames0 ?? '?'}->${live.frames1 ?? '?'}`,
      );
    }

    // Close the browser before the child tools launch their own Chrome (never overlap two instances).
    try {
      await browser.close();
    } catch {
      // already gone
    }
    browser = null;

    // Phase C: frame-budget styled vs plain, serial.
    const perf = await runPerfChecks();
    out.perf = perf;
    console.log(
      `SPRITE-PERF styled_p95_ms=${perf.styled_p95_ms} styled_max_ms=${perf.styled_max_ms} plain_p95_ms=${perf.plain_p95_ms} delta_ms=${perf.delta_ms} budget_p95_ms=${PERF_P95} budget_delta_ms=${PERF_DELTA} verdict=${perf.verdict}`,
    );
    console.log(`SPRITE-CHECK detail perf ok=${perf.verdict === 'PASS'}${perf.reason ? ` reason=${oneLine(perf.reason)}` : ''}`);

    // Optional shots check.
    let shots;
    if (opts.shots) shots = await runShotsCheck();
    else shots = { pairs: 0, game_diff: 0, game360_diff: 0, start_diff: 0, landscape_diff: 0, verdict: 'SKIP', reason: 'not requested (pass --shots)' };
    out.shots = shots;
    console.log(
      `SPRITE-SHOTS pairs=${shots.pairs} game_diff=${fmtDiff(shots.game_diff)} game360_diff=${fmtDiff(shots.game360_diff)} start_diff=${fmtDiff(shots.start_diff)} landscape_diff=${fmtDiff(shots.landscape_diff)} verdict=${shots.verdict}`,
    );
    if (opts.shots) console.log(`SPRITE-CHECK detail shots ok=${shots.verdict === 'PASS'}${shots.reason ? ` reason=${oneLine(shots.reason)}` : ''}`);

    const checks = [
      { name: 'module', ok: mod.ok },
      { name: 'pixels', ok: !!px.ok },
      { name: 'cache', ok: !!live.ok },
      { name: 'perf', ok: perf.verdict === 'PASS' },
    ];
    if (opts.shots && shots.verdict !== 'SKIP') checks.push({ name: 'shots', ok: shots.verdict === 'PASS' });
    return finishSummary(checks);
  } finally {
    try {
      if (browser) await browser.close();
    } catch {
      // already gone
    }
    try {
      if (server) await stopServer(server);
    } catch {
      // already gone
    }
  }
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().then(
    code => {
      process.exitCode = code;
    },
    err => {
      console.error(`sprite-check: ${(err && err.stack) || err}`);
      process.exitCode = 1;
    },
  );
}
