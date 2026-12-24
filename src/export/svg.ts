import type { CartoProject, GeoJsonLayer } from '@/project/cartoproj';
import type { CanvasProjection } from '@/canvas/canvasProjection';
import { useMapInstance } from '@/canvas/mapInstance';
import { translate } from '@/i18n/useLocale';
import { nodePicture } from '@/render/canvasBackend';
import type { SceneNode } from '@/render/scene';
import { sceneToSvg } from '@/render/svgBackend';
import { annotationsNode, currentPageView, mapDataNodes, preparePictures, projectedNodes } from './pageScene';
import { ExportError, assertOutputSize, renderBasemapCanvas, type ExportResult } from './raster';

export interface SvgExportOptions {
  /** Embed the basemap (and imported data) as a raster `<image>` beneath the vectors. */
  includeBasemap: boolean;
  /**
   * Mercator engine: draw data layers as vector paths above the basemap raster
   * instead of baking them into it. Heatmaps always stay in the raster.
   * (Projected-engine documents emit vector data regardless.)
   */
  vectorData?: boolean;
  /** Use pictures for what the PDF converter cannot do: shadows and see-through objects. */
  plainEffects?: boolean;
}

/**
 * Split a document's data layers into those the vector exporters draw as paths
 * and those that stay baked into the basemap raster. Only the Mercator engine
 * needs the split; it requires the live map's projection to place vertices.
 * Static-image basemaps hide the map (and its data layers) entirely, in the
 * editor as in raster export, so nothing is vectorized there.
 */
export function splitDataLayers(
  project: CartoProject,
  vectorData: boolean,
  projection: CanvasProjection | null,
): { vector: GeoJsonLayer[]; raster: GeoJsonLayer[] } {
  const canVectorize =
    vectorData &&
    project.engine !== 'projected' &&
    project.basemap.kind !== 'static' &&
    projection?.kind === 'mercator';
  const vector = canVectorize
    ? project.layers.filter((layer) => layer.visible && layer.renderStrategy !== 'heatmap')
    : [];
  return { vector, raster: project.layers.filter((layer) => !vector.includes(layer)) };
}

/**
 * Write the project as SVG. The basemap is embedded as a raster `<image>`; data
 * layers are baked into it or, with `vectorData`, drawn above it as paths.
 * Annotations, text, and map furniture stay editable vector objects.
 */
export async function exportSvg(project: CartoProject, options: SvgExportOptions): Promise<ExportResult> {
  const { width, height, background } = project.exportFrame;
  assertOutputSize(width, height);
  const view = currentPageView(project);
  if (!view) throw new ExportError(translate('errors.mapNotReady'));
  const scale = width / view.width;

  const layers = splitDataLayers(project, options.vectorData ?? false, useMapInstance.getState().projection);
  const page: SceneNode[] = [];
  if (options.includeBasemap) {
    if (project.engine === 'projected') {
      page.push(...(await projectedNodes(project, view, scale)));
    } else {
      const canvas = await renderBasemapCanvas(project, width, height, layers.raster);
      page.push({ kind: 'image', src: canvas.toDataURL('image/png'), width: view.width, height: view.height });
    }
  }
  page.push(...mapDataNodes(layers.vector, view), annotationsNode(project.annotations, view));

  const release = options.plainEffects ? await preparePictures(project.annotations) : () => {};
  let svg: string;
  try {
    svg = sceneToSvg(
      {
        width,
        height,
        background: background === 'transparent' ? null : !background || background === 'white' ? '#ffffff' : background,
        // One scale for both axes: the page may be shorter than the editor's canvas.
        nodes: [{ kind: 'group', scale, children: page }],
      },
      // Shadows are soft, so they need fewer pixels per page unit than edges.
      options.plainEffects
        ? { picture: (node, part, turn, enlarged) => nodePicture(node, part, turn, enlarged * (part === 'shadow' ? 2 : 4)) }
        : {},
    );
  } finally {
    release();
  }

  const base = project.meta.name?.trim() || translate('common.untitled');
  return {
    blob: new Blob([svg], { type: 'image/svg+xml' }),
    fileName: `${base.replace(/\.cartoproj$/, '')}.svg`,
    width,
    height,
  };
}
