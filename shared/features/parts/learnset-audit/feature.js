// Feature state, hooks and snapshot for the data-layer audit.
import { auditData, validateMoves } from './data-audit.js';

const STATE = new WeakMap();
const isRecord = v => v !== null && typeof v === 'object';
function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = STATE.get(world);
  if (!st) {
    st = { audit: null, seen: new Map() };
    STATE.set(world, st);
  }
  return st;
}
function ensureAudit(world, st) {
  if (!st.audit) st.audit = auditData(world ? world.d : null);
  return st.audit;
}
function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}
function playerKey(p) {
  return p.sp + '|' + (p.form || '') + '|' + (Array.isArray(p.moves) ? p.moves.join(',') : '');
}
function playerIssues(d, p) {
  const issues = validateMoves(d, { sp: p.sp, moves: p.moves });
  if (Array.isArray(p.party)) {
    for (const row of p.party) {
      if (!row || !Array.isArray(row.moves)) continue;
      for (const issue of validateMoves(d, { sp: row.sp, moves: row.moves })) issues.push(issue);
    }
  }
  return issues;
}
function lineFor(audit, issues) {
  if (issues.length) return 'Data audit: ' + issues.length + ' illegal move(s) - ' + issues[0];
  const gaps = audit && isRecord(audit.gaps) ? audit.gaps : {};
  return (
    'Data audit: ' +
    ((audit && audit.moves) | 0) +
    ' moves, ' +
    ((audit && audit.pokemon) | 0) +
    ' learnsets, 0 bad refs; megas ' +
    (gaps.megas | 0) +
    ', gmax ' +
    (gaps.gmax | 0) +
    ', forms ' +
    (gaps.forms | 0)
  );
}
function pushFx(world, row) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push(row);
}
function sendLine(world, p, audit, issues) {
  pushFx(world, { k: 'txt', id: p.id, x: Math.round(p.x), y: Math.round(p.y), s: lineFor(audit, issues) });
}
function warnOnce(world, p, key, fed) {
  if (!(fed instanceof Set) || fed.has(key)) return;
  fed.add(key);
  pushFx(world, { k: 'feed', s: (p.name || 'A trainer') + ' has an illegal moveset!' });
}
export function init(world) {
  const st = stateOf(world);
  if (st) ensureAudit(world, st);
}
export function playerTick(world, p, dt) {
  if (!isHuman(p)) return;
  const st = stateOf(world);
  if (!st) return;
  const audit = ensureAudit(world, st),
    key = playerKey(p),
    prev = st.seen.get(p.id);
  if (prev && prev.key === key) return;
  const issues = playerIssues(world.d, p);
  const fed = prev && prev.fed instanceof Set ? prev.fed : new Set();
  st.seen.set(p.id, { key, issues, fed });
  sendLine(world, p, audit, issues);
  if (issues.length) warnOnce(world, p, key, fed);
}
export function input(world, p, msg) {
  try {
    if (!world || !msg || msg.f !== 'learnset-audit') return;
    const me = p && world.players && typeof world.players.get === 'function' ? world.players.get(p.id) : null;
    if (!me || me !== p) return;
    if (!isHuman(me) || me.dead || msg.op !== 'audit') return;
    const st = stateOf(world);
    if (!st) return;
    const audit = ensureAudit(world, st),
      key = playerKey(me),
      issues = playerIssues(world.d, me);
    const prev = st.seen.get(me.id);
    const fed = prev && prev.fed instanceof Set ? prev.fed : new Set();
    st.seen.set(me.id, { key, issues, fed });
    sendLine(world, me, audit, issues);
    if (issues.length) warnOnce(world, me, key, fed);
  } catch {
    return;
  }
}
export function snapshot(world, p) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return undefined;
  const st = STATE.get(world);
  if (!st || !st.audit) return undefined;
  const a = st.audit,
    gaps = isRecord(a.gaps) ? a.gaps : {};
  let totalIssues = 0;
  for (const entry of st.seen.values()) {
    totalIssues += entry && Array.isArray(entry.issues) ? entry.issues.length : 0;
    if (totalIssues >= 99) {
      totalIssues = 99;
      break;
    }
  }
  return {
    ok: a.ok ? 1 : 0,
    m: a.moves | 0,
    p: a.pokemon | 0,
    b: (a.badMoves | 0) + (a.badLevels | 0) + (a.badAbilities | 0) + (a.badLearnsets | 0) + (a.missingMoves | 0) + (a.duplicateMoves | 0),
    g: [gaps.megas | 0, gaps.gmax | 0, gaps.forms | 0],
    i: totalIssues,
  };
}
