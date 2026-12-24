import { describe, expect, it, vi } from 'vitest';
import { createEmptyProject, type PagePresetKey } from '@/project/cartoproj';
import { PAGE_PRESETS } from './pagePresets';

// A real (if trivial) 1x1 transparent PNG — jsPDF's addImage decodes the bytes
// (via fast-png) to embed it, so a placeholder string won't do.
const ONE_PIXEL_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function onePixelPngBlob(): Blob {
  const bytes = Uint8Array.from(atob(ONE_PIXEL_PNG_BASE64), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: 'image/png' });
}

// The raster pipeline needs a real WebGL image decoder and the vector pipeline
// needs real DOM text-metrics/getBBox — neither available in jsdom without the
// `canvas` npm package (no `renderAnnotations.test.ts`/canvas polyfill exists
// in this repo either). Mock the exporters/converter `pdf.ts` delegates to so
// this test exercises pdf.ts's own mode-branching/page-assembly logic; the
// real SVG→PDF conversion fidelity is verified by the Playwright e2e flow.
vi.mock('./raster', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./raster')>();
  return {
    ...actual,
    exportRaster: vi.fn(async () => ({
      blob: onePixelPngBlob(),
      fileName: 'test.png',
      width: 100,
      height: 100,
    })),
    renderBasemapCanvas: vi.fn(async () => ({
      toDataURL: () => `data:image/png;base64,${ONE_PIXEL_PNG_BASE64}`,
    })),
  };
});

/** Page size written in the PDF, in millimetres. */
async function mediaBoxMm(blob: Blob): Promise<{ width: number; height: number }> {
  const box = (await blob.text()).match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  if (!box) throw new Error('no MediaBox');
  return { width: (Number(box[1]) / 72) * 25.4, height: (Number(box[2]) / 72) * 25.4 };
}

/** True paper sizes, and what screen formats measure at 96 ppi. */
const PAGE_MM: Record<Exclude<PagePresetKey, 'custom'>, [number, number]> = {
  'a4-portrait': [210, 297],
  'a4-landscape': [297, 210],
  'a3-portrait': [297, 420],
  'a3-landscape': [420, 297],
  'letter-portrait': [215.9, 279.4],
  'letter-landscape': [279.4, 215.9],
  'tabloid-landscape': [431.8, 279.4],
  '16-9': [508, 285.75],
  '4-3': [423.33, 317.5],
  square: [396.88, 396.88],
};

vi.mock('./svg', () => ({
  splitDataLayers: vi.fn((project: { layers: unknown[] }) => ({ vector: [], raster: project.layers })),
  exportSvg: vi.fn(async () => ({
    blob: new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>'], {
      type: 'image/svg+xml',
    }),
    fileName: 'test.svg',
    width: 100,
    height: 100,
  })),
}));

vi.mock('svg2pdf.js', () => ({
  svg2pdf: vi.fn(async (_element: unknown, pdf: import('jspdf').jsPDF) => {
    // Stand-in for the real conversion: write real text content so the
    // resulting PDF is still well-formed (non-empty content stream).
    pdf.text('vector content', 5, 5);
    return pdf;
  }),
}));

function fixtureProject() {
  const project = createEmptyProject('Test');
  project.exportFrame = { width: 100, height: 100 };
  return project;
}

async function pdfHeader(blob: Blob): Promise<string> {
  // jsdom's Blob lacks `.arrayBuffer()`; `.text()` is polyfilled in test/setup.ts.
  const text = await blob.text();
  return text.slice(0, 4);
}

describe('exportPdf', () => {
  it('raster mode produces a well-formed PDF via the raster pipeline', async () => {
    const { exportPdf } = await import('./pdf');
    const result = await exportPdf(fixtureProject(), { scale: 1, mode: 'raster' });
    expect(result.blob.type).toBe('application/pdf');
    expect(result.blob.size).toBeGreaterThan(0);
    expect(await pdfHeader(result.blob)).toBe('%PDF');
    expect(result.fileName).toBe('Test.pdf');
  });

  it('vector mode produces a well-formed PDF via the SVG exporter + svg2pdf', async () => {
    const { exportPdf } = await import('./pdf');
    const result = await exportPdf(fixtureProject(), { scale: 1, mode: 'vector' });
    expect(result.blob.type).toBe('application/pdf');
    expect(result.blob.size).toBeGreaterThan(0);
    expect(await pdfHeader(result.blob)).toBe('%PDF');
  });

  it('keeps projected land and data in the vector SVG path instead of rasterizing them', async () => {
    const { exportPdf } = await import('./pdf');
    const { renderBasemapCanvas } = await import('./raster');
    const { exportSvg } = await import('./svg');
    vi.mocked(renderBasemapCanvas).mockClear();
    vi.mocked(exportSvg).mockClear();
    const project = fixtureProject();
    project.engine = 'projected';

    await exportPdf(project, { scale: 1, mode: 'vector' });

    expect(renderBasemapCanvas).not.toHaveBeenCalled();
    expect(exportSvg).toHaveBeenCalledWith(expect.anything(), { includeBasemap: true, vectorData: true, plainEffects: true });
  });

  it('bakes only the non-vector data layers into the Mercator basemap raster', async () => {
    const { exportPdf } = await import('./pdf');
    const { renderBasemapCanvas } = await import('./raster');
    const { exportSvg, splitDataLayers } = await import('./svg');
    vi.mocked(renderBasemapCanvas).mockClear();
    vi.mocked(exportSvg).mockClear();
    vi.mocked(splitDataLayers).mockReturnValueOnce({ vector: [], raster: [] });
    const project = fixtureProject();

    await exportPdf(project, { scale: 1, mode: 'vector' });

    expect(splitDataLayers).toHaveBeenLastCalledWith(project, true, null);
    expect(renderBasemapCanvas).toHaveBeenCalledWith(project, 100, 100, []);
    expect(exportSvg).toHaveBeenCalledWith(expect.anything(), { includeBasemap: false, vectorData: true, plainEffects: true });
  });

  const presets = PAGE_PRESETS.filter((preset) => preset.key !== 'custom');
  it.each(presets)('gives $key its true physical page size in both modes', async (preset) => {
    const { exportPdf } = await import('./pdf');
    const project = fixtureProject();
    project.exportFrame = { width: preset.width, height: preset.height, preset: preset.key, ppi: preset.ppi };
    const [width, height] = PAGE_MM[preset.key as keyof typeof PAGE_MM];
    for (const mode of ['raster', 'vector'] as const) {
      const page = await mediaBoxMm((await exportPdf(project, { scale: 2, mode })).blob);
      expect(Math.abs(page.width - width)).toBeLessThan(0.5);
      expect(Math.abs(page.height - height)).toBeLessThan(0.5);
    }
  });

  it('scales the page with the resolution of a custom frame', async () => {
    const { exportPdf } = await import('./pdf');
    const project = fixtureProject();
    project.exportFrame = { width: 3000, height: 1500, preset: 'custom', ppi: 300 };
    const page = await mediaBoxMm((await exportPdf(project, { scale: 1, mode: 'raster' })).blob);
    expect(page.width).toBeCloseTo(254, 1);
    expect(page.height).toBeCloseTo(127, 1);
  });

  it('renders the vector basemap underlay at frame pixels, not page points', async () => {
    const { exportPdf } = await import('./pdf');
    const { renderBasemapCanvas } = await import('./raster');
    vi.mocked(renderBasemapCanvas).mockClear();
    const project = fixtureProject();
    project.exportFrame = { width: 1754, height: 1240, preset: 'a4-landscape', ppi: 150 };
    await exportPdf(project, { scale: 1, mode: 'vector' });
    expect(renderBasemapCanvas).toHaveBeenCalledWith(project, 1754, 1240, []);
  });

  it('refuses a page the PDF format cannot describe and an image no canvas can hold', async () => {
    const { exportPdf } = await import('./pdf');
    const project = fixtureProject();
    project.exportFrame = { width: 10_000, height: 1000, preset: 'custom', ppi: 40 };
    await expect(exportPdf(project, { scale: 1, mode: 'vector' })).rejects.toThrow(/200 inches/);
    project.exportFrame = { width: 10_000, height: 1000, preset: 'custom', ppi: 150 };
    await expect(exportPdf(project, { scale: 8, mode: 'raster' })).rejects.toThrow(/16384 px/);
  });

  it('rejects invalid export frame dimensions before touching either pipeline', async () => {
    const { exportPdf } = await import('./pdf');
    const project = fixtureProject();
    project.exportFrame.width = 0;
    await expect(exportPdf(project, { scale: 1, mode: 'vector' })).rejects.toThrow();
  });
});
