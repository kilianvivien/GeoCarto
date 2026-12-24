import type { CartoProject } from '@/project/cartoproj';
import {
  ExportError,
  assertOutputSize,
  effectiveExportSize,
  exportRaster,
  renderBasemapCanvas,
  type ExportResult,
} from './raster';
import { pdfPageProblem } from './limits';
import { framePageSizePt } from './pagePresets';
import { sizeProblemMessage } from './sizeMessages';
import { translate } from '@/i18n/useLocale';
import { useMapInstance } from '@/canvas/mapInstance';

export type PdfMode = 'raster' | 'vector';

export interface PdfExportOptions {
  /** Output pixel multiplier (matches the raster scale control). Ignored in `vector` mode. */
  scale: number;
  /**
   * `raster` places a flattened PNG on the page (today's Phase 2 behavior,
   * kept as the safe fallback). `vector` reuses the SVG exporter's output —
   * which already covers every annotation/furniture kind — and converts it
   * with svg2pdf.js, producing real vector paths and selectable text.
   */
  mode: PdfMode;
  /**
   * `vector` mode on a Mercator document: draw data layers as vector paths
   * instead of baking them into the basemap raster (defaults to true).
   * Projected-engine documents always get vector data.
   */
  vectorData?: boolean;
}

/**
 * Export a print-ready PDF. The page is measured in points (1/72 in) and has the
 * physical size the frame states through its `ppi`, regardless of mode or scale.
 */
export async function exportPdf(project: CartoProject, options: PdfExportOptions): Promise<ExportResult> {
  // Vector pages ignore the scale: their only raster is the 1× basemap underlay.
  const { width, height } = effectiveExportSize(project, options.mode === 'vector' ? 1 : options.scale);
  assertOutputSize(width, height);
  const pageProblem = pdfPageProblem(project);
  if (pageProblem) throw new ExportError(sizeProblemMessage(pageProblem));

  const { width: pageW, height: pageH } = framePageSizePt(project.exportFrame);
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: pageW >= pageH ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [pageW, pageH],
    compress: true,
  });

  if (options.mode === 'vector') {
    await renderVectorPdf(project, doc, pageW, pageH, options.vectorData ?? true);
  } else {
    // Reuse the raster pipeline (white background — PDF pages are opaque).
    const raster = await exportRaster(project, {
      format: 'png',
      scale: options.scale,
      background: 'white',
      quality: 1,
    });
    const pngDataUrl = await blobToDataUrl(raster.blob);
    doc.addImage(pngDataUrl, 'PNG', 0, 0, pageW, pageH, undefined, 'FAST');
  }

  const blob = doc.output('blob');
  const base = project.meta.name?.trim() || translate('common.untitled');
  return { blob, fileName: `${base.replace(/\.cartoproj$/, '')}.pdf`, width, height };
}

async function renderVectorPdf(
  project: CartoProject,
  doc: import('jspdf').jsPDF,
  pageW: number,
  pageH: number,
  vectorData: boolean,
): Promise<void> {
  const background = project.exportFrame.background ?? 'white';
  if (background !== 'transparent') {
    doc.setFillColor(background === 'white' ? '#ffffff' : background);
    doc.rect(0, 0, pageW, pageH, 'F');
  }

  const { exportSvg, splitDataLayers } = await import('./svg');

  // Mercator tiles have to remain a raster underlay, along with any data layer
  // the SVG exporter won't draw as paths. Projected documents have no tiles,
  // so the SVG exporter emits land + GeoJSON as real paths.
  if (project.engine !== 'projected') {
    const { raster } = splitDataLayers(project, vectorData, useMapInstance.getState().projection);
    const basemapCanvas = await renderBasemapCanvas(
      project,
      project.exportFrame.width,
      project.exportFrame.height,
      raster,
    );
    doc.addImage(basemapCanvas.toDataURL('image/png'), 'PNG', 0, 0, pageW, pageH, undefined, 'FAST');
  }
  const overlayProject: CartoProject = {
    ...project,
    exportFrame: { ...project.exportFrame, background: 'transparent' },
  };
  const svgResult = await exportSvg(overlayProject, { includeBasemap: project.engine === 'projected', vectorData, plainEffects: true });
  const svgString = await svgResult.blob.text();
  const parsed = new DOMParser().parseFromString(svgString, 'image/svg+xml');
  if (parsed.querySelector('parsererror')) {
    throw new ExportError(translate('errors.vectorPdfFailed', { message: 'Invalid SVG' }));
  }

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:0;height:0;overflow:hidden;pointer-events:none;';
  const svgElement = document.importNode(parsed.documentElement, true);
  host.appendChild(svgElement);
  document.body.appendChild(host);

  const { svg2pdf } = await import('svg2pdf.js');
  try {
    await svg2pdf(svgElement, doc, { x: 0, y: 0, width: pageW, height: pageH });
  } catch (error) {
    throw new ExportError(translate('errors.vectorPdfFailed', { message: (error as Error).message }));
  } finally {
    host.remove();
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new ExportError(translate('errors.encodePdfFailed')));
    reader.readAsDataURL(blob);
  });
}
