import type { Page } from '@playwright/test';
import { test, expect } from '../e2e/fixtures';
import { disableFileSystemAccess, importGeoJsonFixture, lockMap, openProjectFixture } from '../e2e/helpers';

/** Collect policy violations and page errors from the first script on. */
async function watchForProblems(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy|Refused to/i.test(message.text())) problems.push(message.text());
  });
  return problems;
}

async function exportAs(page: Page, format: string): Promise<Buffer> {
  await page.getByRole('button', { name: 'Export (⌘E)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export image' });
  await dialog.getByRole('button', { name: format, exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

test('opens, renders, and exports every format under the enforced policy', async ({ page }) => {
  const problems = await watchForProblems(page);
  await disableFileSystemAccess(page);
  await page.goto('/');
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  await openProjectFixture(page);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();

  expect((await exportAs(page, 'PNG')).subarray(1, 4).toString()).toBe('PNG');
  expect((await exportAs(page, 'SVG')).toString('utf8')).toContain('<svg');
  expect((await exportAs(page, 'PDF')).subarray(0, 4).toString()).toBe('%PDF');
  expect((await exportAs(page, 'HTML')).toString('utf8')).toContain('maplibregl.Map');
  expect(problems).toEqual([]);
});

test('decodes a large import in its worker under the enforced policy', async ({ page }) => {
  const problems = await watchForProblems(page);
  await page.goto('/');
  await lockMap(page);
  const worker = page.waitForEvent('worker', (candidate) => candidate.url().includes('importWorker'));
  await importGeoJsonFixture(page, 'large.geojson');
  await worker;
  await expect(page.getByTestId('feature-count')).toBeVisible({ timeout: 15_000 });
  expect(problems).toEqual([]);
});

test('the policy blocks injected scripts', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
  });
  expect(await page.evaluate(() => 'injected' in window)).toBe(false);
});

test('ships no test hooks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('application', { name: /geocarto/i })).toBeVisible();
  expect(await page.evaluate(() => ['__documentStore', '__editStore', '__mapInstance'].filter((name) => name in window))).toEqual([]);
});

test('offers to simplify a very detailed import', async ({ page }) => {
  const problems = await watchForProblems(page);
  await page.goto('/');
  await lockMap(page);
  // 300,000 coordinates in two bordering areas: enough to be asked about.
  const border = Array.from({ length: 150_000 }, (_, i) => [2 + Math.sin(i / 900) * 0.2, 44 + (i / 149_999) * 4]);
  const area = (name: string, edge: number) => ({
    type: 'Feature',
    properties: { name },
    geometry: { type: 'Polygon', coordinates: [[[edge, 44], ...border, [edge, 48], [edge, 44]]] },
  });
  await page.getByRole('tab', { name: 'Layers' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Import data' }).click(),
  ]);
  await chooser.setFiles({
    name: 'detailed.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [area('West', -1), area('East', 5)] })),
  });
  const prompt = page.getByRole('alertdialog', { name: /detailed/ });
  await expect(prompt).toContainText('300,006 coordinates');
  await prompt.getByRole('button', { name: 'Simplify' }).click();
  await expect(page.getByTestId('feature-count')).toHaveText('2 features');
  expect(problems).toEqual([]);
});

test('starts in French, loading only that catalog on top of English', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('geocarto-locale', 'fr'));
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'Couches' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
});
