// Reproducible screenshot gallery: turns one or more captured shot sets (tools/shots.mjs output) into a static
// gallery.json + gallery.html under docs/screenshots. Pure Node built-ins; no Chrome, no data, no network.
//
// Usage: node tools/gallery.mjs [--out docs/screenshots] [--label <build>] [--set label=dir ...]
// Default set: v1=docs/screenshots/v1/after. Images are referenced relative to --out.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = 'pokeio-gallery/1';
const CAPTIONS = {
  'start.png': 'Start screen at 1280x800.',
  'start-360.png': 'Start screen at phone width 360x640.',
  'game.png': 'Offline free-for-all at 1280x800: terrain, Pokemon, HUD and minimap.',
  'game-360.png': 'The same run at phone width 360x640.',
  'battle.png': 'Scripted slot-1 cast, four virtual frames after the cast starts.',
  'biome.png': 'Second seed in a different biome.',
  'settings.png': 'Settings overlay open over a paused run.',
  'motion.png': 'Reduced-motion mode with the same seed as game.png.',
  'mobile-landscape.png': 'Phone landscape at 844x390.',
};

export function describeShot(file, dir, outDir) {
  const abs = path.join(dir, file);
  const buf = fs.readFileSync(abs);
  // PNG IHDR width/height (bytes 16..24, big-endian) without decoding the image.
  const width = buf.length >= 24 ? buf.readUInt32BE(16) : 0;
  const height = buf.length >= 24 ? buf.readUInt32BE(20) : 0;
  return {
    name: file,
    src: path.relative(outDir, abs).split(path.sep).join('/'),
    caption: CAPTIONS[file] || file.replace(/\.png$/i, '').replace(/[-_]+/g, ' '),
    width,
    height,
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

export function buildGallery({ label, sets, outDir, version = '1.0.0' }) {
  const resolvedOut = path.resolve(outDir);
  const rows = [];
  for (const { label: setName, dir } of sets) {
    const abs = path.resolve(dir);
    if (!fs.existsSync(abs)) continue;
    const metaPath = path.join(abs, 'meta.json');
    let meta = null;
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      meta = null;
    }
    const files = fs
      .readdirSync(abs)
      .filter(f => /\.png$/i.test(f))
      .sort((a, b) => {
        const order = Object.keys(CAPTIONS);
        const ia = order.indexOf(a),
          ib = order.indexOf(b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
      });
    rows.push({
      label: setName,
      dir: path.relative(resolvedOut, abs).split(path.sep).join('/'),
      meta: meta
        ? {
            tool: meta.tool || null,
            version: meta.version ?? null,
            seed: meta.seed ?? null,
            starter: meta.starter ?? null,
            repeat: meta.repeat ?? null,
            font: meta.font || null,
            chrome: meta.chrome?.version || null,
            capturedAt: meta.capturedAt || null,
          }
        : null,
      shots: files.map(f => describeShot(f, abs, resolvedOut)),
    });
  }
  return { schema: SCHEMA, label, version, sets: rows };
}

const esc = s =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function renderGalleryHtml(gallery) {
  const sections = gallery.sets
    .map(set => {
      const meta = set.meta
        ? `<p class="meta">${esc(set.meta.tool || 'shots')} · seed ${esc(set.meta.seed ?? '?')} · ${esc(set.meta.starter || '?')} · repeat ${esc(set.meta.repeat ?? 1)} · font ${esc(set.meta.font?.loaded ? 'loaded' : 'fallback')} · ${esc(set.meta.chrome || 'Chrome')}${set.meta.capturedAt ? ` · ${esc(set.meta.capturedAt)}` : ''}</p>`
        : '';
      const figs = set.shots
        .map(
          shot =>
            `<figure><a href="${esc(shot.src)}"><img src="${esc(shot.src)}" width="${shot.width}" height="${shot.height}" loading="lazy" alt="${esc(shot.caption)}"></a><figcaption><b>${esc(shot.name)}</b><span>${esc(shot.caption)}</span><small>${shot.width}x${shot.height} · ${Math.round(shot.bytes / 1024)} KiB · sha256 ${esc(shot.sha256.slice(0, 12))}</small></figcaption></figure>`,
        )
        .join('\n');
      return `<section><h2>${esc(set.label)}</h2>${meta}<div class="grid">${figs}</div></section>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>PokeIO screenshot gallery - ${esc(gallery.label)}</title>
    <style>
      :root {
        color-scheme: light;
      }
      body {
        margin: 0 auto;
        max-width: 1400px;
        padding: 24px;
        background: #fbf6e4;
        color: #2b2338;
        font: 14px/1.5 system-ui, sans-serif;
      }
      h1 {
        font-size: 24px;
      }
      .meta,
      figcaption span,
      figcaption small {
        color: #4a4159;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
        gap: 16px;
      }
      figure {
        margin: 0;
        padding: 10px;
        border: 2px solid #2b2338;
        border-radius: 6px;
        background: #fffdf6;
      }
      figure img {
        display: block;
        max-width: 100%;
        height: auto;
        border: 1px solid #b5810c;
      }
      figcaption {
        display: grid;
        gap: 2px;
        margin-top: 8px;
      }
    </style>
  </head>
  <body>
    <h1>PokeIO screenshot gallery - ${esc(gallery.label)}</h1>
    <p class="meta">Build ${esc(gallery.version)} · deterministic capture protocol (tools/shots.mjs) · ${gallery.sets.reduce((n, s) => n + s.shots.length, 0)} shots. Source metadata and hashes: <a href="gallery.json">gallery.json</a>.</p>
${sections}
  </body>
</html>
`;
}

function parseArgs(argv) {
  const out = { out: path.join(ROOT, 'docs/screenshots'), label: 'release', sets: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') out.out = path.resolve(process.cwd(), argv[++i] || '');
    else if (a === '--label') out.label = argv[++i] || 'release';
    else if (a === '--set') {
      const raw = argv[++i] || '';
      const at = raw.indexOf('=');
      if (at <= 0) throw new Error('--set requires label=dir');
      out.sets.push({ label: raw.slice(0, at), dir: path.resolve(process.cwd(), raw.slice(at + 1)) });
    } else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.sets.length) out.sets.push({ label: 'v1', dir: path.join(ROOT, 'docs/screenshots/v1/after') });
  return out;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log('Usage: node tools/gallery.mjs [--out <dir>] [--label <build>] [--set label=dir ...]');
    return 0;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const gallery = buildGallery({ label: opts.label, sets: opts.sets, outDir: opts.out, version: pkg.version });
  if (!gallery.sets.length) throw new Error('no screenshot sets found');
  fs.mkdirSync(opts.out, { recursive: true });
  fs.writeFileSync(path.join(opts.out, 'gallery.json'), JSON.stringify(gallery, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(opts.out, 'gallery.html'), renderGalleryHtml(gallery), 'utf8');
  const total = gallery.sets.reduce((n, s) => n + s.shots.length, 0);
  console.log(`GALLERY sets=${gallery.sets.length} shots=${total} label=${gallery.label} out=${path.relative(process.cwd(), opts.out) || '.'}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
