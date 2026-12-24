import type { LegendSymbol } from '@/project/cartoproj';
import { buildGraticule as graticuleLines } from '@/projection/graticule';
import { strokeDash } from '@/style/annotationPatterns';
import { brushStrokeProps } from '@/style/brushStroke';
import { niceScaleBar } from '@/style/furniture';
import { legendEntrySymbol } from '@/style/legendSwatches';
import { circle, polyline, rectangle, segments } from '../geometry';
import type { SceneNode, Stroke } from '../scene';
import { textBlock } from '../textLayout';
import { arrow, hatch, legendDash, styleFont, styleShadow, styleStroke } from './common';
import { pinGlyph } from './pin';
import type { AnnotationBuilder, AnnotationOf } from './types';

export const buildText: AnnotationBuilder<AnnotationOf<'text'>> = ({ style, text, width }, context) => ({
  nodes: [textBlock(text, styleFont(style), context.editingText ? 'transparent' : style.textColor, { width, padding: 8 })],
});

export const buildTitleBlock: AnnotationBuilder<AnnotationOf<'titleblock'>> = ({ style, title, subtitle, width }) => {
  const heading = textBlock(title, styleFont(style, { size: style.textSize + 8, bold: true }), style.textColor, { width });
  if (subtitle.trim() === '') return { nodes: [heading] };
  // Below the whole title, however many lines it takes.
  return { nodes: [heading, textBlock(subtitle, styleFont(style), style.textColor, { y: heading.box.height + 6, width, opacity: 0.75 })] };
};

export const buildSourceCredit: AnnotationBuilder<AnnotationOf<'sourcecredit'>> = ({ style, text, width }) => ({
  nodes: [textBlock(text, styleFont(style), style.textColor, { width, opacity: 0.85 })],
});

export const buildScaleBar: AnnotationBuilder<AnnotationOf<'scalebar'>> = ({ style, maxWidth, unitSystem }, context) => {
  const tick =
    context.metersPerPixel === null ? { lengthPx: maxWidth, label: '—' } : niceScaleBar(context.metersPerPixel, maxWidth, unitSystem);
  const length = Math.max(1, tick.lengthPx);
  const bar = 6;
  return {
    nodes: [
      { kind: 'path', geometry: polyline([0, 0, 0, bar, length, bar, length, 0]), stroke: { color: style.strokeColor, width: Math.max(1, style.strokeWidth) } },
      { kind: 'path', geometry: rectangle(0, 0, length / 2, bar), fill: style.strokeColor },
      textBlock(tick.label, styleFont(style), style.textColor, { y: bar + 3 }),
    ],
  };
};

export const buildNorthArrow: AnnotationBuilder<AnnotationOf<'northarrow'>> = ({ style, size }, context) => {
  const r = size / 2;
  return {
    nodes: [
      {
        kind: 'group',
        x: r,
        y: r,
        rotation: -context.bearing,
        children: [
          {
            kind: 'path',
            geometry: polyline([0, -r, r * 0.5, r * 0.7, 0, r * 0.32, -r * 0.5, r * 0.7], true),
            fill: style.strokeColor,
            stroke: { color: style.strokeColor, width: 1, join: 'round' },
          },
          textBlock('N', styleFont(style, { bold: true }), style.textColor, { x: -style.textSize / 2, y: -r - style.textSize - 2 }),
        ],
      },
    ],
  };
};

/** One outline per line of the grid, and nothing to grab: it spans the page. */
export const buildGraticule: AnnotationBuilder<AnnotationOf<'graticule'>> = ({ style, intervalDeg }, { projection }) => {
  if (!projection) return { nodes: [], hit: [] };
  const nodes: SceneNode[] = [];
  for (const line of graticuleLines(intervalDeg).coordinates) {
    const points = line.flatMap((lngLat) => {
      const point = projection.project(lngLat as [number, number]);
      return point ? [point.x, point.y] : [];
    });
    if (points.length < 4) continue;
    nodes.push({ kind: 'path', geometry: polyline(points), stroke: { color: style.strokeColor, width: style.strokeWidth, dash: strokeDash(style) } });
  }
  return { nodes, hit: [] };
};

/** A legend swatch in the square whose top-left corner is at `x`, `y`. */
function legendSwatch(symbol: LegendSymbol, outlineColor: string, x: number, y: number, size: number): SceneNode[] {
  const middle = y + size / 2;
  const line = segments([[x, middle, x + size, middle]]);
  switch (symbol.kind) {
    case 'fill': {
      const square = rectangle(x, y, size, size, 3);
      return [{ kind: 'path', geometry: square, fill: symbol.fillColor, stroke: { color: outlineColor, width: 0.5 } }, ...hatch(symbol, square)];
    }
    case 'pin':
      return [{ kind: 'group', x: x + size / 2, y: middle, children: pinGlyph(symbol.pinIcon, symbol.pinColor, size * 0.82) }];
    case 'circle': {
      const radius = Math.max(2, (size / 2) * (symbol.radius / Math.max(1, symbol.maxRadius)));
      return [{ kind: 'path', geometry: circle(x + size / 2, middle, radius), fill: symbol.color, stroke: { color: '#ffffff', width: 1 } }];
    }
  }
  const brush = brushStrokeProps(symbol, symbol.brushPreset, 1);
  const stroke: Stroke = { color: symbol.strokeColor, width: brush.strokeWidth, dash: legendDash(symbol.strokePattern, symbol.strokeWidth), cap: 'round' };
  switch (symbol.kind) {
    case 'line':
      return [{ kind: 'path', geometry: line, stroke, opacity: brush.opacity }];
    case 'arrow':
      return [arrow({ line, tip: [x + size, middle], from: [x, middle], head: Math.max(6, size * 0.34), stroke })];
    case 'measurement': {
      const end = (cx: number): SceneNode => ({
        kind: 'path',
        geometry: circle(cx, middle, Math.max(2, size * 0.16)),
        fill: '#ffffff',
        stroke: { color: symbol.strokeColor, width: 1.5 },
      });
      return [{ kind: 'path', geometry: line, stroke: { ...stroke, dash: stroke.dash ?? [6, 5] } }, end(x), end(x + size)];
    }
  }
}

export const buildLegend: AnnotationBuilder<AnnotationOf<'legend'>> = ({ style, title, width, entries }) => {
  const padding = 10;
  const swatch = style.textSize;
  const row = style.textSize + 8;
  const top = padding + style.textSize + 6;
  const visible = entries.filter((entry) => entry.visible);
  return {
    nodes: [
      {
        kind: 'path',
        geometry: rectangle(0, 0, width, top + row * visible.length + padding, 10),
        fill: style.fillColor,
        stroke: styleStroke(style, { dash: undefined }),
        shadow: styleShadow(style),
      },
      textBlock(title, styleFont(style, { size: style.textSize + 2, bold: true }), style.textColor, { x: padding, y: padding }),
      ...visible.flatMap((entry, index) => {
        const y = top + index * row;
        return [
          ...legendSwatch(legendEntrySymbol(entry), style.strokeColor, padding, y, swatch),
          textBlock(entry.label, styleFont(style), style.textColor, { x: padding + swatch + 8, y: y + 1 }),
        ];
      }),
    ],
  };
};
