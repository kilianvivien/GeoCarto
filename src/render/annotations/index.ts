import type { Annotation } from '@/project/cartoproj';
import type { CanvasProjection } from '@/canvas/canvasProjection';
import { rectangle, unionRects, type Geometry, type Rect } from '../geometry';
import type { GroupNode, SceneNode } from '../scene';
import * as furniture from './furniture';
import * as lines from './lines';
import * as pin from './pin';
import * as shapes from './shapes';
import type { AnnotationBuilder, AnnotationContext, AnnotationOf } from './types';

export type { AnnotationContext } from './types';

/** How each kind is drawn, in the editor and in every export. */
const BUILDERS: { [K in Annotation['kind']]: AnnotationBuilder<AnnotationOf<K>> } = {
  text: furniture.buildText,
  rectangle: shapes.buildRectangle,
  ellipse: shapes.buildEllipse,
  polygon: shapes.buildPolygon,
  image: shapes.buildImage,
  line: lines.buildLine,
  arrow: lines.buildArrow,
  measurement: lines.buildMeasurement,
  pin: pin.buildPin,
  comment: pin.buildComment,
  legend: furniture.buildLegend,
  titleblock: furniture.buildTitleBlock,
  sourcecredit: furniture.buildSourceCredit,
  scalebar: furniture.buildScaleBar,
  northarrow: furniture.buildNorthArrow,
  graticule: furniture.buildGraticule,
};

/** Kinds whose drawing, and not just whose position, follows the map. */
export function followsMap(kind: Annotation['kind']): boolean {
  return kind === 'scalebar' || kind === 'northarrow' || kind === 'graticule';
}

/** Where an annotation sits, in editor pixels. */
export function annotationOrigin(annotation: Annotation, projection: CanvasProjection | null): { x: number; y: number } {
  const anchored = annotation.anchorMode === 'map' && annotation.geoAnchor ? projection?.project(annotation.geoAnchor) : null;
  return anchored ?? annotation.position;
}

/** An area that reacts to the pointer; `strokeWidth` widens it along its outline. */
export interface HitArea {
  geometry: Geometry;
  strokeWidth: number;
  filled: boolean;
}

export interface AnnotationScene {
  nodes: SceneNode[];
  hit: HitArea[];
  /** Around the hit areas: the box the selection handles hold on to. */
  grip: Rect;
  /** Around what is drawn: the box other objects line up with. */
  bounds: Rect;
}

function drawnAreas(node: SceneNode): HitArea[] {
  switch (node.kind) {
    case 'path':
      return [{ geometry: node.geometry, strokeWidth: node.stroke?.width ?? 0, filled: node.fill !== undefined }];
    case 'text':
      return [{ geometry: rectangle(node.box.x, node.box.y, node.box.width, node.box.height), strokeWidth: 0, filled: true }];
    case 'image':
      return [{ geometry: rectangle(0, 0, node.width, node.height), strokeWidth: 0, filled: true }];
    case 'clip':
      return [];
    case 'group':
      // Only the north arrow nests its marks, and a click beside a turned one hardly matters.
      return node.children.flatMap(drawnAreas).map(({ geometry, ...area }) => {
        const { x, y, width, height } = geometry.bounds;
        return { ...area, filled: true, geometry: rectangle((node.x ?? 0) + x, (node.y ?? 0) + y, width, height) };
      });
  }
}

/** An annotation in its own coordinates: before its position, rotation, and opacity. */
export function buildAnnotation(annotation: Annotation, context: AnnotationContext): AnnotationScene {
  const build = BUILDERS[annotation.kind] as AnnotationBuilder<Annotation>;
  const drawing = build(annotation, context);
  const drawn = drawing.nodes.flatMap(drawnAreas);
  const hit = drawing.hit?.map((geometry) => ({ geometry, strokeWidth: 0, filled: true })) ?? drawn;
  const box = (areas: HitArea[]) => unionRects(areas.map((area) => area.geometry.bounds));
  const bounds = box(drawn);
  return { nodes: drawing.nodes, hit, grip: hit.length ? box(hit) : bounds, bounds };
}

/** The group that places an annotation's nodes on the page. */
export function placeAnnotation(annotation: Annotation, nodes: SceneNode[], origin: { x: number; y: number }): GroupNode {
  return {
    kind: 'group',
    id: annotation.id,
    x: origin.x,
    y: origin.y,
    rotation: annotation.rotation,
    opacity: annotation.opacity,
    blendMode: annotation.style.blendMode,
    children: nodes,
  };
}
