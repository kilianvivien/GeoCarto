import { describe, expect, it } from 'vitest';
import { DEFAULT_ANNOTATION_STYLE, type Annotation, type AnnotationStyle } from '@/project/cartoproj';
import { createAnnotation } from '@/tools/annotationFactory';
import type { SceneNode } from '../scene';
import { buildAnnotation, type AnnotationContext } from './index';

const KINDS: Annotation['kind'][] = [
  'text', 'rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'pin', 'image',
  'legend', 'comment', 'measurement', 'titleblock', 'sourcecredit', 'scalebar', 'northarrow', 'graticule',
];
const context: AnnotationContext = {
  target: 'export',
  projection: { kind: 'projected', project: ([lng, lat]) => ({ x: lng, y: -lat }), unproject: () => null },
  metersPerPixel: 100,
  bearing: 30,
};
function make<K extends Annotation['kind']>(kind: K, patch: object = {}, style: Partial<AnnotationStyle> = {}): Annotation {
  const base = createAnnotation({
    kind, anchorMode: 'canvas', position: { x: 0, y: 0 }, geoAnchor: null, style: { ...DEFAULT_ANNOTATION_STYLE, ...style },
  });
  return { ...base, ...patch } as Annotation;
}
const texts = (nodes: SceneNode[]): string[] =>
  nodes.flatMap((node) => (node.kind === 'text' ? node.lines.map((line) => line.text) : 'children' in node ? texts(node.children) : []));

describe('buildAnnotation', () => {
  it.each(KINDS)('draws a %s in the editor', (kind) => {
    const patch = kind === 'image' ? { src: 'data:,' } : {};
    const scene = buildAnnotation(make(kind, patch), { ...context, target: 'editor' });
    expect(scene.nodes.length).toBeGreaterThan(0);
    expect(scene.grip.width).toBeGreaterThan(0);
    // The graticule covers the page and must let clicks through.
    expect(scene.hit.length > 0).toBe(kind !== 'graticule');
  });

  it('keeps comments and image placeholders out of exports', () => {
    expect(buildAnnotation(make('comment'), context).nodes).toEqual([]);
    expect(buildAnnotation(make('image'), context).nodes).toEqual([]);
    expect(buildAnnotation(make('image'), { ...context, target: 'editor' }).nodes).toHaveLength(1);
  });

  it('draws the halo beneath the shape and casts one shadow', () => {
    const { nodes } = buildAnnotation(make('rectangle', {}, { haloWidth: 5, haloColor: '#ffcc00', strokeWidth: 2, shadowBlur: 4 }), context);
    expect(nodes[0]).toMatchObject({ fill: '#ffcc00', stroke: { width: 12 } });
    expect(nodes[0]).not.toHaveProperty('shadow');
    expect(nodes[1]).toMatchObject({ shadow: { blur: 4 } });
  });

  it('lets a thin line be grabbed around it, but aligns to the line itself', () => {
    const { hit, grip, bounds } = buildAnnotation(make('line', { points: [0, 0, 100, 0] }), context);
    expect(hit).toHaveLength(1);
    expect(grip.height).toBeGreaterThan(20);
    expect(bounds.height).toBe(0);
  });

  it('follows the map for the scale bar and the north arrow', () => {
    expect(texts(buildAnnotation(make('scalebar', { maxWidth: 120, unitSystem: 'metric' }), context).nodes)).toEqual(['10 km']);
    expect(texts(buildAnnotation(make('scalebar'), { ...context, metersPerPixel: null }).nodes)).toEqual(['—']);
    expect(buildAnnotation(make('northarrow'), context).nodes[0]).toMatchObject({ kind: 'group', rotation: -30 });
  });

  it('puts a subtitle below however many lines the title takes', () => {
    const top = (title: string) => {
      const [, subtitle] = buildAnnotation(make('titleblock', { title, subtitle: 'Sub', width: 100 }), context).nodes;
      return subtitle.kind === 'text' ? subtitle.box.y : NaN;
    };
    expect(top('A title that is much too long for one line')).toBeGreaterThan(top('Short'));
  });

  it('hides hidden legend entries and measures areas in every output', () => {
    const entry = { label: 'Shown', swatchColor: '#ff0000', visible: true };
    const legend = make('legend', { title: 'Key', entries: [entry, { ...entry, label: 'Hidden', visible: false }] });
    expect(texts(buildAnnotation(legend, context).nodes)).toEqual(['Key', 'Shown']);
    const area = make('measurement', { points: [0, 0, 9, 0, 9, 9], geoPoints: [[0, 0], [1, 0], [1, 1]] });
    expect(texts(buildAnnotation(area, context).nodes)[0]).toMatch(/km · .*km2$/);
  });
});
