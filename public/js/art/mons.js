// Prepared sprite pipeline, variant LRU cache and canvas-2D drawing helpers for the
// Field-guide sticker cut (V1 art direction §6).
//
// Pure pixel functions run on RGBA buffers and are fully Node-testable without a DOM.
// Nothing here touches browser globals at module top level: the only DOM access is the
// default canvas factory and canCanvas(), both guarded by typeof checks.

import {
  SPR_ALPHA_CUT,
  SPR_PAD,
  SPR_OUTLINE_OFFSETS,
  SPR_RIM_SHIFT,
  SPR_CACHE_MAX,
  SPR_CACHE_MAX_BYTES,
  SPR_BUILDS_PER_FRAME,
  SPR_TREATMENT_VERSION,
  SPR_INK,
  SPR_INK_DARK,
  SPR_RIM,
  SPR_RIM_WARM,
  SPR_FLASH,
  SPR_SHADOW,
  SPR_GLINT,
  SPR_GLINT_SIZE,
  SPR_STATUS_RING_RX,
  SPR_STATUS_RING_RY,
  SPR_STATUS_RING_LINE,
  SPR_STATUS_RING_ALPHA,
  SPR_RING_OWN,
  SPR_PROTECT,
  SPR_SHIELD,
  SPR_BADGE_BG,
  SPR_BADGE_TEXT,
  SPR_BADGE_SWATCH,
  SPR_BADGE_SIZE,
  SPR_BADGE_OFFSET,
  SPR_HP,
  SPR_BALL_R,
  SPR_FALLBACK,
  rimAlphaFor,
  shadowFor,
  statusRingFor,
  depthOrder,
  glintAlpha,
  bucketFor,
} from '../sprite-style.js';

// Resolved tokens: every colour, alpha and size comes from sprite-style.js; only glyph
// coordinates and list ranks are local layout constants.
const ALPHA_CUT = SPR_ALPHA_CUT;
const PAD = SPR_PAD;
const RIM_SHIFT_X = Math.abs(SPR_RIM_SHIFT[0]);
const RIM_SHIFT_Y = Math.abs(SPR_RIM_SHIFT[1]);
const CACHE_MAX = SPR_CACHE_MAX;
const CACHE_MAX_BYTES = SPR_CACHE_MAX_BYTES;
const BUILDS_PER_FRAME = SPR_BUILDS_PER_FRAME;
const TREATMENT_VERSION = SPR_TREATMENT_VERSION;
const GLINT = SPR_GLINT;
const GLINT_SIZE = SPR_GLINT_SIZE;
const OUTLINE_OFFSETS = SPR_OUTLINE_OFFSETS;
const SHADOW = SPR_SHADOW;
const STATUS_RING_RX = SPR_STATUS_RING_RX;
const STATUS_RING_RY = SPR_STATUS_RING_RY;
const STATUS_RING_LINE = SPR_STATUS_RING_LINE;
const STATUS_RING_ALPHA = SPR_STATUS_RING_ALPHA;
const BADGE_BG = SPR_BADGE_BG;
const BADGE_TEXT = SPR_BADGE_TEXT;
const BADGE_SWATCH = SPR_BADGE_SWATCH;
const BADGE_SIZE = SPR_BADGE_SIZE;
const BADGE_OFFSET = SPR_BADGE_OFFSET;
const RING_OWN_CREAM = SPR_RING_OWN.cream;
const RING_OWN_INK = SPR_RING_OWN.ink;
const RING_OWN_CREAM_PX = SPR_RING_OWN.creamPx;
const RING_OWN_INK_PX = SPR_RING_OWN.inkPx;
const RING_OWN_ALPHA = SPR_RING_OWN.alpha;
const RING_OWN_RX = SPR_RING_OWN.rx;
const RING_OWN_RY = SPR_RING_OWN.ry;
const PROTECT_COLOR = SPR_PROTECT.color;
const PROTECT_RADIUS = SPR_PROTECT.radius;
const PROTECT_LINE = SPR_PROTECT.line;
const PROTECT_BASE = SPR_PROTECT.base;
const SHIELD_COLOR = SPR_SHIELD.color;
const SHIELD_FILL_ALPHA = SPR_SHIELD.fillAlpha;
const SHIELD_STROKE_ALPHA = SPR_SHIELD.strokeAlpha;
const SHIELD_LINE = SPR_SHIELD.line;
const SHIELD_OUTER = SPR_SHIELD.outer;
const SHIELD_INNER = SPR_SHIELD.inner;
const HP_BORDER = SPR_HP.border;
const HP_BORDER_PX = SPR_HP.borderPx;
const HP_TRACK = SPR_HP.track;
const HP_HEIGHT = SPR_HP.heightPx;
const HP_GREEN = SPR_HP.green;
const HP_YELLOW = SPR_HP.yellow;
const HP_RED = SPR_HP.red;
const BALL_R = SPR_BALL_R;
const DEFAULT_FONT = '"Press Start 2P", monospace';

/**
 * Parse a '#rgb' / '#rrggbb' / 'rgb(r,g,b)' / 'rgba(r,g,b,a)' colour (or an [r,g,b] tuple) into integer channels.
 * @param {string|number[]} c colour token
 * @returns {number[]|null} [r, g, b] or null when unparseable
 */
function rgbOf(c) {
  if (Array.isArray(c) && c.length >= 3) return [Number(c[0]), Number(c[1]), Number(c[2])];
  if (typeof c !== 'string') return null;
  const t = c.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/i.exec(t);
  if (rgb) return [Math.round(Number(rgb[1])), Math.round(Number(rgb[2])), Math.round(Number(rgb[3]))];
  return null;
}

const INK = SPR_INK;
const INK_RGB = rgbOf(SPR_INK);
const INK_DARK_RGB = rgbOf(SPR_INK_DARK);
const RIM_RGB = rgbOf(SPR_RIM);
const RIM_WARM_RGB = rgbOf(SPR_RIM_WARM);
const FLASH_RGB = rgbOf(SPR_FLASH);
const SHIELD_RGB = rgbOf(SHIELD_COLOR) || [0, 0, 0];

// ---------------------------------------------------------------------------
// A. Pure pixel functions (RGBA buffers, no canvas)
// ---------------------------------------------------------------------------

/**
 * Check a pixel-buffer descriptor.
 * @param {ArrayLike<number>} data RGBA buffer
 * @param {number} w width in pixels
 * @param {number} h height in pixels
 * @returns {boolean} true when the buffer can hold a w x h RGBA image
 */
function validPixels(data, w, h) {
  return !!data && typeof data.length === 'number' && Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && data.length >= w * h * 4;
}

/**
 * Normalise an alpha cut-off.
 * @param {*} cut requested cut-off
 * @returns {number} finite cut-off or SPR_ALPHA_CUT
 */
function cutOf(cut) {
  return typeof cut === 'number' && Number.isFinite(cut) ? cut : ALPHA_CUT;
}

/**
 * Bounding box of the pixels whose alpha is at least `cut`.
 * @param {Uint8ClampedArray|Uint8Array|number[]} data RGBA buffer of w * h pixels
 * @param {number} w buffer width
 * @param {number} h buffer height
 * @param {number} [cut=SPR_ALPHA_CUT] minimum alpha that counts as solid
 * @returns {{x:number,y:number,w:number,h:number}|null} clean box, or null when nothing qualifies or input is invalid
 */
export function cleanBoxFromPixels(data, w, h, cut = ALPHA_CUT) {
  if (!validPixels(data, w, h)) return null;
  const c = cutOf(cut);
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] >= c) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Alpha-cut silhouette mask: 1 where alpha >= cut, else 0.
 * @param {Uint8ClampedArray|Uint8Array|number[]} data RGBA buffer of w * h pixels
 * @param {number} w buffer width
 * @param {number} h buffer height
 * @param {number} [cut=SPR_ALPHA_CUT] minimum alpha that counts as solid
 * @returns {Uint8Array} w * h bytes (empty array for invalid input)
 */
export function maskFromPixels(data, w, h, cut = ALPHA_CUT) {
  if (!validPixels(data, w, h)) return new Uint8Array(0);
  const c = cutOf(cut);
  const n = w * h;
  const m = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] >= c) m[i] = 1;
  return m;
}

/**
 * Working-bucket dimensions for a clean box. The bucket is sanitised to one of SPR_BUCKETS.
 * @param {number} boxW clean box width in source px
 * @param {number} boxH clean box height in source px
 * @param {number} [bucket=32] requested working bucket (any number; sanitised via bucketFor)
 * @returns {{w:number,h:number}} working size whose long side is the bucket
 */
export function dimsForBox(boxW, boxH, bucket) {
  const B = bucketFor(bucket ?? 32);
  if (!Number.isFinite(boxW) || !Number.isFinite(boxH) || boxW <= 0 || boxH <= 0) return { w: B, h: B };
  const m = Math.max(boxW, boxH);
  return { w: Math.max(1, Math.round((boxW * B) / m)), h: Math.max(1, Math.round((boxH * B) / m)) };
}

/**
 * Build the padded ink-cut RGBA buffer for a working-size source region (REPORT §3.2).
 * Output is (w + 2*PAD) x (h + 2*PAD): body pixels keep exact source RGB (grayscale when faint),
 * non-body pixels within the 21-offset outline neighbourhood become opaque ink, and body pixels
 * whose pixel toward the light is outside the silhouette receive the warm rim blend.
 * @param {Uint8ClampedArray|Uint8Array|number[]} src RGBA buffer at working resolution w x h
 * @param {number} w working width
 * @param {number} h working height
 * @param {{dark?:boolean, rimSide?:'UL'|'UR', warm?:boolean, faint?:boolean}} [opts] treatment flags
 * @returns {Uint8ClampedArray} padded RGBA buffer of (w + 2*PAD) * (h + 2*PAD) * 4 bytes (empty for invalid input)
 */
export function buildInkPixels(src, w, h, opts = {}) {
  if (!validPixels(src, w, h)) return new Uint8ClampedArray(0);
  const o = opts || {};
  const dark = !!o.dark;
  const warm = !!o.warm;
  const faint = !!o.faint;
  const ur = o.rimSide === 'UR';
  const P = PAD;
  const W = w + P * 2;
  const H = h + P * 2;
  const out = new Uint8ClampedArray(W * H * 4);
  const T = new Uint8Array(W * H);
  const cut = ALPHA_CUT;

  // Silhouette T over the padded grid: T(X, Y) = src(X - P, Y - P).alpha >= cut.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[(y * w + x) * 4 + 3] >= cut) T[(y + P) * W + (x + P)] = 1;
    }
  }

  // (1) Body: exact source RGB, or grayscale for faint; alpha 255.
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const pi = Y * W + X;
      if (!T[pi]) continue;
      const si = ((Y - P) * w + (X - P)) * 4;
      const oi = pi * 4;
      let r = src[si],
        g = src[si + 1],
        b = src[si + 2];
      if (faint) {
        const yv = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
        r = yv;
        g = yv;
        b = yv;
      }
      out[oi] = r;
      out[oi + 1] = g;
      out[oi + 2] = b;
      out[oi + 3] = 255;
    }
  }

  // (2) Ink ring: every non-T pixel within the outline offset neighbourhood of a T pixel.
  const ink = dark ? INK_DARK_RGB : INK_RGB;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const pi = Y * W + X;
      if (T[pi]) continue;
      let near = false;
      for (let k = 0; k < OUTLINE_OFFSETS.length; k++) {
        const off = OUTLINE_OFFSETS[k];
        const tx = X + off[0],
          ty = Y + off[1];
        if (tx >= 0 && tx < W && ty >= 0 && ty < H && T[ty * W + tx]) {
          near = true;
          break;
        }
      }
      if (!near) continue;
      const oi = pi * 4;
      out[oi] = ink[0];
      out[oi + 1] = ink[1];
      out[oi + 2] = ink[2];
      out[oi + 3] = 255;
    }
  }

  // (3) Rim: T pixel whose pixel toward the light (2 working px) is outside T (out of canvas counts as outside).
  if (!faint) {
    const a = rimAlphaFor({ warm, dark, faint: false });
    const rim = warm ? RIM_WARM_RGB : RIM_RGB;
    const sx = ur ? RIM_SHIFT_X : -RIM_SHIFT_X;
    const sy = -RIM_SHIFT_Y;
    if (a > 0) {
      for (let Y = 0; Y < H; Y++) {
        for (let X = 0; X < W; X++) {
          const pi = Y * W + X;
          if (!T[pi]) continue;
          const tx = X + sx,
            ty = Y + sy;
          const outside = tx < 0 || tx >= W || ty < 0 || ty >= H || !T[ty * W + tx];
          if (!outside) continue;
          const oi = pi * 4;
          out[oi] = Math.round(out[oi] * (1 - a) + rim[0] * a);
          out[oi + 1] = Math.round(out[oi + 1] * (1 - a) + rim[1] * a);
          out[oi + 2] = Math.round(out[oi + 2] * (1 - a) + rim[2] * a);
          out[oi + 3] = 255;
        }
      }
    }
  }

  return out;
}

/**
 * Build the padded hit-flash buffer: silhouette pixels filled SPR_FLASH, everything else transparent.
 * @param {Uint8ClampedArray|Uint8Array|number[]} src RGBA buffer at working resolution w x h
 * @param {number} w working width
 * @param {number} h working height
 * @returns {Uint8ClampedArray} padded RGBA buffer of (w + 2*PAD) * (h + 2*PAD) * 4 bytes (empty for invalid input)
 */
export function buildFlashPixels(src, w, h) {
  if (!validPixels(src, w, h)) return new Uint8ClampedArray(0);
  const P = PAD;
  const W = w + P * 2;
  const H = h + P * 2;
  const out = new Uint8ClampedArray(W * H * 4);
  const f = FLASH_RGB;
  const cut = ALPHA_CUT;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[(y * w + x) * 4 + 3] < cut) continue;
      const oi = ((y + P) * W + (x + P)) * 4;
      out[oi] = f[0];
      out[oi + 1] = f[1];
      out[oi + 2] = f[2];
      out[oi + 3] = 255;
    }
  }
  return out;
}

/**
 * Cache key for a sprite variant (REPORT §4 / §6.2).
 * Ink:   `${srcUrl}|${B}|${D|I}|${UR|UL}|${W|C}|${G|N}|v${version}`
 * Flash: `${srcUrl}|${B}|F|v${version}`
 * @param {string} srcUrl sprite source URL (falsy falls back to '')
 * @param {'ink'|'flash'} [kind='ink'] variant kind
 * @param {{bucket?:number, dark?:boolean, rimSide?:'UL'|'UR', warm?:boolean, faint?:boolean}} [opts] treatment flags
 * @returns {string} cache key
 */
export function variantKey(srcUrl, kind, opts = {}) {
  const o = opts || {};
  const B = bucketFor(o.bucket ?? 32);
  const src = srcUrl == null ? '' : String(srcUrl);
  const v = `v${TREATMENT_VERSION}`;
  if (kind === 'flash') return `${src}|${B}|F|${v}`;
  return `${src}|${B}|${o.dark ? 'D' : 'I'}|${o.rimSide === 'UR' ? 'UR' : 'UL'}|${o.warm ? 'W' : 'C'}|${o.faint ? 'G' : 'N'}|${v}`;
}

/**
 * Byte size of an RGBA canvas of w x h pixels.
 * @param {number} w width in pixels
 * @param {number} h height in pixels
 * @returns {number} w * h * 4 (0 for non-positive or non-finite input)
 */
export function canvasBytes(w, h) {
  if (!Number.isFinite(w) || !Number.isFinite(h) || !(w > 0) || !(h > 0)) return 0;
  return w * h * 4;
}

// ---------------------------------------------------------------------------
// B. SpritePrep: prepared entry + variant LRU cache
// ---------------------------------------------------------------------------

/**
 * @typedef {object} PrepEntry
 * @property {'pending'|'ready'|'broken'} status
 * @property {{x:number,y:number,w:number,h:number}|null} box clean source box on the alpha cut
 * @property {Uint8Array|null} mask silhouette mask at source resolution
 * @property {number} w source naturalWidth
 * @property {number} h source naturalHeight
 */

/**
 * @typedef {object} VariantRecord
 * @property {any} canvas cached canvas-like object
 * @property {number} bytes canvas byte size
 * @property {string} key cache key
 */

/**
 * Create a canvas element through the DOM when available; returns null outside a browser.
 * @param {number} w canvas width
 * @param {number} h canvas height
 * @returns {HTMLCanvasElement|null} new canvas or null
 */
function domCanvas(w, h) {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Prepared-entry and variant LRU cache for the offscreen sprite treatment.
 * All canvases live here; the renderer only draws cached variants (or the plain source crop).
 */
export class SpritePrep {
  /**
   * @param {object} [opts]
   * @param {(w:number,h:number)=>any} [opts.mk] canvas factory; defaults to a DOM canvas (or null without a DOM)
   * @param {number} [opts.maxVariants=SPR_CACHE_MAX] maximum cached variants
   * @param {number} [opts.maxBytes=SPR_CACHE_MAX_BYTES] maximum cached RGBA bytes
   * @param {number} [opts.buildsPerFrame=SPR_BUILDS_PER_FRAME] variant builds allowed per frame
   */
  constructor(opts = {}) {
    const o = opts || {};
    this.mk = typeof o.mk === 'function' ? o.mk : domCanvas;
    this.maxVariants = Number.isFinite(o.maxVariants) && o.maxVariants >= 1 ? Math.floor(o.maxVariants) : CACHE_MAX;
    this.maxBytes = Number.isFinite(o.maxBytes) && o.maxBytes >= 1 ? Math.floor(o.maxBytes) : CACHE_MAX_BYTES;
    this.buildsPerFrame = Number.isFinite(o.buildsPerFrame) && o.buildsPerFrame >= 0 ? Math.floor(o.buildsPerFrame) : BUILDS_PER_FRAME;
    /** @type {Map<any, PrepEntry>} */
    this.entries = new Map();
    /** @type {Map<string, VariantRecord>} */
    this.variants = new Map();
    this.bytes = 0;
    this.hits = 0;
    this.builds = 0;
    this.buildsTotal = 0;
    this.buildsThisFrame = 0;
    this._ids = new WeakMap();
    this._nextId = 0;
  }

  /** Reset the per-frame build budget. */
  beginFrame() {
    this.buildsThisFrame = 0;
  }

  /**
   * Stable cache identity for an image: its source URL, or a per-object numeric id for
   * image-like test doubles that carry no src.
   * @param {any} img image-like object
   * @returns {string} key prefix
   */
  _srcOf(img) {
    let s = '';
    if (img) {
      try {
        s = img.src || img.currentSrc || '';
      } catch {
        s = '';
      }
    }
    if (s) return String(s);
    if (img && (typeof img === 'object' || typeof img === 'function')) {
      let n = this._ids.get(img);
      if (!n) {
        n = ++this._nextId;
        this._ids.set(img, n);
      }
      return 'img#' + n;
    }
    return '';
  }

  /**
   * Prepare (once) the clean box and silhouette mask of a loaded image.
   * Pending images are re-checked on each call until complete; the single pixel read happens only when ready to decode.
   * @param {any} img image element or image-like object
   * @returns {PrepEntry} stable entry stored in `entries`
   */
  prepEntry(img) {
    let e = this.entries.get(img);
    if (e && e.status !== 'pending') return e;
    if (!e) {
      e = { status: 'pending', box: null, mask: null, w: 0, h: 0 };
      this.entries.set(img, e);
    }
    if (!img) return e;
    if (img.complete !== undefined && !img.complete) return e;
    const nw = Number(img.naturalWidth),
      nh = Number(img.naturalHeight);
    if (!(nw > 0) || !(nh > 0) || !Number.isFinite(nw) || !Number.isFinite(nh)) {
      e.status = 'broken';
      return e;
    }
    e.w = nw;
    e.h = nh;
    let c = null;
    try {
      c = this.mk(nw, nh);
    } catch {
      c = null;
    }
    if (!c) {
      e.status = 'broken';
      return e;
    }
    let g = null;
    try {
      g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
    } catch {
      g = null;
    }
    if (!g) {
      e.status = 'broken';
      return e;
    }
    let data = null;
    try {
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, nw, nh);
      data = px && px.data;
    } catch {
      e.status = 'broken';
      return e;
    }
    if (!data || typeof data.length !== 'number' || data.length < nw * nh * 4) {
      e.status = 'broken';
      return e;
    }
    const mask = maskFromPixels(data, nw, nh);
    const box = cleanBoxFromPixels(data, nw, nh);
    if (!box) {
      e.status = 'broken';
      return e;
    }
    e.box = box;
    e.mask = mask;
    e.status = 'ready';
    return e;
  }

  /**
   * Return the cached treated canvas for (image, kind, flags), building it at most once per frame budget.
   * Returns null while the entry is pending/broken, when the per-frame build budget is spent, or when the canvas cannot be built.
   * @param {any} img loaded image element or image-like object
   * @param {'ink'|'flash'} [kind='ink'] variant kind
   * @param {{bucket?:number, dark?:boolean, rimSide?:'UL'|'UR', warm?:boolean, faint?:boolean}} [opts] treatment flags
   * @returns {any|null} cached canvas-like object or null
   */
  variant(img, kind = 'ink', opts = {}) {
    let e = this.entries.get(img);
    if (!e || e.status === 'pending') e = this.prepEntry(img);
    if (!e || e.status !== 'ready') return null;
    const o = opts || {};
    const type = kind === 'flash' ? 'flash' : 'ink';
    const key = variantKey(this._srcOf(img), type, o);
    const hit = this.variants.get(key);
    if (hit) {
      this.hits++;
      return hit.canvas;
    }
    if (this.buildsThisFrame >= this.buildsPerFrame) return null;

    const B = bucketFor(o.bucket ?? 32);
    const dims = dimsForBox(e.box.w, e.box.h, B);
    const w = dims.w,
      h = dims.h;
    const P = PAD;
    const W = w + P * 2;
    const H = h + P * 2;
    let canvas = null;
    try {
      canvas = this.mk(W, H);
    } catch {
      canvas = null;
    }
    if (!canvas) return null;
    canvas.width = W;
    canvas.height = H;
    let g = null;
    try {
      g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    } catch {
      g = null;
    }
    if (!g) return null;

    let out = null;
    try {
      g.imageSmoothingEnabled = false;
      // Resample the clean crop to the working bucket at the pad offset, nearest-neighbour.
      g.drawImage(img, e.box.x, e.box.y, e.box.w, e.box.h, P, P, w, h);
      const srcData = g.getImageData(P, P, w, h).data;
      out = type === 'flash' ? buildFlashPixels(srcData, w, h) : buildInkPixels(srcData, w, h, o);
    } catch {
      return null;
    }
    if (!out || out.length !== W * H * 4) return null;

    try {
      const id = typeof g.createImageData === 'function' ? g.createImageData(W, H) : null;
      if (id && id.data && typeof id.data.set === 'function') {
        id.data.set(out);
        g.putImageData(id, 0, 0);
      } else {
        g.putImageData({ data: out, width: W, height: H }, 0, 0);
      }
    } catch {
      return null;
    }

    const bytes = canvasBytes(W, H);
    this.variants.set(key, { canvas, bytes, key });
    this.bytes += bytes;
    // LRU by insertion order: evict from the front until both caps hold. Never evict the just-inserted key.
    while (this.variants.size > 1 && (this.variants.size > this.maxVariants || this.bytes > this.maxBytes)) {
      const first = this.variants.entries().next().value;
      if (!first) break;
      const k = first[0],
        v = first[1];
      if (k === key) break;
      this.variants.delete(k);
      this.bytes -= v.bytes;
    }
    this.builds++;
    this.buildsTotal++;
    this.buildsThisFrame++;
    return canvas;
  }

  /** Drop all prepared entries, cached variants and counters. */
  clear() {
    this.entries.clear();
    this.variants.clear();
    this.bytes = 0;
    this.hits = 0;
    this.builds = 0;
    this.buildsTotal = 0;
    this.buildsThisFrame = 0;
  }

  /**
   * Cache telemetry (same shape as the renderer preview stats).
   * @returns {{prepared:number, variants:number, bytes:number, hits:number, builds:number, maxVariants:number, maxBytes:number}} snapshot
   */
  stats() {
    return {
      prepared: this.entries.size,
      variants: this.variants.size,
      bytes: this.bytes,
      hits: this.hits,
      builds: this.builds,
      maxVariants: this.maxVariants,
      maxBytes: this.maxBytes,
    };
  }
}

/**
 * Report whether DOM canvas creation is available in this environment.
 * @returns {boolean} true when document.createElement exists
 */
export function canCanvas() {
  return typeof document !== 'undefined' && !!document && typeof document.createElement === 'function';
}

/**
 * Convenience factory for a new SpritePrep cache.
 * @param {ConstructorParameters<typeof SpritePrep>[0]} [opts] SpritePrep options
 * @returns {SpritePrep} new cache
 */
export function createPrep(opts = {}) {
  return new SpritePrep(opts);
}

// ---------------------------------------------------------------------------
// C. Canvas-2D drawing helpers (world coordinates; never leak caller state)
// ---------------------------------------------------------------------------

/**
 * Save caller state when the context supports it.
 * @param {any} g 2D context
 * @returns {void}
 */
function gSave(g) {
  if (typeof g.save === 'function') g.save();
}

/**
 * Restore caller state when the context supports it.
 * @param {any} g 2D context
 * @returns {void}
 */
function gRestore(g) {
  if (typeof g.restore === 'function') g.restore();
}

/**
 * Ground-shadow and ring centre S = (x + dx, y + dy) from the step-0 shadow contract.
 * @param {number} x entity x
 * @param {number} y entity y
 * @param {number} r entity radius
 * @returns {{x:number,y:number}} centre S
 */
function shadowCentre(x, y, r) {
  const s = shadowFor(r, { step: 0, kind: 'mon' });
  return { x: x + (s ? s.dx : 0), y: y + (s ? s.dy : 0) };
}

/**
 * Draw one entity contact shadow in the ground pre-pass.
 * For `kind: 'ball'` pass the ball base point as (x, y) (or pass it as `opts.baseY`).
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {number} x entity x (ball: base x)
 * @param {number} y entity y (ball: base y = p.y + p.r * SPR_BALL_BASE_Y)
 * @param {number} r entity radius (ignored for `kind: 'ball'`, which uses SPR_BALL_R)
 * @param {{step?:number, kind?:string, baseY?:number}} [opts] step = |sin(e.ph)|, kind from shadowFor
 * @returns {void}
 */
export function drawGroundShadow(g, x, y, r, opts = {}) {
  if (!g) return;
  const o = opts || {};
  const kind = o.kind || 'mon';
  const step = o.step ?? 0;
  const s = shadowFor(kind === 'ball' ? BALL_R : r, { step, kind });
  if (!s || !(s.alpha > 0) || !(s.rx > 0) || !(s.ry > 0)) return;
  const y0 = Number.isFinite(o.baseY) ? o.baseY : y;
  if (!Number.isFinite(x) || !Number.isFinite(y0) || !Number.isFinite(s.dx) || !Number.isFinite(s.dy)) return;
  gSave(g);
  try {
    g.fillStyle = SHADOW;
    g.globalAlpha = s.alpha;
    g.beginPath();
    g.ellipse(x + s.dx, y0 + s.dy, s.rx, s.ry, 0, 0, Math.PI * 2);
    g.fill();
  } finally {
    gRestore(g);
  }
}

/**
 * Draw the status under-ring at the shadow centre S (solid for burn, dashed per status otherwise).
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {{x:number,y:number,r:number}} p entity with world position and radius
 * @param {number} z camera zoom (CSS px per world unit)
 * @param {string|null} status status id ('burn', 'poison', ...)
 * @returns {void}
 */
export function drawStatusRing(g, p, z, status) {
  if (!g || !p) return;
  const ring = statusRingFor(status);
  if (!ring) return;
  const r = p.r;
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !(r > 0)) return;
  const c = shadowCentre(p.x, p.y, r);
  const dash = Array.isArray(ring.dash) ? ring.dash.map(v => v / z) : [];
  gSave(g);
  try {
    g.strokeStyle = ring.color;
    g.lineWidth = STATUS_RING_LINE / z;
    g.globalAlpha = STATUS_RING_ALPHA;
    if (typeof g.setLineDash === 'function') g.setLineDash(dash);
    g.beginPath();
    g.ellipse(c.x, c.y, STATUS_RING_RX * r, STATUS_RING_RY * r, 0, 0, Math.PI * 2);
    g.stroke();
  } finally {
    gRestore(g);
  }
}

/**
 * Draw the own-player ring at the shadow centre S: ink under-stroke then cream over-stroke.
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {{x:number,y:number,r:number}} p entity with world position and radius
 * @param {number} z camera zoom (CSS px per world unit)
 * @returns {void}
 */
export function drawOwnRing(g, p, z) {
  if (!g || !p) return;
  const r = p.r;
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !(r > 0)) return;
  const c = shadowCentre(p.x, p.y, r);
  const rx = RING_OWN_RX * r,
    ry = RING_OWN_RY * r;
  gSave(g);
  try {
    if (typeof g.setLineDash === 'function') g.setLineDash([]);
    g.globalAlpha = RING_OWN_ALPHA;
    g.strokeStyle = RING_OWN_INK;
    g.lineWidth = RING_OWN_INK_PX / z;
    g.beginPath();
    g.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = RING_OWN_CREAM;
    g.lineWidth = RING_OWN_CREAM_PX / z;
    g.beginPath();
    g.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
    g.stroke();
  } finally {
    gRestore(g);
  }
}

/**
 * Draw the shiny 4-point glint star above the entity (alpha and timing come from glintAlpha).
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {{x:number,y:number,r:number}} p entity with world position and radius
 * @param {number} z camera zoom (CSS px per world unit)
 * @param {number} now time in seconds
 * @param {number} id entity id (phase offset)
 * @param {{motion?:boolean, flash?:boolean}} [opts] reduced-motion and flash-suppression flags
 * @returns {void}
 */
export function drawGlint(g, p, z, now, id, opts = {}) {
  if (!g || !p) return;
  const o = opts || {};
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.r)) return;
  const a = glintAlpha(now, id, { motion: !!o.motion, flash: !!o.flash });
  if (!(a > 0)) return;
  const h = GLINT_SIZE / 2 / z;
  const w = 0.9 / z;
  const cx = p.x + 0.55 * p.r;
  const cy = p.y - 1.95 * p.r - 4 / z;
  gSave(g);
  try {
    g.fillStyle = GLINT;
    g.strokeStyle = INK;
    g.globalAlpha = a;
    g.lineWidth = 1 / z;
    g.lineJoin = 'round';
    g.beginPath();
    if (typeof g.quadraticCurveTo === 'function') {
      g.moveTo(cx, cy - h);
      g.quadraticCurveTo(cx + w, cy - w, cx + h, cy);
      g.quadraticCurveTo(cx + w, cy + w, cx, cy + h);
      g.quadraticCurveTo(cx - w, cy + w, cx - h, cy);
      g.quadraticCurveTo(cx - w, cy - w, cx, cy - h);
    } else {
      g.moveTo(cx, cy - h);
      g.lineTo(cx + w, cy - w);
      g.lineTo(cx + h, cy);
      g.lineTo(cx + w, cy + w);
      g.lineTo(cx, cy + h);
      g.lineTo(cx - w, cy + w);
      g.lineTo(cx - h, cy);
      g.lineTo(cx - w, cy - w);
    }
    g.closePath();
    g.fill();
    g.stroke();
  } finally {
    gRestore(g);
  }
}

/**
 * Draw the protect bubble circle.
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {{x:number,y:number,r:number}} p entity with world position and radius
 * @param {number} z camera zoom (CSS px per world unit)
 * @param {number} alpha stroke alpha; non-finite falls back to SPR_PROTECT.base
 * @returns {void}
 */
export function drawProtectRing(g, p, z, alpha) {
  if (!g || !p) return;
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !(p.r > 0)) return;
  const a = Number.isFinite(alpha) ? alpha : PROTECT_BASE;
  gSave(g);
  try {
    if (typeof g.setLineDash === 'function') g.setLineDash([]);
    g.strokeStyle = PROTECT_COLOR;
    g.lineWidth = PROTECT_LINE / z;
    g.globalAlpha = a;
    g.beginPath();
    g.arc(p.x, p.y, PROTECT_RADIUS * p.r, 0, Math.PI * 2);
    g.stroke();
  } finally {
    gRestore(g);
  }
}

/**
 * Draw the 6-point shield star (rotation frozen at 0 under reduced motion).
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {{x:number,y:number,r:number}} p entity with world position and radius
 * @param {number} z camera zoom (CSS px per world unit)
 * @param {number} now time in seconds
 * @param {{motion?:boolean}} [opts] motion = reduced-motion flag
 * @returns {void}
 */
export function drawShieldStar(g, p, z, now, opts = {}) {
  if (!g || !p) return;
  const o = opts || {};
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !(p.r > 0)) return;
  const rot = o.motion ? 0 : Number.isFinite(now) ? now : 0;
  const r1 = SHIELD_OUTER * p.r,
    r2 = SHIELD_INNER * p.r;
  const n = 6;
  gSave(g);
  try {
    if (typeof g.setLineDash === 'function') g.setLineDash([]);
    g.globalAlpha = 1;
    g.fillStyle = `rgba(${SHIELD_RGB[0]},${SHIELD_RGB[1]},${SHIELD_RGB[2]},${SHIELD_FILL_ALPHA})`;
    g.strokeStyle = `rgba(${SHIELD_RGB[0]},${SHIELD_RGB[1]},${SHIELD_RGB[2]},${SHIELD_STROKE_ALPHA})`;
    g.lineWidth = SHIELD_LINE / z;
    g.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? r2 : r1;
      const a = rot + (i * Math.PI) / n;
      const x = p.x + Math.cos(a) * r,
        y = p.y + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  } finally {
    gRestore(g);
  }
}

/**
 * Draw the status badge: ink panel with a colour swatch and the 3-letter status code.
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {any} p entity (unused; kept for call-site symmetry)
 * @param {number} z camera zoom (CSS px per world unit)
 * @param {string|null} status status id
 * @param {number} bx HP bar left edge (world)
 * @param {number} w HP bar width (world)
 * @param {number} by HP bar top edge (world)
 * @param {{font?:string}} [opts] font = font family stack
 * @returns {void}
 */
export function drawStatusBadge(g, p, z, status, bx, w, by, opts = {}) {
  if (!g) return;
  const ring = statusRingFor(status);
  if (!ring) return;
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(bx) || !Number.isFinite(w) || !Number.isFinite(by)) return;
  const o = opts || {};
  const font = o.font || DEFAULT_FONT;
  const x0 = bx + w + BADGE_OFFSET[0] / z;
  const y0 = by + BADGE_OFFSET[1] / z;
  gSave(g);
  try {
    g.globalAlpha = 1;
    if (typeof g.setLineDash === 'function') g.setLineDash([]);
    g.fillStyle = BADGE_BG;
    g.fillRect(x0, y0, BADGE_SIZE[0] / z, BADGE_SIZE[1] / z);
    g.fillStyle = ring.color;
    g.fillRect(x0 + 2 / z, y0 + 2.5 / z, BADGE_SWATCH[0] / z, BADGE_SWATCH[1] / z);
    g.fillStyle = BADGE_TEXT;
    g.font = `${8 / z}px ${font}`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    if (typeof g.fillText === 'function') g.fillText(ring.code, x0 + 7 / z, y0 + 8.5 / z);
  } finally {
    g.textAlign = 'left';
    gRestore(g);
  }
}

/**
 * Draw the sprite-attached HP bar: cream border, dark track, ratio-coloured fill.
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {any} p entity (unused; kept for call-site symmetry)
 * @param {number} z camera zoom (CSS px per world unit)
 * @param {number} bx bar left edge (world)
 * @param {number} w bar width (world)
 * @param {number} by bar top edge (world)
 * @param {number} ratio hp / maxHp (clamped to [0, 1])
 * @param {object} [opts] reserved
 * @returns {void}
 */
export function drawHpBar(g, p, z, bx, w, by, ratio, opts = {}) {
  if (!g) return;
  if (!Number.isFinite(z) || z <= 0 || !Number.isFinite(bx) || !Number.isFinite(w) || !Number.isFinite(by)) return;
  const bh = HP_HEIGHT / z;
  const bpx = HP_BORDER_PX / z;
  const rt = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  gSave(g);
  try {
    g.globalAlpha = 1;
    g.fillStyle = HP_BORDER;
    g.fillRect(bx - bpx, by - bpx, w + bpx * 2, bh + bpx * 2);
    g.fillStyle = HP_TRACK;
    g.fillRect(bx, by, w, bh);
    if (rt > 0) {
      g.fillStyle = rt > 0.5 ? HP_GREEN : rt > 0.2 ? HP_YELLOW : HP_RED;
      g.fillRect(bx, by, w * rt, bh);
    }
  } finally {
    gRestore(g);
  }
}

// ---------------------------------------------------------------------------
// D. Depth item builder
// ---------------------------------------------------------------------------

/**
 * @typedef {object} DepthItem
 * @property {number} kind -1 tail, 0 body, 1 grass
 * @property {any} p snapshot entity
 * @property {number} [i] tail index (tail items only)
 * @property {number} x world x
 * @property {number} y world y
 * @property {number} r world radius
 * @property {any} id entity id
 */

/**
 * Collect body and tail depth items for the frame, sorted once with depthOrder.
 * Tail piece i samples trail index `tail.length - 1 - (i + 1) * 3`.
 * @param {Iterable<any>} list snapshot entities
 * @param {{tails?: Map<any, any[]>|Record<string, any[]>, tailR?: (p:any, i:number)=>number}} [opts]
 *   tails = renderer trail map keyed by entity id; tailR = radius of tail piece i (default p.r * 0.8)
 * @returns {DepthItem[]} items sorted by feet key, x, id, kind
 */
export function depthItems(list, opts = {}) {
  const out = [];
  if (!list) return out;
  const o = opts || {};
  const tails = o.tails;
  const tailR = typeof o.tailR === 'function' ? o.tailR : p => (p && Number.isFinite(p.r) ? p.r * 0.8 : 0);
  const getTail = id => {
    if (tails == null) return null;
    if (tails instanceof Map) return tails.get(id) ?? null;
    if (typeof tails === 'object') return tails[id] ?? null;
    return null;
  };
  for (const p of list) {
    if (!p || p.d) continue;
    out.push({ kind: 0, p, x: p.x, y: p.y, r: p.r, id: p.id });
    if (p.pf && typeof p.pf.length === 'number' && p.pf.length > 0) {
      const tail = getTail(p.id);
      if (tail && typeof tail.length === 'number' && tail.length > 0) {
        for (let i = 0; i < p.pf.length; i++) {
          const k = tail.length - 1 - (i + 1) * 3;
          if (k < 0) continue;
          const pt = tail[k];
          if (!pt) continue;
          const x = pt[0],
            y = pt[1];
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          let r = tailR(p, i);
          if (!Number.isFinite(r)) r = Number.isFinite(p.r) ? p.r * 0.8 : 0;
          out.push({ kind: -1, p, i, x, y, r, id: p.id });
        }
      }
    }
  }
  return out.sort(depthOrder);
}

/**
 * Depth item for the inline tall-grass overlay drawn right after its body.
 * @param {any} p snapshot entity
 * @returns {DepthItem|null} grass item (kind 1) or null for falsy input
 */
export function grassItem(p) {
  if (!p) return null;
  return { kind: 1, p, x: p.x, y: p.y, r: p.r, id: p.id };
}

// ---------------------------------------------------------------------------
// E. Integration contract names (aliases of the canonical helpers above)
// ---------------------------------------------------------------------------

/**
 * Ground contact shadow ellipse for a mon, tail or ball. Alias of drawGroundShadow.
 * @type {typeof drawGroundShadow}
 */
export const monShadow = drawGroundShadow;

/**
 * Cached ink-cut canvas for an image: convenience wrapper over `SpritePrep.variant` with kind 'ink'.
 * Returns null when the entry is pending/broken, the frame build budget is spent, or no canvas exists;
 * the caller then draws the plain source crop or the fallback disc this frame.
 * @param {SpritePrep} prep prepared sprite cache
 * @param {any} img loaded image element or image-like object
 * @param {{bucket?:number, dark?:boolean, rimSide?:'UL'|'UR', warm?:boolean, faint?:boolean}} [opts] treatment flags
 * @returns {any|null} treated canvas or null
 */
export function outlineCanvas(prep, img, opts = {}) {
  if (!prep || typeof prep.variant !== 'function') return null;
  return prep.variant(img, 'ink', opts || {});
}

/**
 * Cached ink variant for a party tail: fainted tails pass `{ faint: true }` for the grayscale variant.
 * Returns the treated canvas (alpha 0.95 live / 0.45 faint is applied by the caller) or null.
 * @param {SpritePrep} prep prepared sprite cache
 * @param {any} img loaded image element or image-like object
 * @param {{bucket?:number, dark?:boolean, rimSide?:'UL'|'UR', warm?:boolean, faint?:boolean}} [opts] treatment flags
 * @returns {any|null} treated canvas or null
 */
export function tailSprite(prep, img, opts = {}) {
  if (!prep || typeof prep.variant !== 'function') return null;
  const o = opts || {};
  return prep.variant(img, 'ink', { bucket: o.bucket, dark: !!o.dark, rimSide: o.rimSide === 'UR' ? 'UR' : 'UL', warm: !!o.warm, faint: !!o.faint });
}

/**
 * Missing or unusable sprite fallback: type-colour disc, 2 CSS px ink ring and an optional 3-letter code.
 * Never throws; non-finite geometry or a null context is a no-op.
 * @param {CanvasRenderingContext2D} g 2D context
 * @param {number} x disc centre world x
 * @param {number} y disc centre world y
 * @param {number} r disc radius world px
 * @param {{color?:string, code?:string, z?:number, font?:string}} [opts] colour = type colour, code = 3-letter type code
 * @returns {void}
 */
export function fallbackMon(g, x, y, r, opts = {}) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !(r > 0)) return;
  const o = opts || {};
  const z = Number.isFinite(o.z) && o.z > 0 ? o.z : 1;
  const color = typeof o.color === 'string' && o.color ? o.color : SPR_FALLBACK.color;
  gSave(g);
  try {
    if (typeof g.setLineDash === 'function') g.setLineDash([]);
    g.globalAlpha = 1;
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = SPR_FALLBACK.line / z;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
    if (o.code) {
      const text = String(o.code);
      g.font = `${8 / z}px ${o.font || DEFAULT_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (typeof g.strokeText === 'function') {
        g.strokeStyle = INK;
        g.lineWidth = 3 / z;
        g.strokeText(text, x, y);
      }
      g.fillStyle = SPR_FALLBACK.text;
      if (typeof g.fillText === 'function') g.fillText(text, x, y);
    }
  } finally {
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    gRestore(g);
  }
}
