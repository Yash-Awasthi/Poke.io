// Terrain palette statistics and readability sampler. Zero dependencies; Node + browser page.
// CLI: node tools/terrain-stats.mjs --self-test
import { TERRAIN_MINIMAP, TERRAIN_PALETTES, TERRAIN_ROLES } from '../public/js/terrain-palette.js';
import { PROP_PALS, TILE_SPECS } from '../public/js/terrain-tiles.js';

const HEX_RE = /^#[0-9a-f]{6}$/i;

/** Parse '#rrggbb' into [r, g, b] ints 0..255; throws on malformed input. */
export function parseHex(hex) {
  if (typeof hex !== 'string' || !HEX_RE.test(hex)) throw new Error(`parseHex: malformed hex ${JSON.stringify(hex)}`);
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

const byteHex = value => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('rgbToHex: channel must be a finite number');
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
};

/** Format a colour as lowercase '#rrggbb' from rgbToHex(r, g, b) or rgbToHex([r, g, b]). */
export function rgbToHex(r, g, b) {
  const [rr, gg, bb] = Array.isArray(r) ? r : [r, g, b];
  return `#${byteHex(rr)}${byteHex(gg)}${byteHex(bb)}`;
}

/** sRGB 0..1 -> linear 0..1 (IEC 61966-2-1 transfer function). */
export function srgbToLin(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

const colorToRgb = color => {
  if (Array.isArray(color)) {
    if (color.length < 3) throw new Error('color must be [r, g, b]');
    const rgb = [color[0], color[1], color[2]];
    for (const c of rgb) if (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 255) throw new Error('color channels must be finite numbers in 0..255');
    return rgb;
  }
  return parseHex(color);
};

/** WCAG 2.x relative luminance for '#rrggbb' or [r, g, b] (0..255). */
export function relativeLuma(color) {
  const [r, g, b] = colorToRgb(color);
  return 0.2126 * srgbToLin(r / 255) + 0.7152 * srgbToLin(g / 255) + 0.0722 * srgbToLin(b / 255);
}

/** WCAG 2.x contrast ratio between two colours ('#rrggbb' or [r, g, b]). */
export function contrastRatio(a, b) {
  const la = relativeLuma(a);
  const lb = relativeLuma(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const pickChannels = (r, g, b) => {
  const rgb = Array.isArray(r) ? [r[0], r[1], r[2]] : [r, g, b];
  for (const c of rgb) if (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 255) throw new Error('rgb channels must be finite numbers in 0..255');
  return rgb;
};

const hueOf = (r, g, b, mx, d) => {
  if (d === 0) return 0;
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  if (h >= 360) h -= 360;
  return h;
};

/** RGB 0..255 -> { h: degrees 0..360, s: 0..1, v: 0..1 }; accepts (r, g, b) or a single [r, g, b]. */
export function rgbToHsv(r, g, b) {
  const [rr, gg, bb] = pickChannels(r, g, b);
  const mx = Math.max(rr, gg, bb);
  const mn = Math.min(rr, gg, bb);
  const d = mx - mn;
  return { h: hueOf(rr, gg, bb, mx, d), s: mx === 0 ? 0 : d / mx, v: mx / 255 };
}

/** RGB 0..255 -> { h: degrees 0..360, s: 0..1, l: 0..1 }; accepts (r, g, b) or a single [r, g, b]. */
export function rgbToHsl(r, g, b) {
  const [rr, gg, bb] = pickChannels(r, g, b);
  const mx = Math.max(rr, gg, bb);
  const mn = Math.min(rr, gg, bb);
  const d = mx - mn;
  const l = (mx + mn) / 510;
  const denom = 1 - Math.abs(2 * l - 1);
  return { h: hueOf(rr, gg, bb, mx, d), s: d === 0 ? 0 : d / 255 / denom, l };
}

/** RGB 0..255 -> CIE Lab (D65) [L, a, b]; accepts (r, g, b) or a single [r, g, b]. */
export function rgbToLab(r, g, b) {
  const [rr, gg, bb] = pickChannels(r, g, b);
  const R = srgbToLin(rr / 255);
  const G = srgbToLin(gg / 255);
  const B = srgbToLin(bb / 255);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X);
  const fy = f(Y);
  const fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 colour difference (Euclidean distance in Lab). */
export function deltaE76(labA, labB) {
  const dL = labA[0] - labB[0];
  const da = labA[1] - labB[1];
  const db = labA[2] - labB[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

/** Count distinct 24-bit ints in an array or Uint32Array. */
export function uniqueRgb(values) {
  const seen = new Set();
  if (!values) return 0;
  for (const v of values) seen.add((v >>> 0) & 0xffffff);
  return seen.size;
}

const gatherHexes = value => {
  const out = [];
  if (typeof value === 'string') {
    if (HEX_RE.test(value)) out.push(value.toLowerCase());
  } else if (Array.isArray(value)) {
    for (const item of value) out.push(...gatherHexes(item));
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) out.push(...gatherHexes(item));
  }
  return out;
};

/** Unique [L, a, b] triples for every terrain palette, prop palette, minimap and role hex. */
export function paletteLab(specs = TILE_SPECS) {
  const hexes = new Set();
  const add = value => {
    if (typeof value === 'string') {
      if (HEX_RE.test(value)) hexes.add(value.toLowerCase());
    } else if (Array.isArray(value)) {
      for (const item of value) add(item);
    } else if (value && typeof value === 'object') {
      for (const item of Object.values(value)) add(item);
    }
  };
  for (const pal of Object.values(TERRAIN_PALETTES)) add(pal);
  for (const pal of Object.values(PROP_PALS)) add(pal);
  for (const hex of Object.values(TERRAIN_MINIMAP)) add(hex);
  for (const role of Object.values(TERRAIN_ROLES)) add(role);
  if (specs && typeof specs === 'object') {
    for (const spec of Object.values(specs)) {
      if (!spec || typeof spec !== 'object') continue;
      add(spec.mini);
      if (spec.key != null) {
        add(TERRAIN_PALETTES[spec.key]);
        add(PROP_PALS[spec.key]);
      }
    }
  }
  const out = [];
  for (const hex of hexes) out.push(rgbToLab(parseHex(hex)));
  return out;
}

/**
 * Page-serialisable sampler: reads the #game canvas centre 60% x 55% and reports ground share
 * (samples within dE76 <= 8 of a palette Lab triple), high-chroma share and mean ground L*.
 * References only its arguments and `document`; safe to inject as `(${terrainStats})(paletteLab, 2)`.
 */
export function terrainStats(labs, stride = 2) {
  const zero = { n: 0, groundShare: 0, highChromaShare: 0, groundLuma: 0 };
  if (typeof document === 'undefined') return zero;
  try {
    const canvas = document.querySelector('#game');
    if (!canvas || typeof canvas.getContext !== 'function') return zero;
    const W = canvas.width;
    const H = canvas.height;
    if (!(W > 0) || !(H > 0)) return zero;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.getImageData !== 'function') return zero;
    const x0 = Math.floor(W * 0.2);
    const x1 = Math.floor(W * 0.8);
    const y0 = Math.floor(H * 0.225);
    const y1 = Math.floor(H * 0.775);
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return zero;
    const data = ctx.getImageData(x0, y0, rw, rh).data;
    if (!data || !data.length) return zero;
    const palette = Array.isArray(labs) ? labs : [];
    const step = typeof stride === 'number' && stride >= 1 ? Math.floor(stride) : 2;
    let n = 0;
    let ground = 0;
    let hot = 0;
    let sumL = 0;
    for (let y = 0; y < rh; y += step) {
      for (let x = 0; x < rw; x += step) {
        const i = (y * rw + x) * 4;
        if (i + 2 >= data.length) continue;
        const r = data[i] / 255;
        const g = data[i + 1] / 255;
        const b = data[i + 2] / 255;
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const sat = mx ? (mx - mn) / mx : 0;
        if (sat >= 0.7 && mx >= 0.55) hot++;
        const rl = r <= 0.04045 ? r / 12.92 : ((r + 0.055) / 1.055) ** 2.4;
        const gl = g <= 0.04045 ? g / 12.92 : ((g + 0.055) / 1.055) ** 2.4;
        const bl = b <= 0.04045 ? b / 12.92 : ((b + 0.055) / 1.055) ** 2.4;
        const ux = (0.4124 * rl + 0.3576 * gl + 0.1805 * bl) / 0.95047;
        const uy = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
        const uz = (0.0193 * rl + 0.1192 * gl + 0.9505 * bl) / 1.08883;
        const tx = ux > 0.008856 ? Math.cbrt(ux) : 7.787 * ux + 16 / 116;
        const ty = uy > 0.008856 ? Math.cbrt(uy) : 7.787 * uy + 16 / 116;
        const tz = uz > 0.008856 ? Math.cbrt(uz) : 7.787 * uz + 16 / 116;
        const L = 116 * ty - 16;
        const A = 500 * (tx - ty);
        const B = 200 * (ty - tz);
        let best = Infinity;
        for (let p = 0; p < palette.length; p++) {
          const q = palette[p];
          if (!q) continue;
          const dL = L - q[0];
          const dA = A - q[1];
          const dB = B - q[2];
          const de = Math.sqrt(dL * dL + dA * dA + dB * dB);
          if (de < best) best = de;
        }
        if (best <= 8) {
          ground++;
          sumL += L / 100;
        }
        n++;
      }
    }
    if (n === 0) return zero;
    return { n, groundShare: ground / n, highChromaShare: hot / n, groundLuma: ground ? sumL / ground : 0 };
  } catch (err) {
    return zero;
  }
}

const makeMockCanvas = (width, height, hex) => {
  const [r, g, b] = parseHex(hex);
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
    pixels[i + 3] = 255;
  }
  return {
    width,
    height,
    getContext(kind) {
      if (kind !== '2d') return null;
      return {
        getImageData(sx, sy, sw, sh) {
          if (sx < 0 || sy < 0 || sw < 0 || sh < 0 || sx + sw > width || sy + sh > height) throw new RangeError('getImageData out of bounds');
          const out = new Uint8ClampedArray(sw * sh * 4);
          for (let row = 0; row < sh; row++) {
            const start = ((sy + row) * width + sx) * 4;
            out.set(pixels.subarray(start, start + sw * 4), row * sw * 4);
          }
          return { data: out, width: sw, height: sh };
        },
      };
    },
  };
};

function runSelfTest() {
  let checks = 0;
  const failures = [];
  const check = (name, ok, detail = '') => {
    checks++;
    if (!ok) failures.push(detail ? `${name}: ${detail}` : name);
  };
  const near = (name, actual, expected, eps = 1e-9) => check(name, Number.isFinite(actual) && Math.abs(actual - expected) <= eps, `got ${actual}, want ${expected} ± ${eps}`);
  const rounded = (name, actual, text) => check(name, typeof actual === 'number' && Number.isFinite(actual) && actual.toFixed(2) === text, `got ${Number(actual).toFixed(2)}, want ${text}`);
  const throws = (name, fn) => {
    let threw = false;
    try {
      fn();
    } catch {
      threw = true;
    }
    check(name, threw, 'did not throw');
  };

  // parseHex / rgbToHex round-trips and malformed input.
  const grassRgb = parseHex('#9cbd84');
  check('parseHex #9cbd84', grassRgb[0] === 156 && grassRgb[1] === 189 && grassRgb[2] === 132, `got ${grassRgb.join(',')}`);
  check('parseHex #000000', parseHex('#000000').join(',') === '0,0,0');
  check('parseHex #ffffff', parseHex('#ffffff').join(',') === '255,255,255');
  check('parseHex accepts uppercase', parseHex('#9CBD84').join(',') === '156,189,132');
  for (const h of ['#000000', '#ffffff', '#9cbd84', '#2b2338', '#527d8c', '#f0e8da', '#0a0b0c', '#ff0000']) {
    check(`parseHex round-trip ${h}`, rgbToHex(...parseHex(h)) === h, rgbToHex(...parseHex(h)));
  }
  check('rgbToHex(255, 0, 0)', rgbToHex(255, 0, 0) === '#ff0000', rgbToHex(255, 0, 0));
  check('rgbToHex array form', rgbToHex([156, 189, 132]) === '#9cbd84');
  check('rgbToHex lowercase zero-pad', rgbToHex(0, 10, 255) === '#000aff', rgbToHex(0, 10, 255));
  for (const bad of ['#fff', '9cbd84', '#12345g', '#1234567', '#' + '12345678', '', null, undefined, 42, {}, [1, 2, 3]]) {
    throws(`parseHex rejects ${JSON.stringify(bad)}`, () => parseHex(bad));
  }
  throws('rgbToHex rejects NaN', () => rgbToHex(NaN, 0, 0));
  throws('relativeLuma rejects short array', () => relativeLuma([1, 2]));
  throws('rgbToHsv rejects out-of-range', () => rgbToHsv(256, 0, 0));

  // sRGB transfer and WCAG luminance / contrast.
  near('srgbToLin(0)', srgbToLin(0), 0, 0);
  near('srgbToLin(1)', srgbToLin(1), 1, 1e-12);
  near('srgbToLin(0.5)', srgbToLin(0.5), 0.21404114048223255, 1e-12);
  near('srgbToLin linear branch', srgbToLin(0.04), 0.04 / 12.92, 1e-15);
  near('relativeLuma white', relativeLuma('#ffffff'), 1, 1e-12);
  near('relativeLuma black', relativeLuma([0, 0, 0]), 0, 0);
  near('relativeLuma array equals hex', relativeLuma([156, 189, 132]), relativeLuma('#9cbd84'), 1e-15);
  near('contrast black/white = 21', contrastRatio('#000000', '#ffffff'), 21, 0.01);
  near('contrast white/black = 21', contrastRatio('#ffffff', '#000000'), 21, 0.01);
  near('contrast array = 21', contrastRatio([255, 255, 255], [0, 0, 0]), 21, 0.01);
  near('contrast mixed args = 21', contrastRatio('#ffffff', [0, 0, 0]), 21, 0.01);
  near('contrast symmetric', contrastRatio('#9cbd84', '#527d8c'), contrastRatio('#527d8c', '#9cbd84'), 1e-15);
  near('contrast identical = 1', contrastRatio('#9cbd84', '#9cbd84'), 1, 1e-15);
  near('contrast white/white = 1', contrastRatio('#ffffff', '#ffffff'), 1, 1e-15);
  rounded('contrast #f6f6f6/black = 19.43', contrastRatio('#f6f6f6', '#000000'), '19.43');
  rounded('contrast FOAM/WATER = 3.98', contrastRatio(TERRAIN_ROLES.foam, TERRAIN_PALETTES.WATER.base), '3.98');
  rounded('contrast SHALLOW/WATER = 1.54', contrastRatio(TERRAIN_ROLES.shallow, TERRAIN_PALETTES.WATER.base), '1.54');
  rounded('contrast PATH_RIM/PATH = 1.72', contrastRatio(TERRAIN_ROLES.pathRim, TERRAIN_PALETTES.PATH.base), '1.72');
  rounded('contrast PAVE_RIM/PAVE = 1.85', contrastRatio(TERRAIN_ROLES.paveRim, TERRAIN_PALETTES.PAVE.base), '1.85');
  rounded('contrast RING_WHITE/SNOW = 1.10', contrastRatio(TERRAIN_ROLES.ringWhite, TERRAIN_PALETTES.SNOW.base), '1.10');
  rounded('contrast RING_WHITE/GRASS = 1.95', contrastRatio(TERRAIN_ROLES.ringWhite, TERRAIN_PALETTES.GRASS.base), '1.95');

  // Master ink vs every ground base (golden rows from the terrain contract, toFixed(2)).
  const MASTER_INK_ROWS = {
    GRASS: '7.16',
    HILL: '7.15',
    PATH: '7.01',
    SAND: '9.87',
    PAVE: '7.78',
    SNOW: '12.71',
    ICE: '9.66',
    ASH: '4.05',
    CAVE: '3.97',
    SWAMP: '4.99',
    MUD: '4.95',
    DEADGRASS: '5.08',
    LAVA: '2.66',
    WATER: '3.34',
    SHALLOW: '5.13',
    BUILD: '6.11',
  };
  for (const [key, want] of Object.entries(MASTER_INK_ROWS)) rounded(`master ink contrast ${key}`, contrastRatio(TERRAIN_ROLES.ink, TERRAIN_PALETTES[key].base), want);
  const propGroundRatios = Object.keys(TERRAIN_PALETTES)
    .filter(key => key !== 'WATER' && key !== 'LAVA')
    .map(key => contrastRatio(TERRAIN_ROLES.ink, TERRAIN_PALETTES[key].base));
  check('14 prop-bearing grounds >= 3.5 vs master ink', propGroundRatios.length === 14 && propGroundRatios.every(r => r >= 3.5), propGroundRatios.map(r => r.toFixed(2)).join(','));
  check('WATER/LAVA hazard >= 2.6 vs master ink', contrastRatio(TERRAIN_ROLES.ink, TERRAIN_PALETTES.WATER.base) >= 3.0 && contrastRatio(TERRAIN_ROLES.ink, TERRAIN_PALETTES.LAVA.base) >= 2.6);

  // HSV primaries and anchors.
  const hsvRed = rgbToHsv(...parseHex('#ff0000'));
  check('HSV red h=0', hsvRed.h === 0, `got ${hsvRed.h}`);
  near('HSV red s=1', hsvRed.s, 1, 1e-12);
  near('HSV red v=1', hsvRed.v, 1, 1e-12);
  const hsvGreen = rgbToHsv(...parseHex('#00ff00'));
  check('HSV green h=120', hsvGreen.h === 120, `got ${hsvGreen.h}`);
  near('HSV green s=1', hsvGreen.s, 1, 1e-12);
  near('HSV green v=1', hsvGreen.v, 1, 1e-12);
  const hsvBlue = rgbToHsv(...parseHex('#0000ff'));
  check('HSV blue h=240', hsvBlue.h === 240, `got ${hsvBlue.h}`);
  near('HSV blue s=1', hsvBlue.s, 1, 1e-12);
  near('HSV blue v=1', hsvBlue.v, 1, 1e-12);
  const hsvArr = rgbToHsv([0, 255, 0]);
  check('HSV array form', hsvArr.h === 120 && hsvArr.s === 1 && hsvArr.v === 1, JSON.stringify(hsvArr));
  check('HSV cyan h=180', rgbToHsv(0, 255, 255).h === 180);
  check('HSV magenta h=300', rgbToHsv(255, 0, 255).h === 300);
  check('HSV yellow h=60', rgbToHsv(255, 255, 0).h === 60);
  const hsvGray = rgbToHsv(128, 128, 128);
  check('HSV gray h=0 s=0', hsvGray.h === 0 && hsvGray.s === 0, JSON.stringify(hsvGray));
  near('HSV gray v=128/255', hsvGray.v, 128 / 255, 1e-12);
  const hsvBlack = rgbToHsv(0, 0, 0);
  check('HSV black zeros', hsvBlack.h === 0 && hsvBlack.s === 0 && hsvBlack.v === 0, JSON.stringify(hsvBlack));
  for (const [key, s, v] of [
    ['GRASS', '0.30', '0.74'],
    ['SAND', '0.21', '0.88'],
    ['WATER', '0.41', '0.55'],
    ['PATH', '0.29', '0.78'],
    ['CAVE', '0.19', '0.56'],
    ['SNOW', '0.03', '0.94'],
  ]) {
    const t = rgbToHsv(...parseHex(TERRAIN_PALETTES[key].base));
    rounded(`HSV anchor ${key} s`, t.s, s);
    rounded(`HSV anchor ${key} v`, t.v, v);
  }

  // HSL primaries and greys.
  const hslRed = rgbToHsl(...parseHex('#ff0000'));
  check('HSL red h=0', hslRed.h === 0, `got ${hslRed.h}`);
  near('HSL red s=1', hslRed.s, 1, 1e-12);
  near('HSL red l=0.5', hslRed.l, 0.5, 1e-12);
  const hslGreen = rgbToHsl(...parseHex('#00ff00'));
  check('HSL green h=120', hslGreen.h === 120, `got ${hslGreen.h}`);
  near('HSL green s=1', hslGreen.s, 1, 1e-12);
  near('HSL green l=0.5', hslGreen.l, 0.5, 1e-12);
  const hslBlue = rgbToHsl(...parseHex('#0000ff'));
  check('HSL blue h=240', hslBlue.h === 240, `got ${hslBlue.h}`);
  near('HSL blue s=1', hslBlue.s, 1, 1e-12);
  near('HSL blue l=0.5', hslBlue.l, 0.5, 1e-12);
  const hslArr = rgbToHsl([0, 0, 255]);
  check('HSL array form', hslArr.h === 240 && hslArr.s === 1 && hslArr.l === 0.5, JSON.stringify(hslArr));
  check('HSL cyan h=180', rgbToHsl(0, 255, 255).h === 180);
  check('HSL magenta h=300', rgbToHsl(255, 0, 255).h === 300);
  check('HSL yellow h=60', rgbToHsl(255, 255, 0).h === 60);
  const hslWhite = rgbToHsl(255, 255, 255);
  check('HSL white h=0 s=0 l=1', hslWhite.h === 0 && hslWhite.s === 0 && hslWhite.l === 1, JSON.stringify(hslWhite));
  const hslBlack = rgbToHsl(0, 0, 0);
  check('HSL black h=0 s=0 l=0', hslBlack.h === 0 && hslBlack.s === 0 && hslBlack.l === 0, JSON.stringify(hslBlack));
  const hslGray = rgbToHsl(128, 128, 128);
  check('HSL gray h=0 s=0', hslGray.h === 0 && hslGray.s === 0, JSON.stringify(hslGray));
  near('HSL gray l=128/255', hslGray.l, 128 / 255, 1e-12);

  // Lab D65 white/black/gray and palette anchor.
  const labWhite = rgbToLab(255, 255, 255);
  check('Lab white shape', labWhite.length === 3 && labWhite.every(Number.isFinite), JSON.stringify(labWhite));
  near('Lab white L ~ 100', labWhite[0], 100, 0.05);
  near('Lab white a ~ 0', labWhite[1], 0, 0.05);
  near('Lab white b ~ 0', labWhite[2], 0, 0.05);
  const labBlack = rgbToLab([0, 0, 0]);
  check('Lab black shape', labBlack.length === 3 && labBlack.every(Number.isFinite), JSON.stringify(labBlack));
  near('Lab black L ~ 0', labBlack[0], 0, 1e-9);
  near('Lab black a ~ 0', labBlack[1], 0, 0);
  near('Lab black b ~ 0', labBlack[2], 0, 0);
  const labWhiteArr = rgbToLab([255, 255, 255]);
  check(
    'Lab array form equals spread',
    labWhiteArr.every((v, i) => v === labWhite[i]),
  );
  const labGray = rgbToLab(128, 128, 128);
  near('Lab gray L ~ 53.585', labGray[0], 53.585, 0.01);
  const labGrass = rgbToLab(...parseHex('#9cbd84'));
  near('Lab GRASS L ~ 72.98', labGrass[0], 72.98, 0.05);
  near('Lab GRASS a ~ -21.51', labGrass[1], -21.51, 0.05);
  near('Lab GRASS b ~ 25.26', labGrass[2], 25.26, 0.05);
  check('Lab GRASS is finite triple', labGrass.length === 3 && labGrass.every(Number.isFinite));

  // deltaE76.
  near('deltaE76 white/black ~ 100', deltaE76(labWhite, labBlack), 100, 0.05);
  check('deltaE76 identical = 0', deltaE76([50, 10, -5], [50, 10, -5]) === 0);
  near('deltaE76 3-4-5 = 5', deltaE76([0, 0, 0], [3, 4, 0]), 5, 1e-12);
  near('deltaE76 symmetric', deltaE76(labGrass, labGray), deltaE76(labGray, labGrass), 1e-15);
  near('deltaE76 same colour = 0', deltaE76(labGrass, rgbToLab(...parseHex('#9cbd84'))), 0, 1e-12);

  // uniqueRgb.
  check('uniqueRgb([1,1,2,3]) = 3', uniqueRgb([1, 1, 2, 3]) === 3, String(uniqueRgb([1, 1, 2, 3])));
  check('uniqueRgb Uint32Array', uniqueRgb(new Uint32Array([0x112233, 0x112233, 0x445566])) === 2);
  check('uniqueRgb empty = 0', uniqueRgb([]) === 0);
  check('uniqueRgb empty Uint32Array = 0', uniqueRgb(new Uint32Array(0)) === 0);
  check('uniqueRgb masks to 24 bits', uniqueRgb([0, 0x1000000]) === 1);

  // paletteLab shape and coverage.
  const pl = paletteLab();
  check('paletteLab() length > 70', pl.length > 70, `length ${pl.length}`);
  check(
    'paletteLab() triples finite',
    pl.every(t => Array.isArray(t) && t.length === 3 && t.every(Number.isFinite)),
  );
  check('paletteLab() triples unique', new Set(pl.map(t => t.join(','))).size === pl.length, `${new Set(pl.map(t => t.join(','))).size} vs ${pl.length}`);
  const plExplicit = paletteLab(TILE_SPECS);
  check('paletteLab(TILE_SPECS) matches default', plExplicit.length === pl.length && plExplicit.every((t, i) => t.every((v, j) => v === pl[i][j])));
  check('paletteLab({}) keeps full table', paletteLab({}).length === pl.length, `${paletteLab({}).length} vs ${pl.length}`);
  const sourceHexes = new Set([...gatherHexes(TERRAIN_PALETTES), ...gatherHexes(PROP_PALS), ...gatherHexes(TERRAIN_MINIMAP), ...gatherHexes(TERRAIN_ROLES)]);
  check('paletteLab() covers every source hex', sourceHexes.size > 70 && sourceHexes.size === pl.length, `sources ${sourceHexes.size}, labs ${pl.length}`);
  const sourceLabs = [...sourceHexes].map(h => rgbToLab(parseHex(h)));
  check(
    'paletteLab() labs match source hexes',
    sourceLabs.every(want => pl.some(t => deltaE76(t, want) <= 1e-9)),
  );

  // terrainStats source hygiene: standalone page function with no module helpers.
  const src = terrainStats.toString();
  check('terrainStats source has no import token', !/import/.test(src));
  check('terrainStats source has no require token', !/require/.test(src));
  const helperNames = [
    'parseHex',
    'rgbToHex',
    'srgbToLin',
    'relativeLuma',
    'contrastRatio',
    'rgbToHsv',
    'rgbToHsl',
    'rgbToLab',
    'deltaE76',
    'uniqueRgb',
    'paletteLab',
    'TILE_SPECS',
    'PROP_PALS',
    'TERRAIN_PALETTES',
    'TERRAIN_ROLES',
    'TERRAIN_MINIMAP',
    'TERRAIN_RULES',
    'TERRAIN_VERSION',
    'EDGE_COLORS',
    'BASE_OF_BIOME',
    'ROOF_PALS',
    'HEX_RE',
    'colorToRgb',
    'pickChannels',
    'hueOf',
    'gatherHexes',
    'makeMockCanvas',
    'runSelfTest',
  ];
  for (const name of helperNames) check(`terrainStats source avoids ${name}`, !src.includes(name));
  let rebuilt = null;
  try {
    rebuilt = new Function(`return (${src});`)();
  } catch (err) {
    check('terrainStats source evaluates standalone', false, String(err));
  }
  check('terrainStats source evaluates standalone', typeof rebuilt === 'function');

  // Mock document canvas behaviour.
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = globalThis.document;
  const isZero = st => !!st && st.n === 0 && st.groundShare === 0 && st.highChromaShare === 0 && st.groundLuma === 0;
  const setDocument = canvas => {
    globalThis.document = { querySelector: sel => (sel === '#game' ? canvas : null) };
  };
  try {
    delete globalThis.document;
    check('terrainStats without document returns zeros', isZero(terrainStats(pl, 2)));
    setDocument(null);
    check('terrainStats null canvas returns zeros', isZero(terrainStats(pl, 2)));
    setDocument({ width: 64, height: 64, getContext: () => null });
    check('terrainStats null context returns zeros', isZero(terrainStats(pl, 2)));
    setDocument({ width: 64, height: 64, getContext: () => ({}) });
    check('terrainStats context without getImageData returns zeros', isZero(terrainStats(pl, 2)));
    setDocument({ width: 64, height: 64, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(0) }) }) });
    check('terrainStats empty image data returns zeros', isZero(terrainStats(pl, 2)));
    setDocument({ width: 0, height: 64, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4) }) }) });
    check('terrainStats zero-size canvas returns zeros', isZero(terrainStats(pl, 2)));
    setDocument({
      width: 64,
      height: 64,
      getContext: () => ({
        getImageData: () => {
          throw new Error('boom');
        },
      }),
    });
    check('terrainStats throwing getImageData returns zeros', isZero(terrainStats(pl, 2)));

    // Filled 64x64 #9cbd84: centre region 39x35, stride 2 -> 20 x 18 = 360 samples.
    const expX0 = Math.floor(64 * 0.2);
    const expX1 = Math.floor(64 * 0.8);
    const expY0 = Math.floor(64 * 0.225);
    const expY1 = Math.floor(64 * 0.775);
    const expN2 = Math.ceil((expX1 - expX0) / 2) * Math.ceil((expY1 - expY0) / 2);
    const expN4 = Math.ceil((expX1 - expX0) / 4) * Math.ceil((expY1 - expY0) / 4);
    check('expected mock sample counts 360/90', expN2 === 360 && expN4 === 90, `${expN2}/${expN4}`);
    setDocument(makeMockCanvas(64, 64, '#9cbd84'));
    const gs = terrainStats(pl, 2);
    check(
      'mock GRASS stats finite',
      ['n', 'groundShare', 'highChromaShare', 'groundLuma'].every(k => Number.isFinite(gs[k])),
      JSON.stringify(gs),
    );
    check('mock GRASS result keys', Object.keys(gs).sort().join(',') === 'groundLuma,groundShare,highChromaShare,n', Object.keys(gs).join(','));
    check('mock GRASS n expected', gs.n === expN2, `n ${gs.n}`);
    near('mock GRASS groundShare ~ 1', gs.groundShare, 1, 1e-9);
    near('mock GRASS highChromaShare = 0', gs.highChromaShare, 0, 1e-12);
    const grassL = rgbToLab(...parseHex('#9cbd84'))[0] / 100;
    near('mock GRASS groundLuma ~ Lab L / 100', gs.groundLuma, grassL, 1e-9);
    check('mock GRASS groundLuma ~ 0.7298', Math.abs(gs.groundLuma - 0.7298) < 0.001, `luma ${gs.groundLuma}`);
    if (typeof rebuilt === 'function') {
      const gsRebuilt = rebuilt(pl, 2);
      check(
        'standalone terrainStats matches module',
        gsRebuilt.n === gs.n && gsRebuilt.groundShare === gs.groundShare && gsRebuilt.highChromaShare === gs.highChromaShare && gsRebuilt.groundLuma === gs.groundLuma,
        JSON.stringify(gsRebuilt),
      );
    } else {
      check('standalone terrainStats matches module', false, 'standalone rebuild unavailable');
    }
    const gs4 = terrainStats(pl, 4);
    check('mock stride 4 n expected', gs4.n === expN4, `n ${gs4.n}`);
    const gsEmpty = terrainStats([], 2);
    check('empty palette still counts n', gsEmpty.n === expN2, `n ${gsEmpty.n}`);
    check('empty palette yields zero ground', gsEmpty.groundShare === 0 && gsEmpty.highChromaShare === 0 && gsEmpty.groundLuma === 0, JSON.stringify(gsEmpty));
    const gsNull = terrainStats(null, 2);
    check('null palette does not throw', gsNull.n === expN2 && gsNull.groundShare === 0 && gsNull.groundLuma === 0, JSON.stringify(gsNull));

    setDocument(makeMockCanvas(64, 64, '#ff0000'));
    const rs = terrainStats(pl, 2);
    check('mock RED n expected', rs.n === expN2, `n ${rs.n}`);
    near('mock RED highChromaShare = 1', rs.highChromaShare, 1, 1e-12);
    near('mock RED groundShare = 0', rs.groundShare, 0, 1e-12);
    near('mock RED groundLuma = 0', rs.groundLuma, 0, 1e-12);
  } finally {
    if (hadDoc) globalThis.document = prevDoc;
    else delete globalThis.document;
  }

  return { checks, failures };
}

const isDirectRun = () => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const self = decodeURIComponent(new URL(import.meta.url).pathname)
      .replace(/^\/([A-Za-z]:)/, '$1')
      .replace(/\\/g, '/');
    const invoked = String(entry).replace(/\\/g, '/');
    return self.toLowerCase() === invoked.toLowerCase();
  } catch {
    return false;
  }
};

if (isDirectRun()) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--self-test') {
    const { checks, failures } = runSelfTest();
    if (failures.length) {
      for (const line of failures) console.error(`  FAIL ${line}`);
      console.error(`terrain-stats self-test: FAIL (${failures.length} of ${checks} checks)`);
      process.exitCode = 1;
    } else {
      console.log(`terrain-stats self-test: PASS (${checks} checks)`);
      process.exitCode = 0;
    }
  } else {
    console.log('usage: node tools/terrain-stats.mjs --self-test');
    process.exitCode = 0;
  }
}
