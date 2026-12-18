// Zero-dependency PNG decoder, metrics, hashes, diff, palette/actor probes, WCAG contrast audit and
// before/after screenshot gate for PokeIO. Node >= 20 ESM built-ins only; no Chrome, no network, no data/.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MANIFEST_SCHEMA = 'pokeio-screenshots/1';
const HP_GREEN = '#4fc46a';
const INK = '#2b2338';
const DEFAULT_TOLERANCE = 24;
const ZONE_GRID = 3;
const MIN_PNG_BYTES = 20480;
const REQUIRED_SHOTS = ['start.png', 'start-360.png', 'game.png', 'game-360.png', 'battle.png', 'settings.png'];
const RECOMMENDED_SHOTS = ['biome.png', 'motion.png'];
const GAME_SHOTS = new Set(['game.png', 'game-360.png', 'battle.png', 'biome.png', 'motion.png', 'mobile-landscape.png']);
const HARD_CHECK_IDS = ['R7', 'R10', 'R11', 'R12', 'R14'];
const HARD_CHECKS = new Set(HARD_CHECK_IDS);

// Design section 4.2 ground palette (base / shade / light / accent 1 / accent 2 per ground) plus the
// master tokens that share the world rect (void, ink, paper, surface, trim, gold, red). Deduplicated in order.
const GROUND_ROWS = `
#9cbd84 #7da173 #b9d39a #6d9370 #d3e3ba
#b6b684 #919a74 #d1cf9d #7e8a6a #e0dfb3
#c8ad8d #a08a6e #ddc5a6 #8f7659 #eaddc8
#e0d0b0 #c2b193 #f1ecde #b39f80 #f5f0e5
#bdb9c3 #9c98a9 #d6d2d9 #8f8b9c #e5e1e5
#e8edf0 #c5d2dc #f8faf9 #b7c8d8 #ffffff
#b5d5dd #92bbcb #d8ecf0 #86b0c2 #f2f9f9
#908187 #74676e #a99aa0 #685b64 #bcadb2
#8f8174 #72665f #a89b8d #665b56 #b8ab9d
#869b7c #687f6b #a0b494 #5c7464 #b6c6a6
#a39277 #84755f #bcab8f #74664f #cbbca1
#9b93a6 #7d768c #b6afc0 #6c6580 #cac4d2
#a84a44 #834852 #d6aa9a #6b3748 #f0e8da
#527d8c #426a7a #7da7ae #3a6072 #d6e7e2
#6f9fa6 #5c8d97 #93bcbe #4f7f8b #d6e7e2
#a8a3b3 #88849a #c4bfcd #7a7690 #d9d4dc
`;
export const DEFAULT_PALETTE = [...new Set([...GROUND_ROWS.trim().split(/\s+/), '#54806c', '#2b2338', '#fbf6e4', '#fffdf6', '#b5810c', '#f8d030', '#c4302f'])];

const USAGE = `Usage:
  node tools/visual-check.mjs --before <dir> --after <dir> [options]
  node tools/visual-check.mjs --pair <before.png> <after.png> [options]
  node tools/visual-check.mjs --stats <png...> [--json]
  node tools/visual-check.mjs --verify <manifest.json> [--json]
  node tools/visual-check.mjs --help

Options:
  --before <dir>            baseline screenshot set directory (read-only)
  --after <dir>             candidate screenshot set directory (read-only)
  --pair <a.png> <b.png>    compare one pair of PNGs
  --stats <png...>          print PNG stats and hashes only
  --verify <manifest.json>  re-hash and re-audit a written manifest (pure Node)
  --expect <WxH,...>        allowed dimensions, e.g. 1280x800,360x640,844x390
  --require-diff <pct>      every pair must change >= pct percent of pixels
  --max-diff <pct>          every pair must change <= pct percent of pixels
  --require-identical       every pair must have identical SHA-256
  --threshold <n>           per-channel changed threshold (default 16)
  --heat <n>                n x n heat grid printed per pair (default 0)
  --palette <csv>           palette proximity probe, e.g. "#9cbd84,#527d8c"
  --actor-floor <share>     minimum centre-box actor share for game shots (default 0.005)
  --ink <hex>               declared ink colour for the outline probe (default #2b2338)
  --before-meta <file>      meta.json for the before set (default <before>/meta.json)
  --after-meta <file>       meta.json for the after set (default <after>/meta.json)
  --no-meta                 ignore meta.json (no contrast audit, no comparability proof)
  --skip-contrast           keep comparability but skip the WCAG contrast audit
  --allow-uncomparable      allow --require-diff without matching scene fields
  --write-manifest <file>   write a pokeio-screenshots/1 manifest JSON
  --json                    emit one JSON document on stdout
  --help                    print this help and exit 0`;

class UsageError extends Error {}

// ---------- small numeric / string helpers ----------

const round2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
const round3 = v => Math.round((v + Number.EPSILON) * 1000) / 1000;
const round4 = v => Math.round((v + Number.EPSILON) * 10000) / 10000;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const hex8 = n => (n >>> 0).toString(16).padStart(8, '0');
const fmtPct = v => {
  const s = Number(v).toFixed(3);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
};

// ---------- CRC32 (IEEE, reflected, init/final 0xffffffff) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf, start = 0, end = buf.length) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- PNG decoder (8-bit RGB/RGBA, non-interlaced, filters 0-4, CRC-checked) ----------

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(input) {
  if (!(input instanceof Uint8Array)) throw new Error('decodePng expects a Buffer or Uint8Array');
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('missing PNG signature');
  const chunks = [];
  const idat = [];
  let ihdr = null;
  let sawIend = false;
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    if (off + 12 + len > buf.length) throw new Error(`truncated ${type} chunk`);
    const stored = buf.readUInt32BE(off + 8 + len);
    const computed = crc32(buf, off + 4, off + 8 + len);
    if (stored !== computed) throw new Error(`CRC mismatch in ${type} chunk at ${off}: stored ${hex8(stored)} computed ${hex8(computed)}`);
    const data = buf.subarray(off + 8, off + 8 + len);
    chunks.push({ type, length: len, offset: off });
    if (chunks.length === 1 && type !== 'IHDR') throw new Error(`missing IHDR chunk (first chunk is ${type})`);
    if (type === 'IHDR') {
      if (ihdr || len !== 13) throw new Error(`invalid IHDR chunk length ${len}`);
      ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colorType: data[9], compression: data[10], filter: data[11], interlace: data[12] };
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) throw new Error('no IEND chunk');
  if (!ihdr) throw new Error('missing IHDR chunk');
  const { width, height, depth, colorType, compression, filter, interlace } = ihdr;
  if (!width || !height) throw new Error(`invalid dimensions ${width}x${height}`);
  if (depth !== 8) throw new Error(`unsupported bit depth ${depth} (only 8-bit)`);
  if (colorType !== 2 && colorType !== 6) throw new Error(`unsupported colour type ${colorType} (only 2 RGB and 6 RGBA)`);
  if (compression !== 0 || filter !== 0) throw new Error('unsupported PNG compression/filter method');
  if (interlace !== 0) throw new Error('interlaced PNG (Adam7) not supported');
  if (!idat.length) throw new Error('missing IDAT chunk');
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat));
  } catch (err) {
    throw new Error(`invalid zlib stream: ${err.message}`);
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const expected = height * (stride + 1);
  if (raw.length !== expected) throw new Error(`inflated size ${raw.length} != expected ${expected}`);
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const f = raw[rowStart];
    const line = raw.subarray(rowStart + 1, rowStart + 1 + stride);
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    if (f === 0) {
      line.copy(cur);
    } else if (f === 1) {
      for (let i = 0; i < stride; i++) cur[i] = (line[i] + (i >= channels ? cur[i - channels] : 0)) & 255;
    } else if (f === 2) {
      if (prev) for (let i = 0; i < stride; i++) cur[i] = (line[i] + prev[i]) & 255;
      else line.copy(cur);
    } else if (f === 3) {
      for (let i = 0; i < stride; i++) cur[i] = (line[i] + (((i >= channels ? cur[i - channels] : 0) + (prev ? prev[i] : 0)) >> 1)) & 255;
    } else if (f === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? cur[i - channels] : 0;
        const b = prev ? prev[i] : 0;
        const c = prev && i >= channels ? prev[i - channels] : 0;
        cur[i] = (line[i] + paeth(a, b, c)) & 255;
      }
    } else {
      throw new Error(`invalid filter type ${f} on row ${y}`);
    }
  }
  const seen = new Set();
  for (let i = 0; i < raw.length; i++) seen.add(raw[i]);
  return { width, height, channels, depth, colorType, data: out, chunks, distinctIdatBytes: seen.size };
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// Per-image cache: luma plane, exact-colour histogram and channel/saturation sums computed once.
const INFO = new WeakMap();
function imageInfo(img) {
  let info = INFO.get(img);
  if (info) return info;
  const { width: w, height: h, channels: ch, data } = img;
  const n = w * h;
  const lum = new Float64Array(n);
  const hist = new Map();
  let sumR = 0,
    sumG = 0,
    sumB = 0,
    sumSat = 0;
  for (let p = 0, i = 0; p < n; p++, i += ch) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2];
    lum[p] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const key = (r << 16) | (g << 8) | b;
    hist.set(key, (hist.get(key) || 0) + 1);
    sumR += r;
    sumG += g;
    sumB += b;
    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (mx) sumSat += (mx - mn) / mx;
  }
  info = { lum, hist, n, sumR, sumG, sumB, sumSat };
  INFO.set(img, info);
  return info;
}

function statsOf(buf, img) {
  const info = imageInfo(img);
  const { lum, hist, n } = info;
  const q = new Map();
  for (const [key, count] of hist) {
    const bin = ((((key >> 16) & 255) >> 3) << 10) | ((((key >> 8) & 255) >> 3) << 5) | ((key & 255) >> 3);
    q.set(bin, (q.get(bin) || 0) + count);
  }
  const topColours = [...q.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 5)
    .map(([bin, count]) => {
      const r = ((bin >> 10) & 31) << 3,
        g = ((bin >> 5) & 31) << 3,
        b = (bin & 31) << 3;
      return { hex: '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''), pct: round2((100 * count) / n) };
    });
  const gray = new Uint32Array(256);
  let dark = 0,
    sumLuma = 0;
  for (let p = 0; p < n; p++) {
    const l = lum[p];
    sumLuma += l;
    gray[Math.round(l)]++;
    if (l < 64) dark++;
  }
  let grayDistinct = 0,
    entropy = 0;
  for (let i = 0; i < 256; i++) {
    const c = gray[i];
    if (!c) continue;
    grayDistinct++;
    const pr = c / n;
    entropy -= pr * Math.log2(pr);
  }
  // darkEdgeSharePct: dark pixels (luma < 64) that have a 4-neighbour with luma >= 180.
  let darkEdge = 0;
  const w = img.width,
    h = img.height;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = row + x;
      if (lum[p] >= 64) continue;
      if ((x > 0 && lum[p - 1] >= 180) || (x < w - 1 && lum[p + 1] >= 180) || (y > 0 && lum[p - w] >= 180) || (y < h - 1 && lum[p + w] >= 180)) darkEdge++;
    }
  }
  return {
    bytes: buf ? buf.length : 0,
    width: img.width,
    height: img.height,
    channels: img.channels,
    depth: img.depth,
    colorType: img.colorType,
    crcOk: true,
    pixels: n,
    exactColours: hist.size,
    quantColours: q.size,
    topColours,
    meanRgb: { r: round2(info.sumR / n), g: round2(info.sumG / n), b: round2(info.sumB / n) },
    meanLuma: round2(sumLuma / n),
    meanSaturation: round4(info.sumSat / n),
    lumaEntropyBits: round4(entropy),
    grayDistinct,
    darkSharePct: round3((100 * dark) / n),
    darkEdgeSharePct: round3((100 * darkEdge) / n),
    distinctIdatBytes: img.distinctIdatBytes ?? 0,
    sha256: buf ? sha256(buf) : '',
  };
}

// Accepts a PNG Buffer/Uint8Array or a file path string.
export function pngStats(input) {
  let buf = null;
  let img;
  if (typeof input === 'string') {
    buf = fs.readFileSync(input);
    img = decodePng(buf);
  } else if (input instanceof Uint8Array) {
    buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    img = decodePng(buf);
  } else if (input && typeof input === 'object' && input.data && input.width && input.height) {
    img = input;
  } else {
    throw new Error('pngStats expects a PNG Buffer or file path');
  }
  return statsOf(buf, img);
}

// ---------- block-average luma grid + perceptual hashes ----------

export function lumaGrid(img, gx, gy) {
  const info = imageInfo(img);
  const { width: w, height: h } = img;
  const lum = info.lum;
  const out = new Float64Array(gx * gy);
  for (let j = 0; j < gy; j++) {
    const ya = Math.min(h - 1, Math.floor((j * h) / gy));
    const yb = Math.max(ya + 1, Math.min(h, Math.floor(((j + 1) * h) / gy)));
    for (let i = 0; i < gx; i++) {
      const xa = Math.min(w - 1, Math.floor((i * w) / gx));
      const xb = Math.max(xa + 1, Math.min(w, Math.floor(((i + 1) * w) / gx)));
      let sum = 0,
        count = 0;
      for (let y = ya; y < yb; y++) {
        const base = y * w;
        for (let x = xa; x < xb; x++) {
          sum += lum[base + x];
          count++;
        }
      }
      out[j * gx + i] = count ? sum / count : lum[ya * w + xa];
    }
  }
  return out;
}

export function dhash64(img) {
  const g = lumaGrid(img, 9, 8);
  let hex = '';
  let nib = 0;
  let n = 0;
  for (let j = 0; j < 8; j++) {
    for (let i = 0; i < 8; i++) {
      nib = (nib << 1) | (g[j * 9 + i] > g[j * 9 + i + 1] ? 1 : 0);
      if (++n === 4) {
        hex += nib.toString(16);
        nib = 0;
        n = 0;
      }
    }
  }
  return { bits: 64, hex };
}

export function ahash32(img) {
  const g = lumaGrid(img, 32, 32);
  let sum = 0;
  for (let k = 0; k < g.length; k++) sum += g[k];
  const mean = sum / g.length;
  let hex = '';
  let nib = 0;
  let n = 0;
  for (let k = 0; k < g.length; k++) {
    nib = (nib << 1) | (g[k] > mean ? 1 : 0);
    if (++n === 4) {
      hex += nib.toString(16);
      nib = 0;
      n = 0;
    }
  }
  return { bits: 1024, hex, mean };
}

const POP4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
export function hammingHex(a, b) {
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  if (x.length !== y.length) throw new Error(`hammingHex length mismatch ${x.length} vs ${y.length}`);
  let d = 0;
  for (let i = 0; i < x.length; i++) {
    const va = parseInt(x[i], 16);
    const vb = parseInt(y[i], 16);
    if (Number.isNaN(va) || Number.isNaN(vb)) throw new Error(`hammingHex expects hex strings, got "${a}" and "${b}"`);
    d += POP4[va ^ vb];
  }
  return d;
}

// ---------- pixel diff ----------

export function diffImages(a, b, { threshold = 16, grid = ZONE_GRID } = {}) {
  const aw = a.width,
    ah = a.height,
    bw = b.width,
    bh = b.height;
  if (aw !== bw || ah !== bh) throw new Error(`dimension mismatch ${aw}x${ah} vs ${bw}x${bh}`);
  const g = Math.floor(Number(grid));
  if (!(g >= 1)) throw new Error(`invalid grid ${grid}`);
  const ad = a.data,
    bd = b.data,
    ac = a.channels ?? 3,
    bc = b.channels ?? 3;
  const zs = g * g;
  const zChanged = new Float64Array(zs),
    zTotal = new Float64Array(zs),
    zSum = new Float64Array(zs);
  let changed = 0,
    sum = 0;
  for (let y = 0; y < ah; y++) {
    const row = Math.min(g - 1, Math.floor((y * g) / ah));
    let ai = y * aw * ac;
    let bi = y * aw * bc;
    for (let x = 0; x < aw; x++, ai += ac, bi += bc) {
      const dr = Math.abs(ad[ai] - bd[bi]);
      const dg = Math.abs(ad[ai + 1] - bd[bi + 1]);
      const db = Math.abs(ad[ai + 2] - bd[bi + 2]);
      const mx = dr > dg ? (dr > db ? dr : db) : dg > db ? dg : db;
      const mean = (dr + dg + db) / 3;
      const z = row * g + Math.min(g - 1, Math.floor((x * g) / aw));
      zTotal[z]++;
      zSum[z] += mean;
      sum += mean;
      if (mx > threshold) {
        changed++;
        zChanged[z]++;
      }
    }
  }
  const zones = [];
  for (let z = 0; z < zs; z++) {
    zones.push({
      changedPct: zTotal[z] ? round3((100 * zChanged[z]) / zTotal[z]) : 0,
      meanAbs: zTotal[z] ? round3(zSum[z] / zTotal[z]) : 0,
      changedPixels: zChanged[z],
      totalPixels: zTotal[z],
    });
  }
  const total = aw * ah;
  return { changedPct: round3((100 * changed) / total), meanAbs: round3(sum / total), changedPixels: changed, totalPixels: total, zones };
}

// ---------- CSS colours, WCAG contrast ----------

function parseHex(str) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(str).trim());
  if (!m) return null;
  const h = m[1].toLowerCase();
  if (h.length === 3 || h.length === 4) {
    const r = parseInt(h[0] + h[0], 16),
      g = parseInt(h[1] + h[1], 16),
      b = parseInt(h[2] + h[2], 16);
    const a = h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1;
    return [r, g, b, round4(a)];
  }
  const r = parseInt(h.slice(0, 2), 16),
    g = parseInt(h.slice(2, 4), 16),
    b = parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  return [r, g, b, round4(a)];
}

export function parseCssColor(str) {
  if (str == null) return null;
  if (Array.isArray(str)) {
    if (str.length < 3 || !str.slice(0, 3).every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    const a = str.length > 3 && Number.isFinite(str[3]) ? str[3] : 1;
    return [clamp(str[0], 0, 255), clamp(str[1], 0, 255), clamp(str[2], 0, 255), clamp(a, 0, 1)];
  }
  const s = String(str).trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return [0, 0, 0, 0];
  if (s === 'white') return [255, 255, 255, 1];
  if (s === 'black') return [0, 0, 0, 1];
  if (s[0] === '#') return parseHex(s);
  const m = /^rgba?\(([^()]*)\)$/.exec(s);
  if (!m) return null;
  const inner = m[1].trim();
  let chan;
  let alphaStr = null;
  if (inner.includes(',')) {
    const parts = inner.split(',').map(p => p.trim());
    if (parts.length !== 3 && parts.length !== 4) return null;
    chan = parts.slice(0, 3);
    if (parts.length === 4) alphaStr = parts[3];
  } else {
    const slash = inner.split('/');
    if (slash.length > 2) return null;
    chan = slash[0].trim().split(/\s+/);
    if (chan.length !== 3) return null;
    if (slash.length === 2) alphaStr = slash[1].trim();
  }
  const token = /^[+-]?(\d+\.?\d*|\.\d+)%?$/;
  const rgb = [];
  for (const c of chan) {
    if (!token.test(c)) return null;
    const pct = c.endsWith('%');
    const v = parseFloat(c);
    if (!Number.isFinite(v)) return null;
    rgb.push(Math.round(clamp(pct ? (v / 100) * 255 : v, 0, 255)));
  }
  let alpha = 1;
  if (alphaStr != null) {
    if (!token.test(alphaStr)) return null;
    const pct = alphaStr.endsWith('%');
    const v = parseFloat(alphaStr);
    if (!Number.isFinite(v)) return null;
    alpha = clamp(pct ? v / 100 : v, 0, 1);
  }
  return [rgb[0], rgb[1], rgb[2], round4(alpha)];
}

const srgbLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function relativeLuminance(rgb) {
  const c = parseCssColor(rgb);
  if (!c) return null;
  return 0.2126 * srgbLinear(c[0] / 255) + 0.7152 * srgbLinear(c[1] / 255) + 0.0722 * srgbLinear(c[2] / 255);
}

// Translucent fg is composited over the bg; translucent bg is first composited over white.
export function contrastRatio(fg, bg) {
  const f = parseCssColor(fg);
  const b = parseCssColor(bg);
  if (!f || !b) return null;
  let b3 = [b[0], b[1], b[2]];
  if (b[3] < 1) b3 = b3.map(v => v * b[3] + 255 * (1 - b[3]));
  let f3 = [f[0], f[1], f[2]];
  if (f[3] < 1) f3 = f3.map((v, i) => v * f[3] + b3[i] * (1 - f[3]));
  const l1 = relativeLuminance(f3);
  const l2 = relativeLuminance(b3);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return round2((hi + 0.05) / (lo + 0.05));
}

export function auditContrast(samples, { normal = 4.5, large = 3 } = {}) {
  const list = Array.isArray(samples) ? samples : [];
  return list.map(s => {
    const fontSizePx = Number(s?.fontSizePx) || 0;
    const fontWeight = Number(s?.fontWeight) || 400;
    const isLarge = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
    const required = isLarge ? large : normal;
    const ratio = s && s.bg != null ? contrastRatio(s.fg, s.bg) : null;
    const verdict = ratio == null ? 'SKIP' : ratio >= required ? 'PASS' : 'FAIL';
    return { selector: s?.selector ?? '', text: s?.text ?? '', fg: s?.fg ?? null, bg: s?.bg ?? null, fontSizePx, fontWeight, large: isLarge, ratio, required, verdict };
  });
}

// Coarse PNG-only fallback: 10th vs 90th percentile luma inside the rect, treated as grayscale sRGB.
// Indicative only; never used for pass/fail (the DOM contrast samples from meta.json are authoritative).
export function regionContrast(img, { x = 0, y = 0, w = img.width, h = img.height } = {}) {
  const info = imageInfo(img);
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(img.width, Math.floor(x + w));
  const y1 = Math.min(img.height, Math.floor(y + h));
  const vals = [];
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) vals.push(info.lum[yy * img.width + xx]);
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  const p10 = vals[Math.floor(0.1 * (vals.length - 1))];
  const p90 = vals[Math.floor(0.9 * (vals.length - 1))];
  const l1 = srgbLinear(clamp(p10 / 255, 0, 1));
  const l2 = srgbLinear(clamp(p90 / 255, 0, 1));
  return { p10: round3(p10), p90: round3(p90), ratio: round2((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)), pixels: vals.length };
}

// ---------- palette + centre-box actor probes ----------

function parsePaletteEntries(input) {
  let items;
  if (typeof input === 'string') items = input.split(',');
  else if (Array.isArray(input)) items = input;
  else throw new Error('palette must be a CSV string or an array of #rrggbb colours');
  const out = [];
  for (const raw of items) {
    const s = String(raw).trim();
    if (!s) continue;
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) throw new Error(`invalid palette colour "${s}" (expected #rrggbb or #rgb)`);
    const [r, g, b] = parseHex(s);
    out.push({ hex: '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''), rgb: [r, g, b] });
  }
  return out;
}

// Near = Euclidean RGB distance sqrt(dr^2 + dg^2 + db^2) <= tolerance from any palette colour.
// Exact = pixel RGB identical to a palette colour. perColour counts pixels near each palette entry.
export function paletteShare(img, paletteHexOrArray, tolerance = DEFAULT_TOLERANCE) {
  const pal = parsePaletteEntries(paletteHexOrArray);
  if (!pal.length) throw new Error('palette is empty');
  const tol = Number(tolerance);
  if (!Number.isFinite(tol) || tol < 0) throw new Error(`invalid palette tolerance ${tolerance}`);
  const tol2 = tol * tol;
  const info = imageInfo(img);
  const n = info.n;
  const exactKeys = new Set(pal.map(p => (p.rgb[0] << 16) | (p.rgb[1] << 8) | p.rgb[2]));
  let near = 0,
    exact = 0;
  const per = new Array(pal.length).fill(0);
  for (const [key, count] of info.hist) {
    const r = (key >> 16) & 255,
      g = (key >> 8) & 255,
      b = key & 255;
    let nearAny = false;
    for (let i = 0; i < pal.length; i++) {
      const p = pal[i].rgb;
      const dr = r - p[0],
        dg = g - p[1],
        db = b - p[2];
      if (dr * dr + dg * dg + db * db <= tol2) {
        nearAny = true;
        per[i] += count;
      }
    }
    if (nearAny) near += count;
    if (exactKeys.has(key)) exact += count;
  }
  return {
    sharePct: round3((100 * near) / n),
    exactSharePct: round3((100 * exact) / n),
    perColour: pal.map((p, i) => ({ hex: p.hex, sharePct: round3((100 * per[i]) / n) })),
  };
}

export function centreBox(img) {
  const w = Math.max(1, Math.floor(img.width * 0.5));
  const h = Math.max(1, Math.floor(img.height * 0.5));
  return { x: Math.floor((img.width - w) / 2), y: Math.floor((img.height - h) / 2), w, h };
}

// One pass over the centre-box colour histogram. Actor pixel = outside every palette colour beyond
// tolerance, OR HP-bar green (Euclidean <= 24 from hpGreen, or green-dominant g>=120 && g>r*1.25 && g>b*1.15 for
// pixels outside the declared palette).
function centreMetrics(img, { palette = null, tolerance = DEFAULT_TOLERANCE, ink = INK, hpGreen = HP_GREEN } = {}) {
  const pal = palette && palette.length ? parsePaletteEntries(palette) : [];
  const hp = parseCssColor(hpGreen);
  const inkRgb = parseCssColor(ink);
  if (!hp || !inkRgb) throw new Error('invalid ink or hpGreen colour');
  const tol = Number(tolerance);
  if (!Number.isFinite(tol) || tol < 0) throw new Error(`invalid palette tolerance ${tolerance}`);
  const tol2 = tol * tol;
  const box = centreBox(img);
  const { width: iw, channels: ch, data } = img;
  const hist = new Map();
  for (let y = box.y; y < box.y + box.h; y++) {
    let i = (y * iw + box.x) * ch;
    for (let x = 0; x < box.w; x++, i += ch) {
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      hist.set(key, (hist.get(key) || 0) + 1);
    }
  }
  const boxPixels = box.w * box.h;
  const exactKeys = new Set(pal.map(p => (p.rgb[0] << 16) | (p.rgb[1] << 8) | p.rgb[2]));
  const inkKey = (Math.round(inkRgb[0]) << 16) | (Math.round(inkRgb[1]) << 8) | Math.round(inkRgb[2]);
  let near = 0,
    exact = 0,
    outline = 0,
    white = 0,
    actorPixels = 0,
    hpPixels = 0,
    outsidePixels = 0;
  const q4 = new Map();
  for (const [key, count] of hist) {
    const r = (key >> 16) & 255,
      g = (key >> 8) & 255,
      b = key & 255;
    let outside = false;
    if (pal.length) {
      outside = true;
      for (const p of pal) {
        const dr = r - p.rgb[0],
          dg = g - p.rgb[1],
          db = b - p.rgb[2];
        if (dr * dr + dg * dg + db * db <= tol2) {
          outside = false;
          near += count;
          break;
        }
      }
    }
    if (exactKeys.has(key)) exact += count;
    if (key === inkKey) outline += count;
    if (key === 0xffffff) white += count;
    const dh0 = r - hp[0],
      dh1 = g - hp[1],
      dh2 = b - hp[2];
    // The green-dominant fallback only applies to pixels outside the declared palette, so muted terrain greens
    // (e.g. GRASS shade #7da173, accent #6d9370) can never masquerade as an HP bar.
    const hpMatch = dh0 * dh0 + dh1 * dh1 + dh2 * dh2 <= 576 || ((!pal.length || outside) && g >= 120 && g > r * 1.25 && g > b * 1.15);
    if (outside) outsidePixels += count;
    if (hpMatch) hpPixels += count;
    if (outside || hpMatch) actorPixels += count;
    const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    q4.set(bin, (q4.get(bin) || 0) + count);
  }
  // R1 clusters: 4-bit quant bins holding at least 0.1% of the centre-box pixels.
  let clusters = 0;
  for (const c of q4.values()) if (c / boxPixels >= 0.001) clusters++;
  return {
    box,
    boxPixels,
    actorPixels,
    paletteCoverage: round4(near / boxPixels),
    exactPaletteShare: round4(exact / boxPixels),
    clusters,
    outlineShare: round4(outline / boxPixels),
    whiteShare: round4(white / boxPixels),
    actorShare: round4(actorPixels / boxPixels),
    hpGreenShare: round4(hpPixels / boxPixels),
    outsidePaletteShare: round4(outsidePixels / boxPixels),
  };
}

export function actorShare(img, { palette = null, tolerance = DEFAULT_TOLERANCE, hpGreen = HP_GREEN } = {}) {
  const empty = palette == null || (typeof palette === 'string' && !palette.trim()) || (Array.isArray(palette) && !palette.length);
  const pal = empty ? [] : parsePaletteEntries(palette).map(p => p.hex);
  const m = centreMetrics(img, { palette: pal, tolerance, hpGreen });
  return {
    box: m.box,
    boxPixels: m.boxPixels,
    actorPixels: m.actorPixels,
    actorShare: m.actorShare,
    hpGreenShare: m.hpGreenShare,
    outsidePaletteShare: m.outsidePaletteShare,
  };
}

// Full pair record from two PNG files/buffers: stats, hashes, diff and optional palette probe.
export function comparePng(beforeInput, afterInput, { threshold = 16, grid = ZONE_GRID, palette = null, tolerance = DEFAULT_TOLERANCE } = {}) {
  const load = input => {
    const buf = typeof input === 'string' ? fs.readFileSync(input) : Buffer.isBuffer(input) ? input : Buffer.from(input);
    const img = decodePng(buf);
    return { img, stats: statsOf(buf, img) };
  };
  const a = load(beforeInput);
  const b = load(afterInput);
  const diff = diffImages(a.img, b.img, { threshold, grid });
  const dhb = dhash64(a.img).hex;
  const dha = dhash64(b.img).hex;
  const ahb = ahash32(a.img).hex;
  const aha = ahash32(b.img).hex;
  let pal = null;
  if (palette && (Array.isArray(palette) ? palette.length : String(palette).trim())) {
    const sb = paletteShare(a.img, palette, tolerance);
    const sa = paletteShare(b.img, palette, tolerance);
    pal = { tolerance, shareBefore: sb.sharePct, shareAfter: sa.sharePct, exactBefore: sb.exactSharePct, exactAfter: sa.exactSharePct };
  }
  return {
    before: a.stats,
    after: b.stats,
    dhash: { before: dhb, after: dha, hamming: hammingHex(dhb, dha), bits: 64 },
    ahash: { before: ahb, after: aha, hamming: hammingHex(ahb, aha), bits: 1024 },
    diff,
    palette: pal,
  };
}

// ---------- meta.json comparability + contrast ----------

const TOP_META_FIELDS = [
  ['seed', m => m.seed],
  ['starter', m => m.starter],
  ['frames', m => m.frames],
  ['font.loaded', m => m.font?.loaded],
  ['font.fallback', m => m.font?.fallback],
  ['virtualStepMs', m => m.virtualStepMs],
];
const SHOT_META_FIELDS = [
  ['width', s => s.width],
  ['height', s => s.height],
  ['dpr', s => s.dpr],
  ['mobile', s => s.mobile],
  ['frames', s => s.frames],
  ['seed', s => s.seed],
  ['starter', s => s.starter],
  ['where', s => s.where],
  ['media.reducedMotion', s => s.media?.reducedMotion],
  ['media.pointerCoarse', s => s.media?.pointerCoarse],
];

// Scene equality: meta values may be primitives or plain objects/maps (e.g. top-level frames = {start:64, game:200}),
// so compare by canonical value instead of reference. Key order inside objects is irrelevant.
function sameMetaValue(a, b) {
  if (a === b) return true;
  if (a == null || b == null || typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  const norm = v => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map(k => [k, norm(v[k])]),
      );
    return v;
  };
  try {
    return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
  } catch {
    return false;
  }
}

function checkComparable(metaA, metaB, name, missingReason) {
  const reasons = [];
  if (!metaA || !metaB) return { comparable: false, reasons: [missingReason], beforeShot: null, afterShot: null };
  for (const [field, get] of TOP_META_FIELDS) {
    const x = get(metaA);
    const y = get(metaB);
    if (!sameMetaValue(x, y)) reasons.push(`${field} before=${JSON.stringify(x ?? null)} after=${JSON.stringify(y ?? null)}`);
  }
  const sa = Array.isArray(metaA.shots) ? (metaA.shots.find(s => s && s.name === name) ?? null) : null;
  const sb = Array.isArray(metaB.shots) ? (metaB.shots.find(s => s && s.name === name) ?? null) : null;
  if (!sa) reasons.push(`before meta shot missing for ${name}`);
  if (!sb) reasons.push(`after meta shot missing for ${name}`);
  if (sa && sb) {
    for (const [field, get] of SHOT_META_FIELDS) {
      const x = get(sa);
      const y = get(sb);
      if (!sameMetaValue(x, y)) reasons.push(`shot.${field} before=${JSON.stringify(x ?? null)} after=${JSON.stringify(y ?? null)}`);
    }
  }
  return { comparable: reasons.length === 0, reasons, beforeShot: sa, afterShot: sb };
}

function emptyContrast() {
  return { samples: [], pass: 0, fail: 0, skip: 0 };
}

function runContrast(meta) {
  const raw = [];
  if (meta && Array.isArray(meta.shots)) {
    for (const shot of meta.shots) {
      const list = Array.isArray(shot?.dom?.contrast) ? shot.dom.contrast : [];
      for (const c of list) raw.push({ shot: shot.name ?? '', ...c });
    }
  }
  const audited = auditContrast(raw);
  const samples = audited.map((e, i) => ({ shot: raw[i].shot ?? '', ...e }));
  const out = { samples, pass: 0, fail: 0, skip: 0 };
  for (const s of samples) out[s.verdict === 'PASS' ? 'pass' : s.verdict === 'FAIL' ? 'fail' : 'skip']++;
  return out;
}

// ---------- pair evaluation + output lines ----------

function loadSetShot(filePath, name, meta, palette, ink) {
  const buf = fs.readFileSync(filePath);
  const img = decodePng(buf);
  const stats = statsOf(buf, img);
  const metaShot = meta && Array.isArray(meta.shots) ? (meta.shots.find(s => s && s.name === name) ?? null) : null;
  const metrics = centreMetrics(img, { palette, tolerance: DEFAULT_TOLERANCE, ink });
  return { name, path: filePath, buf, img, stats, metaShot, metrics, dhash: dhash64(img).hex };
}

function evaluatePair({ name, before: a, after: b, opts, palette, metaA, metaB, metaReason, dirMode }) {
  const failures = [];
  const sizeA = `${a.stats.width}x${a.stats.height}`;
  const sizeB = `${b.stats.width}x${b.stats.height}`;
  const dimsMatch = a.stats.width === b.stats.width && a.stats.height === b.stats.height;
  const identical = a.stats.sha256 === b.stats.sha256;
  if (opts.expectSet) {
    if (!opts.expectSet.has(sizeA)) failures.push(`size ${sizeA} not in --expect`);
    if (!opts.expectSet.has(sizeB)) failures.push(`size ${sizeB} not in --expect`);
  }
  if (!dimsMatch) failures.push(`dimension mismatch ${sizeA} vs ${sizeB}`);
  if (opts.requireIdentical && !identical) failures.push('sha256 differs');

  const metaExpected = dirMode || !!(opts.beforeMeta || opts.afterMeta);
  const cmp = checkComparable(metaA, metaB, name, metaReason);
  const comparable = metaExpected ? cmp.comparable : null;
  if (comparable === false && opts.requireDiff != null && !opts.allowUncomparable) failures.push(`uncomparable: ${cmp.reasons[0]}`);

  let diff = null;
  let heat = null;
  if (dimsMatch) {
    diff = diffImages(a.img, b.img, { threshold: opts.threshold, grid: ZONE_GRID });
    if (opts.heat > 0) heat = opts.heat === ZONE_GRID ? diff : diffImages(a.img, b.img, { threshold: opts.threshold, grid: opts.heat });
    if (opts.requireDiff != null && diff.changedPct < opts.requireDiff) failures.push(`changed_pct ${diff.changedPct} < required ${opts.requireDiff}`);
    if (opts.maxDiff != null && diff.changedPct > opts.maxDiff) failures.push(`changed_pct ${diff.changedPct} > max ${opts.maxDiff}`);
  }
  const ahB = ahash32(a.img);
  const ahA = ahash32(b.img);
  const dHashDist = dimsMatch ? hammingHex(a.dhash, b.dhash) : null;
  const aHashDist = dimsMatch ? hammingHex(ahB.hex, ahA.hex) : null;

  let pal = null;
  if (palette && palette.length) {
    const sb = paletteShare(a.img, palette, DEFAULT_TOLERANCE);
    const sa = paletteShare(b.img, palette, DEFAULT_TOLERANCE);
    pal = { tolerance: DEFAULT_TOLERANCE, shareBefore: sb.sharePct, shareAfter: sa.sharePct, exactBefore: sb.exactSharePct, exactAfter: sa.exactSharePct };
  }

  let actor = null;
  let actorGate = null;
  if (GAME_SHOTS.has(name)) {
    const rawAfter = b.metrics.actorPixels / b.metrics.boxPixels;
    const pass = rawAfter + 1e-12 >= opts.actorFloor;
    actorGate = pass ? 'PASS' : 'FAIL';
    actor = {
      box: b.metrics.box,
      required: opts.actorFloor,
      before: { actorShare: a.metrics.actorShare, hpGreenShare: a.metrics.hpGreenShare, outsidePaletteShare: a.metrics.outsidePaletteShare },
      after: { actorShare: b.metrics.actorShare, hpGreenShare: b.metrics.hpGreenShare, outsidePaletteShare: b.metrics.outsidePaletteShare },
    };
    if (dirMode && !pass) failures.push(`actor share ${b.metrics.actorShare} < ${opts.actorFloor}`);
  }

  const verdict = failures.length ? 'FAIL' : 'PASS';
  return {
    file: name,
    size: sizeB,
    sizeBefore: sizeA,
    sizeAfter: sizeB,
    dimsMatch,
    identical,
    changedPct: diff ? diff.changedPct : null,
    meanAbs: diff ? diff.meanAbs : null,
    changedPixels: diff ? diff.changedPixels : null,
    totalPixels: diff ? diff.totalPixels : null,
    zones: diff ? diff.zones : [],
    heat: heat ? heat.zones : null,
    dhash: { before: a.dhash, after: b.dhash, hamming: dHashDist, bits: 64 },
    ahash: { before: ahB.hex, after: ahA.hex, hamming: aHashDist, bits: 1024 },
    bytes: { before: a.stats.bytes, after: b.stats.bytes },
    sha256: { before: a.stats.sha256, after: b.stats.sha256 },
    dark: { before: a.stats.darkSharePct, after: b.stats.darkSharePct },
    edge: { before: a.stats.darkEdgeSharePct, after: b.stats.darkEdgeSharePct },
    quant: { before: a.stats.quantColours, after: b.stats.quantColours },
    palette: pal,
    actor,
    actorGate,
    comparable,
    comparableReasons: cmp.reasons,
    failures,
    verdict,
  };
}

function visualLine(rec) {
  const t = [`file=${rec.file}`];
  if (rec.dimsMatch) {
    t.push(`size=${rec.size}`, `changed_pct=${rec.changedPct.toFixed(3)}`, `mean_abs=${rec.meanAbs.toFixed(3)}`);
    t.push(`dhash_before=${rec.dhash.before}`, `dhash_after=${rec.dhash.after}`, `dhash_hamming=${rec.dhash.hamming}/${rec.dhash.bits}`, `ahash_hamming=${rec.ahash.hamming}/${rec.ahash.bits}`);
  } else {
    t.push(`size=${rec.sizeAfter}`, `size_before=${rec.sizeBefore}`, 'changed_pct=na', 'mean_abs=na');
    t.push(`dhash_before=${rec.dhash.before}`, `dhash_after=${rec.dhash.after}`, 'dhash_hamming=na', 'ahash_hamming=na');
  }
  t.push(`bytes_before=${rec.bytes.before}`, `bytes_after=${rec.bytes.after}`, `sha_after=${rec.sha256.after.slice(0, 16)}`);
  t.push(`dark_after=${fmtPct(rec.dark.after)}%`, `edge_after=${fmtPct(rec.edge.after)}%`);
  if (rec.comparable === true) t.push('comparable=yes');
  else if (rec.comparable === false) t.push('comparable=no', 'attributable=NO');
  else t.push('comparable=n/a');
  t.push(`verdict=${rec.verdict}`);
  if (rec.failures.length) t.push(`reason=${JSON.stringify(rec.failures.join('; '))}`);
  return 'VISUAL ' + t.join(' ');
}

function gridLine(label, rec, grid, zones) {
  return `${label} file=${rec.file} grid=${grid} changed_pct=${zones.map(z => z.changedPct.toFixed(3)).join(',')} mean_abs=${zones.map(z => z.meanAbs.toFixed(3)).join(',')}`;
}

function paletteLine(rec) {
  return `PALETTE file=${rec.file} tol=${rec.palette.tolerance} share_before=${fmtPct(rec.palette.shareBefore)}% share_after=${fmtPct(rec.palette.shareAfter)}% exact_before=${fmtPct(rec.palette.exactBefore)}% exact_after=${fmtPct(rec.palette.exactAfter)}% quant_before=${rec.quant.before} quant_after=${rec.quant.after}`;
}

function sceneLine(rec, metaA, metaB) {
  const m = metaB || metaA || {};
  const verdict = rec.comparable === true ? 'YES' : rec.comparable === false ? 'NO' : 'N/A';
  const frames = m.frames && typeof m.frames === 'object' ? JSON.stringify(m.frames) : (m.frames ?? 'na');
  let line = `SCENE-COMPARABLE file=${rec.file} seed=${m.seed ?? 'na'} starter=${m.starter ?? 'na'} frames=${frames} font_loaded=${m.font?.loaded ?? 'na'} verdict=${verdict}`;
  if (rec.comparable === false && rec.comparableReasons.length) line += ` reason=${JSON.stringify(rec.comparableReasons.join('; '))}`;
  return line;
}

function actorLine(rec) {
  return `ACTOR file=${rec.file} box=${rec.actor.box.w}x${rec.actor.box.h} actor_share=${rec.actor.after.actorShare.toFixed(4)} hp_green=${rec.actor.after.hpGreenShare.toFixed(4)} required=${rec.actor.required.toFixed(4)} verdict=${rec.actorGate}`;
}

function contrastLine(setKey, c) {
  const fg = c.fg == null ? 'null' : String(c.fg).replace(/\s+/g, '');
  const bg = c.bg == null ? 'null' : String(c.bg).replace(/\s+/g, '');
  const tail = c.verdict === 'SKIP' ? ' reason="missing or unparseable background"' : '';
  return `CONTRAST set=${setKey} shot=${c.shot} selector=${JSON.stringify(c.selector)} text=${JSON.stringify(c.text)} fg=${fg} bg=${bg} ratio=${c.ratio == null ? 'na' : c.ratio.toFixed(2)} required=${c.required} verdict=${c.verdict}${tail}`;
}

function checkLine(c) {
  return `CHECK id=${c.id} dimension=${JSON.stringify(c.dimension)} verdict=${c.verdict} gating=${c.gating ? 'yes' : 'no'} before=${JSON.stringify(c.before)} after=${JSON.stringify(c.after)} note=${JSON.stringify(c.note ?? '')}`;
}

function pairJson(rec) {
  return {
    file: rec.file,
    size: rec.size ?? null,
    dimsMatch: rec.dimsMatch ?? null,
    identical: rec.identical ?? null,
    changedPct: rec.changedPct ?? null,
    meanAbs: rec.meanAbs ?? null,
    changedPixels: rec.changedPixels ?? null,
    totalPixels: rec.totalPixels ?? null,
    zones: rec.zones ?? [],
    dhash: rec.dhash ?? null,
    ahash: rec.ahash ?? null,
    bytes: rec.bytes ?? null,
    sha256: rec.sha256 ?? null,
    comparable: rec.comparable ?? null,
    comparableReasons: rec.comparableReasons ?? [],
    palette: rec.palette ?? null,
    actor: rec.actor ?? null,
    actorGate: rec.actorGate ?? null,
    failures: rec.failures ?? [],
    verdict: rec.verdict,
  };
}

// ---------- rubric R1-R14 (PNG + meta only) ----------

function metaErrorCount(meta) {
  let n = 0;
  if (Array.isArray(meta?.errors)) n += meta.errors.length;
  else if (typeof meta?.errors === 'number' && meta.errors > 0) n += meta.errors;
  if (typeof meta?.totals?.errors === 'number' && meta.totals.errors > 0) n += meta.totals.errors;
  return n;
}

export function rubricChecks(ctx) {
  const { sets, pairs, palette, actorFloor, requireDiff } = ctx;
  const beforeShots = new Map(sets.before.shots.map(s => [s.name, s]));
  const afterShots = new Map(sets.after.shots.map(s => [s.name, s]));
  const gamePairs = pairs.filter(p => GAME_SHOTS.has(p.file) && p.dimsMatch);
  const checks = [];
  const add = (id, dimension, probe, threshold, before, after, verdict, note = '') => checks.push({ id, dimension, probe, threshold, before, after, verdict, gating: HARD_CHECKS.has(id), note });

  // R1 palette cohesion: centre-box near/exact share + 4-bit clusters (>=0.1% of box pixels) on game-like shots.
  // Non-gating, thresholds calibrated from the V1 after measurements (the centre box contains third-party sprite
  // pixels, actor ink/shadow blends and anti-aliased labels that are outside the 27-colour declared palette):
  // v1/after measured near 0.8066-0.8368, exact 0.5616-0.5996, clusters 29-61; v1/before near <= 0.1608,
  // exact <= 0.0001. Bounds: near >= 0.70, exact >= 0.45, clusters <= 80.
  const paletteAgg = key => {
    const list = sets[key].shots.filter(s => GAME_SHOTS.has(s.name));
    if (!list.length) return null;
    return {
      nearShare: Math.min(...list.map(s => s.metrics.paletteCoverage)),
      exactShare: Math.min(...list.map(s => s.metrics.exactPaletteShare)),
      clusters: Math.max(...list.map(s => s.metrics.clusters)),
      shots: Object.fromEntries(list.map(s => [s.name, { nearShare: s.metrics.paletteCoverage, exactShare: s.metrics.exactPaletteShare, clusters: s.metrics.clusters }])),
    };
  };
  {
    const b = paletteAgg('before');
    const a = paletteAgg('after');
    const probe = 'PNG centre box: palette near share, exact share, 4-bit clusters >= 0.1% of box pixels';
    const threshold = 'nearShare >= 0.70 && exactShare >= 0.45 && clusters <= 80 (calibrated from v1/after; non-gating)';
    if (!a || !palette?.length) add('R1', 'Palette cohesion - coverage', probe, threshold, b, a, 'skip', 'no game-like shots or no palette');
    else {
      const ok = a.nearShare >= 0.7 && a.exactShare >= 0.45 && a.clusters <= 80;
      const cal = `calibrated from v1/after (near 0.8066-0.8368, exact 0.5616-0.5996, clusters 29-61); non-gating; measured near=${a.nearShare} exact=${a.exactShare} clusters=${a.clusters}`;
      add('R1', 'Palette cohesion - coverage', probe, threshold, b, a, ok ? 'pass' : 'fail', ok ? cal : `${cal}; below calibrated threshold`);
    }
  }
  add('R2', 'Palette cohesion - one ink', 'SRC scan of render/theme hex literals', 'non-token outline hexes = 0', null, null, 'skip', 'requires source/DOM probe (not PNG-only)');
  add('R3', 'Outline consistency - HUD borders', 'DOM border width/colour/radius', '100% equal declared tokens', null, null, 'skip', 'requires source/DOM probe (not PNG-only)');

  // R4 outline share: exact declared ink share in the centre box of game-like shots. Non-gating, upper bound
  // calibrated from the V1 after measurements (v1/after 0.0589-0.1275, v1/before 0; the original 0.04 design
  // floor predated outlined sprites + inked props filling dense scenes): bounds [0.003, 0.15].
  {
    const agg = key => {
      const list = sets[key].shots.filter(s => GAME_SHOTS.has(s.name));
      if (!list.length) return null;
      return {
        min: Math.min(...list.map(s => s.metrics.outlineShare)),
        max: Math.max(...list.map(s => s.metrics.outlineShare)),
        shots: Object.fromEntries(list.map(s => [s.name, s.metrics.outlineShare])),
      };
    };
    const b = agg('before');
    const a = agg('after');
    const probe = 'PNG exact declared ink share in centre box';
    const threshold = 'outlineShare in [0.003, 0.15] on every game-like after shot (upper bound calibrated from v1/after; non-gating)';
    if (!a) add('R4', 'Outline consistency - sprites and props', probe, threshold, b, a, 'skip', 'no game-like shots');
    else {
      const bad = Object.entries(a.shots)
        .filter(([, v]) => v < 0.003 || v > 0.15)
        .map(([n]) => n);
      const cal = `calibrated from v1/after (range 0.0589-0.1275; before ${b ? `${b.min}-${b.max}` : 'na'}); non-gating; measured ${a.min}-${a.max}`;
      add('R4', 'Outline consistency - sprites and props', probe, threshold, b, a, bad.length ? 'fail' : 'pass', bad.length ? `${cal}; outside range: ${bad.join(', ')}` : cal);
    }
  }
  add('R5', 'Shadow direction - ground', 'SRC unit test of shadowOffset + PNG centroid', 'matches declared vector', null, null, 'skip', 'requires source/DOM probe (not PNG-only)');
  add('R6', 'Shadow direction - HUD', 'DOM boxShadow/textShadow geometry', 'matches declared vector', null, null, 'skip', 'requires source/DOM probe (not PNG-only)');

  // R7 text contrast: after set must have zero failing DOM samples.
  {
    const ac = ctx.contrast.after;
    const bc = ctx.contrast.before;
    const probe = 'DOM contrast samples from meta.json re-audited with WCAG 2.x';
    const threshold = 'after contrastFail == 0 (4.5:1 normal, 3:1 large)';
    const beforeVal = { pass: bc.pass, fail: bc.fail, skip: bc.skip };
    const afterVal = { pass: ac.pass, fail: ac.fail, skip: ac.skip };
    if (ctx.contrastSkipped || ac.samples.length === 0)
      add('R7', 'Text contrast (WCAG 1.4.3)', probe, threshold, beforeVal, afterVal, 'skip', ctx.contrastSkipped ? 'contrast audit skipped by option' : 'no DOM contrast samples in meta');
    else add('R7', 'Text contrast (WCAG 1.4.3)', probe, threshold, beforeVal, afterVal, ac.fail === 0 ? 'pass' : 'fail', ac.fail === 0 ? '' : `${ac.fail} text pair(s) below WCAG AA`);
  }
  add('R8', 'Panel edge, non-text UI (WCAG 1.4.11)', 'PNG ring outside DOM panel rects', 'outer separation >= 3:1', null, null, 'skip', 'requires DOM panel ring probe');
  add(
    'R9',
    'Type chips colour-blind safe (M5.4/U3)',
    'SRC 18-entry {bg, ink, code} table + DOM badges',
    '18/18 with code/icon and text >= 4.5:1',
    null,
    null,
    'skip',
    'requires source/DOM probe (not PNG-only)',
  );

  // R10: DOM geometry lives in tools/ui-audit.mjs; meta overflow data can fail horizontal overflow.
  {
    const probe = 'DOM geometry probe - tools/ui-audit.mjs; horizontal overflow from meta.overflow';
    const threshold = 'docScrollWidth <= docClientWidth + 1 on every after shot; zero overlap/offscreen in ui-audit';
    const overflowBefore = [];
    for (const shot of sets.before.shots) if (isOverflowing(shot.metaShot)) overflowBefore.push(shot.name);
    const overflowAfter = [];
    for (const shot of sets.after.shots) if (isOverflowing(shot.metaShot)) overflowAfter.push(shot.name);
    if (overflowAfter.length)
      add('R10', 'No clipping/overlap', probe, threshold, { overflow: overflowBefore }, { overflow: overflowAfter }, 'fail', `horizontal overflow in ${overflowAfter.join(', ')}`);
    else add('R10', 'No clipping/overlap', probe, threshold, { overflow: overflowBefore }, { overflow: [] }, 'skip', 'DOM geometry probe - tools/ui-audit.mjs; no horizontal overflow in meta');
  }

  // R11 beat-before: after must improve on / not regress before on the same seed.
  {
    const probe = 'PNG before vs after: changedPct, centre-box palette coverage, outline share; contrast fail count; game.png actor share';
    const minDiff = requireDiff != null ? requireDiff : 5;
    const threshold = `game-like changedPct >= ${minDiff}; paletteCoverage after >= before; outlineShare after >= before; contrastFail after <= before; game.png actorShare >= ${actorFloor}`;
    if (!gamePairs.length) add('R11', 'Beat-before evidence', probe, threshold, null, null, 'skip', 'no comparable game-like pairs');
    else {
      const violations = [];
      const b = { paletteCoverage: {}, outlineShare: {}, contrastFail: ctx.contrast.before.fail };
      const a = { changedPct: {}, paletteCoverage: {}, outlineShare: {}, contrastFail: ctx.contrast.after.fail };
      const minDiffAll = requireDiff != null ? requireDiff : null;
      for (const p of pairs) {
        if (!p.dimsMatch || p.changedPct == null) continue;
        const isGame = GAME_SHOTS.has(p.file);
        const need = isGame ? minDiff : minDiffAll;
        a.changedPct[p.file] = p.changedPct;
        if (need != null && p.changedPct + 1e-9 < need) violations.push(`${p.file}: changedPct ${p.changedPct} < ${need}`);
        if (!isGame) continue;
        const sa = afterShots.get(p.file);
        const sb = beforeShots.get(p.file);
        if (!sa || !sb) continue;
        b.paletteCoverage[p.file] = sb.metrics.paletteCoverage;
        a.paletteCoverage[p.file] = sa.metrics.paletteCoverage;
        b.outlineShare[p.file] = sb.metrics.outlineShare;
        a.outlineShare[p.file] = sa.metrics.outlineShare;
        if (sa.metrics.paletteCoverage + 1e-9 < sb.metrics.paletteCoverage) violations.push(`${p.file}: paletteCoverage after ${sa.metrics.paletteCoverage} < before ${sb.metrics.paletteCoverage}`);
        if (sa.metrics.outlineShare + 1e-9 < sb.metrics.outlineShare) violations.push(`${p.file}: outlineShare after ${sa.metrics.outlineShare} < before ${sb.metrics.outlineShare}`);
      }
      const contrastCompared = !ctx.contrastSkipped && (ctx.contrast.before.samples.length > 0 || ctx.contrast.after.samples.length > 0);
      if (contrastCompared) {
        if (ctx.contrast.after.fail > ctx.contrast.before.fail) violations.push(`contrastFail after ${ctx.contrast.after.fail} > before ${ctx.contrast.before.fail}`);
      }
      const gA = afterShots.get('game.png');
      if (gA) {
        a.actorShare = { 'game.png': gA.metrics.actorShare };
        if (gA.metrics.actorPixels / gA.metrics.boxPixels + 1e-12 < actorFloor) violations.push(`game.png: actorShare ${gA.metrics.actorShare} < ${actorFloor}`);
      }
      const note = violations[0] ?? (contrastCompared ? '' : 'contrast not compared (no meta or skipped)');
      add('R11', 'Beat-before evidence', probe, threshold, b, a, violations.length ? 'fail' : 'pass', note);
    }
  }

  // R12 reduced-motion parity: pure-white #ffffff share in the centre box of motion.png vs game.png.
  {
    const probe = 'PNG pure-white #ffffff share in centre box (motion.png vs game.png); DOM rect parity not in meta';
    const threshold = 'motion whiteShare <= 1.5% and <= game whiteShare + 0.5pp';
    const gA = afterShots.get('game.png');
    const mA = afterShots.get('motion.png');
    const val = { motionWhiteShare: mA ? mA.metrics.whiteShare : null, gameWhiteShare: gA ? gA.metrics.whiteShare : null };
    if (!gA || !mA || gA.stats.width !== mA.stats.width || gA.stats.height !== mA.stats.height)
      add('R12', 'Reduced-motion parity', probe, threshold, null, val, 'skip', 'motion.png/game.png absent or dimension mismatch');
    else {
      const ok = mA.metrics.whiteShare <= 0.015 + 1e-9 && mA.metrics.whiteShare <= gA.metrics.whiteShare + 0.005 + 1e-9;
      add('R12', 'Reduced-motion parity', probe, threshold, null, val, ok ? 'pass' : 'fail', ok ? 'DOM rect parity not checked (no rects in meta)' : 'motion.png white flash share exceeds threshold');
    }
  }
  add('R13', 'Non-regression', 'external gates', 'npm test/typecheck/lint/format/frame-budget all pass', null, null, 'skip', 'external gates: npm test/typecheck/lint/format/frame-budget');

  // R14 capture hygiene for both sets.
  {
    const violations = [];
    const detail = {};
    for (const key of ['before', 'after']) {
      const set = sets[key];
      const meta = set.meta;
      const shotList = set.shots;
      const names = shotList.map(s => s.name);
      const d = {
        meta: !!meta,
        pngs: names.length,
        requiredMissing: [],
        recommendedMissing: [],
        errors: 0,
        networkIssues: 0,
        fontLoaded: meta?.font?.loaded === true,
        fontFallback: meta?.font?.fallback === true,
        minBytes: shotList.length ? Math.min(...shotList.map(s => s.stats.bytes)) : null,
        minExactColours: shotList.length ? Math.min(...shotList.map(s => s.stats.exactColours)) : null,
        minIdatDistinct: shotList.length ? Math.min(...shotList.map(s => s.stats.distinctIdatBytes)) : null,
      };
      detail[key] = d;
      if (!meta) violations.push(`${key}: meta.json missing`);
      for (const req of REQUIRED_SHOTS)
        if (!names.includes(req)) {
          d.requiredMissing.push(req);
          violations.push(`${key}: required shot ${req} missing`);
        }
      for (const rec of RECOMMENDED_SHOTS) if (!names.includes(rec)) d.recommendedMissing.push(rec);
      if (meta) {
        const mshots = Array.isArray(meta.shots) ? meta.shots : [];
        if (mshots.length !== names.length) violations.push(`${key}: meta shots ${mshots.length} != PNG count ${names.length}`);
        d.errors = metaErrorCount(meta);
        if (d.errors > 0) violations.push(`${key}: meta errors ${d.errors}`);
        if (!(meta.font?.loaded === true || meta.font?.fallback === true)) violations.push(`${key}: font neither loaded nor labelled fallback`);
        const shotMap = new Map(shotList.map(s => [s.name, s]));
        const metaNames = new Set();
        for (const ms of mshots) {
          const sh = shotMap.get(ms?.name);
          if (ms?.name != null) metaNames.add(ms.name);
          if (!sh) {
            violations.push(`${key}: meta shot ${ms?.name} has no PNG`);
            continue;
          }
          for (const f of ['sha256', 'bytes', 'width', 'height']) {
            const actual = f === 'sha256' ? sh.stats.sha256 : f === 'bytes' ? sh.stats.bytes : f === 'width' ? sh.stats.width : sh.stats.height;
            if (ms[f] !== actual) violations.push(`${key}: meta shot ${ms.name} ${f} ${JSON.stringify(ms[f])} != png ${JSON.stringify(actual)}`);
          }
          const fontFallback = meta.font?.fallback === true || ms.font?.fallback === true;
          const net = ms.network ?? {};
          const issues = [...(Array.isArray(net.bad) ? net.bad : []), ...(Array.isArray(net.failures) ? net.failures : [])].map(e => (typeof e === 'string' ? { url: e } : (e ?? {})));
          for (const e of issues) {
            const url = String(e.url ?? e.request?.url ?? '');
            if (fontFallback && /fonts\.(googleapis|gstatic)\.com/.test(url)) continue;
            d.networkIssues++;
            violations.push(`${key}: network issue on ${ms.name}: ${url || e.status || e.errorText || 'failed'}`);
          }
        }
        for (const sh of shotList) if (!metaNames.has(sh.name)) violations.push(`${key}: PNG ${sh.name} has no meta entry`);
      }
      for (const sh of shotList) {
        if (sh.stats.bytes < MIN_PNG_BYTES) violations.push(`${key}: ${sh.name} bytes ${sh.stats.bytes} < ${MIN_PNG_BYTES}`);
        if (!(sh.stats.exactColours > 8)) violations.push(`${key}: ${sh.name} exactColours ${sh.stats.exactColours} <= 8`);
        if (!(sh.stats.distinctIdatBytes > 8)) violations.push(`${key}: ${sh.name} distinctIdatBytes ${sh.stats.distinctIdatBytes} <= 8`);
        if (sh.stats.colorType !== 2 && sh.stats.colorType !== 6) violations.push(`${key}: ${sh.name} colorType ${sh.stats.colorType} not RGB/RGBA`);
        if (sh.stats.depth !== 8) violations.push(`${key}: ${sh.name} depth ${sh.stats.depth} != 8`);
      }
    }
    add(
      'R14',
      'Capture hygiene',
      'meta.json + PNG sanity checks',
      'meta present; required shots present; meta shot count/hashes/bytes/dims match PNGs; errors 0; network clean; font loaded or fallback labelled; PNG >= 20480 B, >8 colours, >8 IDAT bytes, 8-bit RGB/RGBA',
      detail.before,
      detail.after,
      violations.length ? 'fail' : 'pass',
      violations[0] ?? '',
    );
  }
  return checks;
}

function isOverflowing(metaShot) {
  const ov = metaShot?.overflow;
  if (!ov) return false;
  const sw = ov.docScrollWidth ?? ov.scrollWidth;
  const cw = ov.docClientWidth ?? ov.clientWidth;
  return typeof sw === 'number' && typeof cw === 'number' && sw > cw + 1;
}

// ---------- manifest write + verify ----------

function metaSummary(meta, pngCount) {
  if (!meta) return { present: false, shotCount: 0, pngCount, errors: [] };
  const errors = Array.isArray(meta.errors) ? meta.errors : typeof meta.errors === 'number' && meta.errors > 0 ? Array(meta.errors).fill('error') : [];
  const s = {
    present: true,
    tool: meta.tool ?? null,
    version: meta.version ?? null,
    seed: meta.seed ?? null,
    starter: meta.starter ?? null,
    frames: meta.frames ?? null,
    virtualStepMs: meta.virtualStepMs ?? null,
    font: meta.font ?? null,
    capturedAt: meta.capturedAt ?? meta.captured ?? null,
    shotCount: Array.isArray(meta.shots) ? meta.shots.length : 0,
    pngCount,
    errors,
  };
  if (meta.generatedAt != null) s.generatedAt = meta.generatedAt;
  if (meta.totals && typeof meta.totals === 'object') s.totals = meta.totals;
  return s;
}

function buildManifest(ctx, checks, pairRecs, counts) {
  const manifestDir = path.dirname(path.resolve(ctx.manifestPath));
  const relFile = (dir, name) => path.relative(manifestDir, path.join(dir, name)).replace(/\\/g, '/');
  const relDir = dir => {
    const r = path.relative(manifestDir, dir).replace(/\\/g, '/');
    return r === '' ? '.' : r;
  };
  const setOut = key => {
    const s = ctx.sets[key];
    const meta = s.meta;
    const metaShots = new Map((Array.isArray(meta?.shots) ? meta.shots : []).map(x => [x?.name, x]));
    return {
      dir: relDir(s.dir),
      meta: metaSummary(meta, s.shots.length),
      shots: s.shots.map(sh => {
        const ms = metaShots.get(sh.name) ?? null;
        return {
          name: sh.name,
          file: relFile(s.dir, sh.name),
          width: sh.stats.width,
          height: sh.stats.height,
          dpr: ms?.dpr ?? 1,
          colorType: sh.stats.colorType,
          bitDepth: sh.stats.depth,
          bytes: sh.stats.bytes,
          sha256: sh.stats.sha256,
          dhash: sh.dhash,
          ahash: ahash32(sh.img).hex,
          metrics: {
            paletteCoverage: sh.metrics.paletteCoverage,
            exactPaletteShare: sh.metrics.exactPaletteShare,
            quantColours: sh.metrics.clusters,
            wholeQuantColours: sh.stats.quantColours,
            darkSharePct: sh.stats.darkSharePct,
            darkEdgeSharePct: sh.stats.darkEdgeSharePct,
            outlineShare: sh.metrics.outlineShare,
            actorShare: sh.metrics.actorShare,
            hpGreenShare: sh.metrics.hpGreenShare,
            outsidePaletteShare: sh.metrics.outsidePaletteShare,
            whiteShare: sh.metrics.whiteShare,
            meanLuma: sh.stats.meanLuma,
          },
        };
      }),
      contrast: { samples: ctx.contrast[key].samples, pass: ctx.contrast[key].pass, fail: ctx.contrast[key].fail, skip: ctx.contrast[key].skip },
    };
  };
  const pairsOut = pairRecs.map(r => ({
    file: r.file,
    size: r.dimsMatch ? r.size : null,
    compare: r.dimsMatch
      ? { changedPct: r.changedPct, meanAbs: r.meanAbs, changedPixels: r.changedPixels, totalPixels: r.totalPixels, threshold: ctx.threshold, grid: ZONE_GRID, zones: r.zones }
      : null,
    palette: r.palette
      ? {
          tolerance: r.palette.tolerance,
          source: ctx.paletteSource,
          shareBefore: r.palette.shareBefore,
          shareAfter: r.palette.shareAfter,
          exactBefore: r.palette.exactBefore,
          exactAfter: r.palette.exactAfter,
        }
      : null,
    actor: r.actor ? { box: r.actor.box, required: r.actor.required, before: r.actor.before, after: r.actor.after } : null,
    verdict: r.verdict,
    ...(r.failures?.length ? { reasons: r.failures } : {}),
    ...(r.missing ? { missing: r.missing } : {}),
  }));
  const hardFails = checks.filter(c => HARD_CHECKS.has(c.id) && c.verdict === 'fail');
  const verdict = counts.fail === 0 && counts.contrastFail === 0 && hardFails.length === 0 ? 'PASS' : 'FAIL';
  return {
    schema: MANIFEST_SCHEMA,
    generatedAt: new Date().toISOString(),
    generator: 'tools/visual-check.mjs',
    tool: 'tools/shots.mjs',
    protocol: { level: 'L1+L3', dpr: 1, font: 'Press Start 2P', node: process.version },
    palette: { source: ctx.paletteSource, tolerance: DEFAULT_TOLERANCE, ink: ctx.ink, hpGreen: HP_GREEN, colors: ctx.palette },
    sets: { before: setOut('before'), after: setOut('after') },
    pairs: pairsOut,
    checks,
    summary: {
      pairs: counts.pairs,
      pass: counts.pass,
      fail: counts.fail,
      contrastPass: counts.contrastPass,
      contrastFail: counts.contrastFail,
      contrastSkip: counts.contrastSkip,
      contrastGate: 'after',
      contrastBefore: counts.contrastBefore ?? { pass: ctx.contrast.before.pass, fail: ctx.contrast.before.fail, skip: ctx.contrast.before.skip },
      checksPass: counts.checksPass,
      checksFail: counts.checksFail,
      checksGatingFail: counts.hardFailCount ?? hardFails.length,
      checksSkip: counts.checksSkip,
      gating: HARD_CHECK_IDS,
      verdict,
    },
  };
}

export function verifyManifest(manifestPath, manifestInput = null) {
  const absManifest = path.resolve(manifestPath);
  const manifest = manifestInput ?? JSON.parse(fs.readFileSync(absManifest, 'utf8'));
  if (!manifest || manifest.schema !== MANIFEST_SCHEMA) throw new Error(`unsupported manifest schema: ${manifest?.schema ?? 'missing'} (expected ${MANIFEST_SCHEMA})`);
  const mdir = path.dirname(absManifest);
  const failures = [];
  const warnings = [];
  const fail = msg => failures.push(msg);
  const palette = Array.isArray(manifest.palette?.colors) ? manifest.palette.colors : [];
  const tol = Number.isFinite(manifest.palette?.tolerance) ? manifest.palette.tolerance : DEFAULT_TOLERANCE;
  const ink = typeof manifest.palette?.ink === 'string' ? manifest.palette.ink : INK;
  const hpGreen = typeof manifest.palette?.hpGreen === 'string' ? manifest.palette.hpGreen : HP_GREEN;
  let setsCount = 0;
  let shotsCount = 0;
  let okCount = 0;
  const verified = { before: new Map(), after: new Map() };

  for (const key of ['before', 'after']) {
    const set = manifest.sets?.[key];
    if (!set) {
      fail(`set ${key} missing in manifest`);
      continue;
    }
    setsCount++;
    const shots = Array.isArray(set.shots) ? set.shots : [];
    for (const shot of shots) {
      shotsCount++;
      const beforeFail = failures.length;
      const name = shot?.name ?? '?';
      const tag = `set=${key} shot=${name}`;
      const rel = String(shot?.file ?? '');
      const full = rel ? path.resolve(mdir, rel) : '';
      if (!rel || !fs.existsSync(full)) {
        fail(`${tag} file missing: ${rel}`);
        continue;
      }
      let img;
      let stats;
      let dh;
      try {
        const buf = fs.readFileSync(full);
        img = decodePng(buf);
        stats = statsOf(buf, img);
        dh = dhash64(img).hex;
      } catch (err) {
        fail(`${tag} decode failed: ${err.message}`);
        continue;
      }
      const expected = { width: stats.width, height: stats.height, colorType: stats.colorType, bitDepth: stats.depth, bytes: stats.bytes, sha256: stats.sha256, dhash: dh };
      for (const [field, actual] of Object.entries(expected)) {
        if (shot[field] !== actual) fail(`${tag} field=${field} manifest=${JSON.stringify(shot[field])} actual=${JSON.stringify(actual)}`);
      }
      verified[key].set(name, { img, stats, shot });
      if (failures.length === beforeFail) okCount++;
    }

    // meta.json in <manifestDir>/<setKey>/: cross-check recorded shot hashes/bytes/dims.
    const metaPath = path.join(mdir, key, 'meta.json');
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const byName = new Map(shots.map(s => [s?.name, s]));
        for (const ms of Array.isArray(meta.shots) ? meta.shots : []) {
          const m = byName.get(ms?.name);
          if (!m) {
            fail(`set=${key} meta shot=${ms?.name} missing from manifest`);
            continue;
          }
          for (const f of ['sha256', 'bytes', 'width', 'height']) {
            if (ms[f] !== m[f]) fail(`set=${key} meta shot=${ms?.name} field=${f} meta=${JSON.stringify(ms[f])} manifest=${JSON.stringify(m[f])}`);
          }
        }
      } catch (err) {
        fail(`set=${key} meta.json invalid: ${err.message}`);
      }
    } else {
      warnings.push(`set=${key} meta.json missing (captured state not cross-checked)`);
    }

    // Re-run the contrast audit from the stored samples and compare counts/verdicts.
    const samples = Array.isArray(set.contrast?.samples) ? set.contrast.samples : [];
    const re = auditContrast(samples);
    const counts = { pass: 0, fail: 0, skip: 0 };
    for (let i = 0; i < re.length; i++) {
      const v = re[i].verdict;
      counts[v === 'PASS' ? 'pass' : v === 'FAIL' ? 'fail' : 'skip']++;
      if (samples[i] && samples[i].verdict != null && samples[i].verdict !== v) fail(`set=${key} contrast sample ${i} verdict stored=${samples[i].verdict} recomputed=${v}`);
      if (samples[i] && samples[i].ratio != null && re[i].ratio != null && Math.abs(Number(samples[i].ratio) - re[i].ratio) > 0.011)
        fail(`set=${key} contrast sample ${i} ratio stored=${samples[i].ratio} recomputed=${re[i].ratio}`);
    }
    for (const k of ['pass', 'fail', 'skip']) {
      if (set.contrast?.[k] != null && Number(set.contrast[k]) !== counts[k]) fail(`set=${key} contrast ${k} stored=${set.contrast[k]} recomputed=${counts[k]}`);
    }
    if (key === 'after' && counts.fail > 0) fail(`set=${key} contrast has ${counts.fail} failing sample(s)`);
    if (key === 'before' && counts.fail > 0) warnings.push(`set=before contrast baseline has ${counts.fail} failing sample(s) (recorded evidence, non-gating)`);
  }

  const pairs = Array.isArray(manifest.pairs) ? manifest.pairs : [];
  for (const p of pairs) {
    const file = p?.file;
    const cmp = p?.compare;
    if (!cmp) continue;
    const a = verified.before.get(file);
    const b = verified.after.get(file);
    if (!a || !b) {
      fail(`pair ${file} references shots missing from verified sets`);
      continue;
    }
    const threshold = Number.isFinite(cmp.threshold) ? cmp.threshold : 16;
    const grid = Number.isFinite(cmp.grid) ? cmp.grid : ZONE_GRID;
    let diff;
    try {
      diff = diffImages(a.img, b.img, { threshold, grid });
    } catch (err) {
      fail(`pair ${file} diff failed: ${err.message}`);
      continue;
    }
    if (!(Math.abs(diff.changedPct - Number(cmp.changedPct)) <= 0.01 + 1e-9)) fail(`pair ${file} changedPct stored=${cmp.changedPct} actual=${diff.changedPct}`);
    if (!(Math.abs(diff.meanAbs - Number(cmp.meanAbs)) <= 0.01 + 1e-9)) fail(`pair ${file} meanAbs stored=${cmp.meanAbs} actual=${diff.meanAbs}`);
    if (palette.length && p.palette) {
      try {
        const sb = paletteShare(a.img, palette, tol);
        const sa = paletteShare(b.img, palette, tol);
        const checks = [
          ['shareBefore', sb.sharePct],
          ['shareAfter', sa.sharePct],
          ['exactBefore', sb.exactSharePct],
          ['exactAfter', sa.exactSharePct],
        ];
        for (const [field, actual] of checks) {
          if (p.palette[field] != null && !(Math.abs(Number(p.palette[field]) - actual) <= 0.05 + 1e-9)) fail(`pair ${file} palette.${field} stored=${p.palette[field]} actual=${actual}`);
        }
      } catch (err) {
        fail(`pair ${file} palette probe failed: ${err.message}`);
      }
    }
    if (palette.length && p.actor) {
      let ra;
      let rb;
      try {
        ra = centreMetrics(a.img, { palette, tolerance: tol, ink, hpGreen });
        rb = centreMetrics(b.img, { palette, tolerance: tol, ink, hpGreen });
      } catch (err) {
        fail(`pair ${file} actor probe failed: ${err.message}`);
        continue;
      }
      const checks = [
        ['before.actorShare', p.actor.before?.actorShare, ra.actorShare],
        ['after.actorShare', p.actor.after?.actorShare, rb.actorShare],
        ['before.hpGreenShare', p.actor.before?.hpGreenShare, ra.hpGreenShare],
        ['after.hpGreenShare', p.actor.after?.hpGreenShare, rb.hpGreenShare],
      ];
      for (const [label, stored, actual] of checks) {
        if (stored != null && !(Math.abs(Number(stored) - actual) <= 0.05 + 1e-9)) fail(`pair ${file} actor.${label} stored=${stored} actual=${actual}`);
      }
    }
  }
  for (const c of Array.isArray(manifest.checks) ? manifest.checks : []) {
    const gating = c?.gating != null ? !!c.gating : HARD_CHECKS.has(c?.id);
    if (gating && c?.verdict === 'fail') fail(`check ${c.id} (gating) verdict=fail: ${c.note || 'failed'}`);
  }
  if (manifest.summary?.verdict !== 'PASS') fail(`summary.verdict=${manifest.summary?.verdict ?? 'missing'} (expected PASS)`);
  const failCount = failures.length;
  return {
    sets: setsCount,
    shots: shotsCount,
    ok: okCount,
    fail: failCount,
    verdict: failCount === 0 && setsCount === 2 && shotsCount > 0 && okCount === shotsCount ? 'PASS' : 'FAIL',
    failures,
    warnings,
  };
}

// ---------- CLI ----------

function parseNumber(name, raw, min, max, integer = false) {
  const s = String(raw).trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) throw new UsageError(`invalid numeric value for --${name}: "${raw}"`);
  const v = Number(s);
  if (!Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) throw new UsageError(`invalid value for --${name}: "${raw}"`);
  return v;
}

function normaliseHex(raw, label = 'colour') {
  const s = String(raw ?? '').trim();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) throw new UsageError(`invalid ${label} colour "${s}" (expected #rrggbb or #rgb)`);
  const [r, g, b] = parseHex(s);
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

function parseArgs(argv) {
  const opts = {
    before: null,
    after: null,
    pair: null,
    stats: null,
    verify: null,
    help: false,
    expect: null,
    expectList: null,
    expectSet: null,
    requireDiff: null,
    maxDiff: null,
    requireIdentical: false,
    threshold: '16',
    heat: '0',
    palette: null,
    actorFloor: '0.005',
    ink: INK,
    beforeMeta: null,
    afterMeta: null,
    noMeta: false,
    skipContrast: false,
    allowUncomparable: false,
    writeManifest: null,
    json: false,
  };
  const usage = msg => {
    throw new UsageError(msg);
  };
  const args = Array.isArray(argv) ? argv.slice() : [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h') {
      opts.help = true;
      continue;
    }
    if (typeof arg !== 'string' || !arg.startsWith('--') || arg === '--') usage(`unexpected argument ${JSON.stringify(arg)}`);
    const body = arg.slice(2);
    const eq = body.indexOf('=');
    const name = eq >= 0 ? body.slice(0, eq) : body;
    const inline = eq >= 0 ? body.slice(eq + 1) : undefined;
    const noValue = () => {
      if (inline !== undefined) usage(`option --${name} does not take a value`);
    };
    const takeOne = () => {
      if (inline !== undefined) {
        if (inline === '') usage(`missing value for --${name}`);
        return inline;
      }
      const next = args[++i];
      if (next === undefined || (typeof next === 'string' && next.startsWith('--'))) usage(`missing value for --${name}`);
      return next;
    };
    switch (name) {
      case 'before':
        opts.before = takeOne();
        break;
      case 'after':
        opts.after = takeOne();
        break;
      case 'verify':
        opts.verify = takeOne();
        break;
      case 'expect':
        opts.expect = takeOne();
        break;
      case 'require-diff':
        opts.requireDiff = takeOne();
        break;
      case 'max-diff':
        opts.maxDiff = takeOne();
        break;
      case 'threshold':
        opts.threshold = takeOne();
        break;
      case 'heat':
        opts.heat = takeOne();
        break;
      case 'palette':
        opts.palette = takeOne();
        break;
      case 'actor-floor':
        opts.actorFloor = takeOne();
        break;
      case 'ink':
        opts.ink = takeOne();
        break;
      case 'before-meta':
        opts.beforeMeta = takeOne();
        break;
      case 'after-meta':
        opts.afterMeta = takeOne();
        break;
      case 'write-manifest':
        opts.writeManifest = takeOne();
        break;
      case 'pair': {
        if (opts.pair) usage('--pair specified more than once');
        const vals = [];
        if (inline !== undefined) {
          if (!inline) usage('missing value for --pair');
          vals.push(inline);
        }
        while (vals.length < 2) {
          const next = args[++i];
          if (next === undefined || (typeof next === 'string' && next.startsWith('--'))) usage('missing value for --pair');
          vals.push(next);
        }
        opts.pair = vals;
        break;
      }
      case 'stats': {
        const vals = [];
        if (inline !== undefined) {
          if (!inline) usage('missing value for --stats');
          vals.push(inline);
        }
        while (i + 1 < args.length && typeof args[i + 1] === 'string' && !args[i + 1].startsWith('--')) vals.push(args[++i]);
        if (!vals.length) usage('missing value for --stats');
        opts.stats = (opts.stats ?? []).concat(vals);
        break;
      }
      case 'require-identical':
        noValue();
        opts.requireIdentical = true;
        break;
      case 'no-meta':
        noValue();
        opts.noMeta = true;
        break;
      case 'skip-contrast':
        noValue();
        opts.skipContrast = true;
        break;
      case 'allow-uncomparable':
        noValue();
        opts.allowUncomparable = true;
        break;
      case 'json':
        noValue();
        opts.json = true;
        break;
      case 'help':
        noValue();
        opts.help = true;
        break;
      default:
        usage(`unknown option --${name}`);
    }
  }
  if (opts.help) return opts;
  if (opts.requireDiff != null) opts.requireDiff = parseNumber('require-diff', opts.requireDiff, 0, 100);
  if (opts.maxDiff != null) opts.maxDiff = parseNumber('max-diff', opts.maxDiff, 0, 100);
  opts.threshold = parseNumber('threshold', opts.threshold, 0, 1e6);
  opts.heat = parseNumber('heat', opts.heat, 0, 64, true);
  opts.actorFloor = parseNumber('actor-floor', opts.actorFloor, 0, 1);
  opts.ink = normaliseHex(opts.ink, 'ink');
  if (opts.expect != null) {
    const list = String(opts.expect)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    if (!list.length) usage('--expect is empty');
    const norm = [];
    for (const entry of list) {
      const m = /^(\d+)x(\d+)$/i.exec(entry);
      if (!m || !(+m[1] > 0) || !(+m[2] > 0)) usage(`invalid --expect entry "${entry}" (expected WxH, e.g. 1280x800)`);
      norm.push(`${+m[1]}x${+m[2]}`);
    }
    opts.expectList = norm;
    opts.expectSet = new Set(norm);
  }
  if (opts.palette != null) {
    let entries;
    try {
      entries = parsePaletteEntries(opts.palette);
    } catch (err) {
      usage(err.message);
    }
    if (!entries.length) usage('palette is empty');
    opts.palette = entries.map(e => e.hex);
  }
  const modeDir = !!(opts.before || opts.after);
  const modes = [modeDir, !!opts.pair, !!opts.stats, !!opts.verify].filter(Boolean).length;
  if (modes === 0) usage('no mode given: use --before/--after, --pair, --stats or --verify');
  if (modes > 1) usage('choose exactly one mode: --before/--after, --pair, --stats or --verify');
  if (modeDir && (!opts.before || !opts.after)) usage('--before and --after are both required for directory mode');
  if (opts.writeManifest && !modeDir) usage('--write-manifest requires --before and --after');
  return opts;
}

function readMetaFile(filePath, label) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`invalid ${label} meta JSON (${filePath}): ${err.message}`);
  }
}

function finishError(opts, message, usage = false) {
  const json = !!opts?.json;
  const summary = { pairs: 0, pass: 0, fail: 0, contrastPass: 0, contrastFail: 0, contrastSkip: 0, verdict: 'ERROR', error: message };
  const finalLine = `VISUAL-CHECK pairs=0 pass=0 fail=0 contrast_pass=0 contrast_fail=0 contrast_skip=0 verdict=ERROR error=${JSON.stringify(message)}`;
  console.error(`error: ${message}`);
  if (usage) console.error(USAGE);
  if (json) console.log(JSON.stringify({ pairs: [], contrast: { before: [], after: [] }, summary }, null, 2));
  console.error(finalLine);
  return 2;
}

function runStats(opts) {
  const rows = [];
  for (const file of opts.stats) {
    const buf = fs.readFileSync(file);
    const img = decodePng(buf);
    const stats = statsOf(buf, img);
    rows.push({ file, ...stats, dhash: dhash64(img).hex, ahash: ahash32(img).hex });
  }
  if (opts.json) {
    console.log(JSON.stringify({ files: rows }, null, 2));
    return 0;
  }
  for (const r of rows) {
    console.log(
      `STATS file=${path.basename(r.file)} size=${r.width}x${r.height} bytes=${r.bytes} exact=${r.exactColours} quant=${r.quantColours} entropy=${r.lumaEntropyBits.toFixed(3)} mean_luma=${r.meanLuma.toFixed(2)} sat=${r.meanSaturation.toFixed(3)} dark=${fmtPct(r.darkSharePct)}% edge=${fmtPct(r.darkEdgeSharePct)}% distinct_idat=${r.distinctIdatBytes} dhash=${r.dhash} ahash=${r.ahash.slice(0, 16)}.. sha256=${r.sha256}`,
    );
  }
  return 0;
}

function runPair(opts) {
  const [aPath, bPath] = opts.pair;
  const palette = opts.palette ?? DEFAULT_PALETTE;
  const metaReason = opts.noMeta ? 'meta ignored (--no-meta)' : 'meta.json missing';
  let metaA = null;
  let metaB = null;
  if (!opts.noMeta && (opts.beforeMeta || opts.afterMeta)) {
    metaA = opts.beforeMeta ? readMetaFile(path.resolve(opts.beforeMeta), 'before') : null;
    metaB = opts.afterMeta ? readMetaFile(path.resolve(opts.afterMeta), 'after') : null;
  }
  const before = loadSetShot(path.resolve(aPath), path.basename(aPath), metaA, palette, opts.ink);
  const after = loadSetShot(path.resolve(bPath), path.basename(bPath), metaB, palette, opts.ink);
  const name = path.basename(aPath) === path.basename(bPath) ? path.basename(aPath) : `${path.basename(aPath)}~${path.basename(bPath)}`;
  const rec = evaluatePair({ name, before, after, opts, palette, metaA, metaB, metaReason, dirMode: false });
  const pass = rec.verdict === 'PASS' ? 1 : 0;
  const fail = 1 - pass;
  const summary = { pairs: 1, pass, fail, contrastPass: 0, contrastFail: 0, contrastSkip: 0, verdict: rec.verdict };
  const finalLine = `VISUAL-CHECK pairs=1 pass=${pass} fail=${fail} contrast_pass=0 contrast_fail=0 contrast_skip=0 verdict=${rec.verdict}${fail ? ` error=${JSON.stringify(`${name}: ${rec.failures[0] ?? 'failed'}`)}` : ''}`;
  if (opts.json) {
    console.log(JSON.stringify({ pairs: [pairJson(rec)], contrast: { before: [], after: [] }, summary }, null, 2));
    console.error(finalLine);
  } else {
    console.log(visualLine(rec));
    if (rec.dimsMatch) {
      console.log(gridLine('ZONES', rec, ZONE_GRID, rec.zones));
      if (opts.heat > 0) console.log(gridLine('HEAT', rec, opts.heat, rec.heat ?? rec.zones));
    }
    if (rec.palette) console.log(paletteLine(rec));
    console.log(sceneLine(rec, metaA, metaB));
    if (rec.actor) console.log(actorLine(rec));
    console.log(finalLine);
  }
  return fail ? 1 : 0;
}

function runDirectory(opts) {
  const beforeDir = path.resolve(opts.before);
  const afterDir = path.resolve(opts.after);
  if (!fs.existsSync(beforeDir) || !fs.statSync(beforeDir).isDirectory()) throw new Error(`before directory not found: ${opts.before}`);
  if (!fs.existsSync(afterDir) || !fs.statSync(afterDir).isDirectory()) throw new Error(`after directory not found: ${opts.after}`);
  const listPng = dir =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isFile() && /\.png$/i.test(e.name))
      .map(e => e.name)
      .sort();
  const beforeNames = listPng(beforeDir);
  const afterNames = listPng(afterDir);
  const allNames = [...new Set([...beforeNames, ...afterNames])].sort();

  let metaA = null;
  let metaB = null;
  let metaReason = 'meta.json missing';
  if (opts.noMeta) metaReason = 'meta ignored (--no-meta)';
  else {
    metaA = readMetaFile(opts.beforeMeta ? path.resolve(opts.beforeMeta) : path.join(beforeDir, 'meta.json'), 'before');
    metaB = readMetaFile(opts.afterMeta ? path.resolve(opts.afterMeta) : path.join(afterDir, 'meta.json'), 'after');
  }

  const palette = opts.palette ?? DEFAULT_PALETTE;
  const paletteSource = opts.palette ? 'cli' : 'default';
  const contrast = { before: emptyContrast(), after: emptyContrast() };
  if (!opts.noMeta && !opts.skipContrast) {
    if (metaA) contrast.before = runContrast(metaA);
    if (metaB) contrast.after = runContrast(metaB);
  }

  const loadSide = (dir, names, meta) => names.map(name => loadSetShot(path.join(dir, name), name, meta, palette, opts.ink));
  const beforeShots = loadSide(beforeDir, beforeNames, metaA);
  const afterShots = loadSide(afterDir, afterNames, metaB);
  const mapBefore = new Map(beforeShots.map(s => [s.name, s]));
  const mapAfter = new Map(afterShots.map(s => [s.name, s]));

  const lines = [];
  let firstFailure = null;
  const noteFailure = msg => {
    if (!firstFailure) firstFailure = msg;
  };

  for (const key of ['before', 'after']) {
    for (const c of contrast[key].samples) {
      lines.push(contrastLine(key, c));
      // Only the after set gates. Before-set failures are recorded baseline evidence (R7/R11 compare after to before).
      if (key === 'after' && c.verdict === 'FAIL') noteFailure(`contrast after ${c.shot} ${c.selector} ratio ${c.ratio} < ${c.required}`);
    }
  }

  const pairRecs = [];
  for (const name of allNames) {
    const a = mapBefore.get(name);
    const b = mapAfter.get(name);
    if (!a || !b) {
      const side = !a ? 'before' : 'after';
      const msg = `PAIR-MISSING file=${name} side=${side}`;
      lines.push(msg);
      noteFailure(msg);
      pairRecs.push({ file: name, size: null, dimsMatch: false, compare: null, palette: null, actor: null, verdict: 'FAIL', missing: side });
      continue;
    }
    const rec = evaluatePair({ name, before: a, after: b, opts, palette, metaA, metaB, metaReason, dirMode: true });
    pairRecs.push(rec);
    lines.push(visualLine(rec));
    if (rec.dimsMatch) {
      lines.push(gridLine('ZONES', rec, ZONE_GRID, rec.zones));
      if (opts.heat > 0) lines.push(gridLine('HEAT', rec, opts.heat, rec.heat ?? rec.zones));
    }
    if (rec.palette) lines.push(paletteLine(rec));
    lines.push(sceneLine(rec, metaA, metaB));
    if (rec.actor) lines.push(actorLine(rec));
    if (rec.verdict === 'FAIL') noteFailure(`${name}: ${rec.failures[0] ?? 'failed'}`);
  }

  const pass = pairRecs.filter(r => r.verdict === 'PASS').length;
  const fail = pairRecs.length - pass;
  // Contrast summary counts are the gating (after) set; before-set counts live in sets.before.contrast in the manifest.
  const contrastPass = contrast.after.pass;
  const contrastFail = contrast.after.fail;
  const contrastSkip = contrast.after.skip;
  const contrastBefore = { pass: contrast.before.pass, fail: contrast.before.fail, skip: contrast.before.skip };

  let checks = null;
  let manifest = null;
  let checksPass = 0;
  let checksFail = 0;
  let checksSkip = 0;
  let hardFailCount = 0;
  if (opts.writeManifest) {
    const ctx = {
      sets: {
        before: { key: 'before', dir: beforeDir, shots: beforeShots, meta: metaA },
        after: { key: 'after', dir: afterDir, shots: afterShots, meta: metaB },
      },
      pairs: pairRecs,
      palette,
      paletteSource,
      ink: opts.ink,
      actorFloor: opts.actorFloor,
      requireDiff: opts.requireDiff,
      threshold: opts.threshold,
      contrast,
      contrastSkipped: opts.skipContrast || opts.noMeta,
      manifestPath: opts.writeManifest,
    };
    checks = rubricChecks(ctx);
    checksPass = checks.filter(c => c.verdict === 'pass').length;
    checksFail = checks.filter(c => c.verdict === 'fail').length;
    checksSkip = checks.filter(c => c.verdict === 'skip').length;
    const hardFails = checks.filter(c => HARD_CHECKS.has(c.id) && c.verdict === 'fail');
    hardFailCount = hardFails.length;
    const counts = { pairs: pairRecs.length, pass, fail, contrastPass, contrastFail, contrastSkip, contrastBefore, checksPass, checksFail, checksSkip, hardFailCount };
    manifest = buildManifest(ctx, checks, pairRecs, counts);
    const manifestPath = path.resolve(opts.writeManifest);
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    for (const c of checks) lines.push(checkLine(c));
    if (hardFails.length) noteFailure(`check ${hardFails[0].id}: ${hardFails[0].note || 'failed'}`);
  }

  const ok = fail === 0 && contrastFail === 0 && hardFailCount === 0;
  const verdict = ok ? 'PASS' : 'FAIL';
  if (!ok && !firstFailure) firstFailure = 'failed';
  const summary = { pairs: pairRecs.length, pass, fail, contrastPass, contrastFail, contrastSkip, verdict };
  if (opts.writeManifest) Object.assign(summary, { checksPass, checksFail, checksGatingFail: hardFailCount, checksSkip });
  const finalLine = `VISUAL-CHECK pairs=${pairRecs.length} pass=${pass} fail=${fail} contrast_pass=${contrastPass} contrast_fail=${contrastFail} contrast_skip=${contrastSkip}${opts.writeManifest ? ` checks_pass=${checksPass} checks_fail=${hardFailCount}` : ''} verdict=${verdict}${verdict === 'FAIL' && firstFailure ? ` error=${JSON.stringify(firstFailure)}` : ''}`;
  if (opts.json) {
    const doc = { pairs: pairRecs.map(pairJson), contrast: { before: contrast.before.samples, after: contrast.after.samples }, summary };
    if (checks) doc.checks = checks;
    console.log(JSON.stringify(doc, null, 2));
    console.error(finalLine);
  } else {
    for (const l of lines) console.log(l);
    console.log(finalLine);
  }
  return ok ? 0 : 1;
}

function runVerify(opts) {
  const file = opts.verify;
  const verifyError = message => {
    console.error(`error: ${message}`);
    if (opts.json) console.log(JSON.stringify({ error: message, sets: 0, shots: 0, ok: 0, fail: 0, verdict: 'ERROR' }, null, 2));
    console.error(`VERIFY sets=0 shots=0 ok=0 fail=0 verdict=ERROR error=${JSON.stringify(message)}`);
    return 2;
  };
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    return verifyError(`cannot read manifest: ${err.message}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (err) {
    return verifyError(`invalid manifest JSON: ${err.message}`);
  }
  if (!manifest || manifest.schema !== MANIFEST_SCHEMA) return verifyError(`unsupported manifest schema: ${manifest?.schema ?? 'missing'} (expected ${MANIFEST_SCHEMA})`);
  const res = verifyManifest(file, manifest);
  const line = `VERIFY sets=${res.sets} shots=${res.shots} ok=${res.ok} fail=${res.fail} verdict=${res.verdict}${res.verdict === 'FAIL' && res.failures.length ? ` error=${JSON.stringify(res.failures[0])}` : ''}`;
  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    console.error(line);
  } else {
    for (const f of res.failures) console.log(`VERIFY-FAIL ${f}`);
    console.log(line);
  }
  return res.verdict === 'PASS' ? 0 : 1;
}

export async function main(argv = []) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    return finishError(null, err?.message ?? String(err), err instanceof UsageError);
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  try {
    if (opts.verify) return runVerify(opts);
    if (opts.stats) return runStats(opts);
    if (opts.pair) return runPair(opts);
    return runDirectory(opts);
  } catch (err) {
    return finishError(opts, err?.message ?? String(err));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
