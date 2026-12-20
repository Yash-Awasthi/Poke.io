// Exercises every enabled client feature hook in Node with empty state and stub canvas/cam.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as nodeModule from 'node:module';
import { generateFeatures } from './gen-features.mjs';
import { filterModules } from './smoke-features.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Browser feature modules import root-relative paths like /shared/rules.js; map them onto the repo.
function registerRootLoader() {
  const resolve = (specifier, context, nextResolve) => {
    if (specifier.startsWith('/shared/') || specifier.startsWith('/js/')) {
      const rel = specifier.startsWith('/js/') ? 'public' + specifier : specifier.slice(1);
      return { url: pathToFileURL(path.join(ROOT, rel)).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  };
  if (typeof nodeModule.registerHooks === 'function') {
    nodeModule.registerHooks({ resolve });
    return;
  }
  const source = `
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = ${JSON.stringify(ROOT)};
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('/shared/') || specifier.startsWith('/js/')) {
    const rel = specifier.startsWith('/js/') ? 'public' + specifier : specifier.slice(1);
    return { url: pathToFileURL(path.join(root, rel)).href, shortCircuit: true };
  }
  return next(specifier, context);
}
`;
  nodeModule.register('data:text/javascript,' + encodeURIComponent(source));
}

export const filterClientModules = filterModules;

function errorText(err) {
  return err?.stack || err?.message || String(err);
}

function chainStub() {
  const proxy = new Proxy(function () {}, {
    get(_target, prop) {
      if (prop === 'length') return 0;
      if (prop === 'then' || prop === 'toJSON') return undefined;
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === 'toString') return () => '';
      return proxy;
    },
    apply: () => proxy,
    construct: () => proxy,
    set: () => true,
  });
  return proxy;
}

function makeCam() {
  const fallback = chainStub();
  const base = { x: 0, y: 0, ox: 0, oy: 0, tx: 0, ty: 0, w: 800, h: 600, width: 800, height: 600, zoom: 1, scale: 1 };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === 'then' || prop === 'toJSON') return undefined;
      if (prop === Symbol.toPrimitive) return () => 0;
      return fallback;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

function probeEvent() {
  const target = chainStub();
  return {
    type: 'keydown',
    key: 'w',
    code: 'KeyW',
    keyCode: 87,
    which: 87,
    repeat: false,
    button: 0,
    buttons: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    clientX: 0,
    clientY: 0,
    target,
    currentTarget: target,
    preventDefault() {},
    stopPropagation() {},
  };
}

function callKeys(mod, state, ev, report, seen = new Set()) {
  const walk = (value, label) => {
    if (typeof value === 'function') return report(label, () => value.call(mod, state, ev));
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const [name, child] of Object.entries(value)) walk(child, `${label}.${name}`);
  };
  if (typeof mod.keys === 'function') report('keys', () => mod.keys.call(mod, state, ev));
  else if (mod.keys && typeof mod.keys === 'object') walk(mod.keys, 'keys');
}

async function main() {
  generateFeatures();
  registerRootLoader();
  const { default: modules } = await import('../public/js/features/index.js');
  const { enabled, declaredOff, duplicates, invalid } = filterModules(modules);
  const failures = [];
  const failLabels = [];
  const addFailure = (reason, label) => {
    failures.push(reason);
    failLabels.push(label);
  };

  for (const reason of invalid) addFailure(reason, 'index');
  for (const dup of duplicates) addFailure(`duplicate id "${dup.id}" at positions ${dup.positions.join(', ')}`, dup.id);

  for (const mod of enabled) {
    const id = mod.id;
    const state = {};
    const ctx = chainStub();
    const cam = makeCam();
    const report = (label, call) => {
      try {
        call();
      } catch (err) {
        addFailure(`${id}.${label} threw: ${errorText(err)}`, `${id}.${label}`);
      }
    };
    if (typeof mod.onSnapshot === 'function') report('onSnapshot', () => mod.onSnapshot(state, null));
    if (typeof mod.drawWorld === 'function') report('drawWorld', () => mod.drawWorld(ctx, cam, state));
    if (typeof mod.drawHud === 'function') report('drawHud', () => mod.drawHud(ctx, state));
    callKeys(mod, state, probeEvent(), report);
    if (typeof mod.panel === 'function') report('panel', () => mod.panel(state));
    if (typeof mod.onEvent === 'function') report('onEvent', () => mod.onEvent(state, null));
  }

  const offIds = declaredOff.join(', ');
  const dupIds = duplicates.map(d => d.id).join(', ');
  if (failures.length) {
    console.error(`client features smoke: FAILED (${failures.length} problem${failures.length === 1 ? '' : 's'})`);
    for (const failure of failures) console.error('  ' + failure);
    console.error(`declared-off: ${declaredOff.length} [${offIds}]`);
    console.error(`duplicates: ${duplicates.length} [${dupIds}]`);
    console.error(`fails: ${failures.length} [${failLabels.join(', ')}]`);
    process.exitCode = 1;
    return;
  }
  console.log(`client features smoke: ${enabled.length} modules ok`);
  console.log(`declared-off: ${declaredOff.length} [${offIds}]`);
  console.log(`duplicates: ${duplicates.length} [${dupIds}]`);
  console.log('fails: 0 []');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().catch(err => {
    console.error('client features smoke: FAILED (1 problem)');
    console.error('  ' + errorText(err));
    process.exitCode = 1;
  });
}
