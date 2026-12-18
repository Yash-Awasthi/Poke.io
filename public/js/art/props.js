// Building, town, pickup and minimap-marker drawing primitives for the V1 art direction.
// Pure ES module: no DOM at import; every canvas comes from the injected factory and every
// colour is read from env-theme tokens.
import { CENTER_PAL, EMBLEM, ENV, GYM_PAL, HOUSE_PAL, HOUSE_ROOFS, LEAGUE, MARKER, ORB, TOWN, VILLAGE, cullPad, orbPulse, townPulse, townTier, xRadius } from '../env-theme.js';
import { REGIONS } from '../../../shared/regions.js';

export const TILE = 32;
export const BUILDING_SIZE = 64;
export const BUILDING_DRAW = 128;

const FONT_FAMILY = '"Press Start 2P", "Courier New", monospace';
const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Building art: 64x64 source canvases, drawn at 128x128 world px
// ---------------------------------------------------------------------------

// Cast-shadow apron shared by Center, Gym, League and Village (rows 56..63).
function apronRects(R) {
  R(ENV.apron, 2, 56, 62, 4);
  R(ENV.apron, 8, 60, 56, 3);
  R(ENV.apron, 16, 63, 44, 1);
}

export function makeCenter(mk) {
  const c = mk(BUILDING_SIZE, BUILDING_SIZE);
  const g = c.getContext('2d');
  const P = CENTER_PAL;
  const R = (col, x, y, w, h) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };

  // Ink silhouette: rows 6..55 with 2-px rounded top corners.
  R(ENV.ink, 0, 6, 64, 50);
  R(ENV.ink, 1, 5, 62, 1);
  R(ENV.ink, 2, 4, 60, 1);

  // Roof rows 5..20.
  R(P.roofHi, 1, 5, 62, 1);
  R(P.roofMid, 1, 6, 62, 15);
  R(P.roofShade, 59, 6, 4, 15);
  R(P.roofShade, 2, 8, 57, 1);
  R(P.roofShade, 2, 12, 57, 1);
  R(P.roofShade, 2, 16, 57, 1);

  // Eave seam row 21.
  R(ENV.inkSoft, 1, 21, 62, 1);

  // Sign and its roof drop shadow.
  R(P.roofDeep, 26, 20, 12, 1);
  R(P.roofDeep, 38, 10, 1, 10);
  R(ENV.ink, 25, 8, 14, 12);
  R(P.signW, 26, 9, 12, 10);
  R(P.signR, 29, 10, 6, 8);
  R(P.signR, 27, 12, 10, 4);

  // Awning rows 22..24: 12-px period (6 red, 6 white), red stripes drop 1 px as scallop.
  for (let x = 1; x <= 62; x++) {
    const red = (x - 1) % 12 < 6;
    R(red ? P.roofMid : P.wallHi, x, 22, 1, red ? 3 : 2);
  }
  R(P.roofDeep, 1, 25, 62, 1);

  // Wall rows 26..53.
  R(P.wall, 1, 26, 62, 28);
  R(P.wallHi, 1, 26, 1, 28);
  R(P.wallShade, 60, 26, 3, 28);

  // Windows at x0 = 5 and x0 = 45.
  for (let i = 0; i < 2; i++) {
    const x0 = i === 0 ? 5 : 45;
    R(ENV.ink, x0, 29, 14, 10);
    R(P.glass, x0 + 1, 30, 12, 8);
    R(P.glassLo, x0 + 1, 37, 12, 1);
    R(P.glassHi, x0 + 2, 31, 3, 1);
    R(P.glassHi, x0 + 2, 32, 1, 1);
  }

  // Door rows 32..53.
  R(ENV.ink, 25, 32, 14, 22);
  R(P.door, 26, 33, 12, 21);
  R(P.doorHi, 26, 33, 1, 4);
  R(P.doorSeam, 32, 33, 1, 21);
  R(P.doorLo, 26, 52, 12, 2);

  // Base board row 54 (row 55 is the ink frame).
  R(P.base, 1, 54, 62, 1);

  // Apron cast shadow rows 56..63, then doorstep on top.
  apronRects(R);
  R(P.step, 25, 56, 14, 2);
  R(P.stepLo, 25, 58, 14, 1);
  return c;
}

export function makeGym(roof, emblem, mk, opts) {
  const c = mk(BUILDING_SIZE, BUILDING_SIZE);
  const g = c.getContext('2d');
  const P = GYM_PAL;
  const roofCol = roof || ENV.roofFallback;
  const emblemCol = emblem || ENV.emblemWhite;
  const trim = (opts && opts.trim) || ENV.veil;
  const R = (col, x, y, w, h) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };

  // Ink silhouette: rows 4..55 with 2-px rounded top corners.
  R(ENV.ink, 0, 4, 64, 52);
  R(ENV.ink, 1, 3, 62, 1);
  R(ENV.ink, 2, 2, 60, 1);

  // Roof rows 3..19.
  R(roofCol, 2, 3, 60, 1);
  R(roofCol, 1, 4, 62, 16);
  R(ENV.gloss, 3, 4, 58, 1);
  for (let x = 5; x <= 56; x += 6) R(ENV.veil, x, 5, 2, 14);
  R(trim, 1, 19, 62, 1);

  // Emblem 13x13 at x 26..38, y 7..19, painted after the roof.
  for (let r = 0; r < 13 && r < EMBLEM.length; r++) {
    const row = EMBLEM[r];
    for (let col = 0; col < 13 && col < row.length; col++) {
      const ch = row[col];
      if (ch === 'o') R(ENV.ink, 26 + col, 7 + r, 1, 1);
      else if (ch === 'E') R(emblemCol, 26 + col, 7 + r, 1, 1);
      else if (ch === 'W') R(ENV.emblemWhite, 26 + col, 7 + r, 1, 1);
    }
  }

  // Eave seam row 20.
  R(ENV.inkSoft, 1, 20, 62, 1);

  // Wall rows 21..53.
  R(P.wall, 1, 21, 62, 33);
  R(P.wallHi, 1, 21, 1, 33);
  R(P.wallShade, 60, 21, 3, 33);

  // Windows at x0 = 5 and x0 = 47.
  for (let i = 0; i < 2; i++) {
    const x0 = i === 0 ? 5 : 47;
    R(ENV.ink, x0, 24, 12, 9);
    R(P.glass, x0 + 1, 25, 10, 7);
    R(P.glassLo, x0 + 1, 31, 10, 1);
    R(P.glassHi, x0 + 2, 26, 2, 1);
    R(P.glassHi, x0 + 2, 27, 1, 1);
  }

  // Door rows 30..53.
  R(ENV.ink, 25, 30, 14, 24);
  R(P.door, 26, 31, 12, 23);
  R(P.doorSeam, 32, 31, 1, 23);
  R(P.doorLo, 37, 31, 1, 23);
  R(P.doorLo, 26, 52, 12, 2);

  // Base board row 54 (row 55 is the ink frame).
  R(P.wallShade, 1, 54, 62, 1);

  // Apron cast shadow rows 56..63, then doorstep on top.
  apronRects(R);
  R(P.step, 25, 56, 14, 2);
  R(P.stepLo, 25, 58, 14, 1);
  return c;
}

export function makeLeague(mk) {
  return makeGym(LEAGUE.roof, LEAGUE.emblem, mk, { trim: LEAGUE.trim });
}

export function makeVillage(pave, mk) {
  const c = mk(BUILDING_SIZE, BUILDING_SIZE);
  const g = c.getContext('2d');
  const P = HOUSE_PAL;
  const ink = ENV.ink;
  const apron = ENV.apron;
  const canBlit = !!pave && typeof g.drawImage === 'function';
  const R = (col, x, y, w, h) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
  };
  const cell = VILLAGE.cellSize;

  // Rows 0..topTransparent-1 stay transparent; 4x3 HOUSE cells fill rows 8..55.
  for (let r = 0; r < VILLAGE.rows; r++) {
    for (let col = 0; col < VILLAGE.cols; col++) {
      const cx = col * cell;
      const cy = VILLAGE.topTransparent + r * cell;
      if (canBlit) g.drawImage(pave, cx, cy);
      const roof = HOUSE_ROOFS[VILLAGE.roofAt(col, r)];

      // Roof rows 0..3: ink top frame, hi / mid / shade bands, ink side columns.
      R(ink, cx, cy, 16, 1);
      R(ink, cx, cy + 1, 1, 3);
      R(ink, cx + 15, cy + 1, 1, 3);
      R(roof.hi, cx + 1, cy + 1, 14, 1);
      R(roof.mid, cx + 1, cy + 2, 14, 1);
      R(roof.shade, cx + 1, cy + 3, 14, 1);

      // Eave row 4.
      R(ink, cx, cy + 4, 16, 1);

      // Wall rows 5..12: ink frame, lit left column, shaded right column, wall fill.
      R(ink, cx, cy + 5, 1, 8);
      R(ink, cx + 15, cy + 5, 1, 8);
      R(P.wallHi, cx + 1, cy + 5, 1, 8);
      R(P.wallShade, cx + 14, cy + 5, 1, 8);
      R(P.wall, cx + 2, cy + 5, 12, 8);

      // Windows at cols 2-3 and 12-13, rows 6-7 and 10-11.
      for (let i = 0; i < 4; i++) {
        const wx = i & 1 ? 12 : 2;
        const wy = i & 2 ? 10 : 6;
        R(P.glint, cx + wx, cy + wy, 1, 1);
        R(P.glass, cx + wx + 1, cy + wy, 1, 1);
        R(P.glass, cx + wx, cy + wy + 1, 1, 1);
        R(P.glassShade, cx + wx + 1, cy + wy + 1, 1, 1);
      }

      // Door: ink-framed 2-px centre, rows 9..12.
      R(ink, cx + 7, cy + 9, 2, 4);

      // Bottom frame row 13.
      R(ink, cx, cy + 13, 16, 1);

      // Baked shadow rows 14..15.
      R(apron, cx + 1, cy + 14, 15, 1);
      R(apron, cx + 7, cy + 15, 9, 1);
    }
  }

  // Apron cast shadow rows 56..63 (no step slab for villages).
  apronRects(R);
  return c;
}

// ---------------------------------------------------------------------------
// Building placement and town art selection
// ---------------------------------------------------------------------------

export function buildingRect(tx, ty) {
  return { x: (tx - 2) * TILE, y: (ty - 3) * TILE - 16, w: BUILDING_DRAW, h: BUILDING_DRAW };
}

export function drawBuilding(g, art, tx, ty) {
  const r = buildingRect(tx, ty);
  return g.drawImage(art, r.x, r.y, r.w, r.h);
}

export function drawTown(g, t, art, now = 0, z = 1) {
  if (!t) return art;
  drawBuilding(g, art, t.tx, t.ty);
  drawTownLabel(g, t, z);
  drawTownGlow(g, t, now);
  return art;
}

export function miniTownColor(t, gymFill) {
  const tier = townTier(t ?? {});
  if (tier === 'gym') return gymFill || MARKER.gym.fill;
  const marker = MARKER[tier];
  return marker && marker.fill ? marker.fill : MARKER.town.fill;
}

// Leader type for a gym town. Town objects store numeric indices into REGIONS[region].gyms
// (shared/map.js), and each region gym tuple keeps its type at index 1. Already-resolved type
// strings and [index, type] pairs are accepted too so synthetic callers never throw.
export function gymTypeOf(t) {
  if (!t || !Array.isArray(t.gyms) || !t.gyms.length) return undefined;
  const first = t.gyms[0];
  if (typeof first === 'string') return first;
  if (Array.isArray(first) && typeof first[1] === 'string') return first[1];
  const region = t.region != null ? REGIONS[t.region] : undefined;
  const gyms = region && region.gyms;
  if (Array.isArray(gyms)) {
    const gym = typeof first === 'number' ? gyms[first] : undefined;
    if (Array.isArray(gym) && typeof gym[1] === 'string') return gym[1];
  }
  return undefined;
}

export function townArtFor(t, arts) {
  const tier = townTier(t ?? {});
  if (tier === 'league') return arts.league;
  if (tier === 'gym') return arts.gym(gymTypeOf(t));
  if (tier === 'village') return arts.village;
  return arts.center;
}

// ---------------------------------------------------------------------------
// Town labels and static glow
// ---------------------------------------------------------------------------

function setFont(g, px) {
  g.font = `${px}px ${FONT_FAMILY}`;
}

function measureWidth(g, text) {
  if (typeof g.measureText !== 'function') return 0;
  const m = g.measureText(text);
  const w = m && typeof m.width === 'number' ? m.width : 0;
  return Number.isFinite(w) && w > 0 ? w : 0;
}

export function townLabelLayout(g, name, z, anchorY = 0) {
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const ay = Number.isFinite(anchorY) ? anchorY : 0;
  let text = name == null ? '' : String(name);
  // Plate cap: 240 CSS px total, minus 2 * 4 px horizontal padding = 232 CSS px of text.
  const cap = TOWN.maxWidth - TOWN.maxPad;
  let fontSize = TOWN.fontSize;
  let fontPx = fontSize / zz;
  setFont(g, fontPx);
  let width = measureWidth(g, text);
  if (width * zz > cap) {
    fontSize = TOWN.fallbackFontSize;
    fontPx = fontSize / zz;
    setFont(g, fontPx);
    width = measureWidth(g, text);
    if (width * zz > cap) {
      text = text.slice(0, TOWN.maxChars);
      setFont(g, fontPx);
      width = measureWidth(g, text);
    }
  }
  const pad = TOWN.platePad / zz;
  return {
    text,
    fontPx,
    fontSize,
    width,
    plate: {
      x: -width / 2 - pad,
      y: ay - TOWN.plateBottomOffset / zz,
      w: width + pad * 2,
      h: TOWN.plateHeight / zz,
      r: TOWN.plateRadius / zz,
    },
    x: 0,
    y: ay,
    plateLineWidth: TOWN.plateStrokePx / zz,
    textLineWidth: TOWN.textStrokeFactor / zz,
    maxWidth: TOWN.maxWidth,
  };
}

export function drawTownLabel(g, t, z) {
  const x = t.x;
  const anchorY = (t.ty - 3) * TILE + TOWN.anchorOffset;
  const lay = townLabelLayout(g, t.n, z, anchorY);
  const px = x + lay.plate.x;
  const py = lay.plate.y;
  const pw = lay.plate.w;
  const ph = lay.plate.h;
  const pr = lay.plate.r;

  // Backing plate fill.
  g.fillStyle = TOWN.plateFill;
  if (typeof g.beginPath === 'function') g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(px, py, pw, ph, pr);
  else if (typeof g.rect === 'function') g.rect(px, py, pw, ph);
  else if (typeof g.fillRect === 'function') g.fillRect(px, py, pw, ph);
  if (typeof g.fill === 'function') g.fill();

  // Plate stroke.
  g.strokeStyle = ENV.label;
  g.lineWidth = lay.plateLineWidth;
  if (typeof g.stroke === 'function') g.stroke();

  // Label text: ink stroke under the fill.
  const prevJoin = g.lineJoin;
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = lay.textLineWidth;
  g.strokeStyle = ENV.ink;
  if (typeof g.strokeText === 'function') g.strokeText(lay.text, x, anchorY);
  g.fillStyle = ENV.label;
  if (typeof g.fillText === 'function') g.fillText(lay.text, x, anchorY);
  g.textAlign = 'left';
  g.lineJoin = prevJoin || 'miter';
  return lay;
}

export function townGlowAlpha(now) {
  const p = townPulse(now);
  return TOWN.glowAlphaBase + TOWN.glowAlphaPulse * (Number.isFinite(p) ? p : 0);
}

export function townGlowSpec(t, now) {
  if (townTier(t ?? {}) === 'village') return null;
  return { x: t.x, y: t.y, r: TOWN.glowRadius, alpha: townGlowAlpha(now), color: ENV.glow };
}

export function drawTownGlow(g, t, now) {
  const spec = townGlowSpec(t, now);
  if (!spec) return false;
  g.globalAlpha = spec.alpha;
  g.fillStyle = spec.color;
  g.beginPath();
  g.arc(spec.x, spec.y, spec.r, 0, TWO_PI);
  g.fill();
  g.globalAlpha = 1;
  return true;
}

export function townCullPad(z) {
  return cullPad(z);
}

// ---------------------------------------------------------------------------
// Static pickups (orbs)
// ---------------------------------------------------------------------------

export function fillDisc(g, x, y, r, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TWO_PI);
  g.fill();
}

export function fillRhombus(g, x, y, R, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(x, y - R);
  g.lineTo(x + R, y);
  g.lineTo(x, y + R);
  g.lineTo(x - R, y);
  g.closePath();
  g.fill();
}

export function drawOrb(g, o, img, now, opts) {
  const raw = o.k;
  const v = Number.isFinite(o.v) && o.v > 0 ? o.v : 0;
  // Static kind and geometry, computed from ORB/xRadius without per-orb descriptor allocations.
  const kind = raw === 'e' ? 'e' : raw === 'x' ? 'x' : raw === 'mega' ? 'mega' : raw === 'dmax' ? 'dmax' : 'item';

  // The pulse seam is the only place time enters; V1 orbPulse returns 0.
  let ph = orbPulse(now, o);
  if (!Number.isFinite(ph)) ph = 0;
  const bob = Math.sin(ph) * 2;
  const breathe = 1 + 0.08 * Math.sin(ph * 2);
  const x = o.x;
  const y = o.y + bob;

  if (kind === 'e') {
    const E = ORB.e;
    fillDisc(g, x, y, E.haloR * breathe, E.halo);
    fillDisc(g, x, y, E.ringR, ORB.ink);
    fillDisc(g, x, y, E.coreR, E.core);
    fillDisc(g, x + E.hiDx, y + E.hiDy, E.hiR, E.hi);
    fillDisc(g, x + E.specDx, y + E.specDy, E.specR, E.spec);
    return 'e';
  }

  if (kind === 'x') {
    const X = ORB.x;
    let r = xRadius(v);
    if (!Number.isFinite(r)) r = X.rMin;
    fillDisc(g, x, y, r * X.haloFactor * breathe, X.halo);
    fillRhombus(g, x, y, r + X.ringPad, ORB.ink);
    fillRhombus(g, x, y, r, X.core);
    fillRhombus(g, x + X.hiDx * r, y + X.hiDy * r, X.hiFactor * r, X.hi);
    fillRhombus(g, x + X.specDx * r, y + X.specDy * r, X.specFactor * r, X.spec);
    return 'x';
  }

  const B = (ORB.badge && ORB.badge[kind]) || ORB.badge.item;
  fillDisc(g, x, y, B.haloR * breathe, B.halo);
  if (B.accentR > 0 && B.accent) fillDisc(g, x, y, B.accentR, B.accent);
  fillDisc(g, x, y, B.ringR, ORB.ink);
  fillDisc(g, x, y, B.plateR, B.plate);
  const IC = ORB.icon;
  if (img && img.complete && img.naturalWidth) {
    g.drawImage(img, x - IC.off, y - IC.off, IC.size, IC.size);
  } else {
    const FB = ORB.fallback;
    g.fillStyle = FB.block;
    g.fillRect(x - FB.size / 2, y - FB.size / 2, FB.size, FB.size);
    g.fillStyle = FB.dot;
    g.fillRect(x - FB.dotSize / 2, y - FB.dotSize / 2, FB.dotSize, FB.dotSize);
  }
  return kind;
}

// ---------------------------------------------------------------------------
// Minimap markers
// ---------------------------------------------------------------------------

export function markerFor(t) {
  return townTier(t ?? {});
}

export function drawMiniMarker(g, kind, x, y, opts) {
  const raw = MARKER[kind];
  const key = raw && typeof raw === 'object' && typeof raw.shape === 'string' ? kind : 'town';
  const m = MARKER[key];
  const size = m.size;
  const half = size / 2;
  const fill = key === 'gym' && opts && opts.gymFill ? opts.gymFill : m.fill;
  const keyline = MARKER.keyline;

  const canPath = typeof g.beginPath === 'function' && typeof g.moveTo === 'function' && typeof g.lineTo === 'function' && typeof g.closePath === 'function' && typeof g.fill === 'function';
  const canArc = canPath && typeof g.arc === 'function';

  if (m.shape === 'diamond' && canPath) {
    // Ink keyline diamond, then the fill diamond.
    fillRhombus(g, x, y, half + 1, keyline);
    fillRhombus(g, x, y, half, fill);
  } else if (m.shape === 'disc' && canArc) {
    fillDisc(g, x, y, half + 1, keyline);
    fillDisc(g, x, y, half, fill);
  } else {
    // Village 2x2 dot, or fillRect fallback when the context has no path or arc methods.
    g.fillStyle = keyline;
    g.fillRect(x - half - 1, y - half - 1, size + 2, size + 2);
    g.fillStyle = fill;
    g.fillRect(x - half, y - half, size, size);
  }

  const visitedStroke = MARKER.visited && MARKER.visited.stroke;
  if (opts && opts.visited && visitedStroke && typeof g.stroke === 'function' && typeof g.beginPath === 'function' && typeof g.arc === 'function') {
    g.strokeStyle = visitedStroke;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, y, 3.5, 0, TWO_PI);
    g.stroke();
  }
  return key;
}
