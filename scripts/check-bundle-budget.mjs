#!/usr/bin/env node
// Bundle-budget gate for CI. Reads `dist/` after `vite build`, follows the real
// chunk graph in Vite's manifest, and checks three separate budgets:
//
//   1. startup      — everything the browser fetches before the app is usable;
//   2. lazy features — what each on-demand feature adds on top of startup;
//   3. HTML runtime — the libraries embedded verbatim in exported HTML maps.
//
// Budgets are uncompressed KB. Raising one is a deliberate commit with a reason,
// never drive-by.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DIST = resolve(process.cwd(), 'dist');

const STARTUP_KB = {
  // The app's own code. The 0.5.0 gate is 430 KB; keep features out of it.
  entry: 430,
  // Entry + static imports (React, MapLibre, Konva, PMTiles), its worker, and CSS.
  total: 2_800,
};

/** Dynamic entry points, by manifest key. Anything unlisted gets DEFAULT_LAZY_KB. */
const LAZY_KB = {
  raster: 60, // src/export/raster.ts and the page scene it shares with the SVG exporter
  'src/export/svg.ts': 80,
  'src/export/pdf.ts': 70,
  'src/export/html.ts': 90, // without the embedded runtime, budgeted below
  'src/tools/vectorEditor.ts': 220,
  'src/canvas/ProjectedMapView.tsx': 50,
  'node_modules/jspdf/dist/jspdf.es.min.js': 400,
  'node_modules/svg2pdf.js/dist/svg2pdf.es.min.js': 480, // includes jsPDF
  'node_modules/shpjs/lib/index.js': 160,
  deck: 850, // deck.gl, for heatmaps
  importWorker: 300, // the worker and the decoders it loads
};
const DEFAULT_LAZY_KB = 50;

const HTML_RUNTIME_KB = 1_800;

let manifest;
let assets;
try {
  manifest = JSON.parse(readFileSync(join(DIST, '.vite/manifest.json'), 'utf8'));
  assets = readdirSync(join(DIST, 'assets')).map((name) => `assets/${name}`);
} catch {
  console.error(`Could not read the build in ${DIST}. Run \`npm run build\` first.`);
  process.exit(1);
}

const isCode = (file) => /\.(js|css)$/.test(file);
const kb = (files) => [...files].filter(isCode).reduce((sum, file) => sum + statSync(join(DIST, file)).size, 0) / 1024;

/** Files fetched when `key` loads: its chunk, static imports, and their CSS. */
function closure(key, seen = new Set()) {
  if (seen.has(key)) return new Set();
  seen.add(key);
  const chunk = manifest[key];
  const files = new Set([chunk.file, ...(chunk.css ?? [])]);
  for (const dependency of chunk.imports ?? []) for (const file of closure(dependency, seen)) files.add(file);
  return files;
}

const matching = (pattern) => assets.filter((file) => pattern.test(file));
const htmlRuntime = new Set(matching(/\/html-runtime-.*\.js$/));

const startup = closure('index.html');
for (const file of matching(/\/maplibre-gl-worker-.*\.js$/)) startup.add(file);

const rows = [];
const check = (group, name, size, budget) => rows.push({ group, name, size, budget, ok: size <= budget });

check('startup', 'entry chunk', kb([manifest['index.html'].file]), STARTUP_KB.entry);
check('startup', 'total', kb(startup), STARTUP_KB.total);

const accounted = new Set([...startup, ...htmlRuntime]);
// Vendor chunks are keyed by hashed file name: `_deck-i_tNN8O5.js` reads as `deck`.
const nameOf = (key) => key.replace(/^_(.+)-[\w-]{8}\.js$/, '$1');
const lazyKeys = Object.keys(manifest).filter((key) => manifest[key].isDynamicEntry);
for (const key of lazyKeys) {
  const added = [...closure(key)].filter((file) => !startup.has(file) && !htmlRuntime.has(file));
  for (const file of added) accounted.add(file);
  const size = kb(added);
  const name = nameOf(key);
  if (size >= 5 || LAZY_KB[name]) check('lazy', name, size, LAZY_KB[name] ?? DEFAULT_LAZY_KB);
}

// Chunks the manifest does not list: the import worker and its own decoders.
const workerFiles = assets.filter((file) => isCode(file) && !accounted.has(file));
check('lazy', 'importWorker', kb(workerFiles), LAZY_KB.importWorker);

check('html', 'embedded runtime', kb(htmlRuntime), HTML_RUNTIME_KB);

for (const required of Object.keys(LAZY_KB)) {
  if (!rows.some((row) => row.name === required)) {
    rows.push({ group: 'lazy', name: `${required} (budgeted, not found as a lazy chunk)`, size: 0, budget: 0, ok: false });
  }
}

const fmt = (n) => `${n.toFixed(1)} KB`.padStart(12);
console.log(`${'group'.padEnd(9)}${'chunk'.padEnd(66)}${'size'.padStart(12)}${'budget'.padStart(12)}`);
for (const { group, name, size, budget, ok } of rows) {
  console.log(`${group.padEnd(9)}${name.padEnd(66)}${fmt(size)}${fmt(budget)}  ${ok ? '✓' : '✗'}`);
}
console.log(`\nStartup files: ${[...startup].map((file) => file.replace('assets/', '')).join(', ')}`);

if (rows.some((row) => !row.ok)) {
  console.error('\nBundle budget check FAILED. Split the code further or adjust the budget intentionally.');
  process.exit(1);
}
console.log('Bundle budget OK.');
