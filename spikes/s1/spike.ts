import Konva from 'konva';

/** A cut of the node types M37 proposes: enough for pins and text. */
type Paint = { fill?: string; stroke?: string; strokeWidth?: number; shadow?: { color: string; blur: number } };
type Node =
  | ({ kind: 'path'; d: string } & Paint)
  /** Already laid out: one entry per line, y is the baseline. */
  | { kind: 'text'; font: string; fill: string; halo?: { color: string; width: number }; lines: { x: number; y: number; text: string }[] }
  | { kind: 'group'; x: number; y: number; rotation: number; opacity: number; children: Node[] };

// --- text layout: measured once, shared by every backend -----------------
const measurer = document.createElement('canvas').getContext('2d')!;
function layout(text: string, font: string, size: number, width: number) {
  measurer.font = font;
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = measurer.measureText('Mg');
  const lineHeight = size * 1.2;
  const baseline = (lineHeight - (ascent + descent)) / 2 + ascent;
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && measurer.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines.map((line, index) => ({ x: 0, y: baseline + index * lineHeight, text: line }));
}

// --- scene builder -------------------------------------------------------
const circle = (r: number) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const star = (r: number) =>
  `M${Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 ? r * 0.45 : r;
    return `${Math.cos(angle) * radius} ${Math.sin(angle) * radius}`;
  }).join('L')}Z`;
function scene(count: number): Node[] {
  const font = '16px Arial';
  return Array.from({ length: count }, (_, i): Node => ({
    kind: 'group',
    x: 40 + (i % 5) * 170,
    y: 40 + (Math.floor(i / 5) % 5) * 120,
    rotation: (i % 4) * 11,
    opacity: i % 3 === 0 ? 0.6 : 1,
    children: [
      { kind: 'path', d: i % 2 ? star(15) : circle(13), fill: '#ff3b30', stroke: '#ffffff', strokeWidth: 2, shadow: { color: 'rgba(0,0,0,0.3)', blur: 8 } },
      {
        kind: 'group', x: 20, y: -10, rotation: 0, opacity: 1,
        children: [{ kind: 'text', font, fill: '#111827', halo: i % 2 ? { color: '#ffcc00', width: 3 } : undefined, lines: layout('Port of Łódź that wraps\nonto lines', font, 16, 100) }],
      },
    ],
  }));
}

// --- Canvas2D backend ----------------------------------------------------
const paths = new Map<string, Path2D>();
function draw(ctx: CanvasRenderingContext2D, node: Node, opacity = 1, pixelScale = 1): void {
  ctx.save();
  if (node.kind === 'group') {
    ctx.translate(node.x, node.y);
    ctx.rotate((node.rotation * Math.PI) / 180);
    for (const child of node.children) draw(ctx, child, opacity * node.opacity, pixelScale);
  } else if (node.kind === 'path') {
    let path = paths.get(node.d);
    if (!path) paths.set(node.d, (path = new Path2D(node.d)));
    ctx.globalAlpha = opacity;
    if (node.shadow) {
      ctx.shadowColor = node.shadow.color;
      // Canvas shadows ignore the transform, so they need the pixel scale.
      ctx.shadowBlur = node.shadow.blur * pixelScale;
    }
    if (node.fill) {
      ctx.fillStyle = node.fill;
      ctx.fill(path);
    }
    ctx.shadowColor = 'transparent';
    if (node.stroke) {
      ctx.strokeStyle = node.stroke;
      ctx.lineWidth = node.strokeWidth ?? 1;
      ctx.stroke(path);
    }
  } else {
    ctx.globalAlpha = opacity;
    ctx.font = node.font;
    ctx.lineJoin = 'round';
    if (node.halo) {
      ctx.strokeStyle = node.halo.color;
      ctx.lineWidth = node.halo.width * 2;
      for (const line of node.lines) ctx.strokeText(line.text, line.x, line.y);
    }
    ctx.fillStyle = node.fill;
    for (const line of node.lines) ctx.fillText(line.text, line.x, line.y);
  }
  ctx.restore();
}

// --- Konva, route A: translate each node into Konva's own shapes ---------
function toKonva(node: Node): Konva.Group | Konva.Shape {
  if (node.kind === 'group') {
    const group = new Konva.Group({ x: node.x, y: node.y, rotation: node.rotation, opacity: node.opacity });
    for (const child of node.children) group.add(toKonva(child));
    return group;
  }
  if (node.kind === 'path') {
    return new Konva.Path({ data: node.d, fill: node.fill, stroke: node.stroke, strokeWidth: node.strokeWidth, shadowColor: node.shadow?.color, shadowBlur: node.shadow?.blur });
  }
  const [style, family] = [parseFloat(node.font), node.font.split('px ')[1]];
  return new Konva.Text({
    text: node.lines.map((line) => line.text).join('\n'),
    fontSize: style, fontFamily: family, lineHeight: 1.2, fill: node.fill,
    stroke: node.halo?.color, strokeWidth: node.halo ? node.halo.width * 2 : 0, fillAfterStrokeEnabled: true, lineJoin: 'round',
  });
}

// --- Konva, route B: one shape per object, painted by the Canvas2D backend
function toHostedShape(node: Extract<Node, { kind: 'group' }>, pixelRatio: number): Konva.Shape {
  return new Konva.Shape({
    x: node.x, y: node.y, rotation: node.rotation,
    sceneFunc: (context) => {
      const own: Node = { ...node, x: 0, y: 0, rotation: 0 };
      draw((context as unknown as { _context: CanvasRenderingContext2D })._context, own, 1, pixelRatio);
    },
    hitFunc: (context, shape) => {
      context.beginPath();
      context.rect(-18, -18, 140, 70);
      context.closePath();
      context.fillStrokeShape(shape);
    },
  });
}

const W = 888;
const H = 666;
function canvas2d(nodes: Node[], ratio: number): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: W * ratio, height: H * ratio });
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);
  nodes.forEach((node) => draw(ctx, node, 1, ratio));
  return canvas;
}
function stage(nodes: Node[], ratio: number, route: 'A' | 'B') {
  const container = document.body.appendChild(document.createElement('div'));
  const konva = new Konva.Stage({ container, width: W, height: H });
  const layer = new Konva.Layer();
  layer.getCanvas().setPixelRatio(ratio);
  for (const node of nodes) layer.add(route === 'A' ? (toKonva(node) as Konva.Group) : toHostedShape(node as Extract<Node, { kind: 'group' }>, ratio));
  konva.add(layer);
  layer.draw();
  return { konva, layer, canvas: layer.getNativeCanvasElement() };
}
/** Share of inked pixels off by more than 8/255 in some channel, and the worst one. */
function compare(a: HTMLCanvasElement, b: HTMLCanvasElement) {
  const [first, second] = [a, b].map((canvas) => {
    const flat = Object.assign(document.createElement('canvas'), { width: a.width, height: a.height });
    const ctx = flat.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(canvas, 0, 0);
    return ctx.getImageData(0, 0, flat.width, flat.height).data;
  });
  let ink = 0;
  let off = 0;
  let worst = 0;
  for (let i = 0; i < first.length; i += 4) {
    if (first[i] + first[i + 1] + first[i + 2] > 750 && second[i] + second[i + 1] + second[i + 2] > 750) continue;
    ink += 1;
    const delta = Math.max(Math.abs(first[i] - second[i]), Math.abs(first[i + 1] - second[i + 1]), Math.abs(first[i + 2] - second[i + 2]));
    worst = Math.max(worst, delta);
    if (delta > 8) off += 1;
  }
  return { offPercent: +((100 * off) / ink).toFixed(2), worst, ink };
}

function report() {
  const result: Record<string, unknown> = {};
  for (const ratio of [1, 2]) {
    const reference = canvas2d(scene(25), ratio);
    for (const route of ['A', 'B'] as const) {
      const { konva, canvas } = stage(scene(25), ratio, route);
      result[`route ${route} at ${ratio}x`] = compare(reference, canvas);
      if (route === 'B' && ratio === 1) {
        // The star on the second object, and empty paper.
        result['route B hit test'] = [konva.getIntersection({ x: 210, y: 40 }) !== null, konva.getIntersection({ x: 5, y: 600 }) !== null];
      }
    }
  }
  // 200 objects, one of them dragged: the frame the editor has to redraw.
  for (const route of ['A', 'B'] as const) {
    const { layer } = stage(scene(200), 2, route);
    const moved = layer.children[7];
    const times: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      const start = performance.now();
      moved.x(moved.x() + 1);
      layer.draw();
      layer.getNativeCanvasElement().getContext('2d')!.getImageData(0, 0, 1, 1);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    result[`route ${route}, redraw 200 objects at 2x, median ms`] = +times[30].toFixed(1);
  }
  return result;
}

Object.assign(window, { report });
