import { geoPath, geoTransform, type GeoPath, type GeoPermissibleObjects, type GeoProjection } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry as GeoGeometry } from 'geojson';
import type { FeatureFillStyle, GeoJsonLayer } from '@/project/cartoproj';
import type { CanvasProjection } from '@/canvas/canvasProjection';
import { FEATURE_FILL_PROPERTY } from '@/layers/geojsonFeatureStyle';
import {
  computeProportionalDomain,
  resolveCircleRadius,
  resolveFillColor,
  resolveLineColor,
  resolvePointColor,
} from '@/style/dataStyleEvaluate';
import { LABEL_FONT_FAMILY, LABEL_HALO_COLOR, LABEL_HALO_RATIO, LABEL_LINE_HEIGHT, layerLabels } from '@/style/labels';
import type { Geometry, PathSink } from './geometry';
import { hatchTile } from './hatchTile';
import type { GroupNode, PatternFill, SceneNode } from './scene';
import { centeredText } from './textLayout';

/** Turns geographic shapes into outlines on the page. */
export interface LayerProjection {
  outline(object: GeoPermissibleObjects, pointRadius?: number): Geometry;
  point(lngLat: [number, number]): { x: number; y: number } | null;
}

/** Where hatches start, so that they line up with the ones the map draws. */
export type HatchAnchor = Pick<PatternFill, 'origin' | 'rotation' | 'scale'>;

export const PAGE_ANCHOR: HatchAnchor = { origin: { x: 0, y: 0 }, rotation: 0, scale: 1 };

function outlines(path: GeoPath): LayerProjection['outline'] {
  return (object, pointRadius = 0) => {
    let data: string | undefined;
    return {
      get d() {
        return (data ??= path.context(null).pointRadius(pointRadius)(object) ?? '');
      },
      // Data shapes are never painted aside, the only use of their box.
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      trace: (sink: PathSink) => void path.context(sink as CanvasRenderingContext2D).pointRadius(pointRadius)(object),
    };
  };
}

export function d3LayerProjection(projection: GeoProjection): LayerProjection {
  return {
    outline: outlines(geoPath(projection)),
    point: (lngLat) => {
      const point = projection(lngLat);
      return point && { x: point[0], y: point[1] };
    },
  };
}

/** Vertices go through the live map, so its bearing and pitch are honored. */
export function mapLayerProjection(projection: CanvasProjection): LayerProjection {
  const transform = geoTransform({
    point(lng, lat) {
      const point = projection.project([lng, lat]);
      if (point) this.stream.point(point.x, point.y);
    },
  });
  return { outline: outlines(geoPath(transform)), point: (lngLat) => projection.project(lngLat) };
}

/**
 * MapLibre lays patterns out from the north-west corner of the world, at the
 * last whole zoom level, and stretches them until the next one.
 */
export function mapHatchAnchor(projection: CanvasProjection, zoom: number, bearing: number): HatchAnchor {
  const corner = projection.project([-180, 85.0511287798066]);
  if (!corner || !Number.isFinite(zoom)) return PAGE_ANCHOR;
  return { origin: corner, rotation: -bearing, scale: 2 ** (zoom - Math.floor(zoom)) };
}

/** The same tiling, counted from the corner nearest the page: smaller numbers, no rounding. */
function patternFill(tile: { size: number; children: SceneNode[] }, anchor: HatchAnchor): PatternFill {
  const angle = (anchor.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const step = tile.size * anchor.scale;
  const { x, y } = anchor.origin;
  const across = Math.floor((-x * cos - y * sin) / step) * step;
  const down = Math.floor((x * sin - y * cos) / step) * step;
  return { ...tile, ...anchor, origin: { x: x + across * cos - down * sin, y: y + across * sin + down * cos } };
}

function layerNodes(layer: GeoJsonLayer, projection: LayerProjection, anchor: HatchAnchor): SceneNode[] {
  const { style } = layer;
  const domain = computeProportionalDomain(layer);
  const patterns = new Map<string, PatternFill | null>();
  const pattern = ({ fillColor, fillPattern, hatchColor, hatchSpacing }: FeatureFillStyle): PatternFill | null => {
    const key = [fillColor, fillPattern, hatchColor, hatchSpacing].join('|');
    let fill = patterns.get(key);
    if (fill === undefined) {
      const tile = hatchTile({ fillColor, fillPattern, hatchColor, hatchSpacing });
      patterns.set(key, (fill = tile && patternFill(tile, anchor)));
    }
    return fill;
  };
  // Classes and categories are told apart by color, which hatches would blur.
  const colorsByData = style.dataStyle?.kind === 'choropleth' || style.dataStyle?.kind === 'categorical';
  const layerPattern = colorsByData ? null : pattern(style);

  const nodes: SceneNode[] = [];
  for (const feature of layer.data.features as Feature[]) {
    const type = feature.geometry?.type;
    if (!type) continue;
    const object = feature as GeoPermissibleObjects;
    if (type === 'Point' || type === 'MultiPoint') {
      const radius = style.showPoints ? resolveCircleRadius(feature, layer, domain) : 0;
      if (radius <= 0) continue;
      nodes.push({
        kind: 'path',
        geometry: projection.outline(object, radius),
        fill: resolvePointColor(feature, layer),
        stroke: { color: '#ffffff', width: 1.5 },
      });
      continue;
    }
    const geometry = projection.outline(object);
    const stroke = { color: resolveLineColor(feature, layer), width: style.strokeWidth };
    if (type !== 'Polygon' && type !== 'MultiPolygon') {
      nodes.push({ kind: 'path', geometry, stroke });
      continue;
    }
    const { fillOpacity } = style;
    const fill = layerPattern ?? resolveFillColor(feature, layer);
    const key = feature.properties?.[FEATURE_FILL_PROPERTY];
    const ownStyle: FeatureFillStyle | undefined =
      typeof key !== 'string'
        ? undefined
        : (style.featureFillStyles?.[key] ??
          (style.featureFillColors?.[key] ? { ...style, fillColor: style.featureFillColors[key] } : undefined));
    const ownPattern = ownStyle && !colorsByData ? pattern(ownStyle) : null;
    // The map draws a feature's own hatch above the fill it would have had.
    if (ownPattern) nodes.push({ kind: 'path', geometry, fill, fillOpacity });
    nodes.push({ kind: 'path', geometry, fill: ownPattern ?? fill, fillOpacity, stroke });
  }
  return nodes;
}

/**
 * Every label of a layer, even those the map hides to avoid overlaps: tidying
 * them by hand in a vector editor is the point of the export.
 */
function labelNodes(layer: GeoJsonLayer, projection: LayerProjection): SceneNode[] {
  const style = layer.style.labels;
  if (!style) return [];
  const font = { family: LABEL_FONT_FAMILY, size: style.size, bold: false };
  const halo = style.halo ? { color: LABEL_HALO_COLOR, width: style.size * LABEL_HALO_RATIO } : undefined;
  return layerLabels(layer).flatMap((label) => {
    const point = projection.point(label.position);
    if (!point) return [];
    // Centered on lines and polygons, hung below the symbol of a point.
    const height = label.lines.length * style.size * LABEL_LINE_HEIGHT;
    const top = label.offset > 0 ? point.y + label.offset : point.y - height / 2;
    return [centeredText(label.lines, font, style.color, { x: point.x, top, lineHeight: LABEL_LINE_HEIGHT }, halo)];
  });
}

/** Data layers in named groups, then all labels, which no fill may cover. */
export function dataLayerNodes(layers: GeoJsonLayer[], projection: LayerProjection, anchor: HatchAnchor): SceneNode[] {
  const drawn = layers.filter((layer) => layer.visible && layer.renderStrategy !== 'heatmap');
  const name = (prefix: string, layer: GeoJsonLayer, index: number) => {
    const slug = layer.name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    return `${prefix}-${index + 1}${slug ? `-${slug}` : ''}`;
  };
  const groups = (prefix: string, build: (layer: GeoJsonLayer) => SceneNode[]): GroupNode[] =>
    drawn.flatMap((layer, index) => {
      const children = build(layer);
      return children.length ? [{ kind: 'group' as const, id: name(prefix, layer, index), children }] : [];
    });
  const labels = groups('labels', (layer) => labelNodes(layer, projection));
  return [
    ...groups('data', (layer) => layerNodes(layer, projection, anchor)),
    ...(labels.length ? [{ kind: 'group' as const, id: 'data-labels', children: labels }] : []),
  ];
}

export interface Outlines {
  land: FeatureCollection<GeoGeometry> | null;
  countries: FeatureCollection<GeoGeometry> | null;
}

/** A projected page, which has no tiles: land and borders, then the data layers. */
export function projectedPageNodes(d3Projection: GeoProjection, { land, countries }: Outlines, layers: GeoJsonLayer[]): SceneNode[] {
  const projection = d3LayerProjection(d3Projection);
  const nodes: SceneNode[] = [];
  if (land) {
    nodes.push({
      kind: 'path',
      geometry: projection.outline(land as GeoPermissibleObjects),
      fill: '#e8e6e1',
      stroke: { color: '#b8b4ac', width: 0.75 },
    });
  }
  if (countries) {
    nodes.push({
      kind: 'path',
      geometry: projection.outline(countries as GeoPermissibleObjects),
      stroke: { color: '#68655e', width: 0.5625 },
      opacity: 0.55,
    });
  }
  return [...nodes, ...dataLayerNodes(layers, projection, PAGE_ANCHOR)];
}
