// Wiring: data load, static files, one room, the tick interval and a graceful stop. The game rules live in
// shared/world/*, the socket contract in server/room.mjs and the file handler in server/static.mjs.
import http from 'node:http';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path, { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { World, starterList } from './shared/sim.js';
import { dailySeed, dailyStarters, dayKey, parseContract, contractFor } from './shared/daily.js';
import { makeStaticHandler } from './server/static.mjs';
import { createRoom } from './server/room.mjs';
import { createHealth, formatHealthLog } from './server/health.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// The floor is declared in package.json engines; say it plainly instead of failing with a cryptic error.
const NODE_MAJOR = +process.versions.node.split('.')[0];
if (NODE_MAJOR < 20) {
  console.error(`PokeIO needs Node 20 or newer (this is ${process.versions.node}).`);
  process.exit(1);
}
const MODE = process.env.MODE === 'br' ? 'br' : 'ffa',
  PORT = process.env.PORT === undefined ? 3000 : +process.env.PORT,
  MAX = 30,
  BOTS = +(process.env.BOTS ?? 20),
  TICK = 50,
  // N1: how long a disconnected player keeps its seat and progress for a reconnect (0 removes immediately).
  RESUME_MS = process.env.RESUME_MS === undefined ? 30000 : Math.max(0, +process.env.RESUME_MS || 0),
  // HOST=0.0.0.0 opens the page to other devices, for example to play on a phone.
  HOST = process.env.HOST || '127.0.0.1',
  HEALTH_LOG_MS = process.env.HEALTH_LOG === '0' ? 0 : Math.max(10, +(process.env.HEALTH_LOG_MS ?? 60000) || 60000);
// DATA lets tests boot against a fixture instead of the fetched data set. PORT=0 asks the OS for a free port.
const DATA = process.env.DATA ? path.resolve(process.env.DATA) : path.join(ROOT, 'data/game.json');
// SPRITES lets a test point the completeness check at a temporary directory.
const SPRITES = process.env.SPRITES ? path.resolve(process.env.SPRITES) : path.join(ROOT, 'public/sprites');

// A missing or corrupt data set is an instruction, not a stack trace: say what to run and stop before the port opens.
function loadData() {
  try {
    return JSON.parse(fs.readFileSync(DATA, 'utf8'));
  } catch (e) {
    const why = e.code === 'ENOENT' ? `${DATA} is missing` : e instanceof SyntaxError ? `${DATA} is not valid JSON (${e.message})` : `${DATA} cannot be read (${e.message})`;
    console.error(`PokeIO cannot start: ${why}.`);
    console.error('Run `npm run fetch` to download the game data from PokeAPI (one time, a few minutes), then start again.');
    process.exit(1);
  }
}

const data = loadData();

// A partial sprite set is a warning, never a failure: the game runs with placeholders.
function checkSprites() {
  const want = new Set(Object.values(data.pokemon).map(p => p.id)).size;
  let have = 0;
  try {
    have = fs.readdirSync(SPRITES).filter(f => f.endsWith('.png')).length;
  } catch {
    /* directory absent counts as zero */
  }
  if (have < want) console.warn(`PokeIO: ${have}/${want} sprites in ${SPRITES} — run \`npm run fetch\` to complete the set (the game still runs, with placeholders).`);
  return { have, want };
}
checkSprites();

const QUIET = process.env.QUIET === '1';
const TEAMS = process.env.TEAMS === '1';
// A daily server runs the same seed and starter set for everyone who connects today (UTC).
const DAILY = process.env.DAILY === '1';
const world = new World(data, { mode: MODE, quiet: QUIET, teams: TEAMS, seed: DAILY ? dailySeed() : undefined, trainers: process.env.TRAINERS !== '0' });
const room = createRoom({ world, mode: MODE, max: MAX, bots: BOTS, daily: DAILY, resumeMs: RESUME_MS });
const health = createHealth();
const healthExtra = () => {
  let bots = 0;
  for (const p of world.players.values()) if (p.bot && !p.wild && !p.npc) bots++;
  return {
    mode: MODE,
    players: room.clients.size,
    viewers: room.viewers.size,
    bots,
    orbs: world.orbs.size,
    stats: { ...room.stats },
  };
};
if (DAILY)
  console.log(
    `Daily challenge ${dayKey()} · starters ${dailyStarters(starterList(data))
      .map(sp => data.species[sp].n)
      .join(', ')}`,
  );
room.fillBots();

// The IPv4 addresses another device on the same Wi-Fi can open; the start screen turns one into a join link.
const lanUrls = port =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter(n => n && n.family === 'IPv4' && !n.internal)
    .map(n => `http://${n.address}:${port}`);
const serveStatic = makeStaticHandler({ root: ROOT });
const server = http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(health.snapshot(healthExtra())));
  }
  if (req.url.split('?')[0] === '/join') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ urls: HOST === '127.0.0.1' ? [] : lanUrls(server.address().port) }));
  }
  if (req.url.split('?')[0] === '/api/daily-contract') {
    let body;
    try {
      const day = dayKey();
      let contract = null,
        source = 'default';
      try {
        const file = join(ROOT, 'data', 'events', day.slice(0, 7) + '.json');
        const list = JSON.parse(readFileSync(file, 'utf8'));
        const entry = Array.isArray(list) ? list.find(e => e && typeof e === 'object' && e.day === day) : null;
        const parsed = entry ? parseContract(entry) : null;
        if (parsed) {
          contract = parsed;
          source = 'events';
        }
      } catch {
        /* missing or malformed month file: fall back to the default contract */
      }
      if (!contract) contract = contractFor(new Date());
      body = JSON.stringify({ day, contract, source });
    } catch {
      body = JSON.stringify({ day: dayKey(), contract: contractFor(new Date()), source: 'default' });
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(body);
  }
  serveStatic(req, res);
});
// Snapshots are JSON and compress ~4x: level 1 keeps the CPU cost near zero and the wire small on Wi-Fi.
const wss = new WebSocketServer({
  server,
  maxPayload: 4096,
  perMessageDeflate: { threshold: 0, zlibDeflateOptions: { level: 1, memLevel: 5, chunkSize: 8192 } },
});
wss.on('connection', ws => room.attach(ws));

const loop = setInterval(() => {
  // The game runs in the browser; the room only needs the CPU while someone is connected to it.
  if (!room.clients.size && !room.viewers.size && !room.held.size) return;
  const t0 = performance.now();
  try {
    room.tick(TICK / 1000);
  } catch (e) {
    health.error();
    throw e;
  }
  health.record(performance.now() - t0);
}, TICK);
const logTimer = HEALTH_LOG_MS ? setInterval(() => console.log(formatHealthLog(health.snapshot(healthExtra()))), HEALTH_LOG_MS) : null;
if (logTimer && typeof logTimer.unref === 'function') logTimer.unref();

server.listen(PORT, HOST, () => {
  const port = server.address().port;
  console.log(`PokeIO running (${MODE === 'br' ? 'Battle Royale' : 'Free-for-all'}):\n  this PC:  http://localhost:${port}`);
  if (HOST !== '127.0.0.1') for (const url of lanUrls(port)) console.log(`  LAN:      ${url}`);
  // Machine-readable line so a test can learn the port when PORT=0 (ephemeral).
  console.log(`READY ${port}`);
});

// Graceful stop: sockets get 1001, the tick interval ends, then the process exits 0.
// SIGINT/SIGTERM arrive from a shell; the `quit` line on stdin is the portable path (Windows has no signals).
let stopping = false;
function shutdown(how) {
  if (stopping) return;
  stopping = true;
  clearInterval(loop);
  if (logTimer) clearInterval(logTimer);
  for (const ws of wss.clients) ws.close(1001, 'Server shutting down');
  console.log(`PokeIO stopping (${how}).`);
  const done = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  wss.close(done);
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
if (!process.stdin.isTTY || process.env.SHUTDOWN_ON_STDIN) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', d => {
    if (/^\s*(q|quit|exit)\s*$/i.test(d)) shutdown('stdin');
  });
  process.stdin.resume();
}
