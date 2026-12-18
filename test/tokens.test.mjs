// Contract tests for the master token module (public/js/tokens.js): the 81 CSS variables, data tables,
// contrast pairs, colour maths and a seeded property loop. Pure Node: no DOM, no data/ imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPE_COLORS } from '../shared/rules.js';
import {
  BORDER,
  COLORS,
  CONTRAST,
  CSS_VARS,
  MOTION,
  OUTLINE,
  RADIUS,
  SHADOW,
  SPACE,
  STATUS_UI,
  THEME,
  TYPE_SCALE,
  TYPE_STYLE,
  TYPE_UI,
  TYPE_VARS,
  clearType,
  composite,
  contrastRatio,
  cssTokens,
  cssVar,
  cssVars,
  luminance,
  mix,
  paintType,
  parseColor,
  rgba,
  statusUi,
  toHex,
  token,
  typeColor,
  typeStyle,
  typeUi,
} from '../public/js/tokens.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepo = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// The canonical :root block from docs/loop/designs/v1-art-direction.md §3.1, in spec order.
const EXPECTED_VARS = {
  '--pk-ink': '#2b2338',
  '--pk-ink-soft': '#4a4159',
  '--pk-muted': '#6a6078',
  '--pk-paper': '#fbf6e4',
  '--pk-surface': '#fffdf6',
  '--pk-sunken': '#e7dcc0',
  '--pk-trim': '#b5810c',
  '--pk-scrim': 'rgba(28, 22, 44, 0.72)',
  '--pk-scrim-top': 'rgba(28, 22, 44, 0.34)',
  '--pk-scrim-bottom': 'rgba(28, 22, 44, 0.84)',
  '--pk-red': '#c4302f',
  '--pk-red-hover': '#cf3837',
  '--pk-blue': '#3060b0',
  '--pk-blue-deep': '#203878',
  '--pk-gold': '#f8d030',
  '--pk-gold-tint': '#fdf1b5',
  '--pk-amber': '#f8b030',
  '--pk-amber-ink': '#8a5200',
  '--pk-green': '#4fc46a',
  '--pk-green-ink': '#1f6b38',
  '--pk-info': '#40c8f8',
  '--pk-info-ink': '#0b5c78',
  '--pk-purple': '#7838c8',
  '--pk-purple-hover': '#8848d8',
  '--pk-purple-deep': '#56268a',
  '--pk-slate': '#565e7a',
  '--pk-hp-high': '#4fc46a',
  '--pk-hp-mid': '#f8d030',
  '--pk-hp-low': '#f0564a',
  '--pk-xp': '#40c8f8',
  '--pk-quest': '#f8b030',
  '--pk-stat-low': '#f08a3c',
  '--pk-track': '#3d3348',
  '--pk-on-dark': '#fffdf6',
  '--pk-disabled-fg': '#5a5168',
  '--pk-overlay-danger': '#a32240',
  '--pk-overlay-feed': '#4a3f60',
  '--pk-rule': 'rgba(43, 35, 56, 0.26)',
  '--pk-cd-mask': 'rgba(43, 35, 56, 0.62)',
  '--pk-cd-mask-deep': 'rgba(255, 253, 246, 0.55)',
  '--pk-toast-bg': 'rgba(43, 35, 56, 0.94)',
  '--pk-feed-bg': 'rgba(43, 35, 56, 0.88)',
  '--pk-chat-plate': 'rgba(43, 35, 56, 0.78)',
  '--pk-focus': '#f8d030',
  '--pk-stamp-mid': '#cfc8de',
  '--pk-stamp-low': '#a79fba',
  '--pk-world-void': '#54806c',
  '--pk-shadow-dom': '2px 3px 0 rgba(43, 35, 56, 0.42)',
  '--pk-shadow-lip': '2px 3px 0 #2b2338',
  '--pk-shadow-pressed': '1px 1px 0 #2b2338',
  '--pk-shadow-ground': 'rgba(24, 16, 40, 0.3)',
  '--pk-shadow-ground-soft': 'rgba(24, 16, 40, 0.22)',
  '--pk-shadow-chat': '1px 1px 0 #2b2338',
  '--pk-glow-gold': '0 0 12px #f8d030',
  '--pk-sp-1': '2px',
  '--pk-sp-2': '4px',
  '--pk-sp-3': '6px',
  '--pk-sp-4': '8px',
  '--pk-sp-5': '10px',
  '--pk-sp-6': '12px',
  '--pk-sp-8': '16px',
  '--pk-sp-10': '20px',
  '--pk-sp-12': '24px',
  '--pk-r-xs': '2px',
  '--pk-r-sm': '4px',
  '--pk-r-md': '6px',
  '--pk-bw-1': '1px',
  '--pk-bw-2': '2px',
  '--pk-bw-3': '3px',
  '--pk-bw-4': '4px',
  '--pk-font': "'Press Start 2P', 'Courier New', monospace",
  '--pk-text': '8px',
  '--pk-text-lg': '16px',
  '--pk-leading': '1.5',
  '--pk-dur-fast': '100ms',
  '--pk-dur-press': '80ms',
  '--pk-dur-bar': '150ms',
  '--pk-dur-feed': '500ms',
  '--pk-dur-sign': '350ms',
  '--pk-ease-out': 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  '--pk-ease-step': 'steps(2, end)',
};

const SHADOW_NAMES = ['--pk-shadow-dom', '--pk-shadow-lip', '--pk-shadow-pressed', '--pk-shadow-ground', '--pk-shadow-ground-soft', '--pk-shadow-chat', '--pk-glow-gold'];
const TYPE_NAMES = ['--pk-font', '--pk-text', '--pk-text-lg', '--pk-leading'];

function keyGroups(keys) {
  const out = { colour: [], shadow: [], space: [], radius: [], border: [], type: [], motion: [], world: [] };
  for (const k of keys) {
    if (SHADOW_NAMES.includes(k)) out.shadow.push(k);
    else if (TYPE_NAMES.includes(k)) out.type.push(k);
    else if (k === '--pk-world-void') out.world.push(k);
    else if (k.startsWith('--pk-sp-')) out.space.push(k);
    else if (k.startsWith('--pk-r-')) out.radius.push(k);
    else if (k.startsWith('--pk-bw-')) out.border.push(k);
    else if (k.startsWith('--pk-dur-') || k.startsWith('--pk-ease-')) out.motion.push(k);
    else out.colour.push(k);
  }
  return out;
}

const stripCssComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripJsComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
const rootBlocks = css => [...css.matchAll(/:root\s*\{([^}]*)\}/g)];

function contexts(src, re, limit = 5) {
  const out = [];
  for (const m of src.matchAll(re)) {
    const start = Math.max(0, m.index - 30);
    const end = Math.min(src.length, m.index + m[0].length + 30);
    out.push(JSON.stringify(src.slice(start, end).replace(/\s+/g, ' ')));
    if (out.length >= limit) break;
  }
  return out;
}

function kebab(key) {
  return key.replace(/[A-Z]/g, ch => '-' + ch.toLowerCase());
}

test('token format, CSS_VARS keys and module contract', () => {
  const keys = Object.keys(CSS_VARS);
  assert.equal(keys.length, 81, `CSS_VARS has 81 keys (got ${keys.length})`);
  for (const k of keys) assert.match(k, /^--pk-[a-z0-9-]+$/, `CSS_VARS key ${k} is --pk-* lowercase`);
  for (const legacy of ['--ink', '--line', '--paper', '--red']) assert.equal(Object.hasOwn(CSS_VARS, legacy), false, `CSS_VARS has no legacy key ${legacy}`);
  assert.deepEqual(keys, Object.keys(EXPECTED_VARS), 'CSS_VARS keeps the canonical :root key order');
  assert.deepEqual(CSS_VARS, EXPECTED_VARS, 'CSS_VARS equals the spec §3.1 :root block string-for-string');

  const g = keyGroups(keys);
  assert.deepEqual(
    [g.colour.length, g.shadow.length, g.space.length, g.radius.length, g.border.length, g.type.length, g.motion.length, g.world.length],
    [46, 7, 9, 3, 4, 4, 7, 1],
    'key groups: 46 colour + 7 shadow/glow + 9 spacing + 3 radius + 4 border + 4 type + 7 motion + 1 world void = 81',
  );

  const checkColour = (k, v) => {
    assert.equal(typeof v, 'string', `${k} value is a string`);
    if (v.startsWith('#')) {
      assert.match(v, /^#[0-9a-f]{6}$/, `${k} must be lowercase 6-digit hex (got ${JSON.stringify(v)})`);
      return;
    }
    const m = /^rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0(?:\.\d+)?|1(?:\.0+)?|\.\d+)\)$/.exec(v);
    assert.ok(m, `${k} must be #rrggbb or rgba(r, g, b, a) (got ${JSON.stringify(v)})`);
    const rgb = m.slice(1, 4).map(Number);
    const a = Number(m[4]);
    assert.ok(
      rgb.every(n => n >= 0 && n <= 255),
      `${k} channels must be 0..255 (got ${JSON.stringify(v)})`,
    );
    assert.ok(a >= 0 && a <= 1, `${k} alpha must be 0..1 (got ${JSON.stringify(v)})`);
  };

  for (const [k, v] of Object.entries(CSS_VARS)) {
    if (g.shadow.includes(k)) {
      if (v.startsWith('#') || v.startsWith('rgb')) checkColour(k, v);
      else assert.match(v, /^(\d+px \d+px 0 (rgba?\(.+\)|#[0-9a-f]{6})|0 0 12px #[0-9a-f]{6})$/, `${k} is a shadow or glow string (got ${JSON.stringify(v)})`);
    } else if (g.space.includes(k) || g.radius.includes(k) || g.border.includes(k)) {
      assert.match(v, /^\d+px$/, `${k} is a px length (got ${JSON.stringify(v)})`);
    } else if (g.type.includes(k)) {
      if (k === '--pk-font') assert.equal(v, "'Press Start 2P', 'Courier New', monospace", '--pk-font is the spec font stack');
      else if (k === '--pk-leading') assert.match(v, /^\d+(\.\d+)?$/, `${k} is unitless (got ${JSON.stringify(v)})`);
      else assert.match(v, /^\d+px$/, `${k} is a px length (got ${JSON.stringify(v)})`);
    } else if (g.motion.includes(k)) {
      if (k.startsWith('--pk-dur-')) assert.match(v, /^\d+ms$/, `${k} is a duration in ms (got ${JSON.stringify(v)})`);
      else assert.equal(v, EXPECTED_VARS[k], `${k} is the spec easing string`);
    } else if (g.world.includes(k)) {
      checkColour(k, v);
    } else {
      checkColour(k, v);
    }
  }

  assert.equal(CSS_VARS['--pk-world-void'], '#54806c', '--pk-world-void is #54806c');
  assert.equal(CSS_VARS['--pk-ink'], '#2b2338', '--pk-ink is #2b2338');
  assert.equal(CSS_VARS['--pk-font'], "'Press Start 2P', 'Courier New', monospace", '--pk-font is the spec string');
  assert.equal(CSS_VARS['--pk-shadow-ground'], 'rgba(24, 16, 40, 0.3)', '--pk-shadow-ground');
  assert.equal(CSS_VARS['--pk-shadow-ground-soft'], 'rgba(24, 16, 40, 0.22)', '--pk-shadow-ground-soft');
  assert.equal(CSS_VARS['--pk-shadow-dom'], '2px 3px 0 rgba(43, 35, 56, 0.42)', '--pk-shadow-dom');
  assert.equal(CSS_VARS['--pk-shadow-lip'], '2px 3px 0 #2b2338', '--pk-shadow-lip');
  assert.equal(CSS_VARS['--pk-shadow-pressed'], '1px 1px 0 #2b2338', '--pk-shadow-pressed');
  assert.equal(CSS_VARS['--pk-shadow-chat'], '1px 1px 0 #2b2338', '--pk-shadow-chat');
  assert.equal(CSS_VARS['--pk-glow-gold'], '0 0 12px #f8d030', '--pk-glow-gold');
  assert.equal(CSS_VARS['--pk-scrim'], 'rgba(28, 22, 44, 0.72)', '--pk-scrim');
  assert.equal(CSS_VARS['--pk-cd-mask'], 'rgba(43, 35, 56, 0.62)', '--pk-cd-mask');
  assert.equal(CSS_VARS['--pk-cd-mask-deep'], 'rgba(255, 253, 246, 0.55)', '--pk-cd-mask-deep');

  const derived = cssVars(THEME);
  assert.deepEqual(derived, CSS_VARS, 'cssVars(THEME) deep-equals CSS_VARS');
  assert.deepEqual(Object.keys(derived), keys, 'cssVars(THEME) has the same 81 keys in the same order');
  const back = {};
  for (const k of keys) back[k] = derived[k];
  assert.deepEqual(back, CSS_VARS, 'cssVars(THEME) matches CSS_VARS in both directions');
  assert.deepEqual(cssVars(), CSS_VARS, 'cssVars() defaults to THEME');

  const expectedBlock =
    ':root {\n' +
    Object.entries(CSS_VARS)
      .map(([k, v]) => '  ' + k + ': ' + v + ';')
      .join('\n') +
    '\n}';
  const block = cssTokens();
  assert.equal(block, expectedBlock, 'cssTokens() equals the CSS_VARS-derived :root block');
  assert.equal(block.endsWith('}'), true, 'cssTokens() has no trailing newline');
  const lines = block.split('\n');
  assert.equal(lines.length, 83, 'cssTokens() is :root + 81 var lines + closing brace');
  assert.equal(lines[0], ':root {', 'first line is :root {');
  assert.equal(lines[1], '  --pk-ink: #2b2338;', 'second line is --pk-ink');
  assert.equal(lines.includes('  --pk-world-void: #54806c;'), true, '--pk-world-void line is literal in the block');
  assert.equal(lines.includes("  --pk-font: 'Press Start 2P', 'Courier New', monospace;"), true, '--pk-font line is literal in the block');
  assert.equal(lines.includes('  --pk-ease-step: steps(2, end);'), true, '--pk-ease-step line is literal in the block');
  assert.equal(lines[lines.length - 2], '  --pk-ease-step: steps(2, end);', 'penultimate line');
  assert.equal(lines[lines.length - 1], '}', 'last line is the closing brace');
  assert.equal(cssTokens('#x'), block.replace(/^:root \{/, '#x {'), 'cssTokens(selector) replaces the selector');
  assert.equal(cssTokens('#x').startsWith('#x {'), true, 'cssTokens("#x") starts with #x {');

  const frozen = { CSS_VARS, THEME, TYPE_UI, STATUS_UI, TYPE_STYLE, COLORS, SHADOW, MOTION, TYPE_VARS, CONTRAST };
  for (const [name, obj] of Object.entries(frozen)) assert.equal(Object.isFrozen(obj), true, `${name} is frozen`);
  for (const [label, obj] of [
    ['THEME.terrain', THEME.terrain],
    ['THEME.fx', THEME.fx],
    ['THEME.type', THEME.type],
    ['THEME.canvas', THEME.canvas],
    ['SHADOW.ground', SHADOW.ground],
    ['SHADOW.dom', SHADOW.dom],
  ]) {
    assert.equal(Object.isFrozen(obj), true, `${label} is frozen`);
  }
  assert.throws(
    () => {
      CSS_VARS['--pk-ink'] = '#000000';
    },
    TypeError,
    'mutating CSS_VARS throws in strict mode',
  );
  assert.equal(CSS_VARS['--pk-ink'], '#2b2338', 'CSS_VARS is unchanged after the mutation attempt');
  assert.throws(
    () => {
      THEME.fx.ink = '#000000';
    },
    TypeError,
    'mutating THEME.fx throws',
  );
  assert.throws(
    () => {
      TYPE_VARS[0] = '--pk-nope';
    },
    TypeError,
    'mutating TYPE_VARS throws',
  );
  assert.throws(
    () => {
      COLORS.paper = '#000000';
    },
    TypeError,
    'mutating COLORS throws',
  );

  assert.deepEqual(OUTLINE, { color: '#2b2338', tilePx: 1, spritePx: 1, fxPx: 2, hudPx: 3, textPx: 3, darkColor: '#cfc7e8' }, 'OUTLINE contract');
  assert.deepEqual(
    SHADOW,
    {
      dx: 0.18,
      dy: 1.1,
      alpha: 0.34,
      color: '#181028',
      ground: {
        rgb: [24, 16, 40],
        alpha: 0.3,
        dx: 0.18,
        dy: 1.1,
        rx: 0.9,
        ry: 0.3,
        stepRx: 0.1,
        stepRy: 0.06,
        stepAlpha: 0.08,
        bossAlpha: 0.34,
        tailAlpha: 0.3,
        faintAlpha: 0.2,
        rollAlpha: 0.26,
        softAlpha: 0.22,
      },
      dom: { dx: 2, dy: 3, alpha: 0.42, color: '#2b2338' },
      lip: { dx: 2, dy: 3, color: '#2b2338' },
      pressed: { dx: 1, dy: 1, color: '#2b2338' },
      light: [-1, -1],
    },
    'SHADOW equals the exact §3.2 contract',
  );
  assert.ok(SHADOW.dy > 0 && SHADOW.dx > 0, 'SHADOW casts down-right');
  assert.equal(SHADOW.color, '#181028', 'SHADOW colour is ground #181028');
  assert.deepEqual(SHADOW.light, [-1, -1], 'SHADOW light vector is top-left');
  assert.deepEqual(SPACE, { 1: 2, 2: 4, 3: 6, 4: 8, 5: 10, 6: 12, 8: 16, 10: 20, 12: 24 }, 'SPACE contract');
  assert.deepEqual(TYPE_SCALE, { text: 8, textLg: 16, leading: 1.5 }, 'TYPE_SCALE contract');
  assert.deepEqual(RADIUS, { xs: 2, sm: 4, md: 6 }, 'RADIUS contract');
  assert.deepEqual(BORDER, { 1: 1, 2: 2, 3: 3, 4: 4 }, 'BORDER contract');
  assert.deepEqual(
    MOTION,
    { fastMs: 100, pressMs: 80, barMs: 150, feedFadeMs: 500, signMs: 350, signHoldMs: 2800, toastMs: 1500, feedMs: 6000, easeOut: 'cubic-bezier(0.2, 0.8, 0.2, 1)', easeStep: 'steps(2, end)' },
    'MOTION contract',
  );

  const colorEntries = Object.entries(COLORS);
  assert.equal(colorEntries.length, 46, `COLORS has 46 roles (got ${colorEntries.length})`);
  for (const [k, v] of colorEntries) {
    const cssKey = '--pk-' + kebab(k);
    assert.equal(Object.hasOwn(CSS_VARS, cssKey), true, `COLORS.${k} maps to CSS var ${cssKey}`);
    assert.equal(v, CSS_VARS[cssKey], `COLORS.${k} equals ${cssKey}`);
  }

  assert.deepEqual(Object.keys(THEME).sort(), ['border', 'canvas', 'colors', 'fx', 'motion', 'radius', 'shadow', 'space', 'terrain', 'type'], 'THEME key set');
  assert.deepEqual(THEME.terrain, { void: '#54806c', grade: 'rgba(255, 243, 214, 0.05)', halo: '#f8d030' }, 'THEME.terrain contract');
  assert.equal(THEME.type.font, CSS_VARS['--pk-font'], 'THEME.type.font equals --pk-font');
  assert.deepEqual(THEME.type, { font: "'Press Start 2P', 'Courier New', monospace", text: 8, textLg: 16, leading: 1.5 }, 'THEME.type contract');
  assert.deepEqual(THEME.colors, COLORS, 'THEME.colors equals COLORS');
  assert.deepEqual(THEME.shadow, SHADOW, 'THEME.shadow equals SHADOW');
  assert.deepEqual(THEME.space, SPACE, 'THEME.space equals SPACE');
  assert.deepEqual(THEME.radius, RADIUS, 'THEME.radius equals RADIUS');
  assert.deepEqual(THEME.border, BORDER, 'THEME.border equals BORDER');
  assert.deepEqual(THEME.motion, MOTION, 'THEME.motion equals MOTION');

  const fx = THEME.fx;
  const canonicalFx = {
    ink: '#2b2338',
    paper: '#fbf6e4',
    white: '#ffffff',
    ballRed: '#e83030',
    super: '#f86030',
    resist: '#c8c8c8',
    level: '#f8d030',
    capture: '#f8e030',
    captureRed: '#f85858',
    heal: '#4fc46a',
    healCore: '#d8f8e0',
    buff: '#f8b030',
    debuff: '#6090f8',
    shield: '#78f8c8',
    danger: '#c4302f',
    br: '#c060ff',
    brFill: 'rgba(110, 30, 160, 0.30)',
    focus: '#5890f8',
    magic: '#d8a8ff',
    orbExp: '#f8f0a0',
    orbXp: '#c0e8ff',
    orbMega: '#e060e8',
    orbDmax: '#f84060',
    reticle: 'rgba(255, 253, 246, 0.85)',
  };
  for (const [k, v] of Object.entries(canonicalFx)) assert.equal(fx[k], v, `THEME.fx.${k} equals ${v}`);
  assert.equal(fx.ink, OUTLINE.color, 'THEME.fx.ink equals OUTLINE.color');
  assert.equal(fx.ink, CSS_VARS['--pk-ink'], 'THEME.fx.ink equals --pk-ink');
  assert.equal(fx.paper, CSS_VARS['--pk-paper'], 'THEME.fx.paper equals --pk-paper');
  assert.equal(fx.danger, CSS_VARS['--pk-red'], 'THEME.fx.danger equals --pk-red');
  assert.equal(fx.heal, CSS_VARS['--pk-green'], 'THEME.fx.heal equals --pk-green');
  assert.equal(fx.buff, CSS_VARS['--pk-amber'], 'THEME.fx.buff equals --pk-amber');
  assert.equal(fx.level, CSS_VARS['--pk-gold'], 'THEME.fx.level equals --pk-gold');
  assert.equal(fx.orbExp, '#f8f0a0', 'THEME.fx.orbExp');
  assert.equal(fx.orbXp, '#c0e8ff', 'THEME.fx.orbXp');
  assert.equal(fx.orbMega, '#e060e8', 'THEME.fx.orbMega');
  assert.equal(fx.orbDmax, '#f84060', 'THEME.fx.orbDmax');
  assert.equal(fx.reticle, 'rgba(255, 253, 246, 0.85)', 'THEME.fx.reticle');
  assert.equal(fx.brFill, 'rgba(110, 30, 160, 0.30)', 'THEME.fx.brFill');
  for (const k of ['core', 'crit', 'weak', 'lvl', 'statUp', 'statDown', 'spark', 'earth', 'brRing', 'orbEnergy', 'boom']) {
    assert.match(fx[k], /^(#[0-9a-f]{6}|rgba\(.+\))$/, `THEME.fx compatibility alias ${k} is a lowercase colour`);
  }
  const fxLightKeys = Object.keys(fx.light).sort();
  assert.deepEqual(fxLightKeys, Object.keys(TYPE_COLORS).sort(), 'THEME.fx.light has the 18 TYPE_COLORS keys');
  assert.equal(fxLightKeys.length, 18, 'THEME.fx.light has 18 entries');
  for (const [t, v] of Object.entries(fx.light)) assert.match(v, /^(#[0-9a-f]{6}|rgba\(.+\))$/, `THEME.fx.light.${t} is a lowercase colour`);

  assert.deepEqual(TYPE_VARS, ['--pk-type-bg', '--pk-type-fg', '--pk-type-sub', '--pk-type-mask'], 'TYPE_VARS is the four --pk-type-* names');
  assert.deepEqual(
    {
      tagFont: THEME.canvas.tagFont,
      bigFont: THEME.canvas.bigFont,
      strokeTag: THEME.canvas.strokeTag,
      hpHeight: THEME.canvas.hpHeight,
      hpFrame: THEME.canvas.hpFrame,
      hpMinWidth: THEME.canvas.hpMinWidth,
      chipW: THEME.canvas.chipW,
      chipH: THEME.canvas.chipH,
      chipFont: THEME.canvas.chipFont,
      chipStroke: THEME.canvas.chipStroke,
      aimCore: THEME.canvas.aimCore,
      aimUnder: THEME.canvas.aimUnder,
      aimLock: THEME.canvas.aimLock,
      ringUnder: THEME.canvas.ringUnder,
      ringCore: THEME.canvas.ringCore,
    },
    {
      tagFont: 8,
      bigFont: 16,
      strokeTag: 3,
      hpHeight: 6,
      hpFrame: 1,
      hpMinWidth: 44,
      chipW: 28,
      chipH: 12,
      chipFont: 8,
      chipStroke: 1,
      aimCore: 2,
      aimUnder: 2,
      aimLock: 2.5,
      ringUnder: 3,
      ringCore: 1.5,
    },
    'THEME.canvas numeric fields',
  );
  assert.equal(THEME.canvas.townLabel, '#f8f8a0', 'THEME.canvas.townLabel is #f8f8a0');
  assert.deepEqual(Object.keys(THEME.canvas.names).sort(), ['boss', 'legend', 'other', 'self', 'streak', 'trainer', 'wild'], 'THEME.canvas.names keys');
  for (const [k, v] of Object.entries(THEME.canvas.names)) assert.match(v, /^(#[0-9a-f]{6}|rgba\(.+\))$/, `THEME.canvas.names.${k} is a lowercase colour`);

  const src = readRepo('public/js/tokens.js');
  const code = stripJsComments(src);
  const imports = [...code.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
  assert.ok(imports.length >= 1, 'tokens.js has an import statement');
  assert.deepEqual([...new Set(imports)], ['../../shared/rules.js'], 'tokens.js imports only from ../../shared/rules.js');
  assert.match(code, /import\s*\{\s*TYPE_COLORS\s*\}\s*from\s*['"]\.\.\/\.\.\/shared\/rules\.js['"]/, 'tokens.js imports { TYPE_COLORS } from ../../shared/rules.js');
  for (const banned of ['document.', 'window.', 'performance.', 'getContext', 'devicePixelRatio', 'Math.random']) {
    assert.equal(code.includes(banned), false, `tokens.js must not reference ${banned}`);
  }
  for (const word of ['document', 'window', 'performance']) {
    assert.equal(new RegExp('\\b' + word + '\\b').test(code), false, `tokens.js must not use ${word}`);
  }
});

test('CSS :root parity with CSS_VARS (pending until app.css migrates)', t => {
  const css = readRepo('public/css/app.css');
  const blocks = rootBlocks(css);
  assert.ok(blocks.length >= 1, 'app.css has a :root block');
  const firstBody = stripCssComments(blocks[0][1]);
  if (!/--pk-ink\s*:/.test(firstBody)) {
    assert.match(firstBody, /--ink\s*:/, 'legacy :root block still defines --ink');
    t.skip('app.css :root not yet migrated to --pk-* by hud-ui (R2)');
    return;
  }
  assert.equal(blocks.length, 1, `app.css has exactly one :root block (got ${blocks.length})`);
  const parsed = new Map();
  for (const rawDecl of firstBody.split(';')) {
    const d = rawDecl.trim();
    if (!d) continue;
    const i = d.indexOf(':');
    assert.ok(i > 0, `malformed :root declaration ${JSON.stringify(d)}`);
    const k = d.slice(0, i).trim();
    const v = d.slice(i + 1).trim();
    assert.equal(parsed.has(k), false, `duplicate :root key ${k}`);
    parsed.set(k, v);
  }
  const cssKeys = [...parsed.keys()];
  const jsKeys = Object.keys(CSS_VARS);
  const onlyCss = cssKeys.filter(k => !Object.hasOwn(CSS_VARS, k));
  const onlyJs = jsKeys.filter(k => !parsed.has(k));
  const mismatches = jsKeys.filter(k => parsed.has(k) && parsed.get(k) !== CSS_VARS[k]).map(k => `${k}: css ${JSON.stringify(parsed.get(k))} !== js ${JSON.stringify(CSS_VARS[k])}`);
  assert.deepEqual(onlyCss, [], `only in app.css :root: ${onlyCss.join(', ')}`);
  assert.deepEqual(onlyJs, [], `only in CSS_VARS: ${onlyJs.join(', ')}`);
  assert.deepEqual(mismatches, [], `value mismatches: ${mismatches.join('; ')}`);
  assert.equal(parsed.size, 81, `app.css :root has 81 vars (got ${parsed.size})`);
  assert.deepEqual(
    cssKeys.filter(k => k.startsWith('--pk-') && !Object.hasOwn(CSS_VARS, k)),
    [],
    'no extra --pk-* keys in :root',
  );
  for (const legacy of ['--ink', '--line', '--paper', '--red']) assert.equal(parsed.has(legacy), false, `legacy ${legacy} is not defined in :root`);
  assert.deepEqual(
    cssKeys.filter(k => k.startsWith('--hud-')),
    [],
    'no --hud- names in :root',
  );
  const rawBlock = blocks[0][0].replace(/\r\n/g, '\n');
  const expectedBlock = cssTokens().replace(/\r\n/g, '\n');
  assert.equal(rawBlock, expectedBlock, 'app.css :root block text equals cssTokens()');
});

test('var() references resolve and no legacy variables (pending until app.css migrates)', t => {
  const css = readRepo('public/css/app.css');
  const html = readRepo('public/index.html');
  const blocks = rootBlocks(css);
  assert.ok(blocks.length >= 1, 'app.css has a :root block');
  const firstBody = stripCssComments(blocks[0][1]);
  if (!/--pk-ink\s*:/.test(firstBody)) {
    assert.match(firstBody, /--ink\s*:/, 'legacy :root block still defines --ink');
    t.skip('app.css :root not yet migrated to --pk-* by hud-ui (R2)');
    return;
  }
  assert.deepEqual(TYPE_VARS, ['--pk-type-bg', '--pk-type-fg', '--pk-type-sub', '--pk-type-mask'], 'TYPE_VARS is exactly the four allowed type vars');
  const allowed = new Set([...Object.keys(CSS_VARS), ...TYPE_VARS]);
  const cssNoComments = stripCssComments(css);
  const htmlNoComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const refs = [];
  for (const [file, src] of [
    ['public/css/app.css', cssNoComments],
    ['public/index.html', htmlNoComments],
  ]) {
    for (const m of src.matchAll(/var\(\s*(--[a-z0-9-]+)/g)) refs.push({ file, name: m[1] });
  }
  assert.ok(refs.length > 0, 'found var() references in app.css + index.html');
  const unresolved = [...new Set(refs.filter(r => !allowed.has(r.name)).map(r => `${r.file}: ${r.name}`))];
  assert.deepEqual(unresolved, [], `unresolved var() references: ${unresolved.join(', ')}`);
  const legacyNames = new Set(['--ink', '--line', '--paper', '--red']);
  const legacyRefs = [...new Set(refs.filter(r => legacyNames.has(r.name)).map(r => `${r.file}: ${r.name}`))];
  assert.deepEqual(legacyRefs, [], `legacy variable references: ${legacyRefs.join(', ')}`);
  const typeRefs = [...new Set(refs.filter(r => r.name.startsWith('--pk-type-')).map(r => r.name))];
  assert.deepEqual(
    typeRefs.filter(n => !TYPE_VARS.includes(n)),
    [],
    'every --pk-type-* reference is one of the four TYPE_VARS',
  );
  for (const [file, src] of [
    ['public/css/app.css', css],
    ['public/index.html', html],
  ]) {
    assert.equal(src.includes('--pi-'), false, `${file} has zero --pi- occurrences`);
    assert.equal(src.includes('--hud-'), false, `${file} has zero --hud- occurrences`);
  }
});

test('no raw colour literals outside tokens (pending until app.css, main.js migrate)', t => {
  const css = readRepo('public/css/app.css');
  const html = readRepo('public/index.html');
  const main = readRepo('public/js/main.js');
  const blocks = rootBlocks(css);
  assert.ok(blocks.length >= 1, 'app.css has a :root block');
  const firstBody = stripCssComments(blocks[0][1]);
  if (!/--pk-ink\s*:/.test(firstBody)) {
    assert.match(firstBody, /--ink\s*:/, 'legacy :root block still defines --ink');
    t.skip('app.css :root not yet migrated to --pk-* by hud-ui (R2)');
    return;
  }

  // app.css: declarations outside the first :root block (selector IDs such as #feed are not values).
  const noComments = stripCssComments(css);
  const withoutRoot = noComments.replace(/:root\s*\{[^}]*\}/, '');
  const decls = [];
  const declRe = /([a-zA-Z0-9-]+)\s*:\s*([^;{}]+)(?=[;}])/g;
  let m;
  while ((m = declRe.exec(withoutRoot))) decls.push({ prop: m[1], value: m[2].trim() });
  const badDecls = decls.filter(d => /#[0-9a-fA-F]{3,8}\b/.test(d.value) || /\b(?:rgba?|hsla?)\(/.test(d.value));
  assert.equal(
    badDecls.length,
    0,
    `app.css has raw colour literals outside :root: ${badDecls
      .slice(0, 8)
      .map(d => `${d.prop}: ${d.value.replace(/\s+/g, ' ')}`)
      .join(' | ')}`,
  );
  const cssFnHits = contexts(withoutRoot, /\b(?:rgba?|hsla?)\(/g);
  assert.deepEqual(cssFnHits, [], `app.css has rgb/hsl functions outside :root: ${cssFnHits.join(' | ')}`);

  // index.html: no colour literals and no inline style attributes.
  const htmlClean = html.replace(/<!--[\s\S]*?-->/g, '');
  const htmlHex = contexts(htmlClean, /#[0-9a-fA-F]{3,8}\b/g);
  assert.deepEqual(htmlHex, [], `index.html has raw hex colours: ${htmlHex.join(' | ')}`);
  const htmlFn = contexts(htmlClean, /\b(?:rgba?|hsla?)\(/gi);
  assert.deepEqual(htmlFn, [], `index.html has rgb/hsl colours: ${htmlFn.join(' | ')}`);
  const htmlStyle = contexts(htmlClean, /\bstyle\s*=/gi);
  assert.deepEqual(htmlStyle, [], `index.html has inline style= attributes: ${htmlStyle.join(' | ')}`);

  // main.js: no colour literals (ID selectors such as $('#feed') are not colours) and no TYPE_COLORS.
  const js = stripJsComments(main);
  const jsHex = [];
  const hexRe = /#[0-9a-fA-F]{3,8}\b/g;
  while ((m = hexRe.exec(js))) {
    const before = js.slice(Math.max(0, m.index - 24), m.index);
    if (/(?:\$|querySelector(?:All)?|getElementById)\s*\(\s*['"]$/.test(before)) continue;
    jsHex.push(JSON.stringify(js.slice(Math.max(0, m.index - 30), Math.min(js.length, m.index + m[0].length + 30)).replace(/\s+/g, ' ')));
  }
  assert.deepEqual(jsHex, [], `main.js has raw hex colour literals: ${jsHex.join(' | ')}`);
  const jsFnHits = contexts(js, /\b(?:rgba?|hsla?)\(/gi);
  assert.deepEqual(jsFnHits, [], `main.js has rgb/hsl colour literals: ${jsFnHits.join(' | ')}`);
  assert.equal(js.includes('TYPE_COLORS'), false, 'main.js does not import or reference TYPE_COLORS');
});

test('CONTRAST table pairs meet thresholds', () => {
  assert.equal(Array.isArray(CONTRAST), true, 'CONTRAST is an array');
  assert.ok(CONTRAST.length >= 54, `CONTRAST has at least 54 rows (got ${CONTRAST.length})`);
  assert.ok(CONTRAST.length <= 80, `CONTRAST has at most 80 rows (got ${CONTRAST.length})`);
  const names = new Set();
  let passed = 0;
  for (const [i, row] of CONTRAST.entries()) {
    const where = `CONTRAST[${i}] ${JSON.stringify(row?.name)}`;
    assert.equal(typeof row?.name, 'string', `${where}: name is a string`);
    assert.ok(row.name.trim().length > 0, `${where}: name is non-empty`);
    assert.equal(names.has(row.name), false, `duplicate CONTRAST name ${JSON.stringify(row.name)}`);
    names.add(row.name);
    assert.equal(typeof row.fg, 'string', `${where}: fg is a string`);
    assert.equal(typeof row.bg, 'string', `${where}: bg is a string`);
    assert.ok(row.fg.trim().length > 0 && row.bg.trim().length > 0, `${where}: fg and bg are non-empty`);
    assert.equal(typeof row.min, 'number', `${where}: min is a number`);
    assert.ok(row.min >= 3 && row.min <= 4.5, `${where}: min ${row.min} is in [3, 4.5]`);
    assert.ok(['text', 'large', 'ui'].includes(row.kind), `${where}: kind ${JSON.stringify(row.kind)} is text/large/ui`);
    if (row.kind === 'text') assert.ok(row.min >= 4.5, `${where}: text rows require min >= 4.5 (got ${row.min})`);
    else assert.ok(row.min >= 3.0, `${where}: ${row.kind} rows require min >= 3.0 (got ${row.min})`);
    const ratio = contrastRatio(row.fg, row.bg);
    assert.ok(ratio >= row.min, `${row.name}: ${row.fg} on ${row.bg} = ${ratio.toFixed(2)} < min ${row.min}`);
    passed++;
  }
  assert.equal(passed, CONTRAST.length, 'every CONTRAST row passes');

  const findRow = (fg, bg, min, kind) => {
    const hits = CONTRAST.filter(r => r.fg === fg && r.bg === bg && Math.abs(r.min - min) < 1e-9 && (!kind || r.kind === kind));
    assert.ok(hits.length >= 1, `CONTRAST has a row for ${fg} on ${bg} (min ${min}${kind ? ', ' + kind : ''})`);
    return hits[0];
  };
  const spot = (label, fg, bg, min, expected) => {
    findRow(fg, bg, min);
    const actual = contrastRatio(fg, bg);
    assert.ok(Math.abs(actual - expected) <= 0.02, `${label}: ${fg} on ${bg} = ${actual.toFixed(3)}, expected ${expected} ± 0.02`);
  };
  spot('ink/paper', '#2b2338', '#fbf6e4', 4.5, 13.86);
  spot('muted/paper', '#6a6078', '#fbf6e4', 4.5, 5.45);
  spot('red/paper', '#c4302f', '#fbf6e4', 4.5, 5.09);
  spot('onDark/red', '#fffdf6', '#c4302f', 4.5, 5.41);
  spot('onDark/redHover', '#fffdf6', '#cf3837', 4.5, 4.83);
  spot('blue/paper', '#3060b0', '#fbf6e4', 4.5, 5.66);
  spot('trim/paper', '#b5810c', '#fbf6e4', 3.0, 3.18);
  spot('gold/red', '#f8d030', '#c4302f', 3.0, 3.69);
  spot('onDark/purple', '#fffdf6', '#7838c8', 4.5, 6.45);
  spot('hpLow/track', '#f0564a', '#3d3348', 3.0, 3.47);

  const surface = CSS_VARS['--pk-surface'];
  const composites = [
    ['chat-plate over surface', composite(CSS_VARS['--pk-chat-plate'], surface), '#5a5362'],
    ['toast-bg over surface', composite(CSS_VARS['--pk-toast-bg'], surface), '#383043'],
    ['feed-bg over surface', composite(CSS_VARS['--pk-feed-bg'], surface), '#443d4f'],
    ['overlay-danger @0.94 over surface', composite(rgba(CSS_VARS['--pk-overlay-danger'], 0.94), surface), '#a92f4b'],
    ['overlay-feed @0.94 over surface', composite(rgba(CSS_VARS['--pk-overlay-feed'], 0.94), surface), '#554a69'],
    ['toast-bg over sand', composite(CSS_VARS['--pk-toast-bg'], '#f0dca0'), '#372e3e'],
    ['chat-plate over sand', composite(CSS_VARS['--pk-chat-plate'], '#f0dca0'), '#564c4f'],
  ];
  for (const [label, actual, expected] of composites) {
    assert.equal(actual, expected, `composite ${label} equals ${expected}`);
    const rows = CONTRAST.filter(r => r.fg === '#fffdf6' && r.bg === expected);
    assert.ok(rows.length >= 1, `CONTRAST has a composite row fg #fffdf6 on ${expected}`);
    assert.ok(
      rows.some(r => r.kind === 'text' && r.min === 4.5),
      `CONTRAST row #fffdf6 on ${expected} is a text row with min 4.5`,
    );
    for (const r of rows) assert.ok(contrastRatio(r.fg, r.bg) >= r.min, `composite row ${r.name} meets min ${r.min}`);
  }
});

test('TYPE_UI, STATUS_UI, TYPE_STYLE, cooldown states', () => {
  const typeKeys = Object.keys(TYPE_COLORS);
  assert.equal(typeKeys.length, 18, 'TYPE_COLORS has 18 types');
  assert.deepEqual(Object.keys(TYPE_UI), typeKeys, 'TYPE_UI keys equal TYPE_COLORS keys in order');

  const expectedDeep = ['fighting', 'poison', 'rock', 'ghost', 'dragon', 'dark'];
  const codes = new Set();
  let minFg = Infinity,
    minFgType = '';
  let minSub = Infinity,
    minSubType = '';
  let minDeep = Infinity,
    minDeepType = '';
  for (const t of typeKeys) {
    const card = TYPE_UI[t];
    assert.ok(card && typeof card === 'object', `TYPE_UI.${t} exists`);
    assert.deepEqual(Object.keys(card).sort(), ['bg', 'code', 'deep', 'fg', 'mask', 'polarity', 'sub'], `TYPE_UI.${t} has exactly bg, fg, sub, deep, code, polarity, mask`);
    assert.match(card.code, /^[A-Z]{2,3}$/, `TYPE_UI.${t}.code is 2-3 uppercase letters`);
    assert.equal(codes.has(card.code), false, `TYPE_UI code ${card.code} is unique`);
    codes.add(card.code);
    assert.ok(card.polarity === 'light' || card.polarity === 'deep', `TYPE_UI.${t}.polarity is light or deep`);
    assert.equal(card.polarity === 'deep', expectedDeep.includes(t), `TYPE_UI.${t}.polarity matches the expected deep set`);
    assert.equal(card.fg, card.polarity === 'light' ? '#2b2338' : '#fffdf6', `TYPE_UI.${t}.fg is ink on light / on-dark on deep`);
    assert.equal(card.mask, card.polarity === 'light' ? CSS_VARS['--pk-cd-mask'] : CSS_VARS['--pk-cd-mask-deep'], `TYPE_UI.${t}.mask matches its polarity`);
    for (const field of ['bg', 'fg', 'sub', 'deep']) assert.match(card[field], /^#[0-9a-f]{6}$/, `TYPE_UI.${t}.${field} is lowercase 6-digit hex`);
    const fgRatio = contrastRatio(card.fg, card.bg);
    assert.ok(fgRatio >= 4.5, `TYPE_UI.${t} fg:bg = ${fgRatio.toFixed(2)} >= 4.5`);
    if (fgRatio < minFg) {
      minFg = fgRatio;
      minFgType = t;
    }
    const subRatio = contrastRatio(card.sub, card.bg);
    assert.ok(subRatio >= 4.5, `TYPE_UI.${t} sub:bg = ${subRatio.toFixed(2)} >= 4.5`);
    if (subRatio < minSub) {
      minSub = subRatio;
      minSubType = t;
    }
    const deepRatio = contrastRatio(card.deep, '#fffdf6');
    assert.ok(deepRatio >= 4.5, `TYPE_UI.${t} deep:surface = ${deepRatio.toFixed(2)} >= 4.5`);
    if (deepRatio < minDeep) {
      minDeep = deepRatio;
      minDeepType = t;
    }
    if (card.polarity === 'light') {
      assert.equal(card.bg, mix(TYPE_COLORS[t], CSS_VARS['--pk-surface'], 0.7), `light card ${t} bg is mix(TYPE_COLORS.${t}, surface, 0.70)`);
    }
  }
  assert.equal(typeKeys.filter(t => TYPE_UI[t].polarity === 'light').length, 12, '12 light cards');
  assert.equal(typeKeys.filter(t => TYPE_UI[t].polarity === 'deep').length, 6, '6 deep cards');
  assert.deepEqual(
    typeKeys.filter(t => TYPE_UI[t].polarity === 'deep'),
    expectedDeep,
    'deep set is fighting, poison, rock, ghost, dragon, dark',
  );
  assert.ok(Math.abs(minFg - 6.56) <= 0.02, `TYPE_UI min fg:bg = ${minFg.toFixed(3)} (${minFgType}), expected ~6.56 (rock)`);
  assert.equal(minFgType, 'rock', 'rock is the weakest fg:bg type card');
  assert.ok(Math.abs(minSub - 4.53) <= 0.02, `TYPE_UI min sub:bg = ${minSub.toFixed(3)} (${minSubType}), expected ~4.53`);
  assert.ok(minSub >= 4.52, `TYPE_UI min sub:bg ${minSub.toFixed(3)} >= 4.52`);
  assert.ok(Math.abs(minDeep - 5.29) <= 0.02, `TYPE_UI min deep:surface = ${minDeep.toFixed(3)} (${minDeepType}), expected ~5.29 (electric)`);
  assert.equal(minDeepType, 'electric', 'electric is the weakest deep:surface type card');
  assert.equal(TYPE_UI.normal.bg, '#e5e4d0', 'normal bg is #e5e4d0');
  assert.equal(TYPE_UI.electric.bg, '#fdf0bb', 'electric bg is #fdf0bb');
  assert.equal(TYPE_UI.rock.bg, '#6f5a12', 'rock bg is #6f5a12');
  assert.equal(TYPE_UI.rock.fg, '#fffdf6', 'rock fg is #fffdf6');
  assert.equal(TYPE_UI.dragon.bg, '#4a24c0', 'dragon bg is #4a24c0');
  assert.equal(TYPE_UI.electric.code, 'ELC', 'electric code is ELC');

  const statusKeys = ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion', 'trap', 'leech-seed'];
  const statusLabels = ['BRN', 'PSN', 'PAR', 'SLP', 'FRZ', 'CNF', 'TRP', 'SED'];
  assert.deepEqual(Object.keys(STATUS_UI), statusKeys, 'STATUS_UI has exactly the 8 status keys in order');
  const seenLabels = new Set();
  let minStatusFg = Infinity,
    minStatusFgKey = '';
  let minDot = Infinity,
    minDotKey = '';
  statusKeys.forEach((k, i) => {
    const s = STATUS_UI[k];
    assert.deepEqual(Object.keys(s).sort(), ['bg', 'dot', 'fg', 'label'], `STATUS_UI.${k} has exactly bg, fg, dot, label`);
    assert.match(s.label, /^[A-Z]{3}$/, `STATUS_UI.${k}.label is 3 uppercase letters`);
    assert.equal(s.label, statusLabels[i], `STATUS_UI.${k}.label is ${statusLabels[i]}`);
    assert.equal(seenLabels.has(s.label), false, `STATUS_UI label ${s.label} is unique`);
    seenLabels.add(s.label);
    assert.equal(s.fg, '#2b2338', `STATUS_UI.${k}.fg is ink`);
    for (const field of ['bg', 'fg', 'dot']) assert.match(s[field], /^#[0-9a-f]{6}$/, `STATUS_UI.${k}.${field} is lowercase 6-digit hex`);
    const fgRatio = contrastRatio(s.fg, s.bg);
    assert.ok(fgRatio >= 4.5, `STATUS_UI.${k} fg:bg = ${fgRatio.toFixed(2)} >= 4.5`);
    if (fgRatio < minStatusFg) {
      minStatusFg = fgRatio;
      minStatusFgKey = k;
    }
    const dotRatio = contrastRatio(s.dot, s.bg);
    assert.ok(dotRatio >= 4.5, `STATUS_UI.${k} dot:bg = ${dotRatio.toFixed(2)} >= 4.5`);
    if (dotRatio < minDot) {
      minDot = dotRatio;
      minDotKey = k;
    }
  });
  assert.ok(Math.abs(minStatusFg - 9.72) <= 0.02, `STATUS_UI min fg:bg = ${minStatusFg.toFixed(3)} (${minStatusFgKey}), expected ~9.72 (poison)`);
  assert.equal(minStatusFgKey, 'poison', 'poison is the weakest STATUS_UI fg:bg chip');
  assert.ok(Math.abs(minDot - 4.53) <= 0.02, `STATUS_UI min dot:bg = ${minDot.toFixed(3)} (${minDotKey}), expected ~4.53`);
  assert.ok(minDot >= 4.5, `STATUS_UI min dot:bg ${minDot.toFixed(3)} >= 4.5`);
  assert.equal(statusUi('burn'), STATUS_UI.burn, "statusUi('burn') returns the burn entry");
  assert.equal(statusUi('nope'), null, "statusUi('nope') is null");
  assert.equal(statusUi(undefined), null, 'statusUi(undefined) is null');

  assert.deepEqual(Object.keys(TYPE_STYLE), typeKeys, 'TYPE_STYLE keys equal TYPE_COLORS keys in order');
  const blackInk = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'ground', 'flying', 'psychic', 'bug', 'rock', 'steel', 'fairy'];
  const whiteInk = ['fighting', 'poison', 'ghost', 'dragon', 'dark'];
  const marks = new Set();
  let minStyle = Infinity,
    minStyleType = '';
  for (const t of typeKeys) {
    const st = TYPE_STYLE[t];
    assert.deepEqual(Object.keys(st).sort(), ['color', 'ink', 'mark'], `TYPE_STYLE.${t} has exactly color, ink, mark`);
    assert.equal(st.color, TYPE_COLORS[t], `TYPE_STYLE.${t}.color equals TYPE_COLORS.${t}`);
    assert.ok(st.ink === '#000000' || st.ink === '#ffffff', `TYPE_STYLE.${t}.ink is #000000 or #ffffff`);
    assert.equal(st.ink, whiteInk.includes(t) ? '#ffffff' : '#000000', `TYPE_STYLE.${t}.ink matches the exact ink set`);
    assert.equal(st.mark, TYPE_UI[t].code, `TYPE_STYLE.${t}.mark equals TYPE_UI.${t}.code`);
    assert.match(st.mark, /^[A-Z]{2,3}$/, `TYPE_STYLE.${t}.mark is 2-3 uppercase letters`);
    assert.equal(marks.has(st.mark), false, `TYPE_STYLE mark ${st.mark} is unique`);
    marks.add(st.mark);
    const ratio = contrastRatio(st.ink, st.color);
    assert.ok(ratio >= 4.5, `TYPE_STYLE.${t} ink on color = ${ratio.toFixed(2)} >= 4.5`);
    if (ratio < minStyle) {
      minStyle = ratio;
      minStyleType = t;
    }
  }
  assert.equal(blackInk.length + whiteInk.length, 18, 'ink sets cover all 18 types');
  for (const t of typeKeys) assert.equal(blackInk.includes(t) !== whiteInk.includes(t), true, `${t} is in exactly one ink set`);
  assert.ok(Math.abs(minStyle - 5.62) <= 0.02, `TYPE_STYLE min contrast = ${minStyle.toFixed(3)} (${minStyleType}), expected ~5.62 (poison)`);
  assert.equal(minStyleType, 'poison', 'poison is the weakest TYPE_STYLE ink:color pair');
  assert.throws(() => typeStyle('nope'), 'typeStyle throws for an unknown type');
  assert.throws(() => typeStyle(undefined), 'typeStyle throws for undefined');
  assert.equal(typeStyle('normal').color, '#a8a878', 'typeStyle normal color is #a8a878');

  assert.equal(typeUi('fire').bg, '#fbd8bb', "typeUi('fire').bg is #fbd8bb");
  assert.equal(typeUi('nope'), TYPE_UI.normal, "typeUi('nope') falls back to normal");
  assert.equal(typeUi(undefined), TYPE_UI.normal, 'typeUi(undefined) falls back to normal');
  assert.equal(typeColor('fire'), TYPE_COLORS.fire, "typeColor('fire') returns TYPE_COLORS.fire");
  assert.equal(typeColor('nope'), TYPE_COLORS.normal, "typeColor('nope') falls back to normal");

  const makeEl = () => ({
    style: {
      props: {},
      setProperty(k, v) {
        this.props[k] = String(v);
      },
      removeProperty(k) {
        delete this.props[k];
      },
    },
  });
  const el = makeEl();
  assert.equal(paintType(el, 'electric'), true, 'paintType returns true on a valid element');
  assert.deepEqual(
    el.style.props,
    { '--pk-type-bg': '#fdf0bb', '--pk-type-fg': '#2b2338', '--pk-type-sub': '#7d6835', '--pk-type-mask': 'rgba(43, 35, 56, 0.62)' },
    'paintType sets exactly the four TYPE_VARS for electric',
  );
  assert.equal(paintType(el, 'nope'), true, 'paintType unknown type returns true');
  assert.deepEqual(
    el.style.props,
    { '--pk-type-bg': '#e5e4d0', '--pk-type-fg': '#2b2338', '--pk-type-sub': '#635f55', '--pk-type-mask': 'rgba(43, 35, 56, 0.62)' },
    'paintType unknown type uses the normal card',
  );
  assert.equal(paintType(el, 'dragon'), true, 'paintType dragon returns true');
  assert.deepEqual(
    el.style.props,
    { '--pk-type-bg': '#4a24c0', '--pk-type-fg': '#fffdf6', '--pk-type-sub': '#c6aef7', '--pk-type-mask': 'rgba(255, 253, 246, 0.55)' },
    'paintType dragon sets the deep mask rgba(255, 253, 246, 0.55)',
  );
  assert.equal(paintType(el, 'fire'), true, 'paintType re-paint returns true');
  assert.deepEqual(Object.keys(el.style.props).sort(), ['--pk-type-bg', '--pk-type-fg', '--pk-type-mask', '--pk-type-sub'], 're-paint overwrites the same four vars without stale keys');
  assert.equal(el.style.props['--pk-type-bg'], '#fbd8bb', 're-paint overwrites the previous bg');
  assert.equal(clearType(el), true, 'clearType returns true');
  assert.deepEqual(el.style.props, {}, 'clearType removes all four type vars');
  assert.equal(paintType(null, 'fire'), false, 'paintType(null) is false');
  assert.equal(paintType({}, 'fire'), false, 'paintType({}) is false');
  assert.equal(paintType(undefined, 'fire'), false, 'paintType(undefined) is false');
  assert.equal(paintType({ style: {} }, 'fire'), false, 'paintType without setProperty is false');
  assert.equal(clearType(null), false, 'clearType(null) is false');
  assert.equal(clearType(undefined), false, 'clearType(undefined) is false');
  assert.equal(clearType({ style: {} }), false, 'clearType without removeProperty is false');
  assert.equal(clearType(el), true, 'clearType on an already empty element still returns true');

  let minCd = Infinity,
    minCdType = '';
  const coveredHex = {};
  for (const t of typeKeys) {
    const card = TYPE_UI[t];
    const covered = composite(card.mask, card.bg);
    assert.match(covered, /^#[0-9a-f]{6}$/, `composite(${t}.mask, ${t}.bg) is lowercase hex`);
    assert.notEqual(covered, card.bg, `${t} cooldown covered colour differs from its bg`);
    const ratio = contrastRatio(covered, card.bg);
    assert.ok(ratio >= 3.0, `${t} cooldown state contrast ${ratio.toFixed(2)} >= 3.0`);
    if (ratio < minCd) {
      minCd = ratio;
      minCdType = t;
    }
    coveredHex[t] = covered;
  }
  assert.ok(Math.abs(minCd - 3.21) <= 0.03, `cooldown min state contrast = ${minCd.toFixed(3)} (${minCdType}), expected ~3.21 (rock)`);
  assert.equal(minCdType, 'rock', 'rock is the weakest cooldown state');
  assert.equal(coveredHex.electric, '#7b716a', 'electric covered colour is #7b716a');
  assert.equal(coveredHex.dark, '#aea59d', 'dark covered colour is #aea59d');
  const dodgeCovered = composite(CSS_VARS['--pk-cd-mask-deep'], '#565e7a');
  assert.equal(dodgeCovered, '#b3b5be', 'dodge covered colour is #b3b5be');
  assert.notEqual(dodgeCovered, '#565e7a', 'dodge covered colour differs from its bg');
  const dodgeRatio = contrastRatio(dodgeCovered, '#565e7a');
  assert.ok(dodgeRatio >= 3.0, `dodge cooldown state contrast ${dodgeRatio.toFixed(2)} >= 3.0`);
  assert.ok(Math.abs(dodgeRatio - 3.13) <= 0.03, `dodge cooldown state contrast = ${dodgeRatio.toFixed(3)}, expected ~3.13`);
});

test('colour maths reference and API errors', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21, 'black on white is 21');
  assert.equal(contrastRatio('#ffffff', '#000000'), 21, 'white on black is 21');
  assert.equal(contrastRatio('#ffffff', '#ffffff'), 1, 'white on white is 1');
  assert.equal(contrastRatio('#123456', '#123456'), 1, 'a colour on itself is 1');
  const grey77 = contrastRatio('#777777', '#ffffff');
  assert.ok(grey77 < 4.5 && Math.abs(grey77 - 4.48) <= 0.02, `#777777 on white = ${grey77.toFixed(3)} < 4.5 (~4.48)`);
  const grey76 = contrastRatio('#767676', '#ffffff');
  assert.ok(grey76 >= 4.5 && Math.abs(grey76 - 4.54) <= 0.02, `#767676 on white = ${grey76.toFixed(3)} >= 4.5 (~4.54)`);

  assert.equal(luminance('#000000'), 0, 'luminance black is 0');
  const whiteLum = luminance('#ffffff');
  assert.ok(Math.abs(whiteLum - 1) < 1e-9, `luminance white = ${whiteLum} ~ 1`);
  const inkLum = luminance('#2b2338');
  assert.ok(inkLum >= 0.02 && inkLum <= 0.04, `luminance ink = ${inkLum} is between 0.02 and 0.04`);

  assert.deepEqual(parseColor('#abc'), { r: 170, g: 187, b: 204, a: 1 }, "parseColor('#abc')");
  assert.deepEqual(parseColor('#AABBCC'), { r: 170, g: 187, b: 204, a: 1 }, "parseColor('#AABBCC') is case-insensitive");
  assert.deepEqual(parseColor('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3, a: 1 }, 'parseColor rgb()');
  assert.deepEqual(parseColor('rgba(43, 35, 56, 0.62)'), { r: 43, g: 35, b: 56, a: 0.62 }, 'parseColor rgba()');
  assert.deepEqual(parseColor('  #fffdf6  '), { r: 255, g: 253, b: 246, a: 1 }, 'parseColor trims surrounding whitespace');
  assert.deepEqual(parseColor('rgba(0,0,0,.5)'), { r: 0, g: 0, b: 0, a: 0.5 }, 'parseColor accepts leading-dot alpha and no spaces');
  for (const bad of ['', 'nope', '#12', '#12345', null, 5, undefined, '#gggggg', 'rgb(1, 2)', 'rgb(a, b, c)']) {
    assert.throws(() => parseColor(bad), `parseColor(${JSON.stringify(bad)}) throws`);
  }
  assert.throws(() => parseColor('rgb(300, 0, 0)'), 'parseColor rejects out-of-range channels');

  assert.equal(toHex(parseColor('#AABBCC')), '#aabbcc', 'toHex(parseColor(#AABBCC)) is #aabbcc');
  assert.equal(toHex('rgb(43, 35, 56)'), '#2b2338', 'toHex accepts a colour string');

  assert.equal(composite('rgba(0, 0, 0, 0.5)', '#ffffff'), '#808080', 'black 0.5 over white is #808080');
  assert.equal(composite('#2b2338', '#ffffff'), '#2b2338', 'opaque fg composites to itself');
  assert.equal(composite('rgba(255, 255, 255, 0)', '#123456'), '#123456', 'zero alpha fg composites to the bg');
  assert.equal(composite(parseColor('rgba(0, 0, 0, 0.5)'), parseColor('#ffffff')), '#808080', 'composite accepts parsed objects');
  assert.equal(composite(parseColor('#2b2338'), parseColor('#ffffff')), '#2b2338', 'composite accepts parsed opaque objects');

  assert.equal(rgba('#2b2338', 0.62), 'rgba(43, 35, 56, 0.62)', "rgba('#2b2338', 0.62)");
  assert.equal(rgba('#181028', 0.3), 'rgba(24, 16, 40, 0.3)', "rgba('#181028', 0.3)");
  assert.equal(rgba('#fffdf6', 1), 'rgba(255, 253, 246, 1)', "rgba('#fffdf6', 1)");

  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080', 'mix midpoint');
  assert.equal(mix('#000000', '#ffffff', 0), '#000000', 'mix t=0 returns a');
  assert.equal(mix('#000000', '#ffffff', 1), '#ffffff', 'mix t=1 returns b');
  assert.equal(mix('#a8a878', '#fffdf6', 0.7), '#e5e4d0', 'normal card tint mix');

  assert.equal(cssVar('ink'), 'var(--pk-ink)', "cssVar('ink')");
  assert.equal(cssVar('--pk-ink'), 'var(--pk-ink)', "cssVar('--pk-ink')");
  assert.equal(cssVar('hp-high'), 'var(--pk-hp-high)', "cssVar('hp-high')");
  assert.equal(cssVar('type-bg'), 'var(--pk-type-bg)', "cssVar('type-bg')");
  assert.throws(() => cssVar(''), "cssVar('') throws");

  assert.equal(token('ink'), CSS_VARS['--pk-ink'], "token('ink')");
  assert.equal(token('--pk-paper'), CSS_VARS['--pk-paper'], "token('--pk-paper')");
  assert.equal(token('hp-high'), CSS_VARS['--pk-hp-high'], "token('hp-high')");
  assert.throws(() => token('nope'), "token('nope') throws");
  assert.throws(() => token('type-bg'), "token('type-bg') throws");
  assert.throws(() => token(undefined), 'token(undefined) throws');

  for (const [fg, bg] of [
    ['#2b2338', '#fbf6e4'],
    ['#f0564a', '#3d3348'],
    ['#fffdf6', '#7838c8'],
  ]) {
    assert.deepEqual(contrastRatio(fg, bg), contrastRatio(fg, bg), `contrastRatio(${fg}, ${bg}) is deterministic`);
  }
  assert.deepEqual(cssVars(), cssVars(), 'cssVars() is deterministic');
  assert.deepEqual(cssVars(THEME), cssVars(THEME), 'cssVars(THEME) is deterministic');
  assert.equal(cssTokens(), cssTokens(), 'cssTokens() is deterministic');
  assert.deepEqual(parseColor('#2b2338'), parseColor('#2b2338'), 'parseColor is deterministic');
});

test('seeded 2000-colour property loop (xorshift32 0xC0FFEE)', () => {
  let s = 0xc0ffee >>> 0;
  const next = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
  const randHex = () => {
    const r = next() & 255;
    const g = (next() >>> 8) & 255;
    const b = (next() >>> 16) & 255;
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  };
  const failures = [];
  const fail = msg => {
    if (failures.length < 50) failures.push(msg);
  };
  const iterations = 2000;
  for (let i = 0; i < iterations; i++) {
    const hex = randHex();
    const other = randHex();
    const alpha = Math.round((next() / 0xffffffff) * 1000) / 1000;
    const tag = `#${i} ${hex}/${other} a=${alpha}`;
    const h1 = parseColor(hex);
    const h2 = parseColor(other);
    const back = parseColor(rgba(hex, alpha));

    if (toHex(parseColor(hex)) !== hex) fail(`${tag}: toHex(parseColor(hex)) !== hex`);
    if (toHex(parseColor(other)) !== other) fail(`${tag}: toHex(parseColor(other)) !== other`);

    const selfRatio = contrastRatio(hex, hex);
    if (!(selfRatio >= 1 && selfRatio <= 1.0000001)) fail(`${tag}: contrastRatio(hex, hex) = ${selfRatio} outside [1, 1.0000001]`);
    const r1 = contrastRatio(hex, other);
    const r2 = contrastRatio(other, hex);
    if (Math.abs(r1 - r2) > 1e-9) fail(`${tag}: contrast asymmetry ${r1} vs ${r2}`);
    if (!(r1 >= 1 && r1 <= 21)) fail(`${tag}: contrast ratio ${r1} outside [1, 21]`);
    const best = Math.max(contrastRatio('#ffffff', hex), contrastRatio('#000000', hex));
    if (!(best >= 4.58)) fail(`${tag}: best of black/white = ${best} < 4.58`);

    const lh = luminance(hex);
    const lo = luminance(other);
    if (!(lh >= 0 && lh <= 1)) fail(`${tag}: luminance(hex) = ${lh} outside [0, 1]`);
    if (!(lo >= 0 && lo <= 1)) fail(`${tag}: luminance(other) = ${lo} outside [0, 1]`);
    if (lh > lo + 1e-12) {
      if (!(contrastRatio(hex, '#000000') > contrastRatio(other, '#000000'))) fail(`${tag}: luminance monotonicity vs black failed`);
      if (!(contrastRatio(hex, '#ffffff') < contrastRatio(other, '#ffffff'))) fail(`${tag}: luminance monotonicity vs white failed`);
    }

    if (mix(hex, other, 0) !== hex) fail(`${tag}: mix(hex, other, 0) !== hex`);
    if (mix(hex, other, 1) !== other) fail(`${tag}: mix(hex, other, 1) !== other`);
    if (composite(rgba(hex, 1), other) !== hex) fail(`${tag}: composite(rgba(hex, 1), other) !== hex`);
    if (composite(rgba(hex, 0), other) !== other) fail(`${tag}: composite(rgba(hex, 0), other) !== other`);
    const half = composite(rgba(hex, 0.5), other);
    if (!/^#[0-9a-f]{6}$/.test(half)) fail(`${tag}: composite(rgba(hex, 0.5), other) = ${half} not lowercase hex`);
    else {
      const hc = parseColor(half);
      const channels = [
        ['r', h1.r, h2.r, hc.r],
        ['g', h1.g, h2.g, hc.g],
        ['b', h1.b, h2.b, hc.b],
      ];
      for (const [name, c1, c2, cm] of channels) {
        const expected = Math.round(c1 * 0.5 + c2 * 0.5);
        if (cm !== expected) fail(`${tag}: composite 0.5 ${name} = ${cm}, expected ${expected}`);
        if (!(cm >= 0 && cm <= 255)) fail(`${tag}: composite 0.5 ${name} = ${cm} outside [0, 255]`);
      }
    }

    if (Math.abs(back.a - alpha) > 1e-9) fail(`${tag}: rgba(hex, alpha) alpha round trip ${back.a} vs ${alpha}`);
    if (back.r !== h1.r || back.g !== h1.g || back.b !== h1.b) fail(`${tag}: rgba(hex, alpha) channel round trip mismatch`);
  }
  assert.equal(failures.length, 0, `seeded 2000-colour property loop failures (first few): ${failures.slice(0, 5).join(' | ')}`);
  assert.equal(contrastRatio('#000000', '#ffffff'), 21, 'fixed sanity: black on white is 21');
  assert.equal(contrastRatio('#ffffff', '#000000'), 21, 'fixed sanity: white on black is 21');
});
