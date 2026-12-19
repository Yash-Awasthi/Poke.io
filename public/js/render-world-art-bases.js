// Render world-art part 3 (old render.js 2493-2774): fishing bobber ring, camp/base glyphs and marker,
// active camp defense marker and expedition marker. Pure named exports, no import-time side effects.
import { FX_TOKENS } from './fx-theme.js';

export function drawFishBobber(g, x, y, bite, now, z = 1) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const s = z || 1;
  g.save();
  g.translate(x, y);
  const rad = (bite ? 16 + Math.sin(now * 0.01) * 3 : 10) / s;
  g.lineWidth = (bite ? 3.5 : 2) / s;
  g.strokeStyle = bite ? FX_TOKENS.level : FX_TOKENS.paper;
  g.globalAlpha = bite ? 0.95 : 0.6;
  g.beginPath();
  g.ellipse(0, 0, rad, rad * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = FX_TOKENS.paper;
  g.beginPath();
  g.arc(0, 0, 3.5 / s, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

// BR-BASES-S2: one small glyph per placed decoration or crafted art piece; colours come only from FX_TOKENS.
export function drawBaseGlyph(g, id, x, y, s) {
  if (typeof id !== 'string' || !id) return;
  g.save();
  g.translate(x, y);
  g.lineWidth = 2 / s;
  g.strokeStyle = FX_TOKENS.ink;
  if (id === 'lantern') {
    g.fillStyle = FX_TOKENS.level;
    g.beginPath();
    g.arc(0, 0, 5 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(0, -8 / s);
    g.lineTo(0, -5 / s);
    g.stroke();
  } else if (id === 'cot') {
    g.fillStyle = FX_TOKENS.paper;
    g.fillRect(-7 / s, -2 / s, 14 / s, 5 / s);
    g.strokeRect(-7 / s, -2 / s, 14 / s, 5 / s);
  } else if (id === 'berry-pot') {
    g.fillStyle = FX_TOKENS.ballRed;
    g.beginPath();
    g.arc(0, 1 / s, 5 / s, 0, Math.PI);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = FX_TOKENS.heal;
    g.beginPath();
    g.arc(0, -3 / s, 2.4 / s, 0, Math.PI * 2);
    g.fill();
  } else if (id === 'banner') {
    g.fillStyle = FX_TOKENS.captureRed;
    g.beginPath();
    g.moveTo(-4 / s, -7 / s);
    g.lineTo(7 / s, -4 / s);
    g.lineTo(-4 / s, 0);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-4 / s, -7 / s);
    g.lineTo(-4 / s, 8 / s);
    g.stroke();
  } else if (id === 'signpost') {
    g.fillStyle = FX_TOKENS.paper;
    g.fillRect(-6 / s, -6 / s, 12 / s, 6 / s);
    g.strokeRect(-6 / s, -6 / s, 12 / s, 6 / s);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, 8 / s);
    g.stroke();
  } else if (id === 'windchime') {
    g.strokeStyle = FX_TOKENS.paper;
    g.beginPath();
    g.moveTo(-3 / s, -3 / s);
    g.lineTo(-3 / s, 6 / s);
    g.moveTo(2 / s, -5 / s);
    g.lineTo(2 / s, 4 / s);
    g.stroke();
    g.fillStyle = FX_TOKENS.shield;
    g.beginPath();
    g.arc(-3 / s, 6 / s, 1.8 / s, 0, Math.PI * 2);
    g.arc(2 / s, 4 / s, 1.8 / s, 0, Math.PI * 2);
    g.fill();
  } else if (id === 'herb-garden') {
    g.fillStyle = FX_TOKENS.heal;
    g.beginPath();
    g.ellipse(-4 / s, 0, 4 / s, 2.4 / s, -0.6, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.ellipse(4 / s, 0, 4 / s, 2.4 / s, 0.6, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(0, -1 / s);
    g.lineTo(0, 7 / s);
    g.stroke();
  } else if (id === 'training-post') {
    g.fillStyle = FX_TOKENS.buff;
    g.beginPath();
    g.moveTo(0, -7 / s);
    g.lineTo(6 / s, 0);
    g.lineTo(0, 7 / s);
    g.lineTo(-6 / s, 0);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (id === 'hearth-stone') {
    g.fillStyle = FX_TOKENS.super;
    g.beginPath();
    g.arc(0, 2 / s, 5 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = FX_TOKENS.level;
    g.beginPath();
    g.moveTo(0, -7 / s);
    g.lineTo(3 / s, -1 / s);
    g.lineTo(-3 / s, -1 / s);
    g.closePath();
    g.fill();
  } else if (id === 'watch-bell') {
    g.fillStyle = FX_TOKENS.level;
    g.beginPath();
    g.arc(0, 0, 5 / s, Math.PI, 0);
    g.lineTo(6 / s, 5 / s);
    g.lineTo(-6 / s, 5 / s);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = FX_TOKENS.ink;
    g.beginPath();
    g.arc(0, 6 / s, 1.6 / s, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = FX_TOKENS.buff;
    g.beginPath();
    g.arc(0, 0, 4 / s, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

// BR-BASES: camp marker under entities; dashed radius ring, tent glyph, base decoration glyphs (up to four)
// and crafted art glyphs from the row's campC list (up to four).
export function drawBaseMarker(g, b, now, z = 1, crafts = null) {
  if (!g || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
  const s = z || 1,
    r = Number.isFinite(b.r) && b.r > 0 ? b.r : 150;
  g.save();
  g.translate(b.x, b.y);
  g.globalAlpha = 0.35;
  g.strokeStyle = FX_TOKENS.paper;
  g.lineWidth = 2 / s;
  if (typeof g.setLineDash === 'function') g.setLineDash([10 / s, 8 / s]);
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (typeof g.setLineDash === 'function') g.setLineDash([]);
  g.globalAlpha = 0.9;
  g.fillStyle = FX_TOKENS.level;
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 2 / s;
  g.beginPath();
  g.moveTo(0, -24 / s);
  g.lineTo(22 / s, 8 / s);
  g.lineTo(-22 / s, 8 / s);
  g.closePath();
  g.fill();
  g.stroke();
  const baseList = Array.isArray(b.d) ? b.d : [];
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * 2 * i) / 4 + Math.PI / 4;
    const gx = (Math.cos(a) * 34) / s,
      gy = (Math.sin(a) * 20) / s;
    if (i < baseList.length) drawBaseGlyph(g, baseList[i], gx, gy, s);
    else if (i < 4 && baseList.length === 0) {
      // No decorations placed yet: keep the four empty dot sockets so an undecorated camp still reads as a camp.
      g.fillStyle = FX_TOKENS.buff;
      g.beginPath();
      g.arc(gx, gy, 2.5 / s, 0, Math.PI * 2);
      g.fill();
    }
  }
  const craftList = Array.isArray(crafts) ? crafts : [];
  for (let i = 0; i < 4 && i < craftList.length; i++) {
    const a = (Math.PI * 2 * i) / 4;
    drawBaseGlyph(g, craftList[i], (Math.cos(a) * 54) / s, (Math.sin(a) * 32) / s, s);
  }
  g.restore();
}

// BR-BASES-S2: active camp defense marker; dashed danger ring and one pip per wave (cleared waves filled).
export function drawDefenseMarker(g, def, now, z = 1) {
  if (!g || !def || !Number.isFinite(def.x) || !Number.isFinite(def.y)) return;
  const s = z || 1,
    r = Number.isFinite(def.r) && def.r > 0 ? def.r : 190;
  g.save();
  g.translate(def.x, def.y);
  g.globalAlpha = 0.4;
  g.strokeStyle = FX_TOKENS.danger;
  g.lineWidth = 3 / s;
  if (typeof g.setLineDash === 'function') g.setLineDash([12 / s, 8 / s]);
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (typeof g.setLineDash === 'function') g.setLineDash([]);
  g.globalAlpha = 0.9;
  const waves = Math.max(1, Math.min(6, Number.isFinite(def.waves) ? def.waves : 3));
  const cur = Number.isFinite(def.wave) ? def.wave : 0;
  for (let i = 0; i < waves; i++) {
    const px = (-(waves - 1) * 12 + i * 24) / s;
    g.fillStyle = i < cur ? FX_TOKENS.dangerHot : FX_TOKENS.paper;
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.arc(px, -34 / s, 6 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();
}

// BR-COOP / BR-COOP-S2: expedition ground ring with one pip per room (cleared rooms filled), the current room
// center ring (site for room 1, drifted for later rooms), a raid-gold ring for charters and a boss diamond while
// the boss leader is alive. Colours come only from FX_TOKENS.
export function drawExpeditionMarker(g, ex, now, z = 1) {
  if (!g || !ex || !Number.isFinite(ex.x) || !Number.isFinite(ex.y)) return;
  const s = z || 1,
    r = Number.isFinite(ex.r) && ex.r > 0 ? ex.r : 300;
  const raid = ex.raid === 1;
  g.save();
  g.translate(ex.x, ex.y);
  g.globalAlpha = raid ? 0.42 : 0.32;
  g.strokeStyle = raid ? FX_TOKENS.buff : FX_TOKENS.magic;
  g.lineWidth = (raid ? 4 : 3) / s;
  if (typeof g.setLineDash === 'function') g.setLineDash([14 / s, 10 / s]);
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (typeof g.setLineDash === 'function') g.setLineDash([]);
  g.globalAlpha = 0.9;
  const rooms = Math.max(1, Math.min(6, Number.isFinite(ex.rooms) ? ex.rooms : Number.isFinite(ex.waves) ? ex.waves : 3));
  const cur = Number.isFinite(ex.room) ? ex.room : Number.isFinite(ex.wave) ? ex.wave : 0;
  for (let i = 0; i < rooms; i++) {
    const px = (-(rooms - 1) * 12 + i * 24) / s;
    g.fillStyle = i < cur ? (raid ? FX_TOKENS.buff : FX_TOKENS.level) : FX_TOKENS.paper;
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.arc(px, 0, 7 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  const ox = (Number.isFinite(ex.rx) ? ex.rx : ex.x) - ex.x,
    oy = (Number.isFinite(ex.ry) ? ex.ry : ex.y) - ex.y;
  if (ox || oy) {
    g.globalAlpha = 0.5;
    g.strokeStyle = FX_TOKENS.level;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.ellipse(ox, oy, 96, 56, 0, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 0.9;
  }
  if (ex.boss) {
    const k = 10 / s;
    g.fillStyle = FX_TOKENS.danger;
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.moveTo(ox, oy - k);
    g.lineTo(ox + k, oy);
    g.lineTo(ox, oy + k);
    g.lineTo(ox - k, oy);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
}
