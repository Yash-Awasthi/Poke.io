// Sound design (G2) accessibility and UX contract.
// Pure static/import checks over the settings dialog, the sound sliders and their token-driven styles,
// the main.js settings/cry wiring, the audio.js persistence and gain guards, and the DOM-free sound.js
// helper tables. No browser, no game data and no audio assets are needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ================================================================== */
/* Sound design G2 - settings sliders, dialog a11y, slider CSS tokens  */
/* Self-contained section: helpers are snd*-prefixed; nothing is        */
/* imported from a11y.test.mjs.                                         */
/* ================================================================== */

const SND_INDEX_HTML = path.join(ROOT, 'public/index.html');
const SND_APP_CSS = path.join(ROOT, 'public/css/app.css');
const SND_LEGACY_INDEX_CSS = path.join(ROOT, 'public/css/index.css');
const SND_MAIN_JS = path.join(ROOT, 'public/js/main.js');

/* ------------------------------------------------------------------ */
/* Shared tiny helpers                                                 */
/* ------------------------------------------------------------------ */

const sndCollapse = s => String(s).replace(/\s+/g, ' ').trim();
const sndEscRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ------------------------------------------------------------------ */
/* HTML tokenizer + helpers (comment/quote aware, layout agnostic)     */
/* ------------------------------------------------------------------ */

// Tokens for comments, close tags and open tags in source order. Open-tag attrs may contain '>' inside quotes; comments are skipped.
function sndTokens(html) {
  const out = [];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith('<!--')) out.push({ kind: 'comment', index: m.index, end: m.index + m[0].length, raw: m[0] });
    else if (m[1]) out.push({ kind: 'close', name: m[1].toLowerCase(), index: m.index, end: m.index + m[0].length, raw: m[0] });
    else out.push({ kind: 'open', name: m[2].toLowerCase(), attrs: m[3], index: m.index, end: m.index + m[0].length, raw: m[0] });
  }
  return out;
}

// Attribute lookup tolerant of attribute order, single/double/unquoted values and whitespace around '='.
function sndGetAttr(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${sndEscRe(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = re.exec(attrs);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? '';
}

const SND_VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

// Matching close tag for tokens[openIdx] by tracking nesting of the SAME tag name (<div> depth for #settings, <label> for sliders).
// Returns null for non-open tokens; close is null when the element is void/self-closing or never closes before EOF.
function sndElementSpan(tokens, openIdx, html) {
  const open = tokens[openIdx];
  if (!open || open.kind !== 'open') return null;
  if (SND_VOID_TAGS.has(open.name) || /\/\s*$/.test(open.attrs)) return { open, contentStart: open.end, contentEnd: open.end, close: null, end: open.end };
  let depth = 1;
  for (let j = openIdx + 1; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.kind === 'comment' || t.name !== open.name) continue;
    if (t.kind === 'open') depth++;
    else {
      depth--;
      if (depth === 0) return { open, contentStart: open.end, contentEnd: t.index, close: t, end: t.end };
    }
  }
  return { open, contentStart: open.end, contentEnd: html.length, close: null, end: html.length };
}

function sndElementById(tokens, html, id) {
  const idx = tokens.findIndex(t => t.kind === 'open' && (sndGetAttr(t.attrs, 'id') || '').trim() === id);
  return idx < 0 ? null : sndElementSpan(tokens, idx, html);
}

// Decodes numeric entities plus the basic named ones; &amp; is decoded last so "&amp;lt;" becomes "&lt;", not "<".
function sndDecodeHtml(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

// Visible text of an HTML fragment: comments removed, tags removed, entities decoded, whitespace collapsed.
function sndVisibleText(fragment) {
  const noComments = String(fragment).replace(/<!--[\s\S]*?-->/g, ' ');
  const noTags = noComments.replace(/<[^>]*>/g, ' ');
  return sndCollapse(sndDecodeHtml(noTags));
}

// Every accessible-name source for one control: aria-label, aria-labelledby targets, a wrapping <label>, and <label for="id">.
function sndLabelSourcesFor(id, input, tokens, html) {
  const out = [];
  const add = (via, fragment) => {
    const text = sndVisibleText(fragment);
    if (text) out.push({ via, text });
  };
  const ariaLabel = sndGetAttr(input.attrs, 'aria-label');
  if (ariaLabel !== null && ariaLabel.trim()) add('aria-label', ariaLabel);
  const labelledby = (sndGetAttr(input.attrs, 'aria-labelledby') || '').trim();
  for (const ref of labelledby ? labelledby.split(/\s+/) : []) {
    const span = sndElementById(tokens, html, ref);
    if (span) add(`aria-labelledby="${ref}"`, html.slice(span.contentStart, span.contentEnd));
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'open' || t.name !== 'label') continue;
    const span = sndElementSpan(tokens, i, html);
    if (!span || !span.close) continue;
    if (input.index >= span.contentStart && input.end <= span.contentEnd) add('wrapping <label>', html.slice(span.contentStart, span.contentEnd));
    else if ((sndGetAttr(t.attrs, 'for') || '').trim() === id) add(`<label for="${id}">`, html.slice(span.contentStart, span.contentEnd));
  }
  return out;
}

// True when `id` exists as an id attribute in index.html or is assigned as a string literal in main.js (.id =, setAttribute('id', ...), { id: ... }).
function sndIdExistsIn(id, html, js) {
  const esc = sndEscRe(id);
  if (new RegExp(`(?:^|[\\s<])id\\s*=\\s*(?:"${esc}"|'${esc}')`).test(html)) return true;
  if (!js) return false;
  if (new RegExp(`\\.id\\s*=\\s*['"\`]${esc}['"\`]`).test(js)) return true;
  if (new RegExp(`setAttribute\\(\\s*['"]id['"]\\s*,\\s*(?:'${esc}'|"${esc}")`).test(js)) return true;
  return new RegExp(`\\bid\\s*:\\s*['"\`]${esc}['"\`]`).test(js);
}

/* ------------------------------------------------------------------ */
/* CSS parser (comment/string aware brace scanner) + colour auditing   */
/* ------------------------------------------------------------------ */

function sndSkipQuoted(s, p) {
  const q = s[p];
  let i = p + 1;
  while (i < s.length) {
    if (s[i] === '\\') {
      i += 2;
      continue;
    }
    if (s[i] === q) return i + 1;
    i++;
  }
  return i;
}

function sndStripCssComments(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 2;
      out += ' ';
      continue;
    }
    if (c === '"' || c === "'") {
      const j = sndSkipQuoted(css, i);
      out += css.slice(i, j);
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function sndSplitTopLevel(str, sep) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '"' || c === "'") {
      const next = sndSkipQuoted(str, i);
      cur += str.slice(i, next);
      i = next - 1;
      continue;
    }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === sep && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

function sndParseDecls(body) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'") {
      i = sndSkipQuoted(body, i) - 1;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  const decls = [];
  for (const part of parts) {
    const t = part.trim();
    if (!t) continue;
    const colon = t.indexOf(':');
    if (colon < 0) continue;
    const prop = t.slice(0, colon).trim().toLowerCase();
    let value = t.slice(colon + 1).trim();
    if (!prop || !value) continue;
    if (/!\s*important\s*$/i.test(value)) value = value.replace(/!\s*important\s*$/i, '').trim();
    decls.push({ prop, value });
  }
  return decls;
}

// Every style rule in source order, descending into @media/@supports/@layer/@container; @keyframes/@font-face bodies are skipped.
function sndParseCssRules(rawCss) {
  const src = sndStripCssComments(rawCss);
  const rules = [];
  const matchBrace = openIdx => {
    let depth = 0;
    let p = openIdx;
    while (p < src.length) {
      const c = src[p];
      if (c === '"' || c === "'") {
        p = sndSkipQuoted(src, p);
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return p;
      }
      p++;
    }
    return src.length - 1;
  };
  const walk = (start, end) => {
    let p = start;
    let preStart = -1;
    while (p < end) {
      const c = src[p];
      if (c === '"' || c === "'") {
        if (preStart < 0) preStart = p;
        p = sndSkipQuoted(src, p);
        continue;
      }
      if (/\s/.test(c)) {
        p++;
        continue;
      }
      if (c === ';' || c === '}') {
        preStart = -1;
        p++;
        continue;
      }
      if (c === '{') {
        const pre = sndCollapse(src.slice(preStart < 0 ? p : preStart, p));
        const close = matchBrace(p);
        if (pre.startsWith('@')) {
          const at = ((/^@([a-z-]+)/i.exec(pre) || [])[1] || '').toLowerCase();
          if (['media', 'supports', 'layer', 'container'].includes(at)) walk(p + 1, close);
        } else {
          rules.push({ selector: pre, selectors: sndSplitTopLevel(pre, ',').map(sndCollapse).filter(Boolean), decls: sndParseDecls(src.slice(p + 1, close)) });
        }
        p = close + 1;
        preStart = -1;
        continue;
      }
      if (preStart < 0) preStart = p;
      p++;
    }
  };
  walk(0, src.length);
  return { src, rules };
}

// Normalises selector quoting/spacing: input[type='range'], input[type="range"], input[type = range], input[type=RANGE i] -> input[type=range].
const sndNormSelector = sel =>
  sndCollapse(sel)
    .replace(/\[\s*/g, '[')
    .replace(/\s*\]/g, ']')
    .replace(/\s*=\s*/g, '=')
    .replace(/\s*([>+~])\s*/g, '$1')
    .replace(/\[([^\]]*)\]/g, (_, inner) => '[' + inner.replace(/["']/g, '').replace(/\s+/g, ' ').replace(/\s+i$/, '') + ']')
    .replace(/\[type=([a-z]+)\]/i, (_, v) => '[type=' + v.toLowerCase() + ']');

// Slider-scoped selectors: targets input[type=range] or one of #setMusic/#setSfx/#setCries (id selectors, never mistaken for hex colours).
const sndIsSliderSelector = sel => {
  const n = sndNormSelector(sel);
  if (/input\[type=range\]/i.test(n)) return true;
  return /#set(?:music|sfx|cries)(?![a-z0-9_-])/i.test(n);
};

// CSS Color 4 named colours (includes gray/grey variants and rebeccapurple). transparent/currentColor/none/inherit are keywords, not raw colours.
const SND_NAMED_COLOURS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
    'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory ' +
    'khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow ' +
    'lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy ' +
    'oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(/\s+/),
);

// Colour-valued properties (border-radius / border-width / background-position etc. deliberately excluded).
const SND_COLOUR_PROP_RE =
  /^(?:color|background|background-color|background-image|border|border-(?:top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end)(?:-color)?|border-color|outline|outline-color|box-shadow|text-shadow|fill|stroke|accent-color|caret-color|column-rule|column-rule-color|text-decoration-color|text-emphasis-color|-webkit-text-fill-color|-webkit-text-stroke|-webkit-text-stroke-color|-webkit-tap-highlight-color|filter)$/;

// Raw colour literals in one declaration: hex, rgb()/rgba()/hsl()/hsla()/hwb()/lab()/lch()/oklab()/oklch()/color(), and named colours on colour-valued properties.
// var(--pk-*) references and their custom-property names, quoted strings and url(...) contents are never reported.
function sndRawColourHits(decl) {
  const hits = [];
  let v = String(decl.value).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ');
  v = v.replace(/\burl\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\)/gi, ' ');
  for (const m of v.matchAll(/#[0-9a-fA-F]{3,8}(?![0-9a-zA-Z_-])/g)) hits.push(m[0]);
  for (const m of v.matchAll(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/gi)) hits.push(m[0].replace(/\s*\($/, '('));
  if (SND_COLOUR_PROP_RE.test(decl.prop)) {
    const cleaned = v.replace(/--[a-zA-Z0-9_-]+/g, ' ');
    for (const m of cleaned.matchAll(/(?<![a-zA-Z0-9_-])([a-zA-Z][a-zA-Z0-9_-]*)(?![a-zA-Z0-9_-])/g)) {
      if (SND_NAMED_COLOURS.has(m[1].toLowerCase())) hits.push(m[1]);
    }
  }
  return hits;
}

/* ================================================================== */
/* G2-1. Settings sliders: #setMusic, #setSfx, #setCries               */
/* ================================================================== */

const SND_SLIDERS = [
  { id: 'setMusic', phrase: /music/i, label: 'Music' },
  { id: 'setSfx', phrase: /sound\s+effects/i, label: 'Sound effects' },
  { id: 'setCries', phrase: /cries/i, label: 'Cries' },
];

test('#settings dialog contains labelled Music, Sound effects and Cries range sliders', () => {
  const html = fs.readFileSync(SND_INDEX_HTML, 'utf8');
  const tokens = sndTokens(html);
  const dialog = sndElementById(tokens, html, 'settings');
  assert.ok(dialog, 'index.html must contain the #settings dialog element');
  assert.ok(dialog.close, 'index.html #settings must have a matching close tag (nested <div> depth never returned to zero; the dialog is truncated or unbalanced)');

  for (const { id, phrase, label } of SND_SLIDERS) {
    const input = tokens.find(t => t.kind === 'open' && (sndGetAttr(t.attrs, 'id') || '').trim() === id);
    assert.ok(input, `index.html must contain a range input with id="${id}"; found no element carrying that id`);
    assert.equal(input.name, 'input', `#${id} must be an <input>; got <${input.name}> ${input.raw.slice(0, 120)}`);
    assert.ok(
      input.index >= dialog.contentStart && input.end <= dialog.contentEnd,
      `#${id} must be INSIDE the #settings dialog (dialog content spans [${dialog.contentStart}, ${dialog.contentEnd}) of index.html; #${id} found at [${input.index}, ${input.end}))`,
    );

    const typeRaw = sndGetAttr(input.attrs, 'type');
    assert.ok(
      typeRaw !== null && typeRaw.trim().toLowerCase() === 'range',
      `#${id} must be an input with type="range"; got ${typeRaw === null ? 'no type attribute' : `type="${typeRaw}"`} in ${input.raw.slice(0, 160)}`,
    );
    for (const [attr, expected, wanted] of [
      ['min', 0, '0'],
      ['max', 1, '1'],
      ['step', 0.05, '0.05'],
    ]) {
      const raw = sndGetAttr(input.attrs, attr);
      const text = raw === null ? '' : raw.trim();
      const ok = /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) && Math.abs(Number(text) - expected) <= 1e-9;
      assert.ok(ok, `#${id} must declare ${attr}="${wanted}"; got ${raw === null ? `no ${attr} attribute` : `${attr}="${raw}"`} in ${input.raw.slice(0, 160)}`);
    }

    const sources = sndLabelSourcesFor(id, input, tokens, html);
    assert.ok(sources.length > 0, `#${id} must be wrapped in a <label> (or carry label[for], aria-label or aria-labelledby) so the slider has an accessible name`);
    const labelText = sndCollapse(sources.map(s => s.text).join(' '));
    assert.ok(
      phrase.test(labelText),
      `#${id} visible label text must contain "${label}" (case-insensitive); found ${sources.map(s => `${s.via} => ${JSON.stringify(s.text)}`).join(' | ') || 'no label text'}`,
    );
  }
});

/* ================================================================== */
/* G2-2. Dialog semantics + zoom-enabled viewport                      */
/* ================================================================== */

test('#settings keeps modal dialog semantics and the viewport allows pinch-zoom', () => {
  const html = fs.readFileSync(SND_INDEX_HTML, 'utf8');
  const tokens = sndTokens(html);
  const dialog = sndElementById(tokens, html, 'settings');
  assert.ok(dialog, 'index.html must contain the #settings dialog element');
  const attrs = dialog.open.attrs;
  assert.equal((sndGetAttr(attrs, 'role') || '').trim().toLowerCase(), 'dialog', `#settings must carry role="dialog"; got ${JSON.stringify(sndGetAttr(attrs, 'role'))}`);
  assert.equal((sndGetAttr(attrs, 'aria-modal') || '').trim().toLowerCase(), 'true', `#settings must carry aria-modal="true"; got ${JSON.stringify(sndGetAttr(attrs, 'aria-modal'))}`);
  const labelledby = (sndGetAttr(attrs, 'aria-labelledby') || '').trim();
  assert.ok(labelledby.length > 0, '#settings must carry a non-empty aria-labelledby pointing at its title');
  const main = fs.existsSync(SND_MAIN_JS) ? fs.readFileSync(SND_MAIN_JS, 'utf8') : '';
  for (const ref of labelledby.split(/\s+/)) {
    assert.ok(sndIdExistsIn(ref, html, main), `#settings aria-labelledby="${ref}" must reference an id that exists in index.html or is created in main.js`);
    const target = sndElementById(tokens, html, ref);
    if (target && target.close) {
      const titleText = sndVisibleText(html.slice(target.contentStart, target.contentEnd));
      assert.ok(titleText.length > 0, `#settings aria-labelledby target #${ref} must contain visible title text; it is empty`);
    }
  }

  const viewport = tokens.find(t => t.kind === 'open' && t.name === 'meta' && (sndGetAttr(t.attrs, 'name') || '').trim().toLowerCase() === 'viewport');
  assert.ok(viewport, 'index.html must have a <meta name="viewport"> tag');
  const content = sndGetAttr(viewport.attrs, 'content') || '';
  assert.match(content, /width\s*=\s*device-width/i, `viewport meta must include width=device-width; got content="${content}"`);
  assert.match(content, /initial-scale\s*=\s*1(?:\.0+)?(?![0-9.])/i, `viewport meta must include initial-scale=1; got content="${content}"`);
  assert.ok(!/maximum-scale/i.test(content), `viewport meta must not cap zoom with maximum-scale; got content="${content}"`);
  assert.ok(!/user-scalable\s*=\s*(?:no|0(?:\.0+)?)(?![0-9])/i.test(content), `viewport meta must not disable zoom with user-scalable=no/0; got content="${content}"`);
});

/* ================================================================== */
/* G2-3. Slider CSS uses --pk-* tokens and no raw colours              */
/* ================================================================== */

test('range slider rules in app.css are token-driven and contain no raw colours', () => {
  assert.ok(fs.existsSync(SND_APP_CSS), 'public/css/app.css must exist - it is the only stylesheet shipped with index.html');
  const html = fs.readFileSync(SND_INDEX_HTML, 'utf8');
  const tokens = sndTokens(html);
  const linkedSheets = tokens
    .filter(t => t.kind === 'open' && t.name === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(sndGetAttr(t.attrs, 'rel') || ''))
    .map(t => (sndGetAttr(t.attrs, 'href') || '').trim().split(/[?#]/)[0]);
  assert.ok(
    linkedSheets.some(href => /(?:^|\/)css\/app\.css$/.test(href)),
    `index.html must link public/css/app.css as its stylesheet; linked stylesheets: ${JSON.stringify(linkedSheets)}`,
  );
  // public/css/index.css does not exist in this tree: only audit it when present (optional, never required).
  const cssFiles = [SND_APP_CSS];
  if (fs.existsSync(SND_LEGACY_INDEX_CSS)) cssFiles.push(SND_LEGACY_INDEX_CSS);

  const sliderRules = [];
  for (const file of cssFiles) {
    const { rules } = sndParseCssRules(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    for (const rule of rules) if (rule.selectors.some(sndIsSliderSelector)) sliderRules.push({ file: rel, rule });
  }

  const baseRule = sliderRules.find(({ rule }) => rule.selectors.some(sel => /(?:^|[\s>])\.setBox(?:>|\s+)input\[type=range\]$/.test(sndNormSelector(sel))));
  assert.ok(baseRule, `app.css must contain a ".setBox input[type='range']" rule; slider-related selectors found: ${JSON.stringify(sliderRules.map(({ rule }) => rule.selector))}`);

  const violations = [];
  const sliderVars = new Set();
  const tokenColourDecls = [];
  for (const { file, rule } of sliderRules) {
    for (const decl of rule.decls) {
      for (const m of decl.value.matchAll(/var\(\s*--([a-zA-Z0-9_-]+)/g)) sliderVars.add(m[1]);
      const hits = sndRawColourHits(decl);
      if (hits.length) violations.push(`${file}: ${rule.selector} { ${decl.prop}: ${decl.value} } (raw colour: ${[...new Set(hits)].join(', ')})`);
      if (SND_COLOUR_PROP_RE.test(decl.prop) && /var\(\s*--pk-[a-zA-Z0-9_-]+/.test(decl.value)) tokenColourDecls.push(`${rule.selector} { ${decl.prop}: ${decl.value} }`);
    }
  }
  assert.equal(
    violations.length,
    0,
    `range-slider rules (#setMusic/#setSfx/#setCries or input[type='range']) must use var(--pk-*) tokens instead of raw colours: ${violations.slice(0, 6).join(' | ')}`,
  );
  const nonPk = [...sliderVars].filter(name => !name.startsWith('pk-'));
  assert.equal(nonPk.length, 0, `range-slider rules must only reference --pk-* tokens through var(); found: ${nonPk.map(name => '--' + name).join(', ')}`);
  assert.ok(
    tokenColourDecls.length > 0,
    `range-slider rules must drive colour/background/border values through var(--pk-*) tokens; found none in: ${sliderRules.map(({ rule }) => rule.selector).join(' | ')}`,
  );
});

/* ================================================================== */
/* B. main.js / audio.js wiring (G2 sound design)                      */
/* ================================================================== */

const B_MAIN_URL = new URL('../public/js/main.js', import.meta.url);
const B_AUDIO_URL = new URL('../public/js/audio.js', import.meta.url);
const B_SOUND_URL = new URL('../public/js/sound.js', import.meta.url);
const B_CRIES_TARGET = String.raw`(?:(?:\$|document\s*\.\s*querySelector)\s*\(\s*['"]#setCries['"]\s*\)|document\s*\.\s*getElementById\s*\(\s*['"]setCries['"]\s*\))`;
const bMain = () => fs.readFileSync(B_MAIN_URL, 'utf8');
const bAudio = () => fs.readFileSync(B_AUDIO_URL, 'utf8');
const bEscapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bCollapse = s => String(s).replace(/\s+/g, ' ').trim();

// Skip a '...', "..." or `...` literal, including nested template ${...} expressions.
function bSkipQuoted(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (q === '`' && c === '$' && src[i + 1] === '{') {
      let depth = 1;
      i += 2;
      while (i < src.length && depth > 0) {
        const c2 = src[i];
        if (c2 === "'" || c2 === '"' || c2 === '`') {
          i = bSkipQuoted(src, i);
          continue;
        }
        if (c2 === '/' && src[i + 1] === '/') {
          while (i < src.length && src[i] !== '\n') i++;
          continue;
        }
        if (c2 === '/' && src[i + 1] === '*') {
          const e = src.indexOf('*/', i + 2);
          i = e < 0 ? src.length : e + 2;
          continue;
        }
        if (c2 === '{') depth++;
        else if (c2 === '}') depth--;
        i++;
      }
      continue;
    }
    i++;
    if (c === q) break;
  }
  return i;
}

// Same-length copy with comments replaced by spaces (newlines kept, strings unchanged).
function bBlankComments(src) {
  const out = src.split('');
  const blank = (from, to) => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(src, i);
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      const start = i;
      while (i < src.length && src[i] !== '\n') i++;
      blank(start, i);
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const start = i;
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      blank(start, i);
      continue;
    }
    i++;
  }
  return out.join('');
}

// Same-length copy with comments AND string/template literals replaced by spaces.
function bMaskCode(src) {
  const out = src.split('');
  const blank = (from, to) => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const start = i;
      i = bSkipQuoted(src, i);
      blank(start, i);
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      const start = i;
      while (i < src.length && src[i] !== '\n') i++;
      blank(start, i);
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const start = i;
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      blank(start, i);
      continue;
    }
    i++;
  }
  return out.join('');
}

// Return the index of the delimiter matching src[openIdx], skipping comments and strings.
function bMatchPair(src, openIdx, openCh, closeCh) {
  if (src[openIdx] !== openCh) return -1;
  let depth = 0;
  let i = openIdx;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(src, i);
      continue;
    }
    if (c === openCh) depth++;
    else if (c === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function bSkipTrivia(src, i) {
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    break;
  }
  return i;
}

// a11y.test.mjs-style declaration/function extraction (balanced braces for block bodies, ';' for expression bodies).
function bFindFunctionSource(src, name) {
  const code = bMaskCode(src);
  const re = new RegExp(`(?:\\bfunction\\s+${bEscapeRe(name)}\\b|\\b(?:const|let|var)\\s+${bEscapeRe(name)}\\s*=)`);
  const m = re.exec(code);
  if (!m) return null;
  let paren = 0;
  let bracket = 0;
  let i = m.index;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(src, i);
      continue;
    }
    if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (c === '[') bracket++;
    else if (c === ']') bracket = Math.max(0, bracket - 1);
    else if (c === '{' && paren === 0 && bracket === 0) {
      const close = bMatchPair(src, i, '{', '}');
      return close < 0 ? src.slice(m.index) : src.slice(m.index, close + 1);
    } else if (c === ';' && paren === 0 && bracket === 0) return src.slice(m.index, i + 1);
    i++;
  }
  return src.slice(m.index);
}

// Split at top-level separator while respecting (), [], {}, strings and comments. Keeps raw offsets.
function bSplitTopLevelRanges(text, sep = ',') {
  const parts = [];
  let start = 0;
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      i = e < 0 ? text.length : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(text, i);
      continue;
    }
    if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (c === '[') bracket++;
    else if (c === ']') bracket = Math.max(0, bracket - 1);
    else if (c === '{') brace++;
    else if (c === '}') brace = Math.max(0, brace - 1);
    else if (c === sep && paren === 0 && bracket === 0 && brace === 0) {
      parts.push({ text: text.slice(start, i), start, end: i });
      start = i + 1;
    }
    i++;
  }
  parts.push({ text: text.slice(start), start, end: text.length });
  return parts;
}

function bIndexOfTopLevel(text, needle) {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      i = e < 0 ? text.length : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(text, i);
      continue;
    }
    if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (c === '[') bracket++;
    else if (c === ']') bracket = Math.max(0, bracket - 1);
    else if (c === '{') brace++;
    else if (c === '}') brace = Math.max(0, brace - 1);
    else if (c === needle && paren === 0 && bracket === 0 && brace === 0) return i;
    i++;
  }
  return -1;
}

// Parse one plain object literal into top-level entries: { key, value, spread }. Shorthand { audio } => key=audio, value=audio.
function bParseObjectEntries(objText) {
  const code = bBlankComments(objText).trim();
  if (!code.startsWith('{') || !code.endsWith('}')) return null;
  const inner = code.slice(1, -1);
  const entries = [];
  for (const range of bSplitTopLevelRanges(inner, ',')) {
    const raw = range.text.trim();
    if (!raw) continue;
    if (raw.startsWith('...')) {
      entries.push({ spread: raw, key: null, value: null });
      continue;
    }
    const colon = bIndexOfTopLevel(raw, ':');
    let key;
    let value;
    if (colon < 0) {
      key = raw;
      value = raw;
    } else {
      key = raw.slice(0, colon).trim();
      value = raw.slice(colon + 1).trim();
    }
    if (key.length >= 2 && ((key.startsWith("'") && key.endsWith("'")) || (key.startsWith('"') && key.endsWith('"')))) key = key.slice(1, -1);
    entries.push({ spread: null, key, value });
  }
  return entries;
}

// Simple local aliases of settings.<channel>: const m = settings.music; const { music: m, sfx, cries } = settings.
function bCollectSettingsAliases(src) {
  const code = bBlankComments(src);
  const aliases = new Map();
  const simple = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*settings(?:\?\.|\.)\s*(music|sfx|cries)\b/g;
  let m;
  while ((m = simple.exec(code))) aliases.set(m[1], `settings.${m[2]}`);
  const destr = /\b(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*settings\b/g;
  while ((m = destr.exec(code))) {
    for (const raw of m[1].split(',')) {
      const part = raw.trim();
      if (!part) continue;
      const noDefault = part.split('=')[0].trim();
      const bits = noDefault.split(':').map(s => s.trim());
      const key = bits[0];
      const local = bits[1] || bits[0];
      if (['music', 'sfx', 'cries'].includes(key) && /^[A-Za-z_$][\w$]*$/.test(local)) aliases.set(local, `settings.${key}`);
    }
  }
  return aliases;
}

function bNormalizeMixValue(expr, aliases = new Map()) {
  let s = bBlankComments(expr).replace(/\s+/g, ' ').trim();
  for (;;) {
    if (!(s.startsWith('(') && s.endsWith(')'))) break;
    const close = bMatchPair(s, 0, '(', ')');
    if (close !== s.length - 1) break;
    s = s.slice(1, -1).trim();
  }
  s = s
    .replace(/\?\./g, '.')
    .replace(/\s*\.\s*/g, '.')
    .replace(/\[\s*(['"])(music|sfx|cries)\1\s*\]/g, '.$2');
  return aliases.has(s) ? aliases.get(s) : s;
}

// Accepts two equivalent call shapes: audio.setMix({ music: settings.music, sfx: settings.sfx, cries: settings.cries })
// or audio.setMix(settings.music, settings.sfx, settings.cries). The three values must appear in music/sfx/cries order.
function bCheckSetMixCall(argsCode, aliases = new Map()) {
  let args = bBlankComments(argsCode).trim();
  if (!args) return { ok: false, detail: 'empty argument list' };
  for (;;) {
    if (!(args.startsWith('(') && args.endsWith(')'))) break;
    const close = bMatchPair(args, 0, '(', ')');
    if (close !== args.length - 1) break;
    args = args.slice(1, -1).trim();
  }
  const wanted = ['music', 'sfx', 'cries'];
  if (args.startsWith('{')) {
    const entries = bParseObjectEntries(args);
    if (!entries) return { ok: false, detail: 'unbalanced object literal argument' };
    const found = [];
    for (const entry of entries) {
      if (entry.spread) continue;
      if (wanted.includes(entry.key)) found.push({ key: entry.key, value: bNormalizeMixValue(entry.value, aliases) });
    }
    const ok = found.length === 3 && found.every((item, i) => item.key === wanted[i] && item.value === `settings.${wanted[i]}`);
    return { ok, detail: `object entries [${entries.map(e => (e.spread ? e.spread : `${e.key}=${bNormalizeMixValue(e.value, aliases)}`)).join(', ')}]` };
  }
  const parts = bSplitTopLevelRanges(args, ',').map(r => r.text.trim());
  if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
  const vals = parts.map(p => bNormalizeMixValue(p, aliases));
  const ok = parts.length === 3 && vals.every((v, i) => v === `settings.${wanted[i]}`);
  return { ok, detail: `positional arguments [${vals.join(', ')}]` };
}

// #setCries slider sync: $('#setCries').value = settings.cries / document.getElementById('setCries') / local alias.
function bHasCriesSliderSync(src, mainSrc = src) {
  const code = bBlankComments(src);
  const direct = new RegExp(`${B_CRIES_TARGET}\\s*(?:\\?\\.)?\\.?\\s*value\\s*=\\s*settings\\s*(?:\\?\\.|\\.)\\s*cries\\b`);
  if (direct.test(code)) return true;
  const all = bBlankComments(mainSrc);
  const aliasRe = new RegExp(`\\b(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*${B_CRIES_TARGET}`, 'g');
  const aliases = new Set();
  let am;
  while ((am = aliasRe.exec(all))) aliases.add(am[1]);
  for (const alias of aliases) {
    const re = new RegExp(`(?<![\\w$.])${bEscapeRe(alias)}\\s*(?:\\?\\.)?\\.?\\s*value\\s*=\\s*settings\\s*(?:\\?\\.|\\.)\\s*cries\\b`);
    if (re.test(code)) return true;
  }
  return false;
}

// ---- #setCries input handler extraction ---------------------------------

function bFindExpressionEnd(src, start) {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let i = start;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(src, i);
      continue;
    }
    if (c === '(') paren++;
    else if (c === ')') {
      if (paren === 0) break;
      paren--;
    } else if (c === '[') bracket++;
    else if (c === ']') {
      if (bracket === 0) break;
      bracket--;
    } else if (c === '{') brace++;
    else if (c === '}') {
      if (brace === 0) break;
      brace--;
    } else if (paren === 0 && bracket === 0 && brace === 0 && (c === ';' || c === ',')) break;
    i++;
  }
  return i;
}

function bReadArrowBody(src, code, start, params, bodyStart) {
  if (src[bodyStart] === '{') {
    const close = bMatchPair(src, bodyStart, '{', '}');
    if (close < 0) return null;
    return { source: src.slice(start, close + 1), body: src.slice(bodyStart + 1, close), params, start, end: close + 1 };
  }
  const end = bFindExpressionEnd(src, bodyStart);
  return { source: src.slice(start, end), body: src.slice(bodyStart, end), params, start, end };
}

// Parse an arrow/function handler at `start` in src. `resolveSrc` is used to resolve `name` references (const x = e => ...).
function bReadHandlerAt(src, code, start, resolveSrc = src) {
  let i = bSkipTrivia(src, start);
  if (i >= src.length) return null;
  if (/^async\b/.test(code.slice(i, i + 6))) i = bSkipTrivia(src, i + 5);
  if (/^function\b/.test(code.slice(i, i + 9))) {
    let j = bSkipTrivia(src, i + 8);
    if (/[A-Za-z_$]/.test(src[j] || '')) {
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      j = bSkipTrivia(src, j);
    }
    if (src[j] !== '(') return null;
    const parenClose = bMatchPair(src, j, '(', ')');
    if (parenClose < 0) return null;
    const brace = bSkipTrivia(src, parenClose + 1);
    if (src[brace] !== '{') return null;
    const bodyClose = bMatchPair(src, brace, '{', '}');
    if (bodyClose < 0) return null;
    return { source: src.slice(start, bodyClose + 1), body: src.slice(brace + 1, bodyClose), params: src.slice(j + 1, parenClose), start, end: bodyClose + 1 };
  }
  if (src[i] === '(') {
    const parenClose = bMatchPair(src, i, '(', ')');
    if (parenClose > i) {
      const arrow = bSkipTrivia(src, parenClose + 1);
      if (code.slice(arrow, arrow + 2) === '=>') {
        const params = src.slice(i + 1, parenClose);
        const bodyStart = bSkipTrivia(src, arrow + 2);
        return bReadArrowBody(src, code, start, params, bodyStart);
      }
    }
  }
  if (/[A-Za-z_$]/.test(src[i] || '')) {
    let j = i + 1;
    while (j < src.length && /[\w$]/.test(src[j])) j++;
    const word = src.slice(i, j);
    const arrow = bSkipTrivia(src, j);
    if (code.slice(arrow, arrow + 2) === '=>') {
      const bodyStart = bSkipTrivia(src, arrow + 2);
      return bReadArrowBody(src, code, start, word, bodyStart);
    }
    const end = bFindExpressionEnd(src, i);
    const expr = src.slice(i, end).trim();
    if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
      const def = bFindFunctionSource(resolveSrc, expr);
      if (def) {
        const defCode = bBlankComments(def);
        let ds = 0;
        if (/^\s*(?:async\s+)?function\b/.test(defCode)) ds = defCode.search(/\S/);
        else {
          const eq = defCode.indexOf('=');
          if (eq >= 0) ds = bSkipTrivia(def, eq + 1);
        }
        const parsed = bReadHandlerAt(def, defCode, ds, resolveSrc);
        if (parsed) return { ...parsed, start: i, end };
      }
    }
    return { source: src.slice(start, end), body: expr, params: '', start, end };
  }
  const end = bFindExpressionEnd(src, i);
  return { source: src.slice(start, end), body: src.slice(i, end), params: '', start, end };
}

// All #setCries input wiring candidates: direct selector or local alias, .oninput = ... or addEventListener('input', ...).
function bCriesHandlerCandidates(src) {
  const code = bBlankComments(src);
  const candidates = [];
  const addOninput = (matchStart, matchLen) => {
    const rhsStart = bSkipTrivia(src, matchStart + matchLen);
    const handler = bReadHandlerAt(src, code, rhsStart, src);
    if (handler) candidates.push(handler);
  };
  const addListener = openParen => {
    const close = bMatchPair(src, openParen, '(', ')');
    if (close < 0) return;
    const inner = src.slice(openParen + 1, close);
    const parts = bSplitTopLevelRanges(inner, ',');
    if (parts.length < 2) return;
    if (!/^['"]input['"]$/.test(bBlankComments(parts[0].text).trim())) return;
    const absStart = openParen + 1 + parts[1].start;
    const argText = parts[1].text;
    const localStart = bSkipTrivia(argText, 0);
    const handler = bReadHandlerAt(argText, bBlankComments(argText), localStart, src);
    if (handler) {
      handler.start = absStart + handler.start;
      handler.end = absStart + handler.end;
      candidates.push(handler);
    }
  };
  const directOn = new RegExp(`${B_CRIES_TARGET}\\s*(?:\\?\\.)?\\.?\\s*oninput\\s*=`, 'g');
  let m;
  while ((m = directOn.exec(code))) addOninput(m.index, m[0].length);
  const directAdd = new RegExp(`${B_CRIES_TARGET}\\s*(?:\\?\\.)?\\.?\\s*addEventListener\\s*\\??\\.?\\s*\\(`, 'g');
  while ((m = directAdd.exec(code))) addListener(m.index + m[0].length - 1);
  const aliasRe = new RegExp(`\\b(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*${B_CRIES_TARGET}`, 'g');
  const aliases = new Set();
  let am;
  while ((am = aliasRe.exec(code))) aliases.add(am[1]);
  for (const alias of aliases) {
    const name = bEscapeRe(alias);
    const onRe = new RegExp(`(?<![\\w$.])${name}\\s*(?:\\?\\.)?\\.?\\s*oninput\\s*=`, 'g');
    while ((m = onRe.exec(code))) addOninput(m.index, m[0].length);
    const addRe = new RegExp(`(?<![\\w$.])${name}\\s*(?:\\?\\.)?\\.?\\s*addEventListener\\s*\\??\\.?\\s*\\(`, 'g');
    while ((m = addRe.exec(code))) addListener(m.index + m[0].length - 1);
  }
  return candidates;
}

function bFirstParamName(params) {
  const p = bBlankComments(params).trim();
  const m = /^([A-Za-z_$][\w$]*)\b/.exec(p);
  return m ? m[1] : null;
}

function bHasCriesAssignment(handler) {
  const code = bBlankComments(handler.source);
  const param = bFirstParamName(handler.params);
  const p = param ? bEscapeRe(param) : '[A-Za-z_$][\\w$]*';
  const dot = '\\s*(?:\\?\\.|\\.)\\s*';
  const target = `${p}${dot}(?:target|currentTarget)${dot}value\\b`;
  const re = new RegExp(`\\bsettings${dot}cries\\s*=\\s*(?:\\+\\s*${target}|(?:Number|parseFloat|parseInt)\\s*\\(\\s*${target}(?:\\s*,\\s*10)?\\s*\\))`);
  return re.test(code);
}

function bHasSettingsPersist(src) {
  const dot = '\\s*(?:\\?\\.|\\.)\\s*';
  const re = new RegExp(`\\bstore${dot}set\\s*\\(\\s*['"]settings['"]\\s*,\\s*JSON${dot}stringify\\s*\\(\\s*settings\\s*\\)\\s*\\)`);
  return re.test(bBlankComments(src));
}

function bCallNames(src) {
  const masked = bMaskCode(src);
  const names = new Set();
  for (const m of masked.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) names.add(m[1]);
  return names;
}

function bCallsApplyOrPersists(handlerSrc, mainSrc) {
  const names = bCallNames(handlerSrc);
  if (names.has('applySettings')) return true;
  const skip = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'void', 'delete', 'new', 'Number', 'parseFloat', 'parseInt', 'String', 'Boolean', 'JSON']);
  for (const name of names) {
    if (skip.has(name)) continue;
    const def = bFindFunctionSource(mainSrc, name);
    if (def && bHasSettingsPersist(def)) return true;
  }
  return false;
}

// ---- evolutionStage / audio.cry scanning ---------------------------------

function bImportBindings(src, ident) {
  const code = bBlankComments(src);
  const out = [];
  const re = /\bimport\s+([^;]*?)\s+from\s*(['"])([^'"]+)\2/g;
  let m;
  while ((m = re.exec(code))) {
    const clause = m[1];
    const named = /\{([\s\S]*?)\}/.exec(clause);
    if (named) {
      for (const raw of named[1].split(',')) {
        const part = raw.trim();
        if (!part) continue;
        const nm = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(part);
        if (nm && nm[1] === ident) out.push({ source: m[3], local: nm[2] || nm[1] });
      }
    }
    const def = /^\s*([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause);
    if (def && def[1] === ident) out.push({ source: m[3], local: ident });
  }
  return out;
}

function bBlankCalls(text, name) {
  const out = text.split('');
  const re = new RegExp(`(?<![.\\w$])${bEscapeRe(name)}\\s*\\(`, 'g');
  let m;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const close = bMatchPair(text, open, '(', ')');
    if (close < 0) break;
    for (let k = m.index; k <= close; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
    re.lastIndex = close + 1;
  }
  return out.join('');
}

// ---- Audio class / cue helpers ------------------------------------------

function bFindClassMethod(src, className, methodName) {
  const code = bBlankComments(src);
  const clsRe = new RegExp(`\\bclass\\s+${bEscapeRe(className)}\\b`);
  const cm = clsRe.exec(code);
  if (!cm) return null;
  const classOpen = src.indexOf('{', cm.index + cm[0].length);
  if (classOpen < 0) return null;
  const classClose = bMatchPair(src, classOpen, '{', '}');
  if (classClose < 0) return null;
  let i = classOpen + 1;
  let depth = 0;
  while (i < classClose) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < classClose && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? classClose : e + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = bSkipQuoted(src, i);
      continue;
    }
    if (c === '{') {
      depth++;
      i++;
      continue;
    }
    if (c === '}') {
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (depth === 0 && (c === '_' || c === '$' || /[A-Za-z]/.test(c))) {
      let j = i + 1;
      while (j < classClose && /[\w$]/.test(src[j])) j++;
      const word = src.slice(i, j);
      if (word === methodName) {
        const k = bSkipTrivia(src, j);
        if (src[k] === '(') {
          const parenClose = bMatchPair(src, k, '(', ')');
          if (parenClose < 0) return null;
          const b = bSkipTrivia(src, parenClose + 1);
          if (src[b] !== '{') {
            i = j;
            continue;
          }
          const bodyClose = bMatchPair(src, b, '{', '}');
          if (bodyClose < 0) return null;
          return {
            name: methodName,
            params: src.slice(k + 1, parenClose),
            body: src.slice(b + 1, bodyClose),
            source: src.slice(i, bodyClose + 1),
            start: i,
            end: bodyClose + 1,
          };
        }
      }
      i = j;
      continue;
    }
    i++;
  }
  return null;
}

function bIfGuards(body) {
  const code = bMaskCode(body);
  const guards = [];
  const re = /\bif\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    const open = m.index + m[0].length - 1;
    const close = bMatchPair(body, open, '(', ')');
    if (close < 0) continue;
    const cond = code.slice(open + 1, close);
    let k = close + 1;
    while (k < code.length && /\s/.test(code[k])) k++;
    let cons;
    if (code[k] === '{') {
      const ce = bMatchPair(body, k, '{', '}');
      cons = ce < 0 ? code.slice(k + 1) : code.slice(k + 1, ce);
    } else {
      let j = k;
      let paren = 0;
      let brace = 0;
      let bracket = 0;
      while (j < code.length) {
        const ch = code[j];
        if (ch === "'" || ch === '"' || ch === '`') {
          j = bSkipQuoted(body, j);
          continue;
        }
        if (ch === '(') paren++;
        else if (ch === ')') paren = Math.max(0, paren - 1);
        else if (ch === '{') brace++;
        else if (ch === '}') brace = Math.max(0, brace - 1);
        else if (ch === '[') bracket++;
        else if (ch === ']') bracket = Math.max(0, bracket - 1);
        else if (ch === ';' && paren === 0 && brace === 0 && bracket === 0) break;
        j++;
      }
      cons = code.slice(k, j);
    }
    guards.push({ cond, cons });
  }
  return guards;
}

// cry()/play() must early-return on !this.ctx and !this.on (order/extra conditions tolerated; split guards also accepted).
function bAudioGuardCheck(audioJs, methodName) {
  const method = bFindClassMethod(audioJs, 'Audio', methodName);
  if (!method) return { ok: false, why: `audio.js class Audio has no ${methodName}(...) method` };
  const guards = bIfGuards(method.body).filter(g => /\breturn\b/.test(g.cons));
  const hasCtx = g => /(?<![!\w$])!\s*this\s*\.\s*ctx\b/.test(g.cond);
  const hasOn = g => /(?<![!\w$])!\s*this\s*\.\s*on\b/.test(g.cond);
  const combined = guards.some(g => hasCtx(g) && hasOn(g));
  const split = guards.some(hasCtx) && guards.some(hasOn);
  if (!combined && !split) {
    const seen = bIfGuards(method.body)
      .map(g => `if (${bCollapse(g.cond)}) ${bCollapse(g.cons).slice(0, 80)}`)
      .join(' | ');
    return { ok: false, why: `${methodName}() must early-return on both !this.ctx and !this.on (together in one guard or as two returning guards); found if-guards: ${seen || 'none'}` };
  }
  return { ok: true, method };
}

function bCheckSingleMasterDestination(audioJs) {
  const masked = bMaskCode(audioJs);
  const hits = [...masked.matchAll(/\.\s*destination\b/g)];
  if (hits.length !== 1)
    return {
      ok: false,
      why: `.destination must appear exactly once in audio.js (only the master gain connects to the speakers, and every channel feeds this.master); found ${hits.length} occurrence(s)`,
    };
  const destIndex = hits[0].index;
  const connectRe = /(?<![.\w$])(?:this\s*(?:\?\.)?\.?\s*)?master\s*(?:\?\.)?\.?\s*connect\s*(?:\?\.)?\s*\(/g;
  let m;
  let inside = false;
  let callText = '';
  while ((m = connectRe.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = bMatchPair(audioJs, open, '(', ')');
    if (close < 0) continue;
    if (destIndex > open && destIndex < close) {
      inside = true;
      callText = bCollapse(audioJs.slice(m.index, close + 1));
      break;
    }
  }
  if (!inside) return { ok: false, why: `.destination appears once but not inside a master.connect(...) call; expected this.master.connect(C.destination)` };
  return { ok: true, callText };
}

function bStringLiterals(src) {
  const code = bBlankComments(src);
  const out = [];
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === "'" || c === '"') {
      const q = c;
      let j = i + 1;
      let buf = '';
      while (j < code.length && code[j] !== q) {
        if (code[j] === '\\') {
          const esc = code[j + 1];
          if (esc === 'n') buf += '\n';
          else if (esc === 't') buf += '\t';
          else if (esc === 'r') buf += '\r';
          else if (esc !== undefined) buf += esc;
          j += 2;
          continue;
        }
        if (code[j] === '\n') break;
        buf += code[j];
        j++;
      }
      out.push({ value: buf, quote: q, hasExpr: false, start: i, end: Math.min(j + 1, code.length) });
      i = Math.min(j + 1, code.length);
      continue;
    }
    if (c === '`') {
      const j = bSkipQuoted(code, i);
      const raw = code.slice(i, j);
      out.push({ value: raw.slice(1, -1), quote: '`', hasExpr: raw.includes('${'), start: i, end: j });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

function bIdentifiers(code) {
  const masked = bMaskCode(code);
  const ids = new Set();
  for (const m of masked.matchAll(/(?<![\w$])[A-Za-z_$][\w$]*/g)) ids.add(m[0]);
  return ids;
}

// Cue named as a quoted string literal, or as an unquoted key in a cue/recipe object map.
function bSourceHasCue(src, cue) {
  if (bStringLiterals(src).some(l => l.value === cue && (l.quote === "'" || l.quote === '"' || !l.hasExpr))) return true;
  return new RegExp(`[,{]\\s*${bEscapeRe(cue)}\\s*:`).test(bMaskCode(src));
}

// Reachable from play(): in play() body, or in a table/method/function referenced from play() (transitive closure).
function bAudioCueHandled(audioJs, play, cue) {
  if (bSourceHasCue(play.body, cue)) return true;
  const seen = new Set();
  const queue = [...bIdentifiers(play.body)];
  let guard = 0;
  while (queue.length && guard++ < 600) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const method = bFindClassMethod(audioJs, 'Audio', name);
    const fn = method ? method.source : bFindFunctionSource(audioJs, name);
    if (!fn) continue;
    if (bSourceHasCue(fn, cue)) return true;
    for (const id of bIdentifiers(fn)) if (!seen.has(id)) queue.push(id);
  }
  return false;
}

function bPokeioExposesAudio(main) {
  const masked = bMaskCode(main);
  const assignRe = /\bwindow\s*(?:\?\.)?\.?\s*__pokeio\s*=\s*\{/g;
  let m;
  while ((m = assignRe.exec(masked))) {
    const open = m.index + m[0].lastIndexOf('{');
    const close = bMatchPair(main, open, '{', '}');
    if (close < 0) continue;
    const entries = bParseObjectEntries(main.slice(open, close + 1));
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.spread || entry.key !== 'audio') continue;
      if (bBlankComments(entry.value).replace(/\s+/g, '') === 'audio') return true;
    }
  }
  const dot = '\\s*(?:\\?\\.|\\.)\\s*';
  const laterRe = new RegExp(`(?:\\bwindow${dot})?\\b__pokeio${dot}audio\\s*=\\s*audio\\b`);
  return laterRe.test(masked);
}

test('main.js settings default includes numeric cries: 1', () => {
  const main = bMain();
  const code = bMaskCode(main);
  const m = /\bconst\s+settings\s*=\s*\{/.exec(code);
  assert.ok(m, 'main.js must declare `const settings = { ... }` object literal');
  const open = m.index + m[0].lastIndexOf('{');
  const close = bMatchPair(main, open, '{', '}');
  assert.ok(close > open, 'main.js settings object literal must have a matching closing brace');
  const entries = bParseObjectEntries(main.slice(open, close + 1));
  assert.ok(entries, 'could not parse the top-level entries of the main.js settings object literal');
  const cries = entries.filter(e => !e.spread && e.key === 'cries');
  assert.ok(cries.length > 0, `main.js settings object literal must define a cries default; found keys: ${entries.map(e => (e.spread ? e.spread : e.key)).join(', ')}`);
  const value = bBlankComments(cries[0].value).trim();
  assert.equal(value, '1', `main.js settings.cries default must be the numeric literal 1 (so a saved value can still override it via ...saved); got cries: ${value}`);
});

test('applySettings calls audio.setMix with music, sfx and cries and syncs #setCries', () => {
  const main = bMain();
  const applySrc = bFindFunctionSource(main, 'applySettings');
  assert.ok(applySrc, 'main.js must define applySettings()');
  const applyCode = bBlankComments(applySrc);
  const applyMasked = bMaskCode(applySrc);
  const callRe = /(?<![.\w$])audio\s*(?:\?\.)?\.?\s*setMix\s*(?:\?\.)?\s*\(/g;
  const aliases = bCollectSettingsAliases(applySrc);
  const calls = [];
  let m;
  while ((m = callRe.exec(applyMasked))) {
    const open = m.index + m[0].length - 1;
    const close = bMatchPair(applySrc, open, '(', ')');
    if (close < 0) {
      calls.push({ ok: false, detail: 'unbalanced parentheses', text: bCollapse(applySrc.slice(m.index, m.index + m[0].length)) });
      continue;
    }
    const res = bCheckSetMixCall(applyCode.slice(open + 1, close), aliases);
    calls.push({ ...res, text: bCollapse(applySrc.slice(m.index, close + 1)) });
  }
  assert.ok(
    calls.length > 0,
    `applySettings() must call audio.setMix(...) with settings.music, settings.sfx and settings.cries (object literal or three positional args); no audio.setMix( call found in applySettings(): ${bCollapse(applySrc).slice(0, 260)}`,
  );
  assert.ok(
    calls.some(c => c.ok),
    `applySettings() audio.setMix(...) must receive settings.music, settings.sfx and settings.cries in music/sfx/cries order (object literal or 3 positional arguments; whitespace, comments, optional chaining and simple local aliases of settings.<channel> are tolerated); got: ${calls.map(c => `${c.text} -> ${c.detail}`).join(' | ')}`,
  );

  const toggleSrc = bFindFunctionSource(main, 'toggleSettings');
  const syncedIn = [];
  if (bHasCriesSliderSync(applySrc, main)) syncedIn.push('applySettings');
  if (toggleSrc && bHasCriesSliderSync(toggleSrc, main)) syncedIn.push('toggleSettings');
  assert.ok(
    syncedIn.length > 0,
    "main.js must sync the #setCries slider from settings.cries, e.g. $('#setCries').value = settings.cries (or a local alias of that element, or document.getElementById('setCries')); the contract prefers applySettings() so programmatic settings changes update the slider, and toggleSettings() is accepted because the existing sliders #setMusic/#setSfx are synced there; found in neither",
  );
});

test('#setCries input handler updates settings.cries and persists through applySettings/store', () => {
  const main = bMain();
  const applySrc = bFindFunctionSource(main, 'applySettings');
  assert.ok(applySrc, 'main.js must define applySettings()');
  assert.ok(bHasSettingsPersist(applySrc), "applySettings() must persist settings via store.set('settings', JSON.stringify(settings)) (single or double quotes and whitespace tolerated)");
  const handlers = bCriesHandlerCandidates(main);
  assert.ok(
    handlers.length > 0,
    "main.js must wire the #setCries input handler, e.g. $('#setCries').oninput = e => { settings.cries = +e.target.value; applySettings(); } (local element aliases and addEventListener('input', ...) are tolerated)",
  );
  const problems = [];
  let valid = false;
  for (const h of handlers) {
    const assigns = bHasCriesAssignment(h);
    const persists = bCallsApplyOrPersists(h.source, main);
    const line = main.slice(0, h.start).split('\n').length;
    if (assigns && persists) {
      valid = true;
      break;
    }
    problems.push(`line ${line}: assigns settings.cries=${assigns}, reaches applySettings/store=${persists}, handler=${bCollapse(h.source).slice(0, 220)}`);
  }
  assert.ok(
    valid,
    `the #setCries input handler must assign settings.cries = +e.target.value (Number()/parseFloat()/parseInt() and any callback parameter name are tolerated) and persist by calling applySettings() (or a helper whose body contains store.set('settings', JSON.stringify(settings))); found ${handlers.length} candidate(s): ${problems.join(' | ')}`,
  );
});

test('every audio.cry(dex(...)) call passes an evolutionStage(..., data.species) stage', t => {
  const main = bMain();
  const code = bBlankComments(main);
  const imports = bImportBindings(main, 'evolutionStage');
  const allowedSource = src => src === './sound.js' || /(?:^|\/)(?:sound|rules)\.js$/.test(src);
  const localDef = /\bfunction\s+evolutionStage\b|\b(?:const|let|var)\s+evolutionStage\s*=/.test(code);
  const allowedImports = imports.filter(i => allowedSource(i.source));
  assert.ok(
    localDef || allowedImports.length > 0,
    `main.js must make evolutionStage available: import { evolutionStage } from './sound.js' or '/shared/rules.js' (or define evolutionStage in main.js); found imports: ${imports.length ? imports.map(i => `${i.local} from '${i.source}'`).join(', ') : 'none'}, local definition: ${localDef}`,
  );
  for (const imp of allowedImports) {
    const target = imp.source.startsWith('/shared/') ? new URL('../' + imp.source.replace(/^\/+/, ''), import.meta.url) : imp.source.startsWith('.') ? new URL(imp.source, B_MAIN_URL) : null;
    assert.ok(target && fs.existsSync(target), `main.js imports evolutionStage from '${imp.source}' but ${target ? target.href : 'that path'} is missing`);
  }

  const masked = bMaskCode(main);
  const callRe = /(?<![.\w$])audio\s*(?:\?\.)?\.?\s*cry\s*(?:\?\.)?\s*\(/g;
  const allCalls = [];
  let m;
  while ((m = callRe.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = bMatchPair(masked, open, '(', ')');
    const line = main.slice(0, m.index).split('\n').length;
    if (close < 0) {
      allCalls.push({ line, text: bCollapse(main.slice(m.index, m.index + m[0].length)), argsMasked: '', dex: false, reason: 'unbalanced parentheses' });
      continue;
    }
    const argsMasked = masked.slice(open + 1, close);
    allCalls.push({ line, text: bCollapse(main.slice(m.index, close + 1)), argsMasked, dex: /(?<![.\w$])dex\s*\(/.test(argsMasked) });
  }
  const dexCalls = allCalls.filter(c => c.dex);
  const nonDexCalls = allCalls.filter(c => !c.dex);
  const describe = list => (list.length ? list.map(c => `line ${c.line}: ${c.text}`).join(' | ') : 'none');
  if (nonDexCalls.length && t && typeof t.diagnostic === 'function') t.diagnostic(`audio.cry calls without dex(...): ${describe(nonDexCalls)}`);
  assert.ok(
    dexCalls.length > 0,
    `expected at least one audio.cry(dex(...)) call in main.js; found ${allCalls.length} audio.cry call(s). Calls without dex(...): ${describe(nonDexCalls)}. All calls: ${describe(allCalls)}`,
  );
  const failures = [];
  for (const call of dexCalls) {
    if (call.reason) {
      failures.push({ ...call, why: call.reason });
      continue;
    }
    let stageOk = false;
    const outside = bBlankCalls(call.argsMasked, 'dex');
    const evRe = /(?<![.\w$])evolutionStage\s*\(/g;
    let em;
    while ((em = evRe.exec(outside))) {
      const evOpen = em.index + em[0].length - 1;
      const evClose = bMatchPair(outside, evOpen, '(', ')');
      if (evClose < 0) continue;
      if (/\bdata\s*(?:\?\.|\.)\s*species\b/.test(outside.slice(evOpen + 1, evClose))) {
        stageOk = true;
        break;
      }
    }
    if (!stageOk) {
      const helperRe = /(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g;
      let hm;
      while ((hm = helperRe.exec(outside))) {
        const name = hm[1];
        if (['dex', 'evolutionStage', 'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'new'].includes(name)) continue;
        const helper = bFindFunctionSource(main, name);
        if (!helper) continue;
        const helperCode = bMaskCode(helper);
        if (/(?<![.\w$])evolutionStage\s*\(/.test(helperCode) && /\bdata\s*(?:\?\.|\.)\s*species\b/.test(helperCode)) {
          stageOk = true;
          break;
        }
      }
    }
    if (!stageOk) failures.push({ ...call, why: 'no evolutionStage(..., data.species) stage argument (or main.js helper computing it) beyond the dex(...) argument' });
  }
  assert.equal(
    failures.length,
    0,
    `every audio.cry(dex(...)) call in main.js must pass an evolution stage computed as evolutionStage(<species>, data.species) (from ./sound.js or /shared/rules.js, or via a main.js helper whose definition calls evolutionStage(..., data.species)). Offending call(s): ${failures
      .map(f => `line ${f.line}: ${f.text} -> ${f.why}`)
      .join(' | ')}. Calls without dex(...): ${describe(nonDexCalls)}`,
  );
});

test('window.__pokeio exposes the audio engine for console tuning', () => {
  const main = bMain();
  assert.ok(
    bPokeioExposesAudio(main),
    'main.js must expose the Audio instance on window.__pokeio, e.g. window.__pokeio = { ..., audio, ... } (shorthand) or { audio: audio } or a later window.__pokeio.audio = audio assignment',
  );
});

test('audio.js keeps the mute/master persistence keys, silent guards and a single master gain destination', () => {
  assert.ok(fs.existsSync(B_AUDIO_URL), 'public/js/audio.js must exist');
  const audioJs = bAudio();
  const audioCode = bBlankComments(audioJs);

  for (const key of ['pokeio-mute', 'pokeio-volume']) {
    assert.ok(new RegExp(`(['"])${bEscapeRe(key)}\\1`).test(audioCode), `audio.js must keep the persisted localStorage key '${key}' as a string literal (MUTE_KEY / VOL_KEY constants are fine)`);
  }

  for (const methodName of ['cry', 'play']) {
    const check = bAudioGuardCheck(audioJs, methodName);
    assert.ok(check.ok, check.why);
  }

  const dest = bCheckSingleMasterDestination(audioJs);
  assert.ok(dest.ok, dest.why);
});

test('audio.js defines setMix() and the mix carries a cries category', () => {
  assert.ok(fs.existsSync(B_AUDIO_URL), 'public/js/audio.js must exist');
  const audioJs = bAudio();
  const audioCode = bBlankComments(audioJs);

  const setMix = bFindClassMethod(audioJs, 'Audio', 'setMix');
  assert.ok(setMix, 'audio.js class Audio must define a setMix(...) method (main.js calls audio.setMix(...) with music, sfx and cries)');
  const setMixParams = bBlankComments(setMix.params).trim();
  const setMixBody = bBlankComments(setMix.body);
  assert.ok(setMixParams.length > 0, `audio.js Audio.setMix(...) must accept arguments (positional music/sfx/cries or a mix object), got setMix() with no parameters`);
  assert.ok(
    /(?<![\w$])this\s*(?:\?\.)?\.?\s*(?:mix|vol|volumes)\s*=[^=]|(?<![\w$])normalizeMix\s*\(/.test(setMixBody),
    `audio.js Audio.setMix(...) must store or merge the mix on the instance (this.mix = ... / this.vol = ... / normalizeMix(...)); got: ${bCollapse(setMix.source).slice(0, 240)}`,
  );

  const soundExists = fs.existsSync(B_SOUND_URL);
  const soundCode = soundExists ? bMaskCode(fs.readFileSync(B_SOUND_URL, 'utf8')) : '';
  const audioMentionsCries = /(?<![\w$])cries\b/.test(bMaskCode(audioJs));
  const audioImportsSoundMix = /from\s*['"]\.\/sound\.js['"]/.test(audioCode) && /\b(?:MIX_DEFAULT|normalizeMix|cryVolume|channelGains)\b/.test(audioCode);
  const soundMentionsCries = /(?<![\w$])cries\b/.test(soundCode);
  assert.ok(
    audioMentionsCries || (audioImportsSoundMix && soundExists && soundMentionsCries),
    `audio.js mix must carry a 'cries' category: either audio.js itself uses a cries mix channel, or it imports the mix helpers (MIX_DEFAULT/normalizeMix/cryVolume/channelGains) from ./sound.js and sound.js defines the cries category. audio.js mentions cries=${audioMentionsCries}, imports sound mix helpers=${audioImportsSoundMix}, sound.js exists=${soundExists}, sound.js mentions cries=${soundMentionsCries}`,
  );
});

test('audio.js Audio.play() handles the new G2 cues resist, throw, shake, caught and breakout', () => {
  assert.ok(fs.existsSync(B_AUDIO_URL), 'public/js/audio.js must exist');
  const audioJs = bAudio();
  const play = bFindClassMethod(audioJs, 'Audio', 'play');
  assert.ok(play, 'audio.js class Audio must define play(...)');
  const newCues = ['resist', 'throw', 'shake', 'caught', 'breakout'];
  const missingCues = newCues.filter(cue => !bSourceHasCue(audioJs, cue));
  assert.equal(missingCues.length, 0, `audio.js must name the new G2 cues ${newCues.join(', ')} as quoted string literals (or as object keys in a cue/recipe map); missing: ${missingCues.join(', ')}`);
  const unreachable = newCues.filter(cue => !bAudioCueHandled(audioJs, play, cue));
  assert.equal(
    unreachable.length,
    0,
    `Audio.play() must handle the new G2 cues ${newCues.join(', ')} directly in play() or through a cue table/method/function it references; not reachable from play(): ${unreachable.join(', ')}`,
  );
});

/* ------------------------------------------------------------------ */
/* sound.js pure-module guard (G2 sound design pass)                   */
/* ------------------------------------------------------------------ */

const SOUND_JS = path.join(ROOT, 'public/js/sound.js');
const SOUND_REL = 'public/js/sound.js';

const soundEscapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Browser/DOM globals and APIs the pure sound helper module must never touch. `fetch` and
// `performance` are included on purpose: sound.js only holds deterministic tables and maths, so
// neither network access nor timing belongs there. Drop them from this list if a future design
// gives the module a legitimate use for either.
const SOUND_FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'AudioContext',
  'HTMLAudioElement',
  'requestAnimationFrame',
  'fetch',
  'XMLHttpRequest',
  'alert',
  'performance',
];

// Lightweight JS lexer for the static scan. Returns two views of the source:
//   noComments - comments blanked, string/template/regex literals kept (for import + export-name scans)
//   codeOnly   - comments, strings, template text and regex literals blanked (for identifier scans;
//                template `${...}` expressions stay as code because they execute)
// It understands escapes, nested template expressions, regex-vs-division from the previous token,
// and string/comment markers hidden inside regex literals.
function scanSoundJs(src) {
  const noComments = [];
  const codeOnly = [];
  let i = 0;
  let lastSig = '';
  let lastWord = '';
  let inWord = false;

  const noteSig = ch => {
    if (/\s/.test(ch)) {
      inWord = false;
      return;
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastWord = inWord ? lastWord + ch : ch;
      inWord = true;
    } else {
      lastWord = '';
      inWord = false;
    }
    lastSig = ch;
  };
  const emitBoth = s => {
    noComments.push(s);
    codeOnly.push(s);
    for (const ch of s) noteSig(ch);
  };
  const emitBlank = (raw, keepRaw) => {
    const blanked = raw.replace(/[^\n]/g, ' ');
    noComments.push(keepRaw ? raw : blanked);
    codeOnly.push(blanked);
    lastSig = ')';
    lastWord = '';
    inWord = false;
  };
  const regexAllowed = () =>
    lastSig === '' ||
    '([{,:;=!&|?+-*%<>~^'.includes(lastSig) ||
    ['return', 'typeof', 'instanceof', 'in', 'of', 'case', 'delete', 'void', 'new', 'throw', 'else', 'do', 'yield', 'await'].includes(lastWord);

  function scanTemplate() {
    emitBlank('`', true);
    i++;
    let rawStart = i;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '`') {
        if (i > rawStart) emitBlank(src.slice(rawStart, i), true);
        emitBlank('`', true);
        i++;
        return;
      }
      if (c === '$' && src[i + 1] === '{') {
        if (i > rawStart) emitBlank(src.slice(rawStart, i), true);
        emitBoth('${');
        i += 2;
        scanCode(true);
        rawStart = i;
        continue;
      }
      i++;
    }
    if (i > rawStart) emitBlank(src.slice(rawStart, i), true);
  }

  function scanCode(stopAtBrace) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      if (stopAtBrace && c === '}') {
        emitBoth('}');
        i++;
        if (depth === 0) return;
        depth--;
        continue;
      }
      if (c === '{' && stopAtBrace) depth++;
      if (/\s/.test(c)) {
        emitBoth(c);
        i++;
        continue;
      }
      if (c === '/' && src[i + 1] === '/') {
        const start = i;
        while (i < src.length && src[i] !== '\n') i++;
        emitBlank(src.slice(start, i), false);
        continue;
      }
      if (c === '/' && src[i + 1] === '*') {
        const start = i;
        const end = src.indexOf('*/', i + 2);
        i = end < 0 ? src.length : end + 2;
        emitBlank(src.slice(start, i), false);
        continue;
      }
      if (c === "'" || c === '"') {
        const start = i;
        const quote = c;
        i++;
        while (i < src.length) {
          const d = src[i];
          if (d === '\\') {
            i += 2;
            continue;
          }
          if (d === '\n') break;
          i++;
          if (d === quote) break;
        }
        emitBlank(src.slice(start, i), true);
        continue;
      }
      if (c === '`') {
        scanTemplate();
        continue;
      }
      if (c === '/' && regexAllowed()) {
        const start = i;
        i++;
        let inClass = false;
        while (i < src.length) {
          const d = src[i];
          if (d === '\\') {
            i += 2;
            continue;
          }
          if (d === '\n') break;
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) {
            i++;
            break;
          }
          i++;
        }
        while (i < src.length && /[a-z]/i.test(src[i])) i++;
        emitBlank(src.slice(start, i), true);
        continue;
      }
      emitBoth(c);
      i++;
    }
  }

  scanCode(false);
  return { noComments: noComments.join(''), codeOnly: codeOnly.join('') };
}

function soundExportsName(noComments, name) {
  const n = soundEscapeRe(name);
  const direct = new RegExp(`\\bexport\\s+(?:const|let|var|function|class)\\s+${n}\\b`);
  const list = new RegExp(`\\bexport\\s*\\{[^}]*\\b${n}\\b[^}]*\\}`);
  return direct.test(noComments) || list.test(noComments);
}

function soundImportSpecifiers(noComments) {
  const specs = [];
  const patterns = [
    /^[ \t]*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm, // import x from '...' / import '...'
    /^[ \t]*export\s+[^'"]*?\s+from\s+['"]([^'"]+)['"]/gm, // export { x } from '...'
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // dynamic import('...')
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, // CommonJS require('...')
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(noComments))) specs.push(m[1]);
  }
  return specs;
}

function readSoundSource() {
  assert.ok(fs.existsSync(SOUND_JS), `${SOUND_REL} missing - G2 sound design helpers must live in a pure module, not inside the browser audio engine`);
  return fs.readFileSync(SOUND_JS, 'utf8');
}

let soundModulePromise = null;
async function loadSound() {
  assert.ok(fs.existsSync(SOUND_JS), `${SOUND_REL} missing - G2 sound design helpers must live in a pure module, not inside the browser audio engine`);
  if (!soundModulePromise) {
    try {
      soundModulePromise = await import(pathToFileURL(SOUND_JS).href);
    } catch (err) {
      assert.fail(`${SOUND_REL} must import cleanly under Node with no DOM globals: ${err?.message ?? err}`);
    }
  }
  const mod = await soundModulePromise;
  assert.ok(mod && typeof mod === 'object', `${SOUND_REL} must import as an ES module object`);
  return mod;
}

// Tolerant number extraction for stage tables: [0.85, 1, 1.2], { 0: ..., 1: ..., 2: ... },
// { base, mid, final }, a Map/Set, or [{ stage: 0, pitch: 0.85 }, ...] (any single numeric field).
const SOUND_NUMERIC_FIELDS = ['pitch', 'rate', 'value', 'multiplier', 'mult', 'mul', 'scale', 'ratio', 'v', 'p'];
const SOUND_LABEL_FIELDS = new Set(['stage', 'name', 'label', 'id', 'key', 'tier', 'form', 'evo', 'evolution', 'level']);

function soundNumber(v) {
  if (typeof v === 'number') return v; // NaN/Infinity kept so the finiteness assertion can name them
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function soundEntryNumber(obj) {
  for (const key of SOUND_NUMERIC_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const n = soundNumber(obj[key]);
      if (n !== null) return n;
    }
  }
  const nums = Object.keys(obj)
    .filter(key => !SOUND_LABEL_FIELDS.has(key))
    .map(key => soundNumber(obj[key]))
    .filter(n => n !== null);
  return nums.length === 1 ? nums[0] : null;
}

function soundNumbers(raw, seen = new Set()) {
  if (raw === null || raw === undefined) return [];
  const scalar = soundNumber(raw);
  if (scalar !== null) return [scalar];
  if (typeof raw !== 'object' || seen.has(raw)) return [];
  seen.add(raw);
  if (raw instanceof Map) {
    const entries = [...raw.entries()];
    if (entries.every(([k]) => k !== '' && Number.isFinite(Number(k)))) entries.sort((a, b) => Number(a[0]) - Number(b[0]));
    return entries.flatMap(([, v]) => soundNumbers(v, seen));
  }
  if (raw instanceof Set) return [...raw].flatMap(v => soundNumbers(v, seen));
  if (Array.isArray(raw)) {
    return raw.flatMap(item => {
      if (item && typeof item === 'object' && !Array.isArray(item) && !(item instanceof Map) && !(item instanceof Set)) {
        const n = soundEntryNumber(item);
        if (n !== null) return [n];
      }
      return soundNumbers(item, seen);
    });
  }
  const entry = soundEntryNumber(raw);
  if (entry !== null) return [entry];
  return Object.values(raw).flatMap(v => soundNumbers(v, seen));
}

// Tolerant cue-name extraction: Array, Set, Map keys, object-map keys, or arrays of objects
// carrying a name/cue/id/key string (nested arrays/Sets are flattened).
function soundCueName(item) {
  if (typeof item === 'string') return item.trim() || null;
  if (item && typeof item === 'object') {
    for (const key of ['name', 'cue', 'id', 'key']) {
      if (typeof item[key] === 'string' && item[key].trim()) return item[key].trim();
    }
  }
  return null;
}

function soundCueNames(raw) {
  const names = new Set();
  const add = item => {
    if (typeof item === 'string') {
      const name = item.trim();
      if (name) names.add(name);
      return;
    }
    if (item instanceof Map) {
      for (const k of item.keys()) add(k);
      return;
    }
    if (item instanceof Set || Array.isArray(item)) {
      for (const entry of item) add(entry);
      return;
    }
    if (item && typeof item === 'object') {
      const labelled = soundCueName(item);
      if (labelled) {
        names.add(labelled);
        return;
      }
      for (const key of Object.keys(item)) names.add(String(key));
    }
  };
  add(raw);
  return names;
}

test('public/js/sound.js is a pure module with no browser globals or audio.js dependency', () => {
  const { noComments, codeOnly } = scanSoundJs(readSoundSource());

  const forbidden = new RegExp(`\\b(?:${SOUND_FORBIDDEN_GLOBALS.join('|')})\\b`, 'g');
  const hits = [];
  let m;
  while ((m = forbidden.exec(codeOnly))) {
    const line = codeOnly.slice(0, m.index).split('\n').length;
    hits.push(`${m[0]} (line ${line})`);
  }
  assert.equal(hits.length, 0, `${SOUND_REL} must stay a pure, DOM-free helper module; found browser/DOM globals: ${hits.join(', ')}`);

  const imported = soundImportSpecifiers(noComments);
  const audioImports = imported.filter(spec => /(?:^|\/)audio\.js(?:[?#].*)?$/i.test(spec.trim()));
  assert.equal(audioImports.length, 0, `${SOUND_REL} must not depend on the browser audio engine; found imports of: ${audioImports.join(', ')}`);
});

test('public/js/sound.js imports under Node and exposes a three-stage CRY_PITCH table', async () => {
  const mod = await loadSound();
  const { noComments } = scanSoundJs(readSoundSource());

  assert.ok(soundExportsName(noComments, 'CRY_PITCH'), `${SOUND_REL} must export CRY_PITCH (the evolution-stage cry playback-rate table)`);
  assert.ok(Object.prototype.hasOwnProperty.call(mod, 'CRY_PITCH') && mod.CRY_PITCH !== undefined, `${SOUND_REL} must export CRY_PITCH`);

  const rates = soundNumbers(mod.CRY_PITCH);
  assert.equal(rates.length, 3, `CRY_PITCH must define exactly three evolution-stage cry playback rates, got ${rates.length}: ${JSON.stringify(rates)}`);
  const nonFinite = rates.filter(v => !Number.isFinite(v));
  assert.equal(nonFinite.length, 0, `CRY_PITCH values must all be finite numbers, got: ${JSON.stringify(rates)}`);
  const outOfRange = rates.filter(v => v < 0.25 || v > 4);
  assert.equal(outOfRange.length, 0, `CRY_PITCH values must stay inside the sane playback-rate range 0.25..4 (one rate per evolution stage), got: ${JSON.stringify(rates)}`);
  assert.equal(new Set(rates).size, 3, `CRY_PITCH must give each evolution stage a distinct playback rate, got: ${JSON.stringify(rates)}`);
});

test('public/js/sound.js CUE_NAMES includes the G2 cues resist/throw/shake/caught/breakout', async () => {
  const mod = await loadSound();
  const { noComments } = scanSoundJs(readSoundSource());

  assert.ok(soundExportsName(noComments, 'CUE_NAMES'), `${SOUND_REL} must export CUE_NAMES (the cue-name table shared with audio.js)`);
  assert.ok(Object.prototype.hasOwnProperty.call(mod, 'CUE_NAMES') && mod.CUE_NAMES !== undefined, `${SOUND_REL} must export CUE_NAMES`);

  const names = soundCueNames(mod.CUE_NAMES);
  const required = ['resist', 'throw', 'shake', 'caught', 'breakout'];
  const missing = required.filter(name => !names.has(name));
  assert.equal(missing.length, 0, `CUE_NAMES is missing G2 cues: ${missing.join(', ')}; found: ${[...names].join(', ') || '(none)'}`);

  // Baseline gameplay cues that existed before G2. Advisory: drop this block if CUE_NAMES turns out
  // to list only the new cues rather than the full cue vocabulary.
  const baseline = ['hit', 'super', 'lvl'];
  const missingBaseline = baseline.filter(name => !names.has(name));
  assert.equal(missingBaseline.length, 0, `CUE_NAMES lost baseline cues: ${missingBaseline.join(', ')}; found: ${[...names].join(', ') || '(none)'}`);
});
