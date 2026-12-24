import type { Page } from '@playwright/test';

export type Output = 'editor' | 'png' | 'svg' | 'pdf';
export interface Cell {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The frame of the parity fixtures; at the default window the editor shows it 1:1. */
export const FRAME = { width: 888, height: 666 };

/** Bytes of one export, straight from the download. */
export async function exportBytes(page: Page, format: 'PNG' | 'SVG' | 'PDF'): Promise<Buffer> {
  await page.getByRole('button', { name: 'Export (⌘E)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export image' });
  await dialog.getByRole('button', { name: format, exact: true }).click();
  if (format === 'PDF') await dialog.getByRole('button', { name: 'Vector', exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  await dialog.waitFor({ state: 'hidden' });
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/** Draw an output at the frame's size, whatever its format, and return it as PNG bytes. */
export async function rasterize(page: Page, mime: string, bytes: Buffer): Promise<Buffer> {
  const url = await page.evaluate(
    async ({ mime, base64, width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      if (mime === 'application/pdf') {
        // Served by the dev server; pdf.js is a test-only dependency.
        const root = '/node_modules/pdfjs-dist/';
        const pdfjs = await import(/* @vite-ignore */ `${root}build/pdf.mjs`);
        pdfjs.GlobalWorkerOptions.workerSrc = `${root}build/pdf.worker.mjs`;
        const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
        const pdf = await pdfjs.getDocument({ data, standardFontDataUrl: `${root}standard_fonts/` }).promise;
        const sheet = await pdf.getPage(1);
        const viewport = sheet.getViewport({ scale: width / sheet.getViewport({ scale: 1 }).width });
        await sheet.render({ canvas, canvasContext: context, viewport }).promise;
      } else {
        const image = new Image();
        image.src = `data:${mime};base64,${base64}`;
        await image.decode();
        context.drawImage(image, 0, 0, width, height);
      }
      return canvas.toDataURL('image/png');
    },
    { mime, base64: bytes.toString('base64'), ...FRAME },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

/**
 * How much two renderings of a cell differ: the share of its inked pixels (in
 * either image) with no close match within one pixel in the other. Tolerating
 * one pixel leaves anti-aliasing and half-pixel offsets out of the score.
 */
export async function compareCells(
  page: Page,
  a: Buffer,
  b: Buffer,
  cells: Cell[],
): Promise<Record<string, { difference: number; ink: number }>> {
  return page.evaluate(
    async ({ a, b, cells, width, height }) => {
      const pixels = async (base64: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      };
      const [first, second] = await Promise.all([pixels(a), pixels(b)]);
      const inked = (data: Uint8ClampedArray, at: number) => Math.min(data[at], data[at + 1], data[at + 2]) < 216;
      const unmatched = (from: Uint8ClampedArray, to: Uint8ClampedArray, x: number, y: number) => {
        const at = (y * width + x) * 4;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = Math.min(width - 1, Math.max(0, x + dx));
            const ny = Math.min(height - 1, Math.max(0, y + dy));
            const other = (ny * width + nx) * 4;
            const distance = Math.max(
              Math.abs(from[at] - to[other]),
              Math.abs(from[at + 1] - to[other + 1]),
              Math.abs(from[at + 2] - to[other + 2]),
            );
            if (distance <= 64) return false;
          }
        }
        return true;
      };
      const result: Record<string, { difference: number; ink: number }> = {};
      for (const cell of cells) {
        let ink = 0;
        let different = 0;
        for (let y = cell.y; y < cell.y + cell.height; y += 1) {
          for (let x = cell.x; x < cell.x + cell.width; x += 1) {
            const at = (y * width + x) * 4;
            if (!inked(first, at) && !inked(second, at)) continue;
            ink += 1;
            if (unmatched(first, second, x, y) || unmatched(second, first, x, y)) different += 1;
          }
        }
        result[cell.id] = { difference: ink === 0 ? 0 : different / ink, ink };
      }
      return result;
    },
    { a: a.toString('base64'), b: b.toString('base64'), cells, ...FRAME },
  );
}

/**
 * What the editor shows on the page, without the panels and toolbars floating
 * over it. Call it last: the interface is unusable afterwards.
 */
export async function editorView(page: Page): Promise<Buffer> {
  await page.addStyleTag({
    content: `body * { visibility: hidden !important }
      [data-testid=annotation-stage] canvas, [data-testid=map-canvas] canvas { visibility: visible !important }
      body { background: #fff !important }`,
  });
  const clip = await page.getByTestId('annotation-stage').boundingBox();
  if (clip?.width !== FRAME.width || clip.height !== FRAME.height) {
    throw new Error(`The editor must show the frame 1:1, but it is ${clip?.width}×${clip?.height}`);
  }
  return page.screenshot({ clip });
}
