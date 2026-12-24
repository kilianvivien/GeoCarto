import * as maplibregl from 'maplibre-gl';
import '@/basemap/maplibreWorker';
import { basename, isTauri } from '@/app/platform';
import { translate } from '@/i18n/useLocale';
import { buildBasemapStyle } from '@/basemap/basemapStyle';
import { syncLayersToMap } from '@/canvas/syncLayers';
import { useMapInstance } from '@/canvas/mapInstance';
import type { CartoProject, GeoJsonLayer, PageBackground } from '@/project/cartoproj';
import { outputSizeProblem } from './limits';
import { sizeProblemMessage } from './sizeMessages';
import { drawNode } from '@/render/canvasBackend';
import type { SceneNode } from '@/render/scene';
import { annotationsNode, currentPageView, preparePictures, projectedNodes } from './pageScene';

export type ExportFormat = 'png' | 'jpeg';
export type ExportBackground = PageBackground;

export interface ExportOptions {
  format: ExportFormat;
  /** Output pixel multiplier on top of project.exportFrame dimensions. */
  scale: number;
  background: ExportBackground;
  /** JPEG quality in [0, 1]. Ignored for PNG. */
  quality: number;
}

export class ExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportError';
  }
}

/** Refuse an output size no browser can render, before anything is allocated. */
export function assertOutputSize(width: number, height: number): void {
  const problem = outputSizeProblem(width, height);
  if (problem) throw new ExportError(sizeProblemMessage(problem));
}

/**
 * Some devices (iPads above all) allow far smaller canvases than the shared
 * limit and hand back a blank one without an error. Drawing one pixel in the
 * far corner and reading it back is the only dependable way to tell.
 */
function assertCanvasUsable(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(width - 1, height - 1, 1, 1);
  const drawn = ctx.getImageData(width - 1, height - 1, 1, 1).data[3] === 255;
  ctx.clearRect(width - 1, height - 1, 1, 1);
  if (!drawn) throw new ExportError(translate('errors.exportTooLargeForDevice'));
}

function fillBackground(ctx: CanvasRenderingContext2D, width: number, height: number, background: ExportBackground): void {
  if (background === 'transparent') return;
  ctx.fillStyle = background === 'white' ? '#ffffff' : background;
  ctx.fillRect(0, 0, width, height);
}

async function renderMapCanvas(
  project: CartoProject,
  outW: number,
  outH: number,
  layers: GeoJsonLayer[] = project.layers,
): Promise<HTMLCanvasElement> {
  const liveMap = useMapInstance.getState().map;
  if (!liveMap) throw new ExportError(translate('errors.mapNotReady'));
  const liveContainer = liveMap.getContainer();
  const liveW = liveContainer.clientWidth;
  const liveH = liveContainer.clientHeight;
  if (liveW === 0 || liveH === 0) throw new ExportError(translate('errors.mapNoSize'));

  const renderW = liveW;
  const renderH = liveH;
  const pixelRatio = Math.max(1, Math.min(4, outW / renderW, outH / renderH));

  const offscreen = document.createElement('div');
  offscreen.style.cssText = `position:fixed;left:-99999px;top:0;width:${renderW}px;height:${renderH}px;pointer-events:none;`;
  document.body.appendChild(offscreen);

  try {
    const map = new maplibregl.Map({
      container: offscreen,
      style: buildBasemapStyle(project.basemap),
      center: project.viewport.center,
      zoom: project.viewport.zoom,
      bearing: project.viewport.bearing,
      pitch: project.viewport.pitch,
      pixelRatio,
      interactive: false,
      attributionControl: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      fadeDuration: 0,
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (e: maplibregl.ErrorEvent) =>
        reject(new ExportError(e.error?.message ?? translate('errors.basemapFailed')));
      map.once('error', onError);
      map.once('load', () => {
        map.off('error', onError);
        resolve();
      });
    });

    syncLayersToMap(map, layers);

    // deck.gl heatmap layers render into the same WebGL context, so they're
    // captured by getCanvas() below. Lazy-import keeps deck out of this chunk.
    const { attachHeatmapOverlay } = await import('@/layers/deckHeatmap');
    await attachHeatmapOverlay(map, layers);

    // The map may have gone idle during the awaits above, and stays silent once
    // it has: ask for one more frame so there is always an `idle` to wait for.
    const idle = new Promise<void>((resolve) => map.once('idle', () => resolve()));
    map.triggerRepaint();
    await idle;

    const sourceCanvas = map.getCanvas();
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    if (!ctx) throw new ExportError(translate('errors.no2dContext'));
    ctx.drawImage(sourceCanvas, 0, 0, outW, outH);

    map.remove();
    return out;
  } finally {
    offscreen.remove();
  }
}

async function renderStaticBasemapCanvas(
  project: CartoProject,
  outW: number,
  outH: number,
): Promise<HTMLCanvasElement> {
  if (project.basemap.kind !== 'static') throw new ExportError(translate('errors.notStaticBasemap'));
  if (project.basemap.mediaType !== 'image') {
    throw new ExportError(translate('errors.pdfBasemapUnsupported'));
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new ExportError(translate('errors.staticImageLoad')));
    img.src = (project.basemap as { dataUrl: string }).dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ExportError(translate('errors.no2dContext'));
  // Fit the image into the output canvas preserving aspect (contain).
  const imgAspect = img.naturalWidth / img.naturalHeight;
  const outAspect = outW / outH;
  let drawW = outW;
  let drawH = outH;
  if (imgAspect > outAspect) {
    drawH = outW / imgAspect;
  } else {
    drawW = outH * imgAspect;
  }
  ctx.drawImage(img, (outW - drawW) / 2, (outH - drawH) / 2, drawW, drawH);
  return canvas;
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
}

/**
 * Render just the basemap (with imported GeoJSON baked in via the offscreen map,
 * or the fitted static image) to a canvas at the requested size. The vector
 * exporters place it beneath their paths. Projected pages have no basemap to
 * render: they are drawn from the scene in `pageScene.ts`.
 * `layers` narrows which data layers get baked in — the vector exporters pass
 * only the ones they cannot draw as paths (Mercator engine only).
 */
export async function renderBasemapCanvas(
  project: CartoProject,
  outW: number,
  outH: number,
  layers: GeoJsonLayer[] = project.layers,
): Promise<HTMLCanvasElement> {
  assertOutputSize(outW, outH);
  if (project.basemap.kind === 'static') return renderStaticBasemapCanvas(project, outW, outH);
  return renderMapCanvas(project, outW, outH, layers);
}

export function effectiveExportSize(project: CartoProject, scale: number): { width: number; height: number } {
  return {
    width: Math.round(project.exportFrame.width * scale),
    height: Math.round(project.exportFrame.height * scale),
  };
}

function fileNameFor(project: CartoProject, format: ExportFormat): string {
  const ext = format === 'png' ? 'png' : 'jpg';
  const base = project.meta.name?.trim() || translate('common.untitled');
  return `${base.replace(/\.cartoproj$/, '')}.${ext}`;
}

/**
 * Render the export frame to a PNG/JPEG blob at the requested scale, compositing
 * the basemap, GeoJSON layers, and annotations.
 */
export async function exportRaster(project: CartoProject, options: ExportOptions): Promise<ExportResult> {
  const { width: outW, height: outH } = effectiveExportSize(project, options.scale);
  assertOutputSize(outW, outH);

  const target = document.createElement('canvas');
  target.width = outW;
  target.height = outH;
  const ctx = target.getContext('2d');
  if (!ctx) throw new ExportError(translate('errors.no2dContext'));
  assertCanvasUsable(ctx, outW, outH);

  fillBackground(ctx, outW, outH, options.format === 'jpeg' ? 'white' : options.background);

  const view = currentPageView(project);
  if (!view) throw new ExportError(translate('errors.mapNotReady'));
  const scale = outW / view.width;
  const draw = (context: CanvasRenderingContext2D, nodes: SceneNode[]) =>
    drawNode(context, { kind: 'group', scale, children: nodes });

  if (project.engine === 'projected') draw(ctx, await projectedNodes(project, view, scale));
  else ctx.drawImage(await renderBasemapCanvas(project, outW, outH), 0, 0);

  const annotations = annotationsNode(project.annotations, view);
  const release = await preparePictures(project.annotations);
  try {
    // Blend modes mix annotations with each other, not with the map, as in the
    // editor. That takes a canvas of their own, which others can do without.
    const layer = annotations.isolate ? document.createElement('canvas') : target;
    if (layer !== target) {
      layer.width = outW;
      layer.height = outH;
    }
    const layerContext = layer.getContext('2d');
    if (!layerContext) throw new ExportError(translate('errors.no2dContext'));
    draw(layerContext, [annotations]);
    if (layer !== target) ctx.drawImage(layer, 0, 0);
  } finally {
    release();
  }

  const mime = options.format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((resolve) =>
    target.toBlob(resolve, mime, options.format === 'jpeg' ? options.quality : undefined),
  );
  if (!blob) throw new ExportError(translate('errors.encodeFailed'));

  return { blob, fileName: fileNameFor(project, options.format), width: outW, height: outH };
}

/** Last extension of a filename, lowercased and without the dot (for dialog filters). */
function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/**
 * Persist an exported artifact. In the browser this triggers an anchor download
 * (always "succeeds"). Under the Tauri desktop shell — where anchor downloads
 * are unreliable in WKWebView — it opens a native save dialog and writes the
 * bytes to disk. Returns `false` when the user cancels the desktop save dialog
 * (nothing written) and `true` once the file is saved / the download is started,
 * so callers can suppress the success toast on cancellation.
 */
export async function downloadBlob(blob: Blob, fileName: string): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const ext = extensionOf(fileName);
    const path = await save({
      defaultPath: fileName,
      filters: ext ? [{ name: basename(fileName), extensions: [ext] }] : undefined,
    });
    if (!path) return false; // User cancelled the save dialog.
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return true;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
