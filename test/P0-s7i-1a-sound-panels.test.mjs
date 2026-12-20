import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIG_DOC = globalThis.document;
const ORIG_WIN = globalThis.window;

function restoreGlobals() {
  if (ORIG_DOC === undefined) delete globalThis.document;
  else globalThis.document = ORIG_DOC;
  if (ORIG_WIN === undefined) delete globalThis.window;
  else globalThis.window = ORIG_WIN;
}

function matchesSel(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  if (sel.startsWith('.'))
    return String(el.className || '')
      .split(/\s+/)
      .includes(sel.slice(1));
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  return el.tagName === sel.toUpperCase();
}

function findById(el, id) {
  if (!el || el.nodeType !== 1) return null;
  if (el.id === id) return el;
  for (const c of el.children) {
    const hit = findById(c, id);
    if (hit) return hit;
  }
  return null;
}

function findBySel(el, sel) {
  if (el.nodeType === 1 && matchesSel(el, sel)) return el;
  for (const c of el.children || []) {
    const hit = findBySel(c, sel);
    if (hit) return hit;
  }
  return null;
}

function setConnected(el, v) {
  if (!el) return;
  if (el.nodeType === 1) el.isConnected = v;
  for (const c of el.children || []) setConnected(c, v);
}

function insertChild(parent, child, ref, at = null) {
  if (!child) return child;
  if (child.parentNode) {
    const old = child.parentNode.children.indexOf(child);
    if (old >= 0) child.parentNode.children.splice(old, 1);
  }
  let idx = typeof at === 'number' ? at : ref ? parent.children.indexOf(ref) : -1;
  if (idx >= 0 && idx <= parent.children.length) parent.children.splice(idx, 0, child);
  else parent.children.push(child);
  child.parentNode = parent;
  setConnected(child, parent.isConnected);
  return child;
}

function makeEl(doc, tag) {
  const attrs = Object.create(null);
  const listeners = Object.create(null);
  const el = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    type: '',
    min: '',
    max: '',
    step: '',
    style: {},
    children: [],
    parentNode: null,
    isConnected: false,
    _listeners: listeners,
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'id') el.id = String(v);
    },
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k);
    },
    addEventListener(type, fn, opts) {
      (listeners[type] || (listeners[type] = [])).push({ fn, opts });
    },
    dispatch(type) {
      const list = listeners[type] || [];
      for (const rec of [...list]) {
        if (rec.opts && rec.opts.once) {
          const i = list.indexOf(rec);
          if (i >= 0) list.splice(i, 1);
        }
        rec.fn({ type, target: el, preventDefault() {} });
      }
    },
    appendChild(child) {
      return insertChild(el, child, null);
    },
    insertBefore(child, ref) {
      return insertChild(el, child, ref);
    },
    insertAdjacentElement(pos, child) {
      if (pos !== 'afterend' || !el.parentNode) return null;
      const p = el.parentNode;
      const i = p.children.indexOf(el);
      return insertChild(p, child, null, i >= 0 ? i + 1 : null);
    },
    querySelector(sel) {
      for (const c of el.children) {
        const hit = findBySel(c, sel);
        if (hit) return hit;
      }
      return null;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSel(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
  };
  el._doc = doc;
  return el;
}

function makeDoc() {
  const doc = {
    activeElement: null,
    createElement(tag) {
      return makeEl(doc, tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), parentNode: null };
    },
    getElementById(id) {
      for (const r of doc._roots) {
        const hit = findById(r, id);
        if (hit) return hit;
      }
      return null;
    },
    querySelector(sel) {
      if (sel.startsWith('#')) return doc.getElementById(sel.slice(1));
      for (const r of doc._roots) {
        const hit = findBySel(r, sel);
        if (hit) return hit;
      }
      return null;
    },
  };
  doc.head = makeEl(doc, 'head');
  doc.body = makeEl(doc, 'body');
  doc.documentElement = makeEl(doc, 'html');
  doc.head.isConnected = true;
  doc.body.isConnected = true;
  doc.documentElement.isConnected = true;
  doc._roots = [doc.head, doc.body, doc.documentElement];
  return doc;
}

function countById(doc, id) {
  let n = 0;
  const walk = el => {
    if (!el || el.nodeType !== 1) return;
    if (el.id === id) n++;
    for (const c of el.children) walk(c);
  };
  for (const r of doc._roots) walk(r);
  return n;
}

const PARTITION = {
  'sound-options': {
    'state.js': ['ID', 'STATUS_THROTTLE_MS', 'CSS_ID', 'STATUS_ID', 'OUT_CLASS', 'MSG_MUTED', 'MSG_ON', 'SLIDERS', 'MIX_STATUS', 'MASTER_STATUS', 'CSS_TEXT', 'UI'],
    'dom.js': ['getAudio', 'getDoc', 'clamp01', 'pctText', 'parseInputValue', 'valueFor', 'ensureCss', 'ensureStatus', 'ensureOutput'],
    'sync.js': ['enhanceSlider', 'musicGainOf', 'restoreMusicTarget', 'syncMusicPause', 'audioSnapshot', 'primeStatus', 'commitStatus', 'changedText', 'updateStatus'],
    'hooks.js': ['panel'],
  },
  'sound-mix': {
    'state.js': ['ID', 'SLIDER_ID', 'VAL_ID', 'BTN_ID', 'SETTINGS_ID', 'OWN_ATTR', 'WIRED_ATTR', 'TXT', 'UI', 'wiredBtn'],
    'dom.js': [
      'hasDom',
      'byId',
      'audio',
      'clamp01',
      'pct',
      'labelOf',
      'updateValueEl',
      'syncMute',
      'syncSlider',
      'syncAll',
      'microSync',
      'promiseSync',
      'onMuteClick',
      'wireMute',
      'onInput',
      'wireInput',
    ],
    'panel.js': ['injectDom', 'initAudio', 'init', 'panel'],
  },
  'sound-cut': {
    'state.js': ['ID', 'MARK', 'ORIG_KEY', 'ACTIVE_KEY', 'MAX_ACTIVE', 'UI', 'getAudio', 'getWinAudioCtor', 'readOn'],
    'wrap.js': ['timeNow', 'callOrig', 'pauseOne', 'pauseAll', 'attachDrop', 'construct', 'makeWrapper', 'install'],
    'hooks.js': ['schedule', 'bindMuteButton', 'panel'],
  },
};

test('parts partition the old modules and never import their parent', async () => {
  for (const [feature, parts] of Object.entries(PARTITION)) {
    const dir = path.join(root, 'public/js/features/parts', feature);
    const entries = await readdir(dir);
    assert.deepEqual(entries.sort(), Object.keys(parts).sort(), feature);
    const parentSrc = await readFile(path.join(root, 'public/js/features', feature + '.js'), 'utf8');
    assert.match(parentSrc, /from '\.\/parts\//, feature + ' imports parts');
    for (const [file, symbols] of Object.entries(parts)) {
      const src = await readFile(path.join(dir, file), 'utf8');
      assert.doesNotMatch(src, new RegExp(`from ['"][^'"]*\\/${feature}\\.js['"]`), `${feature}/${file} imports parent`);
      for (const sym of symbols) {
        const re = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?(?:const|let|function)\\s+${sym}\\b`, 'g');
        assert.equal((src.match(re) || []).length, 1, `${feature}/${file}: ${sym}`);
      }
    }
  }
});

test('client feature export surfaces are exact', async () => {
  const options = await import('../public/js/features/sound-options.js');
  assert.deepEqual(Object.keys(options).sort(), ['ID', 'default', 'panel']);
  assert.equal(options.ID, 'sound-options');
  assert.equal(typeof options.panel, 'function');
  assert.deepEqual(options.default, { id: 'sound-options', on: true, panel: options.panel });

  const mix = await import('../public/js/features/sound-mix.js');
  assert.deepEqual(Object.keys(mix).sort(), ['default', 'panel']);
  assert.equal(typeof mix.panel, 'function');
  assert.deepEqual(mix.default, { id: 'sound-mix', on: true, panel: mix.panel });

  const cut = await import('../public/js/features/sound-cut.js');
  assert.deepEqual(Object.keys(cut).sort(), ['default', 'panel']);
  assert.equal(typeof cut.panel, 'function');
  assert.deepEqual(cut.default, { id: 'sound-cut', on: true, panel: cut.panel });
});

test('sound-options enhances sliders, pauses/restores music and announces status', async () => {
  const opt = await import('../public/js/features/sound-options.js');
  const doc = makeDoc();
  const hud = makeEl(doc, 'div');
  hud.id = 'hud';
  doc.body.appendChild(hud);
  const settings = makeEl(doc, 'div');
  settings.id = 'settings';
  settings.hidden = false;
  doc.body.appendChild(settings);
  const wrap = makeEl(doc, 'div');
  settings.appendChild(wrap);
  const ids = ['setMusic', 'setSfx', 'setCries', 'feat-master-volume'];
  const els = {};
  for (const id of ids) {
    const el = makeEl(doc, 'input');
    el.id = id;
    wrap.appendChild(el);
    els[id] = el;
  }
  els.setCries.setAttribute('aria-label', 'Custom cries');
  const audio = {
    on: true,
    volume: 0.7,
    mix: { music: 0.4, sfx: 0.8, cries: 0.6 },
    music: { gain: { value: 0.4 } },
  };
  globalThis.document = doc;
  globalThis.window = { __pokeio: { audio } };
  try {
    opt.panel({ now: 1000 });
    const style = doc.getElementById('feat-sound-options-css');
    assert.ok(style);
    assert.equal(style.tagName, 'STYLE');
    assert.match(style.textContent, /feat-sound-value/);
    const status = doc.getElementById('feat-sound-status');
    assert.ok(status);
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.getAttribute('aria-atomic'), 'true');
    assert.equal(els.setMusic.getAttribute('aria-label'), 'Music');
    assert.equal(els.setMusic.getAttribute('aria-valuetext'), '40%');
    assert.equal(els.setSfx.getAttribute('aria-label'), 'Sound effects');
    assert.equal(els.setSfx.getAttribute('aria-valuetext'), '80%');
    assert.equal(els.setCries.getAttribute('aria-label'), 'Custom cries');
    assert.equal(els.setCries.getAttribute('aria-valuetext'), '60%');
    assert.equal(els['feat-master-volume'].getAttribute('aria-valuetext'), '70%');
    const expected = { setMusic: '40%', setSfx: '80%', setCries: '60%', 'feat-master-volume': '70%' };
    for (const id of ids) {
      const out = doc.getElementById('feat-sound-out-' + id);
      assert.ok(out, id);
      assert.equal(out.tagName, 'OUTPUT');
      assert.equal(out.className, 'feat-sound-value');
      assert.equal(out.textContent, expected[id]);
      assert.equal(out.getAttribute('data-for'), id);
      assert.equal(out.getAttribute('aria-hidden'), 'true');
    }
    assert.equal(audio.music.gain.value, 0);

    opt.panel({ now: 1010 });
    assert.equal(countById(doc, 'feat-sound-status'), 1);
    assert.equal(countById(doc, 'feat-sound-options-css'), 1);
    assert.equal(countById(doc, 'feat-sound-out-setMusic'), 1);

    audio.on = false;
    opt.panel({ now: 2000 });
    assert.equal(status.textContent, 'Muted');
    audio.mix.sfx = 0.5;
    opt.panel({ now: 2100 });
    assert.equal(status.textContent, 'Muted');
    opt.panel({ now: 2300 });
    assert.equal(status.textContent, 'Sound effects 50%');

    const { channelGains } = await import('../public/js/sound.js');
    let expectedGain = 0.4;
    try {
      const gains = channelGains(audio.mix);
      if (gains && typeof gains.music === 'number' && Number.isFinite(gains.music)) expectedGain = gains.music;
    } catch {}
    settings.hidden = true;
    opt.panel({ now: 2400 });
    assert.equal(audio.music.gain.value, expectedGain);
  } finally {
    restoreGlobals();
  }

  assert.doesNotThrow(() => opt.panel({ now: 5 }));
  globalThis.document = makeDoc();
  globalThis.window = {};
  try {
    assert.doesNotThrow(() => opt.panel({ now: 6 }));
  } finally {
    restoreGlobals();
  }
});

test('sound-mix injects one Master slider and keeps mute/volume synced', async () => {
  const mix = await import('../public/js/features/sound-mix.js');
  const doc = makeDoc();
  const settings = makeEl(doc, 'div');
  settings.id = 'settings';
  doc.body.appendChild(settings);
  const box = makeEl(doc, 'div');
  box.className = 'setBox';
  settings.appendChild(box);
  const actions = makeEl(doc, 'div');
  actions.className = 'actions';
  box.appendChild(actions);
  const btn = makeEl(doc, 'button');
  btn.id = 'muteBtn';
  doc.body.appendChild(btn);
  const volumes = [];
  const audio = {
    on: true,
    volume: 0.6,
    toggleCalls: 0,
    toggle() {
      this.toggleCalls++;
      this.on = !this.on;
    },
    setVolume(v) {
      volumes.push(v);
      this.volume = Number(v);
    },
  };
  globalThis.document = doc;
  globalThis.window = { __pokeio: { audio } };
  try {
    mix.panel(null);
    const slider = doc.getElementById('feat-master-volume');
    const val = doc.getElementById('feat-master-volume-val');
    assert.ok(slider);
    assert.ok(val);
    assert.equal(slider.type, 'range');
    assert.equal(slider.min, '0');
    assert.equal(slider.max, '1');
    assert.equal(slider.step, '0.05');
    assert.equal(slider.getAttribute('aria-label'), 'Master volume');
    assert.equal(slider.getAttribute('data-feat-sound-mix-wired'), '1');
    assert.equal(slider.value, '0.6');
    assert.equal(val.textContent, '60%');
    assert.equal(val.getAttribute('aria-hidden'), 'true');
    const label = slider.parentNode;
    assert.equal(label.tagName, 'LABEL');
    assert.equal(label.parentNode, box);
    assert.equal(box.children.indexOf(label), 0);
    assert.equal(box.children.indexOf(actions), 1);
    assert.equal(btn.textContent, 'SOUND ON');
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    assert.equal(btn.getAttribute('aria-label'), 'Mute sound');
    assert.equal(btn.getAttribute('title'), 'Mute sound (M)');
    assert.equal(btn.getAttribute('data-feat-sound-mix'), '1');
    assert.equal(btn._listeners.click.length, 1);

    mix.panel(undefined);
    mix.panel({ now: 1 });
    assert.equal(countById(doc, 'feat-master-volume'), 1);
    assert.equal(box.children.length, 2);
    assert.equal(btn._listeners.click.length, 1);

    audio.on = false;
    mix.panel();
    assert.equal(btn.textContent, 'SOUND OFF');
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
    assert.equal(btn.getAttribute('aria-label'), 'Unmute sound');
    assert.equal(btn.getAttribute('title'), 'Unmute sound (M)');

    slider.value = '0.3';
    slider.dispatch('input');
    assert.equal(volumes[volumes.length - 1], 0.3);
    assert.equal(audio.volume, 0.3);
    assert.equal(val.textContent, '30%');
    slider.value = '2';
    slider.dispatch('input');
    assert.equal(volumes[volumes.length - 1], 1);
    assert.equal(val.textContent, '100%');

    audio.volume = 0.25;
    mix.panel();
    assert.equal(slider.value, '0.25');
    assert.equal(val.textContent, '25%');
    doc.activeElement = slider;
    audio.volume = 0.9;
    mix.panel();
    assert.equal(slider.value, '0.25');
    assert.equal(val.textContent, '90%');
    doc.activeElement = null;

    audio.on = false;
    audio.volume = 0.5;
    btn.dispatch('click');
    await new Promise(r => setTimeout(r, 0));
    assert.equal(audio.toggleCalls, 0);
    assert.equal(btn.textContent, 'SOUND OFF');
    assert.equal(slider.value, '0.5');
    assert.equal(val.textContent, '50%');
    assert.equal(btn._listeners.click.length, 1);
  } finally {
    restoreGlobals();
  }

  globalThis.document = makeDoc();
  globalThis.window = { __pokeio: {} };
  try {
    assert.doesNotThrow(() => mix.panel(null));
    assert.doesNotThrow(() => mix.panel({ now: 2 }));
  } finally {
    restoreGlobals();
  }
  assert.doesNotThrow(() => mix.panel({ now: 3 }));
});

test('sound-cut wraps cry once, cuts active elements on mute and tolerates missing audio', async () => {
  const cut = await import('../public/js/features/sound-cut.js');
  const doc = makeDoc();
  const btn = makeEl(doc, 'button');
  btn.id = 'muteBtn';
  doc.body.appendChild(btn);
  const made = [];
  class FakeAudio {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
      this.pauseCalls = 0;
      made.push(this);
    }
    pause() {
      this.pauseCalls++;
    }
    addEventListener() {}
  }
  const audio = {
    on: true,
    ctx: {},
    cryCount: 0,
    cry(id, stage) {
      this.cryCount++;
      const el = new window.Audio('cry:' + id + ':' + stage);
      el.cryId = id;
      el.cryStage = stage;
      return el;
    },
  };
  globalThis.document = doc;
  globalThis.window = { __pokeio: { audio }, Audio: FakeAudio };
  try {
    const originalCry = audio.cry;
    cut.panel({ now: 5 });
    const wrapped = audio.cry;
    assert.notEqual(wrapped, originalCry);
    assert.equal(audio.__featSoundCutWrapped, true);
    assert.equal(audio.__featSoundCutOrig, originalCry);
    assert.ok(audio.__featSoundCutActive instanceof Set);
    const active = audio.__featSoundCutActive;
    assert.equal(active.size, 0);
    assert.equal(btn._listeners.click.length, 1);

    cut.panel({ now: 6 });
    assert.equal(audio.cry, wrapped);
    assert.equal(audio.__featSoundCutOrig, originalCry);
    assert.equal(btn._listeners.click.length, 1);

    const el1 = wrapped('p1', 2);
    assert.ok(el1 instanceof FakeAudio);
    assert.equal(el1.cryId, 'p1');
    assert.equal(el1.cryStage, 2);
    assert.equal(el1.src, 'cry:p1:2');
    assert.equal(audio.cryCount, 1);
    assert.equal(active.size, 1);
    assert.ok(active.has(el1));

    audio.on = false;
    cut.panel({ now: 10 });
    assert.equal(active.size, 0);
    assert.ok(el1.pauseCalls >= 1);
    assert.equal(el1.currentTime, 0);
    assert.equal(wrapped('p2', 0), undefined);
    assert.equal(audio.cryCount, 1);

    audio.on = true;
    cut.panel({ now: 20 });
    const els = [];
    for (let i = 0; i < 10; i++) els.push(wrapped('c' + i, 0));
    assert.equal(active.size, 8);
    assert.equal(active.has(els[0]), false);
    assert.equal(active.has(els[1]), false);
    assert.ok(els[0].pauseCalls >= 1);
    assert.ok(els[1].pauseCalls >= 1);
    assert.equal(active.has(els[9]), true);

    audio.on = false;
    btn.dispatch('click');
    await new Promise(r => setTimeout(r, 0));
    assert.equal(active.size, 0);
    for (const el of els.slice(2)) assert.ok(el.pauseCalls >= 1);
    cut.panel({ now: 30 });
    assert.equal(btn._listeners.click.length, 1);

    globalThis.window = { __pokeio: {} };
    assert.doesNotThrow(() => cut.panel(null));
    assert.doesNotThrow(() => cut.panel({ now: 31 }));
    globalThis.window = { __pokeio: { audio: audio }, Audio: FakeAudio };
    assert.doesNotThrow(() => cut.panel({ now: 32 }));
    assert.ok(made.length >= 10);
  } finally {
    restoreGlobals();
  }
});
