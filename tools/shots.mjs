// Deterministic V1 screenshot capture of the real client (iteration-7 art-direction protocol, design §10.2).
// Boots server.mjs on an ephemeral port, drives headless Chrome over a private raw-CDP client (ws only; does not
// use tools/browser.mjs), injects the Tier-0 harness (seeded mulberry32 Math.random + virtual 15.625 ms clock,
// frozen at document start) and captures the 9-shot matrix with hard failures on page errors, missing assets,
// state mismatches, font loss and PNG sanity. Nothing is written until a shot passes its checks.
//
// Usage: node tools/shots.mjs --out <dir> [--repeat 2] [--allow-fallback-font] [--keep-repeat]
//                              [--allow-baseline] [--json] [--help]
// Protocol: fresh profile + Storage.clearDataForOrigin before every goto; menu shots stop at virtual frame 64;
// game shots run a mandatory 16-frame pre-click settle, click #offlineBtn (PRNG reseeded, world seed = first
// mulberry32 draw), stop when __pokeio.frames reaches 200, then settle the network (8-frame extensions only
// while new requests appeared) and wait two native rAFs before Page.captureScreenshot. battle.png aims at the
// nearest living mon when the page exposes one, otherwise at a fixed offset from centre (inside the clear
// centre box), holds Digit1 for one virtual frame and captures at castFrame + 4. biome.png uses seed B and
// fails when its #where text equals game.png's. PNG stats come from tools/visual-check.mjs.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { pngStats } from './visual-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_BIN || 'C:/Users/Yash/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const MIN_BYTES = 20 * 1024;
const MAX_WAIT_MS = 30000; // hard real-time cap for every wait, frame barrier, font load, goto and quiescence
const FONT_FAMILY = 'Press Start 2P';
const FONT_HOSTS = ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'];
const FONT_HOST_RE = /fonts\.(googleapis|gstatic)\.com/;
const LEGACY_DIRS = ['docs/screenshots/before', 'docs/screenshots/after'].map(d => path.join(ROOT, d));
// Local app URLs: any HTTP >= 400 or failed load is fatal. /cries/ and /favicon.ico are warning-only (no pixels),
// and Chrome 128+ probes /.well-known/appspecific/com.chrome.devtools.json on localhost origins when remote
// debugging is attached; that 404 is a browser artefact, recorded as a warning.
const FATAL_PATTERNS = [/\/data\//, /\/sprites\//, /\/items\//, /\/js\//, /\/shared\//, /\/css\//, /\/join/];
const WARN_PATTERNS = [/\/cries\//, /\/favicon\.ico(?:\?|$)/, /^\/\.well-known\/appspecific\/com\.chrome\.devtools\.json$/];
const WARN_LOG_RES = [/\/cries\//, /\/favicon\.ico(?:\?|$)/, /\/\.well-known\/appspecific\/com\.chrome\.devtools\.json/];

// Single source for the capture protocol. starter / rngSeed / seedB were chosen by a read-only scan of
// data/game.json + shared/sim.js (new World(data, { seed }) + addPlayer('Red', starter, { opts: { mastery: 0, shiny: false } })
// + addBots(24), ticked 187 times at 1/60 s with no input; worldSeed = first mulberry32 draw). The browser's
// default-unlocked set is STARTERS in public/js/profile.js (profile.unlocked); a pin outside it falls back to a
// random starter ("Random"), so the starter must come from that 29-entry list.
//   starter 'popplio'  in STARTERS; slot 1 water-gun = moveKind 'beam' (HUD "BEAM · water 40")
//   rngSeed 0x712c     worldSeed 2106302080 -> Alola · Route; player alive 21/21 at tick 187;
//                      1 other living mon in the centre 60% at tick 60, 2 at tick 187 (closest seviper at screen
//                      ~799,222, inside the soft lock-on radius of the fallback aim cursor 720,280)
//   seedB   0x84ae     worldSeed 935129797 -> Alola · Volcano (dark biome); alive 21/21 at tick 187;
//                      1 other living mon in the centre 60% at tick 60 and tick 187
// At capture time the tool records the actual worldSeed and #where text and hard-asserts only that biome.png's
// #where differs from game.png's; expectedWhereA/B are informational (a drift becomes a warning).
const SIM = {
  rngSeed: 0x712c,
  seedB: 0x84ae,
  starter: 'popplio',
  starterName: 'Popplio',
  stepMs: 15.625,
  startFrames: 64,
  gameFrames: 200,
  preClickFrames: 16,
  settleFrames: 8,
  settlePasses: 4,
  castAfter: 4,
  castMaxWaitFrames: 6,
  quiescentMs: 250,
  expectedWhereA: 'Alola · Route',
  expectedWhereB: 'Alola · Volcano',
};

// Shot matrix: 9 shots, dpr 1, one pass per set. mobile implies touch; desktop is neither.
// Order: menu shots, game, game-360, battle (slot-1 cast, captured at castFrame + 4), biome (seed B, must be a
// different #where from game.png), settings (overlay open at frame 200 + 2 frames), motion (reduced motion on
// seed A), mobile-landscape.
const SHOTS = [
  { name: 'start.png', width: 1280, height: 800, dpr: 1, mobile: false, touch: false, game: false, frames: SIM.startFrames, tier: 'required' },
  { name: 'start-360.png', width: 360, height: 640, dpr: 1, mobile: true, touch: true, game: false, frames: SIM.startFrames, tier: 'required' },
  { name: 'game.png', width: 1280, height: 800, dpr: 1, mobile: false, touch: false, game: true, frames: SIM.gameFrames, seed: 'A', tier: 'required' },
  { name: 'game-360.png', width: 360, height: 640, dpr: 1, mobile: true, touch: true, game: true, frames: SIM.gameFrames, seed: 'A', tier: 'required' },
  { name: 'battle.png', width: 1280, height: 800, dpr: 1, mobile: false, touch: false, game: true, frames: SIM.gameFrames, seed: 'A', battle: true, tier: 'required' },
  { name: 'biome.png', width: 1280, height: 800, dpr: 1, mobile: false, touch: false, game: true, frames: SIM.gameFrames, seed: 'B', tier: 'recommended' },
  { name: 'settings.png', width: 1280, height: 800, dpr: 1, mobile: false, touch: false, game: true, frames: SIM.gameFrames, seed: 'A', settings: true, tier: 'required' },
  { name: 'motion.png', width: 1280, height: 800, dpr: 1, mobile: false, touch: false, game: true, frames: SIM.gameFrames, seed: 'A', motion: true, tier: 'recommended' },
  { name: 'mobile-landscape.png', width: 844, height: 390, dpr: 1, mobile: true, touch: true, game: true, frames: SIM.gameFrames, seed: 'A', tier: 'optional' },
];

// DOM contrast sample selectors (leaf-2 §4.5). #logo is excluded: its backdrop is canvas + gradient, not a colour.
const MENU_SELECTORS = ['#menu .panel .btn.primary', '#brBtn', '#lanBtn', '#watchBtn', '#dailyBtn', '#teamBtn', '#menu .hint', '#menu .pickTop .chosen', '#menu .pickTop .btn', '#profileBox'];
const GAME_SELECTORS = [
  '#meName',
  '#meLv',
  '#hpText',
  '#me .abl',
  '#meStatus',
  '#me #where',
  '#me .bag .btn',
  '.move',
  '#lb h3',
  '#lb li',
  '#myRank',
  '#tools button',
  '#dodgeBtn',
  '#areaSign',
  '#toast',
  '#dialog',
  '#settings b',
  '#settings .btn',
  '#settings label',
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

function withTimeout(promise, ms, what) {
  let timer = null;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${what} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// ---------- CLI, baseline guard, preflight ----------

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.exitCode = 2;
  }
}

const USAGE_HINT = 'Usage: node tools/shots.mjs --out <dir> [options] (see --help)';
const usageError = msg => new UsageError(`${msg}\n${USAGE_HINT}`);

const USAGE = `Usage: node tools/shots.mjs --out <dir> [options]

Deterministic V1 screenshot capture (9 shots, dpr 1, Tier-0 virtual-clock + seeded-PRNG harness).
Boots server.mjs on an ephemeral port and drives headless Chrome over a private CDP client.

  --out <dir>              output directory (required, created if missing; "before" paths and
                           directories holding a .baseline marker are refused unless --allow-baseline)
  --repeat <n>             integer >= 1, default 1; any value >= 2 runs the determinism gate: a second
                           pass in a fresh temp profile must match every sha256 and L1 state field
  --allow-fallback-font    block fonts.googleapis.com / fonts.gstatic.com, skip the webfont requirement
                           and label the set font=fallback (not comparable with font-loaded captures)
  --keep-repeat            keep the second-pass temp directory when the determinism gate fails
  --allow-baseline         explicitly allow writing into a "before" directory or a .baseline directory
                           (docs/screenshots/before and docs/screenshots/after stay refused: historical M5.4 set)
  --json                   emit one JSON summary document on stdout instead of human rows
  --help, -h               print this help and exit 0

Shots (all into <dir> plus meta.json):
  start.png 1280x800, start-360.png 360x640, game.png 1280x800, game-360.png 360x640, battle.png 1280x800,
  biome.png 1280x800, settings.png 1280x800, motion.png 1280x800, mobile-landscape.png 844x390.
Exit codes: 0 ok, 1 capture/verification failure, 2 usage, baseline refusal or missing data.`;

function parseArgs(argv) {
  const opts = { out: null, repeat: 1, allowFallbackFont: false, keepRepeat: false, allowBaseline: false, json: false, help: false };
  if (argv.includes('--help') || argv.includes('-h')) return { ...opts, help: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : null;
    const value = () => {
      if (inline !== null) {
        if (!inline) throw usageError(`${name} needs a value`);
        return inline;
      }
      const v = argv[++i];
      if (v === undefined) throw usageError(`${name} needs a value`);
      return v;
    };
    switch (name) {
      case '--out':
        opts.out = value();
        break;
      case '--repeat': {
        const raw = value();
        if (!/^\d+$/.test(raw) || Number(raw) < 1) throw usageError(`--repeat must be an integer >= 1 (got "${raw}")`);
        opts.repeat = Number(raw);
        break;
      }
      case '--allow-fallback-font':
        opts.allowFallbackFont = true;
        break;
      case '--keep-repeat':
        opts.keepRepeat = true;
        break;
      case '--allow-baseline':
        opts.allowBaseline = true;
        break;
      case '--json':
        opts.json = true;
        break;
      default:
        throw usageError(`unknown argument: ${arg}`);
    }
  }
  if (!opts.out) throw usageError('--out <dir> is required (there is no default output directory)');
  return opts;
}

function resolveOut(out, allowBaseline) {
  const abs = path.resolve(ROOT, out);
  const rel = path.relative(ROOT, abs);
  for (const legacy of LEGACY_DIRS) {
    if (abs === legacy || abs.startsWith(legacy + path.sep)) {
      throw usageError(`refusing to write into ${out}: historical M5.4 set; use docs/screenshots/v1/... instead`);
    }
  }
  const beforeSegment = /(^|[\\/])before([\\/]|$)/i;
  const hasBefore = beforeSegment.test(out) || beforeSegment.test(rel);
  const hasMarker = fs.existsSync(path.join(abs, '.baseline'));
  if ((hasBefore || hasMarker) && !allowBaseline) {
    throw usageError(
      `refusing to write into baseline directory ${out} (${hasBefore ? 'the path has a "before" segment' : 'it holds a .baseline marker'}); pass --allow-baseline to capture a baseline on purpose`,
    );
  }
  return abs;
}

function preflight() {
  if (!fs.existsSync(path.join(ROOT, 'data/game.json'))) throw usageError('data/game.json is missing; run npm run fetch first (data, sprites and items are generated, not committed)');
  const spriteDir = path.join(ROOT, 'public/sprites');
  const pngs = fs.existsSync(spriteDir) ? fs.readdirSync(spriteDir).filter(f => f.toLowerCase().endsWith('.png')) : [];
  if (!pngs.length) throw usageError('public/sprites has no PNG files; run npm run fetch first');
  const itemDir = path.join(ROOT, 'public/items');
  const items = fs.existsSync(itemDir) ? fs.readdirSync(itemDir).filter(f => !f.startsWith('.')) : [];
  if (!items.length) throw usageError('public/items is empty; run npm run fetch first');
}

// ---------- HTTP server (ephemeral port) ----------

async function startServer() {
  const child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: '0', QUIET: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', d => (out += d));
  child.stderr.on('data', d => (out += d));
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server.mjs printed no READY line in 20 s:\n${out}`)), 20000);
    child.stdout.on('data', () => {
      const m = out.match(/READY (\d+)/);
      if (m) {
        clearTimeout(timer);
        resolve(+m[1]);
      }
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server.mjs exited (${code}) before READY:\n${out}`));
    });
  });
  return {
    child,
    port,
    // stdin `quit` is the portable stop path on Windows, where kill() alone leaves the process to the OS.
    stop: () => {
      child.stdin.end('quit\n');
      setTimeout(() => child.kill(), 2000).unref();
    },
  };
}

// ---------- Private CDP client ----------

async function openChrome(width, height, dpr, { blockedUrls = [], ignoreUrls = [] } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-shots-'));
  const chrome = spawn(
    CHROME,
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
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const cleanupProfile = () => {
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      // Windows can hold the profile for a moment; it is in the temp directory either way.
    }
  };
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 150 && !fs.existsSync(portFile); i++) await sleep(100);
    if (!fs.existsSync(portFile)) throw new Error('Chrome did not start: no DevToolsActivePort after 15 s');
    const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
    await new Promise((res, rej) => {
      ws.once('open', res);
      ws.once('error', rej);
    });
    ws.on('error', () => {}); // late socket errors after close must not surface as unhandled 'error' events

    let id = 0;
    const pending = new Map();
    const errors = [];
    const net = { req: new Map(), bad: [], failures: [], total: 0, lastActivity: Date.now() };
    let version = null;
    let loads = 0;
    const ignoredLogUrl = u => !!u && ignoreUrls.some(re => re.test(u));

    ws.on('message', raw => {
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails || {};
        errors.push(`${d.text || 'exception'} ${d.exception?.description || ''}`.trim());
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        const text = (m.params.args || [])
          .map(a => a.value ?? a.description ?? a.type ?? '')
          .join(' ')
          .trim();
        errors.push(`console.error: ${text}`);
      } else if (m.method === 'Log.entryAdded') {
        const e = m.params.entry || {};
        if (e.level === 'error' && !ignoredLogUrl(e.url)) errors.push(`log: ${e.text || 'error'}${e.url ? ' @ ' + e.url : ''}`);
      } else if (m.method === 'Page.loadEventFired') {
        loads++;
      } else if (m.method === 'Network.requestWillBeSent') {
        net.req.set(m.params.requestId, m.params.request?.url || '');
        net.total++;
        net.lastActivity = Date.now();
      } else if (m.method === 'Network.responseReceived') {
        const r = m.params.response || {};
        if (r.status >= 400) net.bad.push({ url: r.url || '', status: r.status });
        net.lastActivity = Date.now();
      } else if (m.method === 'Network.loadingFinished') {
        net.req.delete(m.params.requestId);
        net.lastActivity = Date.now();
      } else if (m.method === 'Network.loadingFailed') {
        net.failures.push({ url: net.req.get(m.params.requestId) || '', errorText: m.params.errorText || 'failed', blockedReason: m.params.blockedReason || null });
        net.req.delete(m.params.requestId);
        net.lastActivity = Date.now();
      }
      const p = m.id !== undefined ? pending.get(m.id) : null;
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.rej(new Error(`${p.method}: ${m.error.message}`));
      else p.res(m.result);
    });

    const send = (method, params = {}, sessionId) =>
      new Promise((res, rej) => {
        const n = ++id;
        pending.set(n, { res, rej, method });
        ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
      });

    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params = {}) => send(method, params, sessionId);
    await page('Page.enable');
    await page('Runtime.enable');
    await page('Network.enable');
    await page('Network.setCacheDisabled', { cacheDisabled: true });
    if (blockedUrls.length) await page('Network.setBlockedURLs', { urls: blockedUrls });
    await page('Log.enable');
    try {
      version = (await send('Browser.getVersion')).product || null;
    } catch {
      version = null;
    }

    const evaluate = async expression => {
      const r = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate failed');
      return r.result?.value;
    };
    const metrics = (w, h, d, mobile = false) => page('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: d, mobile });
    // CDP: maxTouchPoints must be omitted (or > 0) when disabling; 0 fails "Touch points must be greater than 0".
    const setTouch = enabled => page('Emulation.setTouchEmulationEnabled', enabled ? { enabled: true, maxTouchPoints: 1 } : { enabled: false });
    const setMedia = features => page('Emulation.setEmulatedMedia', { features });
    const addInitScript = async source => (await page('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
    const removeInitScript = identifier => page('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    const clearStorage = origin => page('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage' });

    const goto = async (url, timeout = MAX_WAIT_MS) => {
      const cap = Math.min(timeout, MAX_WAIT_MS);
      const loadMark = loads;
      const nav = await withTimeout(page('Page.navigate', { url }), cap, `Page.navigate ${url}`);
      if (nav?.errorText) throw new Error(`navigation failed (${nav.errorText}): ${url}`);
      const until = Date.now() + cap;
      for (;;) {
        if (loads > loadMark) {
          try {
            if ((await evaluate('document.readyState')) === 'complete') return;
          } catch {
            // the new document is still committing: try again
          }
        }
        if (Date.now() > until) throw new Error(`page did not fire load within ${cap} ms: ${url}`);
        await sleep(50);
      }
    };
    const screenshot = async () => {
      const r = await withTimeout(page('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false }), MAX_WAIT_MS, 'Page.captureScreenshot');
      return Buffer.from(r.data, 'base64');
    };

    const network = {
      get total() {
        return net.total;
      },
      get bad() {
        return net.bad;
      },
      get failures() {
        return net.failures;
      },
      get req() {
        return net.req;
      },
      get lastActivity() {
        return net.lastActivity;
      },
      mark: () => ({ total: net.total, bad: net.bad.length, failures: net.failures.length }),
      since: mark => ({ requests: net.total - mark.total, bad: net.bad.slice(mark.bad), failures: net.failures.slice(mark.failures) }),
      quiescent: async (ms = SIM.quiescentMs, timeout = 15000) => {
        const cap = Math.min(timeout, MAX_WAIT_MS);
        const until = Date.now() + cap;
        for (;;) {
          if (net.req.size === 0 && Date.now() - net.lastActivity >= ms) return;
          if (Date.now() > until) {
            throw new Error(`network not quiescent after ${cap} ms: ${net.req.size} request(s) in flight (${[...net.req.values()].slice(0, 3).join(', ')})`);
          }
          await sleep(25);
        }
      },
    };

    const close = async () => {
      try {
        await withTimeout(page('Page.close'), 2000, 'Page.close');
      } catch {
        // already gone
      }
      try {
        ws.close();
      } catch {
        // already closed
      }
      const exited = new Promise(r => chrome.once('exit', r));
      chrome.kill();
      await Promise.race([exited, sleep(3000)]);
      cleanupProfile();
    };

    return {
      evaluate,
      metrics,
      setTouch,
      setMedia,
      addInitScript,
      removeInitScript,
      clearStorage,
      goto,
      screenshot,
      send: page,
      page,
      errors,
      markErrors: () => errors.length,
      errorsSince: mark => errors.slice(mark),
      network,
      get version() {
        return version;
      },
      close,
    };
  } catch (e) {
    try {
      chrome.kill();
    } catch {
      // already dead
    }
    cleanupProfile();
    throw e;
  }
}

// ---------- Tier-0 capture harness (injected once per pass, runs before any page script) ----------

function captureHarness({ seed, stepMs, starter }) {
  return `(() => {
  const C = (window.__vc = {
    seed: ${Number(seed)}, step: ${Number(stepMs)}, now: 0, frame: 0, frozen: true, quietRandom: false, quietLeft: -1, sampleRate: 0,
    queue: new Map(), timers: new Map(), seq: 0, stop: null, mode: 'frame', worldSeed: null, dateBase: 1767225600000,
  });
  const nativeRaf = window.requestAnimationFrame.bind(window);
  const makeRng = s => {
    let a = s >>> 0;
    const step = x => {
      x = (x + 0x6d2b79f5) | 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return [x, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
    };
    return { next: () => { const r = step(a); a = r[0]; return r[1]; }, peek: () => step(a)[1], state: () => a };
  };
  let rng = makeRng(C.seed);
  // Learn the AudioContext sample rate so quietRandom can swallow exactly audio.start()'s noise-buffer draws
  // (audio.js: len = sampleRate * 0.5 draws right after constructing the AudioContext) and nothing else.
  const NativeAC = window.AudioContext || window.webkitAudioContext;
  if (NativeAC) {
    const WrappedAC = function (...args) {
      const ctx = new NativeAC(...args);
      try { C.sampleRate = ctx.sampleRate || 0; } catch {}
      return ctx;
    };
    WrappedAC.prototype = NativeAC.prototype;
    try { window.AudioContext = WrappedAC; if (window.webkitAudioContext) window.webkitAudioContext = WrappedAC; } catch {}
  }
  C.reseed = s => { rng = makeRng(s); };
  C.setSeed = s => { C.seed = s >>> 0; C.reseed(C.seed); };
  C.peek = () => rng.peek();
  // Seeded mulberry32 replaces Math.random. After the #offlineBtn reseed, quietRandom returns 0.5 for the audio
  // noise draws without consuming the stream, then switches itself off so the World's randomSeed() draw is the
  // predicted peek() - even though the window bubble listener only runs after start() returns.
  Math.random = () => {
    if (C.quietRandom) {
      if (C.quietLeft < 0) C.quietLeft = Math.ceil((C.sampleRate || 0) * 0.5);
      if (C.quietLeft > 0) {
        C.quietLeft--;
        if (C.quietLeft === 0) C.quietRandom = false;
        return 0.5;
      }
      C.quietRandom = false;
    }
    return rng.next();
  };
  try { Object.defineProperty(performance, 'now', { value: () => C.now, configurable: true, writable: true }); } catch {}
  Date.now = () => C.dateBase + Math.floor(C.now);
  window.requestAnimationFrame = cb => { const id = ++C.seq; C.queue.set(id, cb); return id; };
  window.cancelAnimationFrame = id => { C.queue.delete(id); };
  window.setTimeout = (fn, ms = 0, ...args) => { const id = ++C.seq; C.timers.set(id, { fn, args, due: C.now + Math.max(0, +ms || 0), every: 0 }); return id; };
  window.clearTimeout = id => { C.timers.delete(id); };
  window.setInterval = (fn, ms = 0, ...args) => { const id = ++C.seq; const every = Math.max(1, +ms || 0); C.timers.set(id, { fn, args, due: C.now + every, every }); return id; };
  window.clearInterval = id => { C.timers.delete(id); };
  C.fireTimers = () => {
    for (;;) {
      let bestId = 0, best = null;
      for (const [id, t] of C.timers)
        if (t.due <= C.now && (!best || t.due < best.due || (t.due === best.due && id < bestId))) { best = t; bestId = id; }
      if (!best) return;
      if (best.every) best.due += best.every; else C.timers.delete(bestId);
      try { typeof best.fn === 'function' ? best.fn(...best.args) : (0, eval)(String(best.fn)); } catch (e) { console.error('[vc] timer:', e && e.message); }
    }
  };
  C.tick = () => {
    C.frame++;
    C.now = C.frame * C.step;
    C.fireTimers();
    const cbs = [...C.queue.values()];
    C.queue.clear();
    for (const cb of cbs) { try { cb(C.now); } catch (e) { console.error('[vc] raf:', e && e.message); } }
    if (C.stop && C.stop()) C.frozen = true;
  };
  const drive = () => { nativeRaf(drive); if (!C.frozen && C.queue.size) C.tick(); };
  nativeRaf(drive);
  C.runUntil = (expr, mode) => { C.mode = mode || 'frame'; C.stop = new Function('return (' + expr + ')'); C.frozen = false; };
  C.extend = n => {
    if (C.mode === 'loop') C.runUntil('window.__pokeio && window.__pokeio.frames >= ' + ((window.__pokeio?.frames || 0) + n), 'loop');
    else C.runUntil('window.__vc.frame >= ' + (C.frame + n), 'frame');
  };
  C.freeze = () => { C.frozen = true; };
  C.settled = () => new Promise(res => nativeRaf(() => nativeRaf(() => res(true))));
  C.info = () => ({ now: C.now, frame: C.frame, frozen: C.frozen, queued: C.queue.size, timers: C.timers.size, worldSeed: C.worldSeed, nextSeed: (C.peek() * 2 ** 31) | 0, rngState: rng.state() });
  document.addEventListener('click', e => {
    if (e.target && e.target.closest && e.target.closest('#offlineBtn')) { C.reseed(C.seed); C.quietRandom = true; C.quietLeft = -1; C.worldSeed = (C.peek() * 2 ** 31) | 0; }
  }, true);
  window.addEventListener('click', () => { C.quietRandom = false; C.quietLeft = -1; }, false);
  try {
    let reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch {}
    localStorage.clear();
    localStorage.setItem('settings', JSON.stringify({ music: 0, sfx: 0, particles: 'high', shake: false, motion: reduce, names: true, quiet: false }));
    localStorage.setItem('sp', ${JSON.stringify(starter)});
    localStorage.setItem('shiny', '0');
  } catch {}
  const injectStyle = () => {
    if (!document.documentElement || document.getElementById('vc-style')) return;
    const s = document.createElement('style');
    s.id = 'vc-style';
    s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
    (document.head || document.documentElement).append(s);
  };
  const obs = new MutationObserver(injectStyle);
  obs.observe(document, { childList: true, subtree: true });
  injectStyle();
  // Lazy <img loading="lazy"> requests stall in headless once the frozen virtual clock stops the page from asking
  // for animation frames: Chrome starts them, then waits for a life-cycle frame that never arrives, so network
  // quiescence is unreachable. Make images eager (property + attribute) so off-screen picker art loads normally.
  try {
    Object.defineProperty(HTMLImageElement.prototype, 'loading', { configurable: true, get: () => 'eager', set() {} });
  } catch {}
  const eager = root => {
    if (!root || !root.querySelectorAll) return;
    for (const img of root.querySelectorAll('img[loading="lazy"]')) img.setAttribute('loading', 'eager');
    if (root.tagName === 'IMG' && root.getAttribute('loading') === 'lazy') root.setAttribute('loading', 'eager');
  };
  const obsEager = new MutationObserver(recs => {
    for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1) eager(n);
  });
  obsEager.observe(document, { childList: true, subtree: true });
  eager(document);
})();`;
}

// ---------- Page helpers (every wait is capped at 30 s real time) ----------

async function waitFor(page, expr, ms, what) {
  const cap = Math.min(ms, MAX_WAIT_MS);
  const until = Date.now() + cap;
  for (;;) {
    try {
      if (await page.evaluate(expr)) return;
    } catch {
      // mid-navigation or transient evaluate failure: retry until the deadline
    }
    if (Date.now() > until) {
      const errs = page.errors.slice(-5);
      throw new Error(`timed out after ${cap} ms waiting for ${what}${errs.length ? `; page errors: ${errs.join(' | ')}` : ''}`);
    }
    await sleep(50);
  }
}

async function runUntil(page, expr, mode, ms, what) {
  await page.evaluate(`__vc.runUntil(${JSON.stringify(expr)}, ${JSON.stringify(mode)}), true`);
  await waitFor(page, '!!(window.__vc && window.__vc.frozen === true)', ms, `${what} (frozen at ${expr})`);
}

async function extendFrames(page, n) {
  await page.evaluate(`__vc.extend(${Number(n)}), true`);
  await waitFor(page, '!!(window.__vc && window.__vc.frozen === true)', MAX_WAIT_MS, `virtual clock extension of ${n} frame(s)`);
}

// Two native rAFs, capped at 30 s real time (a hidden tab that stops firing rAF fails loudly instead of hanging).
const settled = page => withTimeout(page.evaluate('__vc.settled()'), MAX_WAIT_MS, '__vc.settled()');

async function waitForFont(page, allowFallback) {
  if (allowFallback) return { family: FONT_FAMILY, loaded: false, fallback: true };
  const expr = `(async () => {
    try { await document.fonts.ready; } catch {}
    const faces = [...document.fonts].map(f => ({ family: f.family, weight: f.weight, status: f.status }));
    let forced = [];
    try { forced = (await document.fonts.load('10px "${FONT_FAMILY}"', 'PokéIO ABC 0123')).map(f => f.status); } catch {}
    const loaded = faces.some(f => /press start 2p/i.test(f.family) && f.status === 'loaded') || forced.includes('loaded');
    return { loaded, faces: faces.length, forced };
  })()`;
  const until = Date.now() + 15000;
  for (;;) {
    let r = null;
    try {
      r = await withTimeout(page.evaluate(expr), 5000, 'font probe');
    } catch {
      // document swapping, or font queries stalled: retry until the 15 s deadline
    }
    if (r && r.loaded) return { family: FONT_FAMILY, loaded: true, fallback: false };
    if (Date.now() > until) {
      throw new Error(`webfont "${FONT_FAMILY}" did not load within 15000 ms (Google Fonts unreachable or blocked); re-run with --allow-fallback-font to capture and label the monospace fallback`);
    }
    await sleep(150);
  }
}

async function waitForChosen(page, starterName, ms) {
  const until = Date.now() + Math.min(ms, MAX_WAIT_MS);
  let last = { exists: false, matched: false, text: null };
  for (;;) {
    let r = null;
    try {
      r = await page.evaluate(PRE_PROBE_EXPR);
    } catch {
      r = null;
    }
    if (r) {
      if (!r.chosenExists) return { exists: false, matched: false, text: null };
      const text = r.chosenText || '';
      last = { exists: true, matched: text.toLowerCase().startsWith(starterName.toLowerCase()), text };
      if (last.matched) return last;
    }
    if (Date.now() > until) return last;
    await sleep(100);
  }
}

const PRE_PROBE_EXPR = `(() => {
  const pb = document.querySelector('#profileBox');
  const ch = document.querySelector('#menu .chosen');
  return {
    profileBox: pb ? (pb.textContent || '').trim() : null,
    chosenExists: !!ch,
    chosenText: ch ? (ch.textContent || '').trim() : null,
  };
})()`;

// Battle probe: slot-1 cooldown mask height (baseline writes inline height %) + optional V1 FX telemetry.
const BATTLE_PROBE_EXPR = `(() => {
  const p = window.__pokeio || {};
  const move = document.querySelector('#moves .move:nth-child(1)');
  const cdEl = move ? move.querySelector('.cd') : null;
  const cdHeight = cdEl ? (parseFloat(cdEl.style.height) || 0) : 0;
  let fx = null;
  try {
    let t = typeof p.fxEvents === 'number' ? p.fxEvents : p.fx;
    if (t === undefined && p.renderer) t = p.renderer.fx;
    if (typeof t === 'number') fx = t;
    else if (Array.isArray(t)) fx = t.length;
    else if (t && typeof t === 'object') fx = Object.values(t).filter(v => typeof v === 'number').reduce((a, b) => a + b, 0);
  } catch { fx = null; }
  return {
    frames: typeof p.frames === 'number' ? p.frames : null,
    vcFrame: window.__vc ? window.__vc.frame : null,
    cdHeight,
    cdInline: cdEl ? cdEl.style.height || '' : null,
    fx,
    slot1Label: (move ? (move.querySelector('.ty') || { textContent: '' }).textContent : '').trim(),
    slot1Text: (move ? move.textContent || '' : '').trim().replace(/\\s+/g, ' '),
  };
})()`;

// Aim probe: use the nearest living non-player mon when the page exposes snapshot/renderer data (V1 may add
// __pokeio.renderer/mons; the baseline exposes neither), otherwise a fixed offset from centre. Either way the
// point is clamped to the clear centre box [W/2 +- 200] x [H/2 +- 150].
const AIM_PROBE_EXPR = `(() => {
  const W = window.innerWidth, H = window.innerHeight;
  const p = window.__pokeio || {};
  let mons = [], me = null, cam = null;
  try {
    const r = p.renderer || null;
    if (r && r.cam && Number.isFinite(r.cam.x) && Number.isFinite(r.cam.y) && Number.isFinite(r.cam.z)) cam = { x: r.cam.x, y: r.cam.y, z: r.cam.z };
    const snap = p.snap || (r && r.snap) || null;
    if (snap && Array.isArray(snap.p)) mons = snap.p;
    if (Array.isArray(p.mons)) mons = p.mons;
    me = p.me || (snap && snap.me) || null;
  } catch { me = null; }
  let nearest = null;
  if (cam && mons.length) {
    for (const m of mons) {
      if (!m || m.d || m.dead || !Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
      if (me && m.id === me.id) continue;
      const sx = (m.x - cam.x) * cam.z + W / 2, sy = (m.y - cam.y) * cam.z + H / 2;
      if (sx < 0 || sy < 0 || sx > W || sy > H) continue;
      const d = Math.hypot(sx - W / 2, sy - H / 2);
      if (!nearest || d < nearest.d) nearest = { x: sx, y: sy, d };
    }
  }
  const box = { x0: W / 2 - 200, x1: W / 2 + 200, y0: H / 2 - 150, y1: H / 2 + 150 };
  const raw = nearest ? { x: nearest.x, y: nearest.y } : { x: W / 2 + 80, y: H / 2 - 120 };
  return {
    x: Math.round(Math.min(box.x1, Math.max(box.x0, raw.x))),
    y: Math.round(Math.min(box.y1, Math.max(box.y0, raw.y))),
    source: nearest ? 'page-nearest-mon' : 'fallback-centre-offset',
    box,
  };
})()`;

function parseMoveKind(label) {
  const s = String(label || '').trim();
  if (!s) return null;
  const head = s.split(/\s*[·|:]\s*|\s{2,}/)[0].trim();
  return head ? head.split(/\s+/)[0].toUpperCase() : null;
}

// ---------- DOM state collection (contrast samples + assertions), run while frozen ----------

function collectExpr(shot) {
  const selectors = shot.game ? GAME_SELECTORS : MENU_SELECTORS;
  return `(() => {
  const parse = s => {
    const m = /rgba?\\(([^)]+)\\)/.exec(s || '');
    if (!m) return null;
    const p = m[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const over = (top, bottom) => {
    const a = top[3] + bottom[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [0, 1, 2].map(i => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
  };
  const effectiveBg = el => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
    }
    const body = parse(getComputedStyle(document.body).backgroundColor);
    let acc = body && body[3] >= 1 ? body : null;
    for (let i = layers.length - 1; i >= 0; i--) acc = acc ? over(layers[i], acc) : layers[i][3] >= 1 ? layers[i] : null;
    return acc;
  };
  const contrast = [];
  const selectors = ${JSON.stringify(selectors)};
  outer: for (const sel of selectors) {
    for (const el of document.querySelectorAll(sel)) {
      const vis = el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : !!el.getClientRects().length;
      if (!vis) continue;
      const cs = getComputedStyle(el);
      const bg = effectiveBg(el);
      const text = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
      contrast.push({ selector: sel, text, fg: cs.color, bg: bg ? 'rgba(' + bg.map((v, i) => (i < 3 ? Math.round(v) : +v.toFixed(3))).join(', ') + ')' : null, fontSizePx: parseFloat(cs.fontSize), fontWeight: parseInt(cs.fontWeight, 10) || 400 });
      if (contrast.length >= 60) break outer;
    }
  }
  const $ = s => document.querySelector(s);
  const textOf = el => (el ? (el.textContent || '').trim() : null);
  const menu = $('#menu'), hud = $('#hud'), settings = $('#settings'), death = $('#death'), whereEl = $('#where');
  const moves = [...document.querySelectorAll('#moves .move')];
  const firstMove = moves[0] || null;
  const active = document.activeElement;
  const hoveredEl = document.querySelector('.btn:hover, .move:hover, .mon:hover');
  const visible = el => !!el && !el.hidden && (el.checkVisibility ? el.checkVisibility() : !!el.getClientRects().length);
  return {
    contrast,
    viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio },
    media: { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, pointerCoarse: matchMedia('(pointer: coarse)').matches, hoverNone: matchMedia('(hover: none)').matches },
    chosen: textOf($('#menu .chosen')),
    where: textOf(whereEl),
    overflow: { docScrollWidth: document.documentElement.scrollWidth, docClientWidth: document.documentElement.clientWidth, docScrollHeight: document.documentElement.scrollHeight, docClientHeight: document.documentElement.clientHeight },
    hud: {
      menuExists: !!menu,
      menuHidden: menu ? !!menu.hidden : null,
      menuScrollTop: menu ? menu.scrollTop : null,
      hudExists: !!hud,
      hudHidden: hud ? !!hud.hidden : null,
      deathExists: !!death,
      deathHidden: death ? !!death.hidden : null,
      settingsExists: !!settings,
      settingsHidden: settings ? !!settings.hidden : null,
    },
    meName: textOf($('#meName')),
    moves: {
      count: moves.length,
      slot1Text: firstMove ? (firstMove.textContent || '').replace(/\\s+/g, ' ').trim() : null,
      slot1Ty: firstMove && firstMove.querySelector('.ty') ? (firstMove.querySelector('.ty').textContent || '').trim() : null,
      cdHeights: moves.map(b => { const c = b.querySelector('.cd'); return c ? c.style.height || null : null; }),
    },
    menuVisible: visible(menu),
    hudVisible: visible(hud),
    hovered: hoveredEl ? hoveredEl.id || hoveredEl.className || hoveredEl.tagName.toLowerCase() : null,
    activeElement: active ? active.id || active.tagName.toLowerCase() : null,
    activeIsChat: active === $('#chatIn'),
    dataset: { motion: document.documentElement.dataset.motion === undefined ? null : document.documentElement.dataset.motion },
    settingsValues: settings && !settings.hidden ? {
      motion: $('#setMotion') ? !!$('#setMotion').checked : null,
      shake: $('#setShake') ? !!$('#setShake').checked : null,
      particles: $('#setParticles') ? $('#setParticles').value : null,
      music: $('#setMusic') ? +$('#setMusic').value : null,
      sfx: $('#setSfx') ? +$('#setSfx').value : null,
    } : null,
  };
})()`;
}

// ---------- Asset failure policy ----------

function classifyNet(shotNet, shot, allowFallbackFont) {
  const pathname = u => {
    try {
      return new URL(u).pathname;
    } catch {
      return String(u || '');
    }
  };
  const entries = [];
  for (const f of shotNet.failures) entries.push({ kind: 'failure', url: f.url || '', why: f.errorText || f.blockedReason || 'failed' });
  for (const b of shotNet.bad) entries.push({ kind: 'bad', url: b.url || '', why: `HTTP ${b.status}`, status: b.status });
  const warnings = [];
  const netWarnings = [];
  const serious = [];
  const fatal = [];
  for (const e of entries) {
    const p = pathname(e.url);
    if (FONT_HOST_RE.test(e.url) && allowFallbackFont) {
      warnings.push(`font host blocked: ${e.url} (${e.why})`);
      netWarnings.push({ url: e.url, why: e.why });
      continue;
    }
    if (WARN_PATTERNS.some(re => re.test(p))) {
      warnings.push(`${p} ${e.why}`);
      netWarnings.push({ url: e.url, why: e.why });
      continue;
    }
    serious.push(e);
    if (FATAL_PATTERNS.some(re => re.test(p))) fatal.push(e);
  }
  if (fatal.length) {
    const urls = [...new Set(fatal.map(e => pathname(e.url)))];
    const spriteFailures = fatal.filter(e => /\/sprites\//.test(pathname(e.url))).length;
    throw new Error(
      `${shot.name}: missing assets (${urls.length} unique URL(s), ${spriteFailures} sprite failure(s), first: ${urls.slice(0, 3).join(', ')}: ${fatal[0].why}); run npm run fetch (sprites/items/data are generated, not committed)`,
    );
  }
  const fontHosts = serious.filter(e => FONT_HOST_RE.test(e.url));
  if (fontHosts.length) {
    throw new Error(
      `${shot.name}: webfont host request failed (${fontHosts[0].url}: ${fontHosts[0].why}); fix the network or re-run with --allow-fallback-font to capture and label the monospace fallback`,
    );
  }
  for (const e of serious) {
    const w = `non-fatal network issue: ${pathname(e.url)} ${e.why}`;
    warnings.push(w);
    netWarnings.push({ url: e.url, why: e.why });
  }
  return {
    warnings,
    netWarnings,
    bad: serious.filter(e => e.kind === 'bad').map(e => ({ url: e.url, status: e.status })),
    failures: serious.filter(e => e.kind === 'failure').map(e => ({ url: e.url, why: e.why })),
  };
}

// ---------- PNG sanity (stats from tools/visual-check.mjs) ----------

function verifyPng(shot, viewport, buf) {
  const stats = pngStats(buf);
  const problems = [];
  if (stats.bytes < MIN_BYTES) problems.push(`bytes ${stats.bytes} < ${MIN_BYTES}`);
  if (stats.width !== shot.width || stats.height !== shot.height) problems.push(`PNG ${stats.width}x${stats.height} != requested ${shot.width}x${shot.height}`);
  if (viewport && (stats.width !== viewport.innerWidth || stats.height !== viewport.innerHeight))
    problems.push(`PNG ${stats.width}x${stats.height} != viewport ${viewport.innerWidth}x${viewport.innerHeight}`);
  if (stats.depth !== 8) problems.push(`bit depth ${stats.depth} != 8`);
  if (stats.colorType !== 2 && stats.colorType !== 6) problems.push(`colour type ${stats.colorType} is not RGB(2) or RGBA(6)`);
  if (!(stats.exactColours > 8)) problems.push(`exactColours ${stats.exactColours} <= 8`);
  if (!(stats.distinctIdatBytes > 8)) problems.push(`distinctIdatBytes ${stats.distinctIdatBytes} <= 8`);
  if (stats.crcOk === false) problems.push('PNG CRC check failed');
  if (problems.length) throw new Error(`${shot.name}: PNG sanity failed: ${problems.join('; ')}`);
  return stats;
}

// ---------- Per-shot capture ----------

// Network settle: only extend virtual frames when new requests arrived since the barrier (or the previous
// pass), so a quiescent page stays on the canonical frame 200.
async function settleNetwork(page) {
  await page.network.quiescent(SIM.quiescentMs, 15000);
  let settleMark = page.network.mark();
  let passes = 0;
  for (let pass = 1; pass <= SIM.settlePasses; pass++) {
    if (page.network.since(settleMark).requests === 0) break;
    passes = pass;
    settleMark = page.network.mark();
    await extendFrames(page, SIM.settleFrames);
    await page.network.quiescent(SIM.quiescentMs, 15000);
  }
  return passes;
}

// Scripted slot-1 cast: aim (mouseMoved) -> hold Digit1 -> advance one virtual frame at a time until the cast
// is observable (.cd height set, or V1 FX telemetry increased), release, then advance to castFrame + 4.
async function captureBattle(page, shot) {
  const aim = await page.evaluate(AIM_PROBE_EXPR);
  const before = await page.evaluate(BATTLE_PROBE_EXPR);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: aim.x, y: aim.y, button: 'none', buttons: 0, pointerType: 'mouse' });
  await settled(page);
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: '1', code: 'Digit1', windowsVirtualKeyCode: 49, nativeVirtualKeyCode: 49 });
  await settled(page);
  let prev = before;
  let probe = before;
  let castFrame = null;
  let castObserved = false;
  let detectedBy = 'none';
  let steps = 0;
  for (let i = 0; i < SIM.castMaxWaitFrames; i++) {
    const target = (probe.frames ?? shot.frames) + 1;
    await runUntil(page, `window.__pokeio && window.__pokeio.frames >= ${target}`, 'loop', MAX_WAIT_MS, `${shot.name}: battle cast frame ${target}`);
    steps++;
    probe = await page.evaluate(BATTLE_PROBE_EXPR);
    const cdCast = probe.cdHeight > 0;
    const fxCast = prev.fx !== null && probe.fx !== null && probe.fx > prev.fx;
    if (cdCast || fxCast) {
      castObserved = true;
      detectedBy = cdCast && fxCast ? 'cd+fx' : cdCast ? 'cd' : 'fx';
      castFrame = probe.frames ?? target;
      break;
    }
    prev = probe;
  }
  if (castFrame === null) castFrame = probe.frames ?? shot.frames;
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '1', code: 'Digit1', windowsVirtualKeyCode: 49, nativeVirtualKeyCode: 49 });
  await settled(page);
  await runUntil(page, `window.__pokeio && window.__pokeio.frames >= ${castFrame + SIM.castAfter}`, 'loop', MAX_WAIT_MS, `${shot.name}: battle cast +${SIM.castAfter} frames`);
  await page.network.quiescent(SIM.quiescentMs, 15000);
  const after = await page.evaluate(BATTLE_PROBE_EXPR);
  const slot1Label = after.slot1Label || before.slot1Label || '';
  const kind = parseMoveKind(slot1Label);
  return {
    aim,
    castFrame,
    castObserved,
    detectedBy,
    framesAdvanced: steps,
    framesAtCapture: after.frames,
    cdHeight: after.cdHeight,
    cdInline: after.cdInline,
    fxBefore: before.fx,
    fxAfter: after.fx,
    slot1Label,
    kind,
    beam: kind === 'BEAM' || /\bBEAM\b/.test(slot1Label.toUpperCase()),
  };
}

async function captureShot(page, shot, ctx) {
  const { url, outDir, opts } = ctx;
  const origin = new URL(url).origin;
  const mediaFeatures = [
    { name: 'prefers-reduced-motion', value: shot.motion ? 'reduce' : 'no-preference' },
    { name: 'prefers-color-scheme', value: 'light' },
    { name: 'forced-colors', value: 'none' },
  ];
  await page.clearStorage(origin);
  await page.metrics(shot.width, shot.height, shot.dpr, shot.mobile);
  await page.setTouch(shot.touch);
  await page.setMedia(mediaFeatures);
  const errMark = page.markErrors();
  const netMark = page.network.mark();
  await page.goto(url, MAX_WAIT_MS);
  await waitFor(page, "!!(window.__pokeio && document.querySelector('#menu') && !document.querySelector('#menu').hidden)", 15000, `${shot.name}: start screen (window.__pokeio + visible #menu)`);
  const font = await waitForFont(page, opts.allowFallbackFont);
  await page.network.quiescent(SIM.quiescentMs, 15000);

  // Pre-click preconditions: fresh profile text and the pinned partner (only asserted where the elements exist).
  const warnings = [];
  const pre = await page.evaluate(PRE_PROBE_EXPR);
  if (pre.profileBox !== null && pre.profileBox !== '' && !(/^Pokédex 0 seen/.test(pre.profileBox) && /\b0 caught\b/.test(pre.profileBox))) {
    throw new Error(`${shot.name}: state mismatch: #profileBox is not a fresh profile: "${pre.profileBox}"`);
  }
  if (pre.profileBox === null) warnings.push('#profileBox not found (menu summary selector changed)');
  let chosenInfo = null;
  if (pre.chosenExists) {
    chosenInfo = await waitForChosen(page, SIM.starterName, 5000);
    if (!chosenInfo.matched) throw new Error(`${shot.name}: state mismatch: #menu .chosen shows "${chosenInfo.text}" instead of ${SIM.starterName} (localStorage.sp pin not honoured)`);
  } else {
    warnings.push('#menu .chosen not found (picker markup differs; starter pin still applied through localStorage.sp)');
  }

  let settlePasses = 0;
  let battle = null;
  if (shot.game) {
    await waitFor(page, '!!window.__pokeio', 15000, `${shot.name}: window.__pokeio`);
    const f0 = await page.evaluate('window.__vc ? window.__vc.frame : 0');
    await runUntil(page, `__vc.frame >= ${f0 + SIM.preClickFrames}`, 'frame', MAX_WAIT_MS, `${shot.name}: ${SIM.preClickFrames}-frame pre-click settle`);
    await page.network.quiescent(SIM.quiescentMs, 15000);
    if (shot.seed === 'B') await page.evaluate(`__vc.setSeed(${Number(SIM.seedB)}), true`);
    const clicked = await page.evaluate("(() => { const b = document.querySelector('#offlineBtn'); if (!b) return false; b.click(); return true; })()");
    if (!clicked) throw new Error(`${shot.name}: #offlineBtn not found`);
    await page.evaluate(`__vc.runUntil(${JSON.stringify(`window.__pokeio && window.__pokeio.frames >= ${shot.frames}`)}, 'loop'), true`);
    await waitFor(
      page,
      `!!(window.__pokeio && window.__pokeio.frames >= ${shot.frames} && window.__vc && window.__vc.frozen === true)`,
      MAX_WAIT_MS,
      `${shot.name}: game frame barrier ${shot.frames} (__pokeio.frames >= ${shot.frames} && __vc.frozen)`,
    );
    settlePasses = await settleNetwork(page);
    if (shot.battle) {
      battle = await captureBattle(page, shot);
      if (!battle.beam) warnings.push(`slot 1 is "${battle.slot1Label || '?'}" (kind ${battle.kind || '?'}), not BEAM; battle.png captured anyway`);
    } else if (shot.settings) {
      const opened = await page.evaluate("(() => { const b = document.querySelector('#settingsBtn'); if (!b) return false; b.click(); return true; })()");
      if (!opened) throw new Error(`${shot.name}: #settingsBtn not found`);
      await waitFor(page, "!!(document.querySelector('#settings') && !document.querySelector('#settings').hidden)", 5000, `${shot.name}: #settings visible after #settingsBtn click`);
      await extendFrames(page, 2);
      await page.network.quiescent(SIM.quiescentMs, 15000);
    }
  } else {
    await runUntil(page, `__vc.frame >= ${shot.frames}`, 'frame', MAX_WAIT_MS, `${shot.name}: start frame barrier ${shot.frames}`);
    await page.network.quiescent(SIM.quiescentMs, 15000);
    await page.evaluate("(() => { const m = document.querySelector('#menu'); if (m) m.scrollTop = 0; if (document.scrollingElement) document.scrollingElement.scrollTop = 0; return true; })()");
  }

  await settled(page);
  const state = await page.evaluate(collectExpr(shot));
  const vc = await page.evaluate('__vc.info()');
  const poke = await page.evaluate(
    '({ playableMs: window.__pokeio.playableMs ?? null, frames: window.__pokeio.frames ?? null, sprites: window.__pokeio.sprites ?? null, frameMs: window.__pokeio.frameMs ?? null, motion: window.__pokeio.motion === undefined ? null : window.__pokeio.motion })',
  );
  const shotNet = page.network.since(netMark);
  const shotErrors = page.errorsSince(errMark);

  const media = state.media;
  const viewport = state.viewport;
  const moves = state.moves;
  const slot1Label = moves.slot1Ty || '';
  const kind = parseMoveKind(slot1Label || moves.slot1Text || '');
  const settingsOpen = state.hud.settingsExists ? !state.hud.settingsHidden : false;
  const problems = [];
  if (viewport.innerWidth !== shot.width || viewport.innerHeight !== shot.height) problems.push(`viewport ${viewport.innerWidth}x${viewport.innerHeight} != ${shot.width}x${shot.height}`);
  if (Math.abs(viewport.dpr - shot.dpr) > 1e-6) problems.push(`viewport dpr ${viewport.dpr} != ${shot.dpr}`);
  if (state.hovered) problems.push(`:hover matched .btn/.move/.mon (${state.hovered}) while frozen`);
  if (state.activeIsChat) problems.push('document.activeElement is #chatIn');
  if (shot.game) {
    if (!state.hud.hudExists || state.hud.hudHidden) problems.push('#hud missing or hidden');
    if (!state.meName) problems.push('#meName is empty');
    if (!state.hud.deathExists || !state.hud.deathHidden) problems.push('#death missing or visible');
    if (state.hud.menuHidden !== true) problems.push('#menu is not hidden during play');
    if (!(moves.count >= 1)) problems.push('#moves .move count < 1');
    if (!(moves.slot1Text || '').length) problems.push('first #moves .move has no text');
    if (moves.slot1Ty !== null && !String(moves.slot1Ty).length) problems.push('first #moves .move .ty is empty');
    if (shot.settings) {
      if (!state.hud.settingsExists || state.hud.settingsHidden) problems.push('#settings missing or hidden');
      if (!state.settingsValues) problems.push('#settings control values not readable');
    } else if (!state.hud.settingsExists || !state.hud.settingsHidden) problems.push('#settings missing or visible on a non-settings shot');
    if (shot.motion) {
      if (media.reducedMotion !== true) problems.push('motion.png without prefers-reduced-motion: reduce');
      if (poke.motion !== null && !poke.motion) problems.push(`__pokeio.motion is falsy (${JSON.stringify(poke.motion)})`);
      if (state.dataset.motion !== null && state.dataset.motion !== 'reduce') problems.push(`documentElement.dataset.motion is "${state.dataset.motion}", expected "reduce"`);
    }
    if (shot.seed === 'B') {
      const other = ctx.whereByShot['game.png'];
      if (other && state.where && other === state.where) problems.push(`biome.png same biome as game.png ("${state.where}")`);
    }
  } else {
    if (!state.menuVisible || state.hud.menuHidden) problems.push('#menu missing or hidden');
    if (state.hud.menuScrollTop !== 0) problems.push(`#menu scrollTop is ${state.hud.menuScrollTop}, expected 0`);
  }
  if (problems.length) throw new Error(`${shot.name}: state mismatch: ${problems.join('; ')}`);

  const expectedWhere = shot.seed === 'B' ? SIM.expectedWhereB : shot.game ? SIM.expectedWhereA : '';
  const whereExpected = shot.game && expectedWhere ? state.where === expectedWhere : null;
  if (whereExpected === false) warnings.push(`#where "${state.where}" differs from the scanned expected "${expectedWhere}" (sim or #where format changed?)`);
  if (shot.game && media.pointerCoarse !== shot.touch) warnings.push(`(pointer: coarse) is ${media.pointerCoarse} while touch emulation asked for ${shot.touch}`);

  const assetCheck = classifyNet(shotNet, shot, opts.allowFallbackFont);
  warnings.push(...assetCheck.warnings);
  if (shotErrors.length) throw new Error(`${shot.name}: page errors (${shotErrors.length}): ${shotErrors.slice(0, 5).join(' | ')}`);

  const buf = await page.screenshot();
  const stats = verifyPng(shot, viewport, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  fs.writeFileSync(path.join(outDir, shot.name), buf);

  const stateRecord = {
    menuVisible: state.menuVisible,
    menuHidden: state.hud.menuHidden,
    menuScrollTop: state.hud.menuScrollTop,
    hudExists: state.hud.hudExists,
    hudHidden: state.hud.hudHidden,
    hudVisible: state.hudVisible,
    deathExists: state.hud.deathExists,
    deathHidden: state.hud.deathHidden,
    settingsExists: state.hud.settingsExists,
    settingsHidden: state.hud.settingsHidden,
    settingsOpen,
    meName: state.meName || null,
    profileBox: pre.profileBox,
    chosen: state.chosen || null,
    chosenMatched: chosenInfo ? chosenInfo.matched : null,
    where: state.where || null,
    whereExpected,
    moves: {
      count: moves.count,
      slot1Text: moves.slot1Text,
      slot1Ty: moves.slot1Ty,
      kind,
      beam: kind === 'BEAM' || /\bBEAM\b/.test(String(slot1Label || moves.slot1Text || '').toUpperCase()),
      cdHeights: moves.cdHeights,
    },
    hovered: state.hovered,
    activeElement: state.activeElement,
    reducedMotion: media.reducedMotion,
    pointerCoarse: media.pointerCoarse,
    hoverNone: media.hoverNone,
    datasetMotion: state.dataset.motion,
    motionProbe: poke.motion,
    settingsValues: state.settingsValues || null,
    battle: battle || null,
    settlePasses,
    pageErrorCount: shotErrors.length,
  };
  if (whereExpected !== null) stateRecord.whereMatchesScan = whereExpected;

  const record = {
    name: shot.name,
    tier: shot.tier,
    width: shot.width,
    height: shot.height,
    dpr: shot.dpr,
    mobile: shot.mobile,
    touch: shot.touch,
    frames: poke.frames ?? null,
    vcFrame: vc.frame,
    nowMs: vc.now,
    playableMs: poke.playableMs ?? null,
    sprites: poke.sprites ?? null,
    starter: SIM.starter,
    seed: vc.worldSeed ?? null,
    rngSeed: shot.game && shot.seed === 'B' ? SIM.seedB : SIM.rngSeed,
    virtualStepMs: SIM.stepMs,
    bytes: buf.length,
    sha256,
    colourType: stats.colorType,
    bitDepth: stats.depth,
    exactColours: stats.exactColours,
    distinctIdatBytes: stats.distinctIdatBytes,
    font: { family: font.family, loaded: font.loaded, fallback: font.fallback },
    media: { reducedMotion: media.reducedMotion, pointerCoarse: media.pointerCoarse, hoverNone: media.hoverNone },
    viewport: { innerWidth: viewport.innerWidth, innerHeight: viewport.innerHeight, dpr: viewport.dpr },
    chosen: state.chosen || null,
    where: state.where || null,
    overflow: state.overflow,
    hud: state.hud,
    state: stateRecord,
    network: { requests: shotNet.requests, bad: assetCheck.bad, failures: assetCheck.failures, warnings: assetCheck.netWarnings },
    warnings,
    dom: { contrast: state.contrast },
  };
  if (shot.game) ctx.whereByShot[shot.name] = record.where;
  return record;
}

// ---------- Pass, meta, repeat gate, output ----------

async function capturePass(url, outDir, opts) {
  const ignoreUrls = [...WARN_LOG_RES, ...(opts.allowFallbackFont ? [FONT_HOST_RE] : [])];
  const page = await openChrome(SHOTS[0].width, SHOTS[0].height, SHOTS[0].dpr, { blockedUrls: opts.allowFallbackFont ? FONT_HOSTS : [], ignoreUrls });
  let initId = null;
  try {
    initId = await page.addInitScript(captureHarness({ seed: SIM.rngSeed, stepMs: SIM.stepMs, starter: SIM.starter }));
    const ctx = { url, outDir, opts, whereByShot: {} };
    const shots = [];
    for (const shot of SHOTS) shots.push(await captureShot(page, shot, ctx));
    return buildMeta(shots, { repeat: opts.repeat, font: shots[0].font, chrome: { bin: CHROME, version: page.version || null }, capturedAt: new Date().toISOString() });
  } finally {
    if (initId) {
      try {
        await page.removeInitScript(initId);
      } catch {
        // the browser is closing anyway
      }
    }
    await page.close();
  }
}

function buildMeta(shots, { repeat, font, chrome, capturedAt }) {
  const game = shots.find(s => s.name === 'game.png');
  const biome = shots.find(s => s.name === 'biome.png');
  return {
    tool: 'shots.mjs',
    version: 3,
    seed: game ? game.seed : null,
    seedB: biome ? biome.seed : null,
    starter: SIM.starter,
    starterName: SIM.starterName,
    frames: { start: SIM.startFrames, game: SIM.gameFrames },
    gameFrames: SIM.gameFrames,
    virtualStepMs: SIM.stepMs,
    preClickFrames: SIM.preClickFrames,
    repeat,
    font,
    capturedAt,
    chrome,
    node: process.version,
    protocol: {
      rngSeed: SIM.rngSeed,
      seedB: SIM.seedB,
      settleFrames: SIM.settleFrames,
      settlePasses: SIM.settlePasses,
      castAfter: SIM.castAfter,
      quiescentMs: SIM.quiescentMs,
      expectedWhereA: SIM.expectedWhereA || null,
      expectedWhereB: SIM.expectedWhereB || null,
    },
    shots,
    totals: {
      shots: shots.length,
      errors: shots.reduce((n, s) => n + (s.state?.pageErrorCount || 0), 0),
      httpBad: shots.reduce((n, s) => n + (s.network?.bad?.length || 0), 0),
      failed: shots.reduce((n, s) => n + (s.network?.failures?.length || 0), 0),
    },
  };
}

function shotL1Mismatch(a, b) {
  const fields = [];
  const cmp = (name, x, y) => {
    if (x !== y) fields.push(name);
  };
  cmp('seed', a.seed, b.seed);
  cmp('starter', a.starter, b.starter);
  cmp('where', a.where, b.where);
  cmp('media.reducedMotion', a.media?.reducedMotion, b.media?.reducedMotion);
  cmp('chosen', a.chosen, b.chosen);
  cmp('settingsOpen', a.state?.settingsOpen ?? false, b.state?.settingsOpen ?? false);
  return fields;
}

function writeMeta(outDir, meta) {
  fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
}

function outLabel(dir) {
  const rel = path.relative(ROOT, dir);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : dir;
}

function formatRow(r) {
  const sha = String(r.sha256 || '').slice(0, 16);
  return `${r.name.padEnd(20)} ${`${r.width}x${r.height}`} dpr ${r.dpr} ${String(r.bytes).padStart(7)} bytes colour ${r.colourType} colours ${r.exactColours} sha256 ${sha}… seed ${r.seed ?? '-'} font ${r.font.fallback ? 'fallback' : 'loaded'} where "${r.where ?? ''}"  ok`;
}

function repeatLines(meta, rows) {
  const lines = [];
  for (const r of rows) {
    if (r.identical) lines.push(`DETERMINISM shot=${r.name} identical=true sha256=${r.a}`);
    else lines.push(`DETERMINISM shot=${r.name} identical=false sha256=${r.a} other=${r.b} state=${r.stateMismatch.join(',') || 'none'}`);
  }
  const info = meta.repeatInfo;
  lines.push(`DETERMINISM identical=${info.identical}/${info.total} verdict=${info.verdict}${info.repeatDir ? ` repeatDir=${info.repeatDir}` : ''}`);
  return lines;
}

// ---------- Main ----------

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const outDir = resolveOut(opts.out, opts.allowBaseline);
  preflight();
  if (!fs.existsSync(CHROME)) throw new Error(`Chrome binary not found: ${CHROME} (set CHROME_BIN to a Chrome or Chromium executable)`);
  const server = await startServer();
  const url = `http://127.0.0.1:${server.port}/`;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const meta = await capturePass(url, outDir, opts);
    writeMeta(outDir, meta);
    // An intentional baseline capture (--allow-baseline) leaves a one-line do-not-overwrite marker so later runs
    // without the flag refuse this directory.
    if (opts.allowBaseline) {
      const marker = path.join(outDir, '.baseline');
      if (!fs.existsSync(marker)) fs.writeFileSync(marker, 'do not overwrite: baseline screenshot set captured with tools/shots.mjs (pass --allow-baseline to recapture)\n');
    }
    let repeatRows = null;
    if (opts.repeat >= 2) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-shots-repeat-'));
      let bMeta;
      try {
        bMeta = await capturePass(url, tmp, opts);
        fs.writeFileSync(path.join(tmp, 'meta.json'), JSON.stringify(bMeta, null, 2) + '\n');
      } catch (e) {
        if (opts.keepRepeat) e.message = `${e.message}; repeat directory kept at ${tmp}`;
        else fs.rmSync(tmp, { recursive: true, force: true });
        throw e;
      }
      repeatRows = meta.shots.map((a, i) => {
        const b = bMeta.shots[i] || {};
        const stateMismatch = shotL1Mismatch(a, b);
        const sameSha = a.sha256 === b.sha256;
        return { name: a.name, identical: sameSha && stateMismatch.length === 0, a: a.sha256, b: b.sha256 || '', stateMismatch };
      });
      const identical = repeatRows.filter(r => r.identical).length;
      const pass = repeatRows.length === SHOTS.length && identical === repeatRows.length;
      const keep = !pass && opts.keepRepeat;
      if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
      meta.repeatInfo = { identical, total: repeatRows.length, verdict: pass ? 'PASS' : 'FAIL', ...(keep ? { repeatDir: tmp } : {}) };
      writeMeta(outDir, meta);
    }
    if (opts.json) {
      process.stdout.write(JSON.stringify(meta, null, 2) + '\n');
    } else {
      const lines = [];
      for (const r of meta.shots) lines.push(formatRow(r));
      for (const r of meta.shots) for (const w of r.warnings) lines.push(`warning ${r.name}: ${w}`);
      if (meta.font?.fallback) lines.push('font: fallback (webfont blocked; not comparable with font-loaded captures)');
      if (repeatRows) lines.push(...repeatLines(meta, repeatRows));
      lines.push(`${meta.shots.length}/${SHOTS.length} shots captured into ${outLabel(outDir)}`);
      process.stdout.write(lines.join('\n') + '\n');
    }
    if (meta.repeatInfo && meta.repeatInfo.verdict === 'FAIL') {
      const info = meta.repeatInfo;
      throw new Error(`repeat capture differs (${info.identical}/${info.total} shots identical); determinism gate failed${info.repeatDir ? `; repeat directory kept at ${info.repeatDir}` : ''}`);
    }
    return 0;
  } finally {
    server.stop();
    await sleep(300);
  }
}

main(process.argv.slice(2)).then(
  code => {
    process.exitCode = code || 0;
  },
  err => {
    console.error(`shots: ${err?.message || err}`);
    process.exitCode = err?.exitCode || 1;
  },
);
process.on('unhandledRejection', err => {
  console.error(`shots: unhandled rejection: ${err?.stack || err}`);
  process.exitCode = 1;
});
