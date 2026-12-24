import type { BlendMode } from '@/project/cartoproj';
import type { Picture } from './canvasBackend';
import { num } from './geometry';
import { inkBounds, needsFlattening, type PatternFill, type Scene, type SceneNode, type Shadow, type TextNode } from './scene';

export interface SvgOptions {
  /**
   * For readers without filters, paint order, and group opacity (svg2pdf): draw
   * shadows, and see-through objects whose parts overlap, as pictures, and halos
   * as separate text. `turn` is the object's rotation and `scale` how much larger
   * than the scene the page shows it.
   */
  picture?: (
    node: SceneNode & { shadow?: Shadow },
    part: 'shadow' | 'object',
    turn: number,
    scale: number,
  ) => Picture | null;
}

/** What a node inherits from the groups around it. */
interface Inherited {
  opacity: number;
  turn: number;
  scale: number;
  blend: BlendMode;
  /** Names the definitions of an object after it. */
  owner: string;
}

export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const slug = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '-');

class SvgWriter {
  private definitions = 0;
  /** Fills that share a pattern refer to one definition. */
  private readonly patterns = new Map<PatternFill, string>();

  constructor(private readonly options: SvgOptions) {}

  private define(kind: string, owner: string): string {
    this.definitions += 1;
    return `gc-${kind}-${slug(owner)}-${this.definitions}`;
  }

  /** One mark, written by `write`, with its opacity, blend mode, and shadow. */
  private withEffects(
    node: SceneNode & { shadow?: Shadow },
    inherited: Inherited,
    write: (attributes: string) => string,
  ): string {
    const opacity = inherited.opacity < 1 ? ` opacity="${num(inherited.opacity)}"` : '';
    const blend = inherited.blend === 'normal' ? '' : ` style="mix-blend-mode:${inherited.blend}"`;
    const { shadow } = node;
    if (!shadow) return write(opacity + blend);
    if (this.options.picture) return this.picture({ ...node, opacity: 1 } as SceneNode, 'shadow', inherited, opacity) + write(opacity + blend);
    const id = this.define('shadow', inherited.owner);
    const angle = (-inherited.turn * Math.PI) / 180;
    const dx = shadow.offsetX * Math.cos(angle) - shadow.offsetY * Math.sin(angle);
    const dy = shadow.offsetX * Math.sin(angle) + shadow.offsetY * Math.cos(angle);
    const ink = inkBounds(node);
    const reach = shadow.blur * 1.5;
    const left = Math.min(ink.x, ink.x + dx - reach);
    const top = Math.min(ink.y, ink.y + dy - reach);
    const right = Math.max(ink.x + ink.width, ink.x + ink.width + dx + reach);
    const bottom = Math.max(ink.y + ink.height, ink.y + ink.height + dy + reach);
    const definition =
      `<filter id="${id}" filterUnits="userSpaceOnUse" x="${num(left)}" y="${num(top)}" width="${num(right - left)}" height="${num(bottom - top)}" color-interpolation-filters="sRGB">` +
      `<feDropShadow dx="${num(dx)}" dy="${num(dy)}" stdDeviation="${num(shadow.blur / 2)}" flood-color="${escapeXml(shadow.color)}" flood-opacity="${num(shadow.opacity)}"/></filter>`;
    const filter = ` filter="url(#${id})"`;
    // SVG fades an element after its filter. A see-through object has to be faded
    // before, or its own shadow would not show through it.
    return definition + (opacity ? `<g${filter}${blend}>${write(opacity)}</g>` : write(filter + blend));
  }

  private picture(node: SceneNode, part: 'shadow' | 'object', { turn, scale }: Inherited, attributes: string): string {
    const image = this.options.picture?.(node, part, turn, scale);
    return image
      ? `<image x="${num(image.x)}" y="${num(image.y)}" width="${num(image.width)}" height="${num(image.height)}" href="${image.href}" preserveAspectRatio="none"${attributes}/>`
      : '';
  }

  private pattern(fill: PatternFill, inherited: Inherited): { definition: string; paint: string } {
    const known = this.patterns.get(fill);
    if (known) return { definition: '', paint: `url(#${known})` };
    const id = this.define('pattern', inherited.owner);
    this.patterns.set(fill, id);
    const transform = `translate(${num(fill.origin.x)},${num(fill.origin.y)}) rotate(${num(fill.rotation)}) scale(${num(fill.scale)})`;
    const tile = fill.children.map((child) => this.node(child, { ...inherited, opacity: 1, blend: 'normal' })).join('');
    return {
      definition: `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="${num(fill.size)}" height="${num(fill.size)}" patternTransform="${transform}">${tile}</pattern></defs>`,
      paint: `url(#${id})`,
    };
  }

  private text(node: TextNode, inherited: Inherited): string {
    // Without this, SVG drops repeated and leading spaces.
    const space = node.lines.some((line) => /^\s|\s\s|\s$/.test(line.text)) ? ' xml:space="preserve"' : '';
    const common =
      ` font-family="${escapeXml(node.font.family)}, sans-serif" font-size="${num(node.font.size)}"` +
      `${node.font.bold ? ' font-weight="700"' : ''}${node.align === 'center' ? ' text-anchor="middle"' : ''}${space}`;
    const [only] = node.lines;
    const place = (line: { x: number; y: number }) => `x="${num(line.x)}" y="${num(line.y)}"`;
    const element = (paint: string, attributes: string) =>
      node.lines.length === 1
        ? `<text ${place(only)}${paint}${common}${attributes}>${escapeXml(only.text)}</text>`
        : `<text${paint}${common}${attributes}>${node.lines.map((line) => `<tspan ${place(line)}>${escapeXml(line.text)}</tspan>`).join('')}</text>`;
    const fill = ` fill="${escapeXml(node.fill)}"`;
    const { halo } = node;
    return this.withEffects(node, inherited, (attributes) => {
      if (!halo) return element(fill, attributes);
      const stroke = ` stroke="${escapeXml(halo.color)}" stroke-width="${num(halo.width * 2)}" stroke-linejoin="round"`;
      if (!this.options.picture) return element(`${fill}${stroke} paint-order="stroke"`, attributes);
      return element(` fill="${escapeXml(halo.color)}"${stroke}`, attributes) + element(fill, attributes);
    });
  }

  node(node: SceneNode, parent: Inherited): string {
    const opacity = node.kind === 'clip' ? parent.opacity : parent.opacity * (node.opacity ?? 1);
    const inherited = { ...parent, opacity };
    switch (node.kind) {
      case 'group': {
        const inner: Inherited = {
          opacity,
          turn: parent.turn + (node.rotation ?? 0),
          scale: parent.scale * (node.scale ?? 1),
          blend: node.blendMode && node.blendMode !== 'normal' ? node.blendMode : parent.blend,
          owner: node.id ?? parent.owner,
        };
        const steps = [
          node.x || node.y ? `translate(${num(node.x ?? 0)},${num(node.y ?? 0)})` : '',
          node.rotation ? `rotate(${num(node.rotation)})` : '',
          node.scale !== undefined && node.scale !== 1 ? `scale(${num(node.scale)})` : '',
        ].filter(Boolean);
        let attributes = node.id ? ` id="${escapeXml(node.id)}"` : '';
        if (steps.length) attributes += ` transform="${steps.join(' ')}"`;
        if (node.isolate) attributes += ' style="isolation:isolate"';
        const children = (from: Inherited) => node.children.map((child) => this.node(child, from)).join('');
        const flat = { ...node, x: 0, y: 0, rotation: 0, scale: 1, opacity };
        const content = !needsFlattening(node, opacity)
          ? children(inner)
          : opacity < 1 && this.options.picture
            ? this.picture(flat, 'object', inner, '')
            : this.withEffects({ ...flat, opacity: 1 }, inner, (effects) => `<g${effects}>${children({ ...inner, opacity: 1, blend: 'normal' })}</g>`);
        if (!content) return '';
        return attributes ? `<g${attributes}>${content}</g>` : content;
      }
      case 'clip': {
        const id = this.define('clip', node.id ?? parent.owner);
        // A clipped group is composited on its own, so it has to carry the blend mode itself.
        const blend = parent.blend === 'normal' ? '' : ` style="mix-blend-mode:${parent.blend}"`;
        const children = node.children.map((child) => this.node(child, { ...inherited, blend: 'normal' })).join('');
        if (!children) return '';
        return (
          `<defs><clipPath id="${id}" clipPathUnits="userSpaceOnUse"><path d="${node.geometry.d}"/></clipPath></defs>` +
          `<g${node.id ? ` id="${escapeXml(node.id)}"` : ''} clip-path="url(#${id})"${blend}>${children}</g>`
        );
      }
      case 'path': {
        const { d } = node.geometry;
        if (!d) return '';
        const { fill, stroke } = node;
        // On canvas an unflattened stroke blends with its own fill as well.
        if (fill !== undefined && stroke && parent.blend !== 'normal' && !needsFlattening(node, opacity)) {
          return this.node({ ...node, stroke: undefined }, parent) + this.node({ ...node, fill: undefined }, parent);
        }
        if (opacity < 1 && this.options.picture && needsFlattening(node, opacity)) {
          return this.picture({ ...node, opacity }, 'object', inherited, '');
        }
        let definition = '';
        let paint = ' fill="none"';
        if (typeof fill === 'string') paint = ` fill="${fill === 'transparent' ? 'none' : escapeXml(fill)}"`;
        else if (fill) {
          const pattern = this.pattern(fill, inherited);
          definition = pattern.definition;
          paint = ` fill="${pattern.paint}"`;
        }
        if (fill && node.fillOpacity !== undefined && node.fillOpacity < 1) paint += ` fill-opacity="${num(node.fillOpacity)}"`;
        if (stroke && stroke.width > 0) {
          paint += ` stroke="${escapeXml(stroke.color)}" stroke-width="${num(stroke.width)}"`;
          if (stroke.dash) paint += ` stroke-dasharray="${stroke.dash.map(num).join(' ')}"`;
          if (stroke.cap && stroke.cap !== 'butt') paint += ` stroke-linecap="${stroke.cap}"`;
          if (stroke.join && stroke.join !== 'miter') paint += ` stroke-linejoin="${stroke.join}"`;
          // Canvas cuts mitred corners at 10, SVG at 4 unless told otherwise.
          else paint += ' stroke-miterlimit="10"';
        }
        return definition + this.withEffects(node, inherited, (effects) => `<path d="${d}"${paint}${effects}/>`);
      }
      case 'text':
        return this.text(node, inherited);
      case 'image':
        return this.withEffects(
          node,
          inherited,
          (effects) =>
            `<image width="${num(node.width)}" height="${num(node.height)}" href="${escapeXml(node.src)}" preserveAspectRatio="none"${effects}/>`,
        );
    }
  }
}

export function sceneToSvg(scene: Scene, options: SvgOptions = {}): string {
  const writer = new SvgWriter(options);
  const [width, height] = [num(scene.width), num(scene.height)];
  const page = scene.background === null ? '' : `<rect width="${width}" height="${height}" fill="${escapeXml(scene.background)}"/>`;
  const body = scene.nodes
    .map((node) => writer.node(node, { opacity: 1, turn: 0, scale: 1, blend: 'normal', owner: 'scene' }))
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${page}${body}</svg>`;
}
