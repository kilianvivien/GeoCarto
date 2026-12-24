import type { PinIcon } from '@/project/cartoproj';
import { circle, polyline, rectangle } from '../geometry';
import type { SceneNode, Shadow } from '../scene';
import { textBlock } from '../textLayout';
import { styleFont, styleShadow } from './common';
import type { AnnotationBuilder, AnnotationOf } from './types';

const WHITE = '#ffffff';
const PIN_SHADOW: Shadow = { color: 'rgba(0,0,0,0.24)', opacity: 1, blur: 8, offsetX: 0, offsetY: 0 };

function starPoints(radius: number): number[] {
  return Array.from({ length: 10 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    const r = index % 2 === 0 ? radius : radius * 0.45;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  }).flat();
}

/** A pin symbol centered on the origin, for the map and for legends. */
export function pinGlyph(icon: PinIcon, color: string, size: number): SceneNode[] {
  const r = size / 2;
  const mark = (points: number[]): SceneNode => ({
    kind: 'path',
    geometry: polyline(points),
    stroke: { color: WHITE, width: 3, cap: 'round' },
  });
  const disc: SceneNode = { kind: 'path', geometry: circle(0, 0, r), fill: color, stroke: { color: WHITE, width: 1.5 } };
  switch (icon) {
    case 'dot':
      return [{ kind: 'path', geometry: circle(0, 0, r), fill: color, stroke: { color: WHITE, width: 2 }, shadow: PIN_SHADOW }];
    case 'ring':
      return [{ kind: 'path', geometry: circle(0, 0, r), fill: 'transparent', stroke: { color, width: 4 }, shadow: PIN_SHADOW }];
    case 'flag':
      return [
        mark([0, -r, 0, r]),
        {
          kind: 'path',
          geometry: polyline([0, -r, r * 0.95, -r * 0.68, 0, -r * 0.34], true),
          fill: color,
          stroke: { color: WHITE, width: 1.5, join: 'round' },
        },
      ];
    case 'star':
      return [{ kind: 'path', geometry: polyline(starPoints(r), true), fill: color, stroke: { color: WHITE, width: 1.5 }, shadow: PIN_SHADOW }];
    case 'triangle':
      return [
        {
          kind: 'path',
          geometry: polyline([0, -r, r, r * 0.8, -r, r * 0.8], true),
          fill: color,
          stroke: { color: WHITE, width: 1.5, join: 'round' },
          shadow: PIN_SHADOW,
        },
      ];
    case 'square':
      return [{ kind: 'path', geometry: rectangle(-r, -r, size, size, 4), fill: color, stroke: { color: WHITE, width: 1.5 }, shadow: PIN_SHADOW }];
    case 'diamond': {
      // A square of side 1.44 r, turned by an eighth around its top-left corner.
      const corner = -r * 0.72;
      const half = (r * 1.44) / Math.SQRT2;
      return [
        {
          kind: 'path',
          geometry: polyline([corner, corner, corner + half, corner + half, corner, corner + half * 2, corner - half, corner + half], true),
          fill: color,
          stroke: { color: WHITE, width: 1.5 },
          shadow: PIN_SHADOW,
        },
      ];
    }
    case 'cross':
      return [disc, mark([-r * 0.55, 0, r * 0.55, 0]), mark([0, -r * 0.55, 0, r * 0.55])];
    case 'target':
      return [
        disc,
        { kind: 'path', geometry: circle(0, 0, r * 0.55), stroke: { color: WHITE, width: 2 } },
        { kind: 'path', geometry: circle(0, 0, r * 0.16), fill: WHITE },
      ];
  }
}

export const buildPin: AnnotationBuilder<AnnotationOf<'pin'>> = ({ style, size, label }, context) => ({
  nodes: [
    ...pinGlyph(style.pinIcon, style.pinColor, size),
    textBlock(label, styleFont(style), context.editingText ? 'transparent' : style.textColor, { x: size * 0.65, y: -size / 2, padding: 4 }),
  ],
});

export const buildComment: AnnotationBuilder<AnnotationOf<'comment'>> = ({ style }, context) => {
  // Review comments are private to the editor.
  if (context.target === 'export') return { nodes: [] };
  const fill = style.pinColor;
  const line = (points: number[]): SceneNode => ({ kind: 'path', geometry: polyline(points), stroke: { color: WHITE, width: 2, cap: 'round' } });
  return {
    nodes: [
      { kind: 'path', geometry: rectangle(-14, -27, 28, 22, 7), fill, stroke: { color: WHITE, width: 2 }, shadow: styleShadow(style) },
      { kind: 'path', geometry: polyline([-5, -6, 0, 0, 5, -6], true), fill, stroke: { color: WHITE, width: 2, join: 'round' } },
      line([-7, -20, 7, -20]),
      line([-7, -14, 3, -14]),
    ],
  };
};
