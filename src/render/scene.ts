import type { BlendMode } from '@/project/cartoproj';
import { growRect, unionRects, type Geometry, type Rect } from './geometry';

/**
 * What to draw, with nothing left to decide: the scene builders turn a document
 * into these nodes, and the Canvas and SVG backends paint them. Coordinates are
 * editor pixels; an exporter scales the whole scene once, at its root.
 *
 * Opacity is handed down and applied to each mark, not to a group as a whole:
 * a halo shows through the half-transparent shape above it. Only a group with
 * `flatten` is painted as a single object.
 */
export type SceneNode = PathNode | TextNode | ImageNode | GroupNode | ClipNode;

export interface Stroke {
  color: string;
  width: number;
  dash?: number[];
  cap?: 'butt' | 'round';
  join?: 'miter' | 'round';
}

export interface Shadow {
  color: string;
  opacity: number;
  blur: number;
  /** Offsets follow the page, not the object: a rotated object keeps its light. */
  offsetX: number;
  offsetY: number;
}

/** A square tile repeated over a fill. */
export interface PatternFill {
  size: number;
  children: SceneNode[];
  /** Where a tile corner sits, and how tiles are turned and sized from there. */
  origin: { x: number; y: number };
  rotation: number;
  scale: number;
}

export interface PathNode {
  kind: 'path';
  geometry: Geometry;
  fill?: string | PatternFill;
  /** Applies to the fill alone, before `opacity`. */
  fillOpacity?: number;
  stroke?: Stroke;
  opacity?: number;
  shadow?: Shadow;
}

export interface TextNode {
  kind: 'text';
  /** Already wrapped and placed: `y` is the baseline, `x` the start or the middle. */
  lines: { x: number; y: number; text: string }[];
  align: 'left' | 'center';
  font: { family: string; size: number; bold: boolean };
  fill: string;
  /** Outline drawn beneath the letters, reaching `width` beyond them. */
  halo?: { color: string; width: number };
  opacity?: number;
  /** The area the text takes up, padding included. */
  box: Rect;
}

export interface ImageNode {
  kind: 'image';
  src: string;
  width: number;
  height: number;
  opacity?: number;
  shadow?: Shadow;
}

export interface GroupNode {
  kind: 'group';
  id?: string;
  x?: number;
  y?: number;
  /** Degrees, clockwise. */
  rotation?: number;
  scale?: number;
  opacity?: number;
  blendMode?: BlendMode;
  /** Paint the children as one object, so overlaps do not add up. */
  flatten?: boolean;
  /** Needs `flatten`. */
  shadow?: Shadow;
  /** Keep blend modes inside from reaching what lies beneath the group. */
  isolate?: boolean;
  children: SceneNode[];
}

export interface ClipNode {
  kind: 'clip';
  id?: string;
  geometry: Geometry;
  children: SceneNode[];
}

export interface Scene {
  width: number;
  height: number;
  /** `null` leaves the page transparent. */
  background: string | null;
  nodes: SceneNode[];
}

/** Everything a node may paint, shadow excluded, in its parent's coordinates. */
export function inkBounds(node: SceneNode): Rect {
  switch (node.kind) {
    case 'path':
      // Twice the width leaves room for the tips of mitred corners.
      return growRect(node.geometry.bounds, (node.stroke?.width ?? 0) * 2);
    case 'text':
      // Slanted and tall letters reach out of the box.
      return growRect(node.box, node.font.size / 2 + (node.halo?.width ?? 0));
    case 'image':
      return { x: 0, y: 0, width: node.width, height: node.height };
    case 'clip':
      return node.geometry.bounds;
    case 'group': {
      const inner = unionRects(node.children.map(inkBounds));
      const angle = ((node.rotation ?? 0) * Math.PI) / 180;
      const [cos, sin] = [Math.cos(angle) * (node.scale ?? 1), Math.sin(angle) * (node.scale ?? 1)];
      const corners = [
        [inner.x, inner.y],
        [inner.x + inner.width, inner.y],
        [inner.x, inner.y + inner.height],
        [inner.x + inner.width, inner.y + inner.height],
      ].map(([x, y]) => ({ x: (node.x ?? 0) + x * cos - y * sin, y: (node.y ?? 0) + x * sin + y * cos, width: 0, height: 0 }));
      return unionRects(corners);
    }
  }
}

/**
 * Whether a node has to be painted as one object before it reaches the page,
 * because its shadow or transparency applies to fill and stroke together.
 */
export function needsFlattening(node: PathNode | GroupNode, opacity: number): boolean {
  if (node.kind === 'group') return node.flatten === true && (opacity < 1 || node.shadow !== undefined);
  return node.fill !== undefined && node.stroke !== undefined && (opacity < 1 || node.shadow !== undefined);
}
