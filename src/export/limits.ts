import type { CartoProject } from '@/project/cartoproj';
import { framePageSizePt } from './pagePresets';

/**
 * What an export may ask of the browser. Beyond these a canvas silently comes
 * back blank or takes the tab down, so the export is refused with a reason
 * instead. The side is the WebGL/2D limit shared by current engines; the area
 * keeps one RGBA buffer under 512 MB (an A0 page at 300 ppi does not fit: that
 * is the desktop renderer planned for 0.6.0).
 */
export const MAX_EXPORT_SIDE = 16_384;
export const MAX_EXPORT_PIXELS = 128_000_000;
/** Page side limit of the PDF format itself, in points (200 inches). */
export const MAX_PDF_SIDE_PT = 14_400;

export const MIN_EXPORT_SCALE = 0.25;
export const MAX_EXPORT_SCALE = 8;
export const MIN_FRAME_PPI = 36;
export const MAX_FRAME_PPI = 1200;

export type ExportSizeProblem =
  | { code: 'invalid' }
  | { code: 'side'; limit: number }
  | { code: 'pixels'; limit: number }
  | { code: 'pdfPage'; limit: number };

/** Check an output size in pixels. Returns null when it can be rendered. */
export function outputSizeProblem(width: number, height: number): ExportSizeProblem | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return { code: 'invalid' };
  if (Math.max(width, height) > MAX_EXPORT_SIDE) return { code: 'side', limit: MAX_EXPORT_SIDE };
  if (width * height > MAX_EXPORT_PIXELS) return { code: 'pixels', limit: MAX_EXPORT_PIXELS };
  return null;
}

/** Check the physical page a project's frame describes against the PDF format. */
export function pdfPageProblem(project: CartoProject): ExportSizeProblem | null {
  const page = framePageSizePt(project.exportFrame);
  return Math.max(page.width, page.height) > MAX_PDF_SIDE_PT ? { code: 'pdfPage', limit: MAX_PDF_SIDE_PT } : null;
}
