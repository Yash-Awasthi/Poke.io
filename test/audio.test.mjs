// Audio state without a browser: the master level, a mute that survives a reload, the persisted
// music/sfx/cries mix, stage-pitched cries, and the rule that nothing makes a sound until start()
// runs from a click. One master gain is the only route to the speakers.
import test from 'node:test';
import assert from 'node:assert/strict';

// No real clock: start() would otherwise keep the scheduler interval alive for the whole run.
globalThis.setInterval = () => 0;

const disk = new Map();
globalThis.localStorage = {
  getItem: k => (disk.has(k) ? disk.get(k) : null),
  setItem: (k, v) => disk.set(k, String(v)),
};

const cries = [];
let cryPlayCount = 0;
globalThis.window = {
  Audio: class {
    constructor(src) {
      this.src = src;
      this.volume = 1;
      this.playbackRate = 1;
      this.preservesPitch = true;
      this.plays = 0;
      cries.push(this);
    }
    play() {
      this.plays++;
      cryPlayCount++;
      return Promise.resolve();
    }
  },
};

// ---- Richer fake AudioContext -------------------------------------------------------------
// Keeps the legacy surface (context.gains, wired, ctx.destination, currentTime 0, sampleRate 8000,
// createGain/createBuffer/createPeriodicWave) and records every node, AudioParam automation and
// connection so the audio scheduled since a mark can be measured and compared.
const round = v => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);

function fakeParam(initial) {
  const p = {
    value: initial,
    events: [],
    setValueAtTime(value, time) {
      p.events.push({ type: 'setValueAtTime', value, time });
      return p;
    },
    linearRampToValueAtTime(value, time) {
      p.events.push({ type: 'linearRampToValueAtTime', value, time });
      return p;
    },
    exponentialRampToValueAtTime(value, time) {
      p.events.push({ type: 'exponentialRampToValueAtTime', value, time });
      return p;
    },
    setTargetAtTime(value, time, timeConstant) {
      p.events.push({ type: 'setTargetAtTime', value, time, timeConstant });
      return p;
    },
    cancelScheduledValues(time) {
      p.events.push({ type: 'cancelScheduledValues', time });
      return p;
    },
    cancelAndHoldAtTime(time) {
      p.events.push({ type: 'cancelAndHoldAtTime', time });
      return p;
    },
    setValueCurveAtTime(values, time, duration) {
      p.events.push({ type: 'setValueCurveAtTime', values: Array.from(values ?? []), time, duration });
      return p;
    },
  };
  return p;
}

const contexts = [];
const ledger = { gains: [], oscillators: [], bufferSources: [], filters: [], buffers: [], waves: [] };
let creationOrder = 0;

function fakeContext() {
  const gains = [];
  const oscillators = [];
  const bufferSources = [];
  const filters = [];
  const buffers = [];
  const waves = [];
  const nodes = [];
  let localId = 0;
  const register = (kind, node) => {
    node.kind = kind;
    node.id = `${kind}-${++localId}`;
    node.order = ++creationOrder;
    node.wired = [];
    node.connect = target => {
      node.wired.push(target);
      return target;
    };
    node.disconnect = () => {
      node.disconnected = true;
    };
    nodes.push(node);
    return node;
  };

  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    destination: { name: 'speakers', kind: 'destination', id: 'destination' },
    createGain() {
      const g = register('gain', { gain: fakeParam(1) });
      gains.push(g);
      ledger.gains.push(g);
      return g;
    },
    createOscillator() {
      const o = register('oscillator', {
        type: 'sine',
        frequency: fakeParam(440),
        detune: fakeParam(0),
        wave: null,
        setPeriodicWave(w) {
          o.wave = w;
        },
        startedAt: null,
        stoppedAt: null,
        startCount: 0,
        stopCount: 0,
        start(t = ctx.currentTime) {
          o.startedAt = t;
          o.startCount++;
        },
        stop(t = ctx.currentTime) {
          o.stoppedAt = t;
          o.stopCount++;
        },
      });
      oscillators.push(o);
      ledger.oscillators.push(o);
      return o;
    },
    createBufferSource() {
      const s = register('bufferSource', {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: fakeParam(1),
        detune: fakeParam(0),
        startedAt: null,
        stoppedAt: null,
        startCount: 0,
        stopCount: 0,
        start(t = ctx.currentTime) {
          s.startedAt = t;
          s.startCount++;
        },
        stop(t = ctx.currentTime) {
          s.stoppedAt = t;
          s.stopCount++;
        },
      });
      bufferSources.push(s);
      ledger.bufferSources.push(s);
      return s;
    },
    createBiquadFilter() {
      const f = register('filter', {
        type: 'lowpass',
        frequency: fakeParam(350),
        Q: fakeParam(1),
        gain: fakeParam(0),
        detune: fakeParam(0),
      });
      filters.push(f);
      ledger.filters.push(f);
      return f;
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const channels = Math.max(1, Math.floor(numberOfChannels || 1));
      const len = Math.max(1, Math.floor(length || 0));
      const rate = sampleRate || ctx.sampleRate;
      const data = Array.from({ length: channels }, () => new Float32Array(len));
      const b = {
        kind: 'buffer',
        id: `buffer-${buffers.length + 1}`,
        order: ++creationOrder,
        numberOfChannels: channels,
        length: len,
        sampleRate: rate,
        duration: len / rate,
        getChannelData: c => data[c] ?? data[0],
      };
      buffers.push(b);
      ledger.buffers.push(b);
      return b;
    },
    createPeriodicWave(real, imag, constraints) {
      const w = { kind: 'periodicWave', id: `wave-${waves.length + 1}`, order: ++creationOrder, real, imag, constraints };
      waves.push(w);
      ledger.waves.push(w);
      return w;
    },
  };
  const rec = { ctx, gains, oscillators, bufferSources, filters, buffers, waves, nodes };
  contexts.push(rec);
  return rec;
}

let context;
globalThis.AudioContext = function () {
  context = fakeContext();
  return context.ctx;
};

// ---- Recorder helpers ---------------------------------------------------------------------
// A mark is a snapshot of the recorder's counters. since(mark) returns every node, buffer, wave and
// cry created after it, so each measurement counts only what one call scheduled.
const mark = () => ({
  gains: ledger.gains.length,
  oscillators: ledger.oscillators.length,
  bufferSources: ledger.bufferSources.length,
  filters: ledger.filters.length,
  buffers: ledger.buffers.length,
  waves: ledger.waves.length,
  cries: cries.length,
  cryPlays: cryPlayCount,
  contexts: contexts.length,
});

function since(m) {
  const nodes = [...ledger.gains.slice(m.gains), ...ledger.oscillators.slice(m.oscillators), ...ledger.bufferSources.slice(m.bufferSources), ...ledger.filters.slice(m.filters)].sort(
    (a, b) => a.order - b.order,
  );
  return {
    gains: ledger.gains.slice(m.gains),
    oscillators: ledger.oscillators.slice(m.oscillators),
    bufferSources: ledger.bufferSources.slice(m.bufferSources),
    filters: ledger.filters.slice(m.filters),
    buffers: ledger.buffers.slice(m.buffers),
    waves: ledger.waves.slice(m.waves),
    nodes,
    outputs: nodes.filter(n => n.kind === 'oscillator' || n.kind === 'bufferSource'),
    cries: cries.slice(m.cries),
    cryPlays: cryPlayCount - m.cryPlays,
    newContexts: contexts.slice(m.contexts),
  };
}

function paramSig(p) {
  return {
    value: round(p.value),
    events: p.events.map(e => {
      const out = {};
      for (const [k, v] of Object.entries(e)) out[k] = Array.isArray(v) ? v.map(round) : round(v);
      return out;
    }),
  };
}

function nodeSig(n, ref) {
  const wired = n.wired.map(ref);
  if (n.kind === 'oscillator') {
    const wave = n.wave
      ? {
          ref: ref(n.wave),
          real: n.wave.real ? Array.from(n.wave.real).map(round) : null,
          imag: n.wave.imag ? Array.from(n.wave.imag).map(round) : null,
        }
      : null;
    return {
      id: ref(n),
      kind: n.kind,
      wired,
      type: n.wave ? 'custom' : n.type,
      wave,
      frequency: paramSig(n.frequency),
      detune: paramSig(n.detune),
      start: n.startCount ? round(n.startedAt) : null,
      stop: n.stopCount ? round(n.stoppedAt) : null,
    };
  }
  if (n.kind === 'bufferSource') {
    const buffer = n.buffer
      ? {
          ref: ref(n.buffer),
          numberOfChannels: n.buffer.numberOfChannels ?? null,
          length: n.buffer.length ?? null,
          sampleRate: n.buffer.sampleRate ?? null,
        }
      : null;
    return {
      id: ref(n),
      kind: n.kind,
      wired,
      buffer,
      loop: !!n.loop,
      playbackRate: paramSig(n.playbackRate),
      detune: paramSig(n.detune),
      start: n.startCount ? round(n.startedAt) : null,
      stop: n.stopCount ? round(n.stoppedAt) : null,
    };
  }
  if (n.kind === 'filter') {
    return {
      id: ref(n),
      kind: n.kind,
      wired,
      type: n.type,
      frequency: paramSig(n.frequency),
      Q: paramSig(n.Q),
      gain: paramSig(n.gain),
      detune: paramSig(n.detune),
    };
  }
  return { id: ref(n), kind: n.kind, wired, gain: paramSig(n.gain) };
}

// Canonical recording of everything scheduled since a mark, with per-call ids replaced by creation
// order so two calls can be compared. `roots` labels pre-existing nodes (channels, destination).
function signature(snap, roots = {}) {
  const labels = new Map();
  let next = 0;
  for (const n of snap.nodes) labels.set(n, `new#${next++}`);
  for (const b of snap.buffers) labels.set(b, `newBuffer#${next++}`);
  for (const w of snap.waves) labels.set(w, `newWave#${next++}`);
  const rootMap = new Map();
  for (const [label, node] of Object.entries(roots)) if (node) rootMap.set(node, label);
  const ref = target => labels.get(target) ?? rootMap.get(target) ?? target?.id ?? target?.name ?? String(target);
  return snap.nodes.map(n => JSON.stringify(nodeSig(n, ref)));
}

const rootsOf = a => ({ sfx: a.sfx, master: a.master, music: a.music, destination: a.ctx?.destination });

function shapeOf(snap) {
  const starts = [];
  const stops = [];
  for (const n of snap.outputs) {
    if (n.startCount > 0) starts.push(n.startedAt);
    if (n.stopCount > 0) stops.push(n.stoppedAt);
  }
  const span = starts.length && stops.length ? Math.max(...stops) - Math.min(...starts) : 0;
  return { oscillators: snap.oscillators.length, outputs: snap.outputs.length, span: round(span) };
}

// Fresh boot per call: clears persisted state, starts a new context, then measures one cue.
function cueSignature(cue, type) {
  disk.clear();
  cries.length = 0;
  const a = boot();
  const m = mark();
  a.play(cue, type);
  const snap = since(m);
  return { a, snap, sig: signature(snap, rootsOf(a)), shape: shapeOf(snap) };
}

function tracesTo(from, target) {
  const seen = new Set();
  const walk = node => {
    if (!node || seen.has(node)) return false;
    seen.add(node);
    for (const next of node.wired ?? []) {
      if (next === target) return true;
      if (walk(next)) return true;
    }
    return false;
  };
  return walk(from);
}

const ALL_CUES = ['hit', 'resist', 'super', 'caught', 'lvl', 'throw', 'shake', 'breakout'];

const { Audio } = await import('../public/js/audio.js');

const boot = () => {
  const a = new Audio();
  a.start();
  return a;
};

// ---- Legacy tests (unchanged) ----

test('the mute flag is written to storage and read back on the next load', () => {
  disk.clear();
  const a = new Audio();
  assert.equal(a.on, true, 'sound is on for a fresh browser');
  assert.equal(a.toggle(), false);
  assert.equal(disk.get('pokeio-mute'), '1');
  assert.equal(new Audio().on, false, 'a reload keeps the player muted');
  assert.equal(new Audio().toggle(), true);
  assert.equal(disk.get('pokeio-mute'), '0');
});

test('a muted start brings the master gain to zero and unmuting restores the saved level', () => {
  disk.clear();
  disk.set('pokeio-mute', '1');
  disk.set('pokeio-volume', '0.4');
  const a = boot();
  assert.equal(a.master.gain.value, 0, 'muted master is silent');
  a.toggle();
  assert.equal(a.master.gain.value, 0.4, 'the saved level comes back after unmuting');
});

test('there is exactly one master gain between every channel and the speakers', () => {
  disk.clear();
  const a = boot();
  const { gains, ctx } = context;
  const toSpeakers = gains.filter(g => g.wired.includes(ctx.destination));
  assert.equal(toSpeakers.length, 1, 'only the master gain reaches the destination');
  assert.equal(toSpeakers[0], a.master);
  for (const g of [a.music, a.sfx]) {
    assert.ok(g.wired.includes(a.master), 'music and sfx feed the master');
    assert.ok(!g.wired.includes(ctx.destination), 'no channel bypasses the master');
  }
  a.setVolumes(0.5, 1);
  assert.ok(a.music.gain.value <= a.master.gain.value, 'the master caps the channels');
});

test('the master level is applied immediately and persisted', () => {
  disk.clear();
  const a = boot();
  assert.equal(a.setVolume(0.25), 0.25);
  assert.equal(a.master.gain.value, 0.25);
  assert.equal(disk.get('pokeio-volume'), '0.25');
  assert.equal(new Audio().volume, 0.25, 'the next load starts at the saved level');
  assert.equal(a.setVolume(9), 1, 'values are clamped to 0..1');
  assert.equal(a.setVolume(-3), 0);
});

test('no sound is produced before the first gesture', () => {
  disk.clear();
  cries.length = 0;
  const a = new Audio();
  a.cry(25);
  a.play('lvl');
  assert.equal(cries.length, 0, 'a cry needs start(), and start() only runs from a click');
  assert.equal(a.ctx, undefined);
  a.start();
  a.cry(25);
  assert.equal(cries.length, 1, 'after the gesture the cry plays through the master level');
  assert.ok(Math.abs(cries[0].volume - 0.35) < 1e-9, 'default level 0.5 is applied to the element volume');
  assert.equal(cries[0].src, '/cries/25.ogg');
  a.toggle();
  a.cry(7);
  assert.equal(cries.length, 1, 'muting silences cries too');
});

// ---- Cue behaviour: richer fake AudioContext + new cues -----------------------------------

test('every required cue schedules at least one output node after start()', () => {
  for (const cue of ALL_CUES) {
    disk.clear();
    cries.length = 0;
    const a = boot();
    const m = mark();
    a.play(cue);
    const s = since(m);
    assert.ok(
      s.oscillators.length + s.bufferSources.length >= 1,
      `play('${cue}') created no oscillator or bufferSource (oscillators=${s.oscillators.length}, bufferSources=${s.bufferSources.length})`,
    );
    assert.ok(
      s.outputs.some(n => n.startCount >= 1),
      `play('${cue}') created output nodes but started none of them`,
    );
  }
});

test('hit, super and resist schedule pairwise distinct audio signatures', () => {
  const rec = {};
  for (const cue of ['hit', 'super', 'resist']) {
    rec[cue] = cueSignature(cue);
    assert.ok(rec[cue].snap.outputs.length >= 1, `play('${cue}') produced no output to compare`);
  }
  for (const [x, y] of [
    ['hit', 'super'],
    ['hit', 'resist'],
    ['super', 'resist'],
  ]) {
    assert.notDeepEqual(rec[x].sig, rec[y].sig, `play('${x}') and play('${y}') have identical audio signatures`);
  }
});

test('caught and lvl are distinct and differ in note count or scheduled span', () => {
  const caught = cueSignature('caught');
  const lvl = cueSignature('lvl');
  assert.ok(caught.snap.outputs.length >= 1, "play('caught') produced no output to compare");
  assert.ok(lvl.snap.outputs.length >= 1, "play('lvl') produced no output to compare");
  assert.notDeepEqual(caught.sig, lvl.sig, "play('caught') and play('lvl') have identical audio signatures");
  const differs = caught.shape.oscillators !== lvl.shape.oscillators || Math.abs(caught.shape.span - lvl.shape.span) > 1e-9;
  assert.ok(differs, `caught and lvl must differ in oscillator count or scheduled span: caught=${JSON.stringify(caught.shape)} lvl=${JSON.stringify(lvl.shape)}`);
});

test('no cue makes a sound before start(): zero output nodes and zero cries', () => {
  disk.clear();
  cries.length = 0;
  const m = mark();
  const a = new Audio();
  for (const cue of ALL_CUES) a.play(cue);
  a.cry(25);
  const s = since(m);
  assert.equal(s.oscillators.length, 0, 'no oscillator may be created before start()');
  assert.equal(s.bufferSources.length, 0, 'no bufferSource may be created before start()');
  assert.equal(s.outputs.length, 0, 'no output node may be created before start()');
  assert.equal(s.cries.length, 0, 'no cry element may be created before start()');
  assert.equal(s.cryPlays, 0, 'no cry may call play() before start()');
  assert.equal(a.ctx, undefined, 'no AudioContext exists before start()');
});

test('a muted player schedules no output nodes and no cries for any cue', () => {
  disk.clear();
  cries.length = 0;
  const a = boot();
  assert.equal(a.toggle(), false, 'toggle() from on mutes the player');
  assert.equal(a.on, false);
  const m = mark();
  for (const cue of ALL_CUES) a.play(cue);
  a.cry(25);
  const s = since(m);
  assert.equal(s.oscillators.length, 0, 'muted: no oscillator for any cue');
  assert.equal(s.bufferSources.length, 0, 'muted: no bufferSource for any cue');
  assert.equal(s.outputs.length, 0, 'muted: no output node for any cue');
  assert.equal(s.cries.length, 0, 'muted: no cry element');
  assert.equal(s.cryPlays, 0, 'muted: no cry play()');
});

test('an unknown cue is a no-op after start()', () => {
  disk.clear();
  cries.length = 0;
  const a = boot();
  const m = mark();
  a.play('definitely-not-a-cue');
  const s = since(m);
  assert.equal(s.oscillators.length, 0, 'unknown cue must not create oscillators');
  assert.equal(s.bufferSources.length, 0, 'unknown cue must not create bufferSources');
  assert.equal(s.outputs.length, 0, 'unknown cue must not create output nodes');
});

test('play honours the sfx mix, routes through sfx, never straight to the speakers, and mute silences it', () => {
  disk.clear();
  cries.length = 0;
  const a = boot();
  assert.equal(typeof a.setMix, 'function', 'Audio exposes setMix()');
  a.setMix({ sfx: 0.25 });
  assert.ok(Math.abs(a.sfx.gain.value - 0.5 * 0.25) < 1e-9, `setMix({ sfx: 0.25 }) should put sfx gain at 0.125, got ${a.sfx.gain.value}`);
  const m = mark();
  a.play('hit');
  const s = since(m);
  assert.ok(s.outputs.length >= 1, "play('hit') produced no output after setMix");
  for (const out of s.outputs) {
    assert.ok(!out.wired.includes(a.ctx.destination), `${out.id} connects directly to the speakers`);
    assert.ok(tracesTo(out, a.sfx), `${out.id} does not route into a.sfx (wired: ${out.wired.map(n => n.id ?? n.name).join(', ')})`);
  }
  for (const n of s.nodes) {
    assert.ok(!n.wired.includes(a.ctx.destination), `${n.id} connects directly to the speakers`);
  }
  assert.equal(a.toggle(), false, 'toggle() mutes');
  const muted = mark();
  for (const cue of ALL_CUES) a.play(cue);
  a.cry(25);
  const silenced = since(muted);
  assert.equal(silenced.outputs.length, 0, 'muted: no new output nodes for any cue');
  assert.equal(silenced.cries.length, 0, 'muted: no cry');
});

// ---- Persisted mix, stage-pitched cries, and master/channel gains ----
// sound.js is loaded lazily so the legacy tests still load if the helper module has not landed yet.
let CRY_PITCH;
let soundLoadError;
try {
  ({ CRY_PITCH } = await import('../public/js/sound.js'));
} catch (err) {
  soundLoadError = err;
}

const requireCryPitch = () => {
  assert.ok(
    CRY_PITCH && typeof CRY_PITCH === 'object' && typeof CRY_PITCH[0] === 'number',
    `public/js/sound.js must export CRY_PITCH with numeric stages${soundLoadError ? ` (load failed: ${soundLoadError.message})` : ''}`,
  );
  assert.equal(CRY_PITCH[0], 0.9, 'CRY_PITCH stage 0 must be 0.9');
  return CRY_PITCH;
};

const fresh = () => {
  disk.clear();
  cries.length = 0;
  context = undefined;
};

const close = (got, want, msg) => {
  assert.ok(typeof got === 'number' && Math.abs(got - want) < 1e-9, `${msg}: expected ${want}, got ${got}`);
};
test('fresh audio defaults to a music/sfx/cries mix of 1', () => {
  fresh();
  const a = new Audio();
  assert.deepEqual(a.mix, { music: 1, sfx: 1, cries: 1 });
});

test('setMix clamps out-of-range categories and keeps in-range fractions, persisting JSON', () => {
  fresh();
  const a = new Audio();

  a.setMix({ music: 2, sfx: -1, cries: 5 });
  assert.deepEqual(a.mix, { music: 1, sfx: 0, cries: 1 }, 'each category is clamped to 0..1');
  assert.ok(disk.has('pokeio-mix'), 'setMix writes pokeio-mix to storage');
  assert.deepEqual(JSON.parse(disk.get('pokeio-mix')), a.mix, 'persisted JSON matches the clamped mix');

  a.setMix({ music: 0.35, sfx: 0.65, cries: 0.45 });
  assert.deepEqual(a.mix, { music: 0.35, sfx: 0.65, cries: 0.45 }, 'in-range fractions are preserved exactly');
  assert.deepEqual(JSON.parse(disk.get('pokeio-mix')), a.mix, 'persisted JSON matches the fractional mix');
});

test('setMix merges partial updates and ignores an empty update', () => {
  fresh();
  const a = new Audio();
  a.setMix({ music: 0.35, sfx: 0.65, cries: 0.45 });

  a.setMix({ music: 0.5 });
  assert.deepEqual(a.mix, { music: 0.5, sfx: 0.65, cries: 0.45 }, 'a music-only update leaves sfx and cries alone');
  assert.deepEqual(JSON.parse(disk.get('pokeio-mix')), a.mix, 'partial update persists the merged mix');

  a.setMix({ sfx: 0.2 });
  assert.deepEqual(a.mix, { music: 0.5, sfx: 0.2, cries: 0.45 }, 'an sfx-only update leaves music and cries alone');

  a.setMix({ cries: 0 });
  assert.deepEqual(a.mix, { music: 0.5, sfx: 0.2, cries: 0 }, 'a cries-only update leaves music and sfx alone');

  a.setMix({ sfx: 9 });
  assert.deepEqual(a.mix, { music: 0.5, sfx: 1, cries: 0 }, 'a partial out-of-range value clamps without resetting others');

  a.setMix({});
  assert.deepEqual(a.mix, { music: 0.5, sfx: 1, cries: 0 }, 'an empty update changes nothing');
  assert.deepEqual(JSON.parse(disk.get('pokeio-mix')), a.mix, 'an empty update still matches storage');
});

test('a saved mix is loaded by the next Audio instance, including when saved before start()', () => {
  fresh();
  const a = new Audio();
  a.setMix({ music: 0.4, sfx: 0.6, cries: 0.2 });
  assert.deepEqual(a.mix, { music: 0.4, sfx: 0.6, cries: 0.2 }, 'mix is live before start()');
  assert.ok(disk.has('pokeio-mix'), 'setMix persists before start()');
  assert.deepEqual(JSON.parse(disk.get('pokeio-mix')), a.mix, 'persisted JSON matches a.mix before start()');

  const b = new Audio();
  assert.deepEqual(b.mix, { music: 0.4, sfx: 0.6, cries: 0.2 }, 'a new instance reads the saved mix');

  const c = boot();
  assert.deepEqual(c.mix, { music: 0.4, sfx: 0.6, cries: 0.2 }, 'a started instance reads the saved mix');
});

test('corrupt or non-object stored mix falls back to the default mix without throwing', () => {
  for (const raw of ['{not json', 'null', '[1,2]']) {
    fresh();
    disk.set('pokeio-mix', raw);
    let a;
    assert.doesNotThrow(() => {
      a = new Audio();
    }, `constructing Audio with ${raw} in storage must not throw`);
    assert.deepEqual(a.mix, { music: 1, sfx: 1, cries: 1 }, `stored ${raw} falls back to the default mix`);
    assert.doesNotThrow(() => a.start(), `starting with ${raw} in storage must not throw`);
    assert.deepEqual(a.mix, { music: 1, sfx: 1, cries: 1 }, `mix stays at defaults after start() with ${raw}`);
    close(a.master.gain.value, 0.5, `master uses the default level with ${raw} in storage`);
    close(a.music.gain.value, 0.22, `music gain uses the default mix with ${raw} in storage`);
    close(a.sfx.gain.value, 0.5, `sfx gain uses the default mix with ${raw} in storage`);
  }
});

test('only the master gain reaches the destination and both channels feed it directly', () => {
  fresh();
  const a = boot();
  const { gains, ctx } = context;
  const toSpeakers = gains.filter(g => g.wired.includes(ctx.destination));
  assert.deepEqual(toSpeakers, [a.master], 'exactly the master gain connects to the destination');
  assert.ok(a.master.wired.includes(ctx.destination), 'the master gain feeds the destination');
  for (const [name, g] of [
    ['music', a.music],
    ['sfx', a.sfx],
  ]) {
    assert.ok(g.wired.includes(a.master), `${name} feeds the master gain directly`);
    assert.ok(!g.wired.includes(ctx.destination), `${name} never connects to the destination`);
  }
});

test('a muted boot zeroes the master and unmuting restores the default level', () => {
  fresh();
  disk.set('pokeio-mute', '1');
  const a = boot();
  assert.equal(a.on, false, 'stored mute flag is honoured');
  assert.equal(a.master.gain.value, 0, 'muted master is silent');
  close(a.music.gain.value, 0.22, 'music gain keeps its mix formula while muted');
  close(a.sfx.gain.value, 0.5, 'sfx gain keeps its mix formula while muted');
  assert.equal(a.toggle(), true, 'toggle unmutes');
  assert.equal(a.master.gain.value, 0.5, 'unmuting restores the default master level 0.5');
});

test('channel gains follow the mix weights 0.22 and 0.5 and are capped by the default master', () => {
  fresh();
  const a = boot();
  close(a.music.gain.value, 0.22, 'default music gain is 0.22 * 1');
  close(a.sfx.gain.value, 0.5, 'default sfx gain is 0.5 * 1');
  assert.ok(a.music.gain.value <= a.master.gain.value, 'default master caps the music channel');
  assert.ok(a.sfx.gain.value <= a.master.gain.value, 'default master caps the sfx channel');

  a.setMix({ music: 0.5, sfx: 0.25, cries: 1 });
  close(a.music.gain.value, 0.11, 'music gain is 0.22 * 0.5 after setMix');
  close(a.sfx.gain.value, 0.125, 'sfx gain is 0.5 * 0.25 after setMix');
  assert.ok(a.music.gain.value <= a.master.gain.value, 'master still caps music after setMix');
  assert.ok(a.sfx.gain.value <= a.master.gain.value, 'master still caps sfx after setMix');

  a.setMix({ music: 0, sfx: 0, cries: 1 });
  close(a.music.gain.value, 0, 'a zero music mix silences the music channel');
  close(a.sfx.gain.value, 0, 'a zero sfx mix silences the sfx channel');
});

test('a mix set before start() is applied to the channel gains when start() runs', () => {
  fresh();
  const a = new Audio();
  a.setMix({ music: 0.5, sfx: 0.25, cries: 1 });
  a.start();
  close(a.master.gain.value, 0.5, 'master uses the default level');
  close(a.music.gain.value, 0.11, 'music gain uses the pre-start mix (0.22 * 0.5)');
  close(a.sfx.gain.value, 0.125, 'sfx gain uses the pre-start mix (0.5 * 0.25)');
});

// The contract fixes channel gains at 0.22 * mix.music and 0.5 * mix.sfx and makes the master the sole
// route to the speakers. Lowering the master therefore must not rewrite the channel nodes: the cap is the
// topology (channel -> master -> destination), not a min() on the channel gain. See B-mix-cry.md.
test('lowering the master changes only the master level while channel formulas and routing hold', () => {
  fresh();
  const a = boot();
  assert.equal(a.setVolume(0.25), 0.25, 'setVolume applies and returns the new level');
  assert.equal(a.master.gain.value, 0.25, 'master gain is 0.25');
  close(a.music.gain.value, 0.22, 'music gain stays 0.22 * 1');
  close(a.sfx.gain.value, 0.5, 'sfx gain stays 0.5 * 1');
  for (const [name, g] of [
    ['music', a.music],
    ['sfx', a.sfx],
  ]) {
    assert.ok(g.wired.includes(a.master), `${name} still routes into the master`);
    assert.ok(!g.wired.includes(context.ctx.destination), `${name} never reaches the speakers except through the master`);
    assert.ok(g.gain.value * a.master.gain.value <= a.master.gain.value + 1e-12, `${name} effective level cannot exceed the 0.25 master`);
  }
});

test('setVolume and toggle move only the master level and persist the master volume', () => {
  fresh();
  const a = boot();
  a.setMix({ music: 0.5, sfx: 0.25, cries: 1 });
  close(a.music.gain.value, 0.11, 'music gain before the volume change');
  close(a.sfx.gain.value, 0.125, 'sfx gain before the volume change');

  assert.equal(a.setVolume(0.25), 0.25, 'setVolume returns the clamped level');
  assert.equal(a.master.gain.value, 0.25, 'setVolume updates the master immediately');
  assert.equal(disk.get('pokeio-volume'), '0.25', 'setVolume persists pokeio-volume');
  close(a.music.gain.value, 0.11, 'music formula is unchanged by setVolume');
  close(a.sfx.gain.value, 0.125, 'sfx formula is unchanged by setVolume');

  assert.equal(a.toggle(), false, 'toggle mutes');
  assert.equal(a.master.gain.value, 0, 'muting zeroes the master');
  assert.equal(disk.get('pokeio-mute'), '1', 'mute flag is persisted');
  close(a.music.gain.value, 0.11, 'music formula remains while muted');
  close(a.sfx.gain.value, 0.125, 'sfx formula remains while muted');

  assert.equal(a.toggle(), true, 'toggle unmutes');
  assert.equal(a.master.gain.value, 0.25, 'unmuting restores the saved master level 0.25');
  assert.equal(disk.get('pokeio-mute'), '0', 'unmute flag is persisted');
});

test('legacy setVolumes(0.5, 1) still updates the channel gains under the default master', () => {
  fresh();
  const a = boot();
  a.setMix({ music: 0.2, sfx: 0.4, cries: 1 });
  close(a.music.gain.value, 0.044, 'music gain before the legacy call');
  close(a.sfx.gain.value, 0.2, 'sfx gain before the legacy call');
  assert.doesNotThrow(() => a.setVolumes(0.5, 1), 'legacy setVolumes does not throw');
  close(a.music.gain.value, 0.11, 'legacy setVolumes sets music gain to 0.22 * 0.5');
  close(a.sfx.gain.value, 0.5, 'legacy setVolumes sets sfx gain to 0.5 * 1');
  assert.ok(a.music.gain.value <= a.master.gain.value, 'the default master caps music after legacy setVolumes');
  assert.ok(a.sfx.gain.value <= a.master.gain.value, 'the default master caps sfx after legacy setVolumes');
});

test('a cry uses the evolution-stage playback rate without preserving pitch', () => {
  const pitch = requireCryPitch();
  for (const stage of [0, 1, 2]) {
    fresh();
    const a = boot();
    a.cry(25, stage);
    assert.equal(cries.length, 1, `stage ${stage} creates exactly one cry element`);
    const el = cries[0];
    assert.equal(el.src, '/cries/25.ogg', `stage ${stage} plays the species cry file`);
    assert.equal(el.playbackRate, pitch[stage], `stage ${stage} sets playbackRate to CRY_PITCH[${stage}]`);
    assert.equal(el.preservesPitch, false, `stage ${stage} disables pitch preservation`);
    assert.equal(el.plays, 1, `stage ${stage} starts playback once`);
  }
});

test('cry stages clamp to the pitch table and default to stage 0', () => {
  const pitch = requireCryPitch();
  fresh();
  const a = boot();
  a.cry(25, -3);
  a.cry(25, 99);
  a.cry(25);
  a.cry(25, undefined);
  assert.equal(cries.length, 4, 'each in-range cry request creates an element');
  assert.equal(cries[0].playbackRate, pitch[0], 'a negative stage clamps to stage 0');
  assert.equal(cries[1].playbackRate, pitch[2], 'an oversized stage clamps to the last stage (index 2)');
  assert.equal(cries[2].playbackRate, 0.9, 'omitting the stage uses stage 0 pitch 0.9');
  assert.equal(cries[2].playbackRate, pitch[0], 'omitted stage equals CRY_PITCH[0]');
  assert.equal(cries[3].playbackRate, pitch[0], 'an explicit undefined stage uses stage 0');
  for (const [i, el] of cries.entries()) {
    assert.equal(el.preservesPitch, false, `cry ${i} disables pitch preservation`);
    assert.equal(el.plays, 1, `cry ${i} starts playback once`);
  }
});

test('cry volume follows 0.7 * mix.cries * master volume', () => {
  fresh();
  const a = boot();
  a.cry(25, 0);
  assert.equal(cries.length, 1, 'default cry creates an element');
  close(cries[0].volume, 0.35, 'default cry volume is 0.7 * 1 * 0.5');

  a.setMix({ music: 0, sfx: 0 });
  a.cry(25, 0);
  assert.equal(cries.length, 2, 'music/sfx mix does not block cries');
  close(cries[1].volume, 0.35, 'music and sfx mix do not change cry volume');

  a.setMix({ cries: 0.5 });
  a.setVolume(0.8);
  a.cry(25, 1);
  assert.equal(cries.length, 3);
  close(cries[2].volume, 0.28, 'cry volume is 0.7 * 0.5 * 0.8');

  a.setMix({ cries: 1 });
  a.setVolume(1);
  a.cry(25, 2);
  assert.equal(cries.length, 4);
  close(cries[3].volume, 0.7, 'cry volume is 0.7 * 1 * 1');
});

test('a cry is silent before start(), while muted, and for a falsy species id', () => {
  const pitch = requireCryPitch();
  fresh();
  const idle = new Audio();
  assert.doesNotThrow(() => idle.cry(25, 2), 'cry before start() does not throw');
  assert.equal(cries.length, 0, 'a cry before start() creates no element');

  const a = boot();
  assert.equal(a.toggle(), false, 'toggle mutes');
  assert.doesNotThrow(() => a.cry(25, 1), 'a muted cry does not throw');
  assert.equal(cries.length, 0, 'a muted cry creates no element');

  assert.equal(a.toggle(), true, 'toggle unmutes');
  a.cry(0, 2);
  a.cry(undefined, 1);
  a.cry(null, 0);
  assert.equal(cries.length, 0, 'a falsy species id is a no-op');

  a.cry(25, 1);
  assert.equal(cries.length, 1, 'an unmuted cry after start() creates one element');
  assert.equal(cries[0].src, '/cries/25.ogg');
  assert.equal(cries[0].plays, 1);
  assert.equal(cries[0].playbackRate, pitch[1]);
  assert.equal(cries[0].preservesPitch, false);
  close(cries[0].volume, 0.35, 'volume uses the defaults after unmuting');
});

test('cry playback promises settle without unhandled rejections', async () => {
  const unhandled = [];
  const onRejection = err => unhandled.push(err);
  process.on('unhandledRejection', onRejection);
  try {
    fresh();
    const a = boot();
    a.cry(25, 0);
    a.cry(25, 2);
    assert.equal(cries.length, 2, 'both cries create elements');
    assert.deepEqual(
      cries.map(el => el.plays),
      [1, 1],
      'each cry element called play() exactly once',
    );
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(unhandled, [], 'cry playback leaves no unhandled rejection');
  } finally {
    process.off('unhandledRejection', onRejection);
  }
});

// ---- Edge cases: idempotent start, mute/volume ordering, mix isolation, storage failures -----

test('a second start() is a no-op and keeps the single master routing', () => {
  fresh();
  const a = boot();
  const firstCtx = a.ctx;
  const { gains, ctx } = context;
  const before = gains.length;
  a.start();
  assert.equal(a.ctx, firstCtx, 'start() reuses the existing context');
  assert.equal(context.ctx, ctx, 'no second AudioContext is created');
  assert.equal(context.gains.length, before, 'no extra gain nodes are created');
  const toSpeakers = context.gains.filter(g => g.wired.includes(ctx.destination));
  assert.deepEqual(toSpeakers, [a.master], 'still exactly the master gain reaches the destination');
  assert.equal(a.master.gain.value, 0.5);
});

test('toggle before start() and volume changes while muted keep the master in sync', () => {
  fresh();
  const a = new Audio();
  assert.equal(a.toggle(), false, 'mute before start');
  assert.equal(disk.get('pokeio-mute'), '1', 'mute flag is stored before start');
  a.start();
  assert.equal(a.master.gain.value, 0, 'started muted master is silent');
  assert.equal(a.setVolume(0.25), 0.25, 'master level can be set while muted');
  assert.equal(a.master.gain.value, 0, 'master stays silent while muted');
  assert.equal(disk.get('pokeio-volume'), '0.25', 'the new level is persisted');
  close(a.music.gain.value, 0.22, 'music formula is unaffected while muted');
  close(a.sfx.gain.value, 0.5, 'sfx formula is unaffected while muted');
  assert.equal(a.toggle(), true, 'unmute');
  assert.equal(a.master.gain.value, 0.25, 'unmuting restores the level chosen while muted');
});

test('setMix stores a fresh mix object and leaves the master volume alone', () => {
  fresh();
  const a = boot();
  a.setVolume(0.4);
  const input = { music: 0.3, sfx: 0.7 };
  a.setMix(input);
  assert.notEqual(a.mix, input, 'the stored mix is a fresh object');
  input.music = 0.9;
  assert.equal(a.mix.music, 0.3, 'mutating the caller object does not change the mix');
  assert.deepEqual(a.mix, { music: 0.3, sfx: 0.7, cries: 1 });
  assert.equal(a.volume, 0.4, 'setMix does not change the master volume');
  assert.equal(a.master.gain.value, 0.4, 'setMix leaves the master gain at the saved volume');
  close(a.music.gain.value, 0.066, 'music gain follows 0.22 * mix.music');
  close(a.sfx.gain.value, 0.35, 'sfx gain follows 0.5 * mix.sfx');
  a.setMix({ cries: 0.2 });
  assert.equal(a.volume, 0.4, 'a partial setMix leaves volume alone');
  assert.deepEqual(a.mix, { music: 0.3, sfx: 0.7, cries: 0.2 });
});

test('setMix tolerates junk values without breaking the 0..1 invariant', () => {
  fresh();
  const a = boot();
  a.setMix({ music: 0.4, sfx: 0.6, cries: 0.8 });
  for (const junk of [{ music: NaN }, { sfx: '0.5' }, { cries: Infinity }, { music: undefined }]) {
    assert.doesNotThrow(() => a.setMix(junk), 'setMix must not throw on junk input');
    for (const k of ['music', 'sfx', 'cries']) {
      const v = a.mix[k];
      assert.ok(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1, `${k} must stay finite in 0..1, got ${v}`);
    }
    assert.deepEqual(JSON.parse(disk.get('pokeio-mix')), a.mix, 'the persisted mix matches the in-memory mix');
  }
  a.setMix({ music: 0.4 });
  assert.deepEqual(a.mix, { music: 0.4, sfx: 0.6, cries: 0.8 }, 'valid updates still merge after junk input');
});

test('a reload clamps out-of-range persisted mix values and fills partial ones from defaults', () => {
  fresh();
  disk.set('pokeio-mix', JSON.stringify({ music: 9, sfx: -3, cries: 0.5 }));
  assert.deepEqual(new Audio().mix, { music: 1, sfx: 0, cries: 0.5 }, 'persisted values are clamped to 0..1 on load');
  disk.set('pokeio-mix', JSON.stringify({ music: 0.25 }));
  assert.deepEqual(new Audio().mix, { music: 0.25, sfx: 1, cries: 1 }, 'missing persisted channels fall back to 1');
});

test('a zeroed sfx mix silences the bus and a zeroed cries mix never raises cry volume', () => {
  fresh();
  const a = boot();
  a.setMix({ sfx: 0 });
  assert.equal(a.sfx.gain.value, 0, 'a zero sfx mix zeroes the sfx bus');
  const m = mark();
  a.play('hit');
  const s = since(m);
  for (const out of s.outputs) {
    assert.ok(tracesTo(out, a.sfx), 'any cue node still routes into the zeroed sfx bus');
    assert.ok(!out.wired.includes(a.ctx.destination), 'cue nodes never bypass the sfx bus and master');
  }
  a.setMix({ cries: 0 });
  a.cry(25, 1);
  assert.ok(cries.length === 0 || cries[cries.length - 1].volume === 0, 'a zero cries mix yields no audible cry');
});

test('a fractional cry stage resolves to a pitch in the CRY_PITCH table', () => {
  const pitch = requireCryPitch();
  fresh();
  const a = boot();
  a.cry(25, 1.7);
  a.cry(25, 2.9);
  assert.equal(cries.length, 2);
  assert.ok(pitch.includes(cries[0].playbackRate), 'a fractional stage maps to a table pitch');
  assert.equal(cries[1].playbackRate, pitch[2], 'a stage above 2 clamps to the top pitch');
});

test('storage failures never break construction or controls', () => {
  fresh();
  const ls = globalThis.localStorage;
  const get = ls.getItem,
    set = ls.setItem;
  const blocked = () => {
    throw new Error('storage blocked');
  };
  ls.getItem = blocked;
  ls.setItem = blocked;
  try {
    const a = new Audio();
    assert.deepEqual(a.mix, { music: 1, sfx: 1, cries: 1 }, 'defaults apply when storage cannot be read');
    assert.equal(a.on, true);
    assert.equal(a.volume, 0.5);
    assert.doesNotThrow(() => a.setMix({ music: 0.3 }), 'setMix survives storage failure');
    assert.equal(a.mix.music, 0.3, 'in-memory mix still updates');
    assert.doesNotThrow(() => a.setVolume(0.4), 'setVolume survives storage failure');
    assert.equal(a.volume, 0.4, 'in-memory volume still updates');
    a.start();
    assert.equal(a.master.gain.value, 0.4);
    assert.equal(a.toggle(), false, 'toggle survives storage failure');
    assert.equal(a.master.gain.value, 0);
    assert.equal(a.toggle(), true);
    assert.equal(a.master.gain.value, 0.4);
    assert.doesNotThrow(() => a.play('hit'), 'playing a cue survives storage failure');
  } finally {
    ls.getItem = get;
    ls.setItem = set;
    disk.clear();
  }
});
