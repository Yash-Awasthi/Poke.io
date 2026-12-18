// Pure-Node tests for tools/visual-check.mjs: PNG decoder/filters/CRC, stats, hashes, diff, palette/actor
// probes, WCAG contrast, CLI pair/dir modes and exit codes, manifest write + verify, usage errors.
// No Chrome, no data/, no network; temp files only under os.tmpdir() and removed after each test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  crc32,
  decodePng,
  pngStats,
  dhash64,
  ahash32,
  hammingHex,
  diffImages,
  paletteShare,
  parseCssColor,
  contrastRatio,
  auditContrast,
  actorShare,
  main,
  DEFAULT_PALETTE,
} from '../tools/visual-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = fileURLToPath(new URL('../tools/visual-check.mjs', import.meta.url));

// ---------- local in-memory PNG encoder (chunk writer + forward filters 0-4) ----------

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function encodePng({ width, height, channels = 3, colorType = channels === 4 ? 6 : 2, data, filters = null, interlace = 0, depth = 8 }) {
  const stride = width * channels;
  const raw = Buffer.alloc(height * (stride + 1));
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const f = filters == null ? 0 : typeof filters === 'function' ? filters(y) : filters[y % filters.length];
    const row = data.subarray(y * stride, (y + 1) * stride);
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) p = paeth(a, b, c);
      raw[y * (stride + 1) + 1 + i] = (row[i] - p) & 255;
    }
    prev = row;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = colorType;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = interlace;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function solidImage(width, height, [r, g, b]) {
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    data[i * 3] = r;
    data[i * 3 + 1] = g;
    data[i * 3 + 2] = b;
  }
  return { width, height, channels: 3, data };
}

function setPixel(img, x, y, [r, g, b]) {
  const i = (y * img.width + x) * img.channels;
  img.data[i] = r;
  img.data[i + 1] = g;
  img.data[i + 2] = b;
}

function encodeImg(img, filters = null) {
  return encodePng({ width: img.width, height: img.height, channels: img.channels, colorType: img.channels === 4 ? 6 : 2, data: img.data, filters });
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s >>> 24;
  };
}

function noiseImage(width, height, seed) {
  const next = lcg(seed);
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < data.length; i++) data[i] = next();
  return { width, height, channels: 3, data };
}

function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

// 160x120: random-noise outer area (keeps PNG > 20 KiB, > 8 colours, > 8 distinct IDAT bytes) with a
// structured centre box (80x60) of terrain palette bands plus an optional actor block (20x14: ink border,
// magenta body, HP-green bar). Actor pixels are outside the CLI palette and/or HP-bar green.
const TERRAIN_HEX = ['#9cbd84', '#527d8c', '#e0d0b0', '#426a7a'];
const CLI_PALETTE = ['#9cbd84', '#7da173', '#b9d39a', '#6d9370', '#527d8c', '#426a7a', '#7da7ae', '#3a6072', '#e0d0b0', '#c2b193', '#f1ecde', '#b39f80'];

function structuredGameImage(seed, { actor = true } = {}) {
  const w = 160;
  const h = 120;
  const img = noiseImage(w, h, seed);
  const terrain = TERRAIN_HEX.map(hexRgb);
  const box = { x: 40, y: 30, w: 80, h: 60 };
  for (let y = box.y; y < box.y + box.h; y++) {
    const band = terrain[Math.min(3, Math.floor(((y - box.y) * 4) / box.h))];
    for (let x = box.x; x < box.x + box.w; x++) setPixel(img, x, y, band);
  }
  if (actor) {
    const bx = box.x + 30;
    const by = box.y + 23;
    const ink = [0x2b, 0x23, 0x38];
    const magenta = [0xff, 0x00, 0xff];
    const hp = [0x4f, 0xc4, 0x6a];
    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 20; x++) {
        const edge = y === 0 || y === 13 || x === 0 || x === 19;
        const bar = y >= 2 && y <= 5 && x >= 4 && x <= 15;
        setPixel(img, bx + x, by + y, edge ? ink : bar ? hp : magenta);
      }
    }
  }
  return img;
}

// Capture console output while calling main() directly; always restores console.
async function runMain(argv) {
  const out = [];
  const err = [];
  const log = console.log;
  const error = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try {
    const code = await main(argv);
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

function tmpDir(t, prefix = 'pokeio-vc-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// ---------- tests ----------

test('decodePng decodes a solid 2x2 RGB PNG (colour type 2)', t => {
  const src = Buffer.alloc(12, 0x38);
  const png = encodePng({ width: 2, height: 2, data: src });
  const img = decodePng(png);
  assert.equal(img.width, 2);
  assert.equal(img.height, 2);
  assert.equal(img.channels, 3);
  assert.equal(img.colorType, 2);
  assert.equal(img.depth, 8);
  assert.deepEqual(img.data, src);
  assert.equal(img.chunks[0].type, 'IHDR');

  const st = pngStats(png);
  assert.equal(st.bytes, png.length);
  assert.equal(st.width, 2);
  assert.equal(st.height, 2);
  assert.equal(st.channels, 3);
  assert.equal(st.colorType, 2);
  assert.equal(st.depth, 8);
  assert.equal(st.crcOk, true);
  assert.equal(st.exactColours, 1);
  assert.equal(st.quantColours, 1);
  assert.equal(st.lumaEntropyBits, 0);
  assert.equal(st.darkSharePct, 100);
  assert.equal(st.topColours[0].hex, '#383838');
  assert.match(st.sha256, /^[0-9a-f]{64}$/);
  assert.equal(st.sha256, crypto.createHash('sha256').update(png).digest('hex'));

  // Uint8Array and file path inputs are accepted as well.
  assert.deepEqual(decodePng(new Uint8Array(png)).data, src);
  const tmp = tmpDir(t);
  const file = path.join(tmp, 'solid.png');
  fs.writeFileSync(file, png);
  const fromPath = pngStats(file);
  assert.equal(fromPath.sha256, st.sha256);
  assert.equal(fromPath.exactColours, 1);
});

test('decodePng unfilters all five PNG filter types (RGB and RGBA)', () => {
  const w = 4;
  const h = 8;
  const filters = [0, 1, 2, 3, 4, 4, 3, 2];
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) rgb[(y * w + x) * 3 + c] = (x * 37 + y * 91 + c * 53 + x * y * 29 + ((y * 7 + x * 3) % 11) * 17) & 255;
  const png = encodePng({ width: w, height: h, data: rgb, filters });
  const img = decodePng(png);
  assert.equal(img.width, w);
  assert.equal(img.height, h);
  assert.equal(img.channels, 3);
  assert.equal(img.colorType, 2);
  assert.deepEqual(img.data, rgb);

  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) rgba[(y * w + x) * 4 + c] = (x * 61 + y * 43 + c * 71 + x * y * 13 + ((x + y) % 5) * 31) & 255;
  for (let p = 0; p < w * h; p += 5) rgba[p * 4 + 3] = 0;
  for (let p = 1; p < w * h; p += 7) rgba[p * 4 + 3] = 255;
  const pngA = encodePng({ width: w, height: h, channels: 4, colorType: 6, data: rgba, filters: [4, 3, 2, 1, 0, 4, 1, 3] });
  const imgA = decodePng(pngA);
  assert.equal(imgA.channels, 4);
  assert.equal(imgA.colorType, 6);
  assert.equal(imgA.depth, 8);
  assert.deepEqual(imgA.data, rgba);
  for (let p = 0; p < w * h; p++) assert.equal(imgA.data[p * 4 + 3], rgba[p * 4 + 3]);
});

test('decodePng rejects malformed and unsupported PNGs with explicit messages', () => {
  const good = encodePng({ width: 4, height: 4, data: Buffer.alloc(48, 0x80) });
  assert.throws(() => decodePng(Buffer.concat([Buffer.from('notapng!'), good.subarray(8)])), /missing PNG signature/);

  const badCrc = Buffer.from(good);
  badCrc[badCrc.length - 1] ^= 0xff;
  assert.throws(() => decodePng(badCrc), /CRC mismatch in IEND chunk/);

  const idatOff = 8 + 25; // signature + IHDR chunk (12 + 13)
  const idatLen = good.readUInt32BE(idatOff);
  assert.throws(() => decodePng(good.subarray(0, idatOff + 12 + idatLen - 1)), /truncated IDAT chunk/);

  assert.throws(() => decodePng(good.subarray(0, good.length - 12)), /no IEND chunk/);

  const paletteType = encodePng({ width: 2, height: 2, channels: 1, colorType: 3, data: Buffer.alloc(4, 1) });
  assert.throws(() => decodePng(paletteType), /unsupported colour type 3 \(only 2 RGB and 6 RGBA\)/);

  const interlaced = encodePng({ width: 2, height: 2, data: Buffer.alloc(12, 1), interlace: 1 });
  assert.throws(() => decodePng(interlaced), /interlaced PNG \(Adam7\) not supported/);

  const deep = encodePng({ width: 2, height: 2, data: Buffer.alloc(12, 1), depth: 16 });
  assert.throws(() => decodePng(deep), /unsupported bit depth 16 \(only 8-bit\)/);

  const badFilter = encodePng({ width: 2, height: 1, data: Buffer.alloc(6, 9), filters: [7] });
  assert.throws(() => decodePng(badFilter), /invalid filter type 7 on row 0/);
});

test('dhash64, ahash32 and hammingHex are stable and distance-aware', () => {
  const gray = (width, height, fn) => {
    const img = { width, height, channels: 3, data: Buffer.alloc(width * height * 3) };
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const v = Math.max(0, Math.min(255, Math.round(fn(x, y))));
        setPixel(img, x, y, [v, v, v]);
      }
    return img;
  };
  const w = 18;
  const h = 8;
  const stripe = x => Math.floor(x / 2);
  // 9 block columns aligned to 2-px stripes: increasing ramp vs its inverse -> every comparison flips.
  const leftDarkRightBright = gray(w, h, x => 10 + stripe(x) * 30);
  const inverse = gray(w, h, x => 255 - (10 + stripe(x) * 30));
  const h1 = dhash64(leftDarkRightBright);
  const h2 = dhash64(inverse);
  assert.equal(h1.bits, 64);
  assert.equal(h1.hex.length, 16);
  assert.equal(h1.hex, '0000000000000000');
  assert.equal(h2.hex, 'ffffffffffffffff');
  assert.equal(hammingHex(h1.hex, h2.hex), 64);
  assert.equal(hammingHex(h1.hex, dhash64(leftDarkRightBright).hex), 0);

  // Horizontal (x-varying, peaked) gradient vs vertical (y-varying) gradient hash differently.
  const horizontal = gray(w, h, x => (stripe(x) <= 4 ? 20 + stripe(x) * 55 : 20 + (8 - stripe(x)) * 55));
  const vertical = gray(w, h, (x, y) => 20 + y * 30);
  assert.notEqual(dhash64(horizontal).hex, dhash64(vertical).hex);

  const a = ahash32(leftDarkRightBright);
  assert.equal(a.bits, 1024);
  assert.equal(a.hex.length, 256);
  assert.equal(hammingHex('0000', '000f'), 4);
  assert.equal(hammingHex('000F', '000f'), 0);
  assert.throws(() => hammingHex('00', '000'), /length mismatch/);
});

test('diffImages reports changed share, mean deviation and zone attribution', () => {
  const black = solidImage(4, 4, [0, 0, 0]);
  const one = solidImage(4, 4, [0, 0, 0]);
  setPixel(one, 0, 0, [20, 20, 20]);

  const d16 = diffImages(black, one, { threshold: 16 });
  assert.equal(d16.changedPct, 6.25);
  assert.equal(d16.meanAbs, 1.25);
  assert.equal(d16.changedPixels, 1);
  assert.equal(d16.totalPixels, 16);

  const d24 = diffImages(black, one, { threshold: 24 });
  assert.equal(d24.changedPct, 0);
  assert.equal(d24.changedPixels, 0);
  assert.equal(d24.meanAbs, 1.25);

  const z = diffImages(black, one, { threshold: 16, grid: 2 });
  assert.equal(z.zones.length, 4);
  assert.equal(z.zones[0].changedPct, 25);
  assert.equal(z.zones[0].meanAbs, 5);
  assert.equal(z.zones[0].changedPixels, 1);
  assert.equal(z.zones[0].totalPixels, 4);
  for (let i = 1; i < 4; i++) {
    assert.equal(z.zones[i].changedPct, 0);
    assert.equal(z.zones[i].meanAbs, 0);
  }

  const self = diffImages(black, black);
  assert.equal(self.changedPct, 0);
  assert.equal(self.meanAbs, 0);
  for (const zone of self.zones) assert.equal(zone.changedPct, 0);

  assert.throws(() => diffImages(black, solidImage(2, 2, [0, 0, 0])), /dimension mismatch 4x4 vs 2x2/);
});

test('pngStats colour/palette/dark-edge probes, paletteShare and actorShare', () => {
  // 8x8: four 2x2 dark blocks (#383838, luma 56) in a bright (#f8f8f8) field -> 16 dark px, each touching a bright one.
  const fixture = solidImage(8, 8, [0xf8, 0xf8, 0xf8]);
  const darkLines = [1, 2, 5, 6];
  for (const y of darkLines) for (const x of darkLines) setPixel(fixture, x, y, [0x38, 0x38, 0x38]);
  const st = pngStats(encodeImg(fixture));
  assert.equal(st.exactColours, 2);
  assert.equal(st.quantColours, 2);
  assert.equal(st.darkSharePct, 25);
  assert.equal(st.darkEdgeSharePct, 25);
  assert.ok(Math.abs(st.meanLuma - 200) <= 0.05, `meanLuma ${st.meanLuma}`);
  assert.equal(st.darkSharePct + st.darkEdgeSharePct, 50);

  const ps = paletteShare(fixture, ['#383838'], 0);
  assert.equal(ps.sharePct, 25);
  assert.equal(ps.exactSharePct, 25);
  assert.equal(ps.perColour.length, 1);
  assert.equal(ps.perColour[0].hex, '#383838');
  assert.equal(ps.perColour[0].sharePct, 25);
  const csv = paletteShare(fixture, '#383838, #f8f8f8', 24);
  assert.equal(csv.sharePct, 100);
  assert.equal(csv.exactSharePct, 100);
  assert.equal(csv.perColour[1].hex, '#f8f8f8');
  assert.throws(() => paletteShare(fixture, ['#zzz'], 24), /invalid palette colour/);

  const allWhite = pngStats(encodeImg(solidImage(4, 4, [0xf8, 0xf8, 0xf8])));
  assert.equal(allWhite.topColours[0].hex, '#f8f8f8');
  assert.equal(allWhite.lumaEntropyBits, 0);
  assert.equal(allWhite.exactColours, 1);

  // 20x20 '#9cbd84' terrain: centre box is x 5..14, y 5..14 (10x10 = 100 px).
  const terrain = solidImage(20, 20, [0x9c, 0xbd, 0x84]);
  // 8x4 ink block at x 6..13, y 8..11 (32 px) with 4 HP-green pixels inside it.
  const scene = solidImage(20, 20, [0x9c, 0xbd, 0x84]);
  for (let y = 8; y < 12; y++) for (let x = 6; x < 14; x++) setPixel(scene, x, y, [0x2b, 0x23, 0x38]);
  for (let x = 9; x < 13; x++) setPixel(scene, x, 9, [0x4f, 0xc4, 0x6a]);
  const hpOnly = solidImage(20, 20, [0x9c, 0xbd, 0x84]);
  for (let x = 9; x < 13; x++) setPixel(hpOnly, x, 9, [0x4f, 0xc4, 0x6a]);

  const clean = actorShare(terrain, { palette: DEFAULT_PALETTE });
  assert.deepEqual(clean.box, { x: 5, y: 5, w: 10, h: 10 });
  assert.equal(clean.boxPixels, 100);
  assert.equal(clean.actorShare, 0);
  assert.equal(clean.hpGreenShare, 0);
  // Muted terrain greens that satisfy the loose green-dominant test must not masquerade as HP bars.
  for (const hex of ['#7da173', '#6d9370']) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const grassShade = actorShare(solidImage(20, 20, [r, g, b]), { palette: DEFAULT_PALETTE });
    assert.equal(grassShade.actorShare, 0, `${hex} counted as actor`);
    assert.equal(grassShade.hpGreenShare, 0, `${hex} counted as HP green`);
  }

  // Default palette contains the ink, so only the 4 HP-green pixels are actors there (HP green itself is not in the palette).
  const withDefault = actorShare(scene, { palette: DEFAULT_PALETTE });
  assert.equal(withDefault.actorShare, 0.04);
  assert.equal(withDefault.hpGreenShare, 0.04);
  assert.equal(withDefault.outsidePaletteShare, 0.04);
  assert.equal(DEFAULT_PALETTE.includes('#2b2338'), true);
  assert.equal(DEFAULT_PALETTE.length, 86); // 16 grounds x 5 colours minus one duplicate + 7 master tokens
  assert.ok(withDefault.actorShare > 0 && withDefault.hpGreenShare > 0);

  // Palette without ink: ink block + HP green are outside -> 32/100 actor pixels.
  const inkOutside = actorShare(scene, { palette: ['#9cbd84'] });
  assert.equal(inkOutside.actorShare, 0.32);
  assert.equal(inkOutside.outsidePaletteShare, 0.32);
  assert.equal(inkOutside.hpGreenShare, 0.04);

  // HP-green pixels stay actors even when they match a palette colour.
  const greenInPalette = actorShare(hpOnly, { palette: ['#9cbd84', '#4fc46a'] });
  assert.equal(greenInPalette.actorShare, 0.04);
  assert.equal(greenInPalette.hpGreenShare, 0.04);
  assert.equal(greenInPalette.outsidePaletteShare, 0);

  // Empty palette skips the outside-palette rule.
  const nullPalette = actorShare(scene, { palette: null });
  assert.equal(nullPalette.actorShare, 0.04);
  assert.equal(nullPalette.outsidePaletteShare, 0);
});

test('contrast math, parseCssColor and auditContrast follow WCAG 2.x', () => {
  assert.equal(contrastRatio([0, 0, 0, 1], [255, 255, 255, 1]), 21);
  assert.ok(Math.abs(contrastRatio('#383838', '#f8f8f8') - 11.04) <= 0.01);
  assert.ok(Math.abs(contrastRatio('#ffffff', '#e83838') - 4.16) <= 0.01);

  assert.deepEqual(parseCssColor('#fff'), [255, 255, 255, 1]);
  assert.deepEqual(parseCssColor('#ffff'), [255, 255, 255, 1]);
  assert.deepEqual(parseCssColor('rgb(255 255 255 / 50%)'), [255, 255, 255, 0.5]);
  assert.deepEqual(parseCssColor('rgba(0,0,0,0.5)'), [0, 0, 0, 0.5]);
  assert.deepEqual(parseCssColor('transparent'), [0, 0, 0, 0]);
  assert.deepEqual(parseCssColor('white'), [255, 255, 255, 1]);
  assert.deepEqual(parseCssColor('black'), [0, 0, 0, 1]);
  assert.equal(parseCssColor('not-a-colour'), null);
  assert.equal(parseCssColor('rgb(1, 2)'), null);
  assert.equal(parseCssColor('#12345'), null);
  assert.equal(parseCssColor(null), null);
  assert.equal(parseCssColor(undefined), null);

  const samples = [
    { selector: '#red', text: 'Go', fg: '#ffffff', bg: '#e83838', fontSizePx: 10, fontWeight: 400 },
    { selector: '#redBig', text: 'Go', fg: '#ffffff', bg: '#e83838', fontSizePx: 24, fontWeight: 400 },
    { selector: '#redBold', text: 'Go', fg: '#ffffff', bg: '#e83838', fontSizePx: 18.66, fontWeight: 700 },
    { selector: '#redSmallBold', text: 'Go', fg: '#ffffff', bg: '#e83838', fontSizePx: 18.66, fontWeight: 400 },
    { selector: '#nobg', text: 'Go', fg: '#fff', bg: null, fontSizePx: 10, fontWeight: 400 },
  ];
  const res = auditContrast(samples);
  assert.equal(res.length, 5);
  const bySel = Object.fromEntries(res.map(r => [r.selector, r]));
  assert.equal(bySel['#red'].verdict, 'FAIL');
  assert.equal(bySel['#red'].required, 4.5);
  assert.equal(bySel['#red'].large, false);
  assert.equal(bySel['#red'].ratio, 4.16);
  assert.equal(bySel['#redBig'].verdict, 'PASS');
  assert.equal(bySel['#redBig'].required, 3);
  assert.equal(bySel['#redBig'].large, true);
  assert.equal(bySel['#redBold'].large, true);
  assert.equal(bySel['#redBold'].required, 3);
  assert.equal(bySel['#redBold'].verdict, 'PASS');
  assert.equal(bySel['#redSmallBold'].large, false);
  assert.equal(bySel['#redSmallBold'].required, 4.5);
  assert.equal(bySel['#redSmallBold'].verdict, 'FAIL');
  assert.equal(bySel['#nobg'].verdict, 'SKIP');
  assert.equal(bySel['#nobg'].ratio, null);
  assert.equal(auditContrast([{ selector: '#x', text: 'x', fg: '#000', bg: 'bogus', fontSizePx: 10, fontWeight: 400 }])[0].verdict, 'SKIP');
  assert.equal(auditContrast(samples, { normal: 7, large: 5 })[0].required, 7);

  // Translucent fg is composited over the opaque bg; translucent bg is composited over white first.
  const translucent = contrastRatio('rgba(0, 0, 0, 0.5)', '#ffffff');
  assert.ok(Math.abs(translucent - 3.98) <= 0.02, `translucent ratio ${translucent}`);
  assert.ok(translucent < 21 && translucent > contrastRatio('rgba(0, 0, 0, 0.2)', '#ffffff'));
  assert.equal(contrastRatio('#ffffff', 'rgba(0, 0, 0, 0.5)'), translucent);
  assert.equal(contrastRatio('#fff', 'not-a-colour'), null);
});

test('CLI pair/dir modes enforce diff, identity, expect, JSON and meta gates', async t => {
  const tmp = tmpDir(t);
  const red = encodeImg(solidImage(2, 2, [255, 0, 0]));
  const blue = encodeImg(solidImage(2, 2, [0, 0, 255]));
  const redA = path.join(tmp, 'red-a.png');
  const redB = path.join(tmp, 'red-b.png');
  const bluePath = path.join(tmp, 'blue.png');
  const corrupt = path.join(tmp, 'corrupt.png');
  fs.writeFileSync(redA, red);
  fs.writeFileSync(redB, red);
  fs.writeFileSync(bluePath, blue);
  fs.writeFileSync(corrupt, Buffer.from('this is not a png'));

  // identical pair + --require-diff 1 -> FAIL 1
  let r = await runMain(['--pair', redA, redB, '--require-diff', '1']);
  assert.equal(r.code, 1);
  assert.match(r.out, /VISUAL file=red-a\.png~red-b\.png size=2x2 changed_pct=0\.000 mean_abs=0\.000 .*verdict=FAIL reason=/);
  assert.match(r.out, /SCENE-COMPARABLE file=red-a\.png~red-b\.png .*verdict=N\/A/);
  assert.match(r.out, /VISUAL-CHECK pairs=1 pass=0 fail=1 contrast_pass=0 contrast_fail=0 contrast_skip=0 verdict=FAIL/);

  // identical pair + --require-identical -> PASS 0
  r = await runMain(['--pair', redA, redB, '--require-identical']);
  assert.equal(r.code, 0);
  assert.match(r.out, /VISUAL file=red-a\.png~red-b\.png .*verdict=PASS/);

  // changed pair + --require-diff 5 -> PASS 0
  r = await runMain(['--pair', redA, bluePath, '--require-diff', '5', '--heat', '4']);
  assert.equal(r.code, 0);
  assert.match(r.out, /changed_pct=100\.000 mean_abs=170\.000 .*verdict=PASS/);
  assert.match(r.out, /ZONES file=red-a\.png~blue\.png grid=3 changed_pct=/);
  assert.match(r.out, /HEAT file=red-a\.png~blue\.png grid=4 changed_pct=/);
  assert.match(r.out, /PALETTE file=red-a\.png~blue\.png tol=24 share_before=/);

  // --max-diff guard -> FAIL 1
  r = await runMain(['--pair', redA, bluePath, '--max-diff', '10']);
  assert.equal(r.code, 1);
  assert.match(r.out, /> max 10/);

  // --expect mismatch -> FAIL 1
  r = await runMain(['--pair', redA, bluePath, '--expect', '4x4']);
  assert.equal(r.code, 1);
  assert.match(r.out, /not in --expect/);

  // corrupt PNG -> ERROR 2
  r = await runMain(['--pair', corrupt, redA]);
  assert.equal(r.code, 2);
  assert.match(r.err, /missing PNG signature/);
  assert.match(r.err, /VISUAL-CHECK pairs=0 pass=0 fail=0 contrast_pass=0 contrast_fail=0 contrast_skip=0 verdict=ERROR/);

  // --stats
  r = await runMain(['--stats', redA]);
  assert.equal(r.code, 0);
  assert.match(r.out, /STATS file=red-a\.png size=2x2 bytes=\d+ exact=1 quant=1 /);

  // directory mode: missing counterpart lines (meta.json is not a PNG)
  const db = path.join(tmp, 'dir-before');
  const da = path.join(tmp, 'dir-after');
  fs.mkdirSync(db);
  fs.mkdirSync(da);
  fs.writeFileSync(path.join(db, 'x.png'), red);
  fs.writeFileSync(path.join(da, 'y.png'), blue);
  fs.writeFileSync(path.join(da, 'meta.json'), '{}');
  r = await runMain(['--before', db, '--after', da]);
  assert.equal(r.code, 1);
  assert.match(r.out, /PAIR-MISSING file=x\.png side=after/);
  assert.match(r.out, /PAIR-MISSING file=y\.png side=before/);
  assert.match(r.out, /VISUAL-CHECK pairs=2 pass=0 fail=2 /);

  // --json via child process: stdout is exactly one JSON document
  const stdout = execFileSync(process.execPath, [TOOL, '--pair', redA, bluePath, '--require-diff', '5', '--json'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const doc = JSON.parse(stdout);
  assert.equal(doc.summary.verdict, 'PASS');
  assert.equal(doc.summary.pairs, 1);
  assert.equal(doc.summary.pass, 1);
  assert.equal(doc.pairs.length, 1);
  assert.equal(doc.pairs[0].changedPct, 100);
  assert.equal(doc.pairs[0].verdict, 'PASS');

  // meta with a failing contrast sample -> FAIL, --skip-contrast -> PASS
  const mb = path.join(tmp, 'meta-before');
  const ma = path.join(tmp, 'meta-after');
  fs.mkdirSync(mb);
  fs.mkdirSync(ma);
  fs.writeFileSync(path.join(mb, 'same.png'), red);
  fs.writeFileSync(path.join(ma, 'same.png'), red);
  const metaWithFail = {
    tool: 'shots.mjs',
    seed: 1524782189,
    starter: 'bulbasaur',
    frames: 64,
    virtualStepMs: 15.625,
    font: { family: 'Press Start 2P', loaded: true, fallback: false },
    shots: [
      {
        name: 'same.png',
        width: 2,
        height: 2,
        dpr: 1,
        mobile: false,
        frames: 64,
        media: { reducedMotion: true, pointerCoarse: false },
        dom: { contrast: [{ selector: '#bad', text: 'White', fg: 'rgb(255, 255, 255)', bg: 'rgb(232, 56, 56)', fontSizePx: 10, fontWeight: 400 }] },
      },
    ],
    errors: [],
  };
  fs.writeFileSync(path.join(mb, 'meta.json'), JSON.stringify(metaWithFail));
  fs.writeFileSync(path.join(ma, 'meta.json'), JSON.stringify(metaWithFail));
  r = await runMain(['--before', mb, '--after', ma]);
  assert.equal(r.code, 1);
  assert.match(r.out, /CONTRAST set=after shot=same\.png selector="#bad" text="White" fg=rgb\(255,255,255\) bg=rgb\(232,56,56\) ratio=4\.16 required=4\.5 verdict=FAIL/);
  assert.match(r.out, /SCENE-COMPARABLE file=same\.png seed=1524782189 starter=bulbasaur frames=64 font_loaded=true verdict=YES/);
  // Only after-set contrast failures gate; the same failing sample in both sets counts once (after).
  assert.match(r.out, /VISUAL-CHECK pairs=1 pass=1 fail=0 contrast_pass=0 contrast_fail=1 contrast_skip=0 verdict=FAIL/);
  r = await runMain(['--before', mb, '--after', ma, '--skip-contrast']);
  assert.equal(r.code, 0);
  assert.match(r.out, /VISUAL-CHECK pairs=1 pass=1 fail=0 contrast_pass=0 contrast_fail=0 contrast_skip=0 verdict=PASS/);

  // Regression: before-set contrast failures are baseline evidence and do not gate; object-valued top-level
  // frames maps ({start, game}) compare equal by value; a real frames/where change still marks uncomparable.
  const fb = path.join(tmp, 'meta-fail-before');
  const fa = path.join(tmp, 'meta-pass-after');
  fs.mkdirSync(fb);
  fs.mkdirSync(fa);
  fs.writeFileSync(path.join(fb, 'same.png'), red);
  fs.writeFileSync(path.join(fa, 'same.png'), blue);
  const failSample = { selector: '#bad', text: 'White', fg: 'rgb(255, 255, 255)', bg: 'rgb(232, 56, 56)', fontSizePx: 10, fontWeight: 400 };
  const passSample = { selector: '#good', text: 'Ink', fg: 'rgb(43, 35, 56)', bg: 'rgb(251, 246, 228)', fontSizePx: 8, fontWeight: 400 };
  const metaForContrast = (seed, sample, extra = {}) => ({
    tool: 'shots.mjs',
    seed,
    starter: 'bulbasaur',
    frames: extra.frames ?? { start: 64, game: 200 },
    virtualStepMs: 15.625,
    font: { family: 'Press Start 2P', loaded: true, fallback: false },
    shots: [
      {
        name: 'same.png',
        width: 2,
        height: 2,
        dpr: 1,
        mobile: false,
        frames: extra.shotFrames ?? 64,
        where: extra.where ?? 'Alola · Route',
        media: { reducedMotion: false, pointerCoarse: false },
        dom: { contrast: [sample] },
      },
    ],
    errors: [],
  });
  fs.writeFileSync(path.join(fb, 'meta.json'), JSON.stringify(metaForContrast(7, failSample)));
  fs.writeFileSync(path.join(fa, 'meta.json'), JSON.stringify(metaForContrast(7, passSample)));
  r = await runMain(['--before', fb, '--after', fa, '--require-diff', '5']);
  assert.equal(r.code, 0, r.out + '\n' + r.err);
  assert.match(r.out, /SCENE-COMPARABLE file=same\.png seed=7 starter=bulbasaur frames=\{"start":64,"game":200\} font_loaded=true verdict=YES/);
  assert.match(r.out, /comparable=yes verdict=PASS/);
  assert.match(r.out, /CONTRAST set=before shot=same\.png selector="#bad" .*ratio=4\.16 required=4\.5 verdict=FAIL/);
  assert.match(r.out, /CONTRAST set=after shot=same\.png selector="#good" .*verdict=PASS/);
  assert.match(r.out, /VISUAL-CHECK pairs=1 pass=1 fail=0 contrast_pass=1 contrast_fail=0 contrast_skip=0 verdict=PASS/);

  // A genuinely different frames map or where string is still uncomparable and fails --require-diff.
  fs.writeFileSync(path.join(fa, 'meta.json'), JSON.stringify(metaForContrast(7, passSample, { frames: { start: 64, game: 201 } })));
  r = await runMain(['--before', fb, '--after', fa, '--require-diff', '5']);
  assert.equal(r.code, 1);
  assert.match(
    r.out,
    /SCENE-COMPARABLE file=same\.png .*frames=\{"start":64,"game":201\} .*verdict=NO reason="frames before=\{\\"start\\":64,\\"game\\":200\} after=\{\\"start\\":64,\\"game\\":201\}"/,
  );
  assert.match(r.out, /comparable=no attributable=NO .*verdict=FAIL/);
  fs.writeFileSync(path.join(fa, 'meta.json'), JSON.stringify(metaForContrast(7, passSample, { where: 'Alola · Volcano' })));
  r = await runMain(['--before', fb, '--after', fa, '--require-diff', '5']);
  assert.equal(r.code, 1);
  assert.match(r.out, /SCENE-COMPARABLE file=same\.png .*verdict=NO reason="shot\.where before=/);

  // uncomparable meta + --require-diff -> FAIL 1; --allow-uncomparable -> PASS 0
  const ub = path.join(tmp, 'unc-before');
  const ua = path.join(tmp, 'unc-after');
  fs.mkdirSync(ub);
  fs.mkdirSync(ua);
  fs.writeFileSync(path.join(ub, 'same.png'), red);
  fs.writeFileSync(path.join(ua, 'same.png'), blue);
  const metaFor = seed => ({
    seed,
    starter: 'bulbasaur',
    frames: 64,
    virtualStepMs: 15.625,
    font: { loaded: true, fallback: false },
    shots: [{ name: 'same.png', width: 2, height: 2, dpr: 1, mobile: false, frames: 64, media: { reducedMotion: true, pointerCoarse: false } }],
    errors: [],
  });
  fs.writeFileSync(path.join(ub, 'meta.json'), JSON.stringify(metaFor(1)));
  fs.writeFileSync(path.join(ua, 'meta.json'), JSON.stringify(metaFor(2)));
  r = await runMain(['--before', ub, '--after', ua, '--require-diff', '5']);
  assert.equal(r.code, 1);
  assert.match(r.out, /SCENE-COMPARABLE file=same\.png .*verdict=NO reason="seed before=1 after=2"/);
  assert.match(r.out, /comparable=no attributable=NO .*verdict=FAIL/);
  r = await runMain(['--before', ub, '--after', ua, '--require-diff', '5', '--allow-uncomparable']);
  assert.equal(r.code, 0);
  assert.match(r.out, /comparable=no attributable=NO .*verdict=PASS/);
});

test('manifest write + verify, usage errors and the actor CLI gate', async t => {
  const tmp = tmpDir(t);
  const red = encodeImg(solidImage(2, 2, [255, 0, 0]));
  const redA = path.join(tmp, 'red-a.png');
  fs.writeFileSync(redA, red);

  // usage / error paths: exit 2, no throw escapes, final line always prints
  const usageCases = [
    [],
    ['--before', 'missing-dir', '--after', 'missing-dir'],
    ['--pair', redA, redA, '--expect', '12by3'],
    ['--bogus'],
    ['--pair', redA],
    ['--pair', redA, redA, '--threshold', 'abc'],
    ['--pair', redA, redA, '--require-diff', '101'],
    ['--pair', redA, redA, '--palette', '#zzz'],
    ['--before', redA, '--after', redA],
    ['--stats', '--json'],
  ];
  for (const args of usageCases) {
    const r = await runMain(args);
    assert.equal(r.code, 2, `args ${JSON.stringify(args)} -> ${r.code}`);
    assert.match(r.err, /verdict=ERROR/, `args ${JSON.stringify(args)} missing final ERROR line`);
  }
  const help = await runMain(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /Usage:/);

  const beforeDir = path.join(tmp, 'before');
  const afterDir = path.join(tmp, 'after');
  const shots = [
    { name: 'start.png', mobile: false, game: false },
    { name: 'start-360.png', mobile: true, game: false },
    { name: 'game.png', mobile: false, game: true },
    { name: 'game-360.png', mobile: true, game: true },
    { name: 'battle.png', mobile: false, game: true },
    { name: 'settings.png', mobile: false, game: false },
    { name: 'biome.png', mobile: false, game: true },
    { name: 'motion.png', mobile: false, game: true },
    { name: 'mobile-landscape.png', mobile: true, game: true },
  ];
  const passingSample = { selector: '#meName', text: 'Bulbasaur', fg: 'rgb(43, 35, 56)', bg: 'rgb(251, 246, 228)', fontSizePx: 8, fontWeight: 400 };

  const writeSet = (dir, kind) => {
    fs.mkdirSync(dir, { recursive: true });
    const metaShots = [];
    shots.forEach((shot, i) => {
      const img = kind === 'before' ? noiseImage(160, 120, 1000 + i) : shot.game ? structuredGameImage(2000 + i, { actor: true }) : noiseImage(160, 120, 3000 + i);
      const png = encodeImg(img);
      fs.writeFileSync(path.join(dir, shot.name), png);
      const st = pngStats(png);
      assert.ok(st.bytes >= 20480, `${kind}/${shot.name} bytes ${st.bytes}`);
      assert.ok(st.exactColours > 8 && st.distinctIdatBytes > 8);
      metaShots.push({
        name: shot.name,
        width: 160,
        height: 120,
        dpr: 1,
        mobile: shot.mobile,
        frames: 64,
        media: { reducedMotion: true, pointerCoarse: shot.mobile },
        bytes: st.bytes,
        sha256: st.sha256,
        overflow: { docScrollWidth: 160, docClientWidth: 160, docScrollHeight: 120, docClientHeight: 120 },
        network: { bad: [], failures: [] },
        dom: {
          contrast:
            shot.name === 'game.png'
              ? kind === 'before'
                ? [{ selector: '.btn.primary', text: 'Play', fg: 'rgb(255, 255, 255)', bg: 'rgb(232, 56, 56)', fontSizePx: 10, fontWeight: 400 }]
                : [passingSample]
              : [],
        },
      });
    });
    const meta = {
      tool: 'shots.mjs',
      version: 2,
      seed: 1524782189,
      starter: 'bulbasaur',
      frames: 64,
      virtualStepMs: 15.625,
      font: { family: 'Press Start 2P', loaded: true, fallback: false },
      shots: metaShots,
      errors: [],
    };
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  };
  writeSet(beforeDir, 'before');
  writeSet(afterDir, 'after');

  // manifest write: PASS, 14 rubric checks, actor gate green, R1/R4/R7/R11/R12/R14 green
  const manifest = path.join(tmp, 'manifest.json');
  const paletteArg = CLI_PALETTE.join(',');
  let r = await runMain(['--before', beforeDir, '--after', afterDir, '--expect', '160x120', '--require-diff', '5', '--palette', paletteArg, '--write-manifest', manifest]);
  assert.equal(r.code, 0, r.out + '\n' + r.err);
  assert.match(r.out, /ACTOR file=game\.png box=80x60 actor_share=0\.0583 hp_green=0\.0100 required=0\.0050 verdict=PASS/);
  assert.match(r.out, /SCENE-COMPARABLE file=game\.png seed=1524782189 starter=bulbasaur frames=64 font_loaded=true verdict=YES/);
  assert.match(r.out, /CHECK id=R1 .*verdict=pass/);
  assert.match(r.out, /CHECK id=R4 .*verdict=pass/);
  assert.match(r.out, /CHECK id=R7 .*verdict=pass/);
  assert.match(r.out, /CHECK id=R11 .*verdict=pass/);
  assert.match(r.out, /CHECK id=R12 .*verdict=pass/);
  assert.match(r.out, /CHECK id=R14 .*verdict=pass/);
  assert.match(r.out, /CHECK id=R13 .*verdict=skip/);
  assert.match(r.out, /VISUAL-CHECK pairs=9 pass=9 fail=0 contrast_pass=1 contrast_fail=0 contrast_skip=0 checks_pass=6 checks_fail=0 verdict=PASS/);

  // Baseline contrast evidence: before fails are recorded in the manifest but only the after set gates.
  assert.match(r.out, /CONTRAST set=before shot=game\.png selector="\.btn\.primary" .*ratio=4\.16 required=4\.5 verdict=FAIL/);

  const doc = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  assert.equal(doc.schema, 'pokeio-screenshots/1');
  assert.equal(doc.generator, 'tools/visual-check.mjs');
  assert.equal(doc.palette.source, 'cli');
  assert.equal(doc.palette.colors.length, CLI_PALETTE.length);
  assert.equal(doc.palette.ink, '#2b2338');
  assert.deepEqual(
    doc.checks.map(c => c.id),
    ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14'],
  );
  assert.deepEqual(doc.summary.gating, ['R7', 'R10', 'R11', 'R12', 'R14']);
  assert.equal(doc.summary.contrastGate, 'after');
  assert.deepEqual(doc.summary.contrastBefore, { pass: 0, fail: 1, skip: 0 });
  assert.equal(doc.summary.contrastFail, 0);
  assert.equal(doc.sets.before.contrast.fail, 1);
  assert.equal(doc.sets.after.contrast.fail, 0);
  assert.equal(doc.checks.find(c => c.id === 'R7').verdict, 'pass');
  assert.deepEqual(doc.checks.find(c => c.id === 'R7').before, { pass: 0, fail: 1, skip: 0 });
  assert.deepEqual(doc.checks.find(c => c.id === 'R7').after, { pass: 1, fail: 0, skip: 0 });
  assert.equal(doc.checks.find(c => c.id === 'R1').gating, false);
  assert.equal(doc.checks.find(c => c.id === 'R4').gating, false);
  assert.equal(doc.checks.find(c => c.id === 'R7').gating, true);
  assert.equal(doc.checks.find(c => c.id === 'R14').gating, true);
  assert.equal(doc.sets.before.shots.length, 9);
  assert.equal(doc.sets.after.shots.length, 9);
  assert.equal(doc.sets.after.dir, 'after');
  assert.equal(doc.sets.after.shots.find(s => s.name === 'game.png').file, 'after/game.png');
  assert.equal(doc.sets.after.shots.find(s => s.name === 'game.png').metrics.paletteCoverage, 0.9417);
  assert.equal(doc.pairs.length, 9);
  assert.equal(doc.summary.verdict, 'PASS');
  assert.equal(doc.summary.checksFail, 0);
  assert.equal(doc.summary.checksGatingFail, 0);

  // --verify on the untouched set -> PASS
  r = await runMain(['--verify', manifest]);
  assert.equal(r.code, 0, r.out + '\n' + r.err);
  assert.match(r.out, /VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS/);

  // corrupt one byte of a PNG -> --verify FAIL (exit 1), then restore
  const gamePath = path.join(afterDir, 'game.png');
  const original = fs.readFileSync(gamePath);
  const mutated = Buffer.from(original);
  mutated[Math.floor(mutated.length / 2)] ^= 0xff;
  fs.writeFileSync(gamePath, mutated);
  r = await runMain(['--verify', manifest]);
  assert.equal(r.code, 1);
  assert.match(r.out, /VERIFY-FAIL set=after shot=game\.png decode failed:/);
  assert.match(r.out, /VERIFY sets=2 shots=18 ok=17 fail=\d+ verdict=FAIL/);
  fs.writeFileSync(gamePath, original);

  // edit a manifest sha256 -> --verify FAIL (exit 1)
  const edited = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  edited.sets.after.shots.find(s => s.name === 'game.png').sha256 = '0'.repeat(64);
  const manifest2 = path.join(tmp, 'manifest-edited.json');
  fs.writeFileSync(manifest2, JSON.stringify(edited));
  r = await runMain(['--verify', manifest2]);
  assert.equal(r.code, 1);
  assert.match(r.out, /VERIFY-FAIL set=after shot=game\.png field=sha256 /);
  assert.match(r.out, /VERIFY sets=2 shots=18 ok=17 fail=\d+ verdict=FAIL/);

  // verify error paths: missing file, invalid JSON, wrong schema -> ERROR 2
  r = await runMain(['--verify', path.join(tmp, 'nope.json')]);
  assert.equal(r.code, 2);
  assert.match(r.err, /VERIFY sets=0 shots=0 ok=0 fail=0 verdict=ERROR/);
  const badJson = path.join(tmp, 'bad.json');
  fs.writeFileSync(badJson, '{not json');
  assert.equal((await runMain(['--verify', badJson])).code, 2);
  const wrongSchema = path.join(tmp, 'wrong-schema.json');
  fs.writeFileSync(wrongSchema, JSON.stringify({ schema: 'other/1' }));
  assert.equal((await runMain(['--verify', wrongSchema])).code, 2);

  // actor CLI gate: terrain-only centre box fails, actor pixels pass
  const negBefore = path.join(tmp, 'actor-neg-before');
  const negAfter = path.join(tmp, 'actor-neg-after');
  fs.mkdirSync(negBefore);
  fs.mkdirSync(negAfter);
  fs.writeFileSync(path.join(negBefore, 'game.png'), encodeImg(solidImage(40, 40, [0x52, 0x7d, 0x8c])));
  fs.writeFileSync(path.join(negAfter, 'game.png'), encodeImg(solidImage(40, 40, [0x9c, 0xbd, 0x84])));
  r = await runMain(['--before', negBefore, '--after', negAfter, '--palette', '#9cbd84']);
  assert.equal(r.code, 1);
  assert.match(r.out, /ACTOR file=game\.png box=20x20 actor_share=0\.0000 hp_green=0\.0000 required=0\.0050 verdict=FAIL/);
  assert.match(r.out, /VISUAL-CHECK pairs=1 pass=0 fail=1 /);
  assert.match(r.out, /verdict=FAIL/);

  const posAfter = path.join(tmp, 'actor-pos-after');
  fs.mkdirSync(posAfter);
  const withActor = solidImage(40, 40, [0x9c, 0xbd, 0x84]);
  for (let y = 18; y < 22; y++) for (let x = 16; x < 24; x++) setPixel(withActor, x, y, [0xff, 0x00, 0xff]);
  fs.writeFileSync(path.join(posAfter, 'game.png'), encodeImg(withActor));
  r = await runMain(['--before', negBefore, '--after', posAfter, '--palette', '#9cbd84']);
  assert.equal(r.code, 0, r.out + '\n' + r.err);
  assert.match(r.out, /ACTOR file=game\.png box=20x20 actor_share=0\.0800 hp_green=0\.0000 required=0\.0050 verdict=PASS/);
  assert.match(r.out, /VISUAL-CHECK pairs=1 pass=1 fail=0 .*verdict=PASS/);
});
