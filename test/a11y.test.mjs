// Accessibility, focus, reduced-motion and semantics contract for the V1 art-direction tree.
// Pure static/Node checks only: parses the stylesheet, the HTML shell and client scripts, and imports the pure token/feedback modules.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TYPE_COLORS } from '../shared/rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_CSS = path.join(ROOT, 'public/css/app.css');
const INDEX_HTML = path.join(ROOT, 'public/index.html');
const MAIN_JS = path.join(ROOT, 'public/js/main.js');
const RENDER_JS = path.join(ROOT, 'public/js/render.js');
const TOKENS_JS = path.join(ROOT, 'public/js/tokens.js');
const FEEDBACK_JS = path.join(ROOT, 'public/js/feedback.js');

const readCss = () => fs.readFileSync(APP_CSS, 'utf8');
const readHtml = () => fs.readFileSync(INDEX_HTML, 'utf8');
const readMain = () => fs.readFileSync(MAIN_JS, 'utf8');
const readRender = () => fs.readFileSync(RENDER_JS, 'utf8');

async function loadTokens() {
  assert.ok(fs.existsSync(TOKENS_JS), 'public/js/tokens.js missing — required by V1 spec §3');
  const mod = await import(pathToFileURL(TOKENS_JS).href);
  assert.ok(mod && mod.CSS_VARS && typeof mod.CSS_VARS === 'object', 'public/js/tokens.js must export CSS_VARS');
  return mod;
}

async function loadFeedback() {
  assert.ok(fs.existsSync(FEEDBACK_JS), 'public/js/feedback.js missing — required by V1 spec §7.4');
  return import(pathToFileURL(FEEDBACK_JS).href);
}

const collapse = s => String(s).replace(/\s+/g, ' ').trim();
const normToken = v =>
  String(v)
    .trim()
    .toLowerCase()
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ');
const escapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ------------------------------------------------------------------ */
/* Colour maths (pure WCAG 2.x)                                        */
/* ------------------------------------------------------------------ */

function parseRgb(color) {
  const c = collapse(color).toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) return [0, 1, 2].map(i => parseInt(m[1][i] + m[1][i], 16));
  m = /^#([0-9a-f]{6})$/.exec(c);
  if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(c);
  if (m && (m[4] === undefined || parseFloat(m[4]) === 1)) return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
  throw new Error(`unsupported colour for contrast maths: ${JSON.stringify(color)}`);
}

function colorLuminance(color) {
  const [r, g, b] = parseRgb(color).map(v => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const la = colorLuminance(a);
  const lb = colorLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/* ------------------------------------------------------------------ */
/* CSS parsing (comment/string aware brace scanner)                    */
/* ------------------------------------------------------------------ */

function stripCssComments(css) {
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
      const q = c;
      out += c;
      i++;
      while (i < css.length) {
        const d = css[i++];
        out += d;
        if (d === '\\' && i < css.length) {
          out += css[i++];
          continue;
        }
        if (d === q) break;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function skipQuoted(s, p) {
  const q = s[p];
  p++;
  while (p < s.length) {
    const c = s[p];
    if (c === '\\') {
      p += 2;
      continue;
    }
    p++;
    if (c === q) break;
  }
  return p;
}

function splitTopLevel(str, sep = ',') {
  const out = [];
  let depthP = 0;
  let depthB = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '"' || c === "'") {
      i = skipQuoted(str, i) - 1;
      continue;
    }
    if (c === '(') depthP++;
    else if (c === ')') depthP = Math.max(0, depthP - 1);
    else if (c === '[') depthB++;
    else if (c === ']') depthB = Math.max(0, depthB - 1);
    else if (c === sep && depthP === 0 && depthB === 0) {
      out.push(str.slice(start, i));
      start = i + 1;
    }
  }
  out.push(str.slice(start));
  return out.map(s => s.trim()).filter(Boolean);
}

function splitWsTopLevel(str) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '"' || c === "'") {
      const next = skipQuoted(str, i);
      cur += str.slice(i, next);
      i = next - 1;
      continue;
    }
    if (c === '(') {
      depth++;
      cur += c;
      continue;
    }
    if (c === ')') {
      depth = Math.max(0, depth - 1);
      cur += c;
      continue;
    }
    if (/\s/.test(c) && depth === 0) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
      continue;
    }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

function parseDecls(body) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'") {
      i = skipQuoted(body, i) - 1;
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
    let important = false;
    if (/!\s*important\s*$/i.test(value)) {
      important = true;
      value = value.replace(/!\s*important\s*$/i, '').trim();
    }
    decls.push({ prop, value, important });
  }
  return decls;
}

function parseCss(rawCss) {
  const src = stripCssComments(rawCss);
  const len = src.length;
  const matchBrace = openIdx => {
    let depth = 0;
    let p = openIdx;
    while (p < len) {
      const c = src[p];
      if (c === '"' || c === "'") {
        p = skipQuoted(src, p);
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return p;
      }
      p++;
    }
    return len - 1;
  };
  const parseList = (start, end, media) => {
    const out = [];
    let p = start;
    let preStart = -1;
    while (p < end) {
      const c = src[p];
      if (c === '"' || c === "'") {
        if (preStart < 0) preStart = p;
        p = skipQuoted(src, p);
        continue;
      }
      if (/\s/.test(c)) {
        p++;
        continue;
      }
      if (c === ';') {
        if (preStart >= 0) {
          const pre = collapse(src.slice(preStart, p));
          if (pre) out.push({ type: 'statement', prelude: pre, start: preStart, end: p + 1 });
        }
        preStart = -1;
        p++;
        continue;
      }
      if (c === '}') {
        preStart = -1;
        p++;
        continue;
      }
      if (c === '{') {
        const pre = collapse(src.slice(preStart < 0 ? p : preStart, p));
        const nodeStart = preStart < 0 ? p : preStart;
        const close = matchBrace(p);
        const body = src.slice(p + 1, close);
        if (pre.startsWith('@')) {
          const at = ((/^@([a-z-]+)/i.exec(pre) || [])[1] || '').toLowerCase();
          if (['media', 'supports', 'layer', 'container'].includes(at)) {
            out.push({ type: 'media', prelude: pre, start: nodeStart, end: close + 1, children: parseList(p + 1, close, at === 'media' ? pre : media) });
          } else {
            out.push({ type: 'atblock', name: at, prelude: pre, start: nodeStart, end: close + 1 });
          }
        } else {
          out.push({ type: 'rule', selector: pre, selectors: splitTopLevel(pre, ',').map(collapse).filter(Boolean), decls: parseDecls(body), media, start: nodeStart, end: close + 1 });
        }
        p = close + 1;
        preStart = -1;
        continue;
      }
      if (preStart < 0) preStart = p;
      p++;
    }
    return out;
  };
  return { src, nodes: parseList(0, len, null) };
}

function flattenRules(nodes, acc = []) {
  for (const n of nodes) {
    if (n.type === 'rule') acc.push(n);
    else if (n.type === 'media') flattenRules(n.children, acc);
  }
  return acc;
}

function ruleMap(rule) {
  const map = new Map();
  for (const d of rule.decls) map.set(d.prop, d);
  return map;
}

const isReduceMediaPrelude = prelude => /^@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/i.test(collapse(prelude || ''));
const isPhoneMedia = prelude => /\(\s*max-width\s*:\s*900px\s*\)/i.test(prelude || '');
const isCoarseMedia = prelude => /\(\s*pointer\s*:\s*coarse\s*\)/i.test(prelude || '');
const hasDataMotion = selector => /\[data-motion/i.test(selector || '');
const isReduceRule = rule => isReduceMediaPrelude(rule.media) || hasDataMotion(rule.selector);
const isReduceNode = n => (n.type === 'media' && isReduceMediaPrelude(n.prelude)) || (n.type === 'rule' && hasDataMotion(n.selector));

function rootVarsFromCss(parsed) {
  const rootRule = parsed.nodes.find(n => n.type === 'rule' && n.selector === ':root');
  const vars = {};
  if (rootRule) for (const d of rootRule.decls) if (d.prop.startsWith('--')) vars[d.prop] = d.value;
  return vars;
}

function resolveVars(value, vars, depth = 0) {
  if (depth > 8 || typeof value !== 'string') return value;
  let out = '';
  let i = 0;
  while (i < value.length) {
    const idx = value.indexOf('var(', i);
    if (idx < 0) {
      out += value.slice(i);
      break;
    }
    out += value.slice(i, idx);
    let j = idx + 4;
    let dep = 1;
    while (j < value.length && dep > 0) {
      if (value[j] === '(') dep++;
      else if (value[j] === ')') dep--;
      j++;
    }
    const inner = value.slice(idx + 4, j - 1);
    const comma = inner.indexOf(',');
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma < 0 ? null : inner.slice(comma + 1).trim();
    let rep = vars[name];
    if (rep === undefined) rep = fallback;
    out += rep === undefined || rep === null ? value.slice(idx, j) : resolveVars(rep, vars, depth + 1);
    i = j;
  }
  return out.trim();
}

function resolveLengthPx(value, vars) {
  const v = resolveVars(String(value), vars).trim().toLowerCase();
  if (v === '0') return 0;
  const m = /^(-?(?:\d+\.?\d*|\.\d+))px$/.exec(v);
  return m ? parseFloat(m[1]) : NaN;
}

const isTimeToken = tok => /^-?(?:\d+\.?\d*|\.\d+)(?:ms|s)$/i.test(tok);

function resolveTimeMs(value, vars) {
  const v = resolveVars(String(value), vars).trim().toLowerCase();
  if (v === '0') return 0;
  const m = /^(-?(?:\d+\.?\d*|\.\d+))(ms|s)$/.exec(v);
  if (!m) return NaN;
  return parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1);
}

/* ------------------------------------------------------------------ */
/* Focus selector coverage                                             */
/* ------------------------------------------------------------------ */

function selectorCoverageTokens(part) {
  const idx = part.indexOf(':focus-visible');
  if (idx < 0) return null;
  const head = part.slice(0, idx).trim();
  const tail = part.slice(idx + ':focus-visible'.length).trim();
  if ((head === '' || head === '*') && tail === '') return ['*'];
  const tokens = [];
  const re = /:(?:is|where)\(/gi;
  let m;
  while ((m = re.exec(head))) {
    let depth = 0;
    let j = m.index + m[0].length - 1;
    for (; j < head.length; j++) {
      if (head[j] === '(') depth++;
      else if (head[j] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (j > m.index) {
      tokens.push(...splitTopLevel(head.slice(m.index + m[0].length, j), ','));
      re.lastIndex = j + 1;
    }
  }
  return tokens;
}

function focusRuleCoversAll(selector) {
  const parts = splitTopLevel(selector, ',');
  const covered = new Set();
  let bare = false;
  for (const part of parts) {
    if (!part.includes(':focus-visible')) continue;
    const toks = selectorCoverageTokens(part);
    if (!toks) continue;
    for (const rawTok of toks) {
      const tok = collapse(rawTok);
      if (tok === '*') {
        bare = true;
        continue;
      }
      if (/^button(?![a-z0-9_-])/i.test(tok)) covered.add('button');
      if (/^a(?:$|[\[:.#])/.test(tok)) covered.add('a');
      if (/^input(?![a-z0-9_-])/i.test(tok)) covered.add('input');
      if (/^select(?![a-z0-9_-])/i.test(tok)) covered.add('select');
      if (/^textarea(?![a-z0-9_-])/i.test(tok)) covered.add('textarea');
      if (/^\[tabindex\b/i.test(tok)) covered.add('tabindex');
    }
  }
  return bare || ['button', 'a', 'input', 'select', 'textarea', 'tabindex'].every(k => covered.has(k));
}

/* ------------------------------------------------------------------ */
/* Motion scope helpers                                                */
/* ------------------------------------------------------------------ */

function scopeTargets(part) {
  let m = /^html:not\(\[data-motion\]\)\s*(.+)$/i.exec(part);
  if (m) return { kind: 'fallback', target: collapse(m[1]) };
  m = /^(?::root|html)?\[data-motion\s*=\s*(?:'reduce'|"reduce"|reduce)\s*\]\s*(.+)$/i.exec(part);
  if (m) return { kind: 'reduce', target: collapse(m[1]) };
  return null;
}

function expandTargets(target) {
  const m = /^:(?:is|where)\(/i.exec(target);
  if (!m) return [target];
  let depth = 0;
  let close = -1;
  for (let i = m[0].length - 1; i < target.length; i++) {
    if (target[i] === '(') depth++;
    else if (target[i] === ')') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) return [target];
  const inner = target.slice(m[0].length, close);
  const suffix = target.slice(close + 1).trim();
  return splitTopLevel(inner, ',').map(p => (suffix ? p + suffix : p));
}

function scopeEntries(rules, kind) {
  const entries = [];
  for (const r of rules) {
    const map = ruleMap(r);
    for (const part of r.selectors) {
      const st = scopeTargets(part);
      if (!st || st.kind !== kind) continue;
      for (const target of expandTargets(st.target)) entries.push({ target, rule: r, map });
    }
  }
  return entries;
}

const isNoneImportant = decl => !!(decl && decl.important && /^none$/i.test(collapse(decl.value)));

function checkScopeNeutralises(entries, vars, all, label) {
  const universal = entries.filter(e => e.target === '*');
  assert.ok(universal.length > 0, `${label}: must contain a rule for the universal selector (*) that disables transitions and animations`);
  const transOk = universal.some(e => {
    const td = e.map.get('transition-duration');
    if (td && td.important && resolveTimeMs(td.value, vars) <= 0.01 + 1e-9) return true;
    return isNoneImportant(e.map.get('transition'));
  });
  assert.ok(transOk, `${label}: universal selector must set transition-duration: 0.01ms !important or transition: none !important`);
  const animOk = universal.some(e => {
    const ad = e.map.get('animation-duration');
    if (ad && ad.important && resolveTimeMs(ad.value, vars) <= 0.01 + 1e-9) return true;
    return isNoneImportant(e.map.get('animation'));
  });
  assert.ok(animOk, `${label}: universal selector must set animation-duration: 0.01ms !important or animation: none !important`);
  const btnActiveOk = entries.some(e => /:active\b/.test(e.target) && /(?:\.btn\b|\.move\b|\.up\b|(?:^|[\s>])button\b)/.test(e.target) && isNoneImportant(e.map.get('transform')));
  assert.ok(btnActiveOk, `${label}: active buttons (.btn:active etc.) must set transform: none !important`);
  for (const target of ['#areaSign', '.bar i', '#feed div']) {
    const ok = entries.some(e => e.target === target && isNoneImportant(e.map.get('transition')));
    assert.ok(ok, `${label}: "${target}" must set transition: none !important`);
  }
  const transformActives = new Set();
  for (const r of all) {
    if (isReduceRule(r)) continue;
    if (!/:active\b/.test(r.selector)) continue;
    if (!r.decls.some(d => d.prop === 'transform' && !/^none$/i.test(collapse(d.value)))) continue;
    for (const s of r.selectors) if (/:active\b/.test(s)) transformActives.add(s);
  }
  for (const shape of transformActives) {
    const toks = shape.match(/\.(?:btn|move|up)\b/g) || [];
    const ok = entries.some(e => {
      if (!/:active\b/.test(e.target) || !isNoneImportant(e.map.get('transform'))) return false;
      if (e.target === shape) return true;
      if (toks.some(tok => new RegExp(escapeRe(tok) + ':active\\b').test(e.target))) return true;
      return toks.includes('.btn') && /(?:^|[\s>])button:active\b/.test(e.target);
    });
    assert.ok(ok, `${label}: "${shape}" transforms on press and must be neutralised with transform: none !important`);
  }
}

function allowedTransitionProps(part) {
  const p = collapse(part);
  const out = [];
  if (/\.(?:bar|exp)\b|#hpFill\b|#expFill\b/.test(p)) out.push({ prop: 'width', maxMs: 200 });
  if (/#feed\b/.test(p)) out.push({ prop: 'opacity', maxMs: 600 });
  if (/#areaSign\b/.test(p)) out.push({ prop: 'transform', maxMs: 400 });
  if (/\.(?:btn|move|up)\b/.test(p)) out.push({ prop: 'transform', maxMs: 100 }, { prop: 'box-shadow', maxMs: 100 });
  return out;
}

function parseTransitionItem(item, vars) {
  const raw = collapse(item);
  if (/^(?:none|inherit|initial|unset|revert)$/i.test(raw)) return { keyword: true };
  const toks = splitWsTopLevel(raw);
  let property = null;
  let durationToken = null;
  for (const tok of toks) {
    const resolved = collapse(resolveVars(tok, vars));
    if (isTimeToken(resolved) || isTimeToken(tok)) {
      if (durationToken === null) durationToken = tok;
      continue;
    }
    if (/^(?:linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end)$/i.test(resolved) || /^(?:cubic-bezier|steps|linear)\(/i.test(resolved)) continue;
    if (/^var\(/i.test(tok)) continue;
    if (property === null) {
      property = tok.toLowerCase();
      continue;
    }
  }
  return { keyword: false, property, durationToken };
}

/* ------------------------------------------------------------------ */
/* JS source helpers                                                   */
/* ------------------------------------------------------------------ */

function skipJsQuoted(src, i) {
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
          i = skipJsQuoted(src, i);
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

function stripJsComments(src) {
  let out = '';
  let i = 0;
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
      const j = skipJsQuoted(src, i);
      out += src.slice(i, j);
      i = j;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function findMatchingBrace(src, openIdx) {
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
      i = skipJsQuoted(src, i);
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function findFunctionSource(src, name) {
  const re = new RegExp(`(?:function\\s+${escapeRe(name)}\\b|(?:const|let|var)\\s+${escapeRe(name)}\\s*=)`);
  const m = re.exec(src);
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
      i = skipJsQuoted(src, i);
      continue;
    }
    if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (c === '[') bracket++;
    else if (c === ']') bracket = Math.max(0, bracket - 1);
    else if (c === '{' && paren === 0 && bracket === 0) {
      const close = findMatchingBrace(src, i);
      return close < 0 ? src.slice(m.index) : src.slice(m.index, close + 1);
    } else if (c === ';' && paren === 0 && bracket === 0) {
      return src.slice(m.index, i + 1);
    }
    i++;
  }
  return src.slice(m.index);
}

function extractStringLiterals(src) {
  const out = [];
  let i = 0;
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
    if (c === "'" || c === '"') {
      const q = c;
      let j = i + 1;
      let buf = '';
      while (j < src.length && src[j] !== q) {
        if (src[j] === '\\') {
          buf += src[j + 1] ?? '';
          j += 2;
          continue;
        }
        if (src[j] === '\n') break;
        buf += src[j];
        j++;
      }
      out.push(buf);
      i = j + 1;
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let buf = '';
      while (j < src.length) {
        const ch = src[j];
        if (ch === '\\') {
          buf += src[j + 1] ?? '';
          j += 2;
          continue;
        }
        if (ch === '$' && src[j + 1] === '{') {
          out.push(buf);
          buf = '';
          j += 2;
          let depth = 1;
          const e0 = j;
          while (j < src.length && depth > 0) {
            const d = src[j];
            if (d === "'" || d === '"') {
              j = skipJsQuoted(src, j);
              continue;
            }
            if (d === '`') {
              j = skipJsQuoted(src, j);
              continue;
            }
            if (d === '/' && src[j + 1] === '/') {
              while (j < src.length && src[j] !== '\n') j++;
              continue;
            }
            if (d === '/' && src[j + 1] === '*') {
              const e = src.indexOf('*/', j + 2);
              j = e < 0 ? src.length : e + 2;
              continue;
            }
            if (d === '{') depth++;
            else if (d === '}') {
              depth--;
              if (depth === 0) break;
            }
            j++;
          }
          out.push(...extractStringLiterals(src.slice(e0, j)));
          j++;
          continue;
        }
        if (ch === '`') {
          j++;
          break;
        }
        buf += ch;
        j++;
      }
      out.push(buf);
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

function countMainColourLiterals(main) {
  const hits = [];
  for (const lit of extractStringLiterals(main)) {
    for (const m of lit.matchAll(/(^|[^0-9a-zA-Z_-])(#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3}(?:[0-9a-fA-F]{2})?)?)(?![0-9a-zA-Z_-])/g)) hits.push(m[2]);
    for (const m of lit.matchAll(/(?:rgba?|hsla?)\([^)]*\)/gi)) hits.push(m[0]);
  }
  return hits;
}

/* ------------------------------------------------------------------ */
/* HTML helpers                                                        */
/* ------------------------------------------------------------------ */

function parseOpenTags(html) {
  const tags = [];
  const re = /<([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let m;
  while ((m = re.exec(html))) tags.push({ name: m[1].toLowerCase(), attrs: m[2], index: m.index, end: m.index + m[0].length, raw: m[0] });
  return tags;
}

function getAttr(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${escapeRe(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = re.exec(attrs);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? '';
}

function hasAttr(attrs, name) {
  return new RegExp(`(?:^|\\s)${escapeRe(name)}(?=[\\s=/>]|$)`, 'i').test(attrs);
}

function findTagById(html, id) {
  return parseOpenTags(html).find(t => getAttr(t.attrs, 'id') === id) || null;
}

function idExistsIn(id, html, js) {
  const esc = escapeRe(id);
  if (new RegExp(`(?:^|[\\s<])id\\s*=\\s*(?:"${esc}"|'${esc}')`).test(html)) return true;
  if (new RegExp(`(?:\\.id\\s*=\\s*|['"]id['"]\\s*,\\s*)['"\`]${esc}['"\`]`).test(js)) return true;
  return new RegExp(`\\bid\\s*:\\s*['"\`]${esc}['"\`]`).test(js);
}

/* ================================================================== */
/* A. Focus-visible rule                                               */
/* ================================================================== */

test('focus-visible rule covers every focusable and is appended after the phone layout block', () => {
  const parsed = parseCss(readCss());
  const all = flattenRules(parsed.nodes);
  const focusRules = all.filter(r => r.selector.includes(':focus-visible'));
  assert.ok(focusRules.length > 0, 'public/css/app.css must contain a :focus-visible rule appended after all layout blocks');
  const covering = focusRules.filter(r => focusRuleCoversAll(r.selector));
  assert.ok(covering.length > 0, `no :focus-visible rule covers button, a, input, select, textarea and [tabindex]; found selectors: ${focusRules.map(r => r.selector).join(' | ')}`);
  const phoneBlocks = parsed.nodes.filter(n => n.type === 'media' && isPhoneMedia(n.prelude) && !isReduceMediaPrelude(n.prelude));
  assert.ok(phoneBlocks.length > 0, 'app.css must keep the @media (max-width: 900px) phone layout block');
  const lastPhoneEnd = Math.max(...phoneBlocks.map(n => n.end));
  const focusTop = parsed.nodes.filter(n => n.type === 'rule' && n.selector.includes(':focus-visible'));
  assert.ok(focusTop.length > 0, 'the :focus-visible rule must be a top-level rule in app.css');
  const offending = focusTop.filter(n => n.start <= lastPhoneEnd);
  assert.equal(
    offending.length,
    0,
    `the :focus-visible rule must start after the last @media (max-width: 900px) phone block (phone ends at ${lastPhoneEnd}; found at ${offending.map(n => n.start).join(', ')})`,
  );
  const lastFocusEnd = Math.max(...focusTop.map(n => n.end));
  const after = parsed.nodes.filter(n => n.start >= lastFocusEnd);
  const bad = after.filter(n => !isReduceNode(n));
  assert.equal(bad.length, 0, `every top-level block after the focus rule must be a reduced-motion block; found: ${bad.map(n => n.prelude || n.selector).join(' | ')}`);
});

test('focus-visible ring uses a 2px solid gold outline, offset and inner ink ring with lip shadow', async () => {
  const tokens = await loadTokens();
  const parsed = parseCss(readCss());
  const vars = { ...tokens.CSS_VARS, ...rootVarsFromCss(parsed) };
  const covering = flattenRules(parsed.nodes).filter(r => r.selector.includes(':focus-visible') && focusRuleCoversAll(r.selector));
  assert.ok(covering.length > 0, 'no :focus-visible rule covering all focusables was found in app.css');
  const rule = covering.find(r => r.decls.some(d => d.prop === 'outline') && r.decls.some(d => d.prop === 'box-shadow')) || covering[0];
  const map = ruleMap(rule);

  const outline = map.get('outline');
  assert.ok(outline, `:focus-visible rule "${rule.selector}" must declare outline: 2px solid var(--pk-focus)`);
  assert.match(outline.value, /var\(\s*--pk-focus\b/, `:focus-visible outline must reference var(--pk-focus); got "${outline.value}"`);
  const outlineTokens = splitWsTopLevel(outline.value);
  assert.ok(
    outlineTokens.some(t => /^solid$/i.test(t)),
    `:focus-visible outline style must be solid; got "${outline.value}"`,
  );
  const widths = outlineTokens.map(t => resolveLengthPx(t, vars)).filter(n => Number.isFinite(n));
  assert.ok(widths.length > 0, `:focus-visible outline must declare an explicit width of at least 2px; got "${outline.value}"`);
  assert.ok(Math.min(...widths) >= 2 - 1e-9, `:focus-visible outline width must be >= 2px; got "${outline.value}"`);

  const offset = map.get('outline-offset');
  assert.ok(offset, `:focus-visible rule "${rule.selector}" must declare outline-offset >= 2px`);
  const offsetPx = resolveLengthPx(offset.value, vars);
  assert.ok(Number.isFinite(offsetPx) && offsetPx >= 2 - 1e-9, `:focus-visible outline-offset must resolve to >= 2px (2px or var(--pk-bw-2)); got "${offset.value}" -> ${offsetPx}`);

  const shadow = map.get('box-shadow');
  assert.ok(shadow, `:focus-visible rule "${rule.selector}" must declare box-shadow with an inner ink ring and var(--pk-shadow-lip)`);
  const layers = splitTopLevel(shadow.value, ',');
  const ring = layers.find(layer => {
    if (!/var\(\s*--pk-ink\b/.test(layer)) return false;
    const toks = splitWsTopLevel(layer).filter(t => !/^inset$/i.test(t));
    if (toks.length < 5) return false;
    const nums = toks.slice(0, 4).map(t => resolveLengthPx(t, vars));
    return nums.every(Number.isFinite) && nums[0] === 0 && nums[1] === 0 && nums[2] === 0 && nums[3] >= 2 - 1e-9;
  });
  assert.ok(ring, `:focus-visible box-shadow must contain an inner ink ring "0 0 0 2px var(--pk-ink)" (or var(--pk-bw-2)); got "${shadow.value}"`);
  assert.match(shadow.value, /var\(\s*--pk-shadow-lip\b/, `:focus-visible box-shadow must include var(--pk-shadow-lip); got "${shadow.value}"`);
});

test('stylesheet never removes outlines, uses only --pk-* vars and pads scroll containers by 8px', async () => {
  const tokens = await loadTokens();
  const css = readCss();
  const stripped = stripCssComments(css);
  const parsed = parseCss(css);
  const vars = { ...tokens.CSS_VARS, ...rootVarsFromCss(parsed) };
  const all = flattenRules(parsed.nodes);

  const removals = [];
  for (const r of all) {
    for (const d of r.decls) {
      if (d.prop === 'outline' && /^(?:none|0(?:px)?)$/i.test(collapse(d.value))) removals.push(`${r.selector} { outline: ${d.value} }`);
      if (d.prop === 'outline-width' && /^0(?:px)?$/i.test(collapse(d.value))) removals.push(`${r.selector} { outline-width: ${d.value} }`);
    }
  }
  const rawOutlineRe = /\boutline\s*:\s*(?:none|0(?:px)?(?:\s+none)?)\s*(?:!important\s*)?(?:[;}]|$)/gi;
  for (const m of stripped.matchAll(rawOutlineRe)) removals.push(`raw: ${collapse(m[0])}`);
  assert.equal(removals.length, 0, `outline removal is not allowed in app.css: ${removals.slice(0, 6).join(' | ')}`);

  const varNames = [...stripped.matchAll(/var\(\s*--([a-zA-Z0-9-]+)/g)].map(m => m[1]);
  const nonPk = [...new Set(varNames.filter(n => !n.startsWith('pk-')))];
  assert.equal(nonPk.length, 0, `all var() uses in app.css must be --pk-* tokens; found: ${nonPk.map(n => '--' + n).join(', ')}`);

  const legacy = [...stripped.matchAll(/(?<![a-z0-9-])--(?:ink|line|paper|red|hud-[a-z0-9-]+)(?![a-z0-9-])/g)].map(m => m[0]);
  assert.equal(legacy.length, 0, `legacy custom properties (--ink/--line/--paper/--red/--hud-*) must be gone from app.css; found: ${[...new Set(legacy)].join(', ')}`);

  for (const target of ['.picker .grid', '#dexGrid']) {
    const sides = {};
    let sawDecl = false;
    for (const r of all) {
      if (isReduceRule(r)) continue;
      if (!r.selectors.some(s => collapse(s) === target)) continue;
      for (const d of r.decls) {
        const setSide = (side, raw) => {
          sawDecl = true;
          sides[side] = resolveLengthPx(raw, vars);
        };
        if (d.prop === 'padding') {
          sawDecl = true;
          const parts = splitWsTopLevel(d.value).map(t => resolveLengthPx(t, vars));
          if (!parts.length || parts.length > 4 || parts.some(n => !Number.isFinite(n))) {
            sides.unresolved = d.value;
            continue;
          }
          let t, rr, b, l;
          if (parts.length === 1) [t, rr, b, l] = [parts[0], parts[0], parts[0], parts[0]];
          else if (parts.length === 2) [t, rr, b, l] = [parts[0], parts[1], parts[0], parts[1]];
          else if (parts.length === 3) [t, rr, b, l] = [parts[0], parts[1], parts[2], parts[1]];
          else [t, rr, b, l] = parts;
          Object.assign(sides, { top: t, right: rr, bottom: b, left: l });
        } else if (d.prop === 'padding-top') setSide('top', d.value);
        else if (d.prop === 'padding-right') setSide('right', d.value);
        else if (d.prop === 'padding-bottom') setSide('bottom', d.value);
        else if (d.prop === 'padding-left') setSide('left', d.value);
      }
    }
    assert.ok(sawDecl, `scroll container "${target}" must declare padding of at least 8px so the focus ring is not clipped`);
    assert.equal(sides.unresolved, undefined, `scroll container "${target}" padding must resolve through --pk-* tokens; got "${sides.unresolved}"`);
    const bad = ['top', 'right', 'bottom', 'left'].filter(side => !(Number.isFinite(sides[side]) && sides[side] >= 8 - 1e-9));
    assert.equal(bad.length, 0, `scroll container "${target}" needs padding >= 8px on every side; got ${JSON.stringify(sides)}`);
  }
});

/* ================================================================== */
/* B. Reduced-motion CSS                                               */
/* ================================================================== */

test('@media (prefers-reduced-motion: reduce) neutralises motion for html:not([data-motion])', async () => {
  const tokens = await loadTokens();
  const parsed = parseCss(readCss());
  const vars = { ...tokens.CSS_VARS, ...rootVarsFromCss(parsed) };
  const all = flattenRules(parsed.nodes);
  const mediaNodes = parsed.nodes.filter(n => n.type === 'media' && isReduceMediaPrelude(n.prelude));
  assert.ok(mediaNodes.length > 0, 'public/css/app.css must contain an @media (prefers-reduced-motion: reduce) block');
  const mediaRules = all.filter(r => isReduceMediaPrelude(r.media));
  assert.ok(mediaRules.length > 0, '@media (prefers-reduced-motion: reduce) must contain neutralising rules');
  const unscoped = [];
  for (const r of mediaRules) for (const part of r.selectors) if (!/^html:not\(\[data-motion\]\)/.test(part)) unscoped.push(part);
  assert.equal(unscoped.length, 0, `selectors inside @media (prefers-reduced-motion: reduce) must be restricted to html:not([data-motion]); found: ${unscoped.join(' | ')}`);
  checkScopeNeutralises(scopeEntries(mediaRules, 'fallback'), vars, all, '@media (prefers-reduced-motion: reduce)');
});

test(':root[data-motion="reduce"] blocks neutralise motion and the last top-level block is a reduce block', async () => {
  const tokens = await loadTokens();
  const parsed = parseCss(readCss());
  const vars = { ...tokens.CSS_VARS, ...rootVarsFromCss(parsed) };
  const all = flattenRules(parsed.nodes);
  const scoped = all.filter(r => r.selectors.some(s => scopeTargets(s)?.kind === 'reduce'));
  assert.ok(scoped.length > 0, 'app.css must contain :root[data-motion="reduce"] (or html[data-motion="reduce"]) blocks');
  checkScopeNeutralises(scopeEntries(scoped, 'reduce'), vars, all, ':root[data-motion="reduce"]');
  const top = parsed.nodes.filter(n => n.type === 'rule' || n.type === 'media' || n.type === 'atblock');
  assert.ok(top.length > 0, 'app.css must not be empty');
  const last = top[top.length - 1];
  assert.ok(
    isReduceNode(last),
    `the last top-level block in app.css must be a reduced-motion block (@media (prefers-reduced-motion: reduce) or a [data-motion] selector); found: ${last.prelude || last.selector}`,
  );
});

test('transitions outside reduced-motion blocks stay within the allow-list and no keyframes or animations exist', async () => {
  const tokens = await loadTokens();
  const parsed = parseCss(readCss());
  const vars = { ...tokens.CSS_VARS, ...rootVarsFromCss(parsed) };
  const stripped = parsed.src;
  assert.equal((stripped.match(/@(?:-webkit-)?keyframes\b/gi) || []).length, 0, 'app.css must not define any @keyframes');
  const all = flattenRules(parsed.nodes);
  const nonReduce = all.filter(r => !isReduceRule(r));
  const problems = [];
  for (const r of nonReduce) {
    const map = ruleMap(r);
    for (const d of r.decls) {
      if (d.prop === 'animation' || d.prop === 'animation-name') {
        problems.push(`${r.selector} { ${d.prop}: ${d.value} } (animation outside reduce blocks)`);
        continue;
      }
      if (d.prop === 'transition') {
        const val = collapse(d.value);
        if (/^(?:none|inherit|initial|unset|revert)$/i.test(val)) continue;
        const items = splitTopLevel(val, ',').map(item => parseTransitionItem(item, vars));
        for (const part of r.selectors) {
          for (const item of items) {
            if (item.keyword) continue;
            const prop = item.property || 'all';
            if (item.property === null) {
              problems.push(`${r.selector} { transition: ${val} } (unguarded motion: no property specified means all)`);
              continue;
            }
            if (prop === 'all') {
              problems.push(`${r.selector} { transition: ${val} } (unguarded motion: transition: all)`);
              continue;
            }
            const dur = item.durationToken === null ? 0 : resolveTimeMs(item.durationToken, vars);
            if (!Number.isFinite(dur)) {
              problems.push(`${r.selector} { transition: ${val} } (unguarded motion: unresolved duration "${item.durationToken}")`);
              continue;
            }
            const allowed = allowedTransitionProps(part);
            if (!allowed.some(a => a.prop === prop && dur <= a.maxMs + 1e-9)) {
              problems.push(`${r.selector} { transition: ${val} } (unguarded motion: ${prop} ${dur}ms is not allowed on "${part}")`);
            }
          }
        }
      } else if (d.prop === 'transition-duration') {
        const vals = splitTopLevel(collapse(d.value), ',');
        const propDecl = map.get('transition-property');
        const declaredProps = propDecl ? splitTopLevel(propDecl.value, ',').map(s => s.trim().toLowerCase()) : null;
        for (const part of r.selectors) {
          const allowed = allowedTransitionProps(part);
          for (const v of vals) {
            const dur = resolveTimeMs(v, vars);
            if (!Number.isFinite(dur)) {
              problems.push(`${r.selector} { transition-duration: ${d.value} } (unguarded motion: unresolved duration)`);
              continue;
            }
            if (!allowed.length) {
              problems.push(`${r.selector} { transition-duration: ${d.value} } (unguarded motion: transitions are not allowed on "${part}")`);
              continue;
            }
            if (declaredProps) {
              for (const p of declaredProps) {
                if (p === 'all' || !allowed.some(a => a.prop === p && dur <= a.maxMs + 1e-9)) {
                  problems.push(`${r.selector} { transition-duration: ${d.value}; transition-property: ${propDecl.value} } (unguarded motion)`);
                }
              }
            } else if (!allowed.some(a => dur <= a.maxMs + 1e-9)) {
              problems.push(`${r.selector} { transition-duration: ${d.value} } (unguarded motion: ${dur}ms exceeds ${Math.max(...allowed.map(a => a.maxMs))}ms for this selector)`);
            }
          }
        }
      } else if (d.prop === 'transition-property') {
        const props = splitTopLevel(collapse(d.value), ',').map(s => s.trim().toLowerCase());
        if (props.includes('all')) problems.push(`${r.selector} { transition-property: ${d.value} } (unguarded motion)`);
      }
    }
  }
  assert.equal(problems.length, 0, `unguarded motion in public/css/app.css: ${problems.slice(0, 8).join(' | ')}`);
});

/* ================================================================== */
/* C. Tokens, contrast and focus coverage                              */
/* ================================================================== */

const REQUIRED_TOKENS = {
  '--pk-dur-fast': '100ms',
  '--pk-dur-press': '80ms',
  '--pk-dur-bar': '150ms',
  '--pk-dur-feed': '500ms',
  '--pk-dur-sign': '350ms',
  '--pk-ease-out': 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  '--pk-ease-step': 'steps(2, end)',
  '--pk-focus': '#f8d030',
  '--pk-ink': '#2b2338',
  '--pk-bw-2': '2px',
  '--pk-shadow-lip': '2px 3px 0 #2b2338',
};

test('tokens expose the canonical motion, focus and geometry values and the :root block matches them', async () => {
  const tokens = await loadTokens();
  for (const [key, expected] of Object.entries(REQUIRED_TOKENS)) {
    assert.ok(key in tokens.CSS_VARS, `tokens.CSS_VARS["${key}"] missing — expected "${expected}"`);
    assert.equal(normToken(tokens.CSS_VARS[key]), normToken(expected), `tokens.CSS_VARS["${key}"] must be "${expected}"; got "${tokens.CSS_VARS[key]}"`);
  }
  const parsed = parseCss(readCss());
  const roots = parsed.nodes.filter(n => n.type === 'rule' && n.selector === ':root');
  assert.equal(roots.length, 1, `app.css must contain exactly one plain :root block; found ${roots.length}`);
  const rootRule = roots[0];
  const rootCustom = rootRule.decls.filter(d => d.prop.startsWith('--'));
  const rootVars = {};
  for (const d of rootRule.decls) if (d.prop.startsWith('--pk-')) rootVars[d.prop] = d.value;
  for (const [key, expected] of Object.entries(REQUIRED_TOKENS)) {
    assert.ok(key in tokens.CSS_VARS, `tokens.CSS_VARS["${key}"] missing`);
    assert.ok(key in rootVars, `app.css :root must define ${key}`);
    assert.equal(normToken(rootVars[key]), normToken(tokens.CSS_VARS[key]), `app.css :root ${key} must equal tokens.CSS_VARS["${key}"] ("${tokens.CSS_VARS[key]}"); got "${rootVars[key]}"`);
    assert.equal(normToken(tokens.CSS_VARS[key]), normToken(expected), `tokens.CSS_VARS["${key}"] must be "${expected}"`);
  }
  assert.equal(rootCustom.length, 81, `app.css :root must define exactly 81 custom properties; found ${rootCustom.length}`);
  assert.equal(Object.keys(rootVars).length, 81, `app.css :root must define exactly 81 --pk-* tokens; found ${Object.keys(rootVars).length}`);
  const nonPkRoot = rootCustom.filter(d => !d.prop.startsWith('--pk-')).map(d => d.prop);
  assert.equal(nonPkRoot.length, 0, `app.css :root must not define non --pk-* variables; found: ${nonPkRoot.join(', ')}`);
  assert.deepEqual(Object.keys(tokens.CSS_VARS).sort(), Object.keys(rootVars).sort(), 'app.css :root keys must equal tokens.CSS_VARS keys');

  assert.ok(tokens.MOTION && typeof tokens.MOTION === 'object' && !Array.isArray(tokens.MOTION), 'tokens.js must export MOTION as a non-null object');
  for (const [k, v] of Object.entries(tokens.MOTION)) {
    if (/Ms$/.test(k)) assert.ok(typeof v === 'number' && Number.isFinite(v) && v > 0, `MOTION.${k} must be a finite positive number; got ${JSON.stringify(v)}`);
  }
  const motionMap = { fastMs: '--pk-dur-fast', pressMs: '--pk-dur-press', barMs: '--pk-dur-bar', feedFadeMs: '--pk-dur-feed', signMs: '--pk-dur-sign' };
  for (const [k, varName] of Object.entries(motionMap)) {
    if (k in tokens.MOTION) {
      const expectedMs = resolveTimeMs(tokens.CSS_VARS[varName] || REQUIRED_TOKENS[varName], {});
      assert.equal(tokens.MOTION[k], expectedMs, `MOTION.${k} must equal the ${varName} duration (${expectedMs}ms); got ${tokens.MOTION[k]}`);
    }
  }
});

test('TYPE_UI cards carry unique 3-letter codes and meet the contrast floors', async () => {
  const tokens = await loadTokens();
  assert.ok(Math.abs(contrastRatio('#ffffff', '#000000') - 21) <= 0.01, 'WCAG contrast self-check: #ffffff vs #000000 must be 21.00');
  const ui = tokens.TYPE_UI;
  assert.ok(ui && typeof ui === 'object', 'tokens.js must export TYPE_UI');
  assert.deepEqual(Object.keys(ui).sort(), Object.keys(TYPE_COLORS).sort(), 'TYPE_UI keys must equal TYPE_COLORS keys');
  assert.equal(Object.keys(ui).length, 18, 'TYPE_UI must have 18 entries');
  const surface = tokens.CSS_VARS['--pk-surface'];
  assert.equal(surface, '#fffdf6', `tokens.CSS_VARS["--pk-surface"] must be #fffdf6; got ${surface}`);
  const codes = new Set();
  let minFg = { ratio: Infinity, type: '' };
  let minSub = { ratio: Infinity, type: '' };
  let minDeep = { ratio: Infinity, type: '' };
  for (const [type, e] of Object.entries(ui)) {
    assert.ok(e && typeof e === 'object', `TYPE_UI.${type} must be an object`);
    for (const prop of ['bg', 'fg', 'sub', 'deep', 'code', 'polarity', 'mask']) assert.ok(prop in e, `TYPE_UI.${type} must have ${prop}`);
    for (const prop of ['bg', 'fg', 'sub', 'deep', 'code', 'mask']) assert.equal(typeof e[prop], 'string', `TYPE_UI.${type}.${prop} must be a string; got ${typeof e[prop]}`);
    assert.match(e.code, /^[A-Z]{3}$/, `TYPE_UI.${type}.code must be 3 uppercase letters; got "${e.code}"`);
    codes.add(e.code);
    const fg = contrastRatio(e.fg, e.bg);
    const sub = contrastRatio(e.sub, e.bg);
    const deep = contrastRatio(e.deep, surface);
    assert.ok(fg >= 4.55, `TYPE_UI.${type} fg:bg ${fg.toFixed(2)} must be >= 4.55`);
    assert.ok(sub >= 4.5, `TYPE_UI.${type} sub:bg ${sub.toFixed(2)} must be >= 4.5`);
    assert.ok(deep >= 4.5, `TYPE_UI.${type} deep:surface ${deep.toFixed(2)} must be >= 4.5`);
    if (fg < minFg.ratio) minFg = { ratio: fg, type };
    if (sub < minSub.ratio) minSub = { ratio: sub, type };
    if (deep < minDeep.ratio) minDeep = { ratio: deep, type };
  }
  assert.equal(codes.size, 18, 'TYPE_UI must have 18 unique 3-letter codes');
  assert.ok(minFg.ratio >= 6.5, `TYPE_UI min fg:bg ${minFg.ratio.toFixed(3)} (${minFg.type}) must be >= 6.5 (spec >= 6.56)`);
  assert.ok(minSub.ratio >= 4.5, `TYPE_UI min sub:bg ${minSub.ratio.toFixed(3)} (${minSub.type}) must be >= 4.5 (spec >= 4.53)`);
  assert.ok(minDeep.ratio >= 5.2, `TYPE_UI min deep:surface ${minDeep.ratio.toFixed(3)} (${minDeep.type}) must be >= 5.2 (spec >= 5.29)`);
});

test('STATUS_UI chips meet the contrast floors and TYPE_STYLE keeps an accessible ink pair per type', async () => {
  const tokens = await loadTokens();
  const st = tokens.STATUS_UI;
  assert.ok(st && typeof st === 'object', 'tokens.js must export STATUS_UI');
  const expected = ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion', 'trap', 'leech-seed'];
  assert.deepEqual(Object.keys(st).sort(), [...expected].sort(), `STATUS_UI keys must be exactly ${expected.join(', ')}`);
  const codes = new Set();
  let minFg = { ratio: Infinity, key: '' };
  let minDot = { ratio: Infinity, key: '' };
  for (const [key, e] of Object.entries(st)) {
    assert.ok(e && typeof e === 'object', `STATUS_UI.${key} must be an object`);
    for (const prop of ['bg', 'fg', 'dot']) assert.equal(typeof e[prop], 'string', `STATUS_UI.${key}.${prop} must be a string`);
    const code = e.label ?? e.code;
    assert.equal(typeof code, 'string', `STATUS_UI.${key} must expose a label or code string`);
    assert.match(code, /^[A-Z]{3}$/, `STATUS_UI.${key} code must be 3 uppercase letters; got "${code}"`);
    codes.add(code);
    const fg = contrastRatio(e.fg, e.bg);
    const dot = contrastRatio(e.dot, e.bg);
    assert.ok(fg >= 4.55, `STATUS_UI.${key} fg:bg ${fg.toFixed(2)} must be >= 4.55`);
    assert.ok(dot >= 4.5, `STATUS_UI.${key} dot:bg ${dot.toFixed(2)} must be >= 4.5`);
    if (fg < minFg.ratio) minFg = { ratio: fg, key };
    if (dot < minDot.ratio) minDot = { ratio: dot, key };
  }
  assert.equal(codes.size, 8, 'STATUS_UI must have 8 unique 3-letter codes');
  assert.ok(minFg.ratio >= 9.7, `STATUS_UI min fg:bg ${minFg.ratio.toFixed(3)} (${minFg.key}) must be >= 9.72 (spec min)`);
  assert.ok(minDot.ratio >= 4.5, `STATUS_UI min dot:bg ${minDot.ratio.toFixed(3)} (${minDot.key}) must be >= 4.5 (spec min 4.53)`);
  // TYPE_UI.code and the STATUS_UI code deliberately overlap on PSN (§3.3): never assert they are disjoint.

  if (tokens.TYPE_STYLE !== undefined) {
    const style = tokens.TYPE_STYLE;
    assert.ok(style && typeof style === 'object', 'TYPE_STYLE must be an object');
    const keys = Object.keys(style);
    assert.deepEqual(keys.sort(), Object.keys(TYPE_COLORS).sort(), 'TYPE_STYLE keys must equal TYPE_COLORS keys');
    assert.equal(keys.length, 18, 'TYPE_STYLE must have 18 entries');
    const shaped = keys.every(t => {
      const e = style[t];
      if (!e || typeof e !== 'object') return false;
      const ink = e.ink ?? e.fg;
      const fill = e.color ?? e.bg;
      return typeof ink === 'string' && typeof fill === 'string' && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(ink) && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(fill);
    });
    if (shaped) {
      for (const t of keys) {
        const e = style[t];
        const ink = (e.ink ?? e.fg).toLowerCase();
        const fill = e.color ?? e.bg;
        assert.ok(['#000', '#000000', '#fff', '#ffffff'].includes(ink), `TYPE_STYLE.${t} ink must be black or white; got "${ink}"`);
        const r = contrastRatio(fill, ink);
        assert.ok(r >= 4.5, `TYPE_STYLE.${t} ink ${ink} on ${fill} is ${r.toFixed(2)} (< 4.5)`);
      }
    }
    // If the shape does not expose a recognisable ink/fill pair, the 18-key check above is the assertion (no shape guess).
  }
});

test('focus ring colours cover every type, status and surface at >= 3.05', async () => {
  const tokens = await loadTokens();
  const focus = tokens.CSS_VARS['--pk-focus'];
  const ink = tokens.CSS_VARS['--pk-ink'];
  assert.ok(focus && ink, 'tokens.CSS_VARS must define --pk-focus and --pk-ink');
  const ring = contrastRatio(focus, ink);
  assert.ok(ring >= 3.05 - 1e-9, `focus ring pair CR(--pk-focus, --pk-ink) ${ring.toFixed(3)} must be >= 3.05 (actual 10.04)`);
  const surfaces = [
    'paper',
    'surface',
    'sunken',
    'ink',
    'ink-soft',
    'muted',
    'red',
    'red-hover',
    'blue',
    'blue-deep',
    'gold',
    'gold-tint',
    'amber',
    'purple',
    'purple-hover',
    'purple-deep',
    'slate',
    'green',
    'info',
    'hp-high',
    'hp-mid',
    'hp-low',
    'xp',
    'quest',
    'stat-low',
    'track',
    'on-dark',
    'disabled-fg',
    'overlay-danger',
    'overlay-feed',
    'world-void',
  ];
  const list = [];
  for (const s of surfaces) {
    const key = `--pk-${s}`;
    const value = tokens.CSS_VARS[key];
    assert.ok(/^#[0-9a-f]{6}$/i.test(value || ''), `tokens.CSS_VARS["${key}"] must be a 6-digit hex colour for focus coverage; got ${JSON.stringify(value)}`);
    list.push({ name: key, ratio: Math.max(contrastRatio(focus, value), contrastRatio(ink, value)) });
  }
  for (const [t, e] of Object.entries(tokens.TYPE_UI)) list.push({ name: `TYPE_UI.${t}.bg`, ratio: Math.max(contrastRatio(focus, e.bg), contrastRatio(ink, e.bg)) });
  for (const [k, e] of Object.entries(tokens.STATUS_UI)) list.push({ name: `STATUS_UI.${k}.bg`, ratio: Math.max(contrastRatio(focus, e.bg), contrastRatio(ink, e.bg)) });
  const worst = list.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  const bad = list.filter(x => x.ratio < 3.05 - 1e-9);
  assert.equal(
    bad.length,
    0,
    `focus ring coverage below 3.05 on ${bad.length} surface(s); worst ${worst.name} ${worst.ratio.toFixed(3)}; failing: ${bad
      .slice(0, 8)
      .map(x => `${x.name} ${x.ratio.toFixed(3)}`)
      .join(', ')}`,
  );
});

/* ================================================================== */
/* D. Raw colour literals                                              */
/* ================================================================== */

test('app.css, index.html and main.js carry no raw colour literals and render.js stays within its 23 post-split baseline', () => {
  const parsed = parseCss(readCss());
  const roots = parsed.nodes.filter(n => n.type === 'rule' && n.selector === ':root');
  assert.equal(roots.length, 1, 'app.css must contain exactly one plain :root block before scanning raw colours');
  const cssHits = [];
  for (const r of flattenRules(parsed.nodes)) {
    if (r.selector === ':root') continue;
    for (const d of r.decls) {
      for (const m of d.value.matchAll(/#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\(/gi)) cssHits.push(`${r.selector} { ${d.prop}: ${d.value} } -> ${m[0]}`);
    }
  }
  assert.equal(cssHits.length, 0, `app.css raw colour literal outside :root (${cssHits.length}): ${cssHits.slice(0, 6).join(' | ')}`);

  const html = readHtml();
  const inlineStyles = [...html.matchAll(/\sstyle\s*=/gi)].map(m => m[0]);
  assert.equal(inlineStyles.length, 0, `index.html must have zero inline style= attributes; found ${inlineStyles.length}`);
  const htmlColours = [...html.matchAll(/#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\([^)]*\)/gi)].map(m => m[0]);
  assert.equal(htmlColours.length, 0, `index.html must contain zero colour hex/rgb literals; found: ${htmlColours.slice(0, 6).join(', ')}`);

  const main = readMain();
  const mainHits = countMainColourLiterals(main);
  assert.equal(mainHits.length, 0, `main.js colour literals must be 0 after the token migration; found ${mainHits.length}: ${mainHits.slice(0, 12).join(', ')}`);
  const mainCode = stripJsComments(main);
  assert.ok(!/\bTYPE_COLORS\b/.test(mainCode), 'main.js must drop the TYPE_COLORS import (use TYPE_UI / paintType / statusUi from tokens.js)');

  const render = readRender();
  const renderCount = (render.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;
  assert.ok(renderCount <= 23, `render.js colour literals must not increase over post-split baseline 23; found ${renderCount}`);
  for (const chunk of ['render-world-art.js', 'render-world-art-markers.js', 'render-world-art-bases.js', 'render-terrain.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'public/js', chunk), 'utf8');
    const chunkCount = (src.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;
    assert.equal(chunkCount, 0, `public/js/${chunk} must carry no raw hex colour literals; found ${chunkCount}`);
  }
});

/* ================================================================== */
/* E. Motion wiring, keyboard handling and feedback helpers            */
/* ================================================================== */

test('settings apply reduced motion via dataset.motion and follow the OS preference at runtime', () => {
  const main = readMain();
  const code = stripJsComments(main);
  assert.ok(/dataset\.motion\s*=[^=]/.test(code), 'main.js must assign document.documentElement.dataset.motion');

  const applySrc = findFunctionSource(main, 'applySettings');
  assert.ok(applySrc, 'main.js must define applySettings');
  let applySetsMotion = /dataset\.motion\s*=/.test(applySrc);
  if (!applySetsMotion) {
    const called = new Set([...applySrc.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]));
    for (const name of called) {
      const helper = findFunctionSource(main, name);
      if (helper && /dataset\.motion\s*=/.test(helper)) {
        applySetsMotion = true;
        break;
      }
    }
  }
  assert.ok(applySetsMotion, 'applySettings() must set dataset.motion (directly or through a helper whose body assigns dataset.motion)');

  assert.ok(/matchMedia/.test(main), 'main.js must read matchMedia for the OS reduced-motion preference');
  assert.ok(/\bnextMotion\s*\(/.test(code), 'main.js must resolve motion with nextMotion(...) from feedback.js');
  assert.ok(/\bmotionUser\b/.test(code), 'main.js must track settings.motionUser for user overrides');

  const prefIdx = [...code.matchAll(/prefers-reduced-motion\s*:\s*reduce/g)].map(m => m.index);
  const changeIdx = [...code.matchAll(/addEventListener\s*(?:\?\.)?\(\s*['"]change['"]/g)].map(m => m.index);
  assert.ok(prefIdx.length > 0, 'main.js must reference matchMedia("(prefers-reduced-motion: reduce)")');
  assert.ok(changeIdx.length > 0, 'main.js must register a matchMedia change listener: addEventListener?.("change", ...)');
  const near = prefIdx.some(p => changeIdx.some(c => c >= p && c - p <= 800));
  assert.ok(near, 'the prefers-reduced-motion media query and its addEventListener("change") listener must be wired together');

  const setM = /\$\(\s*['"]#setMotion['"]\s*\)\.onchange/.exec(code);
  assert.ok(setM, 'main.js must wire $("#setMotion").onchange');
  const start = setM.index;
  const next = code.indexOf("$('#", start + setM[0].length);
  const slice = code.slice(start, Math.min(start + 400, next > 0 ? next : start + 400));
  assert.match(
    slice,
    /\bmotionUser\s*=\s*true\b|\bmotionUser\s*:\s*true\b/,
    `the #setMotion handler must record motionUser = true so the OS preference no longer overrides the user; got: ${collapse(slice).slice(0, 200)}`,
  );

  let guardedParse = false;
  for (const m of code.matchAll(/try\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const close = findMatchingBrace(code, open);
    if (close < 0) continue;
    if (!/^\s*catch\b/.test(code.slice(close + 1))) continue;
    const body = code.slice(open + 1, close);
    const getIdx = body.search(/store\.get\(\s*['"]settings['"]\s*\)/);
    const parseIdx = body.search(/JSON\.parse\s*\(/);
    if (getIdx >= 0 && parseIdx >= 0 && Math.abs(getIdx - parseIdx) <= 400) {
      guardedParse = true;
      break;
    }
  }
  assert.ok(guardedParse, "stored settings JSON.parse(store.get('settings') ...) must run inside a try/catch block");

  const poke = /window\.__pokeio\s*=\s*\{/.exec(code);
  let exposes = /(?:stats|__pokeio)\.motion\s*=/.test(code);
  if (!exposes && poke) {
    const open = code.indexOf('{', poke.index);
    const close = findMatchingBrace(code, open);
    const lit = close > 0 ? code.slice(open, close + 1) : '';
    exposes = /\bmotion\s*:/.test(lit);
  }
  assert.ok(exposes, 'window.__pokeio must expose motion (stats.motion = ..., __pokeio.motion = ... or a motion: property in the literal)');
});

test('keydown handler un-hijacks Tab, guards hotkeys, keeps Esc from inputs and limits LAN Enter-to-chat', () => {
  const main = readMain();
  const code = stripJsComments(main);
  const m = /(?:^|[^.\w$])addEventListener\s*(?:\?\.)?\(\s*['"]keydown['"]/.exec(code);
  assert.ok(m, 'main.js must register the global keydown handler');
  const start = m.index + m[0].indexOf('addEventListener');
  const brace = code.indexOf('{', start);
  const close = brace >= 0 ? findMatchingBrace(code, brace) : -1;
  const slice = close > 0 ? code.slice(start, close + 1) : code.slice(start);

  assert.ok(!/['"`]Tab['"`]/.test(slice), "keydown handler must not reference 'Tab' (info stays on I; Tab must stay free for focus navigation)");
  assert.match(slice, /\bKeyI\b/, 'info must stay on the I key (KeyI)');
  assert.match(slice, /\btoggleInfo\b/, 'the KeyI branch must call toggleInfo()');

  const closestSels = [];
  for (const re of [/closest\s*(?:\?\.)?\(\s*'([^']*)'/g, /closest\s*(?:\?\.)?\(\s*"([^"]*)"/g, /closest\s*(?:\?\.)?\(\s*`([^`]*)`/g]) {
    for (const x of slice.matchAll(re)) closestSels.push(x[1]);
  }
  const guardOk = closestSels.some(s => /\binput\b/.test(s) && /\bselect\b/.test(s) && (/\bbutton\b/.test(s) || /role\s*=\s*\\?["']?dialog/.test(s)));
  assert.ok(
    guardOk,
    `hotkeys must be ignored when the event target is inside input/select/textarea/button/anchor/dialog (closest('input, select, textarea, button, a, [role="dialog"]')); found closest() selectors: ${closestSels.map(s => JSON.stringify(s)).join(', ') || 'none'}`,
  );
  const settingsGuard = /\$\(\s*['"]#settings['"]\s*\)\s*\.hidden/.test(slice) || (/settings/.test(slice) && /hidden/.test(slice));
  assert.ok(settingsGuard, "hotkeys must also be guarded while the settings overlay is open ($('#settings').hidden)");

  assert.ok(!/Escape[^\n;]{0,160}closest\s*(?:\?\.)?\(\s*['"]input/.test(slice), "Esc must still close overlays from inputs (no Escape ... closest('input') exclusion)");

  const lanIdx = slice.indexOf('src.lan');
  assert.ok(lanIdx >= 0, 'the keydown handler must keep the LAN Enter-to-chat branch (src.lan)');
  const region = slice.slice(Math.max(0, lanIdx - 200), lanIdx + 500);
  assert.ok(/\bbody\b|#game|['"`]game['"`]/i.test(region), `LAN Enter-to-chat must only engage from the page body or #game, not from dialog controls; region: ${collapse(region).slice(0, 260)}`);
});

test('feedback.js motion helpers and damage labels carry the required non-colour cues', async () => {
  const fb = await loadFeedback();
  assert.equal(typeof fb.motionOK, 'function', 'feedback.js must export motionOK');
  assert.equal(typeof fb.motionMode, 'function', 'feedback.js must export motionMode');
  assert.equal(typeof fb.nextMotion, 'function', 'feedback.js must export nextMotion');
  assert.equal(typeof fb.damageLabel, 'function', 'feedback.js must keep damageLabel');
  assert.equal(typeof fb.prefersReducedMotion, 'function', 'feedback.js must keep prefersReducedMotion');

  assert.equal(fb.motionOK({ motion: true }), false, 'motionOK({motion:true})');
  assert.equal(fb.motionOK({ motion: false }), true, 'motionOK({motion:false})');
  assert.equal(fb.motionOK({}), true, 'motionOK({})');
  assert.equal(fb.motionOK(undefined), true, 'motionOK(undefined)');

  assert.equal(fb.motionMode({ motion: true }), 'reduce', 'motionMode({motion:true})');
  assert.equal(fb.motionMode({}), 'full', 'motionMode({})');
  assert.equal(fb.motionMode(), 'full', 'motionMode()');

  // fx-vfx exposes nextMotion({ stored, osReduce, toggle }); the design-plan form is positional
  // nextMotion(current, osReduced, userOverridden). Assert the same resolution semantics through whichever
  // shape the module exports: an explicit user override beats the OS, otherwise the OS preference wins.
  const fnSrc = Function.prototype.toString.call(fb.nextMotion);
  const objectForm = /\{\s*stored\b/.test(fnSrc.slice(0, 400)) || /^\s*function\s+nextMotion\s*\(\s*\{/.test(fnSrc);
  if (objectForm) {
    assert.equal(fb.nextMotion({ stored: { motion: true, motionUser: true }, osReduce: false }), true, 'nextMotion: a stored user override (motion=true) wins over the OS (reduce=false)');
    assert.equal(fb.nextMotion({ stored: { motion: false, motionUser: true }, osReduce: true }), false, 'nextMotion: a stored user override (motion=false) wins over the OS (reduce=true)');
    assert.equal(fb.nextMotion({ stored: { motion: true }, osReduce: false }), true, 'nextMotion: a legacy stored motion=true (no motionUser) counts as a user override');
    assert.equal(fb.nextMotion({ stored: { motion: false }, osReduce: true }), false, 'nextMotion: a legacy stored motion=false (no motionUser) counts as a user override');
    assert.equal(fb.nextMotion({ stored: {}, osReduce: true }), true, 'nextMotion: without a user override the OS reduce=true wins');
    assert.equal(fb.nextMotion({ stored: null, osReduce: false }), false, 'nextMotion: without a user override the OS reduce=false wins');
    assert.equal(fb.nextMotion({ stored: { motion: true, motionUser: true }, osReduce: false, toggle: false }), false, 'nextMotion: an explicit toggle=false overrides the stored value');
    assert.equal(fb.nextMotion({ stored: { motion: false, motionUser: true }, osReduce: true, toggle: true }), true, 'nextMotion: an explicit toggle=true overrides the stored value');
  } else {
    assert.equal(fb.nextMotion(true, false, false), false, 'nextMotion(storedMotion=true, osReduced=false, userOverridden=false) follows the OS: false');
    assert.equal(fb.nextMotion(false, true, false), true, 'nextMotion(false, true, false) follows the OS: true');
    assert.equal(fb.nextMotion(false, true, true), false, 'nextMotion(false, true, true) respects the user override: false');
    assert.equal(fb.nextMotion(true, false, true), true, 'nextMotion(true, false, true) respects the user override: true');
    assert.equal(fb.nextMotion(true, true, true), true, 'nextMotion(true, true, true) respects the user override: true');
  }

  const resisted = fb.damageLabel({ v: 6, e: 0.5 });
  assert.notEqual(resisted, '6', 'resisted damage must carry a non-colour marker (not colour alone)');
  assert.match(resisted, /[^\d\s]$/, `resisted damage label must end with a non-digit, non-space marker; got "${resisted}"`);
  assert.equal(fb.damageLabel({ v: 24, e: 2 }), '24!', 'super-effective label unchanged');
  assert.equal(fb.damageLabel({ v: 33, e: 2, c: 1 }), '33! CRIT', 'super-effective crit label unchanged');
  assert.equal(fb.damageLabel({ v: 5, e: 1, cb: 3 }), '5 x3', 'combo label unchanged');
  assert.equal(fb.damageLabel({ v: 0, e: 0 }), 'No effect', 'immune label unchanged');

  const mm = q => ({ matches: q === '(prefers-reduced-motion: reduce)' });
  assert.equal(fb.prefersReducedMotion(mm), true, 'prefersReducedMotion reads the reduce query');
  assert.equal(
    fb.prefersReducedMotion(() => ({ matches: false })),
    false,
    'prefersReducedMotion false when not reduced',
  );
  assert.equal(fb.prefersReducedMotion(null), false, 'prefersReducedMotion tolerates missing matchMedia');
  assert.equal(fb.prefersReducedMotion(undefined), false, 'prefersReducedMotion tolerates undefined matchMedia');
});

/* ================================================================== */
/* F. Touch targets                                                    */
/* ================================================================== */

test('phone and coarse-pointer rules give every touch control a 44px minimum height', async () => {
  const tokens = await loadTokens();
  const parsed = parseCss(readCss());
  const vars = { ...tokens.CSS_VARS, ...rootVarsFromCss(parsed) };
  const all = flattenRules(parsed.nodes).filter(r => !isReduceRule(r));
  const inSmallContext = r => isPhoneMedia(r.media) || isCoarseMedia(r.media);
  const targets = [
    { label: '#moves .move', classes: ['.move'] },
    { label: '#dodgeBtn', classes: ['.move'] },
    { label: '#catchBtn', classes: ['.btn', '.btn.small'] },
    { label: '#touchBar .btn', classes: ['.btn', '.btn.small'] },
    { label: '#tools button', classes: ['.btn', '.btn.small'] },
  ];
  for (const t of targets) {
    let best = null;
    for (const r of all) {
      const exact = r.selectors.some(s => collapse(s) === t.label);
      const coarseClass = inSmallContext(r) && r.selectors.some(s => t.classes.includes(collapse(s)));
      if (!exact && !coarseClass) continue;
      for (const d of r.decls) {
        if (d.prop !== 'min-height') continue;
        const px = resolveLengthPx(d.value, vars);
        if (Number.isFinite(px) && (best === null || px > best.px)) best = { px, selector: r.selector, value: d.value };
      }
    }
    assert.ok(best, `${t.label} must declare min-height >= 44px in a phone/coarse-pointer rule (missing min-height resolving to >= 44px)`);
    assert.ok(best.px >= 44 - 1e-9, `${t.label} min-height resolves to ${best.px}px (< 44px) via "${best.selector} { min-height: ${best.value} }"`);
  }

  let upBest = null;
  for (const r of all) {
    if (!r.selectors.some(s => /^(?:#ups\s+)?\.up$/.test(collapse(s)))) continue;
    for (const d of r.decls) {
      if (d.prop !== 'min-height') continue;
      const px = resolveLengthPx(d.value, vars);
      if (Number.isFinite(px) && (upBest === null || px > upBest.px)) upBest = { px, selector: r.selector };
    }
  }
  assert.ok(upBest && upBest.px >= 22 - 1e-9, `.up stat rows must declare min-height >= 22px (phone spec 22px); found ${upBest ? `${upBest.px}px in ${upBest.selector}` : 'no min-height on .up'}`);
});

/* ================================================================== */
/* G. HTML semantics, dynamic a11y and non-colour cues                 */
/* ================================================================== */

test('index.html declares language, zoom enabled, dialog semantics, canvas labels, status roles and labelled controls', () => {
  const html = readHtml();
  const main = readMain();
  const tags = parseOpenTags(html);

  const htmlTag = tags.find(t => t.name === 'html');
  assert.ok(htmlTag, 'index.html must have an <html> tag');
  const lang = getAttr(htmlTag.attrs, 'lang');
  assert.ok(lang && lang.trim(), '<html> must declare a non-empty lang attribute');

  const viewport = tags.find(t => t.name === 'meta' && (getAttr(t.attrs, 'name') || '').toLowerCase() === 'viewport');
  assert.ok(viewport, 'index.html must have a viewport meta tag');
  const content = getAttr(viewport.attrs, 'content') || '';
  assert.match(content, /width\s*=\s*device-width/i, `viewport must include width=device-width; got "${content}"`);
  assert.match(content, /initial-scale\s*=\s*1(?![\d.])/i, `viewport must include initial-scale=1; got "${content}"`);
  assert.match(content, /viewport-fit\s*=\s*cover/i, `viewport must include viewport-fit=cover; got "${content}"`);
  assert.ok(!/maximum-scale/i.test(content), `viewport must not cap zoom with maximum-scale; got "${content}"`);
  assert.ok(!/user-scalable\s*=\s*(?:no|0(?:\.0+)?)\b/i.test(content), `viewport must not disable zoom with user-scalable=no/0; got "${content}"`);

  for (const id of ['settings', 'death', 'dex', 'journey', 'worldMap', 'learn']) {
    const tag = findTagById(html, id);
    assert.ok(tag, `index.html must contain overlay #${id}`);
    assert.equal(getAttr(tag.attrs, 'role'), 'dialog', `#${id} must carry role="dialog"`);
    assert.equal((getAttr(tag.attrs, 'aria-modal') || '').trim().toLowerCase(), 'true', `#${id} must carry aria-modal="true"`);
    const labelledby = getAttr(tag.attrs, 'aria-labelledby');
    assert.ok(labelledby && labelledby.trim(), `#${id} must carry a non-empty aria-labelledby`);
    for (const ref of labelledby.trim().split(/\s+/)) {
      assert.ok(idExistsIn(ref, html, main), `#${id} aria-labelledby="${ref}" must reference an id that exists in index.html or main.js`);
    }
  }

  const game = findTagById(html, 'game');
  assert.ok(game, 'index.html must contain canvas #game');
  assert.equal(getAttr(game.attrs, 'role'), 'img', '#game canvas must carry role="img"');
  const gameLabel = (getAttr(game.attrs, 'aria-label') || '').trim() || (getAttr(game.attrs, 'aria-labelledby') || '').trim();
  assert.ok(gameLabel, '#game canvas must have a non-empty aria-label or aria-labelledby');
  for (const id of ['mini', 'worldCanvas']) {
    const c = findTagById(html, id);
    assert.ok(c, `index.html must contain canvas #${id}`);
    const hidden = (getAttr(c.attrs, 'aria-hidden') || '').trim().toLowerCase() === 'true';
    const roleImg = getAttr(c.attrs, 'role') === 'img';
    const label = (getAttr(c.attrs, 'aria-label') || '').trim() || (getAttr(c.attrs, 'aria-labelledby') || '').trim();
    assert.ok(hidden || (roleImg && label), `#${id} canvas must be aria-hidden="true" or carry role="img" with a non-empty aria-label/aria-labelledby`);
  }

  const chatIn = findTagById(html, 'chatIn');
  assert.ok(chatIn, 'index.html must contain #chatIn');
  assert.ok((getAttr(chatIn.attrs, 'aria-label') || '').trim(), '#chatIn must have a non-empty aria-label');

  for (const id of ['toast', 'feed']) {
    const tag = findTagById(html, id);
    assert.ok(tag, `index.html must contain #${id}`);
    assert.equal(getAttr(tag.attrs, 'role'), 'status', `#${id} must carry role="status"`);
  }

  const labelSpans = [];
  for (const m of html.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/gi)) labelSpans.push([m.index, m.index + m[0].length]);
  const unlabelled = [];
  for (const tag of tags) {
    if (!['input', 'select', 'textarea'].includes(tag.name)) continue;
    if (tag.name === 'input' && (getAttr(tag.attrs, 'type') || '').toLowerCase() === 'hidden') continue;
    const named = (getAttr(tag.attrs, 'aria-label') || '').trim() || (getAttr(tag.attrs, 'aria-labelledby') || '').trim();
    if (named) continue;
    const wrapped = labelSpans.some(([s, e]) => tag.index > s && tag.index < e);
    if (wrapped) continue;
    const id = getAttr(tag.attrs, 'id');
    unlabelled.push(`<${tag.name}${id ? ` id="${id}"` : ''}>`);
  }
  assert.equal(unlabelled.length, 0, `every input/select/textarea in index.html must have aria-label/aria-labelledby or sit inside a <label>: unlabelled: ${unlabelled.join(', ')}`);

  for (const tag of tags.filter(t => t.name === 'img')) assert.ok(hasAttr(tag.attrs, 'alt'), `static <img> in index.html must carry alt: ${tag.raw.slice(0, 120)}`);

  const mute = findTagById(html, 'muteBtn');
  assert.ok(mute, 'index.html must keep the #muteBtn sound button');
  const muteClose = html.indexOf('</button>', mute.end);
  const muteText = muteClose > mute.end ? html.slice(mute.end, muteClose) : '';
  assert.ok(muteText.includes('SOUND ON'), `#muteBtn must keep its SOUND ON label; got "${collapse(muteText)}"`);
  const onIdx = main.indexOf('SOUND ON');
  const offIdx = main.indexOf('SOUND OFF');
  assert.ok(onIdx >= 0 && offIdx >= 0, 'main.js must toggle the sound button label between SOUND ON and SOUND OFF');
  assert.ok(Math.abs(onIdx - offIdx) <= 200, 'SOUND ON / SOUND OFF toggle must stay together in the #muteBtn handler');
});

test('dynamic images and inputs get accessible names and states; non-colour cues and UI tokens are wired', () => {
  const main = readMain();
  const render = readRender();
  const mainCode = stripJsComments(main);
  const renderCode = stripJsComments(render);
  const fxCode = [path.join(ROOT, 'public/js/fx-theme.js'), path.join(ROOT, 'public/js/art/fx.js')].map(p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '')).join('\n');
  const lineOf = src => idx => src.slice(0, idx).split('\n').length;

  const mainLine = lineOf(main);
  for (const m of main.matchAll(/\bel\(\s*['"]img['"]\s*\)|createElement\(\s*['"]img['"]\s*\)/g)) {
    const region = main.slice(m.index, m.index + 500);
    assert.match(region, /\.alt\s*=/, `generated img at main.js:${mainLine(m.index)} must set .alt within 500 chars`);
  }
  for (const m of main.matchAll(/\bel\(\s*['"]input['"]\s*\)|createElement\(\s*['"]input['"]\s*\)/g)) {
    const region = main.slice(m.index, m.index + 500);
    assert.match(region, /aria-label|ariaLabel|setAttribute\(\s*['"]aria-label['"]/, `generated input at main.js:${mainLine(m.index)} must set aria-label within 500 chars`);
  }
  for (const m of main.matchAll(/new\s+Image\s*\(/g)) {
    const region = main.slice(m.index, m.index + 300);
    assert.match(region, /\.alt\s*=/, `new Image() at main.js:${mainLine(m.index)} must set .alt within 300 chars`);
  }

  assert.ok(/aria-pressed|ariaPressed|setAttribute\(\s*['"]aria-pressed['"]/.test(mainCode), 'picker .mon buttons must expose aria-pressed');
  assert.ok(/['"]mon\b/.test(mainCode), 'main.js must still build the picker .mon buttons');
  const ariaCurrentIdx = [...mainCode.matchAll(/aria-current|ariaCurrent|setAttribute\(\s*['"]aria-current['"]/g)].map(m => m.index);
  const dexIdx = [...mainCode.matchAll(/DEX_TABS|dexTabs|openDex/g)].map(m => m.index);
  assert.ok(
    ariaCurrentIdx.some(a => dexIdx.some(d => Math.abs(a - d) <= 1500)),
    'dex tab buttons must expose aria-current near the DEX_TABS/dexTabs code',
  );

  const glyphs = /[●◆▸★•▶►◀]|\\u25cf|\\u25c6|\\u25b8|\\u2605|\\u2022/i;
  const mineLines = main.split('\n').filter(l => /mine\b/.test(l));
  assert.ok(
    mineLines.some(l => glyphs.test(l)),
    `leaderboard/best-run "mine" rows need a non-colour glyph (▸ ● ★ etc.) on the mine line; mine lines: ${mineLines
      .slice(0, 3)
      .map(l => collapse(l).slice(0, 120))
      .join(' || ')}`,
  );
  assert.ok(/\bHERE\b/.test(mainCode), 'world-map here row needs a HERE marker in main.js');

  const knownIdx = [...mainCode.matchAll(/\bknown\b/g)].map(m => m.index);
  const knownGlyph = /[✓✔●◆•▸★]|\\u2713|\\u25cf|\\u2022/i;
  const knownOk = knownIdx.some(k => knownGlyph.test(mainCode.slice(Math.max(0, k - 150), k + 300)));
  assert.ok(knownOk, '.mvRow known rows need a non-colour glyph (✓ ✔ ● ◆ • ▸ ★ or a unicode escape) within 300 chars of "known"');

  assert.ok(/(['"`])YOU\s/.test(render), "render.js must prefix the player's name label with 'YOU '");
  assert.ok(/(['"`])AI\s/.test(render), "render.js must prefix bot name labels with 'AI '");
  assert.ok(/UP|DOWN|[\u25b2\u25bc]|\\u25b2|\\u25bc/.test(renderCode + '\n' + fxCode), 'render.js/FX theme stat plates need UP/DOWN text or triangles');
  assert.ok(/TYPE_UI|typeUi/.test(renderCode), 'render.js must consume TYPE_UI/typeUi for type codes');
  assert.ok(/STATUS_UI|statusUi/.test(renderCode), 'render.js must consume STATUS_UI/statusUi for status codes');
  assert.ok(/\.(?:code|label)\b/.test(renderCode), 'render.js must print .code/.label type and status codes');

  assert.ok(/\bpaintType\b/.test(mainCode), 'main.js must use paintType from tokens.js');
  assert.ok(/\bstatusUi\b/.test(mainCode), 'main.js must use statusUi from tokens.js');
  assert.ok(!/\bconst\s+STATUS\s*=\s*\{/.test(mainCode), 'main.js must drop the local const STATUS = { ... } copy (use STATUS_UI/statusUi)');
});
