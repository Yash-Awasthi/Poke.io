// Builds .loop/api.md from the live source tree: registry contracts, key shapes and exported signatures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isFeatureName, isHelperName, isPartPath } from './feature-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flagValue = flag => {
  const i = argv.indexOf(flag);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
};
const outArg = flagValue('--out');
const OUT = outArg ? path.resolve(process.cwd(), outArg) : path.join(ROOT, '.loop', 'api.md');
const SECTION_NAMES = ['shared', 'client', 'server', 'tools'];
const sectionArg = flagValue('--sections');
const sections = new Set(
  (sectionArg ?? 'shared,client')
    .split(',')
    .map(s => s.trim())
    .filter(s => SECTION_NAMES.includes(s)),
);
const GENERATED = new Set(['shared/features/index.js', 'public/js/features/index.js']);
const MAX_SIG = 150;
const KEYWORDS = new Set(['if', 'for', 'while', 'do', 'switch', 'catch', 'try', 'else', 'return', 'throw', 'new', 'typeof', 'void', 'delete', 'await', 'yield', 'super', 'this', 'constructor']);
const REGEX_WORDS = new Set(['return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'of', 'yield', 'await', 'else', 'do', 'new']);
const rel = full => path.relative(ROOT, full).split(path.sep).join('/');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const skipWs = (text, i) => {
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
};
const clean = text => text.replace(/\s+/g, ' ').trim();
const clip = text => {
  const s = clean(text);
  return s.length > MAX_SIG ? s.slice(0, MAX_SIG - 1) + '…' : s;
};

function regexCanStart(out, index) {
  let j = index - 1;
  while (j >= 0 && /\s/.test(out[j])) j--;
  if (j < 0) return true;
  const ch = out[j];
  if ('([{:;,=!?&|+-*%^~<>'.includes(ch)) return true;
  if (!/[A-Za-z_$]/.test(ch)) return false;
  let k = j;
  while (k >= 0 && /[A-Za-z_$]/.test(out[k])) k--;
  return REGEX_WORDS.has(out.slice(k + 1, j + 1).join(''));
}

// Length-preserving mask: comments and literal contents become spaces so brackets can be matched safely.
function mask(src) {
  const out = src.split('');
  let i = 0;
  while (i < src.length) {
    const c = src[i],
      n = src[i + 1];
    if (c === '/' && n === '/') while (i < src.length && src[i] !== '\n') out[i++] = ' ';
    else if (c === '/' && n === '*') {
      out[i++] = ' ';
      out[i++] = ' ';
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] !== '\n') out[i] = ' ';
        i++;
      }
      if (i < src.length) {
        out[i++] = ' ';
        if (i < src.length) out[i++] = ' ';
      }
    } else if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\') {
          out[i] = ' ';
          if (i + 1 < src.length) {
            if (src[i + 1] !== '\n') out[i + 1] = ' ';
            i += 2;
          } else i++;
        } else {
          if (src[i] !== '\n') out[i] = ' ';
          i++;
        }
      }
      if (i < src.length) i++;
    } else if (c === '/' && regexCanStart(out, i)) {
      i++;
      let inClass = false;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '\\') {
          out[i] = ' ';
          if (i + 1 < src.length) {
            if (src[i + 1] !== '\n') out[i + 1] = ' ';
            i += 2;
          } else i++;
          continue;
        }
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) break;
        if (ch !== '\n') out[i] = ' ';
        i++;
      }
      if (i < src.length) i++;
    } else i++;
  }
  return out.join('');
}

function closeOf(masked, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' },
    stack = [];
  for (let i = open; i < masked.length; i++) {
    const ch = masked[i];
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === '}' || ch === ')' || ch === ']') {
      if (stack[stack.length - 1] !== ch) return -1;
      stack.pop();
      if (!stack.length) return i;
    }
  }
  return -1;
}

function nextComma(masked, from, limit) {
  let depth = 0;
  for (let i = from; i < limit; i++) {
    const ch = masked[i];
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') {
      if (depth === 0) return i;
      depth--;
    } else if (ch === ',' && depth === 0) return i + 1;
  }
  return limit;
}

function objectKeys(raw, masked, open) {
  const end = closeOf(masked, open);
  if (end < 0) return [];
  const keys = [];
  let i = open + 1;
  while (i < end) {
    while (i < end && /[\s,]/.test(masked[i])) i++;
    if (i >= end) break;
    const mod = /^(?:(?:async|get|set)\s+)?\*?\s*/.exec(masked.slice(i, end));
    let j = i + mod[0].length;
    const ch = masked[j];
    if (ch === '.' || ch === '[') {
      const stop = ch === '[' ? closeOf(masked, j) : j;
      if (stop < 0) break;
      i = nextComma(masked, stop + 1, end);
      continue;
    }
    let key = null;
    if (ch === '"' || ch === "'" || ch === '`') {
      const close = masked.indexOf(ch, j + 1);
      if (close < 0 || close >= end) break;
      key = raw.slice(j + 1, close);
      j = close + 1;
    } else {
      const id = /^[A-Za-z_$][\w$]*/.exec(masked.slice(j, end));
      if (id) {
        key = id[0];
        j += key.length;
      }
    }
    if (key === null) {
      i = nextComma(masked, j, end);
      continue;
    }
    while (j < end && /\s/.test(masked[j])) j++;
    const next = j >= end ? '' : masked[j];
    if (':(<,}'.includes(next) || next === '') keys.push(key);
    i = nextComma(masked, j, end);
  }
  return [...new Set(keys)];
}

function depthOf(masked, index) {
  let depth = 0;
  for (let i = 0; i < index; i++) {
    if (masked[i] === '{') depth++;
    else if (masked[i] === '}') depth--;
  }
  return depth;
}

function returnKeys(body, topOnly = false) {
  const keys = [];
  for (const m of body.masked.matchAll(/\breturn\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    if (!topOnly || depthOf(body.masked, open) === 0) keys.push(...objectKeys(body.raw, body.masked, open));
  }
  return keys;
}

function leadingKeys(body) {
  const m = /^\s*\(\s*\{/.exec(body.masked);
  return m ? objectKeys(body.raw, body.masked, m.index + m[0].lastIndexOf('{')) : [];
}

function walk(dir, acc) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name),
      r = rel(full);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && r !== 'public/js/art') walk(full, acc);
    } else if (entry.isFile() && entry.name.endsWith('.js') && !GENERATED.has(r)) acc.push(full);
  }
  return acc;
}

const found = [];
walk(path.join(ROOT, 'shared'), found);
walk(path.join(ROOT, 'public/js'), found);
const rels = [...new Set(found.map(rel))].sort();
const sources = new Map(rels.map(r => [r, fs.readFileSync(path.join(ROOT, r), 'utf8')]));
const masks = new Map(rels.map(r => [r, mask(sources.get(r))]));
const sharedFiles = rels.filter(r => r.startsWith('shared/'));
const clientFiles = rels.filter(r => r.startsWith('public/js/'));

function hiddenExport(r) {
  if (GENERATED.has(r) || isPartPath(r)) return true;
  const slash = r.lastIndexOf('/');
  const dir = slash >= 0 ? r.slice(0, slash) : '';
  const base = slash >= 0 ? r.slice(slash + 1) : r;
  if (isHelperName(base)) return true;
  if ((dir === 'shared/features' || dir === 'public/js/features') && !isFeatureName(base) && base !== 'registry.js') return true;
  return false;
}

const sharedExports = sharedFiles.filter(r => !hiddenExport(r));
const clientExports = clientFiles.filter(r => !hiddenExport(r));

const exportSources = new Map();
function exportSource(r) {
  if (sources.has(r)) return { src: sources.get(r), m: masks.get(r) };
  if (!exportSources.has(r)) {
    const file = path.join(ROOT, r);
    if (!fs.existsSync(file)) return null;
    const src = fs.readFileSync(file, 'utf8');
    exportSources.set(r, { src, m: mask(src) });
  }
  return exportSources.get(r);
}

function walkExt(dir, re, recursive, acc) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive && entry.name !== 'node_modules') walkExt(full, re, recursive, acc);
    } else if (entry.isFile() && re.test(entry.name)) acc.push(rel(full));
  }
  return acc;
}

const serverExports = sections.has('server') ? [...(fs.existsSync(path.join(ROOT, 'server.mjs')) ? ['server.mjs'] : []), ...walkExt(path.join(ROOT, 'server'), /\.mjs$/, true, [])].sort() : [];
const toolsExports = sections.has('tools') ? walkExt(path.join(ROOT, 'tools'), /\.mjs$/, false, []).sort() : [];

function bodies(name) {
  const out = [],
    e = esc(name);
  for (const r of rels) {
    const src = sources.get(r),
      m = masks.get(r);
    const push = (a, b) => {
      if (b > a) out.push({ raw: src.slice(a, b), masked: m.slice(a, b) });
    };
    const patterns = [new RegExp(`(?<![.\\w$])${e}\\s*\\(`, 'g'), new RegExp(`(?<![.\\w$])${e}\\s*=\\s*(?:async\\s+)?function\\s*\\*?\\s*\\(`, 'g')];
    for (const re of patterns) {
      let x;
      while ((x = re.exec(m))) {
        const open = re.source.includes('function') ? x.index + x[0].length - 1 : m.indexOf('(', x.index);
        const close = closeOf(m, open);
        if (close < 0) continue;
        const brace = skipWs(m, close + 1);
        if (m[brace] !== '{') continue;
        const end = closeOf(m, brace);
        if (end > brace) push(brace + 1, end);
      }
    }
    const arrow = new RegExp(`(?<![.\\w$])${e}\\s*(?:=|:)\\s*(?:async\\s+)?(?:\\([^()]*\\)|[A-Za-z_$][\\w$]*)\\s*=>`, 'g');
    let x;
    while ((x = arrow.exec(m))) {
      const k = skipWs(m, x.index + x[0].length);
      if (m[k] === '{' || m[k] === '(') {
        const end = closeOf(m, k);
        if (end > k) push(m[k] === '{' ? k + 1 : k, m[k] === '{' ? end : end + 1);
      } else {
        let i = k,
          depth = 0;
        while (i < m.length && !(depth === 0 && (m[i] === ';' || m[i] === '\n'))) {
          if ('({['.includes(m[i])) depth++;
          else if (')}]'.includes(m[i])) {
            if (depth === 0) break;
            depth--;
          }
          i++;
        }
        push(k, i);
      }
    }
  }
  return out;
}

function exportsOf(src, m) {
  const out = [],
    re = /\bexport\b/g;
  let x;
  while ((x = re.exec(m))) {
    if (m[x.index - 1] === '.') continue;
    let i = skipWs(m, x.index + 6);
    const tail = m.slice(i);
    let mm;
    if (/^default\b/.test(tail)) {
      i = skipWs(m, i + 7);
      const rest = m.slice(i);
      if ((mm = /^(?:async\s+)?function\s*(\*)?\s*([A-Za-z_$][\w$]*)?\s*\(/.exec(rest))) {
        const open = i + mm[0].length - 1,
          close = closeOf(m, open);
        const head = `export default ${/^async\b/.test(rest) ? 'async ' : ''}function${mm[1] || ''}${mm[2] ? ' ' + mm[2] : ''}`;
        out.push(clip(`${head}(${close > open ? clean(src.slice(open + 1, close)) : ''})`));
      } else if ((mm = /^class\s+([A-Za-z_$][\w$]*)/.exec(rest))) out.push(clip(`export default class ${mm[1]}`));
      else if ((mm = /^([A-Za-z_$][\w$]*)/.exec(rest))) out.push(clip(`export default ${mm[1]}`));
      else {
        let j = i;
        while (j < m.length && m[j] !== ';' && m[j] !== '\n') j++;
        out.push(clip(`export default ${src.slice(i, j)}`));
      }
      continue;
    }
    if ((mm = /^(async\s+)?function\s*(\*)?\s*([A-Za-z_$][\w$]*)\s*\(/.exec(tail))) {
      const open = i + mm[0].length - 1,
        close = closeOf(m, open);
      const head = `export ${mm[1] ? 'async ' : ''}function${mm[2] || ''} ${mm[3]}`;
      out.push(clip(`${head}(${close > open ? clean(src.slice(open + 1, close)) : ''})`));
    } else if ((mm = /^(class|const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(tail))) out.push(clip(`export ${mm[1]} ${mm[2]}`));
    else if (tail[0] === '{') {
      const end = closeOf(m, i);
      if (end > i) out.push(clip(`export ${clean(src.slice(i, end + 1))}`));
    } else if (tail[0] === '*') {
      let j = i;
      while (j < m.length && m[j] !== ';' && m[j] !== '\n') j++;
      out.push(clip(`export ${clean(src.slice(i, j))}`));
    }
  }
  return out;
}

function classParts(className) {
  const fields = new Set(),
    methods = new Set();
  for (const r of rels) {
    const m = masks.get(r);
    const re = new RegExp(`\\bclass\\s+${className}\\b[^{]*\\{`, 'g');
    let x;
    while ((x = re.exec(m))) {
      const open = x.index + x[0].length - 1,
        end = closeOf(m, open);
      if (end < 0) continue;
      const body = m.slice(open + 1, end);
      const lines = body.split('\n').filter(line => line.trim());
      const min = Math.min(...lines.map(line => line.match(/^\s*/)[0].length));
      for (const line of lines) {
        if (line.match(/^\s*/)[0].length !== min) continue;
        const method = /^\s*(?:static\s+)?(?:async\s+)?\*?\s*(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(/.exec(line);
        if (method && !KEYWORDS.has(method[1])) methods.add(method[1]);
        const field = /^\s*(?:static\s+)?([A-Za-z_$][\w$]*)\s*=(?!=)/.exec(line);
        if (field && !KEYWORDS.has(field[1])) fields.add(field[1]);
      }
      for (const fm of body.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|[-+*/]=|\+\+|--)/g)) fields.add(fm[1]);
    }
  }
  return { fields, methods };
}

const worldParts = classParts('World');
const world = { fields: new Set(worldParts.fields), methods: new Set(worldParts.methods) };
for (const r of rels) {
  const src = sources.get(r),
    m = masks.get(r);
  for (const x of m.matchAll(/\bWorld\.prototype\.([A-Za-z_$][\w$]*)\s*=/g)) world.methods.add(x[1]);
  for (const x of m.matchAll(/Object\.assign\s*\(\s*World\.prototype\s*,\s*\{/g)) {
    const open = x.index + x[0].length - 1,
      end = closeOf(m, open);
    if (end < 0) continue;
    for (const k of objectKeys(src, m, open)) world.methods.add(k);
    for (const fm of m.slice(open + 1, end).matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|[-+*/]=|\+\+|--)/g)) world.fields.add(fm[1]);
  }
}

const player = { fields: new Set(classParts('Player').fields) };
for (const name of ['addPlayer', 'makePlayer', 'createPlayer', 'newPlayer', 'spawnPlayer']) {
  for (const b of bodies(name)) {
    for (const x of b.masked.matchAll(/\bp\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|[-+*/]=|\+\+|--)/g)) player.fields.add(x[1]);
    for (const x of b.masked.matchAll(/\b(?:const|let|var)\s+p\s*=\s*\{|Object\.assign\s*\(\s*p\s*,\s*\{/g)) {
      for (const k of objectKeys(b.raw, b.masked, x.index + x[0].length - 1)) player.fields.add(k);
    }
  }
}
for (const r of rels) {
  const src = sources.get(r),
    m = masks.get(r);
  for (const x of m.matchAll(/Object\.assign\s*\(\s*p\s*,\s*\{/g)) {
    for (const k of objectKeys(src, m, x.index + x[0].length - 1)) player.fields.add(k);
  }
}

const snap = { root: new Set(), row: new Set(), mine: new Set() };
for (const b of bodies('snapshot')) {
  for (const x of b.masked.matchAll(/\b(?:snap|out|base|root|res|s)\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|\?\?=)/g)) snap.root.add(x[1]);
  for (const x of b.masked.matchAll(/\b(?:const|let|var)\s+(?:snap|out|base|root|res|s)\s*=\s*\{/g)) {
    const open = x.index + x[0].length - 1;
    if (depthOf(b.masked, open) === 0) for (const k of objectKeys(b.raw, b.masked, open)) snap.root.add(k);
  }
  for (const k of returnKeys(b, true)) snap.root.add(k);
  for (const k of leadingKeys(b)) snap.root.add(k);
  for (const x of b.masked.matchAll(/\.map\s*\(\s*(?:async\s+)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\(\s*\{/g)) {
    for (const k of objectKeys(b.raw, b.masked, x.index + x[0].length - 1)) snap.row.add(k);
  }
  for (const x of b.masked.matchAll(/\.map\s*(?:\(\s*)?(?:function\s*[A-Za-z_$]*\s*\([^)]*\)\s*\{|(?:async\s+)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{)/g)) {
    const open = x.index + x[0].length - 1,
      end = closeOf(b.masked, open);
    if (end < 0) continue;
    const block = { raw: b.raw.slice(open + 1, end), masked: b.masked.slice(open + 1, end) };
    for (const k of returnKeys(block, true)) snap.row.add(k);
  }
  for (const x of b.masked.matchAll(/\b(?:row|r|rowOf|pv|self|view|pl|pr)\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|\?\?=)/g)) snap.row.add(x[1]);
  for (const x of b.masked.matchAll(/\b(?:const|let|var)\s+(?:row|r|rowOf|pv|self|view|pl|pr)\s*=\s*\{/g)) {
    for (const k of objectKeys(b.raw, b.masked, x.index + x[0].length - 1)) snap.row.add(k);
  }
}
for (const name of ['playerRow', 'rowFor', 'rowOf', 'makeRow', 'viewPlayer', 'viewOf']) {
  for (const b of bodies(name)) {
    for (const k of returnKeys(b)) snap.row.add(k);
    for (const k of leadingKeys(b)) snap.row.add(k);
    for (const x of b.masked.matchAll(/\b(?:row|out|r|res|v|pv|self|view)\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|\?\?=)/g)) snap.row.add(x[1]);
    for (const x of b.masked.matchAll(/\b(?:const|let|var)\s+(?:row|out|r|res|v|pv|self|view)\s*=\s*\{/g)) {
      for (const k of objectKeys(b.raw, b.masked, x.index + x[0].length - 1)) snap.row.add(k);
    }
  }
}
for (const b of bodies('mine')) {
  for (const k of returnKeys(b)) snap.mine.add(k);
  for (const k of leadingKeys(b)) snap.mine.add(k);
  for (const x of b.masked.matchAll(/Object\.assign\s*\(\s*[A-Za-z_$][\w$]*\s*,\s*\{/g)) {
    for (const k of objectKeys(b.raw, b.masked, x.index + x[0].length - 1)) snap.mine.add(k);
  }
  for (const x of b.masked.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\{/g)) {
    for (const k of objectKeys(b.raw, b.masked, x.index + x[0].length - 1)) snap.mine.add(k);
    const assign = new RegExp(`\\b${esc(x[1])}\\.([A-Za-z_$][\\w$]*)\\s*(?:=(?!=)|\\?\\?=)`, 'g');
    for (const am of b.masked.matchAll(assign)) snap.mine.add(am[1]);
  }
  for (const x of b.masked.matchAll(/\b(?:out|res|r|m|ret|mine|o)\.([A-Za-z_$][\w$]*)\s*(?:=(?!=)|\?\?=)/g)) snap.mine.add(x[1]);
}

const stateKeys = new Set();
for (const r of clientFiles) {
  const src = sources.get(r),
    m = masks.get(r);
  for (const x of m.matchAll(/\bstate\s*=\s*\{/g)) for (const k of objectKeys(src, m, x.index + x[0].length - 1)) stateKeys.add(k);
  for (const x of m.matchAll(/\bstate\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) stateKeys.add(x[1]);
}
for (const name of ['createState', 'makeState', 'initialState']) {
  for (const b of bodies(name)) {
    for (const k of leadingKeys(b)) stateKeys.add(k);
    for (const k of returnKeys(b, true)) stateKeys.add(k);
  }
}

function wrapList(label, items, width = 110) {
  const list = [...items];
  if (!list.length) return [`- ${label}: (none detected)`];
  const lines = [];
  let current = `- ${label}: `;
  for (const item of list) {
    const piece = (current.endsWith(': ') ? '' : ', ') + item;
    if (!current.endsWith(': ') && current.length + piece.length > width) {
      lines.push(current);
      current = '  ' + item;
    } else current += piece;
  }
  lines.push(current);
  return lines;
}

function exportBullets(r) {
  const src = sources.get(r);
  if (src === undefined) return [`- \`${r}\` (not present)`];
  const list = exportsOf(src, masks.get(r));
  return list.length ? list.map(sig => `- \`${sig}\``) : [`- \`${r}\`: no exports`];
}

const lines = ['# pokeio API map', '', 'Generated by the api-map tool; edit source, not this file.', '', '## Shared feature registry', ''];
lines.push('Default export of `shared/features/<id>.js` (all hooks optional):', '', '```js', '{');
for (const hook of ['id', 'on', 'init(world)', 'tick(world, dt)', 'playerTick(world, p, dt)', 'input(world, p, msg)', 'snapshot(world, p)', 'onEvent(world, ev)']) lines.push(`  ${hook},`);
lines.push('}', '```', '');
lines.push('- `core.js` calls `playerTick` in the player loop and `tick` after `stepHosted`.');
lines.push('- `snapshot.js` merges `snapshot(world, p)` results under `snap.f[id]`.');
lines.push('- `input(world, p, msg)` runs when `msg.f === id`; a throwing hook is logged once and switched off for that world.', '');
lines.push('Registry helper exports (`shared/features/registry.js`):', '', ...exportBullets('shared/features/registry.js'), '');
lines.push('## Client feature registry', '', 'Client feature module export shape:', '', '```js', '{');
for (const hook of ['id', 'onSnapshot(state, f)', 'onEvent(state, ev)', 'drawWorld(ctx, cam, state)', 'drawHud(ctx, state)', 'keys', 'panel']) lines.push(`  ${hook},`);
lines.push('}', '```', '');
lines.push(`- state: ${stateKeys.size ? [...stateKeys].join(', ') : 'client game state object passed to hooks (see public/js/features/registry.js)'}`);
lines.push(
  '- `main.js` and `render.js` call each hook once when present.',
  '',
  'Registry helper exports (`public/js/features/registry.js`):',
  '',
  ...exportBullets('public/js/features/registry.js'),
  '',
);
lines.push('## Shapes', '', 'World (`world`) key fields and methods:', '');
lines.push(...wrapList('fields', world.fields), ...wrapList('methods', world.methods), '', 'Player entity (`p`) fields:', '');
lines.push(...wrapList('fields', player.fields), '', 'Snapshot (`snap`) shape:', '');
lines.push(...wrapList('root keys', snap.root), ...wrapList('player row keys', snap.row), ...wrapList('mine(p) keys', snap.mine), '');
function pushExports(list, heading, files) {
  list.push(`### ${heading}`, '');
  for (const r of files) {
    const source = exportSource(r);
    if (!source) {
      list.push(`- \`${r}\` (not present)`);
      continue;
    }
    const sigs = exportsOf(source.src, source.m);
    list.push(`- \`${r}\``);
    if (!sigs.length) list.push('  - (no exports)');
    else for (const sig of sigs) list.push(`  - \`${sig}\``);
  }
  list.push('');
}

lines.push('## Exports', '');
if (sections.has('shared')) pushExports(lines, 'shared/', sharedExports);
if (sections.has('client')) pushExports(lines, 'public/js/', clientExports);
if (sections.has('server')) pushExports(lines, 'server/', serverExports);
if (sections.has('tools')) pushExports(lines, 'tools/', toolsExports);
while (lines.length && lines[lines.length - 1] === '') lines.pop();

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`api-map: ${rels.length} files -> ${OUT}`);
