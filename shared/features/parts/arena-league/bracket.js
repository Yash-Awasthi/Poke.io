// @source arena-league.js 173-283
import { sparWinner, hash32 } from '../../../social.js';
import { CFG, TXT, playerAt, score, boardRow, pushTxt, pushFx, pushFeed, hostPos, notify, refundPool } from './shared.js';

export function resolve(world, st) {
  const cur = st.cur;
  if (!cur) return;
  st.cur = null;
  const ents = cur.ent.slice();
  if (ents.length < 2) {
    refundPool(world, cur);
    notify(world, cur, TXT.needTwo);
    pushFeed(world, TXT.needTwo, hostPos(world, cur));
    world.hostCd = CFG.CLOSE_CD;
    return;
  }
  // Seeded single-elimination bracket; byes advance when a round is short.
  let players = ents;
  let round = 0;
  let final = null;
  while (players.length > 1) {
    const next = [];
    const last = players.length <= 2;
    for (let m = 0; m * 2 < players.length; m++) {
      const idA = players[m * 2];
      const idB = players[m * 2 + 1];
      if (idB === undefined) {
        next.push(idA);
        continue;
      }
      const a = playerAt(world, idA);
      const b = playerAt(world, idB);
      let winnerId;
      if (!a || a.dead) {
        winnerId = b && !b.dead ? idB : idA;
      } else if (!b || b.dead) {
        winnerId = idA;
      } else {
        const sa = score(a);
        const sb = score(b);
        const seed = hash32(world.seed, 'arena', cur.seq, round, m, idA, idB);
        winnerId = sparWinner(seed, idA, idB, sa, sb) === 0 ? idA : idB;
      }
      if (last) final = [idA, idB];
      next.push(winnerId);
    }
    players = next;
    round++;
  }
  const champId = players[0];
  const runnerId = final ? (final[0] === champId ? final[1] : final[0]) : 0;
  const champ = playerAt(world, champId);
  const runner = playerAt(world, runnerId);
  // Rewards.
  if (champ) {
    if (typeof world.gain === 'function') {
      world.gain(champ, world.lvlChunk(champ) * CFG.CHAMP_EXP);
    }
    if (typeof world.gainBond === 'function') {
      world.gainBond(champ, CFG.CHAMP_BOND);
    }
    if (cur.fee === 1 && typeof world.spawnOrb === 'function') {
      let i = 0;
      for (const [, item] of cur.items) {
        const ox = Math.round(champ.x) + 30 + 18 * i;
        const oy = Math.round(champ.y);
        world.spawnOrb(item, ox, oy);
        i++;
      }
    }
  }
  if (runner && typeof world.gainBond === 'function') {
    world.gainBond(runner, CFG.RUNNER_BOND);
  }
  // Leaderboard: events, titles, points (champion 3, runner-up 1).
  for (const id of cur.ent) {
    const p = playerAt(world, id);
    if (!p) continue;
    const r = boardRow(st, id);
    r.events++;
    if (id === champId) {
      r.wins++;
      r.pts += CFG.PTS_CHAMP;
    } else if (id === runnerId) {
      r.pts += CFG.PTS_RUNNER;
    }
  }
  // Personal results.
  for (const id of cur.ent) {
    const p = playerAt(world, id);
    if (!p) continue;
    const s = id === champId ? TXT.resChamp : id === runnerId ? TXT.resRunner : TXT.resOut;
    pushTxt(world, p, s);
  }
  if (champ) {
    pushFx(world, {
      k: 'txt',
      id: champ.id,
      x: Math.round(champ.x),
      y: Math.round(champ.y),
      s: TXT.resChamp,
    });
  }
  // Announcement feed.
  const cpos = champ && Number.isFinite(champ.x) && Number.isFinite(champ.y) ? { x: Math.round(champ.x), y: Math.round(champ.y) } : null;
  pushFeed(world, TXT.winFeed(champ && champ.name, cur.size, runner && runner.name), cpos);
  // Recent results history and cooldown.
  st.hist.push([cur.seq, cur.size, champId, runnerId]);
  while (st.hist.length > CFG.MAX_HIST) st.hist.shift();
  world.hostCd = CFG.CLOSE_CD;
}
