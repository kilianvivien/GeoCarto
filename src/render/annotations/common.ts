import type { AnnotationStyle, LegendFillStyle, StrokePattern } from '@/project/cartoproj';
import { hatchLines, strokeDash } from '@/style/annotationPatterns';
import { polyline, segments, type Geometry } from '../geometry';
import type { ClipNode, GroupNode, SceneNode, Shadow, Stroke, TextNode } from '../scene';

export function styleShadow(style: AnnotationStyle): Shadow | undefined {
  if (style.shadowBlur <= 0 && style.shadowOffsetX === 0 && style.shadowOffsetY === 0) return undefined;
  return {
    color: style.shadowColor,
    opacity: 0.65,
    blur: style.shadowBlur,
    offsetX: style.shadowOffsetX,
    offsetY: style.shadowOffsetY,
  };
}

export function styleStroke(style: AnnotationStyle, extra: Partial<Stroke> = {}): Stroke {
  return { color: style.strokeColor, width: style.strokeWidth, dash: strokeDash(style), ...extra };
}

/** The stroke a halo adds around a line or an outline that is `width` thick. */
export function haloStroke(style: AnnotationStyle, width = style.strokeWidth, extra: Partial<Stroke> = {}): Stroke {
  return { color: style.haloColor, width: width + style.haloWidth * 2, ...extra };
}

export function styleFont(style: AnnotationStyle, options: { size?: number; bold?: boolean } = {}): TextNode['font'] {
  return { family: style.fontFamily, size: options.size ?? style.textSize, bold: options.bold ?? false };
}

/** Hatch marks over a shape, cut at its outline. */
export function hatch(fill: LegendFillStyle, outline: Geometry): SceneNode[] {
  if (fill.fillPattern === 'none') return [];
  const { x, y } = outline.bounds;
  const width = Math.max(1, outline.bounds.width);
  const height = Math.max(1, outline.bounds.height);
  const lines = hatchLines(width, height, fill.fillPattern, fill.hatchSpacing);
  if (lines.length === 0) return [];
  const clip: ClipNode = {
    kind: 'clip',
    geometry: outline,
    children: [
      {
        kind: 'path',
        geometry: segments(lines.map(({ points: [x1, y1, x2, y2] }) => [x + x1, y + y1, x + x2, y + y2])),
        stroke: { color: fill.hatchColor, width: 1.25, cap: fill.fillPattern === 'dots' ? 'round' : 'butt' },
      },
    ],
  };
  return [clip];
}

export interface ArrowOptions {
  line: Geometry;
  /** Where the arrow ends, and the point it comes from. */
  tip: [number, number];
  from: [number, number];
  head: number;
  stroke: Stroke;
  shadow?: Shadow;
}

/** A line with a filled head, painted as one object. */
export function arrow({ line, tip, from, head, stroke, shadow }: ArrowOptions): GroupNode {
  const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const corner = (side: number) => [tip[0] - head * cos - (side * head * sin) / 2, tip[1] - head * sin + (side * head * cos) / 2];
  return {
    kind: 'group',
    flatten: true,
    shadow,
    children: [
      { kind: 'path', geometry: line, stroke },
      { kind: 'path', geometry: polyline([...tip, ...corner(1), ...corner(-1)], true), fill: stroke.color, stroke: { ...stroke, dash: undefined } },
    ],
  };
}

export function legendDash(pattern: StrokePattern, width: number): number[] | undefined {
  if (pattern === 'dotted') return [1, Math.max(3, width * 1.8)];
  if (pattern === 'dashed') return [Math.max(4, width * 3), Math.max(3, width * 2)];
  return undefined;
}
