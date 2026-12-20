import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldCore } from '../shared/world/core.js';
import { WorldCoreInput } from '../shared/world/core-input.js';
import { WorldCoreTick } from '../shared/world/core-tick.js';

const readText = rel => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const coreSource = readText('../shared/world/core.js');
const inputSource = readText('../shared/world/core-input.js');
const tickSource = readText('../shared/world/core-tick.js');
const coreLines = coreSource.replace(/\n$/, '').split('\n');

const LegacyWorldCore = WorldCore();
const InputMixin = WorldCoreInput(class {});
const TickMixin = WorldCoreTick(class {});
const inputProto = InputMixin.prototype;
const tickProto = TickMixin.prototype;

const P0_W4_SLICES = [
  ['core-state.js', 1, 153],
  ['core-lookup.js', 154, 290],
  ['core-players.js', 291, 308],
  ['core-input.js', 309, 323],
  ['core-tick.js', 324, 372],
  ['core-weather.js', 373, 442],
  ['core-sites.js', 443, 573],
];

const SLICE_METHOD_RE = /^ {4}([A-Za-z_$][\w$]*)\([^)]*\) \{$/gm;

function sourceMethods(from, to) {
  const text = coreLines.slice(from - 1, to).join('\n');
  return [...text.matchAll(SLICE_METHOD_RE)].map(m => m[1]);
}

function ownMethods(proto) {
  return Object.getOwnPropertyNames(proto).filter(name => name !== 'constructor');
}

test('P0-w4 slice partition: input 309-323 and tick 324-372 leave no gaps or overlaps', () => {
  assert.equal(coreLines.length, 573, 'legacy core.js line count');
  const seen = new Set();
  let next = 1;
  for (const [file, from, to] of P0_W4_SLICES) {
    assert.ok(!seen.has(file), `${file} appears once`);
    seen.add(file);
    assert.ok(to >= from, `${file} non-empty`);
    assert.equal(from, next, `${file} starts at the next unowned line`);
    next = to + 1;
  }
  assert.equal(next, 574, 'all 573 lines are assigned');
  const input = P0_W4_SLICES.find(([file]) => file === 'core-input.js');
  const tick = P0_W4_SLICES.find(([file]) => file === 'core-tick.js');
  assert.deepEqual([input[1], input[2]], [309, 323]);
  assert.deepEqual([tick[1], tick[2]], [324, 372]);
  assert.equal(input[2] + 1, tick[1], 'input and tick slices are adjacent');
});

test('slice boundaries land on setInput, tick and recycle method boundaries', () => {
  assert.equal(coreLines[308], '    setInput(p, i) {');
  assert.equal(coreLines[322], '    }');
  assert.equal(coreLines[323], '    tick(dt) {');
  assert.equal(coreLines[358], '    // A few far-away ambient orbs and idle wilds are recycled each tick so population follows the players.');
  assert.equal(coreLines[359], '    recycle() {');
  assert.equal(coreLines[371], '    }');
  assert.equal(coreLines[372], '    daylight() {');
});

test('prototype method sets match the moved slices', () => {
  assert.deepEqual(sourceMethods(309, 323), ['setInput']);
  assert.deepEqual(sourceMethods(324, 372), ['tick', 'recycle']);
  assert.deepEqual(ownMethods(inputProto), ['setInput']);
  assert.deepEqual(ownMethods(tickProto), ['tick', 'recycle']);
  for (const name of ['setInput', 'tick', 'recycle']) {
    assert.equal(typeof LegacyWorldCore.prototype[name], 'function', `legacy WorldCore.${name}`);
  }
});

test('outer mixins omit constructors and preserve the Base chain', () => {
  assert.doesNotMatch(inputSource, /\bconstructor\s*\(/);
  assert.doesNotMatch(tickSource, /\bconstructor\s*\(/);
  class Base {
    baseValue() {
      return 42;
    }
  }
  const input = new (WorldCoreInput(Base))();
  const tick = new (WorldCoreTick(Base))();
  assert.ok(input instanceof Base);
  assert.ok(tick instanceof Base);
  assert.equal(input.baseValue(), 42);
  assert.equal(tick.baseValue(), 42);
});

test('moved tick/recycle methods are source-identical and setInput covers the legacy contract', () => {
  // F1 round 2 adds busEmitFx inside the event range loop; P2-H adds the impact-stop scaled clock seam.
  // Normalize both declared seams for parity with the legacy core.js reference.
  const normTick = src =>
    src
      .replace(
        `      for (let i = fx0; i < this.fx.length; i++) {
        featureOnEvent(this, this.fx[i]);
        busEmitFx(this, this.fx[i]);
      }`,
        '      for (let i = fx0; i < this.fx.length; i++) featureOnEvent(this, this.fx[i]);',
      )
      .replace(
        `      impactStopAdvance(this, dt);
      const scale = impactStopScale(this);
      const sdt = scale === 1 ? dt : Number.isFinite(dt) && dt > 0 ? dt * scale : 0;
`,
        '',
      )
      .replace(/\bsdt\b/g, 'dt')
      .replace(
        `      if (dt > 0) {
        const want = Math.min(ORBS, 1000 * Math.max(1, this.anchors().length));
        for (let i = 0; i < 40 && this.ambient < want; i++) this.spawnOrb();
        this.recycle();
        this.upkeepWild(dt);
      }`,
        `      const want = Math.min(ORBS, 1000 * Math.max(1, this.anchors().length));
      for (let i = 0; i < 40 && this.ambient < want; i++) this.spawnOrb();
      this.recycle();
      this.upkeepWild(dt);`,
      );
  assert.equal(normTick(tickProto.tick.toString()), normTick(LegacyWorldCore.prototype.tick.toString()));
  assert.equal(tickProto.recycle.toString(), LegacyWorldCore.prototype.recycle.toString());
  // F5 adds epoch/sequence guards to setInput; legacy-shaped inputs still stay byte-compatible on the entity.
  assert.match(inputProto.setInput.toString(), /acceptInput\(p, i\)/);
  assert.match(inputProto.setInput.toString(), /p\.wantCatch = !!\(i\.throw \|\| i\.catch\);/);
});

test('core-input.js and core-tick.js imports stay self-contained', () => {
  assert.match(inputSource, /import \{ clamp \} from '\.\/util\.js';/);
  assert.match(tickSource, /import \{ FAR, ORBS \} from '\.\/util\.js';/);
  assert.match(tickSource, /import \{ featureInit, featureTick, featurePlayerTick, featureOnEvent \} from '\.\.\/features\/registry\.js';/);
  for (const source of [inputSource, tickSource]) {
    assert.doesNotMatch(source, /from ['"]\.\/core\.js['"]/);
    assert.doesNotMatch(source, /Math\.random/);
  }
});

const INPUT_CASES = [
  ['empty input', {}],
  ['normal input', { ix: 0.25, iy: -0.5, aim: 3, ad: 400, use: 1, dodge: true, throw: true }],
  ['in-range diagonal', { ix: 0.6, iy: 0.8, aim: -7, ad: 2000, use: 0 }],
  ['diagonal normalized', { ix: 1, iy: 1, aim: 7, ad: 1, use: 3, catch: 1 }],
  ['out of range', { ix: 5, iy: -9, aim: -30, ad: 5000, use: 9, dodge: 1, catch: 1 }],
  ['NaN values', { ix: NaN, iy: NaN, aim: NaN, ad: NaN, use: NaN, dodge: NaN }],
  ['infinities and strings', { ix: Infinity, iy: -Infinity, aim: '3', ad: Infinity, use: '2', throw: 'x', catch: 0 }],
  ['zero ad defaults 250', { ix: 0, iy: 0, aim: 0, ad: 0, use: -1 }],
  ['negative ad defaults 250', { ix: 0.5, iy: 0, aim: 0, ad: -20, use: 4 }],
  ['fractional use rejected', { ix: -2, iy: 2, aim: 2, ad: 1500, use: 1.5 }],
  ['truthy flags', { ix: 1, iy: -1, aim: -8, ad: 2001, use: 2, dodge: 0, throw: false, catch: 'yes' }],
  ['falsy flags', { ix: -0.5, iy: 0.5, aim: 8, ad: 2000, use: 3, dodge: '', throw: 0, catch: '' }],
];

test('setInput parity on edge inputs between legacy WorldCore and WorldCoreInput', () => {
  const legacyReceiver = Object.create(LegacyWorldCore.prototype);
  const mixedReceiver = new InputMixin();
  for (const [name, input] of INPUT_CASES) {
    const legacyP = { id: 7, ix: 0.75, untouched: 'keep' };
    const mixedP = { id: 7, ix: 0.75, untouched: 'keep' };
    legacyReceiver.setInput(legacyP, input);
    mixedReceiver.setInput(mixedP, input);
    assert.deepEqual(mixedP, legacyP, `${name}: values and types match`);
    assert.deepEqual(Object.keys(mixedP), Object.keys(legacyP), `${name}: property insertion order matches`);
  }
});

test('setInput clamps, normalizes and defaults on representative edges', () => {
  const p = {};
  inputProto.setInput(p, { ix: 3, iy: 4, aim: 99, ad: 0, use: 3, dodge: 1, throw: 0, catch: 'yes' });
  assert.ok(Math.abs(p.ix - 1 / Math.hypot(1, 1)) < 1e-15);
  assert.ok(Math.abs(p.iy - 1 / Math.hypot(1, 1)) < 1e-15);
  assert.equal(p.aim, 7);
  assert.equal(p.ad, 250);
  assert.equal(p.use, 3);
  assert.equal(p.wantDodge, true);
  assert.equal(p.wantCatch, true);

  const q = {};
  inputProto.setInput(q, { ix: NaN, iy: Infinity, aim: NaN, ad: -5, use: 4, dodge: 0, catch: '' });
  assert.equal(q.ix, 0);
  assert.equal(q.iy, 0);
  assert.equal(q.aim, 0);
  assert.equal(q.ad, 250);
  assert.equal(q.use, -1);
  assert.equal(q.wantDodge, false);
  assert.equal(q.wantCatch, false);
});

const TICK_ORDER = [
  ['fx0 capture', /const fx0 = this\.fx\.length;/],
  ['featureInit', /featureInit\(this\);/],
  ['impactStopAdvance', /impactStopAdvance\(this, dt\);/],
  ['impactStopScale', /const sdt = scale === 1 \? dt : /],
  ['stepField', /this\.stepField\(sdt\);/],
  ['player loop', /for \(const p of this\.players\.values\(\)\)/],
  ['featurePlayerTick', /featurePlayerTick\(this, p, sdt\);/],
  ['stepHosted', /this\.stepHosted\(sdt\);/],
  ['featureTick', /featureTick\(this, sdt\);/],
  ['ambient spawn cap', /for \(let i = 0; i < 40 && this\.ambient < want; i\+\+\) this\.spawnOrb\(\);/],
  ['recycle', /this\.recycle\(\);/],
  ['upkeepWild', /this\.upkeepWild\(sdt\);/],
  ['featureOnEvent range + busEmitFx', /for \(let i = fx0; i < this\.fx\.length; i\+\+\) \{\s*featureOnEvent\(this, this\.fx\[i\]\);\s*busEmitFx\(this, this\.fx\[i\]\);\s*\}/],
];

test('tick keeps fx0/featureInit/stepHosted/recycle/upkeepWild/featureOnEvent ordering', () => {
  const tickBody = tickProto.tick.toString();
  let lastEnd = -1;
  for (const [name, pattern] of TICK_ORDER) {
    const match = pattern.exec(tickBody);
    assert.ok(match, `tick contains ${name}`);
    assert.ok(match.index > lastEnd, `${name} appears after the previous step`);
    lastEnd = match.index + match[0].length;
  }
  assert.match(tickSource, /^ {4}tick\(dt\) \{$/m);
  assert.match(tickSource, /^ {4}recycle\(\) \{$/m);
  assert.match(tickBody, /\/\/ BR-STORY-S2: regional mystery chapter 3 completes/);
  assert.match(tickBody, /\/\/ BR-HOSTED: new site\/relic discoveries/);
});

test('recycle keeps the 40-iteration cap, orb/wild order and single rand draw', () => {
  const recycleBody = tickProto.recycle.toString();
  assert.match(tickSource, /\/\/ A few far-away ambient orbs and idle wilds are recycled each tick/);
  assert.match(recycleBody, /if \(!this\.orbIt\) this\.orbIt = this\.orbs\.values\(\);/);
  assert.match(recycleBody, /for \(let i = 0; i < 40; i\+\+\) \{/);
  assert.match(recycleBody, /if \(n\.value\.a && !this\.nearAnchor\(n\.value\.x, n\.value\.y, FAR\)\) this\.removeOrb\(n\.value\);/);
  assert.match(recycleBody, /if \(this\.rand\(\) < 0\.2\) for \(const p of this\.players\.values\(\)\)/);
  assert.equal((tickProto.tick.toString().match(/this\.rand\(\)/g) || []).length, 0);
  assert.equal((recycleBody.match(/this\.rand\(\)/g) || []).length, 1);
});
