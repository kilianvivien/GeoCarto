import type { AnnotationStyle } from '@/project/cartoproj';
import { ellipse, polyline, rectangle, type Geometry } from '../geometry';
import type { SceneNode } from '../scene';
import { haloStroke, hatch, styleShadow, styleStroke } from './common';
import type { AnnotationBuilder, AnnotationOf } from './types';

function filledShape(style: AnnotationStyle, outline: Geometry, join?: 'round', haloOutline = outline): SceneNode[] {
  const nodes: SceneNode[] = [];
  if (style.haloWidth > 0) {
    nodes.push({ kind: 'path', geometry: haloOutline, fill: style.haloColor, stroke: haloStroke(style, undefined, { join }) });
  }
  nodes.push({ kind: 'path', geometry: outline, fill: style.fillColor, stroke: styleStroke(style, { join }), shadow: styleShadow(style) });
  return [...nodes, ...hatch(style, outline)];
}

export const buildRectangle: AnnotationBuilder<AnnotationOf<'rectangle'>> = ({ style, width, height, cornerRadius }) => ({
  nodes: filledShape(style, rectangle(0, 0, width, height, cornerRadius)),
});

export const buildEllipse: AnnotationBuilder<AnnotationOf<'ellipse'>> = ({ style, radiusX, radiusY }) => ({
  nodes: filledShape(
    style,
    ellipse(0, 0, radiusX, radiusY),
    undefined,
    ellipse(0, 0, radiusX + style.haloWidth, radiusY + style.haloWidth),
  ),
});

export const buildPolygon: AnnotationBuilder<AnnotationOf<'polygon'>> = ({ style, points, closed }) => {
  const outline = polyline(points, closed);
  if (closed) return { nodes: filledShape(style, outline, 'round') };
  // An open outline has no inside to fill.
  const nodes: SceneNode[] = [];
  if (style.haloWidth > 0) nodes.push({ kind: 'path', geometry: outline, stroke: haloStroke(style, undefined, { join: 'round' }) });
  nodes.push({ kind: 'path', geometry: outline, stroke: styleStroke(style, { join: 'round' }), shadow: styleShadow(style) });
  return { nodes: [...nodes, ...hatch(style, outline)] };
};

export const buildImage: AnnotationBuilder<AnnotationOf<'image'>> = ({ style, src, width, height }, context) => {
  const area = rectangle(0, 0, width, height);
  if (src && !context.imagePending) return { nodes: [{ kind: 'image', src, width, height, shadow: styleShadow(style) }], hit: [area] };
  if (context.target === 'export') return { nodes: [] };
  const placeholder: SceneNode = {
    kind: 'path',
    geometry: area,
    fill: style.fillColor,
    stroke: { color: style.strokeColor, width: 1, dash: [6, 4] },
    opacity: 0.25,
  };
  return { nodes: [placeholder], hit: [area] };
};
