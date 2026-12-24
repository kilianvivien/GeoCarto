// Usage: node spikes/s4/run.mjs <font.ttf> <rgb.icc> <cmyk.icc> <output folder>
// Needs a dev server on $BASE (default http://127.0.0.1:5173), and qpdf, gs, and poppler on the PATH.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [fontPath, rgbPath, cmykPath, out] = process.argv.slice(2);
const base64 = (path) => readFileSync(path).toString('base64');
mkdirSync(out, { recursive: true });
const run = (command, ...args) => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    return `FAILED ${error.status}: ${error.stdout}${error.stderr}`.trim();
  }
};

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
const page = await browser.newPage();
page.on('pageerror', (error) => console.log('page error:', error.message));
await page.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/spikes/s4/index.html`);
await page.waitForFunction(() => 'make' in window);
const cases = [
  ['helvetica-rgb', { font: null, icc: base64(rgbPath), components: 3, condition: 'sRGB' }],
  ['embedded-rgb', { font: base64(fontPath), icc: base64(rgbPath), components: 3, condition: 'sRGB' }],
  ['embedded-cmyk-intent', { font: base64(fontPath), icc: base64(cmykPath), components: 4, condition: 'FOGRA39' }],
];
for (const [name, input] of cases) {
  const file = `${out}/${name}.pdf`;
  writeFileSync(file, Buffer.from(await page.evaluate((value) => window.make(value), input), 'base64'));
  console.log(`\n== ${name}: ${(statSync(file).size / 1024).toFixed(0)} KB (font file ${(statSync(fontPath).size / 1024).toFixed(0)} KB)`);
  console.log(run('qpdf', '--check', file));
  console.log(run('pdfinfo', '-box', file).split('\n').filter((line) => /Box|Page size/.test(line)).join('\n'));
  console.log(run('pdffonts', file));
  console.log('text:', JSON.stringify(run('pdftotext', '-layout', file, '-')));
  console.log('ghostscript:', run('gs', '-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=png16m', '-r60', `-sOutputFile=${out}/${name}-gs.png`, file) || 'renders without warnings');
  console.log('intent:', run('qpdf', '--json', '--json-key=qpdf', file).match(/"\/OutputIntents": \[[^\]]*\]/)?.[0]);
}
await browser.close();
