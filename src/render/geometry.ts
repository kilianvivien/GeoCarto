/** Outlines as SVG path data, which SVG writes as is and Canvas reads through `Path2D`. */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The parts of a canvas context that trace a path. */
export type PathSink = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'arc' | 'closePath'>;

export interface Geometry {
  readonly d: string;
  /** Box around the outline, without its stroke. */
  readonly bounds: Rect;
  /**
   * Draw the outline straight onto a canvas. Data layers have it so that large
   * ones never go through path data; `d` is then only built when read.
   */
  trace?(sink: PathSink): void;
}

export function num(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function pointsBounds(points: number[]): Rect {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let index = 0; index + 1 < points.length; index += 2) {
    left = Math.min(left, points[index]);
    right = Math.max(right, points[index]);
    top = Math.min(top, points[index + 1]);
    bottom = Math.max(bottom, points[index + 1]);
  }
  return left > right ? { x: 0, y: 0, width: 0, height: 0 } : { x: left, y: top, width: right - left, height: bottom - top };
}

export function unionRects(rects: Rect[]): Rect {
  return pointsBounds(rects.flatMap((rect) => [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height]));
}

export function growRect(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, width: rect.width + by * 2, height: rect.height + by * 2 };
}

export function rectangle(x: number, y: number, width: number, height: number, cornerRadius = 0): Geometry {
  const r = Math.max(0, Math.min(cornerRadius, width / 2, height / 2));
  const [left, top, right, bottom] = [x, y, x + width, y + height];
  const corner = (toX: number, toY: number) => `A${num(r)} ${num(r)} 0 0 1 ${num(toX)} ${num(toY)}`;
  const d =
    r === 0
      ? `M${num(left)} ${num(top)}H${num(right)}V${num(bottom)}H${num(left)}Z`
      : `M${num(left + r)} ${num(top)}H${num(right - r)}${corner(right, top + r)}V${num(bottom - r)}${corner(right - r, bottom)}` +
        `H${num(left + r)}${corner(left, bottom - r)}V${num(top + r)}${corner(left + r, top)}Z`;
  return { d, bounds: { x, y, width, height } };
}

export function ellipse(cx: number, cy: number, rx: number, ry: number): Geometry {
  const half = (toX: number) => `A${num(rx)} ${num(ry)} 0 0 1 ${num(toX)} ${num(cy)}`;
  return {
    d: `M${num(cx + rx)} ${num(cy)}${half(cx - rx)}${half(cx + rx)}Z`,
    bounds: { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 },
  };
}

export const circle = (cx: number, cy: number, radius: number): Geometry => ellipse(cx, cy, radius, radius);

export function polyline(points: number[], closed = false): Geometry {
  let d = '';
  for (let index = 0; index + 1 < points.length; index += 2) {
    d += `${index === 0 ? 'M' : 'L'}${num(points[index])} ${num(points[index + 1])}`;
  }
  return { d: closed && d ? `${d}Z` : d, bounds: pointsBounds(points) };
}

/** Separate segments, `[x1, y1, x2, y2]` each, as one outline. */
export function segments(lines: number[][]): Geometry {
  return { d: lines.map((line) => polyline(line).d).join(''), bounds: pointsBounds(lines.flat()) };
}

/**
 * An open line rounded at its vertices. The control points are the ones Konva
 * computes for `tension`, so lines keep the shape they have always had.
 */
export function smoothLine(points: number[], tension: number): Geometry {
  if (tension === 0 || points.length <= 4) return polyline(points);
  const curve: number[] = [];
  for (let n = 2; n < points.length - 2; n += 2) {
    const [x0, y0, x1, y1, x2, y2] = points.slice(n - 2, n + 4);
    const before = Math.hypot(x1 - x0, y1 - y0);
    const after = Math.hypot(x2 - x1, y2 - y1);
    // Three identical points have no direction to round towards.
    if (before + after === 0) continue;
    const a = (tension * before) / (before + after);
    const b = (tension * after) / (before + after);
    curve.push(x1 - a * (x2 - x0), y1 - a * (y2 - y0), x1, y1, x1 + b * (x2 - x0), y1 + b * (y2 - y0));
  }
  if (curve.length === 0) return polyline(points);
  const list = (values: number[]) => values.map(num).join(' ');
  let d = `M${list(points.slice(0, 2))}Q${list(curve.slice(0, 4))}`;
  let n = 4;
  for (; n < curve.length - 2; n += 6) d += `C${list(curve.slice(n, n + 6))}`;
  d += `Q${list(curve.slice(-2))} ${list(points.slice(-2))}`;
  return { d, bounds: pointsBounds([...points, ...curve]) };
}
