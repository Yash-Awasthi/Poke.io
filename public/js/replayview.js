// Replay viewer: ?r=/replays/name.json decodes an input log and plays it back locally, one recorded frame
// per animation step. Nothing here talks to the socket server; the file is the whole session.
import { World } from '/shared/sim.js';
import { prep } from '/shared/rules.js';
import { decodeReplay, applyReplayAction } from '/shared/replay-player.js';
import { Renderer } from '/js/render.js';

const statusEl = document.querySelector('#status');
const say = text => {
  statusEl.textContent = text;
};

async function main() {
  const src = new URLSearchParams(location.search).get('r');
  if (!src) return say('no replay in the link: add ?r=/replays/name.json');

  let replay;
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    replay = decodeReplay(await res.text());
  } catch (e) {
    return say(`cannot open replay: ${e.message}`);
  }

  const data = prep(await (await fetch('/data/game.json')).json());
  const renderer = new Renderer(document.querySelector('#game'), document.querySelector('#mini'), data);
  const total = replay.log.length;

  let w, byName, i, paused, ended, acc, actList, actAt, actionsDone;
  const reset = () => {
    w = new World(data, {
      seed: replay.seed,
      mode: replay.mode,
      trainers: replay.trainers === true,
      events: replay.events !== false,
      story: replay.story !== false,
      mapFeatures: replay.mapFeatures !== false,
    });
    byName = new Map();
    for (const pl of replay.players) {
      const p = w.addPlayer(pl.name, pl.sp, pl.opts ? { opts: pl.opts } : undefined);
      // Optional starting spot (BR-ACTIVITIES-S2): applied after addPlayer so the seed draw order is unchanged.
      if (Array.isArray(pl.at) && pl.at.length === 2 && Number.isFinite(pl.at[0]) && Number.isFinite(pl.at[1])) {
        p.x = pl.at[0];
        p.y = pl.at[1];
        p.hx = p.x;
        p.hy = p.y;
      }
      byName.set(pl.name, p);
    }
    if (replay.bots) w.addBots(replay.bots);
    actList = Array.isArray(replay.actions)
      ? replay.actions
          .map((a, k) => ({ a, k }))
          .sort((x, y) => x.a.t - y.a.t || x.k - y.k)
          .map(x => x.a)
      : [];
    actAt = 0;
    actionsDone = !actList.length;
    renderer.setMap(w.world);
    renderer.camInit = false;
    i = 0;
    acc = 0;
    paused = false;
    ended = !total;
  };
  // Recorded room actions (race/fish/contest/bracket) run before the tick of their frame index; later ones at the end.
  const runActions = upTo => {
    while (actAt < actList.length && (upTo === Infinity || actList[actAt].t <= upTo)) {
      const a = actList[actAt++];
      const p = byName.get(a.n);
      if (!p) throw new Error(`replay action names unknown player ${a.n}`);
      applyReplayAction(w, p, a.m);
    }
    if (upTo === Infinity) actionsDone = true;
  };
  reset();

  // Follow the strongest named player, so the camera never sits on a bot.
  const focusId = snap => {
    const named = snap.p.filter(p => byName.has(p.n) && !p.d).sort((a, b) => b.l - a.l || b.e - a.e);
    return named[0]?.id;
  };

  const step = () => {
    const frame = i;
    const f = replay.log[i++];
    runActions(frame);
    const p = byName.get(f.n);
    if (!p) throw new Error(`replay frame names unknown player ${f.n}`);
    w.setInput(p, { ix: f.ix, iy: f.iy, aim: f.aim, use: f.use, dodge: f.dodge, throw: f.throw });
    w.tick(replay.dt);
    const snap = w.snapshot();
    const players = new Map(snap.p.map(q => [q.id, q]));
    for (const fx of w.fx) renderer.addFx(fx, players, focusId(snap));
    w.flush();
  };

  const draw = () => {
    const snap = w.snapshot();
    const id = focusId(snap);
    const follower = id === undefined ? null : [...w.players.values()].find(q => q.id === id);
    renderer.draw(snap, follower ? w.mine(follower) : null, w.orbs);
    const state = paused ? 'paused' : ended ? 'end - space to play again' : 'space to pause';
    say(`frame ${i} / ${total} - ${state}`);
  };

  addEventListener('keydown', e => {
    if (e.code !== 'Space' && e.key !== ' ') return;
    e.preventDefault();
    if (ended) reset();
    else paused = !paused;
  });

  let lastFrame = 0;
  const frame = ts => {
    const elapsed = lastFrame ? Math.min(0.25, (ts - lastFrame) / 1000) : 0;
    lastFrame = ts;
    try {
      if (!ended && !paused) {
        // Advance at the recorded tick length, not once per animation frame: a 30 Hz replay must not run at 60 Hz.
        acc += elapsed;
        while (!ended && acc >= replay.dt) {
          acc -= replay.dt;
          if (i >= total) {
            ended = true;
            if (!actionsDone) runActions(Infinity);
          } else step();
        }
      }
      draw();
    } catch (e) {
      say(`replay stopped: ${e.message}`);
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main();
