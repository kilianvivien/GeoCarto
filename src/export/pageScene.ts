import type { Annotation, CartoProject, GeoJsonLayer } from '@/project/cartoproj';
import { loadNaturalEarthCountries, loadNaturalEarthLand } from '@/basemap/naturalEarthOutlines';
import type { CanvasProjection } from '@/canvas/canvasProjection';
import { useMapInstance } from '@/canvas/mapInstance';
import { fitProjectionConfig } from '@/projection/fitToFrame';
import { buildD3Projection } from '@/projection/projections';
import { annotationOrigin, buildAnnotation, placeAnnotation, type AnnotationContext } from '@/render/annotations';
import { dataLayerNodes, mapHatchAnchor, mapLayerProjection, projectedPageNodes } from '@/render/dataLayers';
import { rectangle } from '@/render/geometry';
import { holdImage } from '@/render/images';
import type { GroupNode, SceneNode } from '@/render/scene';
import { metersPerPixel } from '@/style/furniture';

/** The page as the editor shows it, which every export enlarges to its own size. */
export interface PageView {
  projection: CanvasProjection | null;
  /** Editor pixels across the page. */
  width: number;
  height: number;
  metersPerPixel: number | null;
  zoom: number;
  bearing: number;
}

/** `null` while neither a map nor a projected page is on screen. */
export function currentPageView(project: CartoProject): PageView | null {
  const { map, projection, containerSize } = useMapInstance.getState();
  const width = map?.getContainer().clientWidth || containerSize?.width;
  if (!width && project.basemap.kind !== 'static') return null;
  const { exportFrame: frame } = project;
  return {
    projection,
    width: width || frame.width,
    height: ((width || frame.width) * frame.height) / frame.width,
    metersPerPixel: map ? metersPerPixel(map) : null,
    zoom: map?.getZoom() ?? 0,
    bearing: map?.getBearing() ?? 0,
  };
}

/** Annotations in document order, on a layer of their own as in the editor. */
export function annotationsNode(annotations: Annotation[], view: PageView): GroupNode {
  const context: AnnotationContext = { ...view, target: 'export' };
  const children = annotations.flatMap((annotation): SceneNode[] => {
    if (!annotation.visible) return [];
    const { nodes } = buildAnnotation(annotation, context);
    return nodes.length ? [placeAnnotation(annotation, nodes, annotationOrigin(annotation, view.projection))] : [];
  });
  return { kind: 'group', isolate: annotations.some((annotation) => annotation.style.blendMode !== 'normal'), children };
}

/** Decode the pictures a canvas is about to paint. Call the result when done. */
export async function preparePictures(annotations: Annotation[]): Promise<() => void> {
  const held = annotations.flatMap((annotation) =>
    annotation.visible && annotation.kind === 'image' && annotation.src ? [holdImage(annotation.src)] : [],
  );
  await Promise.all(held.map((picture) => picture.ready));
  return () => held.forEach((picture) => picture.release());
}

/** Land, borders, and data layers of a projected page, smooth when enlarged `scale` times. */
export async function projectedNodes(project: CartoProject, view: PageView, scale: number): Promise<SceneNode[]> {
  if (!project.projection) return [];
  const projection = buildD3Projection(fitProjectionConfig(project.projection, project.exportFrame.width, view.width));
  // D3 bends lines to within this many pixels, before the page is enlarged.
  projection.precision(Math.SQRT1_2 / Math.max(1, scale));
  const [land, countries] = await Promise.all([loadNaturalEarthLand(), loadNaturalEarthCountries()]);
  return projectedPageNodes(projection, { land, countries }, project.layers);
}

/** Data layers of a web map as vectors, cut at the page: features routinely reach past it. */
export function mapDataNodes(layers: GeoJsonLayer[], view: PageView): SceneNode[] {
  if (!view.projection || layers.length === 0) return [];
  const anchor = mapHatchAnchor(view.projection, view.zoom, view.bearing);
  const children = dataLayerNodes(layers, mapLayerProjection(view.projection), anchor);
  return children.length ? [{ kind: 'clip', id: 'data-layers', geometry: rectangle(0, 0, view.width, view.height), children }] : [];
}
