import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { disableFileSystemAccess, openProjectFixture } from './helpers';

/** Everything an export writes, minus the fields that change on every run. */
async function exportedBytes(page: Page, format: string, pdfMode?: string): Promise<string> {
  await page.getByRole('button', { name: 'Export (⌘E)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export image' });
  await dialog.getByRole('button', { name: format, exact: true }).click();
  if (pdfMode) await dialog.getByRole('button', { name: pdfMode, exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  await expect(dialog).toBeHidden();
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks)
    .toString('latin1')
    .replace(/\/CreationDate \([^)]*\)/, '')
    .replace(/\/ID \[[^\]]*\]/, '');
}

async function addAnnotation(page: Page, kind: 'comment' | 'pin'): Promise<void> {
  await page.evaluate((kind) => {
    const store = window.__documentStore.getState();
    const pin = store.project.annotations.find((item) => item.kind === 'pin')!;
    const base = { ...pin, id: `probe-${kind}`, name: 'Probe', anchorMode: 'canvas' as const, geoAnchor: null, position: { x: 200, y: 200 } };
    store.addAnnotation((kind === 'comment'
      ? { ...base, kind, text: 'Private remark for the editor', createdAt: '2026-01-01T00:00:00.000Z' }
      : base) as Parameters<typeof store.addAnnotation>[0]);
  }, kind);
}

for (const [format, pdfMode] of [
  ['PNG'],
  ['JPEG'],
  ['SVG'],
  ['PDF', 'Vector'],
  ['PDF', 'Raster'],
  ['HTML'],
] as const) {
  test(`review comments never reach a ${pdfMode ?? ''} ${format} export`, async ({ page }) => {
    await disableFileSystemAccess(page);
    await page.goto('/');
    await openProjectFixture(page);

    const clean = await exportedBytes(page, format, pdfMode);
    await addAnnotation(page, 'comment');
    const commented = await exportedBytes(page, format, pdfMode);
    // Compared as a flag: a mismatch would otherwise print megabytes.
    expect(commented === clean, 'a comment must not change the exported file').toBe(true);

    // Control: the comparison does notice an object that belongs in the export.
    await addAnnotation(page, 'pin');
    expect((await exportedBytes(page, format, pdfMode)) === clean).toBe(false);
  });
}
