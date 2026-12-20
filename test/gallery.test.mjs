// Committed screenshot gallery: gallery.json names every shot in v1/after with its real PNG dimensions and hash,
// and gallery.html references those files relative to docs/screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs/screenshots');
const gallery = JSON.parse(fs.readFileSync(path.join(OUT, 'gallery.json'), 'utf8'));

test('committed gallery lists the v1 set with valid hashes and dimensions', () => {
  assert.equal(gallery.schema, 'pokeio-gallery/1');
  assert.equal(gallery.label, 'v1');
  assert.ok(Array.isArray(gallery.sets) && gallery.sets.length >= 1);
  const set = gallery.sets.find(s => s.label === 'v1');
  assert.ok(set, 'v1 set present');
  assert.equal(set.dir, 'v1/after');
  assert.ok(set.shots.length >= 9, `expected at least 9 shots, got ${set.shots.length}`);
  for (const shot of set.shots) {
    const file = path.join(OUT, shot.src);
    assert.ok(fs.existsSync(file), `${shot.src} exists`);
    const buf = fs.readFileSync(file);
    assert.equal(shot.bytes, buf.length, `${shot.name} bytes`);
    assert.equal(shot.sha256, crypto.createHash('sha256').update(buf).digest('hex'), `${shot.name} sha256`);
    assert.equal(shot.width, buf.readUInt32BE(16));
    assert.equal(shot.height, buf.readUInt32BE(20));
    assert.ok(shot.caption.length > 0);
  }
});

test('gallery.html is static, local and references the same shots', () => {
  const html = fs.readFileSync(path.join(OUT, 'gallery.html'), 'utf8');
  assert.match(html, /<title>PokeIO screenshot gallery - v1<\/title>/);
  assert.equal(/https?:\/\//.test(html), false, 'no external assets in the gallery page');
  for (const shot of gallery.sets.find(s => s.label === 'v1').shots) assert.ok(html.includes(`src="${shot.src}"`), `${shot.src} linked`);
});
