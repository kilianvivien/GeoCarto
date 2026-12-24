import { growRect, unionRects, type Geometry, type Rect } from './geometry';
import { loadedImage } from './images';
import { inkBounds, needsFlattening, type GroupNode, type PathNode, type PatternFill, type SceneNode, type Shadow } from './scene';
import { cssFont } from './textLayout';

type Context = CanvasRenderingContext2D;

const paths = new WeakMap<Geometry, Path2D>();
function path2d(geometry: Geometry): Path2D {
  let path = paths.get(geometry);
  if (!path) paths.set(geometry, (path = new Path2D(geometry.d)));
  return path;
}

export function fillGeometry(ctx: Context, geometry: Geometry): void {
  if (!geometry.trace) return ctx.fill(path2d(geometry));
  ctx.beginPath();
  geometry.trace(ctx);
  ctx.fill();
}

export function strokeGeometry(ctx: Context, geometry: Geometry): void {
  if (!geometry.trace) return ctx.stroke(path2d(geometry));
  ctx.beginPath();
  geometry.trace(ctx);
  ctx.stroke();
}

/** `color` with its alpha multiplied by `alpha`. */
function fade(color: string, alpha: number): string {
  if (alpha >= 1) return color;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color)?.[1];
  if (hex) {
    const digits = hex.length <= 4 ? [...hex].map((digit) => digit + digit) : (hex.match(/../g) ?? []);
    const [r, g, b, a = 255] = digits.map((pair) => parseInt(pair, 16));
    return `rgba(${r}, ${g}, ${b}, ${(a / 255) * alpha})`;
  }
  const parts = /^rgba?\(([^)]+)\)$/i.exec(color)?.[1].split(/[\s,/]+/).filter(Boolean);
  if (parts && parts.length >= 3) {
    const own = parts[3] === undefined ? 1 : parseFloat(parts[3]) / (parts[3].endsWith('%') ? 100 : 1);
    return `rgba(${parts.slice(0, 3).join(', ')}, ${own * alpha})`;
  }
  return `color-mix(in srgb, ${color} ${alpha * 100}%, transparent)`;
}

/** Canvas shadows ignore the transform, so blur and offsets are scaled here. */
function setShadow(ctx: Context, shadow: Shadow, scale: number): void {
  ctx.shadowColor = fade(shadow.color, shadow.opacity);
  ctx.shadowBlur = shadow.blur * scale;
  ctx.shadowOffsetX = shadow.offsetX * scale;
  ctx.shadowOffsetY = shadow.offsetY * scale;
}

const scaleOf = (matrix: DOMMatrix) => Math.hypot(matrix.a, matrix.b);

const spares: HTMLCanvasElement[] = [];

/** Paint something aside, then place it as one object with its shadow and opacity. */
function flattened(ctx: Context, bounds: Rect, shadow: Shadow | undefined, opacity: number, paint: (ctx: Context) => void): void {
  const matrix = ctx.getTransform();
  const scale = scaleOf(matrix);
  const corners = [
    [bounds.x, bounds.y],
    [bounds.x + bounds.width, bounds.y],
    [bounds.x, bounds.y + bounds.height],
    [bounds.x + bounds.width, bounds.y + bounds.height],
  ].map(([x, y]) => ({ x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f }));
  // Nothing beyond the canvas matters, except what still casts a shadow onto it.
  const reach = shadow ? (shadow.blur + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY))) * scale : 0;
  const left = Math.floor(Math.max(Math.min(...corners.map((corner) => corner.x)), -reach)) - 1;
  const top = Math.floor(Math.max(Math.min(...corners.map((corner) => corner.y)), -reach)) - 1;
  const right = Math.ceil(Math.min(Math.max(...corners.map((corner) => corner.x)), ctx.canvas.width + reach)) + 1;
  const bottom = Math.ceil(Math.min(Math.max(...corners.map((corner) => corner.y)), ctx.canvas.height + reach)) + 1;
  const [width, height] = [right - left, bottom - top];
  if (width <= 2 || height <= 2) return;

  const canvas = spares.pop() ?? document.createElement('canvas');
  // Setting a size also clears the canvas and resets its state.
  canvas.width = width;
  canvas.height = height;
  const aside = canvas.getContext('2d');
  if (aside) {
    aside.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - left, matrix.f - top);
    paint(aside);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = opacity;
    if (shadow) setShadow(ctx, shadow, scale);
    ctx.drawImage(canvas, left, top);
    ctx.restore();
  }
  // Large ones are for exports: keeping them would hold on to a lot of memory.
  if (spares.length < 2 && width * height <= 4_000_000) spares.push(canvas);
}

const tiles = new WeakMap<PatternFill, { pixels: number; style: CanvasPattern }>();

function patternStyle(ctx: Context, pattern: PatternFill): CanvasPattern | string {
  // One tile at the resolution it is shown at, so hatches stay crisp in large exports.
  const pixels = Math.max(1, Math.min(2048, Math.round(pattern.size * pattern.scale * scaleOf(ctx.getTransform()))));
  const cached = tiles.get(pattern);
  if (cached?.pixels === pixels) return cached.style;
  const tile = document.createElement('canvas');
  tile.width = pixels;
  tile.height = pixels;
  const tileContext = tile.getContext('2d');
  if (!tileContext) return 'transparent';
  tileContext.scale(pixels / pattern.size, pixels / pattern.size);
  for (const child of pattern.children) drawNode(tileContext, child);
  const style = ctx.createPattern(tile, 'repeat');
  if (!style) return 'transparent';
  const { x, y } = pattern.origin;
  const size = (pattern.size * pattern.scale) / pixels;
  style.setTransform(new DOMMatrix().translate(x, y).rotate(pattern.rotation).scale(size));
  tiles.set(pattern, { pixels, style });
  return style;
}

function paintPath(ctx: Context, node: PathNode, opacity: number): void {
  if (node.fill !== undefined) {
    ctx.globalAlpha = opacity * (node.fillOpacity ?? 1);
    ctx.fillStyle = typeof node.fill === 'string' ? node.fill : patternStyle(ctx, node.fill);
    fillGeometry(ctx, node.geometry);
  }
  if (node.stroke && node.stroke.width > 0) {
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = node.stroke.color;
    ctx.lineWidth = node.stroke.width;
    ctx.lineCap = node.stroke.cap ?? 'butt';
    ctx.lineJoin = node.stroke.join ?? 'miter';
    ctx.setLineDash(node.stroke.dash ?? []);
    strokeGeometry(ctx, node.geometry);
  }
}

function drawGroup(ctx: Context, node: GroupNode, opacity: number): void {
  ctx.translate(node.x ?? 0, node.y ?? 0);
  if (node.rotation) ctx.rotate((node.rotation * Math.PI) / 180);
  if (node.scale !== undefined) ctx.scale(node.scale, node.scale);
  if (node.blendMode && node.blendMode !== 'normal') ctx.globalCompositeOperation = node.blendMode;
  if (needsFlattening(node, opacity)) {
    flattened(ctx, inkBounds({ kind: 'group', children: node.children }), node.shadow, opacity, (aside) => {
      for (const child of node.children) drawNode(aside, child);
    });
    return;
  }
  for (const child of node.children) drawNode(ctx, child, opacity);
}

/**
 * Paint a node onto a 2D context, in its current transform. `isolate` is not
 * honored: scenes with blend modes are painted on a canvas of their own.
 */
export function drawNode(ctx: Context, node: SceneNode, inherited = 1): void {
  const opacity = node.kind === 'clip' ? inherited : inherited * (node.opacity ?? 1);
  ctx.save();
  switch (node.kind) {
    case 'group':
      drawGroup(ctx, node, opacity);
      break;
    case 'clip':
      if (node.geometry.trace) {
        ctx.beginPath();
        node.geometry.trace(ctx);
        ctx.clip();
      } else ctx.clip(path2d(node.geometry));
      for (const child of node.children) drawNode(ctx, child, opacity);
      break;
    case 'path':
      if (needsFlattening(node, opacity)) {
        flattened(ctx, inkBounds(node), node.shadow, opacity, (aside) => paintPath(aside, node, 1));
      } else {
        if (node.shadow) setShadow(ctx, node.shadow, scaleOf(ctx.getTransform()));
        paintPath(ctx, node, opacity);
      }
      break;
    case 'text':
      ctx.globalAlpha = opacity;
      ctx.font = cssFont(node.font);
      ctx.textAlign = node.align;
      ctx.textBaseline = 'alphabetic';
      if (node.halo) {
        ctx.strokeStyle = node.halo.color;
        ctx.lineWidth = node.halo.width * 2;
        ctx.lineJoin = 'round';
        for (const line of node.lines) ctx.strokeText(line.text, line.x, line.y);
      }
      ctx.fillStyle = node.fill;
      for (const line of node.lines) ctx.fillText(line.text, line.x, line.y);
      break;
    case 'image': {
      const image = loadedImage(node.src);
      if (!image) break;
      ctx.globalAlpha = opacity;
      if (node.shadow) setShadow(ctx, node.shadow, scaleOf(ctx.getTransform()));
      ctx.drawImage(image, 0, 0, node.width, node.height);
      break;
    }
  }
  ctx.restore();
}

export type Picture = { href: string; x: number; y: number; width: number; height: number };

/** The most pixels to use at once: iPads refuse larger canvases. */
const MAX_PICTURE_PIXELS = 16_000_000;

/**
 * A node as a PNG, or only its `shadow`, for formats that cannot blur or fade
 * an object as a whole. `turn` is how far the picture will be rotated.
 */
export function nodePicture(
  node: SceneNode & { shadow?: Shadow },
  part: 'shadow' | 'object',
  turn: number,
  pixelsPerUnit: number,
): Picture | null {
  const ink = inkBounds(node);
  let box = ink;
  let shadow: Shadow | undefined;
  if (node.shadow) {
    // The picture turns with the object, so its offset is turned back first.
    const angle = (-turn * Math.PI) / 180;
    const { offsetX, offsetY, blur } = node.shadow;
    const dx = offsetX * Math.cos(angle) - offsetY * Math.sin(angle);
    const dy = offsetX * Math.sin(angle) + offsetY * Math.cos(angle);
    shadow = { ...node.shadow, offsetX: dx, offsetY: dy };
    const cast = growRect({ ...ink, x: ink.x + dx, y: ink.y + dy }, blur * 1.5);
    box = part === 'shadow' ? cast : unionRects([ink, cast]);
  } else if (part === 'shadow') return null;

  // For a shadow alone, the object is painted to its left and then cut off. It
  // has to be on the canvas: browsers skip pictures that are wholly outside.
  const area = unionRects([ink, box]);
  const aside = part === 'shadow' ? area.width : 0;
  const scale = Math.min(pixelsPerUnit, Math.sqrt(MAX_PICTURE_PIXELS / ((area.width + aside) * area.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((area.width + aside) * scale));
  canvas.height = Math.max(1, Math.ceil(area.height * scale));
  const picture = document.createElement('canvas');
  picture.width = Math.max(1, Math.ceil(box.width * scale));
  picture.height = Math.max(1, Math.ceil(box.height * scale));
  const [ctx, cut] = [canvas.getContext('2d'), picture.getContext('2d')];
  if (!ctx || !cut) return null;
  ctx.scale(scale, scale);
  if (shadow) shadow.offsetX += aside;
  drawNode(ctx, { kind: 'group', x: -area.x, y: -area.y, children: [{ ...node, shadow } as SceneNode] });
  cut.drawImage(canvas, -(box.x - area.x + aside) * scale, -(box.y - area.y) * scale);
  return {
    href: picture.toDataURL('image/png'),
    x: box.x,
    y: box.y,
    width: picture.width / scale,
    height: picture.height / scale,
  };
}
