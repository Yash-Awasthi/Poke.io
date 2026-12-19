import { CHRON, MSG, human, pushFx, rowOf, stateFor } from './shared.js';

export function input(world, p, msg) {
  const st = stateFor(world);
  if (!st) return;
  const me = p && world && world.players && world.players.get
    ? world.players.get(p.id)
    : null;
  if (!me || me !== p) return;
  if (!msg || typeof msg !== 'object') return;
  if (msg.op !== 'summary') return;
  if (!human(me)) {
    pushFx(world, { k: 'txt', id: me.id, s: MSG.bad() });
    return;
  }
  const row = rowOf(st, me.id);
  pushFx(world, {
    k: 'txt',
    id: me.id,
    s: MSG.summary(row.trades, row.duelWins, row.duelLosses, row.teamWins),
  });
}

function comparePlayers(a, b) {
  const aNum = Number(a && a.id);
  const bNum = Number(b && b.id);
  if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) {
    return aNum - bNum;
  }
  const aStr = String(a && a.id);
  const bStr = String(b && b.id);
  if (aStr < bStr) return -1;
  if (aStr > bStr) return 1;
  return 0;
}

function livingHumans(world) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return [];
  let list;
  try {
    list = [...players.values()];
  } catch (err) {
    return [];
  }
  return list.filter(human).sort(comparePlayers);
}

function hasRecord(row, hist) {
  if (hist && hist.length > 0) return true;
  if (!row) return false;
  return (
    row.trades > 0 ||
    row.duelWins > 0 ||
    row.duelLosses > 0 ||
    row.teamWins > 0 ||
    row.mask > 0
  );
}

function snapshotRow(row) {
  if (!row) return [0, 0, 0, 0, 0];
  return [
    row.trades || 0,
    row.duelWins || 0,
    row.duelLosses || 0,
    row.teamWins || 0,
    row.mask || 0,
  ];
}

function pushHistory(out, pid, hist) {
  if (!hist || !hist.length) return;
  const from = Math.max(0, hist.length - CHRON.histMax);
  for (let i = from; i < hist.length; i++) {
    const entry = hist[i];
    if (!entry) continue;
    out.push([pid, entry.c, entry.o, entry.x]);
  }
}

export function snapshot(world, _p = null) {
  const st = stateFor(world);
  if (!st) return undefined;
  const players = livingHumans(world);
  const p = {};
  const h = [];
  let count = 0;
  for (const me of players) {
    if (count >= CHRON.rowCap) break;
    const pid = me.id;
    const row = st.rows.get(pid);
    const hist = st.hist.get(pid);
    if (!hasRecord(row, hist)) continue;
    p[String(pid)] = snapshotRow(row);
    pushHistory(h, pid, hist);
    count++;
  }
  if (!count) return undefined;
  return { p, h };
}
