import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { disableFileSystemAccess, openProjectFixture } from './helpers';
import { FRAME, compareCells, editorView, exportBytes, rasterize, type Cell, type Output } from './parity';

/**
 * Every annotation kind, plus a hatched data layer, rendered by the editor and
 * by each exporter, and compared object by object.
 *
 * `parity-tolerances.json` holds how far each output strays from the editor
 * today, as a share of the object's pixels. The numbers are a ratchet: lower
 * them when a renderer gets closer, never raise one to get a
 * change through. Known gaps behind the large ones: PDF pages have no blend
 * modes, and PDF readers do not smooth the tiny picture of the fixture.
 *
 * `UPDATE_PARITY=1 npx playwright test renderer-parity --workers=1` rewrites the
 * file with the measured values; add `--update-snapshots=all` for the pixel
 * baselines.
 */

test.use({ viewport: { width: 1280, height: 820 } });

const TOLERANCES = resolve(process.cwd(), 'tests/e2e/parity-tolerances.json');
type Exported = Exclude<Output, 'editor'>;
type Tolerances = Record<string, Record<Exported, number>>;
/** Font and GPU rasterization differ a little between machines. */
const MACHINE_MARGIN = 0.05;

// A 6 × 4 grid; the two texts that overflow in some outputs get half a row each.
const GRID = [
  ['rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'brush'],
  ['pin', 'pin-star', 'pin-flag', 'measurement', 'image', 'legend'],
  ['comment', 'titleblock', 'brush-highlighter', 'scalebar', 'northarrow', 'areas'],
  ['text', 'sourcecredit'],
];
const ROW = Math.floor(FRAME.height / GRID.length);
const CELLS: Cell[] = GRID.flatMap((ids, row) =>
  ids.map((id, column) => {
    const width = FRAME.width / ids.length;
    return { id, x: column * width, y: row * ROW, width, height: ROW };
  }),
);

async function renderAll(page: Page, fixture: string): Promise<Record<Output, Buffer>> {
  await disableFileSystemAccess(page);
  await page.goto('/');
  await openProjectFixture(page, fixture);
  const png = await rasterize(page, 'image/png', await exportBytes(page, 'PNG'));
  const svg = await rasterize(page, 'image/svg+xml', await exportBytes(page, 'SVG'));
  const pdf = await rasterize(page, 'application/pdf', await exportBytes(page, 'PDF'));
  return { png, svg, pdf, editor: await editorView(page) };
}

async function checkAgainstEditor(page: Page, outputs: Record<Output, Buffer>, cells: Cell[]): Promise<void> {
  const update = process.env.UPDATE_PARITY === '1';
  const tolerances = JSON.parse(readFileSync(TOLERANCES, 'utf8')) as Tolerances;
  const failures: string[] = [];
  for (const output of ['png', 'svg', 'pdf'] as const) {
    const scores = await compareCells(page, outputs.editor, outputs[output], cells);
    for (const [id, { difference, ink }] of Object.entries(scores)) {
      expect(ink, `${id} must be visible for the comparison to mean anything`).toBeGreaterThan(100);
      if (update) {
        tolerances[id] = { ...tolerances[id], [output]: Math.ceil(difference * 100) / 100 };
        continue;
      }
      const allowed = tolerances[id][output] + MACHINE_MARGIN;
      if (difference > allowed) {
        failures.push(`${id} in ${output}: ${(difference * 100).toFixed(1)}% differs, ${(allowed * 100).toFixed(1)}% allowed`);
      }
    }
  }
  if (update) writeFileSync(TOLERANCES, `${JSON.stringify(tolerances, null, 2)}\n`);
  expect(failures).toEqual([]);
}

/** Pixel baselines of each output, for machines that have a set committed. */
function checkBaselines(outputs: Record<Output, Buffer>, name: string): void {
  if (process.env.CI === 'true' && process.env.RUN_VISUAL_DIFF !== '1') return;
  for (const [output, image] of Object.entries(outputs)) {
    const file = `${name}-${output}.png`;
    if (!existsSync(test.info().snapshotPath(file)) && test.info().config.updateSnapshots !== 'all') continue;
    expect.soft(image, file).toMatchSnapshot(file, { maxDiffPixelRatio: 0.002 });
  }
}

test('every annotation kind matches the editor in PNG, SVG, and PDF', async ({ page }) => {
  test.setTimeout(60_000);
  const fixture = JSON.parse(readFileSync('tests/fixtures/parity.cartoproj', 'utf8')) as { annotations: { id: string }[] };
  const covered = CELLS.map((cell) => cell.id);
  expect(fixture.annotations.map((annotation) => annotation.id).filter((id) => !covered.includes(id))).toEqual([]);

  const outputs = await renderAll(page, 'parity.cartoproj');
  const [comment] = CELLS.filter((cell) => cell.id === 'comment');
  for (const output of ['png', 'svg', 'pdf'] as const) {
    // Review comments are the one kind that must differ: only the editor has them.
    const { difference, ink } = (await compareCells(page, outputs.editor, outputs[output], [comment])).comment;
    expect(ink).toBeGreaterThan(100);
    expect(difference, `the comment must be missing from ${output}`).toBeGreaterThan(0.9);
  }
  await checkAgainstEditor(page, outputs, CELLS.filter((cell) => cell !== comment));
  checkBaselines(outputs, 'parity');
});

test('turned, faded, shadowed, and blended objects match the editor', async ({ page }) => {
  test.setTimeout(60_000);
  const outputs = await renderAll(page, 'parity-effects.cartoproj');
  const ids = ['turned-shadow', 'faded-arrow', 'multiply', 'turned-image', 'faded-legend', 'turned-text', 'screen', 'faded-pin', 'halo-ellipse'];
  const cells = ids.map((id, index) => ({ id, x: (index % 3) * 296, y: Math.floor(index / 3) * 222, width: 296, height: 222 }));
  await checkAgainstEditor(page, outputs, cells);
  checkBaselines(outputs, 'parity-effects');
});

test('a graticule on a projected page matches the editor in PNG, SVG, and PDF', async ({ page }) => {
  test.setTimeout(60_000);
  const outputs = await renderAll(page, 'parity-projected.cartoproj');
  await checkAgainstEditor(page, outputs, [{ id: 'graticule', x: 0, y: 0, ...FRAME }]);
  checkBaselines(outputs, 'parity-projected');
});
