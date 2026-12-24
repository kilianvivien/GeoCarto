import type { FillPattern } from '@/project/cartoproj';
import { drawNode } from './canvasBackend';
import { circle, rectangle, segments } from './geometry';
import type { SceneNode } from './scene';

export interface HatchTileStyle {
  fillColor: string;
  fillPattern: FillPattern;
  hatchColor: string;
  hatchSpacing: number;
}

/**
 * The square that repeats over a hatched data layer: a solid fill with the marks
 * on top. The map, the projected canvas, and the vector exports all use it.
 * `null` for a solid fill.
 */
export function hatchTile(style: HatchTileStyle): { size: number; children: SceneNode[] } | null {
  if (style.fillPattern === 'none') return null;
  const size = Math.max(4, Math.min(48, Math.round(style.hatchSpacing)));
  const half = size / 2;
  const base: SceneNode = { kind: 'path', geometry: rectangle(0, 0, size, size), fill: style.fillColor };
  const marks = (...lines: number[][]): SceneNode => ({
    kind: 'path',
    geometry: segments(lines),
    stroke: { color: style.hatchColor, width: 1.5 },
  });
  switch (style.fillPattern) {
    case 'horizontal':
      return { size, children: [base, marks([0, half, size, half])] };
    case 'vertical':
      return { size, children: [base, marks([half, 0, half, size])] };
    case 'dots':
      return { size, children: [base, { kind: 'path', geometry: circle(half, half, Math.max(1, size * 0.12)), fill: style.hatchColor }] };
    case 'diagonal':
      // Corner to corner, so that neighbouring tiles join into parallel lines.
      return { size, children: [base, marks([0, 0, size, size])] };
    case 'crosshatch':
      return { size, children: [base, marks([0, 0, size, size], [0, size, size, 0])] };
  }
}

/** The tile as pixels, for MapLibre's `fill-pattern`. */
export function hatchTileImageData(style: HatchTileStyle): ImageData | null {
  const tile = hatchTile(style);
  if (!tile) return null;
  const canvas = document.createElement('canvas');
  canvas.width = tile.size;
  canvas.height = tile.size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (const child of tile.children) drawNode(ctx, child);
  return ctx.getImageData(0, 0, tile.size, tile.size);
}
