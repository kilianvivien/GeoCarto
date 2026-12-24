import { describe, expect, it } from 'vitest';
import type { Feature } from 'geojson';
import type { CanvasProjection } from '@/canvas/canvasProjection';
import { FEATURE_FILL_PROPERTY } from '@/layers/geojsonFeatureStyle';
import { DEFAULT_GEOJSON_STYLE, type GeoJsonLayer, type GeoJsonStyle } from '@/project/cartoproj';
import { dataLayerNodes, mapHatchAnchor, mapLayerProjection, PAGE_ANCHOR } from './dataLayers';
import type { PathNode, PatternFill, SceneNode, TextNode } from './scene';

/** Identity projection; `null` for the one position the tests mark as clipped. */
const flat: CanvasProjection = {
  kind: 'mercator',
  project: ([x, y]) => (x === 999 ? null : { x, y }),
  unproject: () => null,
};
const square = (id?: string): Feature => ({
  type: 'Feature',
  properties: id ? { [FEATURE_FILL_PROPERTY]: id } : {},
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] },
});
const point = (x: number, properties: object): Feature => ({
  type: 'Feature', properties: { ...properties }, geometry: { type: 'Point', coordinates: [x, 200] },
});
function layer(features: Feature[], style: Partial<GeoJsonStyle> = {}, patch: Partial<GeoJsonLayer> = {}): GeoJsonLayer {
  return {
    id: 'l', kind: 'geojson', name: 'Régions 2024', visible: true, locked: false, geometry: 'polygon',
    featureCount: features.length, renderStrategy: 'vector', data: { type: 'FeatureCollection', features },
    style: { ...DEFAULT_GEOJSON_STYLE, ...style }, ...patch,
  };
}
const build = (layers: GeoJsonLayer[], anchor = PAGE_ANCHOR) => dataLayerNodes(layers, mapLayerProjection(flat), anchor);
const marks = (nodes: SceneNode[]) => (nodes[0] as { children: PathNode[] }).children;

describe('dataLayerNodes', () => {
  it('names a group after each layer and leaves hidden and heatmap layers out', () => {
    const layers = [layer([square()]), layer([square()], {}, { visible: false }), layer([square()], {}, { renderStrategy: 'heatmap' })];
    expect(build(layers).map((node) => 'id' in node && node.id)).toEqual(['data-1-R-gions-2024']);
  });

  it('hatches a layer with one shared tile, and a feature with its own above its fill', () => {
    const hatched = layer([square(), square()], { fillPattern: 'diagonal', fillOpacity: 0.5 });
    const [first, second] = marks(build([hatched]));
    expect((first.fill as PatternFill).children).toHaveLength(2);
    expect(second.fill).toBe(first.fill);
    expect(first.fillOpacity).toBe(0.5);

    const own = { fillColor: '#00ff00', fillPattern: 'dots' as const, hatchColor: '#000000', hatchSpacing: 8 };
    const [base, over] = marks(build([layer([square('a')], { fillColor: '#0000ff', featureFillStyles: { a: own } })]));
    expect(base).toMatchObject({ fill: '#00ff00' });
    expect(over.fill).toMatchObject({ size: 8 });
  });

  it('keeps classes and categories plain, so their colors stay readable', () => {
    const dataStyle = { kind: 'choropleth', attribute: 'v', breaks: [1], paletteId: 'blues', reverse: false, missingColor: '#cccccc' } as GeoJsonStyle['dataStyle'];
    expect(marks(build([layer([square()], { fillPattern: 'diagonal', dataStyle })]))[0].fill).toBe('#cccccc');
  });

  it('writes every label above the geometry, below point symbols, skipping clipped places', () => {
    const labels = { attribute: 'nom', valueAttribute: 'taux', size: 10, color: '#000000', halo: true };
    const cities = layer([point(100, { nom: 'Ville', taux: 5 }), point(999, { nom: 'Antipode' })], { pointRadius: 7, labels });
    const nodes = build([cities]);
    const [group] = (nodes.at(-1) as { id: string; children: { children: TextNode[] }[] }).children;
    expect(group.children).toHaveLength(1);
    const [label] = group.children;
    expect(label.lines.map((line) => line.text)).toEqual(['Ville', '5']);
    // Under the symbol: 200, plus a radius of 7 and a gap of 3.
    expect(label.box.y).toBe(210);
    expect(label.halo?.width).toBeCloseTo(1.4);
  });
});

it('lines hatches up with the ones MapLibre draws', () => {
  const far: CanvasProjection = { ...flat, project: () => ({ x: -1003, y: -2005 }) };
  const anchor = mapHatchAnchor(far, 5.5, 0);
  expect(anchor.scale).toBeCloseTo(Math.SQRT2);
  // Counted from the page instead of the edge of the world, by whole tiles.
  const [mark] = marks(build([layer([square()], { fillPattern: 'horizontal', hatchSpacing: 10 })], { ...anchor, scale: 1 }));
  expect((mark.fill as PatternFill).origin).toEqual({ x: -3, y: -5 });
});
