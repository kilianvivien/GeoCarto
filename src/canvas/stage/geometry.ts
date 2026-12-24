import type { Annotation } from '@/project/cartoproj';
import type { CanvasProjection } from '../canvasProjection';
import type { Rect } from '@/render/geometry';

export type Point = { x: number; y: number };

export function pointerGeo(projection: CanvasProjection | null, point: { x: number; y: number }) {
  if (!projection) return null;
  return projection.unproject(point);
}

export function snapToGrid(point: { x: number; y: number }, enabled: boolean, spacing: number) {
  if (!enabled) return point;
  return {
    x: Math.round(point.x / spacing) * spacing,
    y: Math.round(point.y / spacing) * spacing,
  };
}

export function normalizeDragPosition(
  annotation: Annotation,
  projection: CanvasProjection | null,
  position: { x: number; y: number },
) {
  if (annotation.anchorMode === 'map') {
    return { position, geoAnchor: pointerGeo(projection, position) };
  }
  return { position, geoAnchor: annotation.geoAnchor };
}

export function isLineLike(annotation: Annotation | undefined) {
  return annotation?.kind === 'line' || annotation?.kind === 'arrow' || annotation?.kind === 'measurement';
}

/** A box on the page, with the lines that smart guides align. */
export interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

export function boundsOf(rect: Rect, offset: Point = { x: 0, y: 0 }): Bounds {
  const left = rect.x + offset.x;
  const top = rect.y + offset.y;
  const right = left + rect.width;
  const bottom = top + rect.height;
  return { left, right, top, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 };
}

export function unionBounds(bounds: Bounds[]): Bounds | null {
  if (bounds.length === 0) return null;
  const left = Math.min(...bounds.map((item) => item.left));
  const right = Math.max(...bounds.map((item) => item.right));
  const top = Math.min(...bounds.map((item) => item.top));
  const bottom = Math.max(...bounds.map((item) => item.bottom));
  return { left, right, top, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 };
}

export function boundsIntersect(a: Bounds, b: Bounds) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}
