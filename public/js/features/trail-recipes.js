// Client panel for trail recipes: recipe rows, ingredient counts, Cook buttons.
const ROOT_ID = 'feat-trail-recipes';
const RECIPES = Object.freeze([
  { id: 'berry-mash', n: 'Berry Mash', need: { oran: 2, sitrus: 1, lum: 0 } },
  { id: 'herb-skillet', n: 'Herb Skillet', need: { oran: 1, sitrus: 1, lum: 1 } },
  { id: 'training-broth', n: 'Training Broth', need: { oran: 1, sitrus: 2, lum: 0 } },
  { id: 'hearth-tea', n: 'Hearth Tea', need: { oran: 0, sitrus: 1, lum: 2 } },
]);

const cache = new WeakMap();
const live = new WeakMap();

export function onSnapshot(state) {
  if (!state || typeof state !== 'object') return;
  const frag = state.f?.['trail-recipes'];
  if (frag !== undefined) live.set(state, frag);
}

function make(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function build(doc, hud) {
  const root = make(doc, 'div', 'feat-panel trail-recipes');
  root.id = ROOT_ID;
  if (typeof root.setAttribute === 'function') root.setAttribute('data-feat', 'trail-recipes');
  root.appendChild(make(doc, 'div', 'feat-title', 'Trail Recipes'));
  const list = make(doc, 'div', 'trail-list');
  root.appendChild(list);
  const rows = [];
  for (const r of RECIPES) {
    const row = make(doc, 'div', 'trail-row');
    const name = make(doc, 'span', 'trail-name', r.n);
    const need = make(doc, 'span', 'trail-need');
    const state = make(doc, 'span', 'trail-state');
    const btn = make(doc, 'button', 'trail-cook', 'Cook');
    btn.type = 'button';
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('data-recipe', r.id);
      btn.setAttribute('aria-label', `Cook ${r.n}`);
    }
    row.appendChild(name);
    row.appendChild(need);
    row.appendChild(state);
    row.appendChild(btn);
    list.appendChild(row);
    rows.push({ r, row, name, need, status: state, btn });
  }
  hud.appendChild(root);
  const memo = { root, rows, hud, state: null, key: '' };
  for (const item of rows) {
    item.btn.onclick = () => {
      const s = memo.state;
      if (!s || item.btn.disabled) return;
      if (typeof s.send !== 'function') return;
      try {
        s.send({ f: 'trail-recipes', op: 'cook', id: item.r.id });
      } catch {
        // Ignore a closed transport; the next snapshot refreshes the panel.
      }
    };
  }
  return memo;
}

function ownCampRow(cs, id) {
  if (Array.isArray(cs)) {
    if (Array.isArray(cs[0])) {
      for (const row of cs) {
        if (Array.isArray(row) && String(row[0]) === String(id)) return row;
      }
      return null;
    }
    return cs.length >= 4 && String(cs[0]) === String(id) ? cs : null;
  }
  if (cs && typeof cs === 'object') {
    const row = cs[String(id)] || cs[id];
    if (Array.isArray(row)) return row;
  }
  return null;
}

function canFor(entry, rid) {
  if (!Array.isArray(entry)) return 0;
  for (const row of entry) {
    if (Array.isArray(row) && row[0] === rid) return row[1] === 1 ? 1 : 0;
  }
  return 0;
}

export function panel(state) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || !state || typeof state !== 'object') return null;
  const hud = doc.getElementById('hud');
  if (!hud) return null;
  let memo = cache.get(doc);
  if (!memo) {
    memo = build(doc, hud);
    cache.set(doc, memo);
  } else if (memo.hud !== hud) {
    memo.hud = hud;
    hud.appendChild(memo.root);
  }
  const hidden = !!(state.menu || state.replay);
  memo.root.hidden = hidden;
  if (hidden) return memo.root;
  memo.state = state;
  const frag = state.f?.['trail-recipes'] ?? live.get(state);
  const id = String(state.id);
  const entry = frag && typeof frag === 'object' ? frag[id] : null;
  const csRow = ownCampRow(state.f?.['camp-stew'], state.id);
  const have = csRow ? `${Number(csRow[1]) || 0}/${Number(csRow[2]) || 0}/${Number(csRow[3]) || 0}` : '0/0/0';
  const alive = !state.me || state.me.dead !== true;
  const key = `${id}|${hidden}|${alive}|${have}|${Array.isArray(entry) ? entry.map(r => (Array.isArray(r) ? r[1] : 0)).join(',') : ''}`;
  if (key === memo.key) return memo.root;
  memo.key = key;
  for (let i = 0; i < memo.rows.length; i++) {
    const item = memo.rows[i];
    const r = item.r;
    const can = alive && canFor(entry, r.id) === 1;
    item.need.textContent = `need O${r.need.oran} S${r.need.sitrus} L${r.need.lum} | pantry ${have}`;
    item.status.textContent = can ? 'ready' : 'locked';
    item.btn.disabled = !can;
    if (typeof item.btn.setAttribute === 'function') {
      item.btn.setAttribute('aria-disabled', can ? 'false' : 'true');
    }
  }
  return memo.root;
}

export default { id: 'trail-recipes', on: true, onSnapshot, panel };
