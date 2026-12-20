// Frame budget: the renderer's per-frame cost for 30 entities in view, plus the live game loop's own rAF
// cadence (simulation, renderer and DOM HUD together) after starting the offline game in the same page. This
// drives the real Renderer /js/render.js on a harness loop against the real server, data and sprites, and then
// samples requestAnimationFrame intervals from the shipped `loop()` in public/js/main.js.
//
// Flags: --json, --plain, --save <file>, --compare <file>, --gate, --scenario base|night|rain|heavy, --self-test,
// --help. Exit codes: 0 gate pass, 1 gate fail or runtime error, 2 usage or baseline-file error.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = { width: 1280, height: 800, dpr: 1 };
const FRAMES = 360;
export const WARMUP = 24;
const ENTITIES = 30;
const TARGET = 16;
const VERSION = 2;
const SCENARIOS = ['base', 'night', 'rain', 'heavy', 'cave'];
const LIMITS = { frameP95: 16, frameP95Delta: 4, workP95: 16, workP95Delta: 5 };
const USAGE = 'usage: node tools/frame-budget.mjs [--json] [--plain] [--save <file>] [--compare <file>] [--gate] [--scenario base|night|rain|heavy|cave] [--self-test] [--help]';
const HELP = [
  USAGE,
  '',
  '  --json              print only the JSON result on stdout (diagnostics go to stderr)',
  '  --plain             set spriteStyle = "plain" on the Renderer when it exposes one',
  '  --save <file>       write the JSON result to <file>, relative to the current directory',
  '  --compare <file>    compare frame and work p95 against a baseline JSON (UTF-8 or UTF-16 with BOM)',
  '  --gate              record gate mode in config (the exit code always reflects the gate)',
  '  --scenario <name>   base | night | rain | heavy | cave (default: base)',
  '  --self-test         run pure helper assertions without launching the server or browser',
  '  --help              show this help and exit',
].join('\n');

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.mjs'], {
      cwd: ROOT,
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let settled = false,
      out = '';
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`server did not print READY within 20 s\n${out}`));
    }, 20000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ child, port: +m[1] });
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', d => process.stderr.write(d));
    child.once('exit', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY\n${out}`));
    });
  });
}

// Runs inside the page. First it stops the start screen's attract loop (one stub hop kills its rAF chain), then
// it boots the shipped World and Renderer, clusters 30 players around the camera and times draw() per frame.
async function measure(frames, entities, warmup, plain, scenario) {
  const realRaf = window.requestAnimationFrame.bind(window);
  await new Promise(res => {
    window.requestAnimationFrame = () => {
      window.requestAnimationFrame = realRaf;
      return 0;
    };
    realRaf(() => setTimeout(res, 50));
  });

  const { World } = await import('/shared/sim.js');
  const { prep } = await import('/shared/rules.js');
  const { Renderer } = await import('/js/render.js');
  const data = prep(await (await fetch('/data/game.json')).json());

  const world = new World(data, { seed: 20260226 });
  for (const id of [...world.players.keys()]) world.removePlayer(id);
  const me = world.addPlayer('Frame Budget', world.pick(world.starters), {});
  world.addBots(entities - 1);
  while (world.players.size > entities) world.removePlayer([...world.players.keys()].pop());

  const cx = Math.round(me.x),
    cy = Math.round(me.y),
    cols = 6;
  const others = [...world.players.values()].filter(p => p.id !== me.id);
  me.x = cx;
  me.y = cy;
  const rows = Math.ceil(others.length / cols);
  others.forEach((p, i) => {
    const col = i % cols,
      row = (i / cols) | 0;
    p.x = cx + (col - (cols - 1) / 2) * 140;
    p.y = cy + (row - (rows - 1) / 2) * 115;
    p.face = i % 2 ? 0.3 : Math.PI - 0.3;
    p.aim = p.face;
    p.vx = i % 3 ? 60 : 0;
    p.vy = i % 3 ? 20 : 0;
    if (i % 5 === 1) p.status = 'burn';
    if (i % 7 === 3) p.status = 'poison';
    if (i % 11 === 5) p.shiny = 1;
  });

  const canvas = document.querySelector('#game'),
    renderer = new Renderer(canvas, document.querySelector('#mini'), data);
  if (plain) {
    if (renderer.opts && typeof renderer.opts === 'object') renderer.opts.spriteStyle = 'plain';
    if ('spriteStyle' in renderer) renderer.spriteStyle = 'plain';
  }
  renderer.setMap(world.world);

  const orbs = 24;
  for (let i = 0; i < orbs; i++) world.spawnOrb(i % 4 ? 'e' : 'x', cx + ((i % 6) - 2.5) * 150, cy + (((i / 6) | 0) - 1.5) * 120, 1 + (i % 5));

  const snap = world.snapshot(),
    mine = world.mine(me),
    byId = new Map(snap.p.map(p => [p.id, p])),
    base = snap.p.map(p => [p.x, p.y]);
  if (scenario === 'night') snap.day = 0.15;
  else if (scenario === 'rain') {
    snap.day = 0.9;
    if (Array.isArray(snap.sky)) snap.sky = snap.sky.map(() => 'rain');
  } else if (scenario === 'heavy') {
    snap.day = 0.15;
    mine.biome = 5; // Cave vignette + night overlay + rain at once
    if (Array.isArray(snap.sky)) snap.sky = snap.sky.map(() => 'rain');
  } else if (scenario === 'cave') {
    snap.day = 0.95;
    mine.biome = 5; // Cave vignette with orb clear discs in daylight
  }

  const load = img =>
    new Promise(res => {
      if (!img || img.complete) return res();
      img.onload = img.onerror = () => res();
    });
  const loading = [];
  for (const p of snap.p) for (const sh of [0, 1]) for (const bk of [false, true]) loading.push(load(renderer.sprite(p.f, sh, bk)));
  await Promise.race([Promise.all(loading), new Promise(res => setTimeout(res, 5000))]);

  const kinds = [
    { k: 'melee', mv: 'tackle', t: 'normal', st: 1 },
    { k: 'beam', mv: 'thunderbolt', t: 'electric' },
    { k: 'aoe', mv: 'earthquake', t: 'ground' },
    { k: 'quake', mv: 'earthquake', t: 'ground' },
    { k: 'self', mv: 'recover', t: 'psychic', hl: 50 },
    { k: 'boom', mv: 'fire-blast', t: 'fire' },
    { k: 'dmg', mv: '', t: 'fire' },
    { k: 'ko', mv: '', t: 'normal' },
    { k: 'catch', mv: '', t: 'normal' },
    { k: 'pop', mv: 'water-gun', t: 'water' },
    { k: 'roll', mv: '', t: 'normal' },
    { k: 'splash', mv: '', t: 'water' },
    { k: 'rustle', mv: '', t: 'grass' },
    { k: 'lvl', mv: '', t: 'normal' },
    { k: 'evo', mv: '', t: 'normal' },
  ];
  const fxFor = (kind, p, i) => {
    const a = (i * 1.7) % (Math.PI * 2);
    const f = { ...kind, id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: +a.toFixed(2), r: p.r };
    if (kind.k === 'beam') f.l = 400;
    if (kind.k === 'boom' || kind.k === 'quake') f.r = 130;
    if (kind.k === 'aoe') f.r = 150;
    if (kind.k === 'dmg') f.v = 10 + (i % 40);
    if (kind.k === 'ko') f.sp = p.sp;
    if (kind.k === 'catch') f.x = Math.round(p.x);
    if (kind.k === 'pop') f.mv = 'water-gun';
    if (kind.k === 'roll') f.a = a;
    return f;
  };

  const step = (i, timed) => {
    const t = i / 60;
    snap.p.forEach((p, j) => {
      p.x = base[j][0] + Math.cos(t * 2 + j) * 9;
      p.y = base[j][1] + Math.sin(t * 1.7 + j * 0.7) * 6;
      p.mv = 1;
    });
    let t0 = 0,
      t1 = 0,
      t2 = 0;
    if (timed) t0 = performance.now();
    renderer.addFx(fxFor(kinds[i % kinds.length], snap.p[(i * 7) % snap.p.length], i), byId, mine.id);
    renderer.addFx(fxFor(kinds[(i + 5) % kinds.length], snap.p[(i * 13) % snap.p.length], i + 1), byId, mine.id);
    if (timed) {
      t1 = performance.now();
      renderer.draw(snap, mine, world.orbs, null, null);
      t2 = performance.now();
    } else renderer.draw(snap, mine, world.orbs, null, null);
    return { ingest: t1 - t0, draw: t2 - t1, frame: t2 - t0 };
  };

  // What the tab's frame clock does here with no canvas work: separates the 60 Hz vsync from what a full
  // headless (software raster) scene costs the compositor.
  const idle = [];
  await new Promise(res => {
    let last = 0,
      n = 0;
    const f = ts => {
      if (last) idle.push(ts - last);
      last = ts;
      if (++n < 61) realRaf(f);
      else res();
    };
    realRaf(f);
  });

  for (let i = 0; i < warmup; i++) {
    step(i, false);
    await new Promise(res => realRaf(res));
  }
  const cam = { x: renderer.cam.x, y: renderer.cam.y, z: renderer.cam.z },
    half = { x: renderer.W / 2 / cam.z, y: renderer.H / 2 / cam.z };
  const visible = snap.p.filter(p => !p.d && Math.abs(p.x - cam.x) < half.x && Math.abs(p.y - cam.y) < half.y).length;
  const orbView = [...world.orbs.values()].filter(o => Math.abs(o.x - cam.x) < half.x && Math.abs(o.y - cam.y) < half.y).length;

  const draw = [],
    ingest = [],
    frame = [],
    raf = [];
  let prev = 0,
    n = 0,
    parts = 0;
  await new Promise(resolve => {
    const loop = ts => {
      if (prev) raf.push(ts - prev);
      prev = ts;
      const r = step(n, true);
      ingest.push(r.ingest);
      frame.push(r.frame);
      draw.push(r.draw);
      n++;
      if (n < frames) realRaf(loop);
      else {
        parts = renderer.parts.length;
        resolve();
      }
    };
    realRaf(loop);
  });

  const imgs = [...renderer.imgs.values()];
  let prepStats = null,
    terrainStats = null;
  try {
    if (typeof renderer.prepStats === 'function') prepStats = renderer.prepStats() ?? null;
  } catch {
    prepStats = null;
  }
  try {
    if (typeof renderer.stats === 'function') terrainStats = renderer.stats() ?? null;
  } catch {
    terrainStats = null;
  }
  return {
    viewport: { w: renderer.W, h: renderer.H, dpr: renderer.dpr },
    frames: n,
    entities: { total: snap.p.length, visible },
    orbs: orbView,
    sprites: { cached: imgs.length, loaded: imgs.filter(i => i.complete && i.naturalWidth).length },
    parts,
    draw,
    ingest,
    frame,
    raf,
    idle,
    prepStats,
    terrainStats,
  };
}

function pct(xs, p) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b),
    i = (s.length - 1) * p,
    lo = Math.floor(i),
    hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
const f2 = x => +x.toFixed(2);
const stat = xs => ({ n: xs.length, p50: f2(pct(xs, 0.5)), p95: f2(pct(xs, 0.95)), max: f2(Math.max(...xs)) });

function parseArgs(argv) {
  const opts = { json: false, plain: false, gate: false, selfTest: false, help: false, save: null, compare: null, scenario: 'base' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--plain') opts.plain = true;
    else if (a === '--gate') opts.gate = true;
    else if (a === '--self-test') opts.selfTest = true;
    else if (a === '--help') opts.help = true;
    else if (a === '--save' || a === '--compare' || a === '--scenario') {
      const v = argv[i + 1];
      if (v === undefined || v === '' || v.startsWith('--')) return { ok: false, error: `${a} requires a value` };
      i++;
      if (a === '--save') opts.save = v;
      else if (a === '--compare') opts.compare = v;
      else if (!SCENARIOS.includes(v)) return { ok: false, error: `unknown scenario: ${v} (expected ${SCENARIOS.join('|')})` };
      else opts.scenario = v;
    } else return { ok: false, error: `unknown flag: ${a}` };
  }
  return { ok: true, opts };
}

// Baseline files from Windows PowerShell redirection are UTF-16LE with a BOM; accept UTF-8 with or without BOM.
function decodeBaseline(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder('utf-8').decode(b);
}

function parseBaselineText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`invalid JSON: ${err.message}`);
  }
  const frameP95 = data?.frame?.p95,
    workP95 = data?.work?.p95;
  if (typeof frameP95 !== 'number' || !Number.isFinite(frameP95)) throw new Error('baseline is missing numeric frame.p95');
  if (typeof workP95 !== 'number' || !Number.isFinite(workP95)) throw new Error('baseline is missing numeric work.p95');
  return { frameP95, workP95 };
}

function readBaselineFile(file) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err.message}`);
  }
  return parseBaselineText(decodeBaseline(buf));
}

function loadBaseline(file) {
  return readBaselineFile(path.resolve(process.cwd(), file));
}

function compareToBaseline(out, base, baselinePath) {
  const cur = { frameP95: out.frame.p95, workP95: out.work.p95 };
  const delta = { frameP95: f2(cur.frameP95 - base.frameP95), workP95: f2(cur.workP95 - base.workP95) };
  const hasWork = out.work.n > 0;
  const checks = {
    frameP95: cur.frameP95 <= LIMITS.frameP95,
    frameP95Delta: delta.frameP95 <= LIMITS.frameP95Delta,
    workP95: hasWork && cur.workP95 <= LIMITS.workP95,
    workP95Delta: hasWork && delta.workP95 <= LIMITS.workP95Delta,
  };
  return {
    baseline: baselinePath,
    base: { frameP95: base.frameP95, workP95: base.workP95 },
    current: cur,
    delta,
    limits: { ...LIMITS },
    checks,
    verdict: Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL',
  };
}

function classifyExit(out) {
  const ok =
    out.verdict === 'PASS' && (out.work.n === 0 || out.work.p95 <= TARGET) && out.offline?.started === true && out.offline?.error == null && (out.compare == null || out.compare.verdict === 'PASS');
  return ok ? 0 : 1;
}

function formatCompareLine(c) {
  return `PERF-COMPARE baseline=${c.baseline} frame_p95_ms=${c.current.frameP95} base_frame_p95_ms=${c.base.frameP95} frame_delta_ms=${c.delta.frameP95} frame_delta_limit_ms=${c.limits.frameP95Delta} work_p95_ms=${c.current.workP95} base_work_p95_ms=${c.base.workP95} work_delta_ms=${c.delta.workP95} work_delta_limit_ms=${c.limits.workP95Delta} frame_limit_ms=${c.limits.frameP95} work_limit_ms=${c.limits.workP95} verdict=${c.verdict}`;
}

function saveJson(file, out) {
  const full = path.resolve(process.cwd(), file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(out, null, 2) + '\n', 'utf8');
}

function printText(out, r, offline, url) {
  const compare = out.compare,
    ps = out.prepStats;
  console.log('pokeio frame budget: draw+fx cost of 30 entities in the real Renderer on a harness loop, plus the live offline game loop');
  console.log(`page    ${r.viewport.w}x${r.viewport.h} css px, dpr ${r.viewport.dpr}, headless Chrome over ${url}`);
  console.log(`scene   ${r.entities.visible}/${r.entities.total} players in view, ${r.orbs} orbs in view, 2 attack effects per frame, walk cycle on`);
  console.log(`draw    p50 ${out.draw.p50} ms   p95 ${out.draw.p95} ms   max ${out.draw.max} ms   (${out.draw.n} frames)`);
  console.log(`frame   p50 ${out.frame.p50} ms   p95 ${out.frame.p95} ms   max ${out.frame.max} ms   (addFx + draw)`);
  console.log(`ingest  p50 ${out.ingest.p50} ms   p95 ${out.ingest.p95} ms   (one addFx call)`);
  console.log(`rAF     p50 ${out.raf.p50} ms   p95 ${out.raf.p95} ms   max ${out.raf.max} ms   (${out.raf.n} intervals, frame drawn)`);
  console.log(`rAF idle p50 ${out.idle.p50} ms  p95 ${out.idle.p95} ms  (${out.idle.n} intervals, nothing drawn)`);
  console.log(`sprites ${r.sprites.loaded}/${r.sprites.cached} loaded, ${r.parts} particles live at the last frame`);
  if (ps && typeof ps === 'object')
    console.log(
      `SPRITES prepared=${ps.prepared ?? 0} variants=${ps.variants ?? 0} bytes=${ps.bytes ?? 0} hits=${ps.hits ?? 0} builds=${ps.builds ?? 0} max_variants=${ps.maxVariants ?? 0} max_bytes=${ps.maxBytes ?? 0}`,
    );
  console.log(
    `offline ${offline.started ? `started, ${offline.frames} frames` : offline.why}` +
      (offline.playableMs !== null ? `, playable ${offline.playableMs} ms` : '') +
      (offline.hudVisible ? ', HUD visible' : ', HUD hidden') +
      (offline.error ? `, loop error: ${offline.error.split('\n')[0]}` : ''),
  );
  if (out.live.n) console.log(`live    p50 ${out.live.p50} ms   p95 ${out.live.p95} ms   max ${out.live.max} ms   (${out.live.n} rAF intervals, offline game with HUD)`);
  if (out.work.n) console.log(`work    p50 ${out.work.p50} ms   p95 ${out.work.p95} ms   max ${out.work.max} ms   (${out.work.n} loop() main-thread frames incl. HUD)`);
  console.log('');
  console.log(
    `FRAME-BUDGET entities=${r.entities.visible} p50_ms=${out.frame.p50} p95_ms=${out.frame.p95} max_ms=${out.frame.max} target_ms=${TARGET} verdict=${out.verdict} margin_ms=${out.marginMs} sprites=${r.sprites.loaded} frames=${out.frames}`,
  );
  if (out.live.n)
    console.log(
      `LIVE-LOOP p50_ms=${out.live.p50} p95_ms=${out.live.p95} max_ms=${out.live.max} work_p50_ms=${out.work.p50} work_p95_ms=${out.work.p95} work_max_ms=${out.work.max} frames=${out.live.n} offline_frames=${offline.frames}`,
    );
  console.log('excludes  the simulation tick, Chrome raster/compositing and the display scanout from the harness number; the LIVE-LOOP row includes them in the offline game with the DOM HUD');
  if (compare) console.log(formatCompareLine(compare));
}

function runSelfTest() {
  let pass = 0,
    fail = 0;
  const assert = (name, cond, detail) => {
    if (cond) pass++;
    else {
      fail++;
      console.error(`FAIL ${name}${detail ? ` (${detail})` : ''}`);
    }
  };
  const throws = fn => {
    try {
      fn();
      return false;
    } catch {
      return true;
    }
  };

  const d = parseArgs([]);
  assert(
    'args: empty uses defaults',
    d.ok &&
      d.opts.json === false &&
      d.opts.plain === false &&
      d.opts.gate === false &&
      d.opts.selfTest === false &&
      d.opts.help === false &&
      d.opts.scenario === 'base' &&
      d.opts.save === null &&
      d.opts.compare === null,
  );
  const a = parseArgs(['--json', '--plain', '--gate', '--scenario', 'night', '--save', 'out/a.json', '--compare', 'base.json']);
  assert('args: full valid parse', a.ok && a.opts.json && a.opts.plain && a.opts.gate && a.opts.scenario === 'night' && a.opts.save === 'out/a.json' && a.opts.compare === 'base.json');
  for (const s of SCENARIOS) {
    const p = parseArgs(['--scenario', s]);
    assert(`args: scenario ${s}`, p.ok && p.opts.scenario === s);
  }
  assert('args: self-test and help flags', parseArgs(['--self-test', '--json']).opts.selfTest === true && parseArgs(['--help']).opts.help === true);
  assert('args: rejects unknown flag', parseArgs(['--bogus']).ok === false);
  assert('args: rejects missing --save value', parseArgs(['--save']).ok === false);
  assert('args: rejects missing --compare value', parseArgs(['--compare']).ok === false);
  assert('args: rejects missing --scenario value', parseArgs(['--scenario']).ok === false);
  assert('args: rejects flag as value', parseArgs(['--compare', '--scenario', 'night']).ok === false);
  assert('args: rejects unknown scenario', parseArgs(['--scenario', 'nope']).ok === false);

  const sample = '{"frame":{"p95":3.5},"work":{"p95":6.8}}';
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(sample, 'utf16le')]);
  const beBody = Buffer.from(sample, 'utf16le');
  beBody.swap16();
  const be = Buffer.concat([Buffer.from([0xfe, 0xff]), beBody]);
  const u8bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(sample, 'utf8')]);
  const u8 = Buffer.from(sample, 'utf8');
  assert('decode: UTF-16LE BOM', decodeBaseline(le) === sample);
  assert('decode: UTF-16BE BOM', decodeBaseline(be) === sample);
  assert('decode: UTF-8 BOM', decodeBaseline(u8bom) === sample);
  assert('decode: plain UTF-8', decodeBaseline(u8) === sample);
  const parsed = parseBaselineText(decodeBaseline(le));
  assert('parse: baseline numbers', parsed.frameP95 === 3.5 && parsed.workP95 === 6.8);
  assert(
    'parse: rejects invalid JSON',
    throws(() => parseBaselineText('{nope')),
  );
  assert(
    'parse: rejects missing frame.p95',
    throws(() => parseBaselineText('{"frame":{},"work":{"p95":1}}')),
  );
  assert(
    'parse: rejects missing work.p95',
    throws(() => parseBaselineText('{"frame":{"p95":1},"work":{}}')),
  );
  assert(
    'parse: rejects non-numeric p95',
    throws(() => parseBaselineText('{"frame":{"p95":"3"},"work":{"p95":1}}')),
  );
  const realPath = path.join(ROOT, '.cache', 'v1', 'frame-before.json');
  if (fs.existsSync(realPath)) {
    let real = null;
    try {
      real = readBaselineFile(realPath);
    } catch {
      real = null;
    }
    assert('real baseline: frame.p95 3.5 / work.p95 6.8', real !== null && real.frameP95 === 3.5 && real.workP95 === 6.8, real ? JSON.stringify(real) : 'unreadable');
  }

  const mk = (frameP95, workP95, workN = 180) => ({ frame: { p95: frameP95 }, work: { n: workN, p95: workP95 } });
  const base = { frameP95: 3.5, workP95: 6.8 };
  const c0 = compareToBaseline(mk(3.5, 6.8), base, '.cache/v1/frame-before.json');
  assert('compare: unchanged passes', c0.verdict === 'PASS' && c0.checks.frameP95 && c0.checks.frameP95Delta && c0.checks.workP95 && c0.checks.workP95Delta);
  assert(
    'compare: result shape',
    c0.baseline === '.cache/v1/frame-before.json' &&
      c0.base.frameP95 === 3.5 &&
      c0.base.workP95 === 6.8 &&
      c0.current.frameP95 === 3.5 &&
      c0.current.workP95 === 6.8 &&
      c0.delta.frameP95 === 0 &&
      c0.delta.workP95 === 0 &&
      c0.limits.frameP95 === 16 &&
      c0.limits.frameP95Delta === 4 &&
      c0.limits.workP95 === 16 &&
      c0.limits.workP95Delta === 5,
  );
  const cDeltaEdge = compareToBaseline(mk(7.5, 11.8), base, 'b');
  assert('compare: delta +4/+5 boundary passes', cDeltaEdge.verdict === 'PASS' && cDeltaEdge.delta.frameP95 === 4 && cDeltaEdge.delta.workP95 === 5);
  const cFrameAbs = compareToBaseline(mk(16, 6.8), { frameP95: 12, workP95: 6.8 }, 'b');
  assert('compare: frame absolute 16 passes', cFrameAbs.checks.frameP95 && cFrameAbs.verdict === 'PASS');
  const cWorkAbs = compareToBaseline(mk(3.5, 16), { frameP95: 3.5, workP95: 11 }, 'b');
  assert('compare: work absolute 16 passes', cWorkAbs.checks.workP95 && cWorkAbs.checks.workP95Delta && cWorkAbs.verdict === 'PASS');
  const cFrameOver = compareToBaseline(mk(16.01, 6.8), { frameP95: 12, workP95: 6.8 }, 'b');
  assert('compare: frame absolute >16 fails', cFrameOver.checks.frameP95 === false && cFrameOver.verdict === 'FAIL');
  const cWorkOver = compareToBaseline(mk(3.5, 16.01), { frameP95: 3.5, workP95: 11 }, 'b');
  assert('compare: work absolute >16 fails', cWorkOver.checks.workP95 === false && cWorkOver.verdict === 'FAIL');
  const cFrameDelta = compareToBaseline(mk(7.51, 6.8), base, 'b');
  assert('compare: frame delta 4.01 fails', cFrameDelta.delta.frameP95 === 4.01 && cFrameDelta.checks.frameP95Delta === false && cFrameDelta.verdict === 'FAIL');
  const cWorkDelta = compareToBaseline(mk(3.5, 11.81), base, 'b');
  assert('compare: work delta 5.01 fails', cWorkDelta.delta.workP95 === 5.01 && cWorkDelta.checks.workP95Delta === false && cWorkDelta.verdict === 'FAIL');
  const cNoWork = compareToBaseline(mk(3.5, 0, 0), base, 'b');
  assert('compare: work.n 0 fails work checks', cNoWork.checks.frameP95 && cNoWork.checks.frameP95Delta && !cNoWork.checks.workP95 && !cNoWork.checks.workP95Delta && cNoWork.verdict === 'FAIL');
  const cRound = compareToBaseline(mk(3.55, 6.8), base, 'b');
  assert('compare: delta rounded to 2dp', cRound.delta.frameP95 === 0.05);
  assert(
    'compare: text line format',
    formatCompareLine(c0) ===
      'PERF-COMPARE baseline=.cache/v1/frame-before.json frame_p95_ms=3.5 base_frame_p95_ms=3.5 frame_delta_ms=0 frame_delta_limit_ms=4 work_p95_ms=6.8 base_work_p95_ms=6.8 work_delta_ms=0 work_delta_limit_ms=5 frame_limit_ms=16 work_limit_ms=16 verdict=PASS',
  );

  const good = { verdict: 'PASS', work: { n: 180, p95: 6.8 }, offline: { started: true, error: null }, compare: null };
  assert('exit: all pass -> 0', classifyExit(good) === 0);
  assert('exit: frame verdict FAIL -> 1', classifyExit({ ...good, verdict: 'FAIL' }) === 1);
  assert('exit: work p95 16 -> 0', classifyExit({ ...good, work: { n: 180, p95: 16 } }) === 0);
  assert('exit: work p95 >16 -> 1', classifyExit({ ...good, work: { n: 180, p95: 16.01 } }) === 1);
  assert('exit: work.n 0 without compare -> 0', classifyExit({ ...good, work: { n: 0, p95: 0 } }) === 0);
  assert('exit: offline not started -> 1', classifyExit({ ...good, offline: { started: false, error: null } }) === 1);
  assert('exit: offline error -> 1', classifyExit({ ...good, offline: { started: true, error: 'boom' } }) === 1);
  assert('exit: compare FAIL -> 1', classifyExit({ ...good, compare: { verdict: 'FAIL' } }) === 1);
  assert('exit: compare PASS -> 0', classifyExit({ ...good, compare: { verdict: 'PASS' } }) === 0);

  return { pass, fail };
}

// Live page evidence: start the shipped offline game (the real loop and DOM HUD), wait until it is playable and
// running, then sample 180 rAF intervals from the page.
async function pageRun(browser, url) {
  await browser.goto(url);
  return browser.evaluate(`(async () => {
    const errs = [];
    addEventListener('error', e => errs.push(String((e.error && e.error.stack) || e.message)));
    addEventListener('unhandledrejection', e => errs.push('rejection: ' + String((e.reason && e.reason.message) || e.reason)));
    const waitFor = async (fn, ms) => {
      const until = performance.now() + ms;
      while (performance.now() < until && !fn() && !errs.length) await new Promise(r => setTimeout(r, 50));
    };
    await waitFor(() => !!window.__pokeio, 15000);
    const btn = document.getElementById('offlineBtn');
    if (!btn) return { started: false, why: 'no #offlineBtn' };
    btn.click();
    await waitFor(() => window.__pokeio.playableMs && window.__pokeio.sprites > 0 && window.__pokeio.frames >= 10, 15000);
    const live = [],
      work = [];
    await new Promise(resolve => {
      let prev = 0,
        n = 0;
      const tick = ts => {
        if (prev) live.push(ts - prev);
        work.push(window.__pokeio.frameMs || 0);
        prev = ts;
        if (++n < 181) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    const s = window.__pokeio || {};
    return {
      started: true,
      frames: s.frames ?? -1,
      playableMs: s.playableMs ?? null,
      sprites: s.sprites ?? 0,
      hudVisible: !document.getElementById('hud').hidden,
      error: errs[0] || null,
      live,
      work,
    };
  })()`);
}

async function run(opts, base) {
  let server, browser;
  const tStart = performance.now(),
    startedAt = new Date().toISOString();
  try {
    server = await startServer();
    const serverStartMs = f2(performance.now() - tStart);
    const url = `http://127.0.0.1:${server.port}/`;
    browser = await openBrowser(VIEW);
    const tLive = performance.now();
    const offline = await pageRun(browser, url);
    const liveMs = f2(performance.now() - tLive);
    const tHarness = performance.now();
    await browser.goto(url);
    const r = await browser.evaluate(`(${measure.toString()})(${FRAMES}, ${ENTITIES}, ${WARMUP}, ${JSON.stringify(opts.plain)}, ${JSON.stringify(opts.scenario)})`);
    const harnessMs = f2(performance.now() - tHarness);

    const out = {
      frames: r.frames,
      entities: r.entities,
      orbs: r.orbs,
      sprites: r.sprites,
      parts: r.parts,
      draw: stat(r.draw),
      frame: stat(r.frame),
      ingest: stat(r.ingest),
      raf: stat(r.raf),
      idle: stat(r.idle),
      offline,
      live: stat(offline.live || []),
      work: stat(offline.work || []),
    };
    if (r.entities.visible < ENTITIES) throw new Error(`scene covers ${r.entities.visible}/${ENTITIES} entities; refusing to quote it`);
    out.verdict = out.frame.p95 <= TARGET ? 'PASS' : 'FAIL';
    out.marginMs = f2(TARGET - out.frame.p95);

    const compare = base ? compareToBaseline(out, base, opts.compare) : null;
    const finishedAt = new Date().toISOString(),
      durationMs = f2(performance.now() - tStart);
    const prepStats = r.prepStats ?? null;
    const terrainStats = r.terrainStats ?? null;
    const offlineSummary = {
      started: offline.started === true,
      frames: offline.frames ?? null,
      playableMs: offline.playableMs ?? null,
      sprites: offline.sprites ?? 0,
      hudVisible: offline.hudVisible === true,
      error: offline.error ?? null,
    };

    out.tool = { name: 'frame-budget', version: VERSION };
    out.env = { node: process.version, platform: process.platform, arch: process.arch, cpus: os.cpus().length, totalmemMB: Math.round(os.totalmem() / 1048576), date: startedAt };
    out.config = {
      view: { ...VIEW },
      frames: FRAMES,
      entities: ENTITIES,
      warmup: WARMUP,
      targetMs: TARGET,
      plain: opts.plain,
      scenario: opts.scenario,
      gate: opts.gate,
      compare: opts.compare,
      save: opts.save,
      json: opts.json,
    };
    out.runs = [
      {
        run: 1,
        frames: out.frames,
        entities: out.entities,
        orbs: out.orbs,
        sprites: out.sprites,
        parts: out.parts,
        draw: out.draw,
        frame: out.frame,
        ingest: out.ingest,
        raf: out.raf,
        idle: out.idle,
        live: out.live,
        work: out.work,
        offline: offlineSummary,
        verdict: out.verdict,
        marginMs: out.marginMs,
      },
    ];
    out.timings = { startedAt, finishedAt, durationMs, serverStartMs, liveMs, harnessMs };
    out.prepStats = prepStats;
    out.terrainStats = terrainStats;
    out.compare = compare;
    out.exitCode = classifyExit(out);

    if (opts.json) console.log(JSON.stringify(out, null, 2));
    else printText(out, r, offline, url);
    if (opts.save) saveJson(opts.save, out);
    process.exitCode = out.exitCode;
  } finally {
    if (browser) await browser.close();
    if (server) server.child.kill();
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`error: ${parsed.error}`);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const opts = parsed.opts;
  if (opts.help) {
    console.log(HELP);
    return;
  }
  if (opts.selfTest) {
    const { pass, fail } = runSelfTest();
    console.log(`SELF-TEST pass=${pass} fail=${fail} verdict=${fail ? 'FAIL' : 'PASS'}`);
    process.exitCode = fail ? 1 : 0;
    return;
  }
  let base = null;
  if (opts.compare) {
    try {
      base = loadBaseline(opts.compare);
    } catch (err) {
      console.error(`error: cannot use baseline ${opts.compare}: ${err?.message ?? String(err)}`);
      process.exitCode = 2;
      return;
    }
  }
  try {
    await run(opts, base);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}

await main();
