// Client feature `world-scripts`: dock panel showing the active script line, step, pending choice
// prompt and buttons. Palette tokens only, no fixed positioning, no storage, null-safe.

let latest = null;
let curState = null;
let root = null;
let titleEl = null;
let lineEl = null;
let promptEl = null;
let btnBox = null;
let resetBtn = null;
let btnKey = '';

function el(tag, text) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  return e;
}

function send(state, payload) {
  if (!state || state.menu || state.replay) return;
  if (typeof state.send !== 'function') return;
  try {
    state.send({ f: 'world-scripts', ...payload });
  } catch {
    // Ignore send failures; the panel stays read-only.
  }
}

function onSnapshot(state, f) {
  if (state && (state.menu || state.replay)) return;
  latest = f && typeof f === 'object' ? f : null;
}

function build() {
  if (typeof document === 'undefined') return null;
  const hud = document.getElementById('hud');
  if (!hud) return null;
  if (root && root.parentNode === hud) return root;
  root = document.createElement('div');
  root.id = 'feat-world-scripts';
  root.className = 'feat-panel';
  root.style.cssText =
    'display:flex;flex-direction:column;gap:6px;padding:8px;' + 'background:var(--pk-surface);color:var(--pk-ink);border:1px solid var(--pk-muted);' + 'border-radius:8px;font:inherit;';
  titleEl = el('div', 'World Scripts');
  titleEl.style.cssText = 'font-weight:bold;color:var(--pk-ink);';
  lineEl = el('div', '');
  lineEl.style.cssText = 'color:var(--pk-ink-soft);';
  promptEl = el('div', '');
  promptEl.style.cssText = 'color:var(--pk-ink);';
  btnBox = el('div', '');
  btnBox.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
  resetBtn = el('button', 'Reset');
  resetBtn.type = 'button';
  resetBtn.style.cssText = 'align-self:flex-start;padding:4px 8px;background:var(--pk-sunken);' + 'color:var(--pk-ink);border:1px solid var(--pk-muted);border-radius:6px;cursor:pointer;';
  resetBtn.addEventListener('click', () => send(curState, { op: 'reset' }));
  root.appendChild(titleEl);
  root.appendChild(lineEl);
  root.appendChild(promptEl);
  root.appendChild(btnBox);
  root.appendChild(resetBtn);
  hud.appendChild(root);
  return root;
}

function parsePrompt(raw) {
  const src = String(raw || '');
  const labels = [];
  const text = src
    .replace(/(\S+)=(\S+)/g, (_, label) => {
      labels.push(label);
      return '';
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (!labels.length && src) labels.push('Continue');
  return { text, labels };
}

function setButtons(labels) {
  const key = labels.join('|');
  if (key === btnKey) return;
  btnKey = key;
  btnBox.innerHTML = '';
  labels.forEach((label, i) => {
    const b = el('button', String(label));
    b.type = 'button';
    b.style.cssText = 'padding:4px 8px;background:var(--pk-paper);color:var(--pk-ink);' + 'border:1px solid var(--pk-muted);border-radius:6px;cursor:pointer;text-align:left;';
    b.addEventListener('click', () => send(curState, { op: 'choose', pick: i }));
    btnBox.appendChild(b);
  });
}

function panel(state) {
  const rootEl = build();
  if (!rootEl) return null;
  curState = state || null;
  const hide = !state || state.menu || state.replay;
  rootEl.style.display = hide ? 'none' : '';
  if (hide) return rootEl;

  const frag = (state.f && state.f['world-scripts']) || latest;
  const myId = state.id != null ? state.id : state.me?.id;
  const row = frag && myId != null && Array.isArray(frag[String(myId)]) ? frag[String(myId)] : null;

  if (!row) {
    lineEl.textContent = 'Idle';
    promptEl.textContent = 'Walk into a town square to trigger a scene.';
    setButtons([]);
    resetBtn.style.display = 'none';
    return rootEl;
  }

  const sid = String(row[0] ?? '');
  const step = Number.isFinite(row[1]) ? row[1] + 1 : 1;
  const mode = row[2] | 0;
  const raw = String(row[3] || '');
  lineEl.textContent = sid ? sid + ' - step ' + step : 'step ' + step;
  if (mode === 1 && raw) {
    const { text, labels } = parsePrompt(raw);
    promptEl.textContent = text || 'Choose:';
    setButtons(labels);
  } else {
    promptEl.textContent = 'Running...';
    setButtons([]);
  }
  resetBtn.style.display = '';
  return rootEl;
}

export default {
  id: 'world-scripts',
  on: true,
  onSnapshot,
  panel,
};
