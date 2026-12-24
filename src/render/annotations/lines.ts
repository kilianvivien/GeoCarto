import { strokeDash } from '@/style/annotationPatterns';
import { brushOutlinePoints, brushStrokeProps, hasPressureProfile } from '@/style/brushStroke';
import { measurementLabel } from '@/style/furniture';
import { circle, pointsBounds, polyline, rectangle, smoothLine, type Geometry } from '../geometry';
import type { SceneNode } from '../scene';
import { textBlock } from '../textLayout';
import { arrow, haloStroke, styleFont, styleShadow, styleStroke } from './common';
import type { AnnotationBuilder, AnnotationOf } from './types';

const ROUND = { cap: 'round', join: 'round' } as const;

/** Thin lines are hard to hit, so the whole box around one can be grabbed. */
function lineArea(points: number[], strokeWidth: number): Geometry[] {
  const { x, y, width, height } = pointsBounds(points);
  const padding = Math.max(10, strokeWidth / 2 + 8);
  return [rectangle(x, y - padding, Math.max(1, width), Math.max(1, height) + padding * 2)];
}

const buildBrush: AnnotationBuilder<AnnotationOf<'line'>> = ({ style, points, pressures }) => {
  const brush = brushStrokeProps(style, style.brushPreset, 1);
  const shadow = styleShadow(style);
  const nodes: SceneNode[] = [];
  if (hasPressureProfile(points, pressures)) {
    // Pencil strokes vary in width, so they are filled outlines.
    const outline = (extra: number) => polyline(brushOutlinePoints(points, pressures, style.strokeWidth, style.brushPreset, extra), true);
    if (style.haloWidth > 0) nodes.push({ kind: 'path', geometry: outline(style.haloWidth), fill: style.haloColor });
    nodes.push({ kind: 'path', geometry: outline(0), fill: style.strokeColor, opacity: brush.opacity, shadow });
  } else {
    const geometry = smoothLine(points, 0.35);
    if (style.haloWidth > 0) nodes.push({ kind: 'path', geometry, stroke: haloStroke(style, brush.strokeWidth, ROUND) });
    nodes.push({
      kind: 'path',
      geometry,
      stroke: { color: style.strokeColor, width: brush.strokeWidth, dash: brush.dash, ...ROUND },
      opacity: brush.opacity,
      shadow,
    });
  }
  return { nodes, hit: lineArea(points, brush.strokeWidth) };
};

export const buildLine: AnnotationBuilder<AnnotationOf<'line'>> = (annotation, context) => {
  if (annotation.lineRole === 'brush') return buildBrush(annotation, context);
  const { style, points } = annotation;
  const geometry = smoothLine(points, 0.35);
  const nodes: SceneNode[] = [];
  if (style.haloWidth > 0) nodes.push({ kind: 'path', geometry, stroke: haloStroke(style, undefined, ROUND) });
  nodes.push({ kind: 'path', geometry, stroke: styleStroke(style, ROUND), shadow: styleShadow(style) });
  return { nodes, hit: lineArea(points, style.strokeWidth) };
};

export const buildArrow: AnnotationBuilder<AnnotationOf<'arrow'>> = ({ style, points }) => {
  const [fromX, fromY, tipX, tipY] = points.slice(-4);
  const shape = { line: polyline(points), tip: [tipX, tipY] as [number, number], from: [fromX, fromY] as [number, number] };
  const nodes: SceneNode[] = [];
  if (style.haloWidth > 0) nodes.push(arrow({ ...shape, head: 12 + style.haloWidth, stroke: haloStroke(style, undefined, ROUND) }));
  nodes.push(arrow({ ...shape, head: 12, stroke: styleStroke(style, ROUND), shadow: styleShadow(style) }));
  return { nodes, hit: lineArea(points, style.strokeWidth) };
};

export const buildMeasurement: AnnotationBuilder<AnnotationOf<'measurement'>> = ({ style, points, geoPoints, unitSystem }) => {
  const nodes: SceneNode[] = [
    { kind: 'path', geometry: polyline(points), stroke: styleStroke(style, { ...ROUND, dash: strokeDash(style) ?? [6, 5] }) },
  ];
  for (let index = 0; index + 1 < points.length; index += 2) {
    nodes.push({
      kind: 'path',
      geometry: circle(points[index], points[index + 1], 4),
      fill: '#ffffff',
      stroke: { color: style.strokeColor, width: 1.5 },
    });
  }
  const label = textBlock(measurementLabel(geoPoints, unitSystem), styleFont(style), style.textColor, {
    x: points.at(-2) ?? 0,
    y: (points.at(-1) ?? 0) + 10,
    padding: 5,
  });
  const labelArea = rectangle(label.box.x, label.box.y, label.box.width, label.box.height);
  return { nodes: [...nodes, label], hit: [...lineArea(points, style.strokeWidth), labelArea] };
};
