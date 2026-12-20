// Static guards for the V1 art-direction theme: the single :root token block and font loading, the tokens.js import
// contract, raw-colour budgets plus inline styles, and the phone layout block's shape (flat, last, literal px, 44 px
// targets). Renderer integration (render.js importing ./tokens.js) lands in R3; test 2 accepts the untouched
// pre-integration renderer only while it still carries its legacy marker and imports TYPE_COLORS from shared/rules.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const count = (src, re) => (src.match(re) || []).length;

// Same literal regexes the frozen budgets were measured with (plus the hsl variants for the stylesheet scan).
const HEX = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const RGB = /\brgba?\s*\(/g;
const HSL = /\b(?:rgb|rgba|hsl|hsla)\s*\(/g;
const STYLE_ATTR = /\bstyle\s*=/g;

const TOKENS_IMPORT = [
  /import\s*\{[^}]*\}\s*from\s*['"]\.\/tokens\.js['"]/,
  /import\s*\*\s*as\s+\w+\s*from\s*['"]\.\/tokens\.js['"]/,
  /import\s+\w+\s+from\s*['"]\.\/tokens\.js['"]/,
  /import\s*['"]\.\/tokens\.js['"]/,
];
const importsTokens = src => TOKENS_IMPORT.some(re => re.test(src));

const CSS = read('public/css/app.css');
const HTML = read('public/index.html');
const MAIN = read('public/js/main.js');
const RENDER = read('public/js/render.js');

// Index of the `}` that closes the block opened at `open` (the index of its `{`), or -1.
function closeBrace(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

// Selector-position `#feed` is a valid 4-hex-digit shape and matches HEX, but it is an element id, not a colour.
// Counting rule-body declarations only (the text inside the innermost `{ ... }`) skips selectors entirely.
const declarationText = css => [...css.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).join('\n');

test('token block and font loading: one :root, no @import, monospace fallback and self-hosted Press Start 2P', () => {
  const css = stripComments(CSS);

  // Count token-block selectors (`:root {` or `:root, ... {`). An attribute selector such as `:root[data-motion='reduce']`
  // appended by the reduced-motion pass is not a second token block and is deliberately not counted here.
  const rootBlocks = css.match(/:\s*root\s*(?=[,{])/g) || [];
  assert.equal(rootBlocks.length, 1, `public/css/app.css must declare exactly one :root selector, found ${rootBlocks.length}`);
  const rootAt = /:\s*root\s*\{/.exec(css);
  assert.ok(rootAt, 'public/css/app.css must contain a `:root { ... }` token block');
  const rootOpen = css.indexOf('{', rootAt.index);
  const rootClose = closeBrace(css, rootOpen);
  assert.ok(rootClose > rootOpen, 'the :root token block must have a closing brace');
  const rootBody = css.slice(rootOpen + 1, rootClose);

  assert.equal(/@import\b/.test(css), false, 'public/css/app.css must not use @import');

  const font = /--pk-font\s*:\s*([^;]+);/.exec(rootBody);
  assert.ok(font, 'the :root block must declare --pk-font');
  const fontValue = font[1].trim();
  assert.ok(fontValue.includes("'Press Start 2P'"), `--pk-font must lead with 'Press Start 2P' (got ${JSON.stringify(fontValue)})`);
  assert.ok(fontValue.includes("'Courier New'"), `--pk-font must include 'Courier New' (got ${JSON.stringify(fontValue)})`);
  const families = fontValue.split(',').map(f => f.trim().replace(/^['"]|['"]$/g, ''));
  const lastFamily = families[families.length - 1];
  assert.equal(lastFamily, 'monospace', `--pk-font must end in the generic monospace family (got ${JSON.stringify(lastFamily)} from ${JSON.stringify(fontValue)})`);

  const bodyRule = /(?:^|\})\s*(?:html\s*,\s*)?body\s*\{([^}]*)\}/.exec(css);
  assert.ok(bodyRule, 'public/css/app.css must keep an html/body base rule');
  assert.match(bodyRule[1], /(?:^|;)\s*(?:font|font-family)\s*:[^;]*var\(--pk-font\)/, `the body font must use var(--pk-font) (got ${JSON.stringify(bodyRule[1].trim().slice(0, 160))})`);

  // V1 follow-up: self-hosted OFL font; no external font network dependency.
  const face = /@font-face\s*\{([^}]*)\}/.exec(css);
  assert.ok(face, 'public/css/app.css must declare @font-face for the self-hosted font');
  assert.match(face[1], /font-family\s*:\s*'Press Start 2P'/, 'the @font-face family is Press Start 2P');
  assert.match(face[1], /src\s*:\s*url\('\/fonts\/PressStart2P-Regular\.ttf'\)\s*format\('truetype'\)/, 'the @font-face points at the local TTF');
  assert.match(face[1], /font-display\s*:\s*swap/, 'the local font keeps font-display: swap');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/fonts/PressStart2P-Regular.ttf')), 'the local font file is committed');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/fonts/OFL.txt')), 'the OFL licence ships beside the font');
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(HTML), false, 'public/index.html must not depend on Google Fonts');
  assert.ok(HTML.includes('<link rel="stylesheet" href="/css/app.css" />'), 'public/index.html must keep the exact <link rel="stylesheet" href="/css/app.css" /> tag');
  assert.equal(HTML.includes('<style'), false, 'public/index.html must not contain a <style block');

  const replay = read('public/replay.html');
  assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(replay), false, 'the replay page must not depend on Google Fonts');
  assert.ok(replay.includes('<link rel="stylesheet" href="/css/app.css" />'), 'the replay page loads the shared token stylesheet');
  const replayStyle = /<style>([\s\S]*?)<\/style>/.exec(replay);
  assert.ok(replayStyle, 'the replay page keeps its inline layout rules');
  const replayDecls = [...replayStyle[1].matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).join('\n');
  assert.equal(count(replayDecls, HEX), 0, 'replay inline CSS must carry no raw hex colours, only var(--pk-*) tokens');
  assert.equal(count(replayDecls, RGB), 0, 'replay inline CSS must carry no raw rgb/rgba colours');
  assert.ok(replayStyle[1].includes('var(--pk-paper)') || replayStyle[1].includes('var(--pk-feed-bg)'), 'replay chrome uses shared palette tokens');
});

test('module imports: main.js imports tokens.js, render.js imports it or stays pre-integration, no getPropertyValue("--") reads', () => {
  assert.ok(importsTokens(MAIN), 'public/js/main.js must import from ./tokens.js');
  assert.equal(/getPropertyValue\(\s*['"`]--/.test(MAIN), false, "public/js/main.js must not read CSS custom properties with getPropertyValue('--");
  assert.equal(/getPropertyValue\(\s*['"`]--/.test(RENDER), false, "public/js/render.js must not read CSS custom properties with getPropertyValue('--");

  // render.js is wired to ./tokens.js by the R3 integration pass. Until that lands it must still be the untouched
  // legacy renderer: no art/theme module imports, the legacy STATUS/TYPE_COLORS marker present, and TYPE_COLORS still
  // imported from shared/rules.js. Once any art/theme module is imported (or the legacy marker is gone), ./tokens.js
  // is required: a partially integrated renderer fails.
  if (!importsTokens(RENDER)) {
    const artImport = /from\s*['"][^'"]*(?:\bart\/|terrain-palette|terrain-tiles|sprite-style|fx-theme|env-theme)/.test(RENDER);
    const legacyMarker = /\bconst\s+STATUS\s*=\s*\{/.test(RENDER) || /\bTYPE_COLORS\b/.test(RENDER);
    assert.equal(artImport, false, 'public/js/render.js has art/theme imports but no ./tokens.js import: partially integrated renderers must import ./tokens.js');
    assert.ok(legacyMarker, 'public/js/render.js has neither a ./tokens.js import nor the legacy STATUS/TYPE_COLORS marker: it is partially integrated and must import ./tokens.js');
    assert.match(RENDER, /import\s*\{[^}]*\bTYPE_COLORS\b[^}]*\}\s*from\s*['"][^'"]*shared\/rules\.js['"]/, 'pre-integration public/js/render.js must still import TYPE_COLORS from shared/rules.js');
  }

  assert.equal(/\bTYPE_COLORS\b/.test(MAIN), false, 'public/js/main.js must not reference TYPE_COLORS after the token migration');
  assert.equal(/\b(?:const|let|var)\s+STATUS\s*=\s*\{/.test(MAIN), false, 'public/js/main.js must not define a local STATUS map (use STATUS_UI from ./tokens.js)');
});

test('raw colour budgets are not increased and index.html has no inline styles', () => {
  const renderHex = count(RENDER, HEX);
  const renderRgb = count(RENDER, RGB);
  assert.ok(renderHex <= 23, `public/js/render.js hex colour count must stay <= 23 (post-split baseline), got ${renderHex}`);
  assert.ok(renderRgb <= 10, `public/js/render.js rgb/rgba count must stay <= 10 (post-split baseline), got ${renderRgb}`);
  for (const chunk of ['render-world-art.js', 'render-world-art-markers.js', 'render-world-art-bases.js', 'render-terrain.js']) {
    const src = read(`public/js/${chunk}`);
    assert.equal(count(src, HEX), 0, `public/js/${chunk} must carry no hex colour literals`);
    assert.equal(count(src, RGB), 0, `public/js/${chunk} must carry no rgb/rgba colour literals`);
  }

  const mainHex = count(MAIN, HEX);
  const mainRgb = count(MAIN, RGB);
  assert.ok(mainHex <= 21, `public/js/main.js hex colour count must stay <= 21 (baseline; target 0 colour literals), got ${mainHex}`);
  assert.equal(mainRgb, 0, `public/js/main.js must have 0 rgb/rgba colour literals (baseline 0), got ${mainRgb}`);

  const htmlHex = count(HTML, HEX);
  const htmlRgb = count(HTML, RGB);
  const htmlStyle = count(HTML, STYLE_ATTR);
  assert.equal(htmlHex, 0, `public/index.html must have 0 hex colour literals, got ${htmlHex}`);
  assert.equal(htmlRgb, 0, `public/index.html must have 0 rgb/rgba colour literals, got ${htmlRgb}`);
  assert.equal(htmlStyle, 0, `public/index.html must have 0 inline style= attributes, got ${htmlStyle}`);

  // app.css: single :root token block and zero raw colour literals outside it.
  const css = stripComments(CSS);
  const roots = css.match(/:\s*root\s*(?=[,{])/g) || [];
  assert.equal(roots.length, 1, `public/css/app.css must have a single :root token block to exclude from the raw-colour scan, found ${roots.length}`);
  const rootMatch = /:\s*root\s*\{/.exec(css);
  assert.ok(rootMatch, 'public/css/app.css must have a :root token block to strip');
  const rootClose = closeBrace(css, css.indexOf('{', rootMatch.index));
  assert.ok(rootClose > rootMatch.index, 'the :root token block must close');
  const outside = css.slice(0, rootMatch.index) + css.slice(rootClose + 1);
  const outsideDecls = declarationText(outside);
  const outsideHex = [...outsideDecls.matchAll(HEX)].map(m => m[0]);
  const outsideHsl = count(outsideDecls, HSL);
  assert.equal(outsideHex.length, 0, `public/css/app.css must have 0 hex colour literals outside :root, got ${outsideHex.length}: ${outsideHex.slice(0, 8).join(', ')}`);
  assert.equal(outsideHsl, 0, `public/css/app.css must have 0 rgb/rgba/hsl/hsla literals outside :root, got ${outsideHsl}`);
  assert.equal(/var\(\s*--(?:ink|line|paper|red)\s*[,)]/.test(css), false, 'public/css/app.css must not reference the legacy --ink/--line/--paper/--red custom properties');
  assert.equal(/(?:^|[{;\s])--(?:ink|line|paper|red)\s*:/.test(css), false, 'public/css/app.css must not declare the legacy --ink/--line/--paper/--red custom properties');
  assert.equal(css.includes('--hud-'), false, 'public/css/app.css must not contain any --hud-* fallback name');
});

test('phone layout block stays flat, last, exact-prelude, literal-px and 44px-targeted', () => {
  const MEDIA = '@media (max-width: 900px';
  const first = CSS.indexOf(MEDIA);
  const at = CSS.lastIndexOf(MEDIA);
  assert.ok(at >= 0, `public/css/app.css must contain a literal "${MEDIA}...)" media block`);
  assert.equal(first, at, `public/css/app.css must contain exactly one "${MEDIA}" occurrence (found at offsets ${first} and ${at})`);

  // Brace matching mirrors test/layout.test.mjs: the `{` after the media prelude, then its matching `}`.
  const open = CSS.indexOf('{', at);
  assert.ok(open > at, 'the phone media block must have an opening brace');
  let depth = 0;
  let end = -1;
  for (let i = open; i < CSS.length; i++) {
    if (CSS[i] === '{') depth++;
    else if (CSS[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  assert.ok(end > open, 'the phone media block must have a matching closing brace');

  const rawPrelude = CSS.slice(at, open).replace(/\/\*[\s\S]*?\*\//g, '');
  const prelude = rawPrelude.trim().replace(/\s+/g, ' ');
  const EXPECTED_PRELUDE = '@media (max-width: 900px), (pointer: coarse)';
  assert.ok(prelude.startsWith('@media (max-width: 900px)'), `the phone block prelude must start with "@media (max-width: 900px)" (got ${JSON.stringify(prelude.slice(0, 80))})`);
  assert.equal(prelude, EXPECTED_PRELUDE, `the phone block prelude must be exactly "${EXPECTED_PRELUDE}" (got ${JSON.stringify(prelude)})`);

  const body = CSS.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
  // Flat: inside the block every `{` opens one rule body at relative depth 1 and closes again; a rule nested inside
  // a rule, or a nested at-rule block, pushes the relative depth past 1 and stray braces leave it unbalanced.
  let rel = 0;
  let maxRel = 0;
  for (const ch of body) {
    if (ch === '{') {
      rel++;
      if (rel > maxRel) maxRel = rel;
    } else if (ch === '}') {
      rel--;
    }
    assert.ok(rel >= 0, 'the phone block must be flat: unbalanced closing brace inside the media block');
  }
  assert.equal(rel, 0, `the phone block must be flat: unbalanced braces (relative depth ${rel} at end of block)`);
  assert.ok(maxRel <= 1, `the phone block must be flat: nested block detected (relative brace depth ${maxRel})`);
  assert.equal(/@(?:media|supports)\b/.test(body), false, 'the phone block must not contain a nested @media or @supports rule');

  // Parse the flat rules, asserting every declaration is a single `prop: value` with no colon in the value.
  const rules = {};
  for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    const decls = {};
    for (const raw of m[2].split(';')) {
      const d = raw.trim();
      if (!d) continue;
      const parts = d.split(':');
      assert.equal(parts.length, 2, `phone block declaration "${d}" in "${selector}" must be "property: value" with no colon in the value`);
      const prop = parts[0].trim();
      const value = parts[1].trim();
      assert.ok(prop && value, `phone block declaration "${d}" in "${selector}" must have both a property and a value`);
      decls[prop] = value;
    }
    rules[selector] = Object.assign(rules[selector] || {}, decls);
  }
  const rule = sel => rules[sel] || {};

  const cols = rule('#moves')['grid-template-columns'];
  assert.match(cols || '', /repeat\(\s*2\s*,\s*\d+(?:\.\d+)?px\s*\)/, `phone #moves must lay out as repeat(2, Npx) (got ${JSON.stringify(cols)})`);

  // Base .move rule: the first `.move { ... }` in the stylesheet, which must sit before the phone media block.
  const baseCss = stripComments(CSS);
  const baseMove = /\.move\s*\{([^}]*)\}/.exec(baseCss);
  assert.ok(baseMove, 'public/css/app.css must have a base `.move { ... }` rule');
  const baseMedia = baseCss.indexOf(MEDIA);
  assert.ok(baseMedia > 0 && baseMove.index < baseMedia, 'the base `.move { ... }` rule must appear before the phone media block');
  assert.match(baseMove[1], /padding\s*:\s*[\d.]+px/, `the base .move rule must keep a literal px padding (got ${JSON.stringify((/padding\s*:[^;]+/.exec(baseMove[1]) || ['<none>'])[0])})`);

  for (const sel of ['#me', '#lb', '#ups']) {
    const width = rule(sel).width;
    assert.match(width || '', /^\d+(?:\.\d+)?px$/, `phone ${sel} must declare a literal px width (got ${JSON.stringify(width)})`);
  }

  const dodge = rule('#dodgeBtn');
  assert.ok(dodge.left !== undefined, 'phone #dodgeBtn must be left-anchored (missing left declaration)');
  assert.equal('right' in dodge, false, `phone #dodgeBtn must not declare right (got ${JSON.stringify(dodge.right)})`);

  for (const sel of ['#moves .move', '#dodgeBtn', '#catchBtn', '#touchBar .btn']) {
    const mh = rule(sel)['min-height'];
    assert.equal(mh, '44px', `phone ${sel} must declare min-height: 44px (got ${JSON.stringify(mh)})`);
  }
});
